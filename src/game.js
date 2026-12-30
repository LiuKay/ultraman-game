import * as THREE from 'three';
import { checkOfflineReady } from './assetUrls.js';
import { buildArena } from './arena.js';
import { SoundEngine } from './audio.js';
import { Kaiju } from './kaiju.js';
import { diagnoseCameraEnvironment, UpperBodyPoseTracker } from './poseTracker.js';
import { Ultraman } from './ultraman.js';
import { VFXManager } from './vfx.js';
import { VoiceManager } from './voice.js';

export class UltramanGame {
  constructor() {
    this.container = document.getElementById('canvas-container');
    this.sound = new SoundEngine();
    this.voice = new VoiceManager();

    this.mode = 'menu';
    this._lastMenuFrame = -Infinity;
    this.poseTracker = new UpperBodyPoseTracker(
      document.getElementById('webcam-video'),
      document.getElementById('pose-canvas')
    );
    this.motionEnabled = false;
    this._cacheUI();
    const canvas = document.createElement('canvas');
    this._bindEvents(canvas);
    this._initCameraPreload();

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.88;
    this.container.appendChild(this.renderer.domElement);

    // Scene & Camera (High-angle over-the-head fixed camera!)
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.5, 450);

    // World & Entities
    this.arena = buildArena(this.scene, this.renderer);
    this.vfx = new VFXManager(this.scene);
    this.ultraman = new Ultraman(this.scene);
    this.kaiju = new Kaiju(this.scene);

    // Game State: menu -> transform -> kaiju_intro -> playing -> victory / defeat
    this.elapsedTime = 0;
    this.matchTime = 0;
    this.introTimer = 0;
    this.clock = new THREE.Clock();

    // Fixed High-Angle Camera behind & above Ultraman's head (adapts automatically to iPad/phone portrait!)
    this.baseFov = 52;
    this.fixedCamPos = new THREE.Vector3(1.5, 11.8, 18.8);
    this.fixedCamLook = new THREE.Vector3(0, 3.8, -1.5);
    this._applyResponsiveCamera();
    this.camPos = this.fixedCamPos.clone();
    this.camLook = this.fixedCamLook.clone();
    this.shakeAmount = 0;

    // Arcade Wave Director State
    this.stars = 0; // 0..5 stars (each star = 20% ultimate gauge!)
    this.maxStars = 5;
    this.starPoints = 0; // 0..500 continuous points -> floor(starPoints / 100) lit stars
    this.waveType = 'barrage'; // barrage | throw | jump | beam_clash
    this.waveTimer = 0;
    this.waveSubTimer = 0;
    this.waveIndex = 0;
    this.bouldersLeftInWave = 0;
    this.slamsLeftInWave = 0;

    // Beam Clash Tug-of-War State (0 = Kaiju side wins, 1 = Ultraman overpowers Kaiju!)
    this.clashActive = false;
    this.clashProgress = 0.35;

    // Input fallback
    this.keys = new Set();
    this.beamHeld = false;

    // Match Stats
    this.stats = {
      comboCount: 0,
      maxCombo: 0,
      comboDecayTimer: 0,
      bouldersSmashed: 0,
      beamFinishers: 0,
    };
    this.beamSparkAccum = 0;
    this.alertTimer = 0;
    this.hitStopTimer = 0;
    this.endScreenReady = false;
    this.lastCheerCombo = 0;
    this.photoStudioMode = 'idle'; // idle | preview | captured
    this.photoSeqMemory = {};
    this._projVec = new THREE.Vector3();

