// Lightweight MoveNet SinglePose Lightning v4 (official float16, ~4.4 MB — 2.2x smaller than MediaPipe!)
// Runs directly on GPU WebGL (with CPU fallback) and accelerates downloads via China CDN mirrors.
import { fetchAssetArrayBuffer } from './assetUrls.js';

const INPUT_SIZE = 192;

// MoveNet COCO 17-Keypoint Indices (Upper Body)
const LM = {
  NOSE: 0,
  L_SHOULDER: 5,
  R_SHOULDER: 6,
  L_ELBOW: 7,
  R_ELBOW: 8,
  L_WRIST: 9,
  R_WRIST: 10,
  L_HIP: 11,
  R_HIP: 12,
};

const UPPER_CONNECTIONS = [
  [LM.L_SHOULDER, LM.R_SHOULDER],
  [LM.L_SHOULDER, LM.L_ELBOW],
  [LM.L_ELBOW, LM.L_WRIST],
  [LM.R_SHOULDER, LM.R_ELBOW],
  [LM.R_ELBOW, LM.R_WRIST],
  [LM.L_SHOULDER, LM.L_HIP],
  [LM.R_SHOULDER, LM.R_HIP],
  [LM.L_HIP, LM.R_HIP],
];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function dist2D(a, b) {
  return Math.hypot(a.mx - b.mx, a.my - b.my);
}

// Minimum 2D distance between forearm segment AB and forearm segment CD
function segmentDistance2D(ax, ay, bx, by, cx, cy, dx, dy) {
  const ccw = (p1x, p1y, p2x, p2y, p3x, p3y) =>
    (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);

  if (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  ) {
    return 0;
  }

  const pointToSeg = (px, py, s1x, s1y, s2x, s2y) => {
    const vx = s2x - s1x;
    const vy = s2y - s1y;
    const lenSq = vx * vx + vy * vy;
    if (lenSq < 1e-8) return Math.hypot(px - s1x, py - s1y);
    const t = clamp(((px - s1x) * vx + (py - s1y) * vy) / lenSq, 0, 1);
    return Math.hypot(px - (s1x + t * vx), py - (s1y + t * vy));
  };

  return Math.min(
    pointToSeg(ax, ay, cx, cy, dx, dy),
    pointToSeg(bx, by, cx, cy, dx, dy),
    pointToSeg(cx, cy, ax, ay, bx, by),
    pointToSeg(dx, dy, ax, ay, bx, by)
  );
}

function normalize3(x, y, z) {
  const len = Math.hypot(x, y, z);
  if (len < 1e-5) return { x: 0, y: -1, z: 0 };
  return { x: x / len, y: y / len, z: z / len };
}

export function diagnoseCameraEnvironment() {
  const hasMediaDevices = Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  if (hasMediaDevices) return { supported: true, reason: null };

  const ua = navigator.userAgent || '';
  const isInAppBrowser =
    /MicroMessenger|Lark|Feishu|DingTalk|QQ\/|Weibo|XiaoHongShu|BytedanceWebview|FBAN|FBAV|Instagram|Line\//i.test(
      ua
    );
  const isLocalhost =
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1' ||
    location.hostname === '[::1]';

  if (!window.isSecureContext && !isLocalhost) {
    return {
      supported: false,
      reason:
        '当前是 http:// 非加密网址，iPad/浏览器会禁用摄像头！请改用 https:// 访问（并在 Cloudflare 开启「始终使用 HTTPS」）',
    };
  }
  if (isInAppBrowser) {
    return {
      supported: false,
      reason: '检测到 App 内置浏览器限制摄像头，请点右上角菜单选择「在 Safari / 系统浏览器中打开」',
    };
  }
  if (window.self !== window.top) {
    return {
      supported: false,
      reason: '当前在网页内嵌窗口中，请直接在新标签页打开网址以使用摄像头',
    };
  }
  return {
    supported: false,
    reason: '当前浏览器不支持摄像头访问，请使用 iPad/iOS 自带 Safari（iPadOS 14.3+）或最新版 Chrome / Edge 打开',
  };
}

export class UpperBodyPoseTracker {
  constructor(videoEl, canvasEl, options = {}) {
    this.video = videoEl;
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.isTouchDevice = Boolean(options.isTouchDevice);

    // Offscreen 192x192 letterbox canvas for aspect-preserving, iOS-Safari-safe MoveNet input
    this._inputCanvas = document.createElement('canvas');
    this._inputCanvas.width = INPUT_SIZE;
    this._inputCanvas.height = INPUT_SIZE;
    this._inputCtx = this._inputCanvas.getContext('2d', { willReadFrequently: false });

    // Offscreen rotation canvas (only allocated/used when cameraRotation !== 0, e.g. iPadOS landscape 180° bug)
    this._rotCanvas = document.createElement('canvas');
    this._rotCtx = this._rotCanvas.getContext('2d', { willReadFrequently: false });
    this._probeCanvas = document.createElement('canvas');
    this._probeCanvas.width = INPUT_SIZE;
    this._probeCanvas.height = INPUT_SIZE;
    this._probeCtx = this._probeCanvas.getContext('2d', { willReadFrequently: false });

    this.cameraRotation = 0; // 0 | 90 | 180 | 270 degrees clockwise to make raw video upright
    this._manualRotation = false;
    this._rotationByScreenAngle = new Map();
    this._autoProbeMisses = 0;
    this._upsideDownFrames = 0;
    this._lastProbeMs = 0;
    this._probeCandidateIdx = 0;
    this._probeConfirm = { angle: null, count: 0 };

    this._tf = null;
    this._loadGraphModel = null;
    this.model = null;
    this.stream = null;
    this.ready = false;
    this.active = false;
    this.loading = false;
    this.error = null;

    this._preloadPromise = null;
    this._preloadProgressListeners = new Set();
    this._preloadState = { progress: 0, done: false, cached: false, text: '' };

    this.lastVideoTime = -1;
    this.lastInferenceMs = 0;
    // 20 FPS on iPad/mobile saves ~33% TF.js GPU & readback heat with imperceptible latency; 30 FPS on desktop
    this.baseInferenceIntervalMs = this.isTouchDevice ? 50 : 33;
    this.minInferenceIntervalMs = this.baseInferenceIntervalMs;
    this.paused = false;
    this._inferring = false;

    this.smoothLm = null;
    this.wristHistory = []; // Rolling ~200ms smoothed wrist history (zero false-positive punches!)
    this.prevShoulderY = null;
    this._roi = null; // Smoothed smart crop box in video pixels to 2x zoom in on small kids!
    this._lostFrames = 0;

    this.calibrated = false;
    this.calib = {
      centerX: 0.5,
      shoulderY: 0.45,
      shoulderWidth: 0.24,
    };

    // Responsive stationary hold for Solgent Beam (easy to trigger when posing, still immune to punches!)
    this.beamRequiredHoldSec = 0.24;
    this.beamHoldTime = 0;
    this.beamReleaseGrace = 0;
    this.punchSuppressBeamTimer = 0;

    this.handsHighHoldTime = 0;
    this.oneHandHighTime = 0;
    this.barrageMode = false;
    this.beamMode = false;
    this.beamLabel = '必杀光线';
    this.leftPunchCooldown = 0;
    this.rightPunchCooldown = 0;
    this.leftNeedsRetract = false;
    this.rightNeedsRetract = false;
    this.jumpCooldown = 0;
    this.gestureBannerTimer = 0;

    // Async one-shot trigger buffers so async WebGL inference never drops a trigger between frames
    this._pendingPunch = null;
    this._pendingJump = false;

    this.state = {
      detected: false,
      beamActive: false,
      beamChargeProgress: 0,
      punchTriggered: null,
      jumpTriggered: false,
      handsRaisedProgress: 0,
      transformRaiseProgress: 0,
      gestureLabel: '等待识别上半身...',
      gestureAccent: 'idle',
      avatarPose: null,
    };
  }

