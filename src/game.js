import * as THREE from 'three';
import { ARENA_RADIUS, buildArena } from './arena.js';
import { SoundEngine } from './audio.js';
import { Kaiju } from './kaiju.js';
import { UpperBodyPoseTracker } from './poseTracker.js';
import { Ultraman } from './ultraman.js';
import { VFXManager } from './vfx.js';

export class UltramanGame {
  constructor() {
    this.container = document.getElementById('canvas-container');
    this.sound = new SoundEngine();

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.88;
    this.container.appendChild(this.renderer.domElement);

    // Scene & Camera (High-angle over-the-head fixed camera!)
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.5, 450);

    // World & Entities (pass renderer so buildArena can build bright sunny sky PMREM reflections!)
    this.arena = buildArena(this.scene, this.renderer);
    this.vfx = new VFXManager(this.scene);
    this.ultraman = new Ultraman(this.scene);
    this.kaiju = new Kaiju(this.scene);

    // Webcam Upper-Body Pose Tracker
    this.poseTracker = new UpperBodyPoseTracker(
      document.getElementById('webcam-video'),
      document.getElementById('pose-canvas')
    );
    this.motionEnabled = false;

    // Game State
    this.mode = 'menu'; // menu, playing, victory, defeat
    this.elapsedTime = 0;
    this.matchTime = 0;
    this.clock = new THREE.Clock();

    // Fixed High-Angle Camera behind & above Ultraman's head:
    // Looks down cleanly over Ultraman's head so BOTH all of Ultraman's arm actions AND the entire Kaiju are 100% clear!
    this.fixedCamPos = new THREE.Vector3(1.5, 11.8, 18.8);
    this.fixedCamLook = new THREE.Vector3(0, 3.8, -1.5);
    this.camPos = this.fixedCamPos.clone();
    this.camLook = this.fixedCamLook.clone();
    this.shakeAmount = 0;

    // Input state (keyboard/mouse still supported as optional fallback!)
    this.keys = new Set();
    this.beamHeld = false;
    this.beamMinEnergy = 15;

    // Match Stats
    this.stats = {
      beamDamage: 0,
      comboCount: 0,
      maxCombo: 0,
      comboDecayTimer: 0,
    };
    this.beamSparkAccum = 0;
    this.alertTimer = 0;
    this.hitStopTimer = 0;
    this.endScreenReady = false;
    this._projVec = new THREE.Vector3();