    this._resetEntities();
    requestAnimationFrame(this._loop);
  }

  _cacheUI() {
    this.ui = {
      hud: document.getElementById('hud'),
      startOverlay: document.getElementById('start-overlay'),
      endOverlay: document.getElementById('end-overlay'),
      screenFlash: document.getElementById('screen-flash'),
      transformBanner: document.getElementById('transform-banner'),
      transformTitle: document.getElementById('transform-title'),
      transformFill: document.getElementById('transform-fill'),
      btnSkipTransform: document.getElementById('btn-skip-transform'),
      kaijuDossier: document.getElementById('kaiju-dossier'),
      btnStartMotion: document.getElementById('btn-start-motion'),
      btnStartKeyboard: document.getElementById('btn-start-keyboard'),
      btnImportGlb: document.getElementById('btn-import-glb'),
      inputGlbFile: document.getElementById('input-glb-file'),
      camStatusMsg: document.getElementById('cam-status-msg'),
      offlineStatus: document.getElementById('offline-status'),
      preloadBarWrap: document.getElementById('preload-bar-wrap'),
      preloadBarFill: document.getElementById('preload-bar-fill'),
      floatingLayer: document.getElementById('floating-layer'),
      handsfreeRestart: document.getElementById('handsfree-restart'),
      handsfreeFill: document.getElementById('handsfree-fill'),
      btnRestart: document.getElementById('btn-restart'),
      btnPhotoCard: document.getElementById('btn-photo-card'),
      photoPreviewWrap: document.getElementById('photo-preview-wrap'),
      photoStudioStatus: document.getElementById('photo-studio-status'),
      photoLiveCanvas: document.getElementById('photo-live-canvas'),
      photoPreviewImg: document.getElementById('photo-preview-img'),
      photoShutterFlash: document.getElementById('photo-shutter-flash'),
      photoFilenameTag: document.getElementById('photo-filename-tag'),
      btnSnapPhoto: document.getElementById('btn-snap-photo'),
      btnRetakePhoto: document.getElementById('btn-retake-photo'),
      btnClosePhoto: document.getElementById('btn-close-photo'),
      photoDownloadLink: document.getElementById('photo-download-link'),
      medalBadge: document.getElementById('medal-badge'),
      btnBeam: document.getElementById('btn-beam'),
      btnPunch: document.getElementById('btn-punch'),
      btnMute: document.getElementById('btn-mute'),
      btnCalibrate: document.getElementById('btn-calibrate'),
      btnToggleCam: document.getElementById('btn-toggle-cam'),
      btnEnableCamHud: document.getElementById('btn-enable-cam-hud'),
      motionVisor: document.getElementById('motion-visor'),
      visorDot: document.getElementById('visor-dot'),
      visorGestureLabel: document.getElementById('visor-gesture-label'),
      starGauge: document.getElementById('star-gauge'),
      starSlots: Array.from(document.querySelectorAll('#star-gauge .star-slot')),
      arcadeComboBox: document.getElementById('arcade-combo-box'),
      comboNum: document.getElementById('combo-num'),
      wavePrompt: document.getElementById('wave-prompt'),
      waveIcon: document.getElementById('wave-icon'),
      waveSub: document.getElementById('wave-sub'),
      waveTitle: document.getElementById('wave-title'),
      waveCountdown: document.getElementById('wave-countdown'),
      clashBarWrap: document.getElementById('clash-bar-wrap'),
      clashBarFill: document.getElementById('clash-bar-fill'),
      ultraHpBar: document.getElementById('ultra-hp-bar'),
      ultraHpGhost: document.getElementById('ultra-hp-ghost'),
      ultraHpText: document.getElementById('ultra-hp-text'),
      ultraEnergyText: document.getElementById('ultra-energy-text'),
      colorTimer: document.getElementById('color-timer'),
      pillBeamReady: document.getElementById('pill-beam-ready'),
      kaijuHpBar: document.getElementById('kaiju-hp-bar'),
      kaijuHpGhost: document.getElementById('kaiju-hp-ghost'),
      kaijuHpText: document.getElementById('kaiju-hp-text'),
      kaijuPhaseTag: document.getElementById('kaiju-phase-tag'),
      kaijuTelegraph: document.getElementById('kaiju-telegraph'),
      matchTimer: document.getElementById('match-timer'),
      alertBanner: document.getElementById('alert-banner'),
      endEyebrow: document.getElementById('end-eyebrow'),
      endTitle: document.getElementById('end-title'),
      endDesc: document.getElementById('end-desc'),
      statCombo: document.getElementById('stat-combo'),
      statBoulders: document.getElementById('stat-boulders'),
      statBeams: document.getElementById('stat-beams'),
    };
  }

  _applyResponsiveCamera() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera.aspect = aspect;
    if (aspect < 1.0) {
      // Portrait phone / vertical iPad: widen FOV & pull back gently so outstretched arms + Kaiju stay fully framed!
      this.baseFov = Math.min(74, Math.max(54, Math.round(52 / Math.max(0.66, aspect))));
      this.fixedCamPos.set(1.2, 12.6, 21.8);
      this.fixedCamLook.set(0, 3.8, -1.6);
    } else if (aspect < 1.38) {
      // Square-ish iPad landscape (4:3): slightly wider FOV for full arm swing visibility
      this.baseFov = 56;
      this.fixedCamPos.set(1.5, 12.0, 19.6);
      this.fixedCamLook.set(0, 3.8, -1.5);
    } else {
      // Widescreen desktop / tablet
      this.baseFov = 52;
      this.fixedCamPos.set(1.5, 11.8, 18.8);
      this.fixedCamLook.set(0, 3.8, -1.5);
    }
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  _unlockAudioOnGesture() {
    this.sound.init();
    this.voice.unlock(this.sound.ctx);
  }

  _bindEvents(canvas) {
    const handleResize = () => {
      this._applyResponsiveCamera();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', () => setTimeout(handleResize, 120));

    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
        e.preventDefault();
      }
      this.keys.add(code);

      if (code === 'KeyR' && this.mode !== 'menu') {
        this.startFlow();
        return;
      }
      if (code === 'KeyC' && this.motionEnabled) {
        this.poseTracker.calibrate();
        this._showAlert('姿态已重新校准', 1.2);
        return;
      }
      if (this.mode === 'transform' && code === 'Space') {
        this._completeTransformation();
        return;
      }
      if (this.mode !== 'playing') return;

      if (code === 'Space') {
        this._triggerJump();
      }
      if (code === 'KeyJ') {
        this._triggerMelee();
      }
      if (code === 'KeyK' || code === 'KeyF') {
        this.beamHeld = true;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyK' || e.code === 'KeyF') {
        this.beamHeld = false;
      }
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.beamHeld = false;
    });

    // Mouse combat controls (disabled during webcam motion mode so clicks never cause phantom attacks!)
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => {
      if (this.mode !== 'playing' || this.motionEnabled) return;
      this.sound.init();
      if (e.button === 0) {
        this._triggerMelee();
      } else if (e.button === 2) {
        this.beamHeld = true;
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) {
        this.beamHeld = false;
      }
    });

    // Start Screen Buttons
    this.ui.btnStartMotion.addEventListener('click', () => this._startWithMotion());
    this.ui.btnStartKeyboard.addEventListener('click', () => {
      this._unlockAudioOnGesture();
      this._setMotionUI(false);
      this.startFlow();
    });
    this.ui.btnSkipTransform.addEventListener('click', () => {
      this._unlockAudioOnGesture();
      if (this.mode === 'transform') this._completeTransformation();
    });

    // External .glb / .gltf Model Import
    const handleGLBFile = async (file) => {
      if (!file) return;
      this.ui.camStatusMsg.className = 'cam-status-msg';
      this.ui.camStatusMsg.textContent = `正在加载高精度模型 ${file.name}...`;
      try {
        const loaded = await this.ultraman.loadGLBFromFile(file);
        const rigMsg = loaded.hasRig
          ? `已绑定 ${loaded.boneCount} 根骨骼（支持体感同步）`
          : '静态模型已载入';
        this.ui.camStatusMsg.className = 'cam-status-msg ok';
        this.ui.camStatusMsg.textContent = `✅ 模型替换成功：${file.name} · ${rigMsg}`;
        this._showAlert(`已加载 3D 模型：${file.name}`, 2.4);
      } catch (err) {
        this.ui.camStatusMsg.className = 'cam-status-msg error';
        this.ui.camStatusMsg.textContent = `模型加载失败：${err?.message || '请确认是有效的 .glb 文件'}`;
      }
    };

    this.ui.btnImportGlb.addEventListener('click', () => this.ui.inputGlbFile.click());
    this.ui.inputGlbFile.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      handleGLBFile(file);
      e.target.value = '';
    });

    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      const file = e.dataTransfer?.files?.[0];
      if (file && /\.(glb|gltf)$/i.test(file.name)) {
        handleGLBFile(file);
      }
    });

    this.ui.btnRestart.addEventListener('click', () => {
      this._unlockAudioOnGesture();
      this.startFlow();
    });
    this.ui.btnPhotoCard.addEventListener('click', () => this._openPhotoPreview());
    this.ui.btnSnapPhoto.addEventListener('click', () => this._snapHeroPhoto());
    this.ui.btnRetakePhoto.addEventListener('click', () => this._openPhotoPreview());
    this.ui.btnClosePhoto.addEventListener('click', () => this._closePhotoStudio());

    // Motion Visor Buttons
    this.ui.btnCalibrate.addEventListener('click', () => {
      if (this.poseTracker.calibrate()) {
        this._showAlert('姿态校准完成！', 1.2);
      }
    });

    this.ui.btnToggleCam.addEventListener('click', () => {
      this.poseTracker.disable();
      this.motionEnabled = false;
      this.ultraman.motionPose = null;
      this._setMotionUI(false);
      this._showAlert('已切换为键鼠模式', 1.4);
    });

    this.ui.btnEnableCamHud.addEventListener('click', async () => {
      this._unlockAudioOnGesture();
      this.ui.btnEnableCamHud.disabled = true;
      this.ui.btnEnableCamHud.textContent = '正在开启摄像头...';
      const ok = await this.poseTracker.enable((msg) => {
        this._showAlert(msg, 2.0);
      });
      this.ui.btnEnableCamHud.disabled = false;
      this.ui.btnEnableCamHud.textContent = '📷 开启体感摄像头';
      if (ok) {
        this.motionEnabled = true;
        this._setMotionUI(true);
        this._showAlert('体感捕捉已激活！', 2.0);
      }
    });

    this.ui.btnPunch.addEventListener('click', () => {
      this._unlockAudioOnGesture();
      if (this.mode === 'playing') this._triggerMelee();
    });

    const startBeamBtn = (e) => {
      e.preventDefault();
      if (this.mode === 'playing') {
        this._unlockAudioOnGesture();
        this.beamHeld = true;
      }
    };
    const endBeamBtn = () => {
      this.beamHeld = false;
    };
    this.ui.btnBeam.addEventListener('mousedown', startBeamBtn);
    this.ui.btnBeam.addEventListener('touchstart', startBeamBtn, { passive: false });
    window.addEventListener('mouseup', endBeamBtn);
    window.addEventListener('touchend', endBeamBtn);

    this.ui.btnMute.addEventListener('click', () => {
      this._unlockAudioOnGesture();
      const muted = this.sound.toggleMute();
      this.voice.setMuted(muted);
      this.ui.btnMute.textContent = muted ? '🔇 静音' : '🔊 声音';
    });
  }

  _initCameraPreload() {
    const env = diagnoseCameraEnvironment();
    if (!env.supported) {
      this.ui.camStatusMsg.className = 'cam-status-msg error';
      this.ui.camStatusMsg.textContent = `⚠️ ${env.reason}`;
      return;
    }

    // Start silent background preload right away while the user reads the start screen!
    this.poseTracker.preload((st) => {
      if (st.done) this._checkOfflineStatus();
      if (this.mode !== 'menu') return;
      if (!this.poseTracker.loading && st.text) {
        this.ui.camStatusMsg.className = st.done ? 'cam-status-msg ok' : 'cam-status-msg';
        this.ui.camStatusMsg.textContent = st.text;
      }
      if (!st.progress) this.ui.preloadBarWrap.classList.add('hidden');
      if (st.progress > 0 && !st.done) {
        this.ui.preloadBarWrap.classList.remove('hidden');
        this.ui.preloadBarFill.style.width = `${Math.round(st.progress * 100)}%`;
      } else if (st.done) {
        this.ui.preloadBarFill.style.width = '100%';
        this.voice.prefetchRemaining();
        setTimeout(() => {
          this.ui.preloadBarWrap.classList.add('hidden');
        }, 700);
      }
    });
  }

  async _checkOfflineStatus() {
    try {
      navigator.storage?.persist?.()?.catch(() => {});
      await this.ultraman.defaultModelReady;
      if (!(await checkOfflineReady())) return;
      this.ui.offlineStatus.textContent = '体感和角色模型已缓存至本机';
      if (!navigator.serviceWorker) return;
      const registration = await navigator.serviceWorker.ready;
      if (await caches.match(registration.scope, { cacheName: 'ultraman-dyna-app-v4' })) {
        this.ui.offlineStatus.textContent = '已缓存至本机，下次可离线打开';
      }
    } catch { /* Storage permissions must never block gameplay. */ }
  }

  async _startWithMotion() {
    this._unlockAudioOnGesture();
    this.ui.btnStartMotion.disabled = true;
    this.ui.btnStartMotion.textContent = '正在启动体感识别...';
    this.ui.camStatusMsg.className = 'cam-status-msg';

    const ok = await this.poseTracker.enable((status) => {
      this.ui.camStatusMsg.textContent = status;
    });

    this.ui.btnStartMotion.disabled = false;
    this.ui.btnStartMotion.textContent = '📷 开启摄像头 · 变身出击';

    if (ok) {
      this.motionEnabled = true;
      this.ui.camStatusMsg.className = 'cam-status-msg ok';
      this._setMotionUI(true);
      this.startFlow();
    } else {
      this.motionEnabled = false;
      this.ui.camStatusMsg.className = 'cam-status-msg error';
    }
  }

  _setMotionUI(isMotion) {
    this.ui.motionVisor.classList.toggle('hidden', !isMotion);
    this.ui.btnEnableCamHud.classList.toggle('hidden', isMotion);
    this.ui.btnBeam.classList.toggle('hidden', isMotion);
    this.ui.btnPunch.classList.toggle('hidden', isMotion);
  }

  _resetEntities() {
    this.ultraman.reset();
    this.kaiju.reset();
    this.vfx.clear();
    this.beamHeld = false;
    this.sound.stopBeam();
    this.matchTime = 0;
    this.shakeAmount = 0;
    this.hitStopTimer = 0;
    this.endScreenReady = false;
    this.starPoints = 0;
    this.stars = 0;
    this.waveIndex = 0;
    this.clashActive = false;
    this.clashProgress = 0.35;
    this.lastCheerCombo = 0;
    this.photoStudioMode = 'idle';
    this.poseTracker.setBarrageMode(false);
    this.poseTracker.setBeamMode(false);
    this.ui.floatingLayer.innerHTML = '';
    this.ui.handsfreeFill.style.width = '0%';
    this.ui.photoPreviewWrap.classList.add('hidden');
    this.ui.kaijuDossier.classList.add('hidden');
    this.ui.wavePrompt.classList.add('hidden');
    this.stats = {
      comboCount: 0,
      maxCombo: 0,
      comboDecayTimer: 0,
      bouldersSmashed: 0,
      beamFinishers: 0,
    };
    this._syncHUD();
  }

  // Step 1 of Arcade Flow: Opening Transformation Ritual!
  startFlow() {
    if (this.mode === 'menu') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.needsUpdate = true;
      // Recompile shaders cached during shadow-free menu rendering so battle shadows render cleanly
      this.scene.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.needsUpdate = true;
      });
    }
    this._unlockAudioOnGesture();
    this.voice.prefetchRemaining();
    this._resetEntities();
    this.ui.startOverlay.classList.add('hidden');
    this.ui.endOverlay.classList.add('hidden');
    this.ui.hud.classList.remove('hidden');

    this.mode = 'transform';
    this.ultraman.isTransforming = true;
    this.ultraman.transformProgress = 0;
    this.kaiju.group.visible = false;
    this.ui.transformBanner.classList.remove('hidden');
    this.ui.transformFill.style.width = '0%';
    this.ui.transformTitle.textContent = this.motionEnabled
      ? '✨ 高举一只手，变身戴拿奥特曼！'
      : '✨ 点击下方或按 Space，变身戴拿奥特曼！';

    this.voice.play('transform_prompt', true);
  }

  _triggerScreenFlash() {
    this.ui.screenFlash.classList.add('active');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        this.ui.screenFlash.classList.remove('active');
      });
    });
  }

  // Step 2 of Arcade Flow: Golden Flash Landing + Kaiju Dossier Entrance!
  _completeTransformation() {
    this.ultraman.isTransforming = false;
    this.ultraman.transformGroup.visible = false;
    this.ui.transformBanner.classList.add('hidden');

    this._triggerScreenFlash();
    this.sound.playTransformFlash();
    this.voice.play('transform_done', true);

    this.ultraman.position.y = 4.5;
    this.ultraman.velocity.y = -8;
    this.ultraman.onGround = false;
    this.vfx.spawnShockwave(this.ultraman.position, 16, 28, 0xffe46b, false);
    this.vfx.spawnSparks(this.ultraman.position.clone().add(new THREE.Vector3(0, 4, 0)), 0xffe46b, 26, 20);
    this.shakeAmount = 0.7;

    this.mode = 'kaiju_intro';
    this.introTimer = 2.6;
    this.kaiju.group.visible = true;
    this.ui.kaijuDossier.classList.remove('hidden');
    setTimeout(() => {
      if (this.mode === 'kaiju_intro') {
        this.sound.playKaijuRoar();
        this.voice.play('kaiju_appear', true);
      }
    }, 900);
  }

  _beginArcadeBattle() {
    this.mode = 'playing';
    this.ui.kaijuDossier.classList.add('hidden');
    this.ui.wavePrompt.classList.remove('hidden');
    if (this.motionEnabled) {
      this.poseTracker.calibrate();
    }
    this._startNextWave('barrage');
  }

  // --- Arcade Interactive Wave Director ---
  _addStarPoints(pts, feedbackPos = null) {
    if (this.waveType === 'beam_clash') return;
    const prevStars = this.stars;
    this.starPoints = Math.min(500, this.starPoints + pts);
    this.stars = Math.floor(this.starPoints / 100);
    this.ultraman.energy = (this.starPoints / 500) * 100;

    if (this.stars > prevStars) {
      this.sound.playStarEarned();
      if (feedbackPos) {
        this._spawnFloatingText(
          feedbackPos.clone().add(new THREE.Vector3(0, 1.4, 0)),
          `★ 获得能量星 (${this.stars}/5)!`,
          'crit'
        );
      }
      if (this.stars >= this.maxStars) {
        this._startNextWave('beam_clash');
      }
    }
  }

  _startNextWave(forcedType = null) {
    this.clashActive = false;
    this.kaiju.setBeamClashPose(false);
    this.vfx.updateBeamClash(false, this.kaiju.getMouthWorld(), this.kaiju.getCenterWorld(), this.elapsedTime);

    let next = forcedType;
    if (!next) {
      if (this.stars >= this.maxStars) {
        next = 'beam_clash';
      } else {
        const cycle = ['barrage', 'throw', 'jump'];
        next = cycle[this.waveIndex % cycle.length];
        this.waveIndex += 1;
      }
    }

    this.waveType = next;
    this.poseTracker.setBeamMode(next === 'beam_clash');
    this.ui.clashBarWrap.classList.add('hidden');
    this.ui.wavePrompt.className = 'wave-prompt';

    if (next === 'barrage') {
      this.waveTimer = 8.5;
      this.waveSubTimer = 3.2;
      this.poseTracker.setBarrageMode(true);
      this.ui.waveIcon.textContent = '🥊';
      this.ui.waveSub.textContent = '连打攻击回合 · 攒满 5 颗星！';
      this.ui.waveTitle.textContent = '双手交替向前挥动！发射能量光弹！';
      this.voice.play('wave_barrage', true);
    } else if (next === 'throw') {
      this.waveTimer = 9.5;
      this.waveSubTimer = 0.6;
      this.bouldersLeftInWave = 3;
      this.poseTracker.setBarrageMode(true);
      this.ui.wavePrompt.classList.add('wave-throw');
      this.ui.waveIcon.textContent = '💥';
      this.ui.waveSub.textContent = '怪兽反击 · 拦截互动！';
      this.ui.waveTitle.textContent = '怪兽扔巨石来啦！快挥手把巨石打碎！';
      this.voice.play('wave_throw', true);
    } else if (next === 'jump') {
      this.waveTimer = 7.5;
      this.waveSubTimer = 0.7;
      this.slamsLeftInWave = 2;
      this.poseTracker.setBarrageMode(false);
      this.ui.wavePrompt.classList.add('wave-jump');
      this.ui.waveIcon.textContent = '🙌';
      this.ui.waveSub.textContent = '躲避挑战 · 跳起来拿星星！';
      this.ui.waveTitle.textContent = '地震波来啦！双手高举跳起来躲开！';
      this.voice.play('wave_jump', true);
    } else if (next === 'beam_clash') {
      this.waveTimer = 11.0;
      this.clashActive = false;
      this.clashProgress = 0.36;
      this.poseTracker.setBarrageMode(false);
      this.ultraman.energy = 100;
      this.ui.wavePrompt.classList.add('wave-beam');
      this.ui.waveIcon.textContent = '⚡';
      this.ui.waveSub.textContent = '★★★★★ 满星必杀时刻！';
      this.ui.waveTitle.textContent = '摆出十字 / L 手势不动，发射索尔捷特光线！';
      this.ui.clashBarWrap.classList.remove('hidden');
      this.ui.clashBarFill.style.width = '36%';
      this.voice.play('wave_beam', true);
    }
  }

  _updateWaveDirector(dt) {
    if (this.kaiju.state === 'dead') return;
    if (this.kaiju.state === 'regen') return;

    this.waveTimer -= dt;
    this.ui.waveCountdown.textContent = Math.max(1, Math.ceil(this.waveTimer)).toString();

    if (this.waveType === 'barrage') {
      this.waveSubTimer -= dt;
      if (this.waveSubTimer <= 0) {
        this.waveSubTimer = 4.2;
        this.kaiju.commandFireballVolley(1);
      }
      if (this.waveTimer <= 0) {
        this._startNextWave();
      }
    } else if (this.waveType === 'throw') {
      this.waveSubTimer -= dt;
      if (this.waveSubTimer <= 0 && this.bouldersLeftInWave > 0 && this.kaiju.state === 'idle') {
        this.bouldersLeftInWave -= 1;
        this.waveSubTimer = 2.6;
        this.sound.playKaijuRoar();
        this.kaiju.commandBoulderThrow();
      }
      if (
        this.waveTimer <= 0 ||
        (this.bouldersLeftInWave === 0 &&
          this.vfx.boulders.length === 0 &&
          this.kaiju.state === 'idle' &&
          this.waveTimer < 3.0)
      ) {
        this._startNextWave();
      }
    } else if (this.waveType === 'jump') {
      this.waveSubTimer -= dt;
      if (this.waveSubTimer <= 0 && this.slamsLeftInWave > 0 && this.kaiju.state === 'idle') {
        this.slamsLeftInWave -= 1;
        this.waveSubTimer = 3.1;
        this.sound.playKaijuRoar();
        this.kaiju.commandGroundSlam();
      }
      if (this.waveTimer <= 0) {
        this._startNextWave();
      }
    } else if (this.waveType === 'beam_clash') {
      if (this.ultraman.isFiringBeam) {
        if (!this.clashActive) {
          this.clashActive = true;
          this.kaiju.setBeamClashPose(true);
          this.sound.playKaijuRoar();
        }
        this.clashProgress = Math.min(1.0, this.clashProgress + dt * 0.28);
        this.ui.clashBarFill.style.width = `${Math.round(this.clashProgress * 100)}%`;

        if (this.clashProgress >= 1.0) {
          this._finishBeamClashVictory();
        }
      } else if (this.clashActive) {
        this.clashProgress = Math.max(0.25, this.clashProgress - dt * 0.14);
        this.ui.clashBarFill.style.width = `${Math.round(this.clashProgress * 100)}%`;
      }

      if (this.waveTimer <= 0 && !this.ultraman.isFiringBeam) {
        this.starPoints = 400;
        this.stars = 4;
        this._startNextWave('barrage');
      }
    }
  }

  _finishBeamClashVictory() {
    this.clashActive = false;
    this.kaiju.setBeamClashPose(false);
    this.vfx.updateBeamClash(false, this.kaiju.getMouthWorld(), this.kaiju.getCenterWorld(), this.elapsedTime);
    this.ultraman.isFiringBeam = false;
    this.sound.stopBeam();

    this.starPoints = 0;
    this.stars = 0;
    this.ultraman.energy = 0;
    this.stats.beamFinishers += 1;

    const kaijuCenter = this.kaiju.getCenterWorld();
    const bigDmg = 950;
    this.sound.playExplosion(true);
    this.voice.play('beam_hit', true);
    this.vfx.spawnExplosion(kaijuCenter, 6.2, 0x38f2ff);
    this.vfx.spawnSparks(kaijuCenter, 0xffe46b, 32, 24);
    this.vfx.spawnShockwave(this.kaiju.position, 26, 30, 0x38f2ff, false);
    this.shakeAmount = 1.25;
    this.hitStopTimer = 0.08;
    this._spawnFloatingText(
      kaijuCenter.clone().add(new THREE.Vector3(0, 1.5, 0)),
      `⚡ 必杀重创 -${bigDmg}!`,
      'crit'
    );
    this._registerHit();

    const wasRegen = this.kaiju.state === 'regen';
    const killed = this.kaiju.takeDamage(bigDmg, true);
    if (killed) {
      this._endBattle(true);
      return;
    }

    if (!wasRegen && this.kaiju.state === 'regen') {
      this._showAlert('✨ 怪兽能量再生 · 准备下一回合！', 2.6);
      this.voice.play('kaiju_regen', true);
    }
    this._startNextWave('barrage');
  }

  _showAlert(text, duration = 1.6) {
    this.ui.alertBanner.textContent = text;
    this.ui.alertBanner.classList.remove('hidden');
    this.alertTimer = duration;
  }

  _spawnFloatingText(worldPos, text, type = 'melee') {
    this._projVec.copy(worldPos);
    this._projVec.project(this.camera);
    if (this._projVec.z > 1) return;
    const x = (this._projVec.x * 0.5 + 0.5) * window.innerWidth + (Math.random() - 0.5) * 34;
    const y = (-this._projVec.y * 0.5 + 0.5) * window.innerHeight + (Math.random() - 0.5) * 20;

    const el = document.createElement('div');
    el.className = `float-num ${type}`;
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    this.ui.floatingLayer.appendChild(el);
    setTimeout(() => el.remove(), 790);
  }

  _triggerJump() {
    if (this.ultraman.onGround && !this.ultraman.isFiringBeam) {
      this.ultraman.velocity.y = 19.5;
      this.ultraman.onGround = false;
      this.sound.playJump();
    }
  }

  _triggerMelee(preferredHand = null) {
    if (this.ultraman.startMelee(preferredHand)) {
      this.ultraman.facingYaw = Math.PI;
      this.ultraman.group.rotation.y = Math.PI;
      this.sound.playPunch(this.ultraman.attackCombo === 3);
    }
  }

  _registerHit() {
    this.stats.comboCount += 1;
    this.stats.comboDecayTimer = 3.2;
    if (this.stats.comboCount > this.stats.maxCombo) {
      this.stats.maxCombo = this.stats.comboCount;
    }

    this.ui.arcadeComboBox.classList.remove('pop');
    void this.ui.arcadeComboBox.offsetWidth;
    this.ui.arcadeComboBox.classList.add('pop');

    if (
      (this.stats.comboCount === 12 || this.stats.comboCount === 25 || this.stats.comboCount === 40) &&
      this.stats.comboCount !== this.lastCheerCombo
    ) {
      this.lastCheerCombo = this.stats.comboCount;
      this.voice.play('cheer_great');
    }
  }

  _handlePlayerHit(damage) {
    if (this.mode !== 'playing') return;

    if (this.ultraman.isShielding && this.ultraman.invulnTimer <= 0) {
      const reduced = Math.round(damage * 0.15);
      this.ultraman.hp = Math.max(1, this.ultraman.hp - reduced);
      this.ultraman.invulnTimer = 0.65;
      this.sound.playShieldBlock();
      this.shakeAmount = Math.max(this.shakeAmount, 0.3);
      const shieldWorld = this.ultraman.position.clone().add(new THREE.Vector3(0, 4.2, 0));
      this.vfx.spawnSparks(shieldWorld, 0x4df4ff, 14, 15);
      this._spawnFloatingText(shieldWorld, '🛡️ 奥特屏障完美格挡!', 'shield');
      this._addStarPoints(45, shieldWorld);
      return;
    }

    if (this.ultraman.takeDamage(damage, null)) {
      this.sound.stopBeam();
      this.sound.playUltraHurt();
      this.shakeAmount = Math.max(this.shakeAmount, 0.6);
      const hitPos = this.ultraman.position.clone().add(new THREE.Vector3(0, 4.2, 0));
      this.vfx.spawnSparks(hitPos, 0xff4455, 14, 14);
      this._spawnFloatingText(hitPos, `-${Math.round(damage)}`, 'hurt');
      if (this.ultraman.hp <= 0) {
        this._endBattle(false);
      }
    }
  }

  _endBattle(victory) {
    this.mode = victory ? 'victory' : 'defeat';
    this.beamHeld = false;
    this.clashActive = false;
    this.poseTracker.setBarrageMode(false);
    this.poseTracker.setBeamMode(false);
    this.ultraman.isFiringBeam = false;
    this.ultraman.updateSpeciumVisual(
      false,
      this.ultraman.beamOriginWorld,
      this.ultraman.beamDirWorld,
      1,
      this.elapsedTime
    );
    this.vfx.updateBeamClash(false, this.kaiju.getMouthWorld(), this.kaiju.getCenterWorld(), this.elapsedTime);
    this.ui.wavePrompt.classList.add('hidden');
    this.sound.stopBeam();

    if (victory) {
      this.sound.playExplosion(true);
      this.vfx.spawnExplosion(this.kaiju.getCenterWorld(), 7.8, 0xff7722);
      this.vfx.spawnShockwave(this.kaiju.position, 32, 34, 0x38e8ff, false);
      setTimeout(() => {
        this.sound.playVictory();
        this.voice.play('victory', true);
      }, 450);
    } else {
      this.voice.play('defeat', true);
    }

    const delay = victory ? 2100 : 800;
    setTimeout(() => {
      if (this.mode !== 'victory' && this.mode !== 'defeat') return;
      const rank =
        this.stats.maxCombo >= 20 || this.stats.bouldersSmashed >= 3
          ? 'SSS · 光之超级小勇士'
          : 'SS · 光之守护小勇士';
      this.ui.medalBadge.textContent = victory ? rank : '光之挑战者';
      this.ui.endEyebrow.textContent = victory
        ? 'MISSION COMPLETE · 都市守护成功'
        : 'TRY AGAIN · 再接再厉';
      this.ui.endTitle.textContent = victory ? '怪兽被彻底打败啦！' : '怪兽还差一点点就倒下啦！';
      this.ui.endDesc.textContent = victory
        ? '阳光都市公园重归欢声笑语，戴拿奥特曼为你点赞！'
        : '别灰心，举起双手再来挑战一次吧！';
      this.ui.statCombo.textContent = `${this.stats.maxCombo}`;
      this.ui.statBoulders.textContent = `${this.stats.bouldersSmashed} 块`;
      this.ui.statBeams.textContent = `${this.stats.beamFinishers} 次`;
      this.ui.handsfreeRestart.classList.toggle('hidden', !this.motionEnabled);
      this.ui.btnPhotoCard.classList.toggle('hidden', !this.motionEnabled || !victory);
      this.ui.handsfreeFill.style.width = '0%';
      this.endScreenReady = true;
      this.ui.endOverlay.classList.remove('hidden');
    }, delay);
  }

  _getLocalDateCompact() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return { compact: `${y}${m}${d}`, formatted: `${y}-${m}-${d}` };
  }

  _nextPhotoFilename() {
    const { compact } = this._getLocalDateCompact();
    const storageKey = `ultraman_photo_seq_${compact}`;
    let seq = 0;
    try {
      const saved = parseInt(window.localStorage.getItem(storageKey) || '0', 10);
      seq = Number.isFinite(saved) && saved >= 0 ? saved + 1 : 1;
      window.localStorage.setItem(storageKey, String(seq));
    } catch {
      seq = (this.photoSeqMemory[compact] || 0) + 1;
      this.photoSeqMemory[compact] = seq;
    }
    const seqStr = String(seq).padStart(3, '0');
    return `ultraman-${compact}-${seqStr}.png`;
  }

  _openPhotoPreview() {
    const video = document.getElementById('webcam-video');
    if (!video || video.readyState < 2) return;

    this.photoStudioMode = 'preview';
    this.ui.photoPreviewWrap.classList.remove('hidden');
    this.ui.photoLiveCanvas.classList.remove('hidden');
    this.ui.photoPreviewImg.classList.add('hidden');
    this.ui.photoFilenameTag.classList.add('hidden');
    this.ui.btnSnapPhoto.classList.remove('hidden');
    this.ui.photoDownloadLink.classList.add('hidden');
    this.ui.btnRetakePhoto.classList.add('hidden');
    this.ui.btnPhotoCard.classList.add('hidden');
    this.ui.handsfreeRestart.classList.add('hidden');
    this.ui.photoStudioStatus.textContent = '📷 实时取景中 · 摆好酷炫姿势再点「咔嚓拍照」！';
    this.ui.handsfreeFill.style.width = '0%';
    this._renderPhotoFrame();
  }

  _closePhotoStudio() {
    this.photoStudioMode = 'idle';
    this.ui.photoPreviewWrap.classList.add('hidden');
    if (this.motionEnabled) {
      this.ui.handsfreeRestart.classList.remove('hidden');
      if (this.mode === 'victory') {
        this.ui.btnPhotoCard.classList.remove('hidden');
      }
    }
  }

  _renderPhotoFrame() {
    const video = document.getElementById('webcam-video');
    const c = this.ui.photoLiveCanvas;
    if (!video || !c || video.readyState < 2) return false;

    const ctx = c.getContext('2d');
    const cw = c.width;
    const ch = c.height;

    // Aspect-preserving mirrored cover crop so iPad/phone portrait cameras never stretch!
    const vw = video.videoWidth || cw;
    const vh = video.videoHeight || ch;
    const videoAspect = vw / Math.max(1, vh);
    const canvasAspect = cw / ch;
    let sx = 0;
    let sy = 0;
    let sw = vw;
    let sh = vh;
    if (videoAspect > canvasAspect) {
      sw = vh * canvasAspect;
      sx = (vw - sw) * 0.5;
    } else if (videoAspect < canvasAspect) {
      sh = vw / canvasAspect;
      sy = (vh - sh) * 0.5;
    }

    ctx.save();
    ctx.translate(cw, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, cw, ch);
    ctx.restore();

    ctx.strokeStyle = '#ffd84d';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, cw - 14, ch - 14);
    ctx.strokeStyle = '#38e8ff';
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, cw - 40, ch - 40);

    const grad = ctx.createLinearGradient(0, ch - 125, 0, ch);
    grad.addColorStop(0, 'rgba(10, 22, 48, 0.0)');
    grad.addColorStop(0.35, 'rgba(10, 22, 48, 0.88)');
    grad.addColorStop(1, 'rgba(10, 22, 48, 0.96)');
    ctx.fillStyle = grad;
    ctx.fillRect(14, ch - 130, cw - 28, 116);

    const { formatted } = this._getLocalDateCompact();
    ctx.fillStyle = '#ffe266';
    ctx.font = 'bold 28px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('★ 光之小勇士 · 戴拿奥特曼决战纪念', 36, ch - 64);

    ctx.fillStyle = '#d8f6ff';
    ctx.font = 'bold 17px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(
      `最高连击 ${this.stats.maxCombo}  ·  击碎巨石 ${this.stats.bouldersSmashed} 块  ·  必杀 ${this.stats.beamFinishers} 次  ·  ${formatted}`,
      36,
      ch - 30
    );
    return true;
  }

  _snapHeroPhoto() {
    if (!this._renderPhotoFrame()) return;

    const filename = this._nextPhotoFilename();
    const dataUrl = this.ui.photoLiveCanvas.toDataURL('image/png');

    // Brief camera shutter flash
    this.ui.photoShutterFlash.classList.add('flash');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        this.ui.photoShutterFlash.classList.remove('flash');
      });
    });

    this.photoStudioMode = 'captured';
    this.ui.photoPreviewImg.src = dataUrl;
    this.ui.photoDownloadLink.href = dataUrl;
    this.ui.photoDownloadLink.download = filename;
    this.ui.photoFilenameTag.textContent = `文件名：${filename}`;

    this.ui.photoLiveCanvas.classList.add('hidden');
    this.ui.photoPreviewImg.classList.remove('hidden');
    this.ui.photoFilenameTag.classList.remove('hidden');
    this.ui.btnSnapPhoto.classList.add('hidden');
    this.ui.photoDownloadLink.classList.remove('hidden');
    this.ui.btnRetakePhoto.classList.remove('hidden');
    this.ui.photoStudioStatus.textContent = '✨ 拍照成功！可点击下方保存，或重新预览再拍一张';
    this.sound.playStarEarned();
  }

  _updateUltraman(dt, poseState) {
    const u = this.ultraman;
    u.motionPose = this.motionEnabled && poseState?.detected ? poseState.avatarPose : null;

    if (this.motionEnabled && poseState?.detected) {
      if (poseState.jumpTriggered) {
        this._triggerJump();
      }
      if (poseState.punchTriggered) {
        this._triggerMelee(poseState.punchTriggered);
      }
    }

    const beamRequested = this.beamHeld || (this.motionEnabled && poseState?.beamActive);
    const canActCrossArm = beamRequested && u.onGround && u.hurtTimer <= 0;
    const beamUnlocked = this.waveType === 'beam_clash' || this.stars >= this.maxStars;

    if (canActCrossArm) {
      if (beamUnlocked) {
        if (!u.isFiringBeam) {
          u.isFiringBeam = true;
          u.isShielding = false;
          this.sound.startBeam();
        }
      } else {
        u.isShielding = true;
        if (u.isFiringBeam) {
          u.isFiringBeam = false;
          this.sound.stopBeam();
        }
      }
    } else {
      u.isShielding = false;
      if (u.isFiringBeam) {
        u.isFiringBeam = false;
        this.sound.stopBeam();
      }
    }

    u.position.x = 0;
    u.position.z = 7.6;
    u.facingYaw = Math.PI;
    u.group.rotation.y = Math.PI;

    if (!u.onGround || u.velocity.y > 0) {
      u.velocity.y -= 44 * dt;
      u.position.y += u.velocity.y * dt;
      if (u.position.y <= 0) {
        u.position.y = 0;
        u.velocity.y = 0;
        u.onGround = true;
      }
    }

    if (u.attackTimer > 0) {
      u.attackTimer -= dt;
      const progress = 1 - u.attackTimer / u.attackDuration;
      if (!u.attackHitApplied && progress >= 0.25) {
        u.attackHitApplied = true;
        const isBig = u.attackCombo === 3;
        const dmg = isBig ? 140 : 95;

        const fistOrigin = u.getPunchOriginWorld();
        let targetPos = this.kaiju.getCenterWorld();
        if (this.vfx.boulders.length > 0) {
          targetPos = this.vfx.boulders[0].group.position.clone();
        }

        this.vfx.spawnSparks(fistOrigin, isBig ? 0x38f2ff : 0xffe266, 12, 14);
        this.vfx.spawnPunchWave(
          fistOrigin,
          targetPos,
          isBig,
          (impactPos) => {
            if (this.mode !== 'playing' || this.kaiju.state === 'dead') return;
            this.vfx.spawnSparks(impactPos, isBig ? 0x38e8ff : 0xffdf7a, isBig ? 22 : 14, 18);
            this.shakeAmount = Math.max(this.shakeAmount, isBig ? 0.45 : 0.24);
            this._spawnFloatingText(
              impactPos,
              isBig ? `-${dmg} 重击!` : `-${dmg}`,
              isBig ? 'crit' : 'melee'
            );
            this._registerHit();
            this._addStarPoints(isBig ? 48 : 36, impactPos);
            const wasRegen = this.kaiju.state === 'regen';
            const killed = this.kaiju.takeDamage(dmg, false);
            if (!wasRegen && this.kaiju.state === 'regen') {
              this._showAlert('✨ 怪兽能量再生 · 正在恢复体力！', 2.4);
              this.voice.play('kaiju_regen', true);
            }
            if (killed) {
              this._endBattle(true);
            }
          },
          (boulderPos) => {
            this.stats.bouldersSmashed += 1;
            this.sound.playExplosion(false);
            this.shakeAmount = Math.max(this.shakeAmount, 0.55);
            this._spawnFloatingText(boulderPos, '💥 完美击碎巨石! +1星', 'crit');
            this._registerHit();
            this._addStarPoints(100, boulderPos);
          }
        );
      }
    }

    u.animate(this.elapsedTime, dt, 0);

    if (u.hp > 0 && u.hp / u.maxHp < 0.35) {
      this.sound.playColorTimerBeep(this.elapsedTime);
    }

    if (u.isFiringBeam || u.beamCharge > 0.04) {
      const origin = u.beamOriginWorld;
      const kaijuMouth = this.kaiju.getMouthWorld();
      const kaijuCenter = this.kaiju.getCenterWorld();
      const targetEndpoint = this.clashActive
        ? origin.clone().lerp(kaijuMouth, this.clashProgress)
        : kaijuCenter;

      const forward = new THREE.Vector3().subVectors(targetEndpoint, origin).normalize();
      const beamLength = Math.max(2.0, origin.distanceTo(targetEndpoint) - (this.clashActive ? 0 : 1.5));

      u.updateSpeciumVisual(
        u.isFiringBeam || u.beamCharge > 0.04,
        origin,
        forward,
        beamLength,
        this.elapsedTime
      );

      this.vfx.updateBeamClash(this.clashActive && u.isFiringBeam, kaijuMouth, targetEndpoint, this.elapsedTime);

      if (u.isFiringBeam) {
        this.shakeAmount = Math.max(this.shakeAmount, this.clashActive ? 0.52 : 0.3);
        const intercepted = this.vfx.interceptHazardsWithBeam(origin, forward, beamLength);
        if (intercepted > 0) {
          this.sound.playExplosion(false);
        }

        this.beamSparkAccum += dt;
        if (this.beamSparkAccum >= 0.1) {
          this.beamSparkAccum = 0;
          this.vfx.spawnSparks(targetEndpoint, 0x4df4ff, 7, 19);
          this.vfx.spawnSparks(targetEndpoint, 0xff9f38, 6, 17);
          this._registerHit();
        }
      }
    } else {
      u.updateSpeciumVisual(false, u.beamOriginWorld, u.beamDirWorld, 1, this.elapsedTime);
      this.vfx.updateBeamClash(false, this.kaiju.getMouthWorld(), this.kaiju.getCenterWorld(), this.elapsedTime);
    }
  }

  _updateKaiju(dt) {
    const prevEnraged = this.kaiju.enraged;
    this.kaiju.updateAI(dt, this.elapsedTime, this.ultraman.position, {
      onRoar: () => {
        this.sound.playKaijuRoar();
        this.shakeAmount = Math.max(this.shakeAmount, 0.28);
      },
      onGroundSlam: (pos) => {
        this.sound.playExplosion(true);
        this.shakeAmount = Math.max(this.shakeAmount, 0.7);
        this.vfx.spawnShockwave(pos, 24, 12.0, 0xff5a14, true);
        this.vfx.spawnSparks(pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 0xff9238, 20, 16);
      },
      onThrowBoulder: (launchPos) => {
        this.sound.playFireball();
        const ultraTarget = this.ultraman.position.clone().add(new THREE.Vector3(0, 4.2, 0));
        this.vfx.spawnThrownBoulder(launchPos, ultraTarget, 8.6);
      },
      onShootFireball: (mouthPos, aimDir) => {
        this.sound.playFireball();
        this.vfx.spawnFireball(mouthPos, aimDir, 12.0);
      },
      onRegenPulse: (pos, isSurge) => {
        this.vfx.spawnHealRing(pos, isSurge);
        if (isSurge) {
          this._spawnFloatingText(
            this.kaiju.getCenterWorld().add(new THREE.Vector3(0, 1.5, 0)),
            '✨ +回血中!',
            'shield'
          );
        }
      },
      onDeathExplosion: (center) => {
        this.sound.playExplosion(false);
        this.shakeAmount = Math.max(this.shakeAmount, 0.75);
        const offset = new THREE.Vector3(
          (Math.random() - 0.5) * 4.5,
          (Math.random() - 0.3) * 4.0,
          (Math.random() - 0.5) * 4.5
        );
        this.vfx.spawnExplosion(center.clone().add(offset), 3.4 + Math.random() * 2.0, 0xff6a1a);
      },
    });

    this.kaiju.position.x = 0;
    this.kaiju.position.z = -7.8;

    if (!prevEnraged && this.kaiju.enraged) {
      this.sound.playKaijuRoar();
      this._showAlert('WARNING · 怪兽进入生气形态！', 2.4);
      this.vfx.spawnShockwave(this.kaiju.position, 16, 22, 0xff2222, false);
    }
  }

  _updateCamera(dt) {
    if (this.mode === 'menu') {
      const sway = Math.sin(this.elapsedTime * 0.4) * 1.4;
      this.camera.position.set(1.8 + sway, 11.6, 18.6);
      this.camera.lookAt(0, 3.9, -1.2);
      return;
    }

    if (this.mode === 'transform') {
      const a = Math.PI + Math.sin(this.elapsedTime * 0.9) * 0.35;
      this.camera.position.set(Math.sin(a) * 9.5, 5.2, 7.6 + Math.cos(a) * 9.5);
      this.camera.lookAt(0, 4.4, 7.6);
      return;
    }

    if (this.mode === 'kaiju_intro') {
      const desired = new THREE.Vector3(4.2, 7.2, 7.2);
      this.camPos.lerp(desired, Math.min(1, dt * 4));
      this.camLook.lerp(new THREE.Vector3(0, 4.8, -7.8), Math.min(1, dt * 4));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      return;
    }

    const desiredCamPos = this.fixedCamPos.clone();
    desiredCamPos.y += this.ultraman.position.y * 0.14;
    const desiredLook = this.fixedCamLook.clone();

    const smooth = Math.min(1, dt * 6);
    this.camPos.lerp(desiredCamPos, smooth);
    this.camLook.lerp(desiredLook, smooth);

    this.shakeAmount = Math.max(0, this.shakeAmount - dt * 3.0);
    const shakeOffset = new THREE.Vector3();
    if (this.shakeAmount > 0.01) {
      shakeOffset.set(
        (Math.random() - 0.5) * this.shakeAmount * 1.1,
        (Math.random() - 0.5) * this.shakeAmount * 1.1,
        (Math.random() - 0.5) * this.shakeAmount * 0.6
      );
    }

    this.camera.position.copy(this.camPos).add(shakeOffset);
    this.camera.lookAt(this.camLook);

    const targetFov = this.baseFov + this.ultraman.beamCharge * 5.0;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 10));
      this.camera.updateProjectionMatrix();
    }
  }

  _formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  _syncHUD(poseState = null) {
    const u = this.ultraman;
    const k = this.kaiju;

    const uHpPct = (u.hp / u.maxHp) * 100;
    this.ui.ultraHpBar.style.width = `${uHpPct}%`;
    this.ui.ultraHpGhost.style.width = `${uHpPct}%`;
    this.ui.ultraHpText.textContent = `${Math.ceil(u.hp)} / ${u.maxHp}`;

    this.ui.ultraEnergyText.textContent = `${this.stars} / ${this.maxStars} 颗星`;
    this.ui.starGauge.classList.toggle('full', this.stars >= this.maxStars);
    this.ui.starSlots.forEach((slot, idx) => {
      slot.classList.toggle('lit', idx < this.stars);
    });

    this.ui.colorTimer.classList.toggle('critical', u.hp / u.maxHp < 0.35);

    this.ui.pillBeamReady.textContent = u.isFiringBeam
      ? '⚡ 索尔捷特光线对波压制中！'
      : u.isShielding
        ? '🛡️ 奥特屏障展开中'
        : this.stars >= this.maxStars
          ? '★★★★★ 满星！摆十字停稳发必杀光线！'
          : `还差 ${this.maxStars - this.stars} 颗星即可释放必杀光线`;
    this.ui.pillBeamReady.classList.toggle('low', this.stars < this.maxStars);
    this.ui.btnBeam.classList.toggle('firing', u.isFiringBeam);

    if (this.stats.comboCount >= 2) {
      this.ui.comboNum.textContent = `${this.stats.comboCount}`;
      this.ui.arcadeComboBox.classList.remove('hidden');
    } else {
      this.ui.arcadeComboBox.classList.add('hidden');
    }

    const kHpPct = (k.hp / k.maxHp) * 100;
    this.ui.kaijuHpBar.style.width = `${kHpPct}%`;
    this.ui.kaijuHpGhost.style.width = `${kHpPct}%`;
    this.ui.kaijuHpText.textContent = `${Math.ceil(k.hp)} / ${k.maxHp}`;
    this.ui.kaijuPhaseTag.textContent = k.enraged ? '古代怪兽 · 生气形态' : '古代怪兽 · 决战中';
    this.ui.kaijuTelegraph.textContent = k.telegraphText;
    this.ui.kaijuTelegraph.classList.toggle('danger', k.telegraphDanger);

    this.ui.matchTimer.textContent = this._formatTime(this.matchTime);

    if (this.motionEnabled && poseState) {
      this.ui.visorDot.classList.toggle('detected', poseState.detected);
      if (this.mode === 'playing' && poseState.beamActive && !u.isFiringBeam && u.isShielding) {
        this.ui.visorGestureLabel.textContent = '🛡️ 十字姿势 → 奥特屏障（满5星发必杀光线）';
      } else {
        this.ui.visorGestureLabel.textContent = poseState.gestureLabel;
      }
      this.ui.motionVisor.classList.toggle('beam-active', u.isFiringBeam || u.isShielding);
    }
  }

  _loop = (now) => {
    requestAnimationFrame(this._loop);
    if (this.mode === 'menu') {
      if (now - this._lastMenuFrame < 49) return;
      this._lastMenuFrame = now;
    }

    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsedTime += dt;

    const poseState = this.motionEnabled ? this.poseTracker.update(dt) : null;
    this.arena.update(this.elapsedTime, dt);

    if (this.mode === 'menu') {
      this.ultraman.motionPose = this.motionEnabled && poseState?.detected ? poseState.avatarPose : null;
      this.ultraman.animate(this.elapsedTime, dt, 0);
      this.kaiju._animateWalk(this.elapsedTime, dt, false);
    } else if (this.mode === 'transform') {
      if (this.motionEnabled && poseState?.detected) {
        this.ultraman.transformProgress = poseState.transformRaiseProgress;
        this.ui.transformFill.style.width = `${Math.round(poseState.transformRaiseProgress * 100)}%`;
        if (poseState.transformRaiseProgress >= 0.96) {
          this._completeTransformation();
        }
      }
      this.ultraman.animate(this.elapsedTime, dt, 0);
      this._syncHUD(poseState);
    } else if (this.mode === 'kaiju_intro') {
      this.introTimer -= dt;
      if (!this.ultraman.onGround) {
        this.ultraman.velocity.y -= 32 * dt;
        this.ultraman.position.y += this.ultraman.velocity.y * dt;
        if (this.ultraman.position.y <= 0) {
          this.ultraman.position.y = 0;
          this.ultraman.velocity.y = 0;
          this.ultraman.onGround = true;
        }
      }
      this.ultraman.animate(this.elapsedTime, dt, 0);
      this.kaiju._animateWalk(this.elapsedTime, dt, false);
      this.vfx.update(dt, null, {});
      this._syncHUD(poseState);
      if (this.introTimer <= 0) {
        this._beginArcadeBattle();
      }
    } else if (this.mode === 'playing') {
      if (this.hitStopTimer > 0) {
        this.hitStopTimer -= dt;
      } else {
        this.matchTime += dt;
        this._updateWaveDirector(dt);
        this._updateUltraman(dt, poseState);
        this._updateKaiju(dt);
        this.vfx.update(dt, this.ultraman, {
          onPlayerHitByHazard: (dmg) => this._handlePlayerHit(dmg),
          onShockwaveDodged: () => {
            const pos = this.ultraman.position.clone().add(new THREE.Vector3(0, 5.5, 0));
            this._spawnFloatingText(pos, '🦘 完美跳躲! +1 颗星!', 'shield');
            this._addStarPoints(100, pos);
          },
          onFireballSmashed: (fbPos) => {
            this.sound.playExplosion(false);
            this._spawnFloatingText(fbPos, '💥 击碎火球!', 'melee');
            this._addStarPoints(55, fbPos);
          },
        });
      }

      if (this.stats.comboDecayTimer > 0) {
        this.stats.comboDecayTimer -= dt;
        if (this.stats.comboDecayTimer <= 0) {
          this.stats.comboCount = 0;
        }
      }
      if (this.alertTimer > 0) {
        this.alertTimer -= dt;
        if (this.alertTimer <= 0) {
          this.ui.alertBanner.classList.add('hidden');
        }
      }
      this._syncHUD(poseState);
    } else {
      this.ultraman.motionPose = null;
      this.ultraman.isShielding = false;
      this._updateKaiju(dt);
      this.ultraman.animate(this.elapsedTime, dt, 0);
      this.vfx.update(dt, null, {});
      this._syncHUD(poseState);

      if (this.photoStudioMode === 'preview') {
        this._renderPhotoFrame();
        this.ui.handsfreeFill.style.width = '0%';
      } else if (this.photoStudioMode === 'idle' && this.endScreenReady && this.motionEnabled && poseState?.detected) {
        const pct = Math.round(poseState.handsRaisedProgress * 100);
        this.ui.handsfreeFill.style.width = `${pct}%`;
        if (poseState.handsRaisedProgress >= 0.98) {
          this.startFlow();
        }
      }
    }

    this._updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
  };
}