  setBarrageMode(enabled) {
    this.barrageMode = Boolean(enabled);
  }

  setBeamMode(enabled) {
    this.beamMode = Boolean(enabled);
    if (this.beamMode) {
      this.punchSuppressBeamTimer = 0;
    }
  }

  setBeamLabel(label) {
    this.beamLabel = label || '必杀光线';
  }

  // Pause MoveNet GPU inference completely during Photo Studio or hidden tabs (camera stream stays live!)
  setPaused(paused) {
    this.paused = Boolean(paused);
  }

  // Drop MoveNet to ~8 FPS on end screen where only slow hands-free raise-to-restart is checked
  setIdleThrottle(idle) {
    this.minInferenceIntervalMs = idle ? 125 : this.baseInferenceIntervalMs;
  }

  _emitPreload(partial) {
    this._preloadState = { ...this._preloadState, ...partial };
    for (const cb of this._preloadProgressListeners) {
      try {
        cb(this._preloadState);
      } catch {
        // ignore listener error
      }
    }
  }

  async _ensureTfRuntime() {
    if (this._tf && this._loadGraphModel) return;
    const [tf, converter] = await Promise.all([
      import('@tensorflow/tfjs-core'),
      import('@tensorflow/tfjs-converter'),
      import('@tensorflow/tfjs-backend-webgl'),
      import('@tensorflow/tfjs-backend-cpu'),
    ]);
    try {
      if (!(await tf.setBackend('webgl'))) await tf.setBackend('cpu');
    } catch {
      await tf.setBackend('cpu');
    }
    await tf.ready();
    this._tf = tf;
    this._loadGraphModel = converter.loadGraphModel;
  }

  // Parallel silent preloader: downloads TF.js runtime + official MoveNet Lightning v4 (~4.4 MB)
  // concurrently via China CDN mirrors (with Cloudflare fallback) & caches locally for instant repeat visits!
  preload(onProgress) {
    if (onProgress) {
      this._preloadProgressListeners.add(onProgress);
      if (this._preloadState.text) onProgress(this._preloadState);
    }
    if (this._preloadPromise) return this._preloadPromise;

    const files = [
      { relPath: 'models/movenet-v4/model.json', approxBytes: 168 * 1024, mime: 'application/json' },
      { relPath: 'models/movenet-v4/group1-shard1of2.bin', approxBytes: 4194304, mime: 'application/octet-stream' },
      { relPath: 'models/movenet-v4/group1-shard2of2.bin', approxBytes: 455912, mime: 'application/octet-stream' },
    ];

    const concatBuffers = (buffers) => {
      const total = buffers.reduce((sum, b) => sum + b.byteLength, 0);
      const out = new Uint8Array(total);
      let off = 0;
      for (const b of buffers) {
        out.set(new Uint8Array(b), off);
        off += b.byteLength;
      }
      return out.buffer;
    };

    this._preloadPromise = (async () => {
      try {
        // fetchAssetArrayBuffer checks each file's local cache before using the network.
        const totals = files.map((f) => f.approxBytes);
        const loaded = files.map(() => 0);
        let activeSource = '加速节点';

        const reportBytes = () => {
          const sumLoaded = loaded.reduce((a, b) => a + b, 0);
          const sumTotal = Math.max(1, totals.reduce((a, b) => a + b, 0));
          const pct = clamp(sumLoaded / sumTotal, 0, 0.99);
          this._emitPreload({
            progress: pct,
            done: false,
            cached: false,
            text: `正在准备体感模型 ${Math.round(pct * 100)}%（${activeSource}）`,
          });
        };

        reportBytes();

        const downloadOne = (idx) => {
          const f = files[idx];
          return fetchAssetArrayBuffer(f.relPath, {
            mime: f.mime,
            expectedBytes: f.approxBytes,
            onProgress: (recv, tot, label) => {
              loaded[idx] = recv;
              if (tot > totals[idx]) totals[idx] = tot;
              if (label) activeSource = label;
              reportBytes();
            },
          });
        };

        // Download model.json + both shards + TF.js runtime IN PARALLEL via fastest CDN mirror!
        const [rJson, rS1, rS2] = await Promise.all([
          downloadOne(0),
          downloadOne(1),
          downloadOne(2),
          this._ensureTfRuntime(),
        ]);

        this._emitPreload({ progress: 0.99, text: '正在初始化体感引擎…' });
        const json = JSON.parse(new TextDecoder().decode(rJson.buffer));
        // GraphModel retains the returned artifacts for save(). We only run inference.
        const artifacts = {
          modelTopology: json.modelTopology,
          format: json.format,
          generatedBy: json.generatedBy,
          convertedBy: json.convertedBy,
          signature: json.signature,
          userDefinedMetadata: json.userDefinedMetadata,
          weightSpecs: json.weightsManifest[0].weights,
          weightData: concatBuffers([rS1.buffer, rS2.buffer]),
        };
        rS1.buffer = rS2.buffer = null;
        const model = await this._loadGraphModel({ load: async () => artifacts });
        artifacts.weightData = null;
        try {
          const output = this._tf.tidy(() =>
            model.execute(this._tf.zeros([1, INPUT_SIZE, INPUT_SIZE, 3], 'int32'))
          );
          try {
            await output.data();
          } finally {
            output.dispose();
          }
        } catch (err) {
          model.dispose();
          throw err;
        }
        this.model = model;

        this._emitPreload({
          progress: 1,
          done: true,
          cached: rS1.fromCache && rS2.fromCache,
          text: '体感引擎已就绪',
        });
        return true;
      } catch (err) {
        console.warn('[PoseTracker] preload failed:', err);
        this._emitPreload({ progress: 0, done: false, cached: false, text: '体感准备失败，点击开启摄像头重试' });
        this._preloadPromise = null;
        return false;
      }
    })();

    return this._preloadPromise;
  }

