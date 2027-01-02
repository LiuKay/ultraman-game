import * as THREE from 'three';
import { fetchAssetArrayBuffer } from './assetUrls.js';
import { aimRigLimb, loadCustomGLB, rotateDirectBone, rotateRigBone } from './glbAvatar.js';
import { getKaijuById } from './roster.js';

export class Kaiju {
  constructor(scene, initialKaijuConfig = getKaijuById('gomora_3d')) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.kaijuConfig = initialKaijuConfig;
    this.loadedKaijuConfig = initialKaijuConfig?.modelPath ? null : initialKaijuConfig;
    this.customGLB = null;
    this._glbCache = new Map();
    this._kaijuLoadSeq = 0;

    this.maxHp = 4200;
    this.hp = this.maxHp;
    this.position = this.group.position;
    this.facingYaw = 0;

    // AI State Machine (Arcade Wave Directed + Hit Flash + Beam Clash + Boulder Throw!)
    this.state = 'idle'; // idle, windup_slam, slam, windup_fire, fire, windup_throw, throw, beam_clash, regen, stagger, dead
    this.stateTimer = 0;
    this.actionCooldown = 2.6;
    this.hitApplied = false;
    this.fireballsRemaining = 0;
    this.fireballInterval = 0;
    this.oscillatoryRemaining = 0;
    this.oscillatoryInterval = 0;
    this.hurtFlashTimer = 0;
    this.whiteFlashTimer = 0; // Crisp arcade hit-flash silhouette!
    this.beamHitAccum = 0;
    this.timeSinceHit = 0;
    this.healSurgesRemaining = 2;
    this.regenVfxAccum = 0;
    this.deathTimer = 0;
    this.explosionTick = 0;
    this.enraged = false;
    this.directorControlled = true; // Wave director drives clean interactive rounds!
    this.telegraphText = '准备战斗 · 跟着提示一起行动！';
    this.telegraphDanger = false;

    this._buildModel();
    this.applyKaijuTheme(this.kaijuConfig);
    scene.add(this.group);