    this._cacheUI();
    this._bindEvents();
    this._resetEntities();
    this._loop();
  }

  _cacheUI() {
    this.ui = {
      hud: document.getElementById('hud'),
      startOverlay: document.getElementById('start-overlay'),
      endOverlay: document.getElementById('end-overlay'),
      btnStartMotion: document.getElementById('btn-start-motion'),
      btnStartKeyboard: document.getElementById('btn-start-keyboard'),
      btnImportGlb: document.getElementById('btn-import-glb'),
      inputGlbFile: document.getElementById('input-glb-file'),
      camStatusMsg: document.getElementById('cam-status-msg'),
      floatingLayer: document.getElementById('floating-layer'),
      handsfreeRestart: document.getElementById('handsfree-restart'),
      handsfreeFill: document.getElementById('handsfree-fill'),
      btnRestart: document.getElementById('btn-restart'),
      btnBeam: document.getElementById('btn-beam'),
      btnPunch: document.getElementById('btn-punch'),
      btnMute: document.getElementById('btn-mute'),
      btnCalibrate: document.getElementById('btn-calibrate'),
      btnToggleCam: document.getElementById('btn-toggle-cam'),
      btnEnableCamHud: document.getElementById('btn-enable-cam-hud'),
      motionVisor: document.getElementById('motion-visor'),
      visorDot: document.getElementById('visor-dot'),
      visorGestureLabel: document.getElementById('visor-gesture-label'),
      controlsLegend: document.getElementById('controls-legend'),
      ultraHpBar: document.getElementById('ultra-hp-bar'),
      ultraHpGhost: document.getElementById('ultra-hp-ghost'),
      ultraHpText: document.getElementById('ultra-hp-text'),
      ultraEnergyBar: document.getElementById('ultra-energy-bar'),
      ultraEnergyText: document.getElementById('ultra-energy-text'),
      colorTimer: document.getElementById('color-timer'),
      pillBeamReady: document.getElementById('pill-beam-ready'),
      pillCombo: document.getElementById('pill-combo'),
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
      statTime: document.getElementById('stat-time'),
      statBeam: document.getElementById('stat-beam'),
      statCombo: document.getElementById('stat-combo'),
    };
  }

  _bindEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
        e.preventDefault();
      }
      this.keys.add(code);

      if (code === 'KeyR' && this.mode !== 'menu') {
        this.startBattle();
        return;
      }
      if (code === 'KeyC' && this.motionEnabled) {
        this.poseTracker.calibrate();
        this._showAlert('姿态中心已重新校准', 1.2);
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

    // Mouse combat controls directly on the 3D canvas (disabled during webcam motion mode so clicks never cause phantom attacks!)
    const canvas = this.renderer.domElement;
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
      this._setMotionUI(false);
      this.startBattle();
    });

    // External .glb / .gltf Model Import (file picker + window drag-and-drop!)
    const handleGLBFile = async (file) => {
      if (!file) return;
      this.ui.camStatusMsg.className = 'cam-status-msg';
      this.ui.camStatusMsg.textContent = `正在加载高精度模型 ${file.name}...`;
      try {
        const loaded = await this.ultraman.loadGLBFromFile(file);
        const rigMsg = loaded.hasRig
          ? `已绑定 ${loaded.boneCount} 根骨骼（支持体感同步）`
          : '静态模型已载入（支持移动与发射光线）';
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

    window.addEventListener('dragover', (e) => {
      e.preventDefault();
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      const file = e.dataTransfer?.files?.[0];
      if (file && /\.(glb|gltf)$/i.test(file.name)) {
        handleGLBFile(file);
      }
    });

    this.ui.btnRestart.addEventListener('click', () => this.startBattle());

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
        this._showAlert('体感捕捉已激活！摆十字手势发激光', 2.2);
      }
    });

    // Manual HUD action buttons (shown when camera is off)
    this.ui.btnPunch.addEventListener('click', () => {
      if (this.mode === 'playing') this._triggerMelee();
    });

    const startBeamBtn = (e) => {
      e.preventDefault();
      if (this.mode === 'playing') {
        this.sound.init();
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
      this.sound.init();
      const muted = this.sound.toggleMute();
      this.ui.btnMute.textContent = muted ? '🔇 静音' : '🔊 音效';
    });
  }

  async _startWithMotion() {
    this.sound.init();
    this.ui.btnStartMotion.disabled = true;
    this.ui.btnStartMotion.textContent = '正在启动体感识别...';
    this.ui.camStatusMsg.className = 'cam-status-msg';

    const ok = await this.poseTracker.enable((status) => {
      this.ui.camStatusMsg.textContent = status;
    });

    this.ui.btnStartMotion.disabled = false;
    this.ui.btnStartMotion.textContent = '📷 开启摄像头 · 体感出击';

    if (ok) {
      this.motionEnabled = true;
      this.ui.camStatusMsg.className = 'cam-status-msg ok';
      this._setMotionUI(true);
      this.startBattle();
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

    if (isMotion) {
      this.ui.controlsLegend.innerHTML = `
        <span class="key-highlight">🙅 胸前十字停稳蓄力：发射索尔捷特光线（低能开屏障）</span>
        <span>🥊 大力挥拳：夸张重拳 + 飞出光波拳击</span>
        <span>🙌 双手高举：原地跳跃躲避地震波</span>
        <span><kbd>C</kbd> 校准</span>
      `;
    } else {
      this.ui.controlsLegend.innerHTML = `
        <span><kbd>Space</kbd> 跳跃躲避地震波</span>
        <span><kbd>J</kbd> / <kbd>左键</kbd> 大力重拳光波</span>
        <span class="key-highlight"><kbd>K</kbd> / <kbd>右键</kbd> 发射索尔捷特光线</span>
        <span><kbd>R</kbd> 重开</span>
      `;
    }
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
    this.ui.floatingLayer.innerHTML = '';
    this.ui.handsfreeFill.style.width = '0%';
    this.stats = {
      beamDamage: 0,
      comboCount: 0,
      maxCombo: 0,
      comboDecayTimer: 0,
    };
    this._syncHUD();
  }

  startBattle() {
    this.sound.init();
    this._resetEntities();
    this.mode = 'playing';
    this.ui.startOverlay.classList.add('hidden');
    this.ui.endOverlay.classList.add('hidden');
    this.ui.hud.classList.remove('hidden');
    if (this.motionEnabled) {
      this.poseTracker.calibrate();
    }
    this.sound.playKaijuRoar();
    this._showAlert(
      this.motionEnabled ? '体感同步完成 · 摆十字手势释放光线！' : 'KAIJU DETECTED · 战斗开始',
      2.4
    );
  }

  _showAlert(text, duration = 1.6) {
    this.ui.alertBanner.textContent = text;
    this.ui.alertBanner.classList.remove('hidden');
    this.alertTimer = duration;
  }

  _spawnFloatingText(worldPos, text, type = 'melee') {
    this._projVec.copy(worldPos);
    this._projVec.project(this.camera);
    if (this._projVec.z > 1) return; // behind camera
    const x = (this._projVec.x * 0.5 + 0.5) * window.innerWidth + (Math.random() - 0.5) * 32;
    const y = (-this._projVec.y * 0.5 + 0.5) * window.innerHeight + (Math.random() - 0.5) * 18;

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

  _triggerDash(overrideDir = null) {
    const moveDir = overrideDir || this._getMoveInputWorld().dir;
    if (this.ultraman.startDash(moveDir)) {
      this.sound.playDash();
      this.vfx.spawnSparks(
        this.ultraman.position.clone().add(new THREE.Vector3(0, 2.5, 0)),
        0x38e8ff,
        8,
        10
      );
    }
  }

  _getCameraBasis() {
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 0.001) forward.set(0, 0, -1);
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    return { forward, right };
  }

  _getMoveInputWorld(poseState = null) {
    let ix = 0;
    let iz = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iz += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iz -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;

    // Blend webcam upper-body strafe & lean depth
    let fromMotion = false;
    if (poseState && poseState.detected && ix === 0 && iz === 0) {
      ix = poseState.moveX;
      iz = poseState.moveZ;
      fromMotion = Math.abs(ix) > 0.01 || Math.abs(iz) > 0.01;
    }

    const mag = Math.min(1, Math.hypot(ix, iz));
    if (mag < 0.01) {
      return { dir: new THREE.Vector3(), strength: 0, fromMotion: false };
    }

    const { forward, right } = this._getCameraBasis();
    const dir = new THREE.Vector3()
      .addScaledVector(forward, iz)
      .addScaledVector(right, ix)
      .normalize();
    return { dir, strength: mag, fromMotion };
  }

  _registerHit(damage, isBeam = false) {
    this.stats.comboCount += 1;
    this.stats.comboDecayTimer = 2.4;
    if (this.stats.comboCount > this.stats.maxCombo) {
      this.stats.maxCombo = this.stats.comboCount;
    }
    if (isBeam) {
      this.stats.beamDamage += damage;
    }
  }

  _handlePlayerHit(damage) {
    if (this.mode !== 'playing') return;

    // Ultra Barrier Shield blocks 85% damage & absorbs generous energy!
    if (this.ultraman.isShielding && this.ultraman.invulnTimer <= 0) {
      const reduced = Math.round(damage * 0.15);
      this.ultraman.hp = Math.max(1, this.ultraman.hp - reduced);
      this.ultraman.invulnTimer = 0.65;
      this.ultraman.energy = Math.min(this.ultraman.maxEnergy, this.ultraman.energy + 24);
      this.sound.playShieldBlock();
      this.shakeAmount = Math.max(this.shakeAmount, 0.3);
      const shieldWorld = this.ultraman.position.clone().add(new THREE.Vector3(0, 4.2, 0));
      this.vfx.spawnSparks(shieldWorld, 0x4df4ff, 14, 15);
      this._spawnFloatingText(shieldWorld, '🛡️ 屏障格挡 +24 能量', 'shield');
      return;
    }

    // No horizontal knockback so Ultraman always stays cleanly at his fixed camera spot!
    if (this.ultraman.takeDamage(damage, null)) {
      this.sound.stopBeam();
      this.sound.playUltraHurt();
      this.shakeAmount = Math.max(this.shakeAmount, 0.65);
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
    this.ultraman.isFiringBeam = false;
    this.ultraman.updateSpeciumVisual(
      false,
      this.ultraman.beamOriginWorld,
      this.ultraman.beamDirWorld,
      1,
      this.elapsedTime
    );
    this.sound.stopBeam();

    if (victory) {
      this.sound.playExplosion(true);
      this.vfx.spawnExplosion(this.kaiju.getCenterWorld(), 7.5, 0xff7722);
      this.vfx.spawnShockwave(this.kaiju.position, 32, 34, 0x38e8ff, false);
      setTimeout(() => this.sound.playVictory(), 500);
    }

    const delay = victory ? 2100 : 800;
    setTimeout(() => {
      if (this.mode !== 'victory' && this.mode !== 'defeat') return;
      this.ui.endEyebrow.textContent = victory
        ? 'MISSION COMPLETE · 都市守护成功'
        : 'COLOR TIMER DEPLETED · 战斗失败';
      this.ui.endTitle.textContent = victory ? '怪兽已被索尔捷特光线击破！' : '戴拿奥特曼力竭倒下...';
      this.ui.endDesc.textContent = victory
        ? '阳光都市公园重归欢声笑语，戴拿奥特曼守护了大家！'
        : '怪兽有点厉害哦，摆好姿势再来挑战一次吧！';
      this.ui.statTime.textContent = this._formatTime(this.matchTime);
      this.ui.statBeam.textContent = Math.round(this.stats.beamDamage).toString();
      this.ui.statCombo.textContent = this.stats.maxCombo.toString();
      this.ui.handsfreeRestart.classList.toggle('hidden', !this.motionEnabled);
      this.ui.handsfreeFill.style.width = '0%';
      this.endScreenReady = true;
      this.ui.endOverlay.classList.remove('hidden');
    }, delay);
  }

  _updateUltraman(dt, poseState) {
    const u = this.ultraman;

    // Pass real-time upper-body pose to Ultraman Dyna for live 1-to-1 arm mirroring!
    u.motionPose = this.motionEnabled && poseState?.detected ? poseState.avatarPose : null;

    // Process one-shot webcam gestures (NO horizontal or depth movement!)
    if (this.motionEnabled && poseState?.detected) {
      if (poseState.jumpTriggered) {
        this._triggerJump();
      }
      if (poseState.punchTriggered) {
        this._triggerMelee(poseState.punchTriggered);
      }
    }

    // Solgent Beam OR Ultra Barrier activation (stationary cross-arm pose / K / right-click)
    const beamRequested = this.beamHeld || (this.motionEnabled && poseState?.beamActive);
    const canActCrossArm = beamRequested && u.onGround && u.hurtTimer <= 0;
    if (canActCrossArm) {
      if (!u.isFiringBeam && u.energy >= this.beamMinEnergy) {
        u.isFiringBeam = true;
        u.isShielding = false;
        this.sound.startBeam();
      } else if (u.isFiringBeam && u.energy <= 0.5) {
        u.isFiringBeam = false;
        u.isShielding = true;
        this.sound.stopBeam();
      } else if (!u.isFiringBeam) {
        u.isShielding = true;
      }
    } else {
      u.isShielding = false;
      if (u.isFiringBeam) {
        u.isFiringBeam = false;
        this.sound.stopBeam();
      }
    }

    // Energy drain or passive regeneration
    if (u.isFiringBeam) {
      u.energy = Math.max(0, u.energy - 20 * dt);
    } else {
      u.energy = Math.min(u.maxEnergy, u.energy + 14 * dt);
    }

    // Lock Ultraman at fixed horizontal battle position (0, y, 7.6) facing Kaiju directly!
    u.position.x = 0;
    u.position.z = 7.6;
    u.facingYaw = Math.PI;
    u.group.rotation.y = Math.PI;

    // Only vertical jump physics!
    if (!u.onGround || u.velocity.y > 0) {
      u.velocity.y -= 44 * dt;
      u.position.y += u.velocity.y * dt;
      if (u.position.y <= 0) {
        u.position.y = 0;
        u.velocity.y = 0;
        u.onGround = true;
      }
    }

    // Exaggerated punch releases a glowing Energy Punch Wave across to the Kaiju!
    if (u.attackTimer > 0) {
      u.attackTimer -= dt;
      const progress = 1 - u.attackTimer / u.attackDuration;
      if (!u.attackHitApplied && progress >= 0.28) {
        u.attackHitApplied = true;
        const isBig = u.attackCombo === 3;
        const dmg = isBig ? 145 : 85;
        const energyGain = isBig ? 24 : 16;
        u.energy = Math.min(u.maxEnergy, u.energy + energyGain);

        const fistOrigin = u.getPunchOriginWorld();
        const kaijuChest = this.kaiju.getCenterWorld();
        this.vfx.spawnSparks(fistOrigin, isBig ? 0x38f2ff : 0xffe266, 12, 14);
        this.vfx.spawnPunchWave(fistOrigin, kaijuChest, isBig, (impactPos) => {
          if (this.mode !== 'playing' || this.kaiju.state === 'dead') return;
          this.vfx.spawnSparks(impactPos, isBig ? 0x38e8ff : 0xffdf7a, isBig ? 20 : 12, 17);
          this.shakeAmount = Math.max(this.shakeAmount, isBig ? 0.45 : 0.24);
          this._spawnFloatingText(
            impactPos,
            isBig ? `-${dmg} 重击!` : `-${dmg}`,
            isBig ? 'crit' : 'melee'
          );
          if (isBig) this.hitStopTimer = 0.04;
          this._registerHit(dmg, false);
          const killed = this.kaiju.takeDamage(dmg, false);
          if (killed) {
            this._endBattle(true);
          }
        });
      }
    }

    // Animate Ultraman joints and compute emitter origin
    u.animate(this.elapsedTime, dt, 0);

    // Color Timer critical warning beep
    if (u.hp > 0 && u.hp / u.maxHp < 0.35) {
      this.sound.playColorTimerBeep(this.elapsedTime);
    }

    // Solgent Beam raycast, visuals, and balanced kid-friendly damage
    if (u.isFiringBeam || u.beamCharge > 0.04) {
      const origin = u.beamOriginWorld;
      const kaijuCenter = this.kaiju.getCenterWorld();
      const forward = new THREE.Vector3().subVectors(kaijuCenter, origin).normalize();

      let beamLength = 42;
      let hitKaiju = false;
      const hitPoint = new THREE.Vector3();

      if (this.kaiju.state !== 'dead') {
        const distToKaiju = origin.distanceTo(kaijuCenter);
        beamLength = Math.max(2.0, distToKaiju - 1.5);
        hitKaiju = true;
        hitPoint.copy(origin).addScaledVector(forward, beamLength);
      }

      u.updateSpeciumVisual(
        u.isFiringBeam || u.beamCharge > 0.04,
        origin,
        forward,
        beamLength,
        this.elapsedTime
      );

      if (u.isFiringBeam) {
        this.shakeAmount = Math.max(this.shakeAmount, hitKaiju ? 0.3 : 0.14);

        const intercepted = this.vfx.interceptFireballsWithBeam(origin, forward, beamLength);
        if (intercepted > 0) {
          this.sound.playExplosion(false);
          this._spawnFloatingText(
            origin.clone().addScaledVector(forward, Math.min(8, beamLength * 0.5)),
            '💥 拦截火球!',
            'crit'
          );
        }

        if (hitKaiju) {
          // Balanced DPS so kids enjoy a longer heroic battle without melting Kaiju in 4 seconds!
          const beamDps = 220;
          const dmg = beamDps * dt;
          const wasStagger = this.kaiju.state === 'stagger';
          const wasRegen = this.kaiju.state === 'regen';
          const killed = this.kaiju.takeDamage(dmg, true);
          if (!wasStagger && this.kaiju.state === 'stagger') {
            this.hitStopTimer = 0.045;
            this._spawnFloatingText(hitPoint.clone().add(new THREE.Vector3(0, 1.8, 0)), '⚡ 压制硬直!', 'crit');
          }
          if (!wasRegen && this.kaiju.state === 'regen') {
            this._showAlert('✨ 怪兽能量再生 · 正在恢复体力！', 2.4);
          }

          this.beamSparkAccum += dt;
          if (this.beamSparkAccum >= 0.11) {
            const tickDmg = Math.round(beamDps * this.beamSparkAccum);
            this.beamSparkAccum = 0;
            this.vfx.spawnSparks(hitPoint, 0x4df4ff, 6, 17);
            this.vfx.spawnSparks(hitPoint, 0xff9f38, 4, 14);
            this._spawnFloatingText(hitPoint, `-${tickDmg}`, 'beam');
            this._registerHit(tickDmg, true);
          }

          if (killed) {
            this._endBattle(true);
          }
        }
      }
    } else {
      u.updateSpeciumVisual(false, u.beamOriginWorld, u.beamDirWorld, 1, this.elapsedTime);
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
        this.vfx.spawnShockwave(pos, 24, 12.5, 0xff5a14, true);
        this.vfx.spawnSparks(pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 0xff9238, 20, 16);
      },
      onShootFireball: (mouthPos, aimDir) => {
        this.sound.playFireball();
        this.vfx.spawnFireball(mouthPos, aimDir, this.kaiju.enraged ? 15 : 12.5);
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

    // Keep Kaiju locked cleanly at its fixed battle spot!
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
      // Gentle high-angle behind-head showcase matching the in-game fixed camera
      const sway = Math.sin(this.elapsedTime * 0.4) * 1.4;
      this.camera.position.set(1.8 + sway, 11.6, 18.6);
      this.camera.lookAt(0, 3.9, -1.2);
      return;
    }

    // Rock-steady Fixed High-Angle Camera behind & above Ultraman's head!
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

    const targetFov = 52 + this.ultraman.beamCharge * 4.0;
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

    const energyPct = Math.round((u.energy / u.maxEnergy) * 100);
    this.ui.ultraEnergyBar.style.width = `${energyPct}%`;
    this.ui.ultraEnergyText.textContent = `${energyPct}%`;

    this.ui.colorTimer.classList.toggle('critical', u.hp / u.maxHp < 0.35);

    const canBeam = u.energy >= this.beamMinEnergy || u.isFiringBeam;
    this.ui.pillBeamReady.textContent = u.isFiringBeam
      ? '⚡ 索尔捷特光线发射中！'
      : u.isShielding
        ? '🛡️ 奥特屏障展开中（格挡回能）'
        : canBeam
          ? this.motionEnabled
            ? '光线就绪（摆十字手势发射）'
            : '光线就绪 (按住 K / 右键)'
          : '能量充能中（十字手势可开屏障）';
    this.ui.pillBeamReady.classList.toggle('low', !canBeam);
    this.ui.btnBeam.classList.toggle('firing', u.isFiringBeam);

    if (this.stats.comboCount >= 2) {
      this.ui.pillCombo.textContent = `${this.stats.comboCount} HIT`;
      this.ui.pillCombo.classList.remove('hidden');
    } else {
      this.ui.pillCombo.classList.add('hidden');
    }

    const kHpPct = (k.hp / k.maxHp) * 100;
    this.ui.kaijuHpBar.style.width = `${kHpPct}%`;
    this.ui.kaijuHpGhost.style.width = `${kHpPct}%`;
    this.ui.kaijuHpText.textContent = `${Math.ceil(k.hp)} / ${k.maxHp}`;
    this.ui.kaijuPhaseTag.textContent = k.enraged ? '古代怪兽 · 狂暴形态' : '古代怪兽 · 第一形态';
    this.ui.kaijuTelegraph.textContent = k.telegraphText;
    this.ui.kaijuTelegraph.classList.toggle('danger', k.telegraphDanger);

    this.ui.matchTimer.textContent = this._formatTime(this.matchTime);

    // Sync webcam PiP visor readout
    if (this.motionEnabled && poseState) {
      this.ui.visorDot.classList.toggle('detected', poseState.detected);
      this.ui.visorGestureLabel.textContent = poseState.gestureLabel;
      this.ui.motionVisor.classList.toggle('beam-active', u.isFiringBeam);
    }
  }

  _loop = () => {
    requestAnimationFrame(this._loop);

    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsedTime += dt;

    // Update webcam pose tracker every frame when active
    const poseState = this.motionEnabled ? this.poseTracker.update(dt) : null;

    this.arena.update(this.elapsedTime, dt);

    if (this.mode === 'menu') {
      this.ultraman.motionPose = this.motionEnabled && poseState?.detected ? poseState.avatarPose : null;
      this.ultraman.animate(this.elapsedTime, dt, 0);
      this.kaiju._animateWalk(this.elapsedTime, dt, false);
    } else if (this.mode === 'playing') {
      // Micro hit-stop freeze frame for weighty finisher & stagger impacts
      if (this.hitStopTimer > 0) {
        this.hitStopTimer -= dt;
      } else {
        this.matchTime += dt;
        this._updateUltraman(dt, poseState);
        this._updateKaiju(dt);
        this.vfx.update(dt, this.ultraman, (dmg, kb) => this._handlePlayerHit(dmg, kb));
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
      this.vfx.update(dt, null, () => {});
      this._syncHUD(poseState);

      // Hands-free restart on Victory/Defeat screen: hold both hands above head!
      if (this.endScreenReady && this.motionEnabled && poseState?.detected) {
        const pct = Math.round(poseState.handsRaisedProgress * 100);
        this.ui.handsfreeFill.style.width = `${pct}%`;
        if (poseState.handsRaisedProgress >= 0.98) {
          this.startBattle();
        }
      }
    }

    this._updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
  };
}