  async _openCameraStream() {
    const attempts = [
      {
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: this.isTouchDevice ? 24 : 30 },
          facingMode: 'user',
        },
        audio: false,
      },
      { video: { facingMode: 'user' }, audio: false },
      { video: true, audio: false },
    ];

    let lastErr = null;
    for (const constraints of attempts) {
      try {
        return await navigator.mediaDevices.getUserMedia(constraints);
      } catch (err) {
        lastErr = err;
        if (
          err?.name === 'NotAllowedError' ||
          err?.name === 'PermissionDeniedError' ||
          err?.name === 'NotFoundError'
        ) {
          break;
        }
      }
    }

    if (lastErr?.name === 'NotAllowedError' || lastErr?.name === 'PermissionDeniedError') {
      throw new Error('摄像头权限被拒绝，请在浏览器地址栏或 iPad「设置 → Safari 浏览器 → 相机」设为允许后刷新重试');
    }
    if (lastErr?.name === 'NotFoundError' || lastErr?.name === 'DevicesNotFoundError') {
      throw new Error('未检测到可用摄像头，请确认设备已连接摄像头');
    }
    if (lastErr?.name === 'NotReadableError' || lastErr?.name === 'TrackStartError') {
      throw new Error('摄像头正被其他应用占用，请关闭其他使用摄像头的 App 后重试');
    }
    throw lastErr || new Error('摄像头启动失败');
  }

  async enable(onStatus) {
    if (this.active) return true;
    if (this.loading) return false;
    this.loading = true;
    this.error = null;

    let progressListener = null;

    try {
      const env = diagnoseCameraEnvironment();
      if (!env.supported) {
        throw new Error(env.reason);
      }

      if (onStatus) onStatus('正在请求摄像头权限...');
      const preparation = this.preload();
      this.stream = await this._openCameraStream();

      this.video.srcObject = this.stream;
      await this.video.play();

      if (!this.model && onStatus) {
        progressListener = (st) => onStatus(st.text);
        this._preloadProgressListeners.add(progressListener);
        progressListener(this._preloadState);
      }
      if (!(await preparation)) throw new Error('体感模型加载或预热失败，请重试');

      this.ready = true;
      this.active = true;
      this.calibrated = false;
      this.smoothLm = null;
      this.wristHistory = [];
      this._roi = null;
      this._lostFrames = 0;
      this.beamHoldTime = 0;
      this.beamReleaseGrace = 0;
      this.punchSuppressBeamTimer = 0;
      this.leftNeedsRetract = false;
      this.rightNeedsRetract = false;
      this._pendingPunch = null;
      this._pendingJump = false;
      this._inferring = false;
      this.lastVideoTime = -1;
      this.lastInferenceMs = performance.now();
      this._resetOrientationTracking(false);
      if (onStatus) onStatus('体感捕捉已就绪');
      return true;
    } catch (err) {
      this.error = err?.message || '摄像头启动失败';
      this.disable();
      if (onStatus) onStatus(`摄像头启动失败：${this.error}`);
      return false;
    } finally {
      if (progressListener) {
        this._preloadProgressListeners.delete(progressListener);
      }
      this.loading = false;
    }
  }

  disable() {
    this.active = false;
    this._inferring = false;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
    }
    this.state.detected = false;
    this.state.beamActive = false;
    this.state.beamChargeProgress = 0;
    this.state.handsRaisedProgress = 0;
    this.state.avatarPose = null;
    this._pendingPunch = null;
    this._pendingJump = false;
  }

  _getScreenOrientationKey() {
    if (typeof window === 'undefined') return '0';
    const angle =
      typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number'
        ? screen.orientation.angle
        : typeof window.orientation === 'number'
          ? window.orientation
          : 0;
    const isLandscape = window.innerWidth >= window.innerHeight ? 'L' : 'P';
    return `${isLandscape}:${angle}`;
  }

  _resetOrientationTracking(resetRotation = false) {
    this._roi = null;
    this.smoothLm = null;
    this.wristHistory = [];
    this.calibrated = false;
    this._lostFrames = 0;
    this._autoProbeMisses = 0;
    this._upsideDownFrames = 0;
    this._probeCandidateIdx = 0;
    this._probeConfirm = { angle: null, count: 0 };
    if (resetRotation) {
      const saved = this._rotationByScreenAngle.get(this._getScreenOrientationKey());
      if (typeof saved === 'number') {
        this.cameraRotation = saved;
        this._manualRotation = true;
      } else {
        this.cameraRotation = 0;
        this._manualRotation = false;
      }
    }
  }

  handleOrientationChange() {
    this._resetOrientationTracking(true);
  }

  // Cycle 0 -> 180 -> 90 -> 270 -> 0 so an upside-down iPad landscape feed fixes in 1 single tap!
  cycleManualRotation() {
    const order = [0, 180, 90, 270];
    const idx = order.indexOf(this.cameraRotation);
    const next = order[(idx + 1) % order.length];
    this.cameraRotation = next;
    this._manualRotation = true;
    this._rotationByScreenAngle.set(this._getScreenOrientationKey(), next);
    this._resetOrientationTracking(false);
    this._setBanner(next === 0 ? '🔄 画面方向已还原' : `🔄 画面已旋转 ${next}°`, 'idle', 1.4);
    if (this.active && this.video.readyState >= 2) {
      this._drawVisorOverlay();
    }
    return next;
  }

  // Draw the raw video frame rotated clockwise by `angle` (0 | 90 | 180 | 270) onto a target canvas context.
  _drawRotatedToCanvas(ctx, angle, outW, outH) {
    const vw = this.video.videoWidth || 640;
    const vh = this.video.videoHeight || 480;
    ctx.save();
    ctx.translate(outW * 0.5, outH * 0.5);
    if (angle) ctx.rotate((angle * Math.PI) / 180);
    const drawW = angle === 90 || angle === 270 ? outH : outW;
    const drawH = angle === 90 || angle === 270 ? outW : outH;
    ctx.drawImage(this.video, 0, 0, vw, vh, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
    ctx.restore();
  }

  // Return an upright frame source ({ source, width, height }) shared by MoveNet AI, Visor preview, and Photo Booth!
  getUprightVideoFrame() {
    if (!this.video || this.video.readyState < 2) return null;
    const vw = this.video.videoWidth || 640;
    const vh = this.video.videoHeight || 480;
    if (this.cameraRotation === 0) {
      return { source: this.video, width: vw, height: vh };
    }
    const swap = this.cameraRotation === 90 || this.cameraRotation === 270;
    const rotW = swap ? vh : vw;
    const rotH = swap ? vw : vh;
    if (this._rotCanvas.width !== rotW || this._rotCanvas.height !== rotH) {
      this._rotCanvas.width = rotW;
      this._rotCanvas.height = rotH;
    }
    this._rotCtx.clearRect(0, 0, rotW, rotH);
    this._drawRotatedToCanvas(this._rotCtx, this.cameraRotation, rotW, rotH);
    return { source: this._rotCanvas, width: rotW, height: rotH };
  }

  async _probeAlternateRotation(nowMs) {
    if (this._manualRotation || !this.model || !this._tf) return false;
    if (nowMs - this._lastProbeMs < 420) return false;
    this._lastProbeMs = nowMs;

    // Prioritize 180° first (the #1 iPadOS landscape upside-down WebKit bug), then 90° / 270° / 0°.
    const candidates = [180, 90, 270, 0].filter((a) => a !== this.cameraRotation);
    const angle = candidates[this._probeCandidateIdx % candidates.length];
    this._probeCandidateIdx += 1;

    const vw = this.video.videoWidth || 640;
    const vh = this.video.videoHeight || 480;
    const swap = angle === 90 || angle === 270;
    const rotW = swap ? vh : vw;
    const rotH = swap ? vw : vh;
    const scale = INPUT_SIZE / Math.max(rotW, rotH);
    const fitW = Math.max(1, Math.round(rotW * scale));
    const fitH = Math.max(1, Math.round(rotH * scale));
    const offX = (INPUT_SIZE - fitW) * 0.5;
    const offY = (INPUT_SIZE - fitH) * 0.5;

    const pctx = this._probeCtx;
    pctx.fillStyle = '#000';
    pctx.fillRect(0, 0, INPUT_SIZE, INPUT_SIZE);
    pctx.save();
    pctx.translate(offX + fitW * 0.5, offY + fitH * 0.5);
    if (angle) pctx.rotate((angle * Math.PI) / 180);
    const drawW = swap ? fitH : fitW;
    const drawH = swap ? fitW : fitH;
    pctx.drawImage(this.video, 0, 0, vw, vh, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
    pctx.restore();

    const tf = this._tf;
    const outTensor = tf.tidy(() => {
      const img = tf.browser.fromPixels(this._probeCanvas);
      const batched = tf.expandDims(tf.cast(img, 'int32'), 0);
      return this.model.execute(batched);
    });
    const raw = await outTensor.data();
    outTensor.dispose();

    const noseY = raw[LM.NOSE * 3];
    const noseScore = raw[LM.NOSE * 3 + 2];
    const lsY = raw[LM.L_SHOULDER * 3];
    const lsX = raw[LM.L_SHOULDER * 3 + 1];
    const lsScore = raw[LM.L_SHOULDER * 3 + 2];
    const rsY = raw[LM.R_SHOULDER * 3];
    const rsX = raw[LM.R_SHOULDER * 3 + 1];
    const rsScore = raw[LM.R_SHOULDER * 3 + 2];

    const shoulderSpan = Math.hypot(lsX - rsX, lsY - rsY);
    const midShoulderY = (lsY + rsY) * 0.5;
    const clearlyUpright =
      lsScore >= 0.3 &&
      rsScore >= 0.3 &&
      noseScore >= 0.25 &&
      shoulderSpan >= 0.05 &&
      noseY < midShoulderY - shoulderSpan * 0.05;

    if (clearlyUpright) {
      if (this._probeConfirm.angle === angle) {
        this._probeConfirm.count += 1;
      } else {
        this._probeConfirm = { angle, count: 1 };
        // Keep testing the same promising angle next tick to confirm quickly!
        this._probeCandidateIdx = Math.max(0, this._probeCandidateIdx - 1);
      }
      if (this._probeConfirm.count >= 2) {
        this.cameraRotation = angle;
        this._resetOrientationTracking(false);
        this._setBanner('🔄 已自动纠正倒立画面！', 'idle', 2.0);
        return true;
      }
    } else if (this._probeConfirm.angle === angle) {
      this._probeConfirm = { angle: null, count: 0 };
    }
    return false;
  }

  calibrate() {
    if (!this.smoothLm) {
      this.calibrated = false;
      return false;
    }
    const ls = this.smoothLm[LM.L_SHOULDER];
    const rs = this.smoothLm[LM.R_SHOULDER];
    this.calib.centerX = (ls.mx + rs.mx) * 0.5;
    this.calib.shoulderY = (ls.my + rs.my) * 0.5;
    this.calib.shoulderWidth = Math.max(0.11, dist2D(ls, rs));
    this.calibrated = true;
    this._setBanner('姿态校准完成！', 'idle', 1.2);
    return true;
  }

  _setBanner(label, accent, duration = 0.55) {
    this.state.gestureLabel = label;
    this.state.gestureAccent = accent;
    this.gestureBannerTimer = duration;
  }

  update(dt) {
    // Consume buffered one-shot triggers from async WebGL inference
    this.state.punchTriggered = this._pendingPunch;
    this.state.jumpTriggered = this._pendingJump;
    this._pendingPunch = null;
    this._pendingJump = false;

    if (this.leftPunchCooldown > 0) this.leftPunchCooldown -= dt;
    if (this.rightPunchCooldown > 0) this.rightPunchCooldown -= dt;
    if (this.jumpCooldown > 0) this.jumpCooldown -= dt;
    if (this.punchSuppressBeamTimer > 0) this.punchSuppressBeamTimer -= dt;
    if (this.gestureBannerTimer > 0) this.gestureBannerTimer -= dt;

    if (!this.active || this.paused || !this.model || !this._tf || this.video.readyState < 2) {
      return this.state;
    }

    const nowMs = performance.now();
    if (
      !this._inferring &&
      nowMs - this.lastInferenceMs >= this.minInferenceIntervalMs
    ) {
      const frameDt = Math.max(0.016, Math.min(0.12, (nowMs - this.lastInferenceMs) / 1000));
      this.lastInferenceMs = nowMs;
      this._runInferenceAsync(frameDt);
    }

    return this.state;
  }

  async _runInferenceAsync(frameDt) {
    if (this._inferring || !this.active || !this.model || !this._tf) return;
    this._inferring = true;

    try {
      const frame = this.getUprightVideoFrame();
      if (!frame) return;
      const { source, width: vw, height: vh } = frame;
      const fullSide = Math.max(vw, vh);

      // Use smoothed smart ROI crop around the child so MoveNet 192x192 gets ~2x sharper resolution!
      const cx = this._roi ? this._roi.cx : vw * 0.5;
      const cy = this._roi ? this._roi.cy : vh * 0.5;
      const cropSize = this._roi ? this._roi.size : fullSide;
      const cropLeft = cx - cropSize * 0.5;
      const cropTop = cy - cropSize * 0.5;

      // Clamp source rect strictly inside [0..vw, 0..vh] (100% iOS Safari drawImage safe!)
      const srcX0 = clamp(cropLeft, 0, vw);
      const srcY0 = clamp(cropTop, 0, vh);
      const srcX1 = clamp(cropLeft + cropSize, 0, vw);
      const srcY1 = clamp(cropTop + cropSize, 0, vh);
      const srcW = Math.max(1, srcX1 - srcX0);
      const srcH = Math.max(1, srcY1 - srcY0);

      const scale = INPUT_SIZE / cropSize;
      const dstX = (srcX0 - cropLeft) * scale;
      const dstY = (srcY0 - cropTop) * scale;
      const dstW = srcW * scale;
      const dstH = srcH * scale;

      const ictx = this._inputCtx;
      ictx.fillStyle = '#000';
      ictx.fillRect(0, 0, INPUT_SIZE, INPUT_SIZE);
      ictx.drawImage(source, srcX0, srcY0, srcW, srcH, dstX, dstY, dstW, dstH);

      const tf = this._tf;
      const outTensor = tf.tidy(() => {
        const img = tf.browser.fromPixels(this._inputCanvas);
        const batched = tf.expandDims(tf.cast(img, 'int32'), 0);
        return this.model.execute(batched);
      });

      const rawData = await outTensor.data();
      outTensor.dispose();

      if (!this.active) return;

      // Map MoveNet [1, 1, 17, 3] (y, x, score) from ROI 192x192 back to full video [0..1]
      const keypoints = new Array(17);
      for (let i = 0; i < 17; i++) {
        const ky = rawData[i * 3];
        const kx = rawData[i * 3 + 1];
        const score = rawData[i * 3 + 2];
        const vx = clamp((cropLeft + kx * cropSize) / vw, 0, 1);
        const vy = clamp((cropTop + ky * cropSize) / vh, 0, 1);
        keypoints[i] = { x: vx, y: vy, score };
      }

      this._updateSmartRoi(keypoints, vw, vh);
      this._processLandmarks(keypoints, frameDt);

      // Auto-heal iPadOS upside-down/sideways camera feeds when undetected or nose is below shoulders
      const ls = keypoints[LM.L_SHOULDER];
      const rs = keypoints[LM.R_SHOULDER];
      const nose = keypoints[LM.NOSE];
      const shoulderSpan = Math.hypot(ls.x - rs.x, ls.y - rs.y);
      const midShoulderY = (ls.y + rs.y) * 0.5;
      const looksUpsideDown =
        this.state.detected &&
        nose.score >= 0.25 &&
        ls.score >= 0.22 &&
        rs.score >= 0.22 &&
        nose.y > midShoulderY + Math.max(0.03, shoulderSpan * 0.14);

      if (!this.state.detected) {
        this._autoProbeMisses += 1;
        this._upsideDownFrames = 0;
      } else if (looksUpsideDown) {
        this._upsideDownFrames += 1;
      } else {
        this._autoProbeMisses = 0;
        this._upsideDownFrames = 0;
        this._probeConfirm = { angle: null, count: 0 };
      }

      let autoRotated = false;
      if (this._autoProbeMisses >= 10 || this._upsideDownFrames >= 4) {
        autoRotated = await this._probeAlternateRotation(performance.now());
      }

      this._drawVisorOverlay(autoRotated ? null : frame);
    } catch (err) {
      console.error('[PoseTracker] inference error:', err);
      this.state.gestureLabel = '⚠️ 姿态识别帧异常，正在自动恢复...';
    } finally {
      this._inferring = false;
    }
  }

  _updateSmartRoi(keypoints, vw, vh) {
    const ls = keypoints[LM.L_SHOULDER];
    const rs = keypoints[LM.R_SHOULDER];
    const nose = keypoints[LM.NOSE];
    if (!ls || !rs || (ls.score < 0.22 && rs.score < 0.22)) {
      this._lostFrames += 1;
      if (this._lostFrames >= 4) {
        this._roi = null;
      }
      return;
    }

    this._lostFrames = 0;
    const upperIndices = [
      LM.NOSE,
      LM.L_SHOULDER,
      LM.R_SHOULDER,
      LM.L_ELBOW,
      LM.R_ELBOW,
      LM.L_WRIST,
      LM.R_WRIST,
      LM.L_HIP,
      LM.R_HIP,
    ];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const idx of upperIndices) {
      const p = keypoints[idx];
      if (!p || p.score < 0.2) continue;
      const px = p.x * vw;
      const py = p.y * vh;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    if (!Number.isFinite(minX)) return;

    const shoulderPx = Math.hypot((ls.x - rs.x) * vw, (ls.y - rs.y) * vh);
    const fullSide = Math.max(vw, vh);
    const minCrop = Math.min(vw, vh) * 0.56;

    // Generous crop around the child so high raised hands & wide punches never leave the ROI!
    const span = Math.max(maxX - minX, maxY - minY, shoulderPx * 4.4);
    const targetSize = clamp(span * 1.55, minCrop, fullSide);

    const midShoulderX = ((ls.x + rs.x) * 0.5) * vw;
    const midShoulderY = ((ls.y + rs.y) * 0.5) * vh;
    const noseBiasY = nose && nose.score > 0.2 ? nose.y * vh : midShoulderY - shoulderPx * 0.6;
    const targetCx = clamp(midShoulderX * 0.6 + ((minX + maxX) * 0.5) * 0.4, 0, vw);
    const targetCy = clamp(
      (midShoulderY * 0.55 + noseBiasY * 0.2 + ((minY + maxY) * 0.5) * 0.25),
      0,
      vh
    );

    if (!this._roi) {
      this._roi = { cx: targetCx, cy: targetCy, size: targetSize };
    } else {
      const alpha = 0.16;
      this._roi.cx += (targetCx - this._roi.cx) * alpha;
      this._roi.cy += (targetCy - this._roi.cy) * alpha;
      this._roi.size += (targetSize - this._roi.size) * alpha;
    }
  }

  _processLandmarks(raw, frameDt) {
    const mirrored = raw.map((pt) => ({
      mx: 1 - pt.x,
      my: pt.y,
      vis: pt.score ?? 0,
    }));

    if (!this.smoothLm) {
      this.smoothLm = mirrored.map((p) => ({ ...p }));
    } else {
      for (let i = 0; i < mirrored.length; i++) {
        const s = this.smoothLm[i];
        const m = mirrored[i];
        const delta = Math.hypot(m.mx - s.mx, m.my - s.my);
        // Responsive smoothing so fast kid arm swings aren't damped away while still filtering idle jitter!
        const alpha = clamp(0.38 + delta * 4.8, 0.38, 0.84);
        s.mx += (m.mx - s.mx) * alpha;
        s.my += (m.my - s.my) * alpha;
        s.vis = s.vis * 0.3 + m.vis * 0.7;
      }
    }

    const lm = this.smoothLm;
    const nose = lm[LM.NOSE];
    const ls = lm[LM.L_SHOULDER];
    const rs = lm[LM.R_SHOULDER];
    const le = lm[LM.L_ELBOW];
    const re = lm[LM.R_ELBOW];
    const lw = lm[LM.L_WRIST];
    const rw = lm[LM.R_WRIST];

    // Kid-friendly shoulder detection (works even when a small child stands 2m back from an iPad!)
    if ((ls.vis < 0.18 && rs.vis < 0.18) || dist2D(ls, rs) < 0.032) {
      this.state.detected = false;
      this.state.beamActive = false;
      this.state.beamChargeProgress = 0;
      this.state.handsRaisedProgress = 0;
      this.beamHoldTime = 0;
      this.handsHighHoldTime = 0;
      this.wristHistory = [];
      this.state.avatarPose = null;
      this.state.gestureLabel = '请让双肩进入镜头范围';
      this.state.gestureAccent = 'idle';
      return;
    }

    this.state.detected = true;

    const centerX = (ls.mx + rs.mx) * 0.5;
    const shoulderY = (ls.my + rs.my) * 0.5;
    // Lower clamp (0.045 instead of 0.09) so small children aren't penalized on speed & reach!
    const sw = Math.max(0.045, dist2D(ls, rs));

    if (!this.calibrated) {
      this.calib.centerX = centerX;
      this.calib.shoulderY = shoulderY;
      this.calib.shoulderWidth = sw;
      this.calibrated = true;
    }

    // Record smoothed wrist snapshot into rolling ~200ms history window
    const nowSec = performance.now() / 1000;
    const snap = {
      t: nowSec,
      l: {
        mx: lw.mx,
        my: lw.my,
        ext: Math.hypot(lw.mx - ls.mx, lw.my - ls.my) / sw,
        vis: lw.vis,
      },
      r: {
        mx: rw.mx,
        my: rw.my,
        ext: Math.hypot(rw.mx - rs.mx, rw.my - rs.my) / sw,
        vis: rw.vis,
      },
    };
    this.wristHistory.push(snap);
    while (this.wristHistory.length > 8 && nowSec - this.wristHistory[0].t > 0.22) {
      this.wristHistory.shift();
    }

    const prevSnap = this.wristHistory.length >= 2 ? this.wristHistory[this.wristHistory.length - 2] : snap;
    const recentDt = Math.max(0.02, snap.t - prevSnap.t);

    const leftSpeedNorm = Math.hypot(snap.l.mx - prevSnap.l.mx, snap.l.my - prevSnap.l.my) / (recentDt * sw);
    const rightSpeedNorm = Math.hypot(snap.r.mx - prevSnap.r.mx, snap.r.my - prevSnap.r.my) / (recentDt * sw);

    // Measure peak displacement & path travel across the rolling window (catches fast out-and-back kid punches!)
    const measureWindowMotion = (sideKey) => {
      let maxDisp = 0;
      let pathTravel = 0;
      let maxExtGain = 0;
      const cur = snap[sideKey];
      for (let i = 0; i < this.wristHistory.length; i++) {
        const h = this.wristHistory[i][sideKey];
        const d = Math.hypot(cur.mx - h.mx, cur.my - h.my) / sw;
        if (d > maxDisp) maxDisp = d;
        const eg = cur.ext - h.ext;
        if (eg > maxExtGain) maxExtGain = eg;
        if (i > 0) {
          const prev = this.wristHistory[i - 1][sideKey];
          pathTravel += Math.hypot(h.mx - prev.mx, h.my - prev.my) / sw;
        }
      }
      return { maxDisp, pathTravel, maxExtGain };
    };

    // --- 1. Kid-Friendly Transform Raise-Hand Ritual + Jump & Hands-Free Restart Gesture ---
    const oneHandHigh =
      (lw.my < nose.my + 0.05 * sw && lw.vis > 0.2) ||
      (rw.my < nose.my + 0.05 * sw && rw.vis > 0.2);
    if (oneHandHigh) {
      this.oneHandHighTime += frameDt;
    } else {
      this.oneHandHighTime = Math.max(0, this.oneHandHighTime - frameDt * 1.8);
    }
    this.state.transformRaiseProgress = clamp(this.oneHandHighTime / 0.65, 0, 1);

    const handsHigh =
      lw.my < nose.my - 0.04 * sw &&
      rw.my < nose.my - 0.04 * sw &&
      lw.vis > 0.22 &&
      rw.vis > 0.22;

    if (handsHigh) {
      this.handsHighHoldTime += frameDt;
    } else {
      this.handsHighHoldTime = Math.max(0, this.handsHighHoldTime - frameDt * 2.2);
    }
    this.state.handsRaisedProgress = clamp(this.handsHighHoldTime / 1.05, 0, 1);

    const shoulderRiseVel =
      this.prevShoulderY !== null ? (this.prevShoulderY - shoulderY) / frameDt : 0;
    const bodyHop =
      !this.state.beamActive &&
      shoulderY < this.calib.shoulderY - 0.28 * sw &&
      shoulderRiseVel > 0.42;

    if ((handsHigh || bodyHop) && this.jumpCooldown <= 0 && !this.state.beamActive) {
      this._pendingJump = true;
      this.jumpCooldown = 0.72;
      this._setBanner(handsHigh ? '🦘 双手高举 · 跳跃！' : '🦘 起跳躲避！', 'jump', 0.55);
    }

    // --- 2. SOLGENT BEAM POSE GEOMETRY ---
    const elbowsTracked = le.vis > 0.18 && re.vis > 0.18;
    const wristsVisOk =
      lw.vis > 0.12 &&
      rw.vis > 0.12 &&
      (lw.vis > 0.22 || rw.vis > 0.22 || elbowsTracked);

    const wristsInBeamZone =
      !handsHigh &&
      wristsVisOk &&
      lw.my < shoulderY + 0.9 * sw &&
      rw.my < shoulderY + 0.9 * sw &&
      lw.my > nose.my - 0.98 * sw &&
      rw.my > nose.my - 0.98 * sw;

    const forearmDist = segmentDistance2D(le.mx, le.my, lw.mx, lw.my, re.mx, re.my, rw.mx, rw.my);
    const wristDist = dist2D(lw, rw);
    const crossTol = this.beamMode ? 0.58 : 0.46;
    const forearmsCrossed =
      forearmDist < crossTol * sw ||
      wristDist < (this.beamMode ? 0.78 : 0.58) * sw ||
      (lw.mx > rw.mx - 0.12 * sw && Math.abs(lw.my - rw.my) < 0.76 * sw);

    // Classic Ultraman / Dyna Solgent Beam L-pose (works ANYTIME during battle!)
    const rightVert = re.my - rw.my > 0.14 * sw && Math.abs(rw.mx - re.mx) < 0.72 * sw;
    const leftVert = le.my - lw.my > 0.14 * sw && Math.abs(lw.mx - le.mx) < 0.72 * sw;
    const lProx = this.beamMode ? 1.08 : 0.92;
    const lPoseCompact =
      (rightVert &&
        (dist2D(lw, re) < lProx * sw ||
          dist2D(lw, rw) < lProx * sw ||
          Math.abs(lw.mx - centerX) < 0.48 * sw)) ||
      (leftVert &&
        (dist2D(rw, le) < lProx * sw ||
          dist2D(rw, lw) < lProx * sw ||
          Math.abs(rw.mx - centerX) < 0.48 * sw));

    // Allow chest-center compact pose anytime ONLY when hands are clearly still (never blocks moving punches!)
    const handsCalm = leftSpeedNorm < 0.85 && rightSpeedNorm < 0.85;
    const wristsAtChestCenter =
      (this.beamMode || handsCalm) &&
      Math.abs(lw.mx - centerX) < 0.48 * sw &&
      Math.abs(rw.mx - centerX) < 0.48 * sw &&
      wristDist < (this.beamMode ? 0.94 : 0.78) * sw &&
      Math.abs(lw.my - shoulderY) < 0.76 * sw &&
      Math.abs(rw.my - shoulderY) < 0.76 * sw;

    const beamPoseGeometry = wristsInBeamZone && (forearmsCrossed || lPoseCompact || wristsAtChestCenter);

    // --- 3. KID-SENSITIVE, ZERO-IDLE-FALSE-POSITIVE PUNCH DETECTION ---
    if (snap.l.ext < 0.82 && leftSpeedNorm < 0.85) this.leftNeedsRetract = false;
    if (snap.r.ext < 0.82 && rightSpeedNorm < 0.85) this.rightNeedsRetract = false;

    // Only an active locked beam or steady beam charge suppresses punches; fast waving ALWAYS punches!
    const beamBlockingPunch =
      this.beamMode || this.state.beamActive || (beamPoseGeometry && handsCalm && this.beamHoldTime > 0.14);

    if (!beamBlockingPunch && !handsHigh && this.wristHistory.length >= 3) {
      const checkKidPunch = (sideKey, cur, elbowLm, shoulderLm, speedNorm, cooldown, needsRetract) => {
        if (cooldown > 0 || needsRetract) return false;
        if (cur.vis < 0.18 || (elbowLm.vis < 0.16 && shoulderLm.vis < 0.2)) {
          return false;
        }
        // Hand must be above waist/desk area
        if (cur.my > shoulderY + 0.88 * sw) return false;

        const { maxDisp, pathTravel, maxExtGain } = measureWindowMotion(sideKey);

        const minDisp = this.barrageMode ? 0.2 : 0.26;
        const minSpeed = this.barrageMode ? 0.92 : 1.18;

        // Pattern A: Clear arm swing / wave / uppercut (works for wide OR compact kid arms!)
        const clearSwing =
          maxDisp > minDisp &&
          speedNorm > minSpeed &&
          (cur.ext > 0.56 || maxExtGain > 0.06);

        // Pattern B: Energetic forward/vertical punch burst (catches fast out-and-back kid jabs!)
        const clearBurst =
          pathTravel > (this.barrageMode ? 0.34 : 0.44) &&
          maxDisp > (this.barrageMode ? 0.17 : 0.22) &&
          speedNorm > (this.barrageMode ? 1.15 : 1.45) &&
          cur.ext > 0.34;

        return clearSwing || clearBurst;
      };

      const punchCd = this.barrageMode ? 0.3 : 0.42;

      if (
        checkKidPunch(
          'l',
          snap.l,
          le,
          ls,
          leftSpeedNorm,
          this.leftPunchCooldown,
          this.leftNeedsRetract
        )
      ) {
        this._pendingPunch = 'left';
        this.leftPunchCooldown = punchCd;
        this.leftNeedsRetract = !this.barrageMode;
        this.punchSuppressBeamTimer = 0.38;
        this.beamHoldTime = 0;
        this._setBanner('🥊 左重拳光波！', 'punch', 0.42);
      } else if (
        checkKidPunch(
          'r',
          snap.r,
          re,
          rs,
          rightSpeedNorm,
          this.rightPunchCooldown,
          this.rightNeedsRetract
        )
      ) {
        this._pendingPunch = 'right';
        this.rightPunchCooldown = punchCd;
        this.rightNeedsRetract = !this.barrageMode;
        this.punchSuppressBeamTimer = 0.38;
        this.beamHoldTime = 0;
        this._setBanner('🥊 右重拳光波！', 'punch', 0.42);
      }
    }

    // --- 4. SOLGENT BEAM CHARGE & LOCK ---
    const requiredHold = this.beamMode ? 0.14 : 0.2;
    const maxStillSpeed = this.beamMode ? 2.4 : 1.7;
    const handsAreStill = leftSpeedNorm < maxStillSpeed && rightSpeedNorm < maxStillSpeed;

    if (beamPoseGeometry && (this.beamMode || this.punchSuppressBeamTimer <= 0)) {
      if (this.state.beamActive) {
        this.beamReleaseGrace = this.beamMode ? 0.55 : 0.4;
        this.beamHoldTime = requiredHold;
      } else if (handsAreStill) {
        this.beamHoldTime = Math.min(requiredHold, this.beamHoldTime + frameDt);
      } else {
        this.beamHoldTime = Math.max(0, this.beamHoldTime - frameDt * 0.45);
      }
    } else {
      this.beamHoldTime = Math.max(0, this.beamHoldTime - frameDt * 1.6);
      if (this.beamReleaseGrace > 0) this.beamReleaseGrace -= frameDt;
    }

    const beamNow =
      this.beamHoldTime >= requiredHold ||
      (this.state.beamActive && this.beamReleaseGrace > 0);
    this.state.beamActive = beamNow;
    this.state.beamChargeProgress = beamNow
      ? 1
      : clamp(this.beamHoldTime / requiredHold, 0, 1);

    if (beamNow) {
      this._setBanner(`⚡ ${this.beamLabel}发射中！`, 'beam', 0.25);
    } else if (this.state.beamChargeProgress > 0.12) {
      const pct = Math.round(this.state.beamChargeProgress * 100);
      this._setBanner(`⚡ 保持十字 / L 手势蓄力 ${pct}%`, 'charge', 0.22);
    }

    this.prevShoulderY = shoulderY;

    if (this.gestureBannerTimer <= 0 && !beamNow) {
      this.state.gestureLabel = '🎯 动作实时同步中 · 静止不动不误触';
      this.state.gestureAccent = 'idle';
    }

    // --- 5. Real-Time 3D Arm Directions & Joint Angles for Ultraman Dyna Mirroring ---
    this.state.avatarPose = this._computeAvatarPose(lm, sw);
  }

  _computeAvatarPose(lm, sw) {
    const nose = lm[LM.NOSE];
    const ls = lm[LM.L_SHOULDER];
    const rs = lm[LM.R_SHOULDER];
    const le = lm[LM.L_ELBOW];
    const re = lm[LM.R_ELBOW];
    const lw = lm[LM.L_WRIST];
    const rw = lm[LM.R_WRIST];

    const shoulderMidX = (ls.mx + rs.mx) * 0.5;
    const shoulderAngle = Math.atan2(rs.my - ls.my, rs.mx - ls.mx);

    // Estimate lively forward reach (+Z toward Kaiju) from 2D limb foreshortening
    const getLocalDir = (a2D, b2D) => {
      const dx = -(b2D.mx - a2D.mx) / sw;
      const dy = -(b2D.my - a2D.my) / sw;
      const len2d = Math.hypot(dx, dy);
      const naturalLen = 0.85;
      const foreshorten = Math.sqrt(Math.max(0, naturalLen * naturalLen - len2d * len2d));
      const dz = 0.22 + foreshorten * 0.7;
      return normalize3(dx, dy, dz);
    };

    const solveArmEuler = (screenSide, localSide, shoulder, elbow, wrist) => {
      const dxOut = screenSide * (elbow.mx - shoulder.mx);
      const dyDown = elbow.my - shoulder.my;
      const len2d = Math.hypot(elbow.mx - shoulder.mx, dyDown) / sw;
      const dzForward = Math.max(0, 0.82 - len2d) * 1.1;

      const sideLift = Math.atan2(Math.max(-0.25 * sw, dxOut), dyDown);
      const forwardPitch = clamp(
        Math.atan2(Math.max(0, dzForward), Math.max(0.08, Math.abs(dyDown) / sw)) * 0.9,
        0,
        1.5
      );

      const shoulderRotX = -forwardPitch - (dyDown < 0 ? 0.3 : 0);
      const shoulderRotZ = localSide * clamp(sideLift, -0.35, 2.75);

      const uVecX = elbow.mx - shoulder.mx;
      const uVecY = elbow.my - shoulder.my;
      const fVecX = wrist.mx - elbow.mx;
      const fVecY = wrist.my - elbow.my;
      const uLen = Math.hypot(uVecX, uVecY) + 1e-5;
      const fLen = Math.hypot(fVecX, fVecY) + 1e-5;
      const dot = clamp((uVecX * fVecX + uVecY * fVecY) / (uLen * fLen), -1, 1);
      const bendAngle = Math.acos(dot);

      const cross = (uVecX * fVecY - uVecY * fVecX) / (uLen * fLen);
      const elbowRotX = -clamp(bendAngle * 0.95, 0.12, 2.15);
      const elbowRotZ = clamp(-localSide * cross * 0.72, -0.85, 0.85);

      return {
        shoulderX: shoulderRotX,
        shoulderY: 0,
        shoulderZ: shoulderRotZ,
        elbowX: elbowRotX,
        elbowZ: elbowRotZ,
      };
    };

    return {
      torsoZ: clamp(shoulderAngle * 0.75, -0.28, 0.28),
      headY: clamp(-((nose.mx - shoulderMidX) / sw) * 1.15, -0.5, 0.5),
      leftUpperDir: getLocalDir(ls, le),
      leftLowerDir: getLocalDir(le, lw),
      rightUpperDir: getLocalDir(rs, re),
      rightLowerDir: getLocalDir(re, rw),
      localPosXArm: solveArmEuler(-1, 1, ls, le, lw),
      localNegXArm: solveArmEuler(1, -1, rs, re, rw),
    };
  }

  _drawVisorOverlay(cachedFrame = null) {
    const frame = cachedFrame || this.getUprightVideoFrame();
    if (!frame) return;
    const { source, width: fw, height: fh } = frame;

    if (fw > 0 && fh > 0) {
      const isPortraitCam = fh > fw;
      const targetW = isPortraitCam ? 168 : 240;
      const targetH = isPortraitCam ? 224 : 180;
      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }
    }

    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(source, 0, 0, fw, fh, 0, 0, w, h);
    ctx.restore();

    ctx.fillStyle = 'rgba(8, 15, 28, 0.28)';
    ctx.fillRect(0, 0, w, h);

    if (this.smoothLm && this.state.detected) {
      const accentColor =
        this.state.gestureAccent === 'beam'
          ? '#38f2ff'
          : this.state.gestureAccent === 'charge'
            ? '#7efcff'
            : this.state.gestureAccent === 'punch'
              ? '#ffcf48'
              : this.state.gestureAccent === 'jump'
                ? '#6dff8b'
                : '#56d8ff';

      ctx.strokeStyle = accentColor;
      ctx.lineWidth = this.state.beamActive ? 4.2 : 2.8;
      ctx.lineCap = 'round';
      for (const [i, j] of UPPER_CONNECTIONS) {
        const a = this.smoothLm[i];
        const b = this.smoothLm[j];
        if (a.vis < 0.2 || b.vis < 0.2) continue;
        ctx.beginPath();
        ctx.moveTo(a.mx * w, a.my * h);
        ctx.lineTo(b.mx * w, b.my * h);
        ctx.stroke();
      }

      if (this.state.beamChargeProgress > 0.1) {
        const lw = this.smoothLm[LM.L_WRIST];
        const rw = this.smoothLm[LM.R_WRIST];
        const gx = ((lw.mx + rw.mx) * 0.5) * w;
        const gy = ((lw.my + rw.my) * 0.5) * h;
        const radius = 14 + this.state.beamChargeProgress * 16;
        const grad = ctx.createRadialGradient(gx, gy, 2, gx, gy, radius);
        grad.addColorStop(0, 'rgba(255,255,255,0.95)');
        grad.addColorStop(0.45, 'rgba(56,232,255,0.65)');
        grad.addColorStop(1, 'rgba(56,232,255,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(gx, gy, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      const keyIndices = [
        LM.NOSE,
        LM.L_SHOULDER,
        LM.R_SHOULDER,
        LM.L_ELBOW,
        LM.R_ELBOW,
        LM.L_WRIST,
        LM.R_WRIST,
      ];
      for (const idx of keyIndices) {
        const pt = this.smoothLm[idx];
        if (pt.vis < 0.2) continue;
        const isWrist = idx === LM.L_WRIST || idx === LM.R_WRIST;
        ctx.fillStyle = isWrist ? '#ffffff' : accentColor;
        ctx.beginPath();
        ctx.arc(pt.mx * w, pt.my * h, isWrist ? 5 : 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (this.state.beamChargeProgress > 0.02) {
      const barY = h - 10;
      const barW = w - 24;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.fillRect(12, barY - 3, barW, 6);
      ctx.fillStyle = this.state.beamActive ? '#38f2ff' : '#ffd84d';
      ctx.fillRect(12, barY - 3, barW * this.state.beamChargeProgress, 6);
    }
  }
}