    this.defaultModelReady = this.setKaiju(this.kaijuConfig).catch(() => null);
  }

  applyKaijuTheme(kaijuConfig) {
    const cfg = kaijuConfig || this.kaijuConfig;
    if (!cfg) return;
    if (this.targetRing) this.targetRing.material.color.setHex(cfg.ringColor ?? 0xff5a14);
    if (this.dangerRing) this.dangerRing.material.color.setHex(cfg.beamColor ?? 0xff3b1f);
    if (this.coreGlow) this.coreGlow.color.setHex(cfg.beamColor ?? 0xff5214);
    if (this.heldBoulder) {
      this.heldBoulder.material.color.setHex(cfg.boulderColor ?? 0x5c4c45);
      this.heldBoulder.material.emissive.setHex(cfg.boulderEmissive ?? 0xff5a14);
    }
  }

  async setKaiju(kaijuConfig, onProgress = null) {
    const cfg = kaijuConfig || getKaijuById('vulcan_classic');
    const seq = ++this._kaijuLoadSeq;
    this.kaijuConfig = cfg;
    this.applyKaijuTheme(cfg);

    // Classic built-in procedural Kaiju (0 KB)
    if (!cfg.modelPath) {
      if (this.customGLB) {
        this.group.remove(this.customGLB.wrapper);
        this.customGLB = null;
      }
      this.loadedKaijuConfig = cfg;
      this.body.visible = true;
      return null;
    }

    const cached = this._glbCache.get(cfg.id);
    if (cached) {
      if (this.customGLB && this.customGLB !== cached) {
        this.group.remove(this.customGLB.wrapper);
      }
      this.customGLB = cached;
      this.loadedKaijuConfig = cfg;
      if (cached.wrapper.parent !== this.group) {
        this.group.add(cached.wrapper);
      }
      cached.wrapper.position.set(0, 0, 0);
      cached.wrapper.rotation.set(0, 0, 0);
      this.body.visible = false;
      return cached;
    }

    try {
      const { buffer } = await fetchAssetArrayBuffer(cfg.modelPath, {
        mime: 'model/gltf-binary',
        originOnly: Boolean(cfg.originOnly),
        expectedBytes: cfg.expectedBytes || 0,
        onProgress,
      });
      const blobUrl = URL.createObjectURL(new Blob([buffer], { type: 'model/gltf-binary' }));
      let loaded;
      try {
        loaded = await loadCustomGLB(blobUrl, {
          targetHeight: cfg.targetHeight || 9.2,
          stripMeshPatterns: cfg.stripMeshPatterns || [],
        });
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
      this._glbCache.set(cfg.id, loaded);
      if (seq !== this._kaijuLoadSeq) {
        return loaded;
      }
      if (this.customGLB) {
        this.group.remove(this.customGLB.wrapper);
      }
      this.customGLB = loaded;
      this.loadedKaijuConfig = cfg;
      this.group.add(loaded.wrapper);
      this.body.visible = false;
      return loaded;
    } catch (err) {
      if (seq === this._kaijuLoadSeq) {
        if (this.customGLB && this.loadedKaijuConfig) {
          this.kaijuConfig = this.loadedKaijuConfig;
          this.applyKaijuTheme(this.kaijuConfig);
        } else {
          const fallback = getKaijuById('vulcan_classic');
          this.kaijuConfig = fallback;
          this.loadedKaijuConfig = fallback;
          this.applyKaijuTheme(fallback);
          this.body.visible = true;
        }
      }
      throw err;
    }
  }

  _buildModel() {
    this.scaleMat = new THREE.MeshStandardMaterial({
      color: 0x2c2630,
      roughness: 0.78,
      metalness: 0.16,
    });
    this.bellyMat = new THREE.MeshStandardMaterial({
      color: 0x5c473e,
      roughness: 0.82,
      metalness: 0.1,
    });
    this.hornMat = new THREE.MeshStandardMaterial({
      color: 0xd9cbb8,
      roughness: 0.52,
      metalness: 0.1,
    });
    this.spikeMat = new THREE.MeshStandardMaterial({
      color: 0xff6d1c,
      emissive: 0xff4500,
      emissiveIntensity: 1.2,
      roughness: 0.3,
    });
    this.eyeMat = new THREE.MeshStandardMaterial({
      color: 0xffd000,
      emissive: 0xff3b00,
      emissiveIntensity: 2.6,
    });

    this.body = new THREE.Group();
    this.group.add(this.body);

    // Subtle ground target ring under Kaiju for clear spatial depth perception
    this.targetRing = new THREE.Mesh(
      new THREE.RingGeometry(3.1, 3.45, 36),
      new THREE.MeshBasicMaterial({
        color: 0xff5a14,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      })
    );
    this.targetRing.rotation.x = -Math.PI / 2;
    this.targetRing.position.y = 0.06;
    this.group.add(this.targetRing);

    // Expanding 3D ground telegraph danger ring during Seismic Slam windup
    this.dangerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1.0, 44),
      new THREE.MeshBasicMaterial({
        color: 0xff3b1f,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.dangerRing.rotation.x = -Math.PI / 2;
    this.dangerRing.position.y = 0.14;
    this.group.add(this.dangerRing);

    // Massive lower torso / belly
    const lowerTorso = new THREE.Mesh(new THREE.SphereGeometry(2.05, 16, 14), this.scaleMat);
    lowerTorso.position.set(0, 3.6, -0.15);
    lowerTorso.scale.set(1.05, 1.18, 1.12);
    lowerTorso.castShadow = true;
    lowerTorso.receiveShadow = true;
    this.body.add(lowerTorso);

    // Ribbed armored belly plates
    for (let i = 0; i < 4; i++) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(2.15 - i * 0.16, 0.5, 0.55), this.bellyMat);
      plate.position.set(0, 2.85 + i * 0.62, 1.55 - i * 0.08);
      plate.rotation.x = -0.15;
      this.body.add(plate);
    }

    // Upper chest / shoulders
    this.upperBody = new THREE.Group();
    this.upperBody.position.set(0, 5.1, 0.15);
    this.body.add(this.upperBody);

    const chest = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.95, 2.2, 14), this.scaleMat);
    chest.position.y = 0.5;
    chest.scale.set(1.12, 1, 0.92);
    chest.castShadow = true;
    this.upperBody.add(chest);

    // Glowing kaiju aura light & overhead boulder mounted on this.group so BOTH procedural & 3D GLB Kaiju display them!
    this.coreGlow = new THREE.PointLight(0xff5214, 2.6, 16);
    this.coreGlow.position.set(0, 5.7, 2.0);
    this.group.add(this.coreGlow);

    // Held overhead boulder mesh shown while Kaiju winds up a boulder throw!
    this.heldBoulder = new THREE.Mesh(
      new THREE.DodecahedronGeometry(1.5, 0),
      new THREE.MeshStandardMaterial({
        color: 0x5c4c45,
        emissive: 0xff5a14,
        emissiveIntensity: 0.55,
        roughness: 0.82,
      })
    );
    this.heldBoulder.position.set(0, 9.6, 1.55);
    this.heldBoulder.visible = false;
    this.group.add(this.heldBoulder);

    // Dynamic 3D skill charging orb & spinning iris rings (mounted in scene so they track
    // Five King's giant left-hand Gan-Q eyeball or Gomora's glowing nasal horn accurately!)
    this.skillChargeGroup = new THREE.Group();
    this.skillChargeGroup.visible = false;
    this.skillChargeCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.75, 16, 14),
      new THREE.MeshBasicMaterial({
        color: 0xe6ffff,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.skillChargeHalo = new THREE.Mesh(
      new THREE.SphereGeometry(1.35, 16, 14),
      new THREE.MeshBasicMaterial({
        color: 0xb538ff,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.skillChargeRingA = new THREE.Mesh(
      new THREE.TorusGeometry(1.65, 0.11, 8, 28),
      new THREE.MeshBasicMaterial({
        color: 0x38f2ff,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.skillChargeRingB = new THREE.Mesh(
      new THREE.TorusGeometry(2.15, 0.08, 8, 28),
      new THREE.MeshBasicMaterial({
        color: 0xc84dff,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.skillChargeLight = new THREE.PointLight(0xc04dff, 7.5, 22);
    this.skillChargeGroup.add(
      this.skillChargeCore,
      this.skillChargeHalo,
      this.skillChargeRingA,
      this.skillChargeRingB,
      this.skillChargeLight
    );
    this.scene.add(this.skillChargeGroup);

    // Volcanic dorsal spikes along back
    this.spikes = [];
    const spikeConfigs = [
      { y: 1.55, z: -1.15, s: 1.05 },
      { y: 0.75, z: -1.48, s: 1.25 },
      { y: -0.15, z: -1.65, s: 1.38 },
      { y: -1.05, z: -1.62, s: 1.15 },
    ];
    spikeConfigs.forEach((cfg) => {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.42 * cfg.s, 1.55 * cfg.s, 6), this.spikeMat.clone());
      spike.position.set(0, cfg.y, cfg.z);
      spike.rotation.x = -1.05;
      spike.castShadow = true;
      this.upperBody.add(spike);
      this.spikes.push(spike);
    });

    // Head & Jaw
    this.head = new THREE.Group();
    this.head.position.set(0, 2.05, 0.55);
    this.upperBody.add(this.head);

    const skull = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.35, 2.05), this.scaleMat);
    skull.position.set(0, 0.45, 0.45);
    skull.castShadow = true;
    this.head.add(skull);

    // Nose horn
    const noseHorn = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.95, 7), this.hornMat);
    noseHorn.position.set(0, 1.08, 1.32);
    noseHorn.rotation.x = 0.45;
    this.head.add(noseHorn);

    // Massive iconic Gomora-inspired crescent horns
    const buildHorn = (side) => {
      const hornGroup = new THREE.Group();
      hornGroup.position.set(side * 0.85, 0.95, 0.15);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 1.3, 8), this.hornMat);
      base.rotation.z = -side * 0.95;
      base.rotation.x = 0.25;
      base.position.set(side * 0.48, 0.35, 0.15);
      hornGroup.add(base);

      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.45, 8), this.hornMat);
      tip.rotation.z = -side * 0.25;
      tip.rotation.x = 0.55;
      tip.position.set(side * 0.96, 1.12, 0.58);
      hornGroup.add(tip);
      this.head.add(hornGroup);
    };
    buildHorn(-1);
    buildHorn(1);

    // Glowing menacing eyes
    const eyeGeo = new THREE.SphereGeometry(0.22, 10, 10);
    const leftEye = new THREE.Mesh(eyeGeo, this.eyeMat);
    leftEye.position.set(-0.56, 0.64, 1.48);
    leftEye.scale.set(1.15, 0.68, 0.55);
    this.head.add(leftEye);

    const rightEye = new THREE.Mesh(eyeGeo, this.eyeMat);
    rightEye.position.set(0.56, 0.64, 1.48);
    rightEye.scale.set(1.15, 0.68, 0.55);
    this.head.add(rightEye);

    // Articulated Jaw with fangs
    this.jaw = new THREE.Group();
    this.jaw.position.set(0, -0.05, 0.25);
    this.head.add(this.jaw);

    const jawMesh = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.48, 1.75), this.scaleMat);
    jawMesh.position.set(0, -0.22, 0.65);
    this.jaw.add(jawMesh);

    const mouthGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.48, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xff5a14 })
    );
    mouthGlow.position.set(0, 0.02, 0.9);
    this.mouthGlow = mouthGlow;
    this.jaw.add(mouthGlow);

    // Fangs
    const fangGeo = new THREE.ConeGeometry(0.09, 0.34, 5);
    [-0.52, -0.22, 0.22, 0.52].forEach((x) => {
      const fang = new THREE.Mesh(fangGeo, this.hornMat);
      fang.position.set(x, 0.14, 1.35);
      this.jaw.add(fang);
    });

    // Clawed Arms
    const buildArm = (side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 1.95, 1.1, 0.35);
      this.upperBody.add(shoulder);

      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.48, 1.65, 10), this.scaleMat);
      upper.position.y = -0.75;
      upper.rotation.z = side * 0.22;
      upper.castShadow = true;
      shoulder.add(upper);

      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.4, 1.5, 10), this.scaleMat);
      forearm.position.set(side * 0.25, -1.85, 0.55);
      forearm.rotation.x = -0.65;
      forearm.castShadow = true;
      shoulder.add(forearm);

      // 3 bone claws
      for (let c = -1; c <= 1; c++) {
        const claw = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.72, 6), this.hornMat);
        claw.position.set(side * 0.25 + c * 0.22, -2.42, 1.24);
        claw.rotation.x = 1.2;
        shoulder.add(claw);
      }

      return shoulder;
    };

    this.leftArm = buildArm(-1);
    this.rightArm = buildArm(1);

    // Heavy Stomping Legs
    const buildLeg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 1.25, 2.7, 0);
      this.body.add(hip);

      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.68, 1.75, 12), this.scaleMat);
      thigh.position.y = -0.82;
      thigh.castShadow = true;
      hip.add(thigh);

      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.72, 1.45, 12), this.scaleMat);
      shin.position.set(0, -2.02, 0.15);
      shin.castShadow = true;
      hip.add(shin);

      const foot = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.52, 1.95), this.scaleMat);
      foot.position.set(0, -2.44, 0.52);
      foot.castShadow = true;
      hip.add(foot);

      // Toe claws
      for (let t = -1; t <= 1; t++) {
        const toe = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.62, 6), this.hornMat);
        toe.position.set(t * 0.44, -2.46, 1.65);
        toe.rotation.x = Math.PI / 2;
        hip.add(toe);
      }

      return hip;
    };

    this.leftLeg = buildLeg(-1);
    this.rightLeg = buildLeg(1);

    // Segmented heavy sweeping tail
    this.tailSegments = [];
    let parent = this.body;
    const tailSpecs = [
      { y: 2.35, z: -1.75, r1: 0.92, r2: 1.25, len: 2.1 },
      { y: -0.25, z: -1.85, r1: 0.68, r2: 0.92, len: 2.0 },
      { y: -0.25, z: -1.75, r1: 0.44, r2: 0.68, len: 1.9 },
      { y: -0.15, z: -1.65, r1: 0.14, r2: 0.44, len: 1.9 },
    ];
    tailSpecs.forEach((ts, idx) => {
      const seg = new THREE.Group();
      seg.position.set(0, ts.y, ts.z);
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(ts.r1, ts.r2, ts.len, 10),
        this.scaleMat
      );
      mesh.rotation.x = -Math.PI / 2 + 0.12;
      mesh.position.z = -ts.len * 0.45;
      mesh.castShadow = true;
      seg.add(mesh);

      if (idx < 3) {
        const tSpike = new THREE.Mesh(
          new THREE.ConeGeometry(0.24, 0.85, 5),
          this.spikeMat.clone()
        );
        tSpike.position.set(0, ts.r2 * 0.85, -ts.len * 0.45);
        tSpike.rotation.x = -0.4;
        seg.add(tSpike);
        this.spikes.push(tSpike);
      }

      parent.add(seg);
      this.tailSegments.push(seg);
      parent = seg;
    });
  }

  reset() {
    this.hp = this.maxHp;
    this.position.set(0, 0, -7.8);
    this.facingYaw = 0; // Face +Z toward Ultraman
    this.group.rotation.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
    if (this.customGLB) {
      this.customGLB.wrapper.rotation.set(0, 0, 0);
      this.customGLB.wrapper.position.set(0, 0, 0);
    }
    this.heldBoulder.visible = false;
    if (this.skillChargeGroup) this.skillChargeGroup.visible = false;
    this.state = 'idle';
    this.stateTimer = 0;
    this.actionCooldown = 2.6;
    this.hitApplied = false;
    this.oscillatoryRemaining = 0;
    this.oscillatoryInterval = 0;
    this.hurtFlashTimer = 0;
    this.whiteFlashTimer = 0;
    this.beamHitAccum = 0;
    this.timeSinceHit = 0;
    this.healSurgesRemaining = 2;
    this.regenVfxAccum = 0;
    this.deathTimer = 0;
    this.explosionTick = 0;
    this.enraged = false;
    this.telegraphText = '怪兽登场 · 挥拳或停稳摆十字发射光线！';
    this.telegraphDanger = false;
  }

  getCenterWorld(out = new THREE.Vector3()) {
    return out.set(this.position.x, this.position.y + 4.8, this.position.z);
  }

  getMouthWorld(out = new THREE.Vector3()) {
    if (this.customGLB) {
      const mNode = this.customGLB.rig.mouthPoint || this.customGLB.rig.head;
      if (mNode) {
        mNode.updateMatrixWorld(true);
        mNode.getWorldPosition(out);
        if (!this.customGLB.rig.mouthPoint) {
          const forward = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
          out.addScaledVector(forward, 1.4);
        }
        return out;
      }
    }
    const forward = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
    return out.copy(this.position)
      .add(new THREE.Vector3(0, 7.1, 0))
      .addScaledVector(forward, 2.2);
  }

  // Exact world-space emitter for Five King's giant left-hand Gan-Q Eyeball (EFF_UDE00 / L_TE)!
  getEyeOriginWorld(out = new THREE.Vector3()) {
    const forward = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
    if (this.customGLB?.rig) {
      const eyeNode = this.customGLB.rig.eyePoint || this.customGLB.rig.leftHand || this.customGLB.rig.leftForeArm;
      if (eyeNode) {
        eyeNode.updateMatrixWorld(true);
        eyeNode.getWorldPosition(out);
        out.addScaledVector(forward, this.customGLB.rig.eyePoint ? 0.55 : 0.95);
        return out;
      }
    }
    const leftSide = new THREE.Vector3(Math.cos(this.facingYaw), 0, -Math.sin(this.facingYaw));
    return out.copy(this.position)
      .add(new THREE.Vector3(0, 5.2, 0))
      .addScaledVector(forward, 2.8)
      .addScaledVector(leftSide, 2.1);
  }

  // Exact world-space emitter for Gomora's glowing nasal horn (Super Oscillatory Wave)!
  getHornOriginWorld(out = new THREE.Vector3()) {
    const forward = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
    if (this.customGLB?.rig) {
      const hornNode = this.customGLB.rig.hornPoint || this.customGLB.rig.head;
      if (hornNode) {
        hornNode.updateMatrixWorld(true);
        hornNode.getWorldPosition(out);
        out.addScaledVector(forward, this.customGLB.rig.hornPoint ? 0.7 : 1.7);
        if (!this.customGLB.rig.hornPoint) out.y += 0.55;
        return out;
      }
    }
    return this.getMouthWorld(out).add(new THREE.Vector3(0, 0.75, 0));
  }

  takeDamage(amount, fromBeam = false) {
    if (this.state === 'dead') return false;
    // Slight damage reduction while channeling a healing surge
    const effDmg = this.state === 'regen' ? amount * 0.5 : amount;
    this.hp = Math.max(0, this.hp - effDmg);
    this.hurtFlashTimer = 0.14;
    this.whiteFlashTimer = 0.068; // Arcade white hit flash!
    this.timeSinceHit = 0;

    if (!this.enraged && this.hp > 0 && this.hp <= this.maxHp * 0.45) {
      this.enraged = true;
    }

    if (fromBeam) {
      this.beamHitAccum += effDmg;
      if (this.beamHitAccum >= 260 && this.state !== 'stagger' && this.state !== 'regen') {
        this.beamHitAccum = 0;
        this.state = 'stagger';
        this.stateTimer = 1.25;
        this.telegraphText = '怪兽被光线压制 · 硬直中！';
        this.telegraphDanger = false;
      }
    }

    // Trigger dramatic healing surge at 55% and 25% HP so kids can enjoy a longer battle!
    if (this.hp > 0 && this.state !== 'regen') {
      const ratio = this.hp / this.maxHp;
      if ((this.healSurgesRemaining === 2 && ratio <= 0.55) || (this.healSurgesRemaining === 1 && ratio <= 0.25)) {
        this.healSurgesRemaining -= 1;
        this.state = 'regen';
        this.stateTimer = 2.5;
        this.regenVfxAccum = 0;
        this.telegraphText = '✨ 怪兽吸收能量 · 正在恢复体力！';
        this.telegraphDanger = false;
      }
    }

    if (this.hp <= 0) {
      this.state = 'dead';
      this.deathTimer = 0;
      this.explosionTick = 0;
      this.telegraphText = '核心过载 · 怪兽即将被打败！';
      this.telegraphDanger = true;
      return true;
    }
    return false;
  }

  // Director trigger methods for clean, non-overlapping arcade interactive waves
  commandBoulderThrow() {
    if (this.state === 'dead' || this.state === 'regen') return false;
    this.state = 'windup_throw';
    this.stateTimer = 0.85;
    this.hitApplied = false;
    this.telegraphText = '⚠ 怪兽举起巨石！快挥手打碎它！';
    this.telegraphDanger = true;
    return true;
  }

  commandGroundSlam() {
    if (this.state === 'dead' || this.state === 'regen') return false;
    this.state = 'windup_slam';
    this.stateTimer = 1.25;
    this.hitApplied = false;
    this.telegraphText = '⚠ 地震波来啦！双手高举跳起来！';
    this.telegraphDanger = true;
    return true;
  }

  commandFireballVolley(count = 2) {
    if (this.state === 'dead' || this.state === 'regen') return false;
    this.state = 'windup_fire';
    this.stateTimer = 0.9;
    this.fireballsRemaining = count;
    this.fireballInterval = 0;
    const id = this.kaijuConfig?.id;
    this.telegraphText =
      id === 'five_king'
        ? '⚠ 五帝王发射魔能光弹！挥拳击碎它！'
        : id === 'gomora_3d'
          ? '⚠ 哥莫拉喷射火球来袭！挥拳击碎它！'
          : '⚠ 熔岩火球来袭！挥拳击碎它！';
    this.telegraphDanger = true;
    return true;
  }

  // Five King Signature Skill: Left-Hand Giant Gan-Q Eye Laser!
  commandEyeLaser() {
    if (this.state === 'dead' || this.state === 'regen') return false;
    this.state = 'windup_eye_laser';
    this.stateTimer = 1.6;
    this.hitApplied = false;
    this.telegraphText = '👁️ 危险！五帝王左手大眼睛蓄力发射眼Q激光！';
    this.telegraphDanger = true;
    return true;
  }

  // Gomora Signature Skill: Nasal Horn Super Oscillatory Wave!
  commandOscillatoryWave(count = 3) {
    if (this.state === 'dead' || this.state === 'regen') return false;
    this.state = 'windup_oscillatory';
    this.stateTimer = 1.15;
    this.oscillatoryRemaining = count;
    this.oscillatoryInterval = 0;
    this.telegraphText = '⚡ 危险！哥莫拉头角蓄力超振动波！快挥手打碎光环！';
    this.telegraphDanger = true;
    return true;
  }

  // Interrupt active signature skill (e.g. Ultraman slashes Five King while aiming eye laser!)
  interruptSkill() {
    if (this.state !== 'windup_eye_laser' && this.state !== 'eye_laser') return false;
    this.state = 'stagger';
    this.stateTimer = 1.3;
    if (this.skillChargeGroup) this.skillChargeGroup.visible = false;
    this.telegraphText = '💥 眼Q巨眼激光被打断 · 硬直中！';
    this.telegraphDanger = false;
    return true;
  }

  // Cleanly abort any ongoing attack/windup when switching arcade waves so skills never bleed across waves!
  cancelActiveAttack() {
    if (this.state === 'dead' || this.state === 'regen' || this.state === 'stagger') return;
    if (this.state !== 'idle') {
      this.state = 'idle';
      this.stateTimer = 0;
      this.fireballsRemaining = 0;
      this.oscillatoryRemaining = 0;
      this.heldBoulder.visible = false;
      if (this.skillChargeGroup) this.skillChargeGroup.visible = false;
    }
  }

  setBeamClashPose(active) {
    if (this.state === 'dead') return;
    if (active) {
      this.state = 'beam_clash';
      const id = this.kaijuConfig?.id;
      this.telegraphText =
        id === 'five_king'
          ? '⚡ 五帝王发射毁灭光线对波中！稳住十字压制它！'
          : id === 'gomora_3d'
            ? '⚡ 哥莫拉发射超振动射线对波中！稳住十字压制它！'
            : '⚡ 怪兽发射熔岩射线对波中！稳住十字压制它！';
      this.telegraphDanger = true;
    } else if (this.state === 'beam_clash') {
      this.state = 'idle';
    }
  }

  _updateCustomGLBMaterials() {
    if (!this.customGLB?.materials) return;
    for (const entry of this.customGLB.materials) {
      if (!entry.mat.emissive) continue;
      if (this.whiteFlashTimer > 0) {
        entry.mat.emissive.setHex(0xd8ecff);
        entry.mat.emissiveIntensity = 1.25;
      } else if (this.state === 'regen') {
        entry.mat.emissive.setHex(0x165e30);
        entry.mat.emissiveIntensity = 1.05;
      } else if (this.hurtFlashTimer > 0) {
        entry.mat.emissive.setHex(0x5a2414);
        entry.mat.emissiveIntensity = 1.0;
      } else if (this.enraged) {
        entry.mat.emissive.setHex(this.kaijuConfig?.beamColor === 0xb026ff ? 0x2e0844 : 0x380c04);
        entry.mat.emissiveIntensity = 0.7;
      } else if (entry.origEmissive) {
        entry.mat.emissive.copy(entry.origEmissive);
        entry.mat.emissiveIntensity = entry.origEmissiveIntensity;
      }
    }
  }

  _animateCustomGLB(time, dt) {
    const glb = this.customGLB;
    if (!glb) return;
    const rate = Math.min(1, dt * 10);
    const { wrapper } = glb;

    if (this.state === 'dead') {
      const fallProgress = Math.min(1, this.deathTimer / 2.2);
      wrapper.rotation.x = -fallProgress * 1.45;
      wrapper.position.y = -fallProgress * 1.1;
      wrapper.updateMatrixWorld(true);
      return;
    }

    const b = Math.sin(time * 2.5);
    wrapper.rotation.x = THREE.MathUtils.lerp(wrapper.rotation.x, 0, rate);
    wrapper.position.y = THREE.MathUtils.lerp(wrapper.position.y, b * 0.1, rate);
    wrapper.updateMatrixWorld(true);

    // Wing flapping (Five King Melba wings!) & pincer snap!
    const intense =
      this.state === 'beam_clash' ||
      this.state === 'windup_slam' ||
      this.state === 'windup_fire' ||
      this.state === 'fire' ||
      this.state === 'windup_eye_laser' ||
      this.state === 'eye_laser' ||
      this.state === 'windup_oscillatory' ||
      this.state === 'oscillatory' ||
      this.state === 'regen' ||
      this.enraged;
    const wingSpeed = intense ? 5.6 : 2.6;
    const wingAmp = intense ? 0.34 : 0.18;
    const flap = Math.sin(time * wingSpeed);
    const flapLag = Math.sin(time * wingSpeed - 0.65);
    rotateRigBone(glb, 'leftWing', 0.08, 0.14 - flap * wingAmp * 0.7, flap * wingAmp, rate);
    rotateRigBone(glb, 'rightWing', 0.08, -0.14 + flap * wingAmp * 0.7, -flap * wingAmp, rate);
    rotateRigBone(glb, 'leftWingMid', 0, -flapLag * wingAmp * 0.55, flapLag * wingAmp * 0.45, rate);
    rotateRigBone(glb, 'rightWingMid', 0, flapLag * wingAmp * 0.55, -flapLag * wingAmp * 0.45, rate);

    const pincerSnap = 0.08 + (Math.sin(time * (intense ? 7.5 : 3.2)) * 0.5 + 0.5) * 0.24;
    rotateRigBone(glb, 'leftPincer', 0, pincerSnap, 0, rate);
    rotateRigBone(glb, 'rightPincer', 0, -pincerSnap, 0, rate);

    // Multi-segment dinosaur/kaiju tail wave (SHIPPO1..7)
    const tailSpeed = intense ? 1.65 : 0.9;
    if (glb.tailBones && glb.tailBones.length > 0) {
      glb.tailBones.forEach((bone, idx) => {
        const restW = glb.tailRestQuats[idx];
        const yaw = Math.sin(time * 3.1 * tailSpeed - idx * 0.55) * 0.18;
        const pitch = Math.cos(time * 2.2 * tailSpeed - idx * 0.45) * 0.05;
        rotateDirectBone(glb, bone, restW, pitch, yaw, 0, rate);
      });
    }

    // State-specific torso, jaw & arm choreography!
    let spinePitch = 0.06 + b * 0.03;
    let spineYaw = 0;
    let jawOpen = 0.1 + Math.sin(time * 2.5) * 0.06;
    let lArm = [0.5, -0.56, 0.66];
    let lFore = [0.16, -0.14, 0.97];
    let rArm = [-0.5, -0.56, 0.66];
    let rFore = [-0.16, -0.14, 0.97];

    if (this.state === 'windup_eye_laser' || this.state === 'eye_laser') {
      // Five King thrusts its giant LEFT-HAND Gan-Q Eyeball boldly straight at Ultraman!
      const firing = this.state === 'eye_laser';
      spinePitch = firing ? 0.12 : -0.06;
      spineYaw = -0.26;
      jawOpen = firing ? 0.66 : 0.44;
      lArm = [0.12, 0.08, 0.99];
      lFore = [0.06, 0.06, 0.99];
      rArm = [-0.74, -0.36, 0.56];
      rFore = [-0.45, -0.18, 0.87];
    } else if (this.state === 'windup_oscillatory' || this.state === 'oscillatory') {
      // Gomora lowers its horned crest & thrusts Super Oscillatory Wave forward!
      const firing = this.state === 'oscillatory';
      spinePitch = firing ? 0.34 : -0.16;
      jawOpen = firing ? 0.72 : 0.48;
      lArm = [0.76, -0.25, 0.58];
      lFore = [0.42, 0.15, 0.88];
      rArm = [-0.76, -0.25, 0.58];
      rFore = [-0.42, 0.15, 0.88];
    } else if (this.state === 'beam_clash' || this.state === 'fire') {
      spinePitch = 0.14;
      jawOpen = 0.72;
      lArm = [0.76, 0.18, 0.62];
      lFore = [0.42, 0.28, 0.86];
      rArm = [-0.76, 0.18, 0.62];
      rFore = [-0.42, 0.28, 0.86];
    } else if (this.state === 'windup_fire') {
      spinePitch = -0.22;
      jawOpen = 0.66;
      lArm = [0.82, 0.25, 0.5];
      lFore = [0.45, 0.35, 0.82];
      rArm = [-0.82, 0.25, 0.5];
      rFore = [-0.45, 0.35, 0.82];
    } else if (this.state === 'windup_throw') {
      spinePitch = -0.26;
      jawOpen = 0.52;
      lArm = [0.28, 0.86, 0.42];
      lFore = [-0.1, 0.92, 0.36];
      rArm = [-0.28, 0.86, 0.42];
      rFore = [0.1, 0.92, 0.36];
    } else if (this.state === 'throw' || this.state === 'slam') {
      spinePitch = 0.36;
      jawOpen = 0.22;
      lArm = [0.3, -0.42, 0.85];
      lFore = [0.12, -0.32, 0.94];
      rArm = [-0.3, -0.42, 0.85];
      rFore = [-0.12, -0.32, 0.94];
    } else if (this.state === 'windup_slam') {
      spinePitch = -0.34;
      jawOpen = 0.65;
      lArm = [0.48, 0.82, 0.3];
      lFore = [0.24, 0.88, 0.4];
      rArm = [-0.48, 0.82, 0.3];
      rFore = [-0.24, 0.88, 0.4];
    } else if (this.state === 'regen') {
      spinePitch = -0.3;
      jawOpen = 0.64;
      lArm = [0.78, 0.52, 0.35];
      lFore = [0.45, 0.72, 0.52];
      rArm = [-0.78, 0.52, 0.35];
      rFore = [-0.45, 0.72, 0.52];
    } else if (this.state === 'stagger') {
      spinePitch = -0.38;
      jawOpen = 0.55;
      lArm = [0.82, 0.15, 0.55];
      lFore = [0.65, 0.4, 0.65];
      rArm = [-0.82, 0.15, 0.55];
      rFore = [-0.65, 0.4, 0.65];
    } else if (this.hurtFlashTimer > 0) {
      spinePitch = -0.18;
      jawOpen = 0.38;
    }

    rotateRigBone(glb, 'spine1', spinePitch * 0.55, spineYaw * 0.55, 0, rate);
    rotateRigBone(glb, 'spine2', spinePitch * 0.55, spineYaw * 0.55, 0, rate);
    rotateRigBone(glb, 'head', -spinePitch * 0.35, -spineYaw * 0.6 + Math.sin(time * 1.4) * 0.08, 0, rate);
    rotateRigBone(glb, 'jaw', jawOpen, 0, 0, rate);

    if (glb.hasRig) {
      aimRigLimb(glb, 'leftArm', lArm[0], lArm[1], lArm[2], rate);
      aimRigLimb(glb, 'leftForeArm', lFore[0], lFore[1], lFore[2], rate);
      aimRigLimb(glb, 'rightArm', rArm[0], rArm[1], rArm[2], rate);
      aimRigLimb(glb, 'rightForeArm', rFore[0], rFore[1], rFore[2], rate);
    }
  }

  updateMenuIdle(time, dt) {
    this.heldBoulder.visible = false;
    if (this.skillChargeGroup) this.skillChargeGroup.visible = false;
    this.dangerRing.material.opacity = 0;
    if (this.customGLB) {
      this._updateCustomGLBMaterials();
      this._animateCustomGLB(time, dt);
    } else {
      this._animateWalk(time, dt, false);
    }
  }

  updateAI(dt, time, targetPos, callbacks) {
    if (this.hurtFlashTimer > 0) this.hurtFlashTimer -= dt;
    if (this.whiteFlashTimer > 0) this.whiteFlashTimer -= dt;
    this.timeSinceHit += dt;

    this._updateCustomGLBMaterials();

    // Arcade Hit-Flash White Silhouette / Regen Glow Tint on procedural fallback!
    if (this.whiteFlashTimer > 0) {
      this.scaleMat.emissive.setHex(0xd8ecff);
      this.scaleMat.emissiveIntensity = 1.35;
      this.bellyMat.emissive.setHex(0xd8ecff);
      this.bellyMat.emissiveIntensity = 1.2;
    } else if (this.state === 'regen') {
      this.scaleMat.emissive.setHex(0x164a28);
      this.scaleMat.emissiveIntensity = 1.0;
      this.bellyMat.emissive.setHex(0x164a28);
      this.bellyMat.emissiveIntensity = 0.8;
    } else if (this.hurtFlashTimer > 0) {
      this.scaleMat.emissive.setHex(0x5a2414);
      this.scaleMat.emissiveIntensity = 1.0;
      this.bellyMat.emissive.setHex(0x000000);
    } else {
      this.scaleMat.emissive.setHex(0x000000);
      this.scaleMat.emissiveIntensity = 1.0;
      this.bellyMat.emissive.setHex(0x000000);
    }

    // Held boulder & signature skill charging orb visibility
    this.heldBoulder.visible = this.state === 'windup_throw';
    if (this.heldBoulder.visible) {
      this.heldBoulder.rotation.y = time * 2.5;
    }

    const isEyeSkill = this.state === 'windup_eye_laser' || this.state === 'eye_laser';
    const isHornSkill = this.state === 'windup_oscillatory' || this.state === 'oscillatory';
    if (this.skillChargeGroup) {
      this.skillChargeGroup.visible = (isEyeSkill || isHornSkill) && this.state !== 'dead';
      if (this.skillChargeGroup.visible) {
        if (isEyeSkill) {
          this.getEyeOriginWorld(this.skillChargeGroup.position);
          this.skillChargeCore.material.color.setHex(0xe8ffff);
          this.skillChargeHalo.material.color.setHex(0xb538ff);
          this.skillChargeRingA.material.color.setHex(0x38f2ff);
          this.skillChargeRingB.material.color.setHex(0xd44dff);
          this.skillChargeLight.color.setHex(0xc04dff);
        } else {
          this.getHornOriginWorld(this.skillChargeGroup.position);
          this.skillChargeCore.material.color.setHex(0xfffbe0);
          this.skillChargeHalo.material.color.setHex(0xff981a);
          this.skillChargeRingA.material.color.setHex(0xffe44d);
          this.skillChargeRingB.material.color.setHex(0xff5a14);
          this.skillChargeLight.color.setHex(0xffae24);
        }
        const chargePulse = (this.state === 'eye_laser' || this.state === 'oscillatory' ? 1.25 : 0.95) + Math.sin(time * 28) * 0.22;
        this.skillChargeGroup.scale.setScalar(chargePulse);
        this.skillChargeRingA.rotation.set(time * 6.5, time * 5.0, 0);
        this.skillChargeRingB.rotation.set(-time * 5.5, 0, time * 7.2);
      }
    }

    // Update dorsal spike glow
    const baseEmissive = this.enraged ? 2.4 : 1.0;
    const isChargingFire =
      this.state === 'windup_fire' || this.state === 'fire' || this.state === 'beam_clash';
    const isChargingSlam = this.state === 'windup_slam';
    this.spikes.forEach((s, idx) => {
      if (this.state === 'regen') {
        s.material.emissive.setHex(0x2be876);
        s.material.emissiveIntensity = 2.4 + Math.sin(time * 12 + idx) * 0.9;
      } else {
        s.material.emissive.setHex(0xff4500);
        if (isChargingFire) {
          const wave = Math.sin(time * 16 - idx * 0.9) * 0.5 + 0.5;
          s.material.emissiveIntensity = 1.8 + wave * 3.2;
        } else if (isChargingSlam) {
          s.material.emissiveIntensity = 3.5;
        } else {
          s.material.emissiveIntensity = baseEmissive + Math.sin(time * 3 + idx) * 0.35;
        }
      }
    });
    this.coreGlow.intensity = this.enraged ? 4.2 : 2.2;
    this.mouthGlow.visible = isChargingFire || this.state === 'stagger';
    if (isChargingFire) {
      const mScale = 1.0 + Math.sin(time * 26) * 0.35 + (this.state === 'windup_fire' ? 0.55 : 0.35);
      this.mouthGlow.scale.setScalar(mScale);
    } else {
      this.mouthGlow.scale.setScalar(1.0);
    }

    // 3D Ground Danger Telegraph Ring for Seismic Slam
    if (isChargingSlam) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 22);
      this.dangerRing.material.opacity = 0.48 + pulse * 0.42;
      this.dangerRing.scale.setScalar(6.5 + (1 - Math.max(0, this.stateTimer)) * 8.5);
    } else {
      this.dangerRing.material.opacity = Math.max(0, this.dangerRing.material.opacity - dt * 5);
    }

    // Handle dramatic death animation
    if (this.state === 'dead') {
      this.deathTimer += dt;
      this.explosionTick += dt;
      const fallProgress = Math.min(1, this.deathTimer / 2.2);
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
      } else {
        this.body.rotation.x = -fallProgress * 1.45;
        this.body.position.y = -fallProgress * 1.1;
      }
      if (this.explosionTick > 0.28 && this.deathTimer < 2.2) {
        this.explosionTick = 0;
        callbacks.onDeathExplosion(this.getCenterWorld());
      }
      return;
    }

    // Always face Ultraman cleanly from fixed spot
    const toTarget = new THREE.Vector3().subVectors(targetPos, this.position);
    toTarget.y = 0;
    this.facingYaw = Math.atan2(toTarget.x, toTarget.z);
    this.group.rotation.y = this.facingYaw;

    // Gentle passive health regeneration if idle without hits for 3.2s
    if (this.state !== 'regen' && this.state !== 'beam_clash' && this.timeSinceHit > 3.2 && this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + 48 * dt);
      this.regenVfxAccum += dt;
      if (this.regenVfxAccum > 0.7) {
        this.regenVfxAccum = 0;
        if (callbacks.onRegenPulse) callbacks.onRegenPulse(this.position, false);
      }
    }

    // Beam Clash roaring counter-beam pose
    if (this.state === 'beam_clash') {
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
        return;
      }
      this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, 0.12, dt * 8);
      this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, -1.1, dt * 8);
      this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, -1.1, dt * 8);
      this.jaw.rotation.x = 0.82;
      this._animateTail(time, 2.0);
      return;
    }

    // Dramatic Healing Surge State!
    if (this.state === 'regen') {
      this.stateTimer -= dt;
      this.hp = Math.min(this.maxHp, this.hp + 300 * dt);
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
      } else {
        this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, -0.35, dt * 6);
        this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, -1.9, dt * 6);
        this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, -1.9, dt * 6);
        this.jaw.rotation.x = 0.65;
        this._animateTail(time, 1.4);
      }
      this.regenVfxAccum += dt;
      if (this.regenVfxAccum > 0.42) {
        this.regenVfxAccum = 0;
        if (callbacks.onRegenPulse) callbacks.onRegenPulse(this.position, true);
      }
      if (this.stateTimer <= 0) {
        this.state = 'idle';
        this.actionCooldown = 1.6;
      }
      return;
    }

    if (this.state === 'stagger') {
      this.stateTimer -= dt;
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
      } else {
        this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, -0.42, dt * 8);
        this.jaw.rotation.x = 0.55;
        this._animateTail(time, 1.4);
      }
      if (this.stateTimer <= 0) {
        this.state = 'idle';
        this.actionCooldown = 1.4;
      }
      return;
    }

    // Boulder Throw windup -> throw!
    if (this.state === 'windup_throw') {
      this.stateTimer -= dt;
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
      } else {
        this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, -0.32, dt * 8);
        this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, -2.8, dt * 10);
        this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, -2.8, dt * 10);
        this.jaw.rotation.x = 0.55;
        this._animateTail(time, 1.5);
      }
      if (this.stateTimer <= 0) {
        this.state = 'throw';
        this.stateTimer = 0.45;
      }
      return;
    }

    if (this.state === 'throw') {
      this.stateTimer -= dt;
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
      } else {
        this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, 0.42, dt * 16);
        this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, 0.35, dt * 16);
        this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, 0.35, dt * 16);
        this.jaw.rotation.x = 0.2;
        this._animateTail(time, 1.3);
      }
      if (!this.hitApplied && this.stateTimer < 0.36) {
        this.hitApplied = true;
        const launchPos = this.position.clone().add(new THREE.Vector3(0, 7.6, 2.2));
        if (callbacks.onThrowBoulder) callbacks.onThrowBoulder(launchPos);
      }
      if (this.stateTimer <= 0) {
        this.state = 'idle';
      }
      return;
    }

    if (this.state === 'idle' || this.state === 'chase') {
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
      } else {
        this._animateWalk(time, dt, false);
        if (this.hurtFlashTimer > 0) {
          this.upperBody.rotation.x = -0.18;
        }
      }
      return;
    }

    if (this.state === 'windup_slam') {
      this.stateTimer -= dt;
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
      } else {
        this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, -0.45, dt * 6);
        this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, -2.5, dt * 8);
        this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, -2.5, dt * 8);
        this.jaw.rotation.x = 0.65;
        this._animateTail(time, 1.5);
      }
      if (this.stateTimer <= 0) {
        this.state = 'slam';
        this.stateTimer = 0.55;
      }
      return;
    }

    if (this.state === 'slam') {
      this.stateTimer -= dt;
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
      } else {
        this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, 0.5, dt * 16);
        this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, 0.45, dt * 16);
        this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, 0.45, dt * 16);
        this.jaw.rotation.x = 0.1;
        this._animateTail(time, 1.0);
      }
      if (!this.hitApplied && this.stateTimer < 0.46) {
        this.hitApplied = true;
        callbacks.onGroundSlam(this.position);
      }
      if (this.stateTimer <= 0) {
        this.state = 'idle';
      }
      return;
    }

    if (this.state === 'windup_fire') {
      this.stateTimer -= dt;
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
      } else {
        this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, -0.22, dt * 8);
        this.jaw.rotation.x = THREE.MathUtils.lerp(this.jaw.rotation.x, 0.72, dt * 10);
        this._animateTail(time, 1.3);
      }
      if (this.stateTimer <= 0) {
        this.state = 'fire';
        this.fireballInterval = 0;
      }
      return;
    }

    if (this.state === 'fire') {
      this.fireballInterval -= dt;
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
      } else {
        this.jaw.rotation.x = 0.72;
        this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, 0.16, dt * 8);
        this._animateTail(time, 1.1);
      }
      if (this.fireballInterval <= 0 && this.fireballsRemaining > 0) {
        this.fireballsRemaining -= 1;
        this.fireballInterval = 0.55;
        const mouth = this.getMouthWorld();
        const aimDir = new THREE.Vector3().subVectors(
          new THREE.Vector3(targetPos.x, targetPos.y + 3.8, targetPos.z),
          mouth
        ).normalize();
        const spread = (Math.random() - 0.5) * 0.08;
        aimDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), spread);
        callbacks.onShootFireball(mouth, aimDir);
      }
      if (this.fireballsRemaining <= 0 && this.fireballInterval <= -0.25) {
        this.state = 'idle';
      }
      return;
    }

    // Five King Left-Hand Giant Eye Laser windup -> continuous crackling laser!
    if (this.state === 'windup_eye_laser') {
      this.stateTimer -= dt;
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
      } else {
        this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, -0.1, dt * 8);
        this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, -1.55, dt * 10);
        this.jaw.rotation.x = 0.52;
        this._animateTail(time, 1.8);
      }
      if (this.stateTimer <= 0) {
        this.state = 'eye_laser';
        this.stateTimer = 2.6;
        if (callbacks.onEyeLaserStart) callbacks.onEyeLaserStart(this.getEyeOriginWorld());
      }
      return;
    }

    if (this.state === 'eye_laser') {
      this.stateTimer -= dt;
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
      } else {
        this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, 0.12, dt * 8);
        this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, -1.58, dt * 10);
        this.jaw.rotation.x = 0.7;
        this._animateTail(time, 2.0);
      }
      const eyeOrigin = this.getEyeOriginWorld();
      if (callbacks.onEyeLaserTick) callbacks.onEyeLaserTick(eyeOrigin, dt);
      if (this.stateTimer <= 0) {
        this.state = 'idle';
        if (callbacks.onEyeLaserEnd) callbacks.onEyeLaserEnd();
      }
      return;
    }

    // Gomora Horn Super Oscillatory Wave windup -> 3 golden shockwave rings!
    if (this.state === 'windup_oscillatory') {
      this.stateTimer -= dt;
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
      } else {
        this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, -0.25, dt * 8);
        this.jaw.rotation.x = 0.55;
        this._animateTail(time, 1.5);
      }
      if (this.stateTimer <= 0) {
        this.state = 'oscillatory';
        this.oscillatoryInterval = 0;
      }
      return;
    }

    if (this.state === 'oscillatory') {
      this.oscillatoryInterval -= dt;
      if (this.customGLB) {
        this._animateCustomGLB(time, dt);
      } else {
        this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, 0.3, dt * 10);
        this.jaw.rotation.x = 0.72;
        this._animateTail(time, 1.6);
      }
      if (this.oscillatoryInterval <= 0 && this.oscillatoryRemaining > 0) {
        this.oscillatoryRemaining -= 1;
        this.oscillatoryInterval = 1.45;
        const hornOrigin = this.getHornOriginWorld();
        if (callbacks.onShootOscillatory) callbacks.onShootOscillatory(hornOrigin);
      }
      if (this.oscillatoryRemaining <= 0 && this.oscillatoryInterval <= -0.25) {
        this.state = 'idle';
      }
    }
  }

  _animateWalk(time, dt, moving) {
    const rate = Math.min(1, dt * 10);
    this.upperBody.rotation.y = THREE.MathUtils.lerp(this.upperBody.rotation.y, 0, rate);
    this.jaw.rotation.x = THREE.MathUtils.lerp(this.jaw.rotation.x, 0.12 + Math.sin(time * 2.5) * 0.08, rate);

    if (moving) {
      const s = Math.sin(time * 6.5);
      this.body.position.y = Math.abs(Math.cos(time * 6.5)) * 0.25;
      this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, 0.15, rate);
      this.leftLeg.rotation.x = s * 0.45;
      this.rightLeg.rotation.x = -s * 0.45;
      this.leftArm.rotation.x = -0.35 - s * 0.3;
      this.rightArm.rotation.x = -0.35 + s * 0.3;
      this._animateTail(time, 1.3);
    } else {
      const b = Math.sin(time * 2.4);
      this.body.position.y = THREE.MathUtils.lerp(this.body.position.y, b * 0.08, rate);
      this.upperBody.rotation.x = THREE.MathUtils.lerp(this.upperBody.rotation.x, 0.08 + b * 0.04, rate);
      this.leftLeg.rotation.x = THREE.MathUtils.lerp(this.leftLeg.rotation.x, 0, rate);
      this.rightLeg.rotation.x = THREE.MathUtils.lerp(this.rightLeg.rotation.x, 0, rate);
      this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, -0.45, rate);
      this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, -0.45, rate);
      this._animateTail(time, 0.8);
    }
  }

  _animateTail(time, speed) {
    this.tailSegments.forEach((seg, idx) => {
      seg.rotation.y = Math.sin(time * 3.2 * speed - idx * 0.65) * 0.22;
    });
  }
}
