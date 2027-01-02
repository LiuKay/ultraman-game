import * as THREE from 'three';
import { checkOfflineReady } from './assetUrls.js';
import { buildArena } from './arena.js';
import { SoundEngine } from './audio.js';
import { TokusatsuBGM } from './bgm.js';
import { Kaiju } from './kaiju.js';
import { diagnoseCameraEnvironment, UpperBodyPoseTracker } from './poseTracker.js';
import {
  getHeroById,
  getKaijuById,
  HERO_ROSTER,
  KAIJU_ROSTER,
  loadSavedRosterSelection,
  saveRosterSelection,
} from './roster.js';
import { Ultraman } from './ultraman.js';
import { VFXManager } from './vfx.js';
import { VoiceManager } from './voice.js';

const PHOTO_POSES = [
  {
    id: 'solgent',
    label: '⚡ 经典十字光线',
    tip: '和戴拿一起摆 L / 十字光线姿势！',
    glow: 'rgba(56, 232, 255, 0.52)',
    image: 'images/dyna-poses/solgent.webp',
    drawW: 318,
    drawH: 477,
    offsetX: 16,
    offsetY: 16,
  },
  {
    id: 'flasher',
    label: '✊ 闪光高举右拳',
    tip: '和戴拿一起高举拳头变身！',
    glow: 'rgba(255, 224, 92, 0.55)',
    image: 'images/dyna-poses/flasher.webp',
    drawW: 318,
    drawH: 477,
    offsetX: 18,
    offsetY: 16,
  },
  {
    id: 'hero',
    label: '👍 戴拿点赞合影',
    tip: '站在左侧和戴拿一起竖起大拇指比酷！',
    glow: 'rgba(92, 218, 255, 0.52)',
    image: 'images/dyna-poses/hero.webp',
    drawW: 324,
    drawH: 486,
    offsetX: 14,
    offsetY: 12,
  },
];

// Fast linear-to-sRGB LUT for crisp offscreen WebGLRenderTarget portrait readout (zero extra WebGL context!)
const LINEAR_TO_SRGB_LUT = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  const linear = (i / 255) * 1.14;
  const srgb = linear <= 0.0031308 ? linear * 12.92 : 1.055 * Math.pow(linear, 1 / 2.4) - 0.055;
  LINEAR_TO_SRGB_LUT[i] = Math.max(0, Math.min(255, Math.round(srgb * 255)));
}

const REST_GUARD_STORAGE_KEY = 'ultraman-dyna-rest-guard-v1';
const REST_AUTO_RESET_MS = 10 * 60 * 1000; // Auto-recharge after 10 minutes away

// Detect iPad (including iPadOS 13+ desktop-class Safari on iPad Air M3) & phones for thermal/power tuning
function isTouchMobileOrTablet() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod|Android|Mobile/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return true;
  return false;
}

export class UltramanGame {
  constructor(appVersion = 'dev') {
    this.appVersion = appVersion;
    this.isTouchDevice = isTouchMobileOrTablet();
    // Cap iPad/mobile Retina battle pixelRatio to 1.35 (-55% GPU fragment fill rate, looks razor-sharp!)
    this.battlePixelRatio = this.isTouchDevice
      ? Math.min(window.devicePixelRatio || 1, 1.35)
      : Math.min(window.devicePixelRatio || 1, 2);
    this.menuPixelRatio = this.isTouchDevice
      ? Math.min(window.devicePixelRatio || 1, 1.25)
      : Math.min(window.devicePixelRatio || 1, 1.75);
    this.container = document.getElementById('canvas-container');
    this.sound = new SoundEngine();
    this.voice = new VoiceManager();
    this.bgm = new TokusatsuBGM();
    this.voice.onSpeakingChange = (speaking) => this.bgm.setDucked(speaking);
    this._victoryBgmTimer = null;
    this._victoryBgmReady = false;
    this._endVoiceTimer = null;
    this._endOverlayTimer = null;
    this._endRestTimer = null;

    this.mode = 'menu';
    this._lastMenuFrame = -Infinity;
    this._lastEndRenderFrame = -Infinity;
    this._lastPhotoPreviewFrame = -Infinity;
    this.poseTracker = new UpperBodyPoseTracker(
      document.getElementById('webcam-video'),
      document.getElementById('pose-canvas'),
      { isTouchDevice: this.isTouchDevice }
    );
    this.motionEnabled = false;
    this._cacheUI();
    const canvas = document.createElement('canvas');
    this._bindEvents(canvas);
    this._initCameraPreload();

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.menuPixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = false;
    this.renderer.shadowMap.type = this.isTouchDevice ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.88;
    this.container.appendChild(this.renderer.domElement);

    // Scene & Camera (High-angle over-the-head fixed camera!)
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.5, 450);

    // World & Entities (initialize with user's last selected Hero & Kaiju!)
    const savedRoster = loadSavedRosterSelection();
    this.heroConfig = getHeroById(savedRoster.heroId);
    this.kaijuConfig = getKaijuById(savedRoster.kaijuId);
    this.arena = buildArena(this.scene, this.renderer, { isMobileOrTablet: this.isTouchDevice });
    this.vfx = new VFXManager(this.scene);
    this.vfx.setHeroTheme(this.heroConfig);
    this.vfx.setKaijuTheme(this.kaijuConfig);
    this.ultraman = new Ultraman(this.scene, this.heroConfig);
    this.kaiju = new Kaiju(this.scene, this.kaijuConfig);
    this.menuPreviewTarget = 'hero'; // 'hero' | 'kaiju'
    this.menuAutoSpin = true;
    this.menuPreviewYaw = 0.16;
    this.menuSwitchFlashTimer = 0.9;
    this._menuDragActive = false;
    this._menuDragLastX = 0;
    this._menuStageRectKey = '';
    this._menuCamDist = 16.5;
    this._menuCamLookY = 4.15;
    this._buildMenuShowcase();

    // Game State: menu -> transform -> hero_entrance -> kaiju_intro -> playing -> victory / defeat
    this.elapsedTime = 0;
    this.matchTime = 0;
    this.introTimer = 0;
    this.heroEntranceTimer = 0;
    this._heroEntranceVoiceDone = false;
    this._heroEntrancePauseLeft = 0;
    this._kaijuIntroVoiceDone = false;
    this._kaijuIntroPauseLeft = 0;
    this._lastBeamShoutAt = 0;
    this._skillCalloutTimer = null;
    this._eyeLaserBlockRewarded = false;
    this._eyeLaserDmgAccum = 0;
    this.skillsLeftInWave = 0;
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
    this.beamDmgAccum = 0;
    this.alertTimer = 0;
    this.hitStopTimer = 0;
    this.endScreenReady = false;
    this.lastCheerCombo = 0;
    this.photoStudioMode = 'idle'; // idle | preview | captured
    this.photoCountdownSec = 0;
    this._photoCountdownTimer = null;
    this._capturedPhoto = null;
    this.photoSeqMemory = {};
    this.restGuard = this._loadRestGuard();
    this._restSaveAccum = 0;
    this._restOverlayOpen = false;
    this._parentMathAnswer = null;
    this.photoPoseIndex = 0;
    this._photoStickerImgs = {};
    this._dynaCutoutCanvas = null;
    this._dynaPortraitRT = null;
    this._projVec = new THREE.Vector3();

