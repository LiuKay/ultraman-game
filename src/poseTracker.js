import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

// MediaPipe Pose Landmark Indices (Upper Body)
const LM = {
  NOSE: 0,
  L_SHOULDER: 11,
  R_SHOULDER: 12,
  L_ELBOW: 13,
  R_ELBOW: 14,
  L_WRIST: 15,
  R_WRIST: 16,
  L_HIP: 23,
  R_HIP: 24,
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

const ASSET_CACHE_NAME = 'ultraman-dyna-assets-v1';

// Tiny 16-byte WebAssembly module to check SIMD support (matches MediaPipe's own wasm selector)
function supportsWasmSimd() {
  try {
    return WebAssembly.validate(
      new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])
    );
  } catch {
    return false;
  }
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

    this.landmarker = null;
    this.stream = null;
    this.ready = false;
    this.active = false;
    this.loading = false;
    this.error = null;
    this._preloadPromise = null;
    this._preloadedModelBytes = null;
    this._preloadProgressListeners = new Set();
    this._preloadState = { progress: 0, done: false, cached: false, text: '' };

    this.lastVideoTime = -1;
    this.lastInferenceMs = 0;
    this.minInferenceIntervalMs = 32; // ~30 FPS pose tracking, keeping 3D at 60 FPS

    this.smoothLm = null;
    this.smoothWorld = null;
    this.wristHistory = []; // Rolling ~140ms history of smoothed wrists to completely eliminate single-frame jitter false punches!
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
    this.oneHandHighTime = 0; // For iconic opening transformation raise-hand ritual!
    this.barrageMode = false;
    this.beamMode = false; // Extra-sensitive beam priority mode during 5-star beam_clash!
    this.leftPunchCooldown = 0;
    this.rightPunchCooldown = 0;
    this.leftNeedsRetract = false;
    this.rightNeedsRetract = false;
    this.jumpCooldown = 0;
    this.gestureBannerTimer = 0;

    this.state = {
      detected: false,
      beamActive: false,
      beamChargeProgress: 0, // 0..1 while holding steady cross-arm pose
      punchTriggered: null, // 'left' | 'right' | null
      jumpTriggered: false,
      handsRaisedProgress: 0, // 0..1 for hands-free restart
      transformRaiseProgress: 0, // 0..1 raising right/either hand for Dyna transformation!
      gestureLabel: '等待识别上半身...',
      gestureAccent: 'idle', // idle | charge | beam | punch | jump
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

  // Silently preload MediaPipe WASM + pose model in background & persist into Cache Storage for instant repeat visits!
  preload(onProgress) {
    if (onProgress) {
      this._preloadProgressListeners.add(onProgress);
      if (this._preloadState.text) onProgress(this._preloadState);
    }
    if (this._preloadPromise) return this._preloadPromise;

    const wasmRoot = new URL('mediapipe/wasm', document.baseURI).href.replace(/\/$/, '');
    const modelUrl = new URL('mediapipe/pose_landmarker_lite.task', document.baseURI).href;
    const useSimd = supportsWasmSimd();
    const wasmJsUrl = `${wasmRoot}/${useSimd ? 'vision_wasm_internal.js' : 'vision_wasm_module_internal.js'}`;
    const wasmBinUrl = `${wasmRoot}/${useSimd ? 'vision_wasm_internal.wasm' : 'vision_wasm_module_internal.wasm'}`;

    const files = [
      { url: wasmJsUrl, approxBytes: 340 * 1024, mime: 'application/javascript', isModel: false },
      { url: modelUrl, approxBytes: 5.5 * 1024 * 1024, mime: 'application/octet-stream', isModel: true },
      { url: wasmBinUrl, approxBytes: 14.2 * 1024 * 1024, mime: 'application/wasm', isModel: false },
    ];

    this._preloadPromise = (async () => {
      try {
        const cache =
          typeof window !== 'undefined' && 'caches' in window && window.isSecureContext
            ? await window.caches.open(ASSET_CACHE_NAME).catch(() => null)
            : null;

        // Fast-path: check if all 3 files are already persisted in Cache Storage!
        if (cache) {
          const matches = await Promise.all(files.map((f) => cache.match(f.url)));
          if (matches.every(Boolean)) {
            const modelResp = matches[1];
            this._preloadedModelBytes = new Uint8Array(await modelResp.arrayBuffer());
            this._emitPreload({
              progress: 1,
              done: true,
              cached: true,
              text: '⚡ 体感引擎已从本机缓存就绪（无需等待，秒开！）',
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
            text: `⚡ 后台预加载体感引擎中 ${Math.round(pct * 100)}%（首次加载会自动缓存至本机，下次秒开）`,
          });
        };

        reportBytes();

        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          if (cache) {
            const hit = await cache.match(f.url);
            if (hit) {
              if (f.isModel) {
                this._preloadedModelBytes = new Uint8Array(await hit.arrayBuffer());
              }
              loaded[i] = totals[i];
              reportBytes();
              continue;
            }
          }

          const resp = await fetch(f.url, { cache: 'force-cache' });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

          const headerLen = parseInt(resp.headers.get('content-length') || '0', 10);
          if (headerLen > 0) totals[i] = headerLen;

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
                loaded[i] = received;
                if (received > totals[i]) totals[i] = received;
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
            loaded[i] = bytes.byteLength;
            totals[i] = bytes.byteLength;
            reportBytes();
          }

          if (f.isModel) {
            this._preloadedModelBytes = bytes;
          }

          // Persist into Cache Storage with accurate MIME type (especially application/wasm!)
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
        }

        this._emitPreload({
          progress: 1,
          done: true,
          cached: false,
          text: '✅ 体感引擎预加载完成（已缓存在本机，下次打开秒开！）',
        });
        return true;
      } catch {
        // Non-fatal: enable() will still fetch directly if preload fails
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
        // Don't retry if user explicitly denied permission or no camera hardware exists
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError' || err?.name === 'NotFoundError') {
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

      if (!this.landmarker) {
        // Await background preload if in progress so we never trigger duplicate 20 MB downloads!
        if (this._preloadPromise && !this._preloadState.done) {
          progressListener = (st) => {
            if (onStatus && st.text) onStatus(st.text);
          };
          this._preloadProgressListeners.add(progressListener);
          if (onStatus && this._preloadState.text) {
            onStatus(this._preloadState.text);
          } else if (onStatus) {
            onStatus('正在下载 AI 姿态识别引擎（首次需几秒，后续秒开）...');
          }
          await this._preloadPromise;
        }

        if (onStatus) onStatus('正在初始化人体骨骼识别模型...');
        const wasmRoot = new URL('mediapipe/wasm', document.baseURI).href.replace(/\/$/, '');
        const modelUrl = new URL('mediapipe/pose_landmarker_lite.task', document.baseURI).href;
        const vision = await FilesetResolver.forVisionTasks(wasmRoot);

        const buildOptions = (delegate) => ({
          baseOptions: this._preloadedModelBytes
            ? { modelAssetBuffer: this._preloadedModelBytes.slice(), delegate }
            : { modelAssetPath: modelUrl, delegate },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });

        try {
          this.landmarker = await PoseLandmarker.createFromOptions(vision, buildOptions('GPU'));
        } catch {
          this.landmarker = await PoseLandmarker.createFromOptions(vision, buildOptions('CPU'));
        }
      }

      this.ready = true;
      this.active = true;
      this.calibrated = false;
      this.smoothLm = null;
      this.smoothWorld = null;
      this.wristHistory = [];
      this.beamHoldTime = 0;
      this.beamReleaseGrace = 0;
      this.punchSuppressBeamTimer = 0;
      this.leftNeedsRetract = false;
      this.rightNeedsRetract = false;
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
    // Reset one-shot triggers each render frame
    this.state.punchTriggered = null;
    this.state.jumpTriggered = false;

    if (this.leftPunchCooldown > 0) this.leftPunchCooldown -= dt;
    if (this.rightPunchCooldown > 0) this.rightPunchCooldown -= dt;
    if (this.jumpCooldown > 0) this.jumpCooldown -= dt;
    if (this.punchSuppressBeamTimer > 0) this.punchSuppressBeamTimer -= dt;
    if (this.gestureBannerTimer > 0) this.gestureBannerTimer -= dt;

    if (!this.active || !this.landmarker || this.video.readyState < 2) {
      return this.state;
    }

    const nowMs = performance.now();
    if (
      this.video.currentTime !== this.lastVideoTime &&
      nowMs - this.lastInferenceMs >= this.minInferenceIntervalMs
    ) {
      const frameDt = Math.max(0.016, Math.min(0.12, (nowMs - this.lastInferenceMs) / 1000));
      this.lastVideoTime = this.video.currentTime;
      this.lastInferenceMs = nowMs;

      const result = this.landmarker.detectForVideo(this.video, nowMs);
      if (result.landmarks && result.landmarks.length > 0) {
        const worldLm =
          result.worldLandmarks && result.worldLandmarks.length > 0 ? result.worldLandmarks[0] : null;
        this._processLandmarks(result.landmarks[0], worldLm, frameDt);
      } else {
        this.state.detected = false;
        this.state.beamActive = false;
        this.state.beamChargeProgress = 0;
        this.state.handsRaisedProgress = 0;
        this.beamHoldTime = 0;
        this.handsHighHoldTime = 0;
        this.wristHistory = [];
        this.state.avatarPose = null;
        this.state.gestureLabel = '未检测到上半身 · 请面对摄像头';
        this.state.gestureAccent = 'idle';
      }

      this._drawVisorOverlay();
    }

    return this.state;
  }

  _processLandmarks(raw, worldRaw, frameDt) {
    const mirrored = raw.map((pt) => ({
      mx: 1 - pt.x,
      my: pt.y,
      mz: pt.z,
      vis: pt.visibility ?? 1,
    }));

    if (!this.smoothLm) {
      this.smoothLm = mirrored.map((p) => ({ ...p }));
    } else {
      for (let i = 0; i < mirrored.length; i++) {
        const s = this.smoothLm[i];
        const m = mirrored[i];
        const delta = Math.hypot(m.mx - s.mx, m.my - s.my);
        const alpha = clamp(0.28 + delta * 3.8, 0.28, 0.65);
        s.mx += (m.mx - s.mx) * alpha;
        s.my += (m.my - s.my) * alpha;
        s.mz += (m.mz - s.mz) * alpha;
        s.vis = m.vis;
      }
    }

    // Smooth 3D worldLandmarks as well so depth jitter NEVER causes phantom punches!
    if (worldRaw) {
      if (!this.smoothWorld) {
        this.smoothWorld = worldRaw.map((p) => ({ x: p.x, y: p.y, z: p.z }));
      } else {
        for (let i = 0; i < worldRaw.length; i++) {
          const swP = this.smoothWorld[i];
          const wP = worldRaw[i];
          swP.x += (wP.x - swP.x) * 0.35;
          swP.y += (wP.y - swP.y) * 0.35;
          swP.z += (wP.z - swP.z) * 0.35;
        }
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

    if ((ls.vis < 0.4 && rs.vis < 0.4) || dist2D(ls, rs) < 0.05) {
      this.state.detected = false;
      this.wristHistory = [];
      this.state.gestureLabel = '请让双肩进入镜头范围';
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

    // Record smoothed wrist snapshot into rolling ~150ms history window
    const nowSec = performance.now() / 1000;
    const snap = {
      t: nowSec,
      l: {
        mx: lw.mx,
        my: lw.my,
        ext: Math.hypot(lw.mx - ls.mx, lw.my - ls.my) / sw,
        fwdM: this.smoothWorld ? this.smoothWorld[LM.L_SHOULDER].z - this.smoothWorld[LM.L_WRIST].z : 0,
        vis: lw.vis,
      },
      r: {
        mx: rw.mx,
        my: rw.my,
        ext: Math.hypot(rw.mx - rs.mx, rw.my - rs.my) / sw,
        fwdM: this.smoothWorld ? this.smoothWorld[LM.R_SHOULDER].z - this.smoothWorld[LM.R_WRIST].z : 0,
        vis: rw.vis,
      },
    };
    this.wristHistory.push(snap);
    // Keep last ~0.22s of history
    while (this.wristHistory.length > 8 && nowSec - this.wristHistory[0].t > 0.22) {
      this.wristHistory.shift();
    }

    // Measure smoothed wrist speed over the recent window (immune to 1-frame webcam jitter!)
    const prevSnap = this.wristHistory.length >= 2 ? this.wristHistory[this.wristHistory.length - 2] : snap;
    const oldSnap = this.wristHistory[0];
    const recentDt = Math.max(0.02, snap.t - prevSnap.t);
    const windowDt = Math.max(0.04, snap.t - oldSnap.t);

    const leftSpeedNorm = Math.hypot(snap.l.mx - prevSnap.l.mx, snap.l.my - prevSnap.l.my) / (recentDt * sw);
    const rightSpeedNorm = Math.hypot(snap.r.mx - prevSnap.r.mx, snap.r.my - prevSnap.r.my) / (recentDt * sw);

    // --- 1. Transform Raise-Hand Ritual + Jump & Hands-Free Restart Gesture ---
    const oneHandHigh =
      (lw.my < nose.my - 0.1 * sw && lw.vis > 0.5) ||
      (rw.my < nose.my - 0.1 * sw && rw.vis > 0.5);
    if (oneHandHigh) {
      this.oneHandHighTime += frameDt;
    } else {
      this.oneHandHighTime = Math.max(0, this.oneHandHighTime - frameDt * 2.2);
    }
    this.state.transformRaiseProgress = clamp(this.oneHandHighTime / 0.85, 0, 1);

    const handsHigh =
      lw.my < nose.my - 0.16 * sw &&
      rw.my < nose.my - 0.16 * sw &&
      lw.vis > 0.55 &&
      rw.vis > 0.55;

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
      shoulderY < this.calib.shoulderY - 0.36 * sw &&
      shoulderRiseVel > 0.5;

    if ((handsHigh || bodyHop) && this.jumpCooldown <= 0 && !this.state.beamActive) {
      this.state.jumpTriggered = true;
      this.jumpCooldown = 0.78;
      this._setBanner(handsHigh ? '🦘 双手高举 · 跳跃！' : '🦘 起跳躲避！', 'jump', 0.55);
    }

    // --- 2. RESPONSIVE SOLGENT BEAM POSE GEOMETRY (Evaluated first so entering L/X-pose never misfires as a punch!) ---
    // Note: When crossing forearms in front of chest, one wrist is often occluded by the other arm,
    // so MediaPipe wrist visibility drops to ~0.2-0.45. Rely on elbows + relaxed wrist visibility!
    const elbowsTracked = le.vis > 0.3 && re.vis > 0.3;
    const wristsVisOk =
      (lw.vis > 0.16 && rw.vis > 0.16) &&
      (lw.vis > 0.35 || rw.vis > 0.35 || elbowsTracked);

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
      // Left wrist crossed over past/onto right wrist in chest zone (mirrored: ls.mx < rs.mx)
      (lw.mx > rw.mx - 0.14 * sw && Math.abs(lw.my - rw.my) < 0.78 * sw);

    // Classic Ultraman / Dyna Solgent Beam L-pose (either arm vertical, other arm horizontal across chest/elbow)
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

    // Also accept compact chest-center T/X guard when both wrists are gathered in front of chest
    const wristsAtChestCenter =
      Math.abs(lw.mx - centerX) < 0.46 * sw &&
      Math.abs(rw.mx - centerX) < 0.46 * sw &&
      wristDist < (this.beamMode ? 0.92 : 0.76) * sw &&
      Math.abs(lw.my - shoulderY) < 0.72 * sw &&
      Math.abs(rw.my - shoulderY) < 0.72 * sw;

    const beamPoseGeometry = wristsInBeamZone && (forearmsCrossed || lPoseCompact || wristsAtChestCenter);

    // --- 3. ZERO-FALSE-POSITIVE PUNCH DETECTION (Multi-frame smoothed displacement + extension!) ---
    // Clear retract latch once arm settles or pulls back
    if (snap.l.fwdM < 0.22 && leftSpeedNorm < 0.9) this.leftNeedsRetract = false;
    if (snap.r.fwdM < 0.22 && rightSpeedNorm < 0.9) this.rightNeedsRetract = false;

    // Skip punch checks during beam_clash or while already forming the cross-arm/L-pose!
    if (!this.beamMode && !beamPoseGeometry && !this.state.beamActive && !handsHigh && this.wristHistory.length >= 4) {
      const checkDeliberatePunch = (sideKey, cur, old, elbowLm, shoulderLm, speedNorm, cooldown, needsRetract) => {
        if (cooldown > 0 || needsRetract) return false;
        // Require confident tracking on wrist, elbow, and shoulder (no occluded phantom triggers!)
        if (cur.vis < 0.65 || old.vis < 0.55 || elbowLm.vis < 0.55 || shoulderLm.vis < 0.55) {
          return false;
        }
        // Hand must be actively raised in combat zone (not hanging at sides or resting on desk!)
        if (cur.my > shoulderY + 0.58 * sw) return false;

        // Multi-frame smoothed 2D displacement & extension change over ~140ms
        const disp2DNorm = Math.hypot(cur.mx - old.mx, cur.my - old.my) / sw;
        const extDelta = cur.ext - old.ext;
        const fwdDeltaM = cur.fwdM - old.fwdM;
        const fwdVelMps = fwdDeltaM / windowDt;

        // Slightly snappier during barrage/boulder waves while STILL immune to stationary jitter!
        const minDisp = this.barrageMode ? 0.34 : 0.44;
        const minSpeed = this.barrageMode ? 1.45 : 1.85;
        const minFwdDelta = this.barrageMode ? 0.11 : 0.14;

        // Condition A: Clear deliberate forward punch toward camera (smoothed 3D depth thrust!)
        const clearForwardPunch =
          cur.fwdM > 0.26 &&
          fwdDeltaM > minFwdDelta &&
          fwdVelMps > (this.barrageMode ? 0.72 : 0.85);

        // Condition B: Clear big energetic outward/cross arm swing!
        const clearBigSwing =
          disp2DNorm > minDisp &&
          speedNorm > minSpeed &&
          cur.ext > 0.86 &&
          extDelta > 0.12;

        return clearForwardPunch || clearBigSwing;
      };

      const punchCd = this.barrageMode ? 0.34 : 0.5;

      if (
        checkDeliberatePunch(
          'l',
          snap.l,
          oldSnap.l,
          le,
          ls,
          leftSpeedNorm,
          this.leftPunchCooldown,
          this.leftNeedsRetract
        )
      ) {
        this.state.punchTriggered = 'left';
        this.leftPunchCooldown = punchCd;
        this.leftNeedsRetract = !this.barrageMode;
        this.punchSuppressBeamTimer = 0.42;
        this.beamHoldTime = 0;
        this._setBanner('🥊 左重拳光波！', 'punch', 0.42);
      } else if (
        checkDeliberatePunch(
          'r',
          snap.r,
          oldSnap.r,
          re,
          rs,
          rightSpeedNorm,
          this.rightPunchCooldown,
          this.rightNeedsRetract
        )
      ) {
        this.state.punchTriggered = 'right';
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
        // Gentle decay when adjusting pose slightly instead of wiping progress!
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

    // --- 4. Real-Time 3D Arm Directions & Joint Angles for Ultraman Dyna Mirroring ---
    this.state.avatarPose = this._computeAvatarPose(lm, this.smoothWorld, sw);
  }

  _computeAvatarPose(lm, worldRaw, sw) {
    const nose = lm[LM.NOSE];
    const ls = lm[LM.L_SHOULDER];
    const rs = lm[LM.R_SHOULDER];
    const le = lm[LM.L_ELBOW];
    const re = lm[LM.R_ELBOW];
    const lw = lm[LM.L_WRIST];
    const rw = lm[LM.R_WRIST];

    const shoulderMidX = (ls.mx + rs.mx) * 0.5;
    const shoulderAngle = Math.atan2(rs.my - ls.my, rs.mx - ls.mx);

    // Build true 3D character-local direction vectors (+X screen-left, +Y up, +Z forward toward Kaiju)
    // for the rigged .glb skeleton (aimRigLimb)!
    const getLocalDir = (a2D, b2D, aIdx, bIdx) => {
      if (worldRaw) {
        const aW = worldRaw[aIdx];
        const bW = worldRaw[bIdx];
        // In MediaPipe worldLandmarks: +x is viewer-right (mirror -> +X = screen-left means +dx),
        // wait: raw camera has person's LEFT on image right (+x). Wait: let's match mirrored 2D!
        // b2D.mx - a2D.mx > 0 means screen-RIGHT => Ultraman local -X!
        // b2D.my - a2D.my > 0 means screen-DOWN  => Ultraman local -Y!
        // bW.z - aW.z < 0 means FORWARD toward camera => Ultraman local +Z!
        const dx = -(b2D.mx - a2D.mx) / sw;
        const dy = -(b2D.my - a2D.my) / sw;
        const dz = -(bW.z - aW.z) * 3.2; // amplified slightly for lively forward reach!
        return normalize3(dx, dy, dz);
      }
      const dx = -(b2D.mx - a2D.mx) / sw;
      const dy = -(b2D.my - a2D.my) / sw;
      const dz = -(b2D.mz - a2D.mz) / sw;
      return normalize3(dx, dy, dz);
    };

    // Also compute Euler angles for built-in fallback Ultraman
    const solveArmEuler = (screenSide, localSide, shoulder, elbow, wrist, sIdx, eIdx) => {
      const dxOut = screenSide * (elbow.mx - shoulder.mx);
      const dyDown = elbow.my - shoulder.my;
      let dzForward = (shoulder.mz - elbow.mz) * 1.3;
      if (worldRaw) {
        dzForward = (worldRaw[sIdx].z - worldRaw[eIdx].z) * 1.5;
      }

      const sideLift = Math.atan2(Math.max(-0.25 * sw, dxOut), dyDown);
      const forwardPitch = clamp(
        Math.atan2(Math.max(0, dzForward), Math.max(0.08 * sw, Math.abs(dyDown))) * 1.25,
        0,
        1.6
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
      // True 3D model-space unit vectors for rigged .glb Ultraman Dyna!
      leftUpperDir: getLocalDir(ls, le, LM.L_SHOULDER, LM.L_ELBOW),
      leftLowerDir: getLocalDir(le, lw, LM.L_ELBOW, LM.L_WRIST),
      rightUpperDir: getLocalDir(rs, re, LM.R_SHOULDER, LM.R_ELBOW),
      rightLowerDir: getLocalDir(re, rw, LM.R_ELBOW, LM.R_WRIST),
      // Euler fallback for built-in procedural Dyna
      localPosXArm: solveArmEuler(-1, 1, ls, le, lw, LM.L_SHOULDER, LM.L_ELBOW),
      localNegXArm: solveArmEuler(1, -1, rs, re, rw, LM.R_SHOULDER, LM.R_ELBOW),
    };
  }

  _drawVisorOverlay() {
    // Match canvas aspect ratio to live camera stream (handles portrait iPad/phone front cameras cleanly!)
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

    // Draw mirrored webcam feed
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

      // Draw upper-body skeleton bones
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = this.state.beamActive ? 4.2 : 2.8;
      ctx.lineCap = 'round';
      for (const [i, j] of UPPER_CONNECTIONS) {
        const a = this.smoothLm[i];
        const b = this.smoothLm[j];
        if (a.vis < 0.3 || b.vis < 0.3) continue;
        ctx.beginPath();
        ctx.moveTo(a.mx * w, a.my * h);
        ctx.lineTo(b.mx * w, b.my * h);
        ctx.stroke();
      }

      // Cross-point flare while charging OR firing Solgent Beam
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
        if (pt.vis < 0.3) continue;
        const isWrist = idx === LM.L_WRIST || idx === LM.R_WRIST;
        ctx.fillStyle = isWrist ? '#ffffff' : accentColor;
        ctx.beginPath();
        ctx.arc(pt.mx * w, pt.my * h, isWrist ? 5 : 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Bottom Stationary Beam Charge Progress Bar (replaces old left/right steering bar!)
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
