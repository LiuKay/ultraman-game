// Lightweight MoveNet SinglePose Lightning v4 (official float16, ~4.4 MB — 2.2x smaller than MediaPipe!)
// Runs directly on GPU WebGL (with CPU fallback)

const ASSET_CACHE_NAME = 'ultraman-dyna-assets-v3';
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
  constructor(videoEl, canvasEl) {
    this.video = videoEl;
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');

    // Offscreen 192x192 letterbox canvas for aspect-preserving, iOS-Safari-safe MoveNet input
    this._inputCanvas = document.createElement('canvas');
    this._inputCanvas.width = INPUT_SIZE;
    this._inputCanvas.height = INPUT_SIZE;
    this._inputCtx = this._inputCanvas.getContext('2d', { willReadFrequently: false });

    this._tf = null;
    this._loadGraphModel = null;
    this.model = null;
    this.stream = null;
    this.ready = false;
    this.active = false;
    this.loading = false;
    this.error = null;

    this._preloadPromise = null;
    this._preloadedArtifacts = null; // { modelJson, weightBuffer }
    this._preloadProgressListeners = new Set();
    this._preloadState = { progress: 0, done: false, cached: false, text: '' };

    this.lastVideoTime = -1;
    this.lastInferenceMs = 0;
    this.minInferenceIntervalMs = 33; // ~30 FPS pose tracking, keeping 3D at 60 FPS
    this._inferring = false;

    this.smoothLm = null;
    this.wristHistory = []; // Rolling ~160ms smoothed wrist history (zero false-positive punches!)
    this.prevShoulderY = null;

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
    this._tf = tf;
    this._loadGraphModel = converter.loadGraphModel;
    try {
      await tf.setBackend('webgl');
    } catch {
      await tf.setBackend('cpu');
    }
    await tf.ready();
  }

  // Parallel silent preloader: downloads TF.js runtime + official MoveNet Lightning v4 (~4.4 MB)
  // concurrently and persists into Cache Storage so repeat visits open in < 1 second!
  preload(onProgress) {
    if (onProgress) {
      this._preloadProgressListeners.add(onProgress);
      if (this._preloadState.text) onProgress(this._preloadState);
    }
    if (this._preloadPromise) return this._preloadPromise;

    const modelJsonUrl = new URL('models/movenet-v4/model.json', document.baseURI).href;
    const shard1Url = new URL('models/movenet-v4/group1-shard1of2.bin', document.baseURI).href;
    const shard2Url = new URL('models/movenet-v4/group1-shard2of2.bin', document.baseURI).href;

    const files = [
      { url: modelJsonUrl, approxBytes: 168 * 1024, mime: 'application/json' },
      { url: shard1Url, approxBytes: 4194304, mime: 'application/octet-stream' },
      { url: shard2Url, approxBytes: 455912, mime: 'application/octet-stream' },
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
        const tfPromise = this._ensureTfRuntime();

        const cache =
          typeof window !== 'undefined' && 'caches' in window && window.isSecureContext
            ? await window.caches.open(ASSET_CACHE_NAME).catch(() => null)
            : null;

        // Fast-path: already cached locally on iPad/browser!
        if (cache) {
          const [cachedJson, cachedS1, cachedS2] = await Promise.all([
            cache.match(modelJsonUrl),
            cache.match(shard1Url),
            cache.match(shard2Url),
          ]);
          if (cachedJson && cachedS1 && cachedS2) {
            const [modelJson, b1, b2] = await Promise.all([
              cachedJson.json(),
              cachedS1.arrayBuffer(),
              cachedS2.arrayBuffer(),
              tfPromise,
            ]);
            this._preloadedArtifacts = { modelJson, weightBuffer: concatBuffers([b1, b2]) };
            this._emitPreload({
              progress: 1,
              done: true,
              cached: true,
              text: '⚡ 轻量体感引擎已从本机缓存秒开就绪！',
            });
            return true;
          }
        }

        const totals = files.map((f) => f.approxBytes);
        const loaded = files.map(() => 0);

        const reportBytes = () => {
          const sumLoaded = loaded.reduce((a, b) => a + b, 0);
          const sumTotal = Math.max(1, totals.reduce((a, b) => a + b, 0));
          const pct = clamp(sumLoaded / sumTotal, 0, 0.99);
          this._emitPreload({
            progress: pct,
            done: false,
            cached: false,
            text: `⚡ 后台预加载轻量体感引擎 ${Math.round(pct * 100)}%（约 4.4 MB，下次打开秒开）`,
          });
        };

        reportBytes();

        const fetchFileWithProgress = async (idx) => {
          const f = files[idx];
          if (cache) {
            const hit = await cache.match(f.url);
            if (hit) {
              const ab = await hit.arrayBuffer();
              loaded[idx] = ab.byteLength;
              totals[idx] = ab.byteLength;
              reportBytes();
              return ab;
            }
          }

          const resp = await fetch(f.url, { cache: 'force-cache' });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

          const headerLen = parseInt(resp.headers.get('content-length') || '0', 10);
          if (headerLen > 0) totals[idx] = headerLen;

          let bytes;
          if (resp.body && resp.body.getReader) {
            const reader = resp.body.getReader();
            const chunks = [];
            let received = 0;
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                chunks.push(value);
                received += value.byteLength;
                loaded[idx] = received;
                if (received > totals[idx]) totals[idx] = received;
                reportBytes();
              }
            }
            bytes = new Uint8Array(received);
            let offset = 0;
            for (const chunk of chunks) {
              bytes.set(chunk, offset);
              offset += chunk.byteLength;
            }
          } else {
            bytes = new Uint8Array(await resp.arrayBuffer());
            loaded[idx] = bytes.byteLength;
            totals[idx] = bytes.byteLength;
            reportBytes();
          }

          if (cache) {
            const contentType = resp.headers.get('content-type') || f.mime;
            const cacheResp = new Response(bytes, {
              status: 200,
              headers: {
                'Content-Type': contentType,
                'Cache-Control': 'public, max-age=31536000, immutable',
              },
            });
            await cache.put(f.url, cacheResp).catch(() => {});
          }

          return bytes.buffer;
        };

        // Download model.json + both shards + TF.js runtime IN PARALLEL!
        const [jsonBuf, b1, b2] = await Promise.all([
          fetchFileWithProgress(0),
          fetchFileWithProgress(1),
          fetchFileWithProgress(2),
          tfPromise,
        ]);

        const modelJson = JSON.parse(new TextDecoder().decode(jsonBuf));
        this._preloadedArtifacts = { modelJson, weightBuffer: concatBuffers([b1, b2]) };

        this._emitPreload({
          progress: 1,
          done: true,
          cached: false,
          text: '✅ 轻量体感引擎已就绪（已缓存在本机，下次打开秒开！）',
        });
        return true;
      } catch (err) {
        console.warn('[PoseTracker] preload failed:', err);
        this._emitPreload({ progress: 0, done: false, cached: false, text: '' });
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
          frameRate: { ideal: 30 },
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
      this.stream = await this._openCameraStream();

      this.video.srcObject = this.stream;
      await this.video.play();

      if (!this.model) {
        // Kick off or await parallel preload so we NEVER download model weights twice!
        if (!this._preloadPromise) {
          this.preload();
        }
        if (!this._preloadState.done) {
          progressListener = (st) => {
            if (onStatus && st.text) onStatus(st.text);
          };
          this._preloadProgressListeners.add(progressListener);
          if (onStatus) {
            onStatus(this._preloadState.text || '正在加载轻量体感模型（约 4.4 MB）...');
          }
          await this._preloadPromise;
        }

        if (onStatus) onStatus('正在初始化 GPU 姿态识别引擎...');
        await this._ensureTfRuntime();

        if (this._preloadedArtifacts) {
          const { modelJson, weightBuffer } = this._preloadedArtifacts;
          const weightSpecs = modelJson.weightsManifest[0].weights;
          const ioHandler = {
            load: async () => ({
              modelTopology: modelJson.modelTopology,
              format: modelJson.format,
              generatedBy: modelJson.generatedBy,
              convertedBy: modelJson.convertedBy,
              signature: modelJson.signature,
              userDefinedMetadata: modelJson.userDefinedMetadata,
              weightSpecs,
              weightData: weightBuffer.slice(0),
            }),
          };
          this.model = await this._loadGraphModel(ioHandler);
        } else {
          const modelUrl = new URL('models/movenet-v4/model.json', document.baseURI).href;
          this.model = await this._loadGraphModel(modelUrl);
        }

        // Single warmup inference to compile WebGL shaders before battle starts
        const tf = this._tf;
        const dummy = tf.zeros([1, INPUT_SIZE, INPUT_SIZE, 3], 'int32');
        const warmOut = this.model.execute(dummy);
        await warmOut.data();
        dummy.dispose();
        warmOut.dispose();
      }

      this.ready = true;
      this.active = true;
      this.calibrated = false;
      this.smoothLm = null;
      this.wristHistory = [];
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

    if (!this.active || !this.model || !this._tf || this.video.readyState < 2) {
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
      const vw = this.video.videoWidth || 640;
      const vh = this.video.videoHeight || 480;
      const side = Math.max(vw, vh);
      const scale = INPUT_SIZE / side;
      const dw = vw * scale;
      const dh = vh * scale;
      const dx = (INPUT_SIZE - dw) * 0.5;
      const dy = (INPUT_SIZE - dh) * 0.5;

      // Aspect-preserving letterbox draw onto 192x192 offscreen canvas (respects iOS Safari orientation!)
      const ictx = this._inputCtx;
      ictx.fillStyle = '#000';
      ictx.fillRect(0, 0, INPUT_SIZE, INPUT_SIZE);
      ictx.drawImage(this.video, dx, dy, dw, dh);

      const tf = this._tf;
      const outTensor = tf.tidy(() => {
        const img = tf.browser.fromPixels(this._inputCanvas);
        const batched = tf.expandDims(tf.cast(img, 'int32'), 0);
        return this.model.execute(batched);
      });

      const rawData = await outTensor.data();
      outTensor.dispose();

      if (!this.active) return;

      // Convert MoveNet [1, 1, 17, 3] (y, x, score) back from letterboxed 192x192 to original video [0..1]
      const keypoints = new Array(17);
      for (let i = 0; i < 17; i++) {
        const ky = rawData[i * 3];
        const kx = rawData[i * 3 + 1];
        const score = rawData[i * 3 + 2];
        const vx = clamp((kx * INPUT_SIZE - dx) / dw, 0, 1);
        const vy = clamp((ky * INPUT_SIZE - dy) / dh, 0, 1);
        keypoints[i] = { x: vx, y: vy, score };
      }

      this._processLandmarks(keypoints, frameDt);
      this._drawVisorOverlay();
    } catch (err) {
      console.error('[PoseTracker] inference error:', err);
      this.state.gestureLabel = '⚠️ 姿态识别帧异常，正在自动恢复...';
    } finally {
      this._inferring = false;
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
        const alpha = clamp(0.32 + delta * 3.8, 0.32, 0.68);
        s.mx += (m.mx - s.mx) * alpha;
        s.my += (m.my - s.my) * alpha;
        s.vis = s.vis * 0.35 + m.vis * 0.65;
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

    if ((ls.vis < 0.25 && rs.vis < 0.25) || dist2D(ls, rs) < 0.05) {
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
    const sw = Math.max(0.09, dist2D(ls, rs));

    if (!this.calibrated) {
      this.calib.centerX = centerX;
      this.calib.shoulderY = shoulderY;
      this.calib.shoulderWidth = sw;
      this.calibrated = true;
    }

    // Record smoothed wrist snapshot into rolling ~160ms history window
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
    const oldSnap = this.wristHistory[0];
    const recentDt = Math.max(0.02, snap.t - prevSnap.t);

    const leftSpeedNorm = Math.hypot(snap.l.mx - prevSnap.l.mx, snap.l.my - prevSnap.l.my) / (recentDt * sw);
    const rightSpeedNorm = Math.hypot(snap.r.mx - prevSnap.r.mx, snap.r.my - prevSnap.r.my) / (recentDt * sw);

    // --- 1. Transform Raise-Hand Ritual + Jump & Hands-Free Restart Gesture ---
    const oneHandHigh =
      (lw.my < nose.my - 0.08 * sw && lw.vis > 0.3) ||
      (rw.my < nose.my - 0.08 * sw && rw.vis > 0.3);
    if (oneHandHigh) {
      this.oneHandHighTime += frameDt;
    } else {
      this.oneHandHighTime = Math.max(0, this.oneHandHighTime - frameDt * 2.2);
    }
    this.state.transformRaiseProgress = clamp(this.oneHandHighTime / 0.85, 0, 1);

    const handsHigh =
      lw.my < nose.my - 0.14 * sw &&
      rw.my < nose.my - 0.14 * sw &&
      lw.vis > 0.32 &&
      rw.vis > 0.32;

    if (handsHigh) {
      this.handsHighHoldTime += frameDt;
    } else {
      this.handsHighHoldTime = Math.max(0, this.handsHighHoldTime - frameDt * 2.5);
    }
    this.state.handsRaisedProgress = clamp(this.handsHighHoldTime / 1.15, 0, 1);

    const shoulderRiseVel =
      this.prevShoulderY !== null ? (this.prevShoulderY - shoulderY) / frameDt : 0;
    const bodyHop =
      !this.state.beamActive &&
      shoulderY < this.calib.shoulderY - 0.34 * sw &&
      shoulderRiseVel > 0.48;

    if ((handsHigh || bodyHop) && this.jumpCooldown <= 0 && !this.state.beamActive) {
      this._pendingJump = true;
      this.jumpCooldown = 0.78;
      this._setBanner(handsHigh ? '🦘 双手高举 · 跳跃！' : '🦘 起跳躲避！', 'jump', 0.55);
    }

    // --- 2. RESPONSIVE SOLGENT BEAM POSE GEOMETRY (Evaluated first so entering L/X-pose never misfires as a punch!) ---
    const elbowsTracked = le.vis > 0.22 && re.vis > 0.22;
    const wristsVisOk =
      lw.vis > 0.14 &&
      rw.vis > 0.14 &&
      (lw.vis > 0.26 || rw.vis > 0.26 || elbowsTracked);

    // Allow the upright hand in classic Ultraman L-pose to reach forehead/above-nose height (as long as NOT both hands overhead!)
    const wristsInBeamZone =
      !handsHigh &&
      wristsVisOk &&
      lw.my < shoulderY + 0.88 * sw &&
      rw.my < shoulderY + 0.88 * sw &&
      lw.my > nose.my - 0.98 * sw &&
      rw.my > nose.my - 0.98 * sw;

    const forearmDist = segmentDistance2D(le.mx, le.my, lw.mx, lw.my, re.mx, re.my, rw.mx, rw.my);
    const wristDist = dist2D(lw, rw);
    const crossTol = this.beamMode ? 0.58 : 0.48;
    const forearmsCrossed =
      forearmDist < crossTol * sw ||
      wristDist < (this.beamMode ? 0.78 : 0.64) * sw ||
      (lw.mx > rw.mx - 0.14 * sw && Math.abs(lw.my - rw.my) < 0.78 * sw);

    // Classic Ultraman / Dyna Solgent Beam L-pose
    const rightVert = re.my - rw.my > 0.14 * sw && Math.abs(rw.mx - re.mx) < 0.72 * sw;
    const leftVert = le.my - lw.my > 0.14 * sw && Math.abs(lw.mx - le.mx) < 0.72 * sw;
    const lProx = this.beamMode ? 1.05 : 0.9;
    const lPoseCompact =
      (rightVert &&
        (dist2D(lw, re) < lProx * sw ||
          dist2D(lw, rw) < lProx * sw ||
          Math.abs(lw.mx - centerX) < 0.48 * sw)) ||
      (leftVert &&
        (dist2D(rw, le) < lProx * sw ||
          dist2D(rw, lw) < lProx * sw ||
          Math.abs(rw.mx - centerX) < 0.48 * sw));

    const wristsAtChestCenter =
      Math.abs(lw.mx - centerX) < 0.46 * sw &&
      Math.abs(rw.mx - centerX) < 0.46 * sw &&
      wristDist < (this.beamMode ? 0.92 : 0.76) * sw &&
      Math.abs(lw.my - shoulderY) < 0.72 * sw &&
      Math.abs(rw.my - shoulderY) < 0.72 * sw;

    const beamPoseGeometry = wristsInBeamZone && (forearmsCrossed || lPoseCompact || wristsAtChestCenter);

    // --- 3. ZERO-FALSE-POSITIVE PUNCH DETECTION (Multi-frame smoothed 2D displacement + arm extension!) ---
    if (snap.l.ext < 0.78 && leftSpeedNorm < 0.9) this.leftNeedsRetract = false;
    if (snap.r.ext < 0.78 && rightSpeedNorm < 0.9) this.rightNeedsRetract = false;

    if (!this.beamMode && !beamPoseGeometry && !this.state.beamActive && !handsHigh && this.wristHistory.length >= 4) {
      const checkDeliberatePunch = (cur, old, elbowLm, shoulderLm, speedNorm, cooldown, needsRetract) => {
        if (cooldown > 0 || needsRetract) return false;
        if (cur.vis < 0.36 || old.vis < 0.28 || elbowLm.vis < 0.28 || shoulderLm.vis < 0.28) {
          return false;
        }
        // Hand must be actively raised in combat zone (not hanging at sides or resting on desk!)
        if (cur.my > shoulderY + 0.62 * sw) return false;

        const disp2DNorm = Math.hypot(cur.mx - old.mx, cur.my - old.my) / sw;
        const extDelta = cur.ext - old.ext;

        const minDisp = this.barrageMode ? 0.29 : 0.38;
        const minSpeed = this.barrageMode ? 1.35 : 1.7;

        // Deliberate outward/upward/cross punch swing
        const clearSwing =
          disp2DNorm > minDisp &&
          speedNorm > minSpeed &&
          cur.ext > 0.74 &&
          extDelta > 0.08;

        // Crisp forward/rapid jab surge (even when punching toward camera with moderate 2D extension)
        const clearRapidJab =
          disp2DNorm > (this.barrageMode ? 0.34 : 0.44) &&
          speedNorm > (this.barrageMode ? 1.85 : 2.3) &&
          cur.ext > 0.52;

        return clearSwing || clearRapidJab;
      };

      const punchCd = this.barrageMode ? 0.34 : 0.48;

      if (
        checkDeliberatePunch(
          snap.l,
          oldSnap.l,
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
        this.punchSuppressBeamTimer = 0.42;
        this.beamHoldTime = 0;
        this._setBanner('🥊 左重拳光波！', 'punch', 0.42);
      } else if (
        checkDeliberatePunch(
          snap.r,
          oldSnap.r,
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
        this.punchSuppressBeamTimer = 0.42;
        this.beamHoldTime = 0;
        this._setBanner('🥊 右重拳光波！', 'punch', 0.42);
      }
    }

    // --- 4. SOLGENT BEAM CHARGE & LOCK ---
    const requiredHold = this.beamMode ? 0.15 : this.beamRequiredHoldSec;
    const maxStillSpeed = this.beamMode ? 2.4 : 1.65;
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
      this._setBanner('⚡ 索尔捷特光线发射中！', 'beam', 0.25);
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

  _drawVisorOverlay() {
    if (this.video.videoWidth > 0 && this.video.videoHeight > 0) {
      const isPortraitCam = this.video.videoHeight > this.video.videoWidth;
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
    ctx.drawImage(this.video, 0, 0, w, h);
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