    this._rosterStatusUntil = 0;
    this._resetEntities();
    this._buildRosterUI();
    this._syncRosterTexts();
    this._syncRestGuardUI();
    this._syncBgmButtonUI();
    this.voice.prefetchHeroClips(this.heroConfig.id);
    this.voice.prefetchKaijuClips(this.kaijuConfig.id);
    this._enterMenuShowcase('hero', { resetEntities: false, flash: true });
    const initialHeroId = this.heroConfig.id;
    const initialKaijuId = this.kaijuConfig.id;
    if (!this.ultraman.customGLB) {
      this._setPreviewLoading(true, `✨ 正在召唤 ${this.heroConfig.shortName}...`);
    }
    this.ultraman.defaultModelReady?.then?.(() => {
      if (this.mode === 'menu' && this.menuPreviewTarget === 'hero') {
        this.menuSwitchFlashTimer = Math.max(this.menuSwitchFlashTimer, 0.95);
      }
      if (this.ui.rosterPicker && this.heroConfig.id === initialHeroId) {
        this.ui.rosterPicker.dataset.loadedHero = initialHeroId;
      }
    }).catch?.(() => {
      if (this.heroConfig.id === initialHeroId && this.ultraman.heroConfig) {
        this.heroConfig = this.ultraman.heroConfig;
        this.vfx.setHeroTheme(this.heroConfig);
        this._syncRosterTexts();
      }
    }).finally?.(() => {
      if (this.heroConfig.id === initialHeroId) {
        this._setPreviewLoading(false);
      }
    });
    this.kaiju.defaultModelReady?.then?.(() => {
      if (this.kaijuConfig.id === initialKaijuId && this.kaiju.kaijuConfig && this.kaiju.kaijuConfig.id !== initialKaijuId) {
        this.kaijuConfig = this.kaiju.kaijuConfig;
        this.vfx.setKaijuTheme(this.kaijuConfig);
        this._syncRosterTexts();
      } else if (this.ui.rosterPicker && this.kaijuConfig.id === initialKaijuId) {
        this.ui.rosterPicker.dataset.loadedKaiju = initialKaijuId;
      }
    });
    requestAnimationFrame(this._loop);
  }

  _cacheUI() {
    this.ui = {
      hud: document.getElementById('hud'),
      startOverlay: document.getElementById('start-overlay'),
      endOverlay: document.getElementById('end-overlay'),
      screenFlash: document.getElementById('screen-flash'),
      transformBanner: document.getElementById('transform-banner'),
      skillCallout: document.getElementById('skill-callout'),
      skillCalloutSub: document.getElementById('skill-callout-sub'),
      skillCalloutTitle: document.getElementById('skill-callout-title'),
      transformEyebrow: document.querySelector('#transform-banner .transform-eyebrow'),
      transformTitle: document.getElementById('transform-title'),
      transformTrack: document.querySelector('#transform-banner .transform-track'),
      transformFill: document.getElementById('transform-fill'),
      btnSkipTransform: document.getElementById('btn-skip-transform'),
      kaijuDossier: document.getElementById('kaiju-dossier'),
      dossierName: document.getElementById('dossier-name'),
      dossierSpecs: document.getElementById('dossier-specs'),
      startMainTitle: document.getElementById('start-main-title'),
      previewStage: document.getElementById('preview-stage'),
      btnPreviewHero: document.getElementById('btn-preview-hero'),
      btnPreviewKaiju: document.getElementById('btn-preview-kaiju'),
      btnPreviewSpin: document.getElementById('btn-preview-spin'),
      previewLoadingPill: document.getElementById('preview-loading-pill'),
      previewNameplate: document.getElementById('preview-nameplate'),
      previewEyebrow: document.getElementById('preview-eyebrow'),
      previewName: document.getElementById('preview-name'),
      previewSpec: document.getElementById('preview-spec'),
      heroActiveInfo: document.getElementById('hero-active-info'),
      kaijuActiveInfo: document.getElementById('kaiju-active-info'),
      rosterPicker: document.getElementById('roster-picker'),
      rematchBanner: document.getElementById('rematch-banner'),
      heroRosterPills: document.getElementById('hero-roster-pills'),
      kaijuRosterPills: document.getElementById('kaiju-roster-pills'),
      ultraTypeTag: document.getElementById('ultra-type-tag'),
      ultraFighterName: document.getElementById('ultra-fighter-name'),
      ultraEnergyLabel: document.getElementById('ultra-energy-label'),
      kaijuFighterName: document.getElementById('kaiju-fighter-name'),
      btnStartMotion: document.getElementById('btn-start-motion'),
      btnStartKeyboard: document.getElementById('btn-start-keyboard'),
      btnImportGlb: document.getElementById('btn-import-glb'),
      inputGlbFile: document.getElementById('input-glb-file'),
      camStatusMsg: document.getElementById('cam-status-msg'),
      offlineStatus: document.getElementById('offline-status'),
      appVersionTag: document.getElementById('app-version-tag'),
      btnRefreshApp: document.getElementById('btn-refresh-app'),
      updateToast: document.getElementById('update-toast'),
      updateToastText: document.getElementById('update-toast-text'),
      btnApplyUpdate: document.getElementById('btn-apply-update'),
      restGuardProgress: document.getElementById('rest-guard-progress'),
      restGuardPills: Array.from(document.querySelectorAll('#rest-guard-pills .rest-pill')),
      endRestNotice: document.getElementById('end-rest-notice'),
      restOverlay: document.getElementById('rest-overlay'),
      restHeroImg: document.querySelector('#rest-overlay .rest-hero-img'),
      restTitle: document.getElementById('rest-title'),
      restDesc: document.getElementById('rest-desc'),
      restSummaryPill: document.getElementById('rest-summary-pill'),
      btnRestOk: document.getElementById('btn-rest-ok'),
      btnRestPhoto: document.getElementById('btn-rest-photo'),
      btnRestReplayVoice: document.getElementById('btn-rest-replay-voice'),
      restRestingBanner: document.getElementById('rest-resting-banner'),
      btnParentUnlockToggle: document.getElementById('btn-parent-unlock-toggle'),
      parentGateBox: document.getElementById('parent-gate-box'),
      parentGateQuestion: document.getElementById('parent-gate-question'),
      parentGateOptions: document.getElementById('parent-gate-options'),
      parentGateMsg: document.getElementById('parent-gate-msg'),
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
      photoCountdownOverlay: document.getElementById('photo-countdown-overlay'),
      photoCountdownNum: document.getElementById('photo-countdown-num'),
      photoShutterFlash: document.getElementById('photo-shutter-flash'),
      photoFilenameTag: document.getElementById('photo-filename-tag'),
      btnSnapPhoto: document.getElementById('btn-snap-photo'),
      btnCountdownPhoto: document.getElementById('btn-countdown-photo'),
      btnSwitchPose: document.getElementById('btn-switch-pose'),
      btnSavePhoto: document.getElementById('btn-save-photo'),
      btnRetakePhoto: document.getElementById('btn-retake-photo'),
      btnClosePhoto: document.getElementById('btn-close-photo'),
      photoDownloadLink: document.getElementById('photo-download-link'),
      medalBadge: document.getElementById('medal-badge'),
      btnBeam: document.getElementById('btn-beam'),
      btnPunch: document.getElementById('btn-punch'),
      btnBgm: document.getElementById('btn-bgm'),
      btnMute: document.getElementById('btn-mute'),
      btnCalibrate: document.getElementById('btn-calibrate'),
      btnRotateCam: document.getElementById('btn-rotate-cam'),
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
    this.camera.clearViewOffset();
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
    this.bgm.attachContext(this.sound.ctx);
  }

  _clearVictoryBgmTimer() {
    if (this._victoryBgmTimer) {
      clearTimeout(this._victoryBgmTimer);
      this._victoryBgmTimer = null;
    }
  }

  _clearEndTimers() {
    this._clearVictoryBgmTimer();
    if (this._endVoiceTimer) {
      clearTimeout(this._endVoiceTimer);
      this._endVoiceTimer = null;
    }
    if (this._endOverlayTimer) {
      clearTimeout(this._endOverlayTimer);
      this._endOverlayTimer = null;
    }
    if (this._endRestTimer) {
      clearTimeout(this._endRestTimer);
      this._endRestTimer = null;
    }
  }

  _syncBgmButtonUI() {
    if (this.ui.btnBgm) {
      const labelEl = this.ui.btnBgm.querySelector('.bgm-label');
      if (labelEl) {
        labelEl.textContent = this.bgm.enabled ? '音乐' : '关音乐';
      } else {
        this.ui.btnBgm.textContent = this.bgm.enabled ? '♫ 音乐' : '♫ 关音乐';
      }
      this.ui.btnBgm.classList.toggle('is-off', !this.bgm.enabled || this.sound.muted);
    }
    if (this.ui.btnMute) {
      this.ui.btnMute.classList.toggle('is-off', this.sound.muted);
    }
  }

  _computeDesiredBgmMode() {
    if (document.hidden || this._restOverlayOpen || this.photoStudioMode !== 'idle') {
      return 'off';
    }
    if (this.mode === 'hero_entrance') {
      return 'hero_entrance';
    }
    if (this.mode === 'transform' || this.mode === 'kaiju_intro') {
      return 'intro';
    }
    if (this.mode === 'playing') {
      if (
        this.clashActive ||
        this.waveType === 'beam_clash' ||
        this.stars >= this.maxStars ||
        this.kaiju.enraged
      ) {
        return 'climax';
      }
      return 'battle';
    }
    if (this.mode === 'victory') {
      return this._victoryBgmReady ? 'victory' : 'off';
    }
    return 'off';
  }

  _syncBGMMode() {
    this.bgm.setMode(this._computeDesiredBgmMode());
  }

  _bindEvents(canvas) {
    const handleResize = () => {
      this.battlePixelRatio = this.isTouchDevice
        ? Math.min(window.devicePixelRatio || 1, 1.35)
        : Math.min(window.devicePixelRatio || 1, 2);
      this.menuPixelRatio = this.isTouchDevice
        ? Math.min(window.devicePixelRatio || 1, 1.25)
        : Math.min(window.devicePixelRatio || 1, 1.75);
      this.renderer.setPixelRatio(this.mode === 'menu' ? this.menuPixelRatio : this.battlePixelRatio);
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      if (this.mode === 'menu') {
        this._menuStageRectKey = '';
        this._syncMenuCamera(1);
      } else {
        this._applyResponsiveCamera();
      }
    };
    window.addEventListener('resize', handleResize);
    const handleOrientation = () => {
      setTimeout(() => {
        handleResize();
        this.poseTracker.handleOrientationChange();
      }, 320);
    };
    window.addEventListener('orientationchange', handleOrientation);
    screen.orientation?.addEventListener?.('change', handleOrientation);

    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
        e.preventDefault();
      }
      this.keys.add(code);

      if (code === 'KeyR' && this.mode !== 'menu') {
        if (this.mode === 'victory' || this.mode === 'defeat') {
          this._openRematchRoster();
        } else {
          this.startFlow();
        }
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

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.sound.stopBeam();
        this.bgm.suspend();
      } else {
        this.bgm.resumeIfNeeded();
        this._syncBGMMode();
      }
    });
    window.addEventListener('pagehide', () => {
      this.sound.stopBeam();
      this.bgm.suspend();
    });

    // Mouse combat controls (disabled during webcam motion mode so clicks never cause phantom attacks!)
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => {
      if (this.mode !== 'playing' || this.motionEnabled) return;
      this._unlockAudioOnGesture();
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
      this._setPreviewLoading(true, `正在加载 ${file.name}...`);
      try {
        const loaded = await this.ultraman.loadGLBFromFile(file);
        this.heroConfig = this.ultraman.heroConfig;
        this._setMenuPreviewTarget('hero', { flash: true });
        const rigMsg = loaded.hasRig
          ? `已绑定 ${loaded.boneCount} 根骨骼（支持体感同步）`
          : '静态模型已载入';
        this.ui.camStatusMsg.className = 'cam-status-msg ok';
        this.ui.camStatusMsg.textContent = `✅ 模型替换成功：${file.name} · ${rigMsg}`;
        this._showAlert(`已加载 3D 模型：${file.name}`, 2.4);
      } catch (err) {
        this.ui.camStatusMsg.className = 'cam-status-msg error';
        this.ui.camStatusMsg.textContent = `模型加载失败：${err?.message || '请确认是有效的 .glb 文件'}`;
      } finally {
        this._setPreviewLoading(false);
      }
    };

    // Left 3D Preview Stage Controls (Switch Hero/Kaiju preview, Toggle Spin, Drag to Rotate 360°)
    this.ui.btnPreviewHero?.addEventListener('click', () => {
      this._setMenuPreviewTarget('hero', { flash: true });
    });
    this.ui.btnPreviewKaiju?.addEventListener('click', () => {
      this._setMenuPreviewTarget('kaiju', { flash: true });
    });
    this.ui.btnPreviewSpin?.addEventListener('click', () => {
      this.menuAutoSpin = !this.menuAutoSpin;
      this._syncMenuPreviewUI();
    });
    if (this.ui.previewStage) {
      this.ui.previewStage.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        this._menuDragActive = true;
        this._menuDragLastX = e.clientX;
        this.ui.previewStage.classList.add('is-dragging');
        this.ui.previewStage.setPointerCapture?.(e.pointerId);
      });
      this.ui.previewStage.addEventListener('pointermove', (e) => {
        if (!this._menuDragActive) return;
        const dx = e.clientX - this._menuDragLastX;
        this._menuDragLastX = e.clientX;
        this.menuPreviewYaw += dx * 0.011;
      });
      const stopMenuDrag = () => {
        if (!this._menuDragActive) return;
        this._menuDragActive = false;
        this.ui.previewStage?.classList.remove('is-dragging');
      };
      this.ui.previewStage.addEventListener('pointerup', stopMenuDrag);
      this.ui.previewStage.addEventListener('pointercancel', stopMenuDrag);
    }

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
      this._openRematchRoster();
    });
    this.ui.btnPhotoCard.addEventListener('click', () => this._openPhotoPreview({ autoCountdown: true }));
    this.ui.btnSnapPhoto.addEventListener('click', () => this._snapHeroPhoto());
    this.ui.btnCountdownPhoto?.addEventListener('click', () => this._startPhotoCountdown(5));
    this.ui.btnSwitchPose.addEventListener('click', () => this._cyclePhotoPose());
    this.ui.btnSavePhoto?.addEventListener('click', () => this._saveCapturedPhoto());
    this.ui.btnRetakePhoto.addEventListener('click', () => this._openPhotoPreview({ autoCountdown: false }));
    this.ui.btnClosePhoto.addEventListener('click', () => this._closePhotoStudio());

    // Motion Visor Buttons
    this.ui.btnCalibrate.addEventListener('click', () => {
      if (this.poseTracker.calibrate()) {
        this._showAlert('姿态校准完成！', 1.2);
      }
    });

    this.ui.btnRotateCam?.addEventListener('click', () => {
      const deg = this.poseTracker.cycleManualRotation();
      this._showAlert(deg === 0 ? '摄像头画面已还原' : `摄像头画面已旋转 ${deg}°`, 1.4);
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

    this.ui.btnBgm?.addEventListener('click', () => {
      this._unlockAudioOnGesture();
      this.bgm.toggleEnabled();
      this._syncBgmButtonUI();
      this._syncBGMMode();
    });

    this.ui.btnMute.addEventListener('click', () => {
      this._unlockAudioOnGesture();
      const muted = this.sound.toggleMute();
      this.voice.setMuted(muted);
      this.bgm.setMuted(muted);
      if (muted) {
        if (this.mode === 'hero_entrance') this._heroEntranceVoiceDone = true;
        if (this.mode === 'kaiju_intro') this._kaijuIntroVoiceDone = true;
      }
      this.ui.btnMute.textContent = muted ? '🔇 静音' : '🔊 声音';
      this._syncBgmButtonUI();
    });

    if (this.ui.appVersionTag) {
      this.ui.appVersionTag.textContent = `版本 v${this.appVersion}`;
    }
    this.ui.btnRefreshApp?.addEventListener('click', () => this.forceRefreshApp());
    this.ui.btnApplyUpdate?.addEventListener('click', () => this.forceRefreshApp());

    this.ui.restGuardPills.forEach((btn) => {
      btn.addEventListener('click', () => {
        this._setRestGuardPreset(btn.dataset.preset || 'rounds:3');
      });
    });
    this.ui.btnRestOk?.addEventListener('click', () => this._acceptRestCeremony());
    this.ui.btnRestPhoto?.addEventListener('click', () => {
      this._hideRestOverlay();
      this._openPhotoPreview({ autoCountdown: true });
    });
    this.ui.btnRestReplayVoice?.addEventListener('click', () => {
      this._unlockAudioOnGesture();
      this.sound.playColorTimerChime();
      this.voice.play('rest_reminder', true);
    });
    this.ui.btnParentUnlockToggle?.addEventListener('click', () => this._openParentMathGate());
  }

  _buildRosterUI() {
    if (this.ui.heroRosterPills) {
      this.ui.heroRosterPills.innerHTML = '';
      for (const hero of HERO_ROSTER) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'roster-card roster-card-hero';
        btn.dataset.heroId = hero.id;
        btn.style.setProperty('--pill-accent', hero.accentCss);
        const imgUrl = new URL(hero.portrait, document.baseURI).href;
        btn.innerHTML = `
          <div class="roster-card-img-wrap">
            <img class="roster-card-img" src="${imgUrl}" alt="${hero.cnName}" loading="eager" decoding="async" />
            <span class="roster-card-check" aria-hidden="true">✓</span>
          </div>
          <div class="roster-card-meta">
            <span class="roster-card-name">${hero.shortName}</span>
            <span class="roster-card-sub">${hero.badge}</span>
          </div>
        `;
        btn.addEventListener('click', () => this._selectHero(hero.id));
        this.ui.heroRosterPills.appendChild(btn);
      }
    }
    if (this.ui.kaijuRosterPills) {
      this.ui.kaijuRosterPills.innerHTML = '';
      for (const kaiju of KAIJU_ROSTER) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'roster-card roster-card-kaiju';
        btn.dataset.kaijuId = kaiju.id;
        btn.style.setProperty('--pill-accent', kaiju.accentCss);
        const imgUrl = new URL(kaiju.portrait, document.baseURI).href;
        btn.innerHTML = `
          <div class="roster-card-img-wrap">
            <img class="roster-card-img" src="${imgUrl}" alt="${kaiju.cnName}" loading="eager" decoding="async" />
            <span class="roster-card-check" aria-hidden="true">✓</span>
          </div>
          <div class="roster-card-meta">
            <span class="roster-card-name">${kaiju.shortName}</span>
            <span class="roster-card-sub">${kaiju.badge}</span>
          </div>
        `;
        btn.addEventListener('click', () => this._selectKaiju(kaiju.id));
        this.ui.kaijuRosterPills.appendChild(btn);
      }
    }
  }

  _syncRosterTexts() {
    const h = this.heroConfig;
    const k = this.kaijuConfig;

    if (this.ui.heroRosterPills) {
      this.ui.heroRosterPills.querySelectorAll('.roster-card').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.heroId === h.id);
      });
    }
    if (this.ui.kaijuRosterPills) {
      this.ui.kaijuRosterPills.querySelectorAll('.roster-card').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.kaijuId === k.id);
      });
    }

    if (this.ui.startMainTitle) {
      this.ui.startMainTitle.textContent = `${h.cnName} · 变身大决战`;
    }
    if (this.ui.heroActiveInfo) {
      this.ui.heroActiveInfo.textContent = `${h.shortName} · ${h.beamName}`;
    }
    if (this.ui.kaijuActiveInfo) {
      this.ui.kaijuActiveInfo.textContent = `${k.cnName}`;
    }
    if (this.ui.ultraTypeTag) {
      this.ui.ultraTypeTag.textContent = h.typeTag;
    }
    if (this.ui.ultraFighterName) {
      this.ui.ultraFighterName.innerHTML = `${h.enName} <small>${h.cnName}</small>`;
    }
    if (this.ui.ultraEnergyLabel) {
      this.ui.ultraEnergyLabel.textContent = h.energyLabel;
    }
    if (this.ui.kaijuFighterName) {
      this.ui.kaijuFighterName.innerHTML = `<small>${k.shortName}</small> ${k.enName}`;
    }
    if (this.ui.dossierName) {
      this.ui.dossierName.textContent = `${k.cnName} · ${k.enName}`;
    }
    if (this.ui.dossierSpecs) {
      this.ui.dossierSpecs.innerHTML = `<span>身高：<strong>${k.heightSpec}</strong></span><span>体重：<strong>${k.weightSpec}</strong></span><span>绝招：<strong>${k.skillSpec}</strong></span>`;
    }
    if (this.ui.restHeroImg && h.photoPoses?.[2]?.image) {
      this.ui.restHeroImg.src = new URL(h.photoPoses[2].image, document.baseURI).href;
      this.ui.restHeroImg.alt = `${h.cnName}点赞`;
    }
    if (this.ui.endRestNotice) {
      this.ui.endRestNotice.textContent = `🔋 ${h.cnName}的彩色计时器开始闪烁啦！拍完合影就陪奥特曼回光之国充能休息吧～`;
    }
    if (this.ui.restTitle) {
      this.ui.restTitle.textContent = `${h.cnName}要去光之国充能啦！`;
    }
    if (this.ui.restDesc) {
      this.ui.restDesc.textContent = `小勇士太棒啦！${h.cnName}的能量已经用完，要回光之国充能休息哦。你也休息一下眼睛、喝口水，我们下次再一起守护地球吧！`;
    }
    if (this.ui.btnRestOk) {
      this.ui.btnRestOk.textContent = `🌟 好的，我和${h.shortName}一起休息！`;
    }
    if (this.ui.btnRestReplayVoice) {
      this.ui.btnRestReplayVoice.textContent = '🔊 再听一遍奥特曼的话';
    }
    if (this.ui.restRestingBanner) {
      this.ui.restRestingBanner.textContent = `✨ 摄像头已关闭 · ${h.cnName}正在光之国安心充能，小朋友好好休息眼睛吧～`;
    }
    this.poseTracker?.setBeamLabel?.(h.beamName);
    this._syncMenuPreviewUI();
  }

  _createShowcasePillarTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    // Three.js alphaMap reads the green channel (luminance), so draw an opaque grayscale gradient!
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#000000');
    grad.addColorStop(0.22, '#222222');
    grad.addColorStop(0.58, '#666666');
    grad.addColorStop(0.88, '#dcdcdc');
    grad.addColorStop(1.0, '#000000');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 256);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  _buildMenuShowcase() {
    const group = new THREE.Group();
    group.position.set(0, 0, 0);

    // Subtle dark-blue holographic floor pad makes glowing transformation rings pop against the daytime plaza
    const floorDisk = new THREE.Mesh(
      new THREE.CircleGeometry(2.95, 56),
      new THREE.MeshBasicMaterial({
        color: 0x06132b,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      })
    );
    floorDisk.rotation.x = -Math.PI / 2;
    floorDisk.position.y = 0.05;
    group.add(floorDisk);

    const baseRingOuter = new THREE.Mesh(
      new THREE.TorusGeometry(2.78, 0.105, 12, 56),
      new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    baseRingOuter.rotation.x = Math.PI / 2;
    baseRingOuter.position.y = 0.11;
    group.add(baseRingOuter);

    const baseRingMid = new THREE.Mesh(
      new THREE.RingGeometry(2.16, 2.28, 56),
      new THREE.MeshBasicMaterial({
        color: 0xaefaff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    baseRingMid.rotation.x = -Math.PI / 2;
    baseRingMid.position.y = 0.08;
    group.add(baseRingMid);

    const baseRingInner = new THREE.Mesh(
      new THREE.RingGeometry(1.66, 1.9, 56),
      new THREE.MeshBasicMaterial({
        color: 0xffe478,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    baseRingInner.rotation.x = -Math.PI / 2;
    baseRingInner.position.y = 0.09;
    group.add(baseRingInner);

    // BackSide-only gradient transformation light column: glows radiantly BEHIND the character
    // without washing a milky white veil across the character's face and chest!
    const pillarTex = this._createShowcasePillarTexture();
    const pillarCore = new THREE.Mesh(
      new THREE.CylinderGeometry(2.05, 2.62, 13.5, 32, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffe478,
        alphaMap: pillarTex,
        transparent: true,
        opacity: 0.55,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    pillarCore.position.y = 6.75;
    group.add(pillarCore);

    // Sleek glowing transformation halo rings sweeping smoothly upward around the full-body model
    const risingRing1 = new THREE.Mesh(
      new THREE.TorusGeometry(2.7, 0.058, 10, 56),
      new THREE.MeshBasicMaterial({
        color: 0xffe994,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    risingRing1.rotation.x = Math.PI / 2;
    group.add(risingRing1);

    const risingRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(2.42, 0.04, 8, 52),
      new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    risingRing2.rotation.x = Math.PI / 2;
    group.add(risingRing2);

    // Flash shockwave ring expanding briefly whenever the user picks a new Ultraman or Kaiju
    const burstRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.55, 0.11, 10, 56),
      new THREE.MeshBasicMaterial({
        color: 0xffe994,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    burstRing.rotation.x = Math.PI / 2;
    burstRing.position.y = 3.0;
    group.add(burstRing);

    // Studio showcase lighting (only active while in menu mode)
    const studioKey = new THREE.DirectionalLight(0xfffaf2, 1.28);
    studioKey.position.set(5.5, 11.0, 15.5);
    studioKey.target.position.set(0, 4.1, 0);
    group.add(studioKey, studioKey.target);

    const studioRim = new THREE.PointLight(0x38e8ff, 5.4, 24);
    studioRim.position.set(-4.8, 6.4, -5.4);
    group.add(studioRim);

    const baseLight = new THREE.PointLight(0xffe478, 2.3, 14);
    baseLight.position.set(0, 1.6, 2.8);
    group.add(baseLight);

    this.scene.add(group);
    this.menuShowcase = {
      group,
      floorDisk,
      baseRingOuter,
      baseRingMid,
      baseRingInner,
      pillarCore,
      risingRing1,
      risingRing2,
      burstRing,
      studioKey,
      studioRim,
      baseLight,
    };
  }

  _setPreviewLoading(visible, text = '✨ 正在召唤 3D 模型...') {
    if (!this.ui?.previewLoadingPill) return;
    this.ui.previewLoadingPill.textContent = text;
    this.ui.previewLoadingPill.classList.toggle('hidden', !visible);
  }

  _syncMenuPreviewUI() {
    const isHero = this.menuPreviewTarget !== 'kaiju';
    const h = this.heroConfig;
    const k = this.kaijuConfig;
    const accentCss = isHero ? (h?.accentCss || '#38e8ff') : (k?.accentCss || '#ff7a2f');

    if (this.ui.previewStage) {
      this.ui.previewStage.style.setProperty('--preview-accent', accentCss);
      this.ui.previewStage.dataset.previewTarget = isHero ? 'hero' : 'kaiju';
      this.ui.previewStage.dataset.previewId = isHero ? h?.id || '' : k?.id || '';
    }
    if (this.ui.btnPreviewHero) {
      this.ui.btnPreviewHero.classList.toggle('active', isHero);
      this.ui.btnPreviewHero.setAttribute('aria-selected', String(isHero));
    }
    if (this.ui.btnPreviewKaiju) {
      this.ui.btnPreviewKaiju.classList.toggle('active', !isHero);
      this.ui.btnPreviewKaiju.setAttribute('aria-selected', String(!isHero));
    }
    if (this.ui.btnPreviewSpin) {
      this.ui.btnPreviewSpin.classList.toggle('active', this.menuAutoSpin);
      this.ui.btnPreviewSpin.setAttribute('aria-pressed', String(this.menuAutoSpin));
      this.ui.btnPreviewSpin.textContent = this.menuAutoSpin ? '🔄 旋转中' : '⏸ 已静止';
    }
    if (this.ui.previewEyebrow) {
      this.ui.previewEyebrow.textContent = isHero ? h.typeTag : `${k.tagPrefix} · ${k.enName}`;
    }
    if (this.ui.previewName) {
      this.ui.previewName.textContent = isHero ? h.cnName : k.cnName;
    }
    if (this.ui.previewSpec) {
      this.ui.previewSpec.textContent = isHero
        ? `⚡ 必杀技：${h.beamName}`
        : `📏 ${k.heightSpec} · ${k.skillSpec}`;
    }

    // Tint the 3D transformation halo & rim lights to match the previewed Ultraman or Kaiju
    if (this.menuShowcase) {
      const s = this.menuShowcase;
      const primaryHex = isHero
        ? (h?.beamColors?.sheath ?? 0x38e8ff)
        : (k?.ringColor ?? 0xff5a14);
      const secondaryHex = isHero
        ? (h?.beamColors?.flare ?? 0xffe478)
        : (k?.beamColor ?? 0xff7a2f);

      s.baseRingOuter.material.color.setHex(primaryHex);
      s.baseRingMid.material.color.setHex(secondaryHex);
      s.baseRingInner.material.color.setHex(isHero ? 0xffe478 : secondaryHex);
      s.pillarCore.material.color.setHex(primaryHex);
      s.risingRing1.material.color.setHex(isHero ? 0xffe994 : secondaryHex);
      s.risingRing2.material.color.setHex(primaryHex);
      s.burstRing.material.color.setHex(isHero ? 0xffe994 : primaryHex);
      s.studioRim.color.setHex(primaryHex);
      s.baseLight.color.setHex(isHero ? 0xffe478 : primaryHex);

      const padScale = isHero ? 1.0 : (k?.id === 'five_king' ? 1.34 : 1.24);
      s.group.scale.set(padScale, isHero ? 1.0 : 1.1, padScale);
    }
  }

  _setMenuPreviewTarget(target = 'hero', { flash = true } = {}) {
    this.menuPreviewTarget = target === 'kaiju' ? 'kaiju' : 'hero';
    this.menuPreviewYaw = 0.16;
    if (flash) {
      this.menuSwitchFlashTimer = 1.0;
    }
    this._syncMenuPreviewUI();
    if (this.mode === 'menu') {
      this._applyMenuShowcaseVisibility();
    }
  }

  _applyMenuShowcaseVisibility() {
    const showHero = this.menuPreviewTarget !== 'kaiju';
    this.ultraman.group.visible = showHero;
    this.kaiju.group.visible = !showHero;
    if (this.kaiju.targetRing) {
      this.kaiju.targetRing.visible = false;
    }
    if (this.menuShowcase) {
      this.menuShowcase.group.visible = true;
    }
  }

  _enterMenuShowcase(target = 'hero', { resetEntities = true, flash = true } = {}) {
    if (resetEntities) {
      this.ultraman.reset();
      this.kaiju.reset();
      this.vfx.clear();
    }
    this.ultraman.position.set(0, 0, 0);
    this.kaiju.position.set(0, 0, 0);
    this.ultraman.isTransforming = false;
    this.ultraman.isFiringBeam = false;
    this.ultraman.isShielding = false;
    this.renderer.setPixelRatio(this.menuPixelRatio);
    this.renderer.shadowMap.enabled = false;
    this._menuStageRectKey = '';
    this._setMenuPreviewTarget(target, { flash });
    this._syncMenuCamera(1);
  }

  _leaveMenuShowcase() {
    if (this.menuShowcase) {
      this.menuShowcase.group.visible = false;
    }
    if (this.kaiju.targetRing) {
      this.kaiju.targetRing.visible = true;
    }
    this.ultraman.group.visible = true;
    this.ultraman.menuRisePose = false;
    this._setPreviewLoading(false);
    this._applyResponsiveCamera();
    this.renderer.setPixelRatio(this.battlePixelRatio);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.needsUpdate = true;
    // Recompile shaders cached during shadow-free menu rendering so battle shadows render cleanly
    this.scene.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) m.needsUpdate = true;
    });
  }

  _updateMenuShowcase(dt) {
    if (this.menuSwitchFlashTimer > 0) {
      this.menuSwitchFlashTimer = Math.max(0, this.menuSwitchFlashTimer - dt);
    }
    if (this.menuAutoSpin && !this._menuDragActive) {
      this.menuPreviewYaw += dt * 0.55;
    }

    const showHero = this.menuPreviewTarget !== 'kaiju';
    this._applyMenuShowcaseVisibility();

    if (showHero) {
      this.ultraman.position.set(0, 0, 0);
      this.ultraman.facingYaw = this.menuPreviewYaw;
      this.ultraman.group.rotation.y = this.menuPreviewYaw;
      this.ultraman.motionPose = null;
      // Flash iconic sky-high transformation rise pose for ~0.75s when switching Ultraman, then settle into heroic stance
      this.ultraman.menuRisePose = this.menuSwitchFlashTimer > 0.25;
      this.ultraman.animate(this.elapsedTime, dt, 0);
    } else {
      this.ultraman.menuRisePose = false;
      this.kaiju.position.set(0, 0, 0);
      this.kaiju.facingYaw = this.menuPreviewYaw;
      this.kaiju.group.rotation.y = this.menuPreviewYaw;
      this.kaiju.updateMenuIdle(this.elapsedTime, dt);
    }

    if (!this.menuShowcase) return;
    const s = this.menuShowcase;
    const t = this.elapsedTime;
    const flash = this.menuSwitchFlashTimer; // 1.0 -> 0

    // Base holographic halo shimmer
    s.baseRingOuter.scale.setScalar(1 + Math.sin(t * 3.2) * 0.03 + flash * 0.08);
    s.baseRingOuter.material.opacity = 0.84 + Math.sin(t * 4.5) * 0.12;
    s.baseRingInner.rotation.z = t * 0.6;
    s.baseRingMid.rotation.z = -t * 0.4;

    // Vertical BackSide gradient light column breathes gently & flares on character switch
    const pillarScale = 0.98 + Math.sin(t * 2.6) * 0.03 + flash * 0.2;
    s.pillarCore.scale.set(pillarScale, 1, pillarScale);
    s.pillarCore.material.opacity = 0.42 + Math.sin(t * 3.0) * 0.07 + flash * 0.36;
    s.baseLight.intensity = 2.2 + Math.sin(t * 3.8) * 0.35 + flash * 2.6;

    // Dual sleek rising transformation halo rings sweeping gracefully around the full-body model
    const p1 = (t * 0.42) % 1;
    s.risingRing1.position.y = 0.25 + p1 * 8.4;
    const s1 = 0.96 + Math.sin(p1 * Math.PI) * 0.1;
    s.risingRing1.scale.setScalar(s1);
    s.risingRing1.material.opacity = Math.sin(p1 * Math.PI) * 0.85;

    const p2 = (t * 0.42 + 0.5) % 1;
    s.risingRing2.position.y = 0.25 + p2 * 8.4;
    const s2 = 0.94 + Math.sin(p2 * Math.PI) * 0.12;
    s.risingRing2.scale.setScalar(s2);
    s.risingRing2.material.opacity = Math.sin(p2 * Math.PI) * 0.65;

    // Switch-burst shockwave ring
    if (flash > 0.4) {
      const bp = 1 - (flash - 0.4) / 0.6; // 0 -> 1 over first 0.6s
      s.burstRing.visible = true;
      s.burstRing.position.y = 1.6 + bp * 5.2;
      s.burstRing.scale.setScalar(0.85 + bp * 1.15);
      s.burstRing.material.opacity = (1 - bp) * 0.92;
    } else {
      s.burstRing.visible = false;
    }
  }

  _syncMenuCamera(dt) {
    const W = Math.max(1, window.innerWidth);
    const H = Math.max(1, window.innerHeight);
    const stageEl = this.ui?.previewStage;
    const rect = stageEl ? stageEl.getBoundingClientRect() : null;
    const hasStage = rect && rect.width > 40 && rect.height > 40;

    // Safe inner viewport inside the left stage (leaves headroom for top tabs & bottom nameplate!)
    const topReserve = hasStage ? Math.min(54, rect.height * 0.13) : 48;
    const bottomReserve = hasStage ? Math.min(106, rect.height * 0.24) : 96;
    const stageW = hasStage ? rect.width : W * 0.44;
    const stageH = hasStage ? Math.max(120, rect.height - topReserve - bottomReserve) : H * 0.72;
    const cx = hasStage ? rect.left + rect.width * 0.5 : W * 0.25;
    const cy = hasStage ? rect.top + topReserve + stageH * 0.5 : H * 0.48;

    const fov = 40;
    const rectKey = `${W}|${H}|${Math.round(cx)}|${Math.round(cy)}|${fov}`;
    if (rectKey !== this._menuStageRectKey) {
      this._menuStageRectKey = rectKey;
      this.camera.fov = fov;
      this.camera.aspect = W / H;
      // Optical lens shift places world (0, lookY, 0) dead-center in #preview-stage with zero perspective skew!
      this.camera.setViewOffset(W, H, W * 0.5 - cx, H * 0.5 - cy, W, H);
      this.camera.updateProjectionMatrix();
    }

    const isHero = this.menuPreviewTarget !== 'kaiju';
    const isFiveKing = !isHero && this.kaijuConfig?.id === 'five_king';
    const subjectH = isHero ? 9.3 : isFiveKing ? 10.4 : 9.7;
    const subjectW = isHero ? 5.8 : isFiveKing ? 13.4 : 7.8;
    const targetLookY = isHero ? 4.05 : 4.45;

    const halfTan = Math.tan(THREE.MathUtils.degToRad(fov * 0.5));
    const availHFrac = Math.max(0.22, (stageH * 0.92) / H);
    const availWFrac = Math.max(0.22, (stageW * 0.88) / W);
    const dH = (subjectH / (2 * halfTan)) / availHFrac;
    const dW = (subjectW / (2 * halfTan * (W / H))) / availWFrac;
    const desiredDist = Math.max(12.2, Math.max(dH, dW));

    const smooth = dt >= 1 ? 1 : Math.min(1, dt * 8);
    this._menuCamDist = THREE.MathUtils.lerp(this._menuCamDist, desiredDist, smooth);
    this._menuCamLookY = THREE.MathUtils.lerp(this._menuCamLookY, targetLookY, smooth);

    const swayX = Math.sin(this.elapsedTime * 0.45) * 0.25;
    this.camera.position.set(swayX, this._menuCamLookY + 0.72, this._menuCamDist);
    this.camera.lookAt(0, this._menuCamLookY, 0);
  }

  async _selectHero(heroId) {
    const next = getHeroById(heroId);
    if (!next) return;
    this.heroConfig = next;
    this.photoPoseIndex = 0;
    this.vfx.setHeroTheme(next);
    this.voice.prefetchHeroClips(next.id);
    this._syncRosterTexts();
    this._setMenuPreviewTarget('hero', { flash: true });

    const alreadyCached = this.ultraman._glbCache?.has(next.id);
    if (!alreadyCached) {
      this._setPreviewLoading(true, `✨ 正在召唤 ${next.shortName}...`);
    }
    if (this.ui.camStatusMsg) {
      this._rosterStatusUntil = Date.now() + 5000;
      this.ui.camStatusMsg.className = 'cam-status-msg';
      this.ui.camStatusMsg.textContent = `正在切换 ${next.shortName} 3D 模型...`;
    }
    try {
      const loaded = await this.ultraman.setHero(next, (received, total) => {
        if (!total || this.heroConfig.id !== next.id) return;
        const pct = Math.min(100, Math.round((received / total) * 100));
        this._setPreviewLoading(true, `✨ 正在召唤 ${next.shortName} (${pct}%)`);
        if (this.ui.camStatusMsg) {
          this.ui.camStatusMsg.textContent = `正在加载 ${next.shortName} 模型 (${pct}%)...`;
        }
      });
      if (this.heroConfig.id === next.id) {
        saveRosterSelection(this.heroConfig.id, this.kaijuConfig.id);
        this._setPreviewLoading(false);
        if (!alreadyCached && this.mode === 'menu' && this.menuPreviewTarget === 'hero') {
          this.menuSwitchFlashTimer = 1.0;
        }
        if (this.ui.rosterPicker) this.ui.rosterPicker.dataset.loadedHero = next.id;
        if (this.ui.camStatusMsg) {
          this._rosterStatusUntil = Date.now() + 5000;
          this.ui.camStatusMsg.className = 'cam-status-msg ok';
          const boneInfo = loaded?.hasRig ? ` · ${loaded.boneCount} 骨骼已绑定` : '';
          this.ui.camStatusMsg.textContent = `✅ 已出战：${next.shortName}（必杀：${next.beamName}${boneInfo}）`;
        }
      }
    } catch {
      if (this.heroConfig.id === next.id) {
        this._setPreviewLoading(false);
        const fallbackHero = this.ultraman.heroConfig || getHeroById('dyna_flash');
        this.heroConfig = fallbackHero;
        this.vfx.setHeroTheme(fallbackHero);
        this._syncRosterTexts();
        if (this.ui.camStatusMsg) {
          this._rosterStatusUntil = Date.now() + 5000;
          this.ui.camStatusMsg.className = 'cam-status-msg error';
          this.ui.camStatusMsg.textContent = `⚠️ ${next.shortName} 模型加载失败，已保留 ${fallbackHero.shortName}`;
        }
      }
    }
  }

  async _selectKaiju(kaijuId) {
    const next = getKaijuById(kaijuId);
    if (!next) return;
    this.kaijuConfig = next;
    this.vfx.setKaijuTheme(next);
    this.voice.prefetchKaijuClips(next.id);
    this._syncRosterTexts();
    this._setMenuPreviewTarget('kaiju', { flash: true });

    const needsDownload = Boolean(next.modelPath) && !this.kaiju._glbCache?.has(next.id);
    if (needsDownload) {
      this._setPreviewLoading(true, `🦖 正在召唤 ${next.shortName}...`);
    }
    if (this.ui.camStatusMsg) {
      this._rosterStatusUntil = Date.now() + 5000;
      this.ui.camStatusMsg.className = 'cam-status-msg';
      this.ui.camStatusMsg.textContent = next.modelPath
        ? `正在召唤 ${next.shortName} 3D 模型...`
        : `✅ 已切换挑战怪兽：${next.cnName}`;
    }
    try {
      const loaded = await this.kaiju.setKaiju(next, (received, total) => {
        if (!total || this.kaijuConfig.id !== next.id) return;
        const pct = Math.min(100, Math.round((received / total) * 100));
        this._setPreviewLoading(true, `🦖 正在召唤 ${next.shortName} (${pct}%)`);
        if (this.ui.camStatusMsg) {
          this.ui.camStatusMsg.textContent = `正在召唤 ${next.shortName} (${pct}%)...`;
        }
      });
      if (this.kaijuConfig.id === next.id) {
        saveRosterSelection(this.heroConfig.id, this.kaijuConfig.id);
        this._setPreviewLoading(false);
        if (needsDownload && this.mode === 'menu' && this.menuPreviewTarget === 'kaiju') {
          this.menuSwitchFlashTimer = 1.0;
        }
        if (this.ui.rosterPicker) this.ui.rosterPicker.dataset.loadedKaiju = next.id;
        if (this.ui.camStatusMsg) {
          this._rosterStatusUntil = Date.now() + 5000;
          this.ui.camStatusMsg.className = 'cam-status-msg ok';
          const boneInfo = loaded?.boneCount ? ` · ${loaded.boneCount} 骨骼已激活` : '';
          this.ui.camStatusMsg.textContent = `✅ 挑战怪兽已就位：${next.cnName}${boneInfo}`;
        }
      }
    } catch {
      if (this.kaijuConfig.id === next.id) {
        this._setPreviewLoading(false);
        const fallbackKaiju = this.kaiju.kaijuConfig || getKaijuById('vulcan_classic');
        this.kaijuConfig = fallbackKaiju;
        this.vfx.setKaijuTheme(fallbackKaiju);
        this._syncRosterTexts();
        if (this.ui.camStatusMsg) {
          this._rosterStatusUntil = Date.now() + 5000;
          this.ui.camStatusMsg.className = 'cam-status-msg error';
          this.ui.camStatusMsg.textContent = `⚠️ ${next.shortName} 模型加载失败，已保留 ${fallbackKaiju.shortName}`;
        }
      }
    }
  }

  _syncStartActionLabels(isRematch = false) {
    this.ui.rematchBanner?.classList.toggle('hidden', !isRematch);
    if (this.ui.btnStartMotion) {
      this.ui.btnStartMotion.textContent =
        this.motionEnabled && this.poseTracker.active
          ? '⚡ 选好啦 · 立即变身出击！'
          : '📷 开启摄像头 · 变身出击';
    }
    if (this.ui.btnStartKeyboard) {
      this.ui.btnStartKeyboard.textContent =
        isRematch && !this.motionEnabled ? '⚡ 选好啦 · 键鼠出击' : '改用键鼠体验';
    }
  }

  _openRematchRoster() {
    if (this._isRestReminderDue()) {
      this._showRestOverlay({ allowPhoto: this.mode === 'victory' && this.motionEnabled });
      return;
    }
    this._cancelPhotoCountdown();
    this._clearEndTimers();
    this._hideSkillCallout();
    this._victoryBgmReady = false;
    this.sound.stopBeam();
    this.photoStudioMode = 'idle';
    this.mode = 'menu';
    this._syncBGMMode();
    this.poseTracker.setPaused(false);
    this.poseTracker.setIdleThrottle(false);
    this.ui.hud.classList.add('hidden');
    this.ui.endOverlay.classList.add('hidden');
    this.ui.photoPreviewWrap.classList.add('hidden');
    this.ui.startOverlay.classList.remove('hidden');
    this._syncRosterTexts();
    this._syncStartActionLabels(true);
    this._enterMenuShowcase('hero', { resetEntities: true, flash: true });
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
      if (!this.poseTracker.loading && st.text && Date.now() > (this._rosterStatusUntil || 0)) {
        this.ui.camStatusMsg.className = st.done ? 'cam-status-msg ok' : 'cam-status-msg';
        this.ui.camStatusMsg.textContent = st.text;
      }
      if (!st.progress) this.ui.preloadBarWrap.classList.add('hidden');
      if (st.progress > 0 && !st.done) {
        this.ui.preloadBarWrap.classList.remove('hidden');
        this.ui.preloadBarFill.style.width = `${Math.round(st.progress * 100)}%`;
      } else if (st.done) {
        this.ui.preloadBarFill.style.width = '100%';
        this.voice.prefetchForMatch(this.heroConfig.id, this.kaijuConfig.id);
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
      const appKeys = (await caches.keys()).filter((k) => k.startsWith('ultraman-dyna-app-'));
      for (const cacheName of appKeys) {
        if (await caches.match(registration.scope, { cacheName })) {
          this.ui.offlineStatus.textContent = '已缓存至本机，下次可离线打开';
          return;
        }
      }
    } catch { /* Storage permissions must never block gameplay. */ }
  }

  notifyUpdateAvailable(targetId = 'latest') {
    if (this._updateNotified) return;
    this._updateNotified = true;

    // Prevent reload loops if a reload for this update already happened recently.
    const guardKey = 'ultraman-dyna-auto-reload';
    let recentlyReloaded = false;
    try {
      const prev = JSON.parse(sessionStorage.getItem(guardKey) || 'null');
      if (prev && (prev.id === targetId || Date.now() - prev.ts < 20000)) {
        recentlyReloaded = true;
      }
    } catch { /* Storage may be restricted */ }

    if (this.mode === 'menu' && !this.poseTracker.loading && !recentlyReloaded) {
      try {
        sessionStorage.setItem(guardKey, JSON.stringify({ id: targetId, ts: Date.now() }));
      } catch { /* Non-fatal */ }
      if (this.ui.camStatusMsg) {
        this.ui.camStatusMsg.className = 'cam-status-msg ok';
        this.ui.camStatusMsg.textContent = '✨ 检测到新版本，正在自动刷新...';
      }
      setTimeout(() => window.location.reload(), 350);
      return;
    }

    if (this.ui.updateToast) {
      this.ui.updateToast.classList.remove('hidden');
    }
  }

  async forceRefreshApp() {
    if (!navigator.onLine) {
      if (this.ui.camStatusMsg) {
        this.ui.camStatusMsg.className = 'cam-status-msg error';
        this.ui.camStatusMsg.textContent = '当前处于离线状态，联网后再点「检查更新」';
      }
      return;
    }

    if (this.ui.btnRefreshApp) {
      this.ui.btnRefreshApp.disabled = true;
      this.ui.btnRefreshApp.textContent = '正在刷新...';
    }
    if (this.ui.updateToastText) {
      this.ui.updateToastText.textContent = '✨ 正在更新到最新版本...';
    }

    try {
      // Clear ONLY app shell caches; preserve ultraman-dyna-models-v3 (4.44 MB AI + GLB + audio)!
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k !== 'ultraman-dyna-models-v3' && /^ultraman-dyna-(assets|app)-/.test(k))
            .map((k) => caches.delete(k))
        );
      }

      if ('serviceWorker' in navigator && window.isSecureContext) {
        const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
        if (reg) {
          await reg.update().catch(() => {});
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        }
      }
    } catch {
      // Still proceed with fresh reload even if storage APIs throw.
    }

    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('_r', String(Date.now()));
    window.location.replace(nextUrl.href);
  }

  _loadRestGuard() {
    const fallback = { preset: 'rounds:3', roundsPlayed: 0, playSec: 0, lastActiveAt: Date.now() };
    try {
      const saved = JSON.parse(window.localStorage.getItem(REST_GUARD_STORAGE_KEY) || 'null');
      if (!saved || typeof saved !== 'object') return fallback;
      const preset = typeof saved.preset === 'string' ? saved.preset : fallback.preset;
      const lastActiveAt = Number(saved.lastActiveAt) || Date.now();
      const restedEnough = Date.now() - lastActiveAt >= REST_AUTO_RESET_MS;
      return {
        preset,
        roundsPlayed: restedEnough ? 0 : Math.max(0, Number(saved.roundsPlayed) || 0),
        playSec: restedEnough ? 0 : Math.max(0, Number(saved.playSec) || 0),
        lastActiveAt: restedEnough ? Date.now() : lastActiveAt,
      };
    } catch {
      return fallback;
    }
  }

  _saveRestGuard() {
    if (!this.restGuard) return;
    this.restGuard.lastActiveAt = Date.now();
    try {
      window.localStorage.setItem(REST_GUARD_STORAGE_KEY, JSON.stringify(this.restGuard));
    } catch {
      // Storage may be restricted in private mode
    }
  }

  _parseRestPreset(preset = this.restGuard?.preset || 'rounds:3') {
    if (!preset || preset === 'off') return { type: 'off', limit: 0 };
    const [type, raw] = preset.split(':');
    const limit = Math.max(1, parseInt(raw, 10) || 3);
    if (type === 'minutes') return { type: 'minutes', limit };
    return { type: 'rounds', limit };
  }

  _isRestReminderDue() {
    const cfg = this._parseRestPreset();
    if (cfg.type === 'off') return false;
    if (cfg.type === 'rounds') return (this.restGuard?.roundsPlayed || 0) >= cfg.limit;
    if (cfg.type === 'minutes') return (this.restGuard?.playSec || 0) >= cfg.limit * 60;
    return false;
  }

  _setRestGuardPreset(preset) {
    this.restGuard.preset = preset;
    this._saveRestGuard();
    this._syncRestGuardUI();
  }

  _syncRestGuardUI() {
    if (!this.restGuard || !this.ui?.restGuardPills) return;
    const preset = this.restGuard.preset;
    this.ui.restGuardPills.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === preset);
    });
    if (!this.ui.restGuardProgress) return;
    const cfg = this._parseRestPreset(preset);
    if (cfg.type === 'off') {
      this.ui.restGuardProgress.textContent = '已关闭（不限时）';
    } else if (cfg.type === 'rounds') {
      const done = Math.min(cfg.limit, this.restGuard.roundsPlayed);
      this.ui.restGuardProgress.textContent = `满 ${cfg.limit} 局提醒 · 本轮 ${done}/${cfg.limit} 局`;
    } else {
      const mins = Math.min(cfg.limit, Math.floor(this.restGuard.playSec / 60));
      this.ui.restGuardProgress.textContent = `满 ${cfg.limit} 分钟提醒 · 本轮 ${mins}/${cfg.limit} 分钟`;
    }
  }

  _showRestOverlay({ allowPhoto = false } = {}) {
    this._cancelPhotoCountdown();
    this._clearEndTimers();
    this._hideSkillCallout();
    this._victoryBgmReady = false;
    this.sound.stopBeam();
    this._restOverlayOpen = true;
    this._syncBGMMode();
    this.poseTracker.setPaused(true);

    const rounds = Math.max(1, this.restGuard.roundsPlayed);
    const mins = Math.max(1, Math.round(this.restGuard.playSec / 60));
    if (this.ui.restSummaryPill) {
      this.ui.restSummaryPill.textContent = `本轮已完成 ${rounds} 局守护任务 · 累计活动约 ${mins} 分钟`;
    }
    this.ui.btnRestOk?.classList.remove('hidden');
    this.ui.btnRestPhoto?.classList.toggle('hidden', !(allowPhoto && this.motionEnabled));
    this.ui.restRestingBanner?.classList.add('hidden');
    this.ui.parentGateBox?.classList.add('hidden');
    if (this.ui.parentGateMsg) this.ui.parentGateMsg.textContent = '';

    this.ui.restOverlay?.classList.remove('hidden');
    this.sound.playColorTimerChime();
    this.voice.play('rest_reminder', true);
  }

  _hideRestOverlay() {
    this._restOverlayOpen = false;
    this.ui.restOverlay?.classList.add('hidden');
    this.ui.parentGateBox?.classList.add('hidden');
    this._syncBGMMode();
  }

  _acceptRestCeremony() {
    this._unlockAudioOnGesture();
    this._cancelPhotoCountdown();
    this.sound.stopBeam();
    // Shut down camera & pose tracking immediately so the iPad cools down and privacy dot turns off!
    this.poseTracker.disable();
    this.motionEnabled = false;
    this.ultraman.motionPose = null;
    this._setMotionUI(false);

    this.ui.btnRestOk?.classList.add('hidden');
    this.ui.btnRestPhoto?.classList.add('hidden');
    this.ui.restRestingBanner?.classList.remove('hidden');
    this.sound.playStarEarned();
  }

  _openParentMathGate(preserveMsg = false) {
    if (!this.ui.parentGateBox || !this.ui.parentGateOptions || !this.ui.parentGateQuestion) return;
    this.ui.parentGateBox.classList.remove('hidden');
    if (!preserveMsg && this.ui.parentGateMsg) this.ui.parentGateMsg.textContent = '';

    const a = 6 + Math.floor(Math.random() * 4); // 6..9
    const b = 6 + Math.floor(Math.random() * 4); // 6..9
    const ans = a * b;
    this._parentMathAnswer = ans;
    this.ui.parentGateQuestion.textContent = `请家长轻点正确答案解锁下一轮：${a} × ${b} = ?`;

    const choices = new Set([ans]);
    while (choices.size < 3) {
      const offset = (Math.floor(Math.random() * 5) + 1) * (Math.random() > 0.5 ? 1 : -1);
      const wrong = ans + offset;
      if (wrong > 10 && wrong !== ans) choices.add(wrong);
    }
    const shuffled = Array.from(choices).sort(() => Math.random() - 0.5);

    this.ui.parentGateOptions.innerHTML = '';
    for (const val of shuffled) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'parent-ans-btn';
      btn.dataset.answer = String(val);
      btn.textContent = String(val);
      btn.addEventListener('click', () => this._handleParentMathAnswer(val));
      this.ui.parentGateOptions.appendChild(btn);
    }
  }

  _handleParentMathAnswer(val) {
    if (val !== this._parentMathAnswer) {
      this._openParentMathGate(true);
      if (this.ui.parentGateMsg) {
        this.ui.parentGateMsg.textContent = '不对哦，请爸爸妈妈来帮忙点一下~';
      }
      return;
    }

    // Parent unlocked! Reset counter for a fresh session.
    this.restGuard.roundsPlayed = 0;
    this.restGuard.playSec = 0;
    this._saveRestGuard();
    this._syncRestGuardUI();
    this._hideRestOverlay();
    this.poseTracker.setPaused(false);
    this.ui.endRestNotice?.classList.add('hidden');
    if (this.ui.btnRestart) {
      this.ui.btnRestart.textContent = '🦸 再来一盘 · 选奥特曼 (R)';
    }

    // If camera was shut down during rest acceptance, return cleanly to Start Screen so parent can re-enable camera.
    if (!this.motionEnabled) {
      this.mode = 'menu';
      this.ui.hud.classList.add('hidden');
      this.ui.endOverlay.classList.add('hidden');
      this.ui.startOverlay.classList.remove('hidden');
      this._syncStartActionLabels(false);
      this._enterMenuShowcase('hero', { resetEntities: true, flash: true });
      this._syncBGMMode();
    } else if (this.mode === 'victory' || this.mode === 'defeat') {
      this.ui.handsfreeRestart.classList.remove('hidden');
    }
    this.sound.playStarEarned();
  }

  async _startWithMotion() {
    this._unlockAudioOnGesture();
    if (this._isRestReminderDue()) {
      this._showRestOverlay({ allowPhoto: false });
      return;
    }
    // If camera is already active (e.g. rematch after choosing a new Ultraman!), launch immediately with 0 delay!
    if (this.motionEnabled && this.poseTracker.active) {
      this._setMotionUI(true);
      this.startFlow();
      return;
    }
    this.ui.btnStartMotion.disabled = true;
    this.ui.btnStartMotion.textContent = '正在启动体感识别...';
    this.ui.camStatusMsg.className = 'cam-status-msg';

    const ok = await this.poseTracker.enable((status) => {
      this.ui.camStatusMsg.textContent = status;
    });

    this.ui.btnStartMotion.disabled = false;
    this._syncStartActionLabels(false);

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
    // Start with 60% energy (3/5 stars) so kids can fire Solgent Beam anytime right away!
    this.starPoints = 300;
    this.stars = 3;
    this.ultraman.energy = 60;
    this.waveIndex = 0;
    this.beamDmgAccum = 0;
    this.clashActive = false;
    this.clashProgress = 0.35;
    this.lastCheerCombo = 0;
    this._lastBeamShoutAt = 0;
    this._eyeLaserBlockRewarded = false;
    this._eyeLaserDmgAccum = 0;
    this.skillsLeftInWave = 0;
    this._clearEndTimers();
    this._cancelPhotoCountdown();
    this.photoStudioMode = 'idle';
    this.poseTracker.setPaused(false);
    this.poseTracker.setIdleThrottle(false);
    this.poseTracker.setBarrageMode(false);
    this.poseTracker.setBeamMode(false);
    this.ui.floatingLayer.innerHTML = '';
    this._hideSkillCallout();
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
    this._unlockAudioOnGesture();
    if (this._isRestReminderDue()) {
      this._showRestOverlay({ allowPhoto: this.mode === 'victory' && this.motionEnabled });
      return;
    }
    if (this.mode === 'menu') {
      this._leaveMenuShowcase();
    }
    this._clearVictoryBgmTimer();
    this._victoryBgmReady = false;
    this.voice.prefetchForMatch(this.heroConfig.id, this.kaijuConfig.id);
    this._rosterStatusUntil = 0;
    this._resetEntities();
    this.ui.rematchBanner?.classList.add('hidden');
    this.ui.startOverlay.classList.add('hidden');
    this.ui.endOverlay.classList.add('hidden');
    this.ui.hud.classList.remove('hidden');

    this.mode = 'transform';
    this._syncBGMMode();
    this.ultraman.isTransforming = true;
    this.ultraman.transformProgress = 0;
    this.kaiju.group.visible = false;
    this.ui.transformBanner.classList.remove('hidden', 'hero-entrance-banner');
    this.ui.transformTrack?.classList.remove('hidden');
    this.ui.btnSkipTransform?.classList.remove('hidden');
    if (this.ui.transformEyebrow) {
      this.ui.transformEyebrow.textContent = 'FLASH TRANSFORMATION · 闪光变身';
    }
    this.ui.transformFill.style.width = '0%';
    this.ui.transformTitle.textContent = this.motionEnabled
      ? `✨ 高举一只手，变身${this.heroConfig.cnName}！`
      : `✨ 点击下方或按 Space，变身${this.heroConfig.cnName}！`;

    this.voice.playHero('transform_prompt', this.heroConfig.id, true);
  }

  _triggerScreenFlash() {
    this.ui.screenFlash.classList.add('active');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        this.ui.screenFlash.classList.remove('active');
      });
    });
  }

  // Step 2A of Arcade Flow: Golden Flash Landing + Hero Entrance Fanfare & Breathing Pause!
  _completeTransformation() {
    if (this.mode !== 'transform') return;
    this.ultraman.isTransforming = false;
    this.ultraman.transformGroup.visible = false;

    this._triggerScreenFlash();
    this.sound.playTransformFlash();

    const heroGlow = this.heroConfig?.beamColors?.sheath ?? 0xffe46b;
    this.ultraman.position.set(0, 4.6, 7.6);
    this.ultraman.velocity.set(0, -8.5, 0);
    this.ultraman.onGround = false;
    // Face front-heroic toward the sweeping entrance camera while Kaiju stays off-stage!
    this.ultraman.facingYaw = 0.22;
    this.ultraman.group.rotation.y = 0.22;
    this.kaiju.group.visible = false;
    this.vfx.spawnShockwave(this.ultraman.position, 18, 28, heroGlow, false);
    this.vfx.spawnSparks(this.ultraman.position.clone().add(new THREE.Vector3(0, 3.8, 0)), 0xffe46b, 28, 20);
    this.shakeAmount = 0.72;

    // Show proud Hero Entrance Callout Banner while soaring entrance fanfare plays!
    this.ui.transformBanner.classList.remove('hidden');
    this.ui.transformBanner.classList.add('hero-entrance-banner');
    this.ui.transformTrack?.classList.add('hidden');
    this.ui.btnSkipTransform?.classList.add('hidden');
    if (this.ui.transformEyebrow) {
      this.ui.transformEyebrow.textContent = this.heroConfig.typeTag;
    }
    if (this.ui.transformTitle) {
      this.ui.transformTitle.textContent = `✨ ${this.heroConfig.cnName} · 闪耀登场！`;
    }

    this.mode = 'hero_entrance';
    this.heroEntranceTimer = 7.6; // Generous cap covering longest hero intro (~4.8s) + 2.15s fanfare pause
    this._heroEntranceVoiceDone = false;
    this._heroEntrancePauseLeft = 2.15; // Dedicated heroic BGM showcase pause AFTER hero voice ends!
    this._syncBGMMode();

    this.voice.playHero('transform_done', this.heroConfig.id, true, {
      onEnded: () => {
        if (this.mode === 'hero_entrance') {
          this._heroEntranceVoiceDone = true;
        }
      },
    });
  }

  // Step 2B of Arcade Flow: Dramatic Kaiju Entrance & Dossier Reveal (after Hero Entrance pause!)
  _beginKaijuIntro() {
    if (this.mode !== 'hero_entrance') return;
    this.ui.transformBanner.classList.add('hidden');
    this.ui.transformBanner.classList.remove('hero-entrance-banner');

    this.ultraman.position.set(0, 0, 7.6);
    this.ultraman.velocity.set(0, 0, 0);
    this.ultraman.onGround = true;
    this.ultraman.facingYaw = Math.PI;
    this.ultraman.group.rotation.y = Math.PI;

    this.mode = 'kaiju_intro';
    this.introTimer = 6.2; // Generous cap so full 4.5s Kaiju warning always completes cleanly before Wave 1
    this._kaijuIntroVoiceDone = false;
    this._kaijuIntroPauseLeft = 0.75;
    this._syncBGMMode();

    this.kaiju.group.visible = true;
    const kaijuRingColor = this.kaijuConfig?.ringColor ?? 0xff5a14;
    this.vfx.spawnShockwave(this.kaiju.position, 20, 24, kaijuRingColor, false);
    this.vfx.spawnSparks(this.kaiju.getCenterWorld(), kaijuRingColor, 24, 18);
    this.shakeAmount = 0.58;
    this.ui.kaijuDossier.classList.remove('hidden');

    this.sound.playKaijuRoar();
    this.voice.playKaiju('kaiju_appear', this.kaijuConfig.id, true, {
      onEnded: () => {
        if (this.mode === 'kaiju_intro') {
          this._kaijuIntroVoiceDone = true;
        }
      },
    });
  }

  _hideSkillCallout() {
    if (this._skillCalloutTimer) {
      clearTimeout(this._skillCalloutTimer);
      this._skillCalloutTimer = null;
    }
    if (this.ui.skillCallout) {
      this.ui.skillCallout.classList.add('hidden');
      this.ui.skillCallout.classList.remove('active', 'is-kaiju');
    }
  }

  _showSkillCallout(title, sub, accentCss = '#38e8ff', { isKaiju = false, durationMs = 2400 } = {}) {
    const el = this.ui.skillCallout;
    if (!el) return;
    if (this._skillCalloutTimer) {
      clearTimeout(this._skillCalloutTimer);
      this._skillCalloutTimer = null;
    }
    el.style.setProperty('--skill-accent', accentCss);
    el.classList.toggle('is-kaiju', Boolean(isKaiju));
    if (this.ui.skillCalloutSub) this.ui.skillCalloutSub.textContent = sub;
    if (this.ui.skillCalloutTitle) this.ui.skillCalloutTitle.textContent = title;
    el.classList.remove('hidden', 'active');
    void el.offsetWidth;
    el.classList.add('active');
    this._skillCalloutTimer = setTimeout(() => {
      this._skillCalloutTimer = null;
      el.classList.add('hidden');
      el.classList.remove('active');
    }, durationMs);
  }

  _playHeroBeamShout() {
    const now = performance.now();
    if (now - this._lastBeamShoutAt < 3200) return;
    this._lastBeamShoutAt = now;
    this.voice.playHero('beam_fire', this.heroConfig.id, true);
    this._showSkillCallout(
      `⚡ ${this.heroConfig.beamName}！`,
      `${this.heroConfig.enName} · 必杀光线`,
      this.heroConfig.accentCss || '#38e8ff',
      { isKaiju: false, durationMs: 2400 }
    );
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
    this.kaiju.cancelActiveAttack();
    this.vfx.updateBeamClash(false, this.kaiju.getMouthWorld(), this.kaiju.getCenterWorld(), this.elapsedTime);
    this.vfx.updateEyeLaser(false, this.kaiju.getEyeOriginWorld(), this.ultraman.position, this.elapsedTime);

    const hasSignatureSkill =
      this.kaijuConfig?.id === 'five_king' || this.kaijuConfig?.id === 'gomora_3d';
    const cycle = hasSignatureSkill
      ? ['barrage', 'kaiju_skill', 'jump', 'throw']
      : ['barrage', 'throw', 'jump'];
    let next = forcedType;
    if (!next) {
      if (this.stars >= this.maxStars) {
        next = 'beam_clash';
      } else {
        next = cycle[this.waveIndex % cycle.length];
        this.waveIndex += 1;
      }
    } else if (next !== 'beam_clash') {
      const forcedIdx = cycle.indexOf(next);
      if (forcedIdx >= 0) {
        this.waveIndex = forcedIdx + 1;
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
      this.ui.waveSub.textContent = '弯刀手刀连打 · 有能量随时可发激光！';
      this.ui.waveTitle.textContent = '双手交替挥出手刀弯刀波，或摆十字发激光！';
      this.voice.play('wave_barrage', true);
    } else if (next === 'kaiju_skill') {
      this.poseTracker.setBarrageMode(true);
      this.ui.wavePrompt.classList.add('wave-skill');
      if (this.kaijuConfig?.id === 'five_king') {
        this.waveTimer = 11.5;
        this.waveSubTimer = 0.85;
        this.skillsLeftInWave = 2;
        this.ui.waveIcon.textContent = '👁️';
        this.ui.waveSub.textContent = '五帝王专属绝招 · 左手眼Q巨眼激光！';
        this.ui.waveTitle.textContent = '大眼睛要发激光啦！摆十字挡住，或挥手打断它！';
        this.voice.play('skill_five_king_eye', true);
        this._showSkillCallout('👁️ 眼Q巨眼激光！', 'FIVE KING · 五帝王绝招', '#d058ff', {
          isKaiju: true,
          durationMs: 2300,
        });
      } else {
        this.waveTimer = 9.5;
        this.waveSubTimer = 0.75;
        this.skillsLeftInWave = 1;
        this.ui.waveIcon.textContent = '⚡';
        this.ui.waveSub.textContent = '哥莫拉专属绝招 · 超振动波！';
        this.ui.waveTitle.textContent = '哥莫拉头角发射超振动波！快挥手打碎光环！';
        this.voice.play('skill_gomora_wave', true);
        this._showSkillCallout('⚡ 超振动波！', 'GOMORA · 哥莫拉绝招', '#ff9f24', {
          isKaiju: true,
          durationMs: 2300,
        });
      }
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
      this.ui.waveTitle.textContent = `摆出十字 / L 手势不动，发射${this.heroConfig.beamName}！`;
      this.ui.clashBarWrap.classList.remove('hidden');
      this.ui.clashBarFill.style.width = '36%';
      this.voice.play('wave_beam', true);
    }
    this._syncBGMMode();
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
        const volleyCount = this.kaijuConfig?.id === 'vulcan_classic' ? 3 : 1;
        this.kaiju.commandFireballVolley(volleyCount);
      }
      if (this.waveTimer <= 0) {
        this._startNextWave();
      }
    } else if (this.waveType === 'kaiju_skill') {
      if (this.kaiju.state === 'idle') {
        this.waveSubTimer -= dt;
      }
      if (this.waveSubTimer <= 0 && this.skillsLeftInWave > 0 && this.kaiju.state === 'idle') {
        this.skillsLeftInWave -= 1;
        if (this.kaijuConfig?.id === 'five_king') {
          this.waveSubTimer = 1.4;
          this.sound.playKaijuRoar();
          this.kaiju.commandEyeLaser();
        } else {
          this.waveSubTimer = 2.0;
          this.sound.playKaijuRoar();
          this.kaiju.commandOscillatoryWave(3);
        }
      }
      const noActiveHazards =
        this.kaiju.state === 'idle' &&
        this.vfx.oscillatoryWaves.length === 0;
      if (this.waveTimer <= 0 || (this.skillsLeftInWave === 0 && noActiveHazards && this.waveTimer < 3.5)) {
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
          this._syncBGMMode();
        }
        // Slower, more epic ~4s beam clash tug-of-war so kids enjoy a longer laser blast!
        this.clashProgress = Math.min(1.0, this.clashProgress + dt * 0.16);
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

    this.starPoints = 150;
    this.stars = 1;
    this.ultraman.energy = 30;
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
    this.waveType = 'barrage';
    this.beamHeld = false;
    this.clashActive = false;
    this.poseTracker.setBarrageMode(false);
    this.poseTracker.setBeamMode(false);
    this.ultraman.isFiringBeam = false;
    this.ultraman.isShielding = false;
    this.ultraman.beamCharge = 0;
    this.ultraman.updateSpeciumVisual(
      false,
      this.ultraman.beamOriginWorld,
      this.ultraman.beamDirWorld,
      1,
      this.elapsedTime
    );
    this.vfx.updateBeamClash(false, this.kaiju.getMouthWorld(), this.kaiju.getCenterWorld(), this.elapsedTime);
    this.vfx.updateEyeLaser(false, this.kaiju.getEyeOriginWorld(), this.ultraman.position, this.elapsedTime);
    this._hideSkillCallout();
    this.ui.wavePrompt.classList.add('hidden');
    this.sound.stopBeam();
    this._clearEndTimers();
    this._victoryBgmReady = false;
    this.bgm.setMode('off');

    this.restGuard.roundsPlayed += 1;
    this._saveRestGuard();
    this._syncRestGuardUI();
    const restDue = this._isRestReminderDue();

    if (victory) {
      this.sound.playExplosion(true);
      this.vfx.spawnExplosion(this.kaiju.getCenterWorld(), 7.8, 0xff7722);
      this.vfx.spawnShockwave(this.kaiju.position, 32, 34, 0x38e8ff, false);
      this._endVoiceTimer = setTimeout(() => {
        this._endVoiceTimer = null;
        if (this.mode !== 'victory') return;
        this.sound.playVictory();
        this.voice.play('victory', true);
      }, 450);
      this._victoryBgmTimer = setTimeout(() => {
        this._victoryBgmTimer = null;
        if (this.mode === 'victory' && !this._restOverlayOpen && this.photoStudioMode === 'idle') {
          this._victoryBgmReady = true;
          this._syncBGMMode();
        }
      }, 1050);
    } else {
      this.voice.play('defeat', true);
    }

    const delay = victory ? 2100 : 800;
    this._endOverlayTimer = setTimeout(() => {
      this._endOverlayTimer = null;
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
        ? `阳光都市公园重归欢声笑语，${this.heroConfig.cnName}为你点赞！`
        : '别灰心，举起双手再来挑战一次吧！';
      this.ui.statCombo.textContent = `${this.stats.maxCombo}`;
      this.ui.statBoulders.textContent = `${this.stats.bouldersSmashed} 块`;
      this.ui.statBeams.textContent = `${this.stats.beamFinishers} 次`;
      this.ui.endRestNotice?.classList.toggle('hidden', !restDue);
      if (this.ui.btnRestart) {
        this.ui.btnRestart.textContent = restDue
          ? `🌙 陪${this.heroConfig.shortName}回光之国充能休息`
          : '🦸 再来一盘 · 选奥特曼 (R)';
      }
      this.ui.handsfreeRestart.classList.toggle('hidden', !this.motionEnabled || restDue);
      this.ui.btnPhotoCard.classList.toggle('hidden', !this.motionEnabled || !victory);
      if (this.motionEnabled && victory) {
        this._ensurePhotoStickersLoaded();
      }
      this.ui.handsfreeFill.style.width = '0%';
      this.endScreenReady = true;
      this.poseTracker.setIdleThrottle(true);
      this.ui.endOverlay.classList.remove('hidden');

      if (restDue && (!victory || !this.motionEnabled)) {
        this._endRestTimer = setTimeout(() => {
          this._endRestTimer = null;
          if (this.endScreenReady && this._isRestReminderDue() && this.photoStudioMode === 'idle') {
            this._showRestOverlay({ allowPhoto: false });
          }
        }, 1600);
      }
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

  _getActivePhotoPoses() {
    const list = this.heroConfig?.photoPoses;
    return Array.isArray(list) && list.length > 0 ? list : PHOTO_POSES;
  }

  _ensurePhotoStickersLoaded() {
    const poses = this._getActivePhotoPoses();
    for (const pose of poses) {
      if (!pose.image || this._photoStickerImgs[pose.image]) continue;
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (this.photoStudioMode === 'preview') this._renderPhotoFrame();
      };
      img.src = new URL(pose.image, document.baseURI).href;
      this._photoStickerImgs[pose.image] = img;
    }
  }

  _cyclePhotoPose() {
    const poses = this._getActivePhotoPoses();
    this.photoPoseIndex = (this.photoPoseIndex + 1) % poses.length;
    const pose = poses[this.photoPoseIndex] || poses[0];
    const useSticker = Boolean(this.heroConfig?.useStickerPoses && pose.image);
    const sticker = useSticker ? this._photoStickerImgs[pose.image] : null;
    if (!sticker || !sticker.complete || !sticker.naturalWidth) {
      this._renderDynaPhotoCutout();
    }
    this.ui.btnSwitchPose.textContent = `🦸 ${pose.label}`;
    this.sound.playStarEarned();
    this._renderPhotoFrame();
    if (this._photoCountdownTimer) {
      this._startPhotoCountdown(5);
    } else {
      this.ui.photoStudioStatus.textContent = `📷 实时合影中 · ${pose.tip}（点「手动拍照」或「5秒倒计时拍」）`;
    }
  }

  // Render a crisp transparent 3D portrait cutout of Ultraman using the existing WebGLRenderer (fallback for custom uploaded .glb!)
  _renderDynaPhotoCutout() {
    const poses = this._getActivePhotoPoses();
    const pose = poses[this.photoPoseIndex % poses.length] || poses[0];
    const w = 420;
    const h = 540;

    if (!this._dynaPortraitRT) {
      this._dynaPortraitRT = new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
      });
    }
    if (!this._dynaCutoutCanvas) {
      this._dynaCutoutCanvas = document.createElement('canvas');
      this._dynaCutoutCanvas.width = w;
      this._dynaCutoutCanvas.height = h;
    }

    const u = this.ultraman;
    const prevChildVis = this.scene.children.map((c) => c.visible);
    const prevBg = this.scene.background;
    const prevFog = this.scene.fog;
    const prevTarget = this.renderer.getRenderTarget();
    const prevClearColor = new THREE.Color();
    this.renderer.getClearColor(prevClearColor);
    const prevClearAlpha = this.renderer.getClearAlpha();
    const prevShadow = this.renderer.shadowMap.enabled;

    const prevPos = u.group.position.clone();
    const prevRot = u.group.rotation.clone();

    // Dedicated front studio key light so Dyna's face, eyes & metallic chest armor shine brightly in the photo!
    const studioKey = new THREE.DirectionalLight(0xfffaf0, 1.85);
    studioKey.position.set(2.8, 7.2, 10.5);
    const studioRim = new THREE.DirectionalLight(0x66e8ff, 1.15);
    studioRim.position.set(-5.0, 6.5, 4.0);
    this.scene.add(studioKey);
    this.scene.add(studioRim);

    try {
      for (const child of this.scene.children) {
        if (child === u.group || child.isLight) {
          child.visible = true;
        } else {
          child.visible = false;
        }
      }

      // Position Ultraman facing camera slightly turned left toward the child on the left side of the photo!
      u.group.position.set(0, 0, 0);
      u.group.rotation.set(0, -0.22, 0);
      u.applyPhotoPose(pose.id);
      u.group.updateMatrixWorld(true);

      const portraitCam = new THREE.PerspectiveCamera(36, w / h, 0.5, 40);
      portraitCam.position.set(0.32, 5.45, 11.4);
      portraitCam.lookAt(0, 5.05, 0);

      this.scene.background = null;
      this.scene.fog = null;
      this.renderer.shadowMap.enabled = false;
      this.renderer.setRenderTarget(this._dynaPortraitRT);
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.clear(true, true, true);
      this.renderer.render(this.scene, portraitCam);

      const pixels = new Uint8Array(w * h * 4);
      this.renderer.readRenderTargetPixels(this._dynaPortraitRT, 0, 0, w, h, pixels);

      const pctx = this._dynaCutoutCanvas.getContext('2d');
      const imgData = pctx.createImageData(w, h);
      const dst = imgData.data;

      // Flip WebGL Y-axis & apply sRGB gamma LUT while preserving crisp alpha transparency
      for (let y = 0; y < h; y++) {
        const srcRow = (h - 1 - y) * w * 4;
        const dstRow = y * w * 4;
        for (let x = 0; x < w * 4; x += 4) {
          const a = pixels[srcRow + x + 3];
          dst[dstRow + x + 3] = a;
          if (a > 0) {
            dst[dstRow + x] = LINEAR_TO_SRGB_LUT[pixels[srcRow + x]];
            dst[dstRow + x + 1] = LINEAR_TO_SRGB_LUT[pixels[srcRow + x + 1]];
            dst[dstRow + x + 2] = LINEAR_TO_SRGB_LUT[pixels[srcRow + x + 2]];
          }
        }
      }
      pctx.putImageData(imgData, 0, 0);
    } finally {
      this.scene.remove(studioKey);
      this.scene.remove(studioRim);
      for (let i = 0; i < prevChildVis.length && i < this.scene.children.length; i++) {
        this.scene.children[i].visible = prevChildVis[i];
      }
      u.group.position.copy(prevPos);
      u.group.rotation.copy(prevRot);
      u.group.updateMatrixWorld(true);
      this.scene.background = prevBg;
      this.scene.fog = prevFog;
      this.renderer.shadowMap.enabled = prevShadow;
      this.renderer.setRenderTarget(prevTarget);
      this.renderer.setClearColor(prevClearColor, prevClearAlpha);
    }
  }

  _cancelPhotoCountdown() {
    if (this._photoCountdownTimer) {
      clearInterval(this._photoCountdownTimer);
      this._photoCountdownTimer = null;
    }
    this.photoCountdownSec = 0;
    if (this.ui.photoCountdownOverlay) {
      this.ui.photoCountdownOverlay.classList.add('hidden');
    }
    if (this.ui.btnCountdownPhoto) {
      this.ui.btnCountdownPhoto.textContent = '⏱ 5秒倒计时拍';
    }
    if (this.ui.btnSnapPhoto) {
      this.ui.btnSnapPhoto.textContent = '📷 手动拍照';
    }
  }

  _startPhotoCountdown(seconds = 5) {
    if (this.photoStudioMode !== 'preview') return;
    this._unlockAudioOnGesture();
    this._cancelPhotoCountdown();

    const poses = this._getActivePhotoPoses();
    const pose = poses[this.photoPoseIndex % poses.length] || poses[0];
    this.photoCountdownSec = seconds;

    const showTick = (sec) => {
      if (this.ui.photoCountdownOverlay && this.ui.photoCountdownNum) {
        this.ui.photoCountdownOverlay.classList.remove('hidden');
        this.ui.photoCountdownNum.textContent = String(sec);
        this.ui.photoCountdownNum.classList.remove('pop');
        void this.ui.photoCountdownNum.offsetWidth;
        this.ui.photoCountdownNum.classList.add('pop');
      }
      this.ui.photoStudioStatus.textContent = `⏱ ${sec} 秒后自动拍照 · ${pose.tip}`;
      if (this.ui.btnCountdownPhoto) {
        this.ui.btnCountdownPhoto.textContent = '⏱ 重新倒计时';
      }
      if (this.ui.btnSnapPhoto) {
        this.ui.btnSnapPhoto.textContent = '📷 立刻手动拍';
      }
      this.sound.playCountdownTick(sec);
    };

    showTick(this.photoCountdownSec);
    this._photoCountdownTimer = setInterval(() => {
      if (this.photoStudioMode !== 'preview') {
        this._cancelPhotoCountdown();
        return;
      }
      this.photoCountdownSec -= 1;
      if (this.photoCountdownSec <= 0) {
        this._cancelPhotoCountdown();
        this._snapHeroPhoto();
        return;
      }
      showTick(this.photoCountdownSec);
    }, 1000);
  }

  _openPhotoPreview({ autoCountdown = true } = {}) {
    const video = document.getElementById('webcam-video');
    if (!video || video.readyState < 2) return;
    this.sound.stopBeam();
    this._cancelPhotoCountdown();

    const poses = this._getActivePhotoPoses();
    this.photoPoseIndex = this.photoPoseIndex % poses.length;
    const useSticker = Boolean(this.heroConfig?.useStickerPoses);
    if (useSticker) this._ensurePhotoStickersLoaded();
    const pose = poses[this.photoPoseIndex] || poses[0];
    const sticker = useSticker && pose.image ? this._photoStickerImgs[pose.image] : null;
    if (!sticker || !sticker.complete || !sticker.naturalWidth) {
      this._renderDynaPhotoCutout();
    }

    this.photoStudioMode = 'preview';
    this._clearVictoryBgmTimer();
    this._victoryBgmReady = false;
    this._syncBGMMode();
    this.poseTracker.setPaused(true);
    this.ui.photoPreviewWrap.classList.remove('hidden');
    this.ui.photoLiveCanvas.classList.remove('hidden');
    this.ui.photoPreviewImg.classList.add('hidden');
    this.ui.photoFilenameTag.classList.add('hidden');
    this.ui.btnSnapPhoto.classList.remove('hidden');
    this.ui.btnCountdownPhoto?.classList.remove('hidden');
    this.ui.btnSwitchPose.classList.remove('hidden');
    this.ui.btnSwitchPose.textContent = `🦸 ${pose.label}`;
    this.ui.btnSavePhoto?.classList.add('hidden');
    this.ui.btnRetakePhoto.classList.add('hidden');
    this.ui.btnPhotoCard.classList.add('hidden');
    this.ui.handsfreeRestart.classList.add('hidden');
    this.ui.handsfreeFill.style.width = '0%';
    this._renderPhotoFrame();

    if (autoCountdown) {
      this._startPhotoCountdown(5);
    } else {
      this.ui.photoStudioStatus.textContent = `📷 重新拍照中 · ${pose.tip}（点「手动拍照」或「5秒倒计时拍」）`;
    }
  }

  _closePhotoStudio() {
    this._cancelPhotoCountdown();
    this.photoStudioMode = 'idle';
    this._syncBGMMode();
    this.poseTracker.setPaused(false);
    this.poseTracker.setIdleThrottle(this.mode === 'victory' || this.mode === 'defeat');
    this.ui.photoPreviewWrap.classList.add('hidden');
    const restDue = this._isRestReminderDue();
    if (this.motionEnabled) {
      this.ui.handsfreeRestart.classList.toggle('hidden', restDue);
      if (this.mode === 'victory') {
        this.ui.btnPhotoCard.classList.remove('hidden');
      }
    }
    if (restDue) {
      this._showRestOverlay({ allowPhoto: this.mode === 'victory' && this.motionEnabled });
    }
  }

  _renderPhotoFrame() {
    const frame = this.poseTracker.getUprightVideoFrame();
    const c = this.ui.photoLiveCanvas;
    if (!frame || !c) return false;

    const ctx = c.getContext('2d');
    const cw = c.width;
    const ch = c.height;

    // Aspect-preserving mirrored cover crop using the orientation-corrected camera frame!
    const { source, width: vw, height: vh } = frame;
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
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, cw, ch);
    ctx.restore();

    // Composite high-detail AI tokusatsu studio sticker on the right side for all 6 built-in Ultraman heroes!
    const poses = this._getActivePhotoPoses();
    const pose = poses[this.photoPoseIndex % poses.length] || poses[0];
    const useSticker = Boolean(this.heroConfig?.useStickerPoses && pose.image);
    const stickerImg = useSticker ? this._photoStickerImgs[pose.image] : null;
    const hasSticker = Boolean(stickerImg && stickerImg.complete && stickerImg.naturalWidth > 0);
    const portraitSource = hasSticker ? stickerImg : this._dynaCutoutCanvas;

    if (portraitSource) {
      const dynaW = hasSticker ? pose.drawW : 360;
      const dynaH = hasSticker ? pose.drawH : 463;
      const dynaX = cw - dynaW + (hasSticker ? pose.offsetX : 26);
      const dynaY = hasSticker ? pose.offsetY : 26;

      // Subtle glowing hero rim aura behind Ultraman so he pops naturally in the real-world room photo
      const aura = ctx.createRadialGradient(
        dynaX + dynaW * 0.48,
        dynaY + dynaH * 0.42,
        24,
        dynaX + dynaW * 0.48,
        dynaY + dynaH * 0.42,
        220
      );
      aura.addColorStop(0, pose.glow);
      aura.addColorStop(0.55, 'rgba(56, 232, 255, 0.14)');
      aura.addColorStop(1, 'rgba(56, 232, 255, 0)');
      ctx.fillStyle = aura;
      ctx.fillRect(dynaX - 60, 0, dynaW + 80, ch);

      ctx.save();
      ctx.shadowColor = 'rgba(10, 28, 64, 0.6)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetX = -4;
      ctx.shadowOffsetY = 6;
      ctx.drawImage(portraitSource, dynaX, dynaY, dynaW, dynaH);
      ctx.restore();
    }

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
    ctx.fillText(`★ 光之小勇士 · ${this.heroConfig.cnName}决战纪念`, 36, ch - 64);

    ctx.fillStyle = '#d8f6ff';
    ctx.font = 'bold 17px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(
      `最高连击 ${this.stats.maxCombo}  ·  击碎巨石 ${this.stats.bouldersSmashed} 块  ·  必杀 ${this.stats.beamFinishers} 次  ·  ${formatted}`,
      36,
      ch - 30
    );
    return true;
  }

  _dataUrlToPngFile(dataUrl, filename) {
    try {
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx < 0) return null;
      const bin = atob(dataUrl.slice(commaIdx + 1));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: 'image/png' });
      if (typeof File === 'function') {
        return new File([blob], filename, { type: 'image/png' });
      }
      return null;
    } catch {
      return null;
    }
  }

  _canSharePhotoFile(file) {
    if (!file || typeof navigator === 'undefined') return false;
    if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
    try {
      return navigator.canShare({ files: [file] });
    } catch {
      return false;
    }
  }

  _triggerDirectPhotoDownload() {
    const link = this.ui.photoDownloadLink;
    if (!link || !this._capturedPhoto) return;
    link.href = this._capturedPhoto.dataUrl;
    link.download = this._capturedPhoto.filename;
    link.click();
  }

  async _saveCapturedPhoto() {
    const photo = this._capturedPhoto;
    if (!photo) return;

    // On iPad / iPhone / touch devices supporting Web Share Level 2, invoke native share sheet
    // synchronously inside the click gesture so users can tap "存储图像" straight into Photos!
    if (this.isTouchDevice && this._canSharePhotoFile(photo.file)) {
      try {
        await navigator.share({
          files: [photo.file],
          title: `光之小勇士 · ${this.heroConfig.cnName}合影`,
        });
        this.ui.photoStudioStatus.textContent = '✅ 已调起系统分享/相册保存！也可点「重新拍照」再拍一张';
        return;
      } catch (err) {
        if (err?.name === 'AbortError') {
          this.ui.photoStudioStatus.textContent = '📷 已取消分享，可再次点「存到相册」或长按照片保存';
          return;
        }
        // Fallback to direct download if Web Share rejects unexpectedly
      }
    }

    this._triggerDirectPhotoDownload();
    this.ui.photoStudioStatus.textContent = this.isTouchDevice
      ? '⬇ 已开始下载照片（也可长按上方合影 →「存储到照片」直接进相册）'
      : `⬇ 已开始保存 ${photo.filename}！`;
  }

  _snapHeroPhoto() {
    this._cancelPhotoCountdown();
    if (!this._renderPhotoFrame()) return;

    const filename = this._nextPhotoFilename();
    const dataUrl = this.ui.photoLiveCanvas.toDataURL('image/png');
    const file = this._dataUrlToPngFile(dataUrl, filename);
    const useAlbumShare = this.isTouchDevice && this._canSharePhotoFile(file);
    this._capturedPhoto = { dataUrl, file, filename };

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
    this.ui.btnCountdownPhoto?.classList.add('hidden');
    this.ui.btnSwitchPose.classList.add('hidden');
    if (this.ui.btnSavePhoto) {
      this.ui.btnSavePhoto.textContent = useAlbumShare ? '📲 存到相册 / 分享' : '⬇ 保存照片';
      this.ui.btnSavePhoto.classList.remove('hidden');
    }
    this.ui.btnRetakePhoto.classList.remove('hidden');
    this.ui.photoStudioStatus.textContent = useAlbumShare
      ? '✨ 拍照成功！点「存到相册 / 分享」→ 选「存储图像」直接存进相册（也可长按照片保存）'
      : '✨ 拍照成功！点下方保存照片，或点「重新拍照」再拍一张';
    this.sound.playShutter();
    this.sound.playStarEarned();
  }

  _updateUltraman(dt, poseState) {
    if (this.mode !== 'playing') {
      this.sound.stopBeam();
      return;
    }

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
    const isClashWave = this.waveType === 'beam_clash';
    // Anytime beam: start firing whenever energy >= 12%, and keep firing smoothly until energy reaches 0%!
    const hasBeamEnergy = isClashWave || (u.isFiringBeam ? u.energy > 0.5 : u.energy >= 12);

    if (canActCrossArm) {
      if (hasBeamEnergy) {
        if (!u.isFiringBeam) {
          u.isFiringBeam = true;
          u.isShielding = false;
          this.sound.startBeam();
          this._playHeroBeamShout();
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

    // Generous energy management: long ~9.5s continuous beam on full bar + steady auto-recharge when not beaming!
    if (u.isFiringBeam) {
      const drainPerSec = isClashWave ? 3.5 : 10.5;
      u.energy = Math.max(0, u.energy - drainPerSec * dt);
      if (!isClashWave) {
        this.starPoints = Math.min(this.starPoints, u.energy * 5);
        this.stars = Math.floor(this.starPoints / 100);
      }
      if (u.energy <= 0.1 && !isClashWave) {
        u.isFiringBeam = false;
        this.sound.stopBeam();
      }
    } else if (!isClashWave) {
      // Passive recharge up to 90% so kids always have energy ready; hits/boulders push to 100% 5-star clash!
      const passiveCap = 90;
      if (u.energy < passiveCap) {
        u.energy = Math.min(passiveCap, u.energy + 7.5 * dt);
        this.starPoints = Math.max(this.starPoints, u.energy * 5);
        this.stars = Math.min(4, Math.floor(this.starPoints / 100));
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
        } else if (this.vfx.oscillatoryWaves.length > 0) {
          targetPos = this.vfx.oscillatoryWaves[0].group.position.clone();
        }

        this.vfx.spawnSparks(fistOrigin, isBig ? 0x38f2ff : 0xffe266, 12, 14);
        const handSide = u.attackCombo === 2 ? 'left' : 'right';
        this.vfx.spawnPunchWave(
          fistOrigin,
          targetPos,
          isBig,
          (impactPos) => {
            if (this.mode !== 'playing' || this.kaiju.state === 'dead') return;
            this.vfx.spawnSparks(impactPos, isBig ? 0x38e8ff : 0xffdf7a, isBig ? 22 : 14, 18);
            this.shakeAmount = Math.max(this.shakeAmount, isBig ? 0.45 : 0.24);

            // Counter-interrupt Five King's Left-Hand Giant Eye Laser!
            const interruptedEye = this.kaiju.interruptSkill();
            if (interruptedEye) {
              this.vfx.updateEyeLaser(false, this.kaiju.getEyeOriginWorld(), this.ultraman.position, this.elapsedTime);
              this.sound.playExplosion(false);
              this.vfx.spawnExplosion(this.kaiju.getEyeOriginWorld(), 4.2, 0xc04dff);
              this._spawnFloatingText(impactPos, '💥 打断眼Q巨眼激光! +1星', 'crit');
              this._addStarPoints(100, impactPos);
            } else {
              this._spawnFloatingText(
                impactPos,
                isBig ? `-${dmg} 重击!` : `-${dmg}`,
                isBig ? 'crit' : 'melee'
              );
              this._addStarPoints(isBig ? 48 : 36, impactPos);
            }
            this._registerHit();
            const wasRegen = this.kaiju.state === 'regen';
            const killed = this.kaiju.takeDamage(interruptedEye ? dmg + 85 : dmg, false);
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
          },
          handSide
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

        // Deal continuous arcade laser damage when freely firing Solgent Beam outside 5-star clash!
        if (!this.clashActive && this.kaiju.state !== 'dead') {
          this.beamDmgAccum += dt;
          if (this.beamDmgAccum >= 0.2) {
            this.beamDmgAccum = 0;
            const tickDmg = 36;
            const wasRegen = this.kaiju.state === 'regen';
            const killed = this.kaiju.takeDamage(tickDmg, false);
            this._spawnFloatingText(
              kaijuCenter.clone().add(new THREE.Vector3(0, 0.8, 0)),
              `⚡ -${tickDmg}`,
              'beam'
            );
            if (!wasRegen && this.kaiju.state === 'regen') {
              this._showAlert('✨ 怪兽能量再生 · 正在恢复体力！', 2.4);
              this.voice.play('kaiju_regen', true);
            }
            if (killed) {
              this.stats.beamFinishers += 1;
              this._endBattle(true);
              return;
            }
          }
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
        const ringHex = this.kaijuConfig?.ringColor ?? 0xff5a14;
        this.vfx.spawnShockwave(pos, 24, 12.0, ringHex, true);
        this.vfx.spawnSparks(pos.clone().add(new THREE.Vector3(0, 0.8, 0)), ringHex, 20, 16);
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
      onEyeLaserStart: (eyeOrigin) => {
        this._eyeLaserBlockRewarded = false;
        this._eyeLaserDmgAccum = 0.25;
        this.sound.playFireball();
        this.vfx.spawnSparks(eyeOrigin, 0xc04dff, 20, 16);
        this.shakeAmount = Math.max(this.shakeAmount, 0.48);
      },
      onEyeLaserTick: (eyeOrigin, stepDt) => {
        if (this.mode !== 'playing' || this.kaiju.state !== 'eye_laser') return;
        const blocking = this.ultraman.isShielding || this.ultraman.isFiringBeam;
        const targetPos = this.ultraman.position.clone().add(new THREE.Vector3(0, 4.2, blocking ? -2.0 : 0));
        this.vfx.updateEyeLaser(true, eyeOrigin, targetPos, this.elapsedTime);
        this.shakeAmount = Math.max(this.shakeAmount, blocking ? 0.34 : 0.24);
        if (Math.random() < stepDt * 18) {
          this.vfx.spawnSparks(targetPos, blocking ? 0x56f0ff : 0xd856ff, 4, 14);
        }
        if (blocking) {
          if (!this._eyeLaserBlockRewarded) {
            this._eyeLaserBlockRewarded = true;
            this.sound.playShieldBlock();
            this._spawnFloatingText(targetPos, '🛡️ 完美挡住眼Q激光! +1星', 'shield');
            this._addStarPoints(100, targetPos);
          }
        } else {
          this._eyeLaserDmgAccum += stepDt;
          if (this._eyeLaserDmgAccum >= 0.72) {
            this._eyeLaserDmgAccum = 0;
            this._handlePlayerHit(28);
          }
        }
      },
      onEyeLaserEnd: () => {
        this.vfx.updateEyeLaser(false, this.kaiju.getEyeOriginWorld(), this.ultraman.position, this.elapsedTime);
      },
      onShootOscillatory: (hornOrigin) => {
        this.sound.playFireball();
        this.vfx.spawnSparks(hornOrigin, 0xffe048, 16, 15);
        const ultraTarget = this.ultraman.position.clone().add(new THREE.Vector3(0, 4.2, 0));
        this.vfx.spawnOscillatoryWave(hornOrigin, ultraTarget, 10.6);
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

    if (this.kaiju.state !== 'eye_laser') {
      this.vfx.updateEyeLaser(false, this.kaiju.getEyeOriginWorld(), this.ultraman.position, this.elapsedTime);
    }

    this.kaiju.position.x = 0;
    this.kaiju.position.z = -7.8;

    if (!prevEnraged && this.kaiju.enraged) {
      this.sound.playKaijuRoar();
      this._showAlert('WARNING · 怪兽进入生气形态！', 2.4);
      this.vfx.spawnShockwave(this.kaiju.position, 16, 22, 0xff2222, false);
      this._syncBGMMode();
    }
  }

  _updateCamera(dt) {
    if (this.mode === 'menu') {
      this._syncMenuCamera(dt);
      return;
    }

    if (this.mode === 'transform') {
      const a = Math.PI + Math.sin(this.elapsedTime * 0.9) * 0.35;
      this.camera.position.set(Math.sin(a) * 9.5, 5.2, 7.6 + Math.cos(a) * 9.5);
      this.camera.lookAt(0, 4.4, 7.6);
      return;
    }

    if (this.mode === 'hero_entrance') {
      // Sweeping heroic front-angle close-up admiring the newly transformed Ultraman!
      const a = 0.25 + Math.sin(this.elapsedTime * 0.85) * 0.38;
      const desired = new THREE.Vector3(Math.sin(a) * 10.6, 5.0, 7.6 + Math.cos(a) * 10.6);
      this.camPos.lerp(desired, Math.min(1, dt * 5));
      this.camLook.lerp(new THREE.Vector3(0, 4.2, 7.6), Math.min(1, dt * 6));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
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

    const energyPct = Math.round(u.energy);
    this.ui.ultraEnergyText.textContent = `${energyPct}% (${this.stars}/${this.maxStars}★)`;
    this.ui.starGauge.classList.toggle('full', this.stars >= this.maxStars);
    this.ui.starSlots.forEach((slot, idx) => {
      slot.classList.toggle('lit', idx < this.stars);
    });

    this.ui.colorTimer.classList.toggle('critical', u.hp / u.maxHp < 0.35);

    this.ui.pillBeamReady.textContent = u.isFiringBeam
      ? this.clashActive
        ? `⚡ 满星${this.heroConfig.beamName}终极对波压制中！`
        : `⚡ ${this.heroConfig.beamName}发射中！（能量 ${energyPct}%）`
      : u.isShielding
        ? '🛡️ 能量充能中 · 奥特屏障展开'
        : this.stars >= this.maxStars
          ? '★★★★★ 满星！摆 L / 十字触发终极必杀对波！'
          : u.energy >= 12
            ? '⚡ 随时摆 L / 十字手势即可发射光线！（满5星终极对波）'
            : '🔋 能量恢复中 · 挥手弯刀光波快速回能';
    this.ui.pillBeamReady.classList.toggle('low', u.energy < 12);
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
    this.ui.kaijuPhaseTag.textContent = k.enraged
      ? `${this.kaijuConfig.tagPrefix} · 生气形态`
      : `${this.kaijuConfig.tagPrefix} · 决战中`;
    this.ui.kaijuTelegraph.textContent = k.telegraphText;
    this.ui.kaijuTelegraph.classList.toggle('danger', k.telegraphDanger);

    this.ui.matchTimer.textContent = this._formatTime(this.matchTime);

    if (this.motionEnabled && poseState) {
      this.ui.visorDot.classList.toggle('detected', poseState.detected);
      if (this.mode === 'playing' && poseState.beamActive && !u.isFiringBeam && u.isShielding) {
        this.ui.visorGestureLabel.textContent = '🛡️ 能量充能中 → 奥特屏障（稍等即发光线）';
      } else {
        this.ui.visorGestureLabel.textContent = poseState.gestureLabel;
      }
      this.ui.motionVisor.classList.toggle('beam-active', u.isFiringBeam || u.isShielding);
    }
  }

  _loop = (now) => {
    requestAnimationFrame(this._loop);
    if (document.hidden) {
      this.clock.getDelta();
      return;
    }
    if (this.mode === 'menu') {
      if (now - this._lastMenuFrame < 32) return;
      this._lastMenuFrame = now;
    }

    // Power-saving mode on End Screen & Photo Studio (cuts GPU heat ~80% while taking photos or resting!)
    const isEndMode = this.mode === 'victory' || this.mode === 'defeat';
    if (isEndMode && this.endScreenReady) {
      if (this.photoStudioMode === 'preview') {
        if (now - this._lastPhotoPreviewFrame >= 32) {
          this._lastPhotoPreviewFrame = now;
          this._renderPhotoFrame();
        }
        // Keep background 3D dimmed scene at ~10 FPS behind the photo modal
        if (now - this._lastEndRenderFrame < 100) return;
        this._lastEndRenderFrame = now;
      } else {
        // Resting / viewing captured photo: 15 FPS background scene + throttled 8 FPS hands-free restart check
        if (now - this._lastEndRenderFrame < 66) return;
        this._lastEndRenderFrame = now;
      }
    }

    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsedTime += dt;
    if (
      this.mode === 'transform' ||
      this.mode === 'hero_entrance' ||
      this.mode === 'kaiju_intro' ||
      this.mode === 'playing'
    ) {
      this.restGuard.playSec += dt;
      this._restSaveAccum += dt;
      if (this._restSaveAccum >= 5) {
        this._restSaveAccum = 0;
        this._saveRestGuard();
      }
    }

    const poseState = this.motionEnabled ? this.poseTracker.update(dt) : null;
    this.arena.update(this.elapsedTime, dt);

    if (this.mode === 'menu') {
      this._updateMenuShowcase(dt);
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
    } else if (this.mode === 'hero_entrance') {
      this.heroEntranceTimer -= dt;
      if (this._heroEntranceVoiceDone) {
        this._heroEntrancePauseLeft -= dt;
      }
      if (!this.ultraman.onGround) {
        this.ultraman.velocity.y -= 32 * dt;
        this.ultraman.position.y += this.ultraman.velocity.y * dt;
        if (this.ultraman.position.y <= 0) {
          this.ultraman.position.y = 0;
          this.ultraman.velocity.y = 0;
          this.ultraman.onGround = true;
        }
      }
      this.ultraman.motionPose = null;
      this.ultraman.animate(this.elapsedTime, dt, 0);
      this.vfx.update(dt, null, {});
      this._syncHUD(poseState);
      if ((this._heroEntranceVoiceDone && this._heroEntrancePauseLeft <= 0) || this.heroEntranceTimer <= 0) {
        this._beginKaijuIntro();
      }
    } else if (this.mode === 'kaiju_intro') {
      this.introTimer -= dt;
      if (this._kaijuIntroVoiceDone) {
        this._kaijuIntroPauseLeft -= dt;
      }
      this.ultraman.animate(this.elapsedTime, dt, 0);
      this.kaiju.updateMenuIdle(this.elapsedTime, dt);
      this.vfx.update(dt, null, {});
      this._syncHUD(poseState);
      if ((this._kaijuIntroVoiceDone && this._kaijuIntroPauseLeft <= 0) || this.introTimer <= 0) {
        this._beginArcadeBattle();
      }
    } else if (this.mode === 'playing') {
      if (this.hitStopTimer > 0) {
        this.hitStopTimer -= dt;
      } else {
        this.matchTime += dt;
        this._updateWaveDirector(dt);
        if (this.mode === 'playing') {
          this._updateUltraman(dt, poseState);
        }
        if (this.mode === 'playing') {
          this._updateKaiju(dt);
        }
        if (this.mode === 'playing') {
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
            onOscillatorySmashed: (oscPos) => {
              this.stats.bouldersSmashed += 1;
              this.sound.playExplosion(false);
              this.shakeAmount = Math.max(this.shakeAmount, 0.55);
              this._spawnFloatingText(oscPos, '⚡ 击碎超振动波! +1星', 'crit');
              this._registerHit();
              this._addStarPoints(100, oscPos);
            },
          });
        }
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

      if (this.photoStudioMode === 'preview' || this._restOverlayOpen || this._isRestReminderDue()) {
        this.ui.handsfreeFill.style.width = '0%';
      } else if (this.photoStudioMode === 'idle' && this.endScreenReady && this.motionEnabled && poseState?.detected) {
        const pct = Math.round(poseState.handsRaisedProgress * 100);
        this.ui.handsfreeFill.style.width = `${pct}%`;
        if (poseState.handsRaisedProgress >= 0.98) {
          this._openRematchRoster();
        }
      }
    }

    this._updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
  };
}
