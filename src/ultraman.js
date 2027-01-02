import * as THREE from 'three';
import {
  createDynaLimbPBRMaps,
  createDynaTorsoPBRMaps,
  createSculptedDynaHelmetGeo,
  createSculptedDynaTorsoGeo,
  createSculptedLimbGeo,
} from './dynaPBR.js';
import { fetchAssetArrayBuffer } from './assetUrls.js';
import { aimRigLimb, loadCustomUltramanGLB, rotateRigBone } from './glbAvatar.js';
import { getHeroById } from './roster.js';

function createDynaEyeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Authentic Heisei tokusatsu translucent faceted amber-cream eye lens
  const grad = ctx.createRadialGradient(128, 120, 14, 128, 128, 128);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.45, '#fff9d8');
  grad.addColorStop(0.84, '#ffda66');
  grad.addColorStop(1, '#d9961e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Fine crystalline diamond micro-facets inside the lens
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 2;
  for (let i = -256; i < 512; i += 20) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 256, 256);
    ctx.moveTo(i + 256, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Ultraman {
  constructor(scene, initialHeroConfig = getHeroById('dyna_flash')) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.heroConfig = initialHeroConfig;
    this.loadedHeroConfig = null;
    this._heroLoadSeq = 0;
    this._glbCache = new Map();

    // Gameplay stats (generous kid-friendly HP so kids can enjoy a long heroic battle!)
    this.maxHp = 3000;
    this.hp = this.maxHp;
    this.maxEnergy = 100;
    this.energy = 100;

    // Physics
    this.position = this.group.position;
    this.velocity = new THREE.Vector3();
    this.facingYaw = 0;
    this.onGround = true;

    // Action states
    this.isFiringBeam = false;
    this.isShielding = false;
    this.isTransforming = false;
    this.menuRisePose = false;
    this.transformProgress = 0;
    this.beamCharge = 0;
    this.beamOriginWorld = new THREE.Vector3();
    this.beamDirWorld = new THREE.Vector3(0, 0, 1);

    this.attackTimer = 0;
    this.attackDuration = 0;
    this.attackCombo = 0;
    this.attackHitApplied = false;
    this.comboResetTimer = 0;

    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.dashDir = new THREE.Vector3();
    this.invulnTimer = 0;
    this.hurtTimer = 0;
    this.motionPose = null;

    // Optional external high-res .glb avatar override
    this.customGLB = null;
    this._deltaEuler = new THREE.Euler();
    this._deltaQuat = new THREE.Quaternion();
    this._targetQuat = new THREE.Quaternion();

    this.proceduralRoot = new THREE.Group();
    this.proceduralRoot.scale.setScalar(1.14);
    this.group.add(this.proceduralRoot);
    this.hurtFlashMats = [];
    this._buildSharedEffects();
    this._buildSolgentBeam();
    this.applyHeroVisualTheme(this.heroConfig);
    scene.add(this.group);

    // Load selected hero GLB on demand (default Dyna Flash Type)
    this.defaultModelReady = this.setHero(this.heroConfig);
  }

  applyHeroVisualTheme(heroConfig) {
    const cfg = heroConfig || this.heroConfig;
    const bc = cfg?.beamColors;
    if (!bc) return;
    if (this.beamCore) this.beamCore.material.color.setHex(bc.core);
    if (this.beamSheath) this.beamSheath.material.color.setHex(bc.sheath);
    if (this.beamHalo) this.beamHalo.material.color.setHex(bc.halo);
    if (this.muzzleFlare) this.muzzleFlare.material.color.setHex(bc.flare);
    if (this.impactFlare) this.impactFlare.material.color.setHex(bc.flare);
    if (this.muzzleLight) this.muzzleLight.color.setHex(bc.light);
    if (this.impactLight) this.impactLight.color.setHex(bc.flare);
    if (this.beamRings && bc.rings) {
      this.beamRings.forEach((ring, i) => {
        ring.material.color.setHex(bc.rings[i % bc.rings.length]);
      });
    }
    if (this.shieldDisk) this.shieldDisk.material.color.setHex(bc.shield);
    if (this.shieldRim) this.shieldRim.material.color.setHex(bc.flare);
    if (this.shieldLight) this.shieldLight.color.setHex(bc.shield);
    if (this.dashAura) this.dashAura.material.color.setHex(bc.shield);
  }

  async setHero(heroConfig, onProgress = null) {
    const cfg = heroConfig || getHeroById('dyna_flash');
    const seq = ++this._heroLoadSeq;
    this.heroConfig = cfg;
    this.applyHeroVisualTheme(cfg);

    const cached = this._glbCache.get(cfg.id);
    if (cached) {
      if (this.customGLB && this.customGLB !== cached) {
        this.group.remove(this.customGLB.wrapper);
      }
      this.customGLB = cached;
      if (cached.wrapper.parent !== this.group) {
        this.group.add(cached.wrapper);
      }
      this.loadedHeroConfig = cfg;
      this.proceduralRoot.visible = false;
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
        loaded = await loadCustomUltramanGLB(blobUrl, {
          stripMeshPatterns: cfg.stripMeshPatterns || [],
        });
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
      this._glbCache.set(cfg.id, loaded);
      if (seq !== this._heroLoadSeq) {
        return loaded;
      }
      if (this.customGLB) {
        this.group.remove(this.customGLB.wrapper);
      }
      this.customGLB = loaded;
      this.loadedHeroConfig = cfg;
      this.group.add(loaded.wrapper);
      this.proceduralRoot.visible = false;
      return loaded;
    } catch (err) {
      if (seq === this._heroLoadSeq) {
        if (this.customGLB && this.loadedHeroConfig) {
          this.heroConfig = this.loadedHeroConfig;
          this.applyHeroVisualTheme(this.heroConfig);
        } else {
          this._ensureProceduralModel();
          this.proceduralRoot.visible = true;
          this.heroConfig = getHeroById('dyna_flash');
          this.loadedHeroConfig = this.heroConfig;
          this.applyHeroVisualTheme(this.heroConfig);
        }
      }
      throw err;
    }
  }

  async loadGLBFromUrl(url, isDefault = false, options = {}) {
    const loaded = await loadCustomUltramanGLB(url, options);
    if (isDefault && (this.customGLB || this.body)) return;
    if (this.customGLB) {
      this.group.remove(this.customGLB.wrapper);
    }
    this.customGLB = loaded;
    this.group.add(loaded.wrapper);
    this.proceduralRoot.visible = false;
    return loaded;
  }

  async loadGLBFromFile(file) {
    this._heroLoadSeq += 1;
    const objectUrl = URL.createObjectURL(file);
    try {
      const loaded = await this.loadGLBFromUrl(objectUrl, false);
      this.heroConfig = {
        ...this.heroConfig,
        id: 'custom_glb',
        useStickerPoses: false,
      };
      this.loadedHeroConfig = this.heroConfig;
      return loaded;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  restoreBuiltInModel() {
    if (this.customGLB) {
      this.group.remove(this.customGLB.wrapper);
      this.customGLB = null;
    }
    this._ensureProceduralModel();
    this.proceduralRoot.visible = true;
  }

  _ensureProceduralModel() {
    if (this.body) return;
    // High-craft Physical PBR Materials:
    // Clearcoat automotive-grade fiberglass helmet & metallic armor vs satin-matte wetsuit neoprene!
    const helmetSilverMat = new THREE.MeshPhysicalMaterial({
      color: 0xeaf1fa,
      metalness: 0.76,
      roughness: 0.18,
      clearcoat: 0.88,
      clearcoatRoughness: 0.14,
    });
    const armorSilverMat = new THREE.MeshPhysicalMaterial({
      color: 0xe6eef8,
      metalness: 0.72,
      roughness: 0.22,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
    });
    const goldMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4c549,
      metalness: 0.88,
      roughness: 0.16,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    });
    const redSuitMat = new THREE.MeshStandardMaterial({
      color: 0xd11d2d,
      metalness: 0.08,
      roughness: 0.45,
    });
    const darkTrimMat = new THREE.MeshStandardMaterial({
      color: 0x202938,
      metalness: 0.45,
      roughness: 0.42,
    });

    // Multi-channel PBR materials (Albedo + MetalnessMap + RoughnessMap + Sobel NormalMap!)
    const torsoMaps = createDynaTorsoPBRMaps();
    const torsoSuitMat = new THREE.MeshStandardMaterial({
      map: torsoMaps.map,
      metalnessMap: torsoMaps.metalnessMap,
      roughnessMap: torsoMaps.roughnessMap,
      normalMap: torsoMaps.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      metalness: 1.0, // Driven by metalnessMap!
      roughness: 1.0, // Driven by roughnessMap!
    });

    const makeLimbMat = (part) => {
      const m = createDynaLimbPBRMaps(part);
      return new THREE.MeshStandardMaterial({
        map: m.map,
        metalnessMap: m.metalnessMap,
        roughnessMap: m.roughnessMap,
        normalMap: m.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        metalness: 1.0,
        roughness: 1.0,
      });
    };

    const pelvisSuitMat = makeLimbMat('pelvis');
    const upperArmSuitMat = makeLimbMat('upperArm');
    const forearmSuitMat = makeLimbMat('forearm');
    const thighSuitMat = makeLimbMat('thigh');
    const shinSuitMat = makeLimbMat('shin');

    const eyeMat = new THREE.MeshPhysicalMaterial({
      map: createDynaEyeTexture(),
      color: 0xfffbe2,
      emissive: 0xffdc6b,
      emissiveIntensity: 1.65,
      roughness: 0.08,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });

    this.hurtFlashMats = [
      helmetSilverMat,
      armorSilverMat,
      goldMat,
      redSuitMat,
      torsoSuitMat,
      pelvisSuitMat,
      upperArmSuitMat,
      forearmSuitMat,
      thighSuitMat,
      shinSuitMat,
    ];

    this.body = new THREE.Group();
    this.proceduralRoot.add(this.body);

    // --- 1. Sculpted Seamless Pelvis / Waist ---
    const pelvisPoints = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.45, 0.08),
      new THREE.Vector2(0.67, 0.30),
      new THREE.Vector2(0.72, 0.60),
      new THREE.Vector2(0.66, 0.86),
    ];
    const pelvisGeo = new THREE.LatheGeometry(pelvisPoints, 32, -Math.PI, Math.PI * 2);
    const pelvis = new THREE.Mesh(pelvisGeo, pelvisSuitMat);
    pelvis.position.y = 2.46;
    pelvis.scale.set(1.04, 1.0, 0.84);
    pelvis.castShadow = true;
    pelvis.receiveShadow = true;
    this.body.add(pelvis);

    // --- 2. High-Poly Sculpted Anatomical Torso (Single Seamless ~4,500-tri Mesh!) ---
    this.torso = new THREE.Group();
    this.torso.position.y = 3.22;
    this.body.add(this.torso);

    const torsoGeo = createSculptedDynaTorsoGeo();
    const torsoMesh = new THREE.Mesh(torsoGeo, torsoSuitMat);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    this.torso.add(torsoMesh);

    // --- 3. Contoured 3D Curved Golden & Silver Dyna Chest Protector ---
    this._buildDynaChestArmor(goldMat, armorSilverMat, darkTrimMat);

    // --- 4. High-Poly Sculpted Ultraman Dyna Helmet (Real Brow, Cheekbones, Eye Sockets, Chin!) ---
    this._buildDynaHead(helmetSilverMat, armorSilverMat, redSuitMat, darkTrimMat, eyeMat);

    // --- 5. Sculpted Anatomical Arms + 5-Finger Articulated Hands ---
    this.leftArm = this._buildDynaArm(-1, upperArmSuitMat, forearmSuitMat, armorSilverMat, redSuitMat, goldMat);
    this.rightArm = this._buildDynaArm(1, upperArmSuitMat, forearmSuitMat, armorSilverMat, redSuitMat, goldMat);

    // --- 6. Sculpted Anatomical Legs (Quads, Calves) + Contoured Boots ---
    this.leftLeg = this._buildDynaLeg(-1, thighSuitMat, shinSuitMat, armorSilverMat, redSuitMat, goldMat, darkTrimMat);
    this.rightLeg = this._buildDynaLeg(1, thighSuitMat, shinSuitMat, armorSilverMat, redSuitMat, goldMat, darkTrimMat);
  }

  _buildSharedEffects() {
    // Dash energy aura (attached to group so it works for both built-in and custom GLB!)
    this.dashAura = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 0.96, 5.6, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.dashAura.position.y = 3.0;
    this.group.add(this.dashAura);

    // --- 7. 3D Ultra Barrier Shield (attached to group so it works for custom GLB too!) ---
    this.shieldGroup = new THREE.Group();
    this.shieldGroup.position.set(0, 4.2, 2.45);
    this.shieldGroup.visible = false;

    const shieldDisk = new THREE.Mesh(
      new THREE.CircleGeometry(2.65, 6),
      new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.shieldGroup.add(shieldDisk);

    const shieldRim = new THREE.Mesh(
      new THREE.RingGeometry(2.42, 2.7, 6),
      new THREE.MeshBasicMaterial({
        color: 0xaefaff,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.shieldGroup.add(shieldRim);

    const shieldInner = new THREE.Mesh(
      new THREE.RingGeometry(1.15, 1.32, 6),
      new THREE.MeshBasicMaterial({
        color: 0xffe07a,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.shieldGroup.add(shieldInner);

    this.shieldLight = new THREE.PointLight(0x38e8ff, 3.2, 14);
    this.shieldGroup.add(this.shieldLight);
    this.shieldDisk = shieldDisk;
    this.shieldRim = shieldRim;
    this.shieldInner = shieldInner;
    this.group.add(this.shieldGroup);

    // --- 8. Exaggerated Glowing Punch Fist Aura (makes every punch super visible for kids!) ---
    this.punchAura = new THREE.Group();
    this.punchAura.visible = false;
    const fistGlowCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 14, 12),
      new THREE.MeshBasicMaterial({
        color: 0xffe46b,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const fistGlowRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.14, 8, 22),
      new THREE.MeshBasicMaterial({
        color: 0x4df4ff,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.punchAura.add(fistGlowCore);
    this.punchAura.add(fistGlowRing);
    this.punchAuraLight = new THREE.PointLight(0xffd24d, 5, 14);
    this.punchAura.add(this.punchAuraLight);
    this.scene.add(this.punchAura);

    // --- 9. Golden Light Pillar for Opening Dyna Transformation Ritual! ---
    this.transformGroup = new THREE.Group();
    this.transformGroup.visible = false;
    const pillarCore = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 2.2, 24, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffe478,
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    pillarCore.position.y = 12;
    const pillarRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.6, 0.16, 8, 32),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    pillarRing.rotation.x = Math.PI / 2;
    const pillarLight = new THREE.PointLight(0xffdd66, 9, 28);
    pillarLight.position.y = 5;
    this.transformGroup.add(pillarCore, pillarRing, pillarLight);
    this.transformRing = pillarRing;
    this.transformCore = pillarCore;
    this.group.add(this.transformGroup);
  }

  _buildDynaChestArmor(goldMat, silverMat, darkTrimMat) {
    // Sculpted 3D metallic gold & silver chest protector hugging Dyna's anatomical chest contours
    [-1, 1].forEach((side) => {
      const goldCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.15, 1.12, 0.86),
        new THREE.Vector3(side * 0.56, 1.32, 0.87),
        new THREE.Vector3(side * 0.96, 1.66, 0.58),
        new THREE.Vector3(side * 0.84, 1.98, 0.10),
        new THREE.Vector3(side * 0.62, 1.84, -0.58),
        new THREE.Vector3(side * 0.22, 1.48, -0.80),
      ]);
      const goldTube = new THREE.Mesh(new THREE.TubeGeometry(goldCurve, 36, 0.085, 12, false), goldMat);
      goldTube.castShadow = true;
      this.torso.add(goldTube);

      const silverCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.14, 1.24, 0.87),
        new THREE.Vector3(side * 0.48, 1.44, 0.86),
        new THREE.Vector3(side * 0.82, 1.72, 0.60),
        new THREE.Vector3(side * 0.68, 1.96, 0.12),
        new THREE.Vector3(side * 0.52, 1.82, -0.56),
      ]);
      const silverTube = new THREE.Mesh(new THREE.TubeGeometry(silverCurve, 30, 0.052, 10, false), silverMat);
      this.torso.add(silverTube);

      const lowerBar = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.10, 1.04, 0.84),
        new THREE.Vector3(side * 0.44, 1.18, 0.82),
        new THREE.Vector3(side * 0.78, 1.44, 0.63),
      ]);
      const lowerTube = new THREE.Mesh(new THREE.TubeGeometry(lowerBar, 20, 0.048, 8, false), silverMat);
      this.torso.add(lowerTube);
    });

    // Sleek sculpted metallic silver spine ridge along upper back
    const spineCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.92, -0.62),
      new THREE.Vector3(0, 1.42, -0.84),
      new THREE.Vector3(0, 0.78, -0.74),
      new THREE.Vector3(0, 0.25, -0.64),
    ]);
    const spineRidge = new THREE.Mesh(new THREE.TubeGeometry(spineCurve, 22, 0.082, 10, false), silverMat);
    this.torso.add(spineRidge);

    // --- Dyna Color Timer (Faceted Crystalline Core + Clearcoat Gold/Silver Bezel) ---
    const timerGroup = new THREE.Group();
    timerGroup.position.set(0, 1.44, 0.87);
    this.torso.add(timerGroup);

    const outerBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.33, 0.12, 16), goldMat);
    outerBezel.rotation.x = Math.PI / 2;
    timerGroup.add(outerBezel);

    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.13, 20), darkTrimMat);
    socket.rotation.x = Math.PI / 2;
    timerGroup.add(socket);

    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.036, 12, 28), silverMat);
    innerRing.position.z = 0.06;
    timerGroup.add(innerRing);

    this.colorTimerMat = new THREE.MeshPhysicalMaterial({
      color: 0x6ef6ff,
      emissive: 0x00d8ff,
      emissiveIntensity: 2.6,
      roughness: 0.05,
      metalness: 0.1,
      clearcoat: 1.0,
    });
    this.colorTimerMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.185, 20, 16),
      this.colorTimerMat
    );
    this.colorTimerMesh.scale.set(1.0, 1.08, 0.56);
    this.colorTimerMesh.position.z = 0.06;
    timerGroup.add(this.colorTimerMesh);

    this.colorTimerLight = new THREE.PointLight(0x28e4ff, 2.0, 8);
    this.colorTimerLight.position.set(0, 0, 0.35);
    timerGroup.add(this.colorTimerLight);
  }

  _buildDynaHead(helmetSilverMat, silverMat, redSuitMat, darkTrimMat, eyeMat) {
    this.head = new THREE.Group();
    this.head.position.set(0, 2.1, 0.02);
    this.torso.add(this.head);

    // Sculpted crimson neck with subtle sternocleidomastoid collar taper
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.46, 24), redSuitMat);
    neck.position.y = 0.14;
    this.head.add(neck);

    const collarRing = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.062, 10, 28), silverMat);
    collarRing.rotation.x = Math.PI / 2;
    collarRing.position.y = -0.02;
    this.head.add(collarRing);

    // High-Poly Anatomically Sculpted Dyna Helmet (Real Eye Sockets, Brow Ridge, Cheekbones, Nose, Jawline!)
    const cranium = new THREE.Mesh(createSculptedDynaHelmetGeo(), helmetSilverMat);
    cranium.position.set(0, 0.22, 0.01);
    cranium.castShadow = true;
    cranium.receiveShadow = true;
    this.head.add(cranium);

    // --- Signature Tall Aerodynamic Swept Dyna Head Crest ---
    const crestShape = new THREE.Shape();
    crestShape.moveTo(0.50, 0.96);
    crestShape.quadraticCurveTo(0.59, 1.52, 0.20, 1.70);
    crestShape.quadraticCurveTo(-0.34, 1.74, -0.68, 1.28);
    crestShape.quadraticCurveTo(-0.70, 0.88, -0.56, 0.54);
    crestShape.lineTo(-0.34, 0.62);
    crestShape.lineTo(0.18, 1.18);
    crestShape.closePath();

    const crestGeo = new THREE.ExtrudeGeometry(crestShape, {
      depth: 0.065,
      bevelEnabled: true,
      bevelThickness: 0.036,
      bevelSize: 0.026,
      bevelSegments: 5,
    });
    crestGeo.translate(0, 0, -0.0325);
    crestGeo.rotateY(-Math.PI / 2);

    const headCrest = new THREE.Mesh(crestGeo, helmetSilverMat);
    headCrest.position.set(0, 0.19, 0.0);
    headCrest.castShadow = true;
    this.head.add(headCrest);

    // --- Iconic Dyna Forehead Diamond Crystal ---
    const crystalFrame = new THREE.Mesh(new THREE.OctahedronGeometry(0.145, 0), silverMat);
    crystalFrame.scale.set(0.72, 1.44, 0.45);
    crystalFrame.position.set(0, 1.18, 0.56);
    crystalFrame.rotation.x = -0.24;
    this.head.add(crystalFrame);

    this.foreheadCrystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x80fcff,
      emissive: 0x00d8ff,
      emissiveIntensity: 2.8,
      roughness: 0.05,
      clearcoat: 1.0,
    });
    const crystalGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.115, 0), this.foreheadCrystalMat);
    crystalGem.scale.set(0.62, 1.34, 0.48);
    crystalGem.position.set(0, 1.18, 0.595);
    crystalGem.rotation.x = -0.24;
    this.head.add(crystalGem);

    // --- Faceted Luminous Almond Eyes nestled cleanly inside the sculpted eye sockets ---
    [-1, 1].forEach((side) => {
      const eyeRim = new THREE.Mesh(new THREE.SphereGeometry(0.195, 18, 14), darkTrimMat);
      eyeRim.scale.set(1.28, 0.72, 0.30);
      eyeRim.position.set(side * 0.23, 0.91, 0.515);
      eyeRim.rotation.set(0.06, side * 0.38, side * 0.25);
      this.head.add(eyeRim);

      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.184, 22, 16), eyeMat);
      eye.scale.set(1.24, 0.68, 0.38);
      eye.position.set(side * 0.234, 0.91, 0.532);
      eye.rotation.set(0.06, side * 0.38, side * 0.25);
      this.head.add(eye);
    });

    // Sleek sculpted side ear fins
    [-1, 1].forEach((side) => {
      const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.24, 8, 14), helmetSilverMat);
      ear.position.set(side * 0.52, 0.87, 0.02);
      ear.rotation.set(-0.22, 0, side * -0.06);
      ear.scale.set(0.72, 1.0, 1.38);
      this.head.add(ear);
    });
  }

  _buildDynaArm(side, upperArmSuitMat, forearmSuitMat, silverMat, redSuitMat, goldMat) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 1.24, 1.78, 0.02);
    this.torso.add(shoulder);

    // Sculpted anatomical deltoid cap
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.43, 22, 18), redSuitMat);
    pauldron.scale.set(1.06, 0.96, 0.98);
    pauldron.castShadow = true;
    shoulder.add(pauldron);

    const shoulderGold = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.28, 6, 10), goldMat);
    shoulderGold.position.set(side * 0.02, 0.36, 0);
    shoulderGold.rotation.x = Math.PI / 2;
    shoulder.add(shoulderGold);

    // High-Poly Sculpted Anatomical Upper Arm (bicep & tricep contours + PBR normal map!)
    const upperArm = new THREE.Mesh(createSculptedLimbGeo('upperArm', 1.15), upperArmSuitMat);
    upperArm.castShadow = true;
    upperArm.receiveShadow = true;
    shoulder.add(upperArm);

    // Seamless Elbow Joint
    const elbow = new THREE.Group();
    elbow.position.y = -1.14;
    shoulder.add(elbow);

    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.225, 16, 14), silverMat);
    elbow.add(elbowJoint);

    // High-Poly Sculpted Anatomical Forearm Gauntlet
    const forearm = new THREE.Mesh(createSculptedLimbGeo('forearm', 1.05), forearmSuitMat);
    forearm.castShadow = true;
    forearm.receiveShadow = true;
    elbow.add(forearm);

    const forearmCrest = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.56, 6, 10), silverMat);
    forearmCrest.position.set(side * 0.19, -0.52, -0.02);
    elbow.add(forearmCrest);

    // --- Realistic Sculpted 5-Finger Articulated Hand! ---
    const hand = new THREE.Group();
    hand.position.y = -1.06;
    elbow.add(hand);

    const wristBall = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 10), silverMat);
    hand.add(wristBall);

    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), silverMat);
    palm.scale.set(0.88, 1.05, 0.52);
    palm.position.set(0, -0.13, 0);
    hand.add(palm);

    // Articulated thumb
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.12, 6, 8), silverMat);
    thumb.position.set(-side * 0.135, -0.12, 0.055);
    thumb.rotation.set(0.25, 0, side * 0.52);
    hand.add(thumb);

    // Articulated 4-finger cluster (individual sculpted capsules curling into fist OR flat knife-hand!)
    const fingers = new THREE.Group();
    fingers.position.set(0, -0.24, 0.01);
    hand.add(fingers);

    const fingerSpecs = [
      { x: -0.095, len: 0.16, r: 0.030 },
      { x: -0.032, len: 0.185, r: 0.032 },
      { x: 0.032, len: 0.175, r: 0.031 },
      { x: 0.092, len: 0.145, r: 0.028 },
    ];
    fingerSpecs.forEach((f) => {
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(f.r, f.len, 6, 8), silverMat);
      finger.position.set(f.x * side, -f.len * 0.55, 0);
      fingers.add(finger);
    });

    return { shoulder, elbow, hand, fingers };
  }

  _buildDynaLeg(side, thighSuitMat, shinSuitMat, silverMat, redSuitMat, goldMat, darkTrimMat) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.45, 2.58, 0);
    this.body.add(hip);

    const hipBall = new THREE.Mesh(new THREE.SphereGeometry(0.36, 18, 16), silverMat);
    hip.add(hipBall);

    // High-Poly Sculpted Anatomical Thigh (quadriceps + hamstrings + PBR normal map!)
    const thigh = new THREE.Mesh(createSculptedLimbGeo('thigh', 1.32), thighSuitMat);
    thigh.castShadow = true;
    thigh.receiveShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -1.32;
    hip.add(knee);

    const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.255, 18, 16), silverMat);
    knee.add(kneeJoint);

    // High-Poly Sculpted Anatomical Calf & Shin
    const shin = new THREE.Mesh(createSculptedLimbGeo('shin', 1.24), shinSuitMat);
    shin.castShadow = true;
    shin.receiveShadow = true;
    knee.add(shin);

    const ankleCollar = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 10, 20), silverMat);
    ankleCollar.rotation.x = Math.PI / 2;
    ankleCollar.position.y = -1.12;
    knee.add(ankleCollar);

    // Contoured Sleek Hero Boot
    const bootUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.52, 10, 16), redSuitMat);
    bootUpper.rotation.x = Math.PI / 2;
    bootUpper.scale.set(1.02, 1.0, 0.76);
    bootUpper.position.set(0, -1.24, 0.22);
    bootUpper.castShadow = true;
    knee.add(bootUpper);

    const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 12), silverMat);
    toeCap.scale.set(0.96, 0.62, 1.15);
    toeCap.position.set(0, -1.26, 0.50);
    knee.add(toeCap);

    const bootSole = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.90), darkTrimMat);
    bootSole.position.set(0, -1.36, 0.22);
    knee.add(bootSole);

    const ankleStud = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), goldMat);
    ankleStud.position.set(side * 0.22, -1.16, 0.02);
    knee.add(ankleStud);

    return { hip, knee };
  }

  _buildSolgentBeam() {
    this.beamGroup = new THREE.Group();
    this.beamGroup.visible = false;

    const coreGeo = new THREE.CylinderGeometry(0.24, 0.24, 1, 16, 1, true);
    coreGeo.rotateX(Math.PI / 2);
    coreGeo.translate(0, 0, 0.5);
    this.beamCore = new THREE.Mesh(
      coreGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.98,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.beamGroup.add(this.beamCore);

    const sheathGeo = new THREE.CylinderGeometry(0.60, 0.46, 1, 18, 1, true);
    sheathGeo.rotateX(Math.PI / 2);
    sheathGeo.translate(0, 0, 0.5);
    this.beamSheath = new THREE.Mesh(
      sheathGeo,
      new THREE.MeshBasicMaterial({
        color: 0x00d8ff,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.beamGroup.add(this.beamSheath);

    const haloGeo = new THREE.CylinderGeometry(1.06, 0.80, 1, 18, 1, true);
    haloGeo.rotateX(Math.PI / 2);
    haloGeo.translate(0, 0, 0.5);
    this.beamHalo = new THREE.Mesh(
      haloGeo,
      new THREE.MeshBasicMaterial({
        color: 0x0066ff,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.beamGroup.add(this.beamHalo);

    this.muzzleFlare = new THREE.Mesh(
      new THREE.SphereGeometry(0.84, 16, 14),
      new THREE.MeshBasicMaterial({
        color: 0xd6ffff,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.beamGroup.add(this.muzzleFlare);

    this.beamRings = [];
    const ringGeo = new THREE.TorusGeometry(0.74, 0.09, 8, 24);
    for (let i = 0; i < 7; i++) {
      const ringColor = i % 3 === 0 ? 0xffffff : i % 3 === 1 ? 0x00eaff : 0xffdf5e;
      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: ringColor,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      this.beamGroup.add(ring);
      this.beamRings.push(ring);
    }

    this.impactFlare = new THREE.Mesh(
      new THREE.SphereGeometry(1.25, 16, 14),
      new THREE.MeshBasicMaterial({
        color: 0x8ef7ff,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.beamGroup.add(this.impactFlare);

    this.muzzleLight = new THREE.PointLight(0x3ae8ff, 0, 28);
    this.beamGroup.add(this.muzzleLight);

    this.impactLight = new THREE.PointLight(0x7af2ff, 0, 32);
    this.beamGroup.add(this.impactLight);

    this.scene.add(this.beamGroup);
  }

  reset() {
    this.hp = this.maxHp;
    this.energy = this.maxEnergy;
    this.position.set(0, 0, 7.6);
    this.velocity.set(0, 0, 0);
    this.facingYaw = Math.PI;
    this.group.rotation.y = this.facingYaw;
    this.onGround = true;
    this.isFiringBeam = false;
    this.isShielding = false;
    this.isTransforming = false;
    this.menuRisePose = false;
    this.transformProgress = 0;
    this.transformGroup.visible = false;
    this.shieldGroup.visible = false;
    this.punchAura.visible = false;
    this.beamCharge = 0;
    this.beamGroup.visible = false;
    this.attackTimer = 0;
    this.attackCombo = 0;
    this.comboResetTimer = 0;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.invulnTimer = 0;
    this.hurtTimer = 0;
  }

  startMelee(preferredHand = null) {
    if (this.isFiringBeam || this.dashTimer > 0) return false;
    if (this.attackTimer > 0.24 || (this.attackTimer > 0 && !this.attackHitApplied)) return false;
    if (this.comboResetTimer > 0 && this.attackCombo === 2 && !preferredHand) {
      this.attackCombo = 3;
    } else if (preferredHand === 'left') {
      this.attackCombo = 2; // Screen-left punch
    } else if (preferredHand === 'right') {
      this.attackCombo = 1; // Screen-right punch
    } else {
      this.attackCombo = this.comboResetTimer > 0 ? (this.attackCombo % 3) + 1 : 1;
    }
    // Generous dramatic swing timing so kids clearly see the full windup & big punch extension!
    this.attackDuration = this.attackCombo === 3 ? 0.56 : 0.48;
    this.attackTimer = this.attackDuration;
    this.attackHitApplied = false;
    this.comboResetTimer = 1.25;
    return true;
  }

  getPunchOriginWorld(out = new THREE.Vector3()) {
    // Use real hand bone position when custom GLB is loaded
    if (this.customGLB && this.customGLB.hasRig) {
      const handBone =
        this.attackCombo === 2 ? this.customGLB.rig.leftHand : this.customGLB.rig.rightHand;
      if (handBone) {
        handBone.updateMatrixWorld(true);
        return handBone.getWorldPosition(out);
      }
    }
    const forward = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
    const side = new THREE.Vector3(Math.cos(this.facingYaw), 0, -Math.sin(this.facingYaw));
    const sideSign = this.attackCombo === 2 ? 1 : -1;
    return out
      .copy(this.position)
      .add(new THREE.Vector3(0, 5.2, 0))
      .addScaledVector(forward, 2.6)
      .addScaledVector(side, sideSign * 0.9);
  }

  startDash(moveDir) {
    if (this.dashCooldown > 0 || this.isFiringBeam) return false;
    this.dashDir.copy(moveDir);
    if (this.dashDir.lengthSq() < 0.01) {
      this.dashDir.set(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
    } else {
      this.dashDir.normalize();
    }
    this.dashTimer = 0.24;
    this.dashCooldown = 0.7;
    this.invulnTimer = 0.34;
    return true;
  }

  takeDamage(amount, knockbackVec) {
    if (this.invulnTimer > 0 || this.hp <= 0) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.hurtTimer = 0.28;
    this.invulnTimer = 1.05;
    this.isFiringBeam = false;
    if (knockbackVec) {
      this.velocity.x += knockbackVec.x * 0.7;
      this.velocity.z += knockbackVec.z * 0.7;
      this.velocity.y = Math.max(this.velocity.y, 3.6);
      this.onGround = false;
    }
    return true;
  }

  updateSpeciumVisual(active, origin, direction, length, time) {
    this.beamGroup.visible = active && this.beamCharge > 0.04;
    if (!this.beamGroup.visible) {
      this.muzzleLight.intensity = 0;
      this.impactLight.intensity = 0;
      return;
    }

    const widthScale = 0.38 + 0.70 * this.beamCharge;
    const pulse = 1 + Math.sin(time * 58) * 0.14;

    this.beamGroup.position.copy(origin);
    const targetPoint = origin.clone().addScaledVector(direction, length);
    this.beamGroup.lookAt(targetPoint);

    this.beamCore.scale.set(widthScale * pulse, widthScale * pulse, length);
    this.beamSheath.scale.set(
      widthScale * (1.06 + Math.cos(time * 42) * 0.16),
      widthScale * (1.06 + Math.cos(time * 42) * 0.16),
      length
    );
    this.beamHalo.scale.set(widthScale * 1.24, widthScale * 1.24, length);

    const muzzlePulse = (0.88 + Math.sin(time * 45) * 0.25) * widthScale;
    this.muzzleFlare.scale.setScalar(muzzlePulse);

    this.impactFlare.position.set(0, 0, length);
    this.impactFlare.scale.setScalar((0.92 + Math.cos(time * 52) * 0.3) * widthScale);

    this.muzzleLight.position.set(0, 0, 0.5);
    this.muzzleLight.intensity = 7.5 * this.beamCharge;

    this.impactLight.position.set(0, 0, Math.max(0.5, length - 0.5));
    this.impactLight.intensity = 9.5 * this.beamCharge;

    const ringCount = this.beamRings.length;
    for (let i = 0; i < ringCount; i++) {
      const t = (time * 3.6 + i / ringCount) % 1;
      const ring = this.beamRings[i];
      ring.position.set(0, 0, t * length);
      const s = widthScale * (0.75 + Math.sin(t * Math.PI) * 0.68);
      ring.scale.setScalar(s);
      ring.rotation.z = time * 9 + i;
      ring.material.opacity = (1 - Math.abs(t - 0.5) * 1.4) * 0.9;
    }
  }

  _animateCustomGLB(time, dt) {
    const glb = this.customGLB;
    if (!glb) return;
    if (glb.mixer) glb.mixer.update(dt);

    const { wrapper } = glb;
    const rate = Math.min(1, dt * 15);
    const breathe = Math.sin(time * 2.8);

    // Whole-body heroic combat bob & jump tilt
    const targetY = this.isFiringBeam || this.isShielding ? -0.18 : !this.onGround ? 0.12 : breathe * 0.06;
    wrapper.position.y = THREE.MathUtils.lerp(wrapper.position.y, targetY, rate);
    wrapper.rotation.x = THREE.MathUtils.lerp(wrapper.rotation.x, 0, rate);
    wrapper.updateMatrixWorld(true);

    // Subtle red hurt-flash tint on custom GLB materials
    if (glb.materials) {
      const hurt = this.hurtTimer > 0;
      for (const entry of glb.materials) {
        if (!entry.mat.emissive) continue;
        if (hurt) {
          entry.mat.emissive.setHex(0x661212);
          entry.mat.emissiveIntensity = 1.1;
        } else if (entry.origEmissive) {
          entry.mat.emissive.copy(entry.origEmissive);
          entry.mat.emissiveIntensity = entry.origEmissiveIntensity;
        }
      }
    }

    if (!glb.hasRig) return;

    // Grounded heroic martial stance for legs (or airborne tuck when jumping!)
    if (!this.onGround) {
      aimRigLimb(glb, 'leftUpLeg', 0.25, -0.55, 0.78, rate);
      aimRigLimb(glb, 'leftLeg', 0.15, -0.92, -0.35, rate);
      aimRigLimb(glb, 'rightUpLeg', -0.25, -0.78, -0.45, rate);
      aimRigLimb(glb, 'rightLeg', -0.15, -0.82, -0.55, rate);
    } else {
      // Classic wide braced Ultraman combat stance
      aimRigLimb(glb, 'leftUpLeg', 0.22, -0.92, 0.28, rate);
      aimRigLimb(glb, 'leftLeg', 0.18, -0.98, -0.05, rate);
      aimRigLimb(glb, 'rightUpLeg', -0.24, -0.92, -0.22, rate);
      aimRigLimb(glb, 'rightLeg', -0.18, -0.97, -0.12, rate);
    }

    // Priority 0: Iconic Opening Dyna Transformation Pose (right arm raised high to sky!)
    if (this.isTransforming || this.menuRisePose) {
      rotateRigBone(glb, 'spine1', -0.08, 0, 0, rate);
      rotateRigBone(glb, 'spine2', -0.06, 0, 0, rate);
      rotateRigBone(glb, 'head', -0.18, 0, 0, rate);
      // Right arm shoots straight up toward the sky (Flasher pose!)
      aimRigLimb(glb, 'rightArm', -0.12, 0.96, 0.24, rate);
      aimRigLimb(glb, 'rightForeArm', -0.06, 0.99, 0.12, rate);
      // Left arm braced heroically across chest
      aimRigLimb(glb, 'leftArm', 0.45, -0.58, 0.68, rate);
      aimRigLimb(glb, 'leftForeArm', -0.2, 0.55, 0.81, rate);
      return;
    }

    // Priority 1: Iconic Movie-Accurate Solgent Beam / Ultra Barrier Cross-Arm L-Pose!
    if (this.isFiringBeam || this.isShielding) {
      rotateRigBone(glb, 'spine1', 0.08, -0.18, 0, rate);
      rotateRigBone(glb, 'spine2', 0.06, -0.12, 0, rate);
      rotateRigBone(glb, 'head', -0.06, 0.24, 0, rate);

      // Right arm (local -X side): upper arm forward-inward, forearm straight VERTICAL UP!
      aimRigLimb(glb, 'rightArm', 0.26, -0.04, 0.96, rate);
      aimRigLimb(glb, 'rightForeArm', 0.06, 0.99, 0.10, rate);

      // Left arm (local +X side): upper arm forward-across, forearm HORIZONTAL touching right wrist!
      aimRigLimb(glb, 'leftArm', -0.32, -0.24, 0.91, rate);
      aimRigLimb(glb, 'leftForeArm', -0.97, 0.08, 0.22, rate);
      return;
    }

    // Priority 2: EXAGGERATED Heroic Punch Animation (big windup -> massive full-reach haymaker!)
    if (this.attackTimer > 0) {
      const p = 1 - this.attackTimer / this.attackDuration;
      // 0..0.24 windup (-1), 0.24..0.64 explosive punch (+1), 0.64..1.0 return (0)
      let phase = 0;
      if (p < 0.24) {
        phase = -(p / 0.24);
      } else if (p < 0.64) {
        const t = (p - 0.24) / 0.4;
        phase = -1 + 2 * Math.sin(Math.min(1, t * 1.45) * (Math.PI / 2));
      } else {
        phase = 1 - (p - 0.64) / 0.36;
      }

      const punchRate = Math.min(1, dt * 26);

      if (this.attackCombo === 2) {
        // HUGE LEFT HAYMAKER (local +X arm!)
        const twist = phase > 0 ? -0.68 * phase : 0.55 * (-phase);
        const lean = phase > 0 ? 0.32 * phase : -0.12 * (-phase);
        rotateRigBone(glb, 'spine1', lean * 0.6, twist * 0.6, 0.08 * phase, punchRate);
        rotateRigBone(glb, 'spine2', lean * 0.5, twist * 0.55, 0.08 * phase, punchRate);
        rotateRigBone(glb, 'head', -lean * 0.5, -twist * 0.7, 0, punchRate);

        if (phase < 0) {
          // Pull left arm WAY back to cock the punch!
          aimRigLimb(glb, 'leftArm', 0.72, -0.12, -0.68, punchRate);
          aimRigLimb(glb, 'leftForeArm', 0.25, 0.45, 0.85, punchRate);
        } else {
          // Explosive full-reach straight forward haymaker!
          aimRigLimb(glb, 'leftArm', -0.06, 0.14, 0.99, punchRate);
          aimRigLimb(glb, 'leftForeArm', -0.04, 0.12, 0.99, punchRate);
        }
        // Pull opposite right arm back tightly for heroic silhouette contrast
        aimRigLimb(glb, 'rightArm', -0.65, -0.52, -0.55, punchRate);
        aimRigLimb(glb, 'rightForeArm', -0.2, -0.1, 0.95, punchRate);
      } else if (this.attackCombo === 1) {
        // HUGE RIGHT CROSS PUNCH (local -X arm!)
        const twist = phase > 0 ? 0.68 * phase : -0.55 * (-phase);
        const lean = phase > 0 ? 0.32 * phase : -0.12 * (-phase);
        rotateRigBone(glb, 'spine1', lean * 0.6, twist * 0.6, -0.08 * phase, punchRate);
        rotateRigBone(glb, 'spine2', lean * 0.5, twist * 0.55, -0.08 * phase, punchRate);
        rotateRigBone(glb, 'head', -lean * 0.5, -twist * 0.7, 0, punchRate);

        if (phase < 0) {
          // Pull right arm WAY back!
          aimRigLimb(glb, 'rightArm', -0.72, -0.12, -0.68, punchRate);
          aimRigLimb(glb, 'rightForeArm', -0.25, 0.45, 0.85, punchRate);
        } else {
          // Massive full-reach right cross straight forward!
          aimRigLimb(glb, 'rightArm', 0.06, 0.14, 0.99, punchRate);
          aimRigLimb(glb, 'rightForeArm', 0.04, 0.12, 0.99, punchRate);
        }
        // Opposite left arm tucked back dramatically
        aimRigLimb(glb, 'leftArm', 0.65, -0.52, -0.55, punchRate);
        aimRigLimb(glb, 'leftForeArm', 0.2, -0.1, 0.95, punchRate);
      } else {
        // DOUBLE-ARM HEROIC ULTRA SMASH FINISHER!
        const lean = phase > 0 ? 0.38 * phase : -0.18 * (-phase);
        rotateRigBone(glb, 'spine1', lean * 0.6, 0, 0, punchRate);
        rotateRigBone(glb, 'spine2', lean * 0.5, 0, 0, punchRate);
        rotateRigBone(glb, 'head', -lean * 0.5, 0, 0, punchRate);
        if (phase < 0) {
          aimRigLimb(glb, 'leftArm', 0.6, 0.65, -0.45, punchRate);
          aimRigLimb(glb, 'leftForeArm', 0.3, 0.85, 0.42, punchRate);
          aimRigLimb(glb, 'rightArm', -0.6, 0.65, -0.45, punchRate);
          aimRigLimb(glb, 'rightForeArm', -0.3, 0.85, 0.42, punchRate);
        } else {
          aimRigLimb(glb, 'leftArm', -0.12, 0.12, 0.98, punchRate);
          aimRigLimb(glb, 'leftForeArm', -0.14, 0.10, 0.98, punchRate);
          aimRigLimb(glb, 'rightArm', 0.12, 0.12, 0.98, punchRate);
          aimRigLimb(glb, 'rightForeArm', 0.14, 0.10, 0.98, punchRate);
        }
      }
      return;
    }

    // Priority 3: Real-Time 1-to-1 3D Webcam Upper-Body Mirroring!
    if (this.motionPose && this.motionPose.leftUpperDir) {
      const mp = this.motionPose;
      const mRate = Math.min(1, dt * 15);
      rotateRigBone(glb, 'spine1', 0.06, 0, mp.torsoZ * 0.6, mRate);
      rotateRigBone(glb, 'spine2', 0.05, 0, mp.torsoZ * 0.6, mRate);
      rotateRigBone(glb, 'head', -0.04, mp.headY, -mp.torsoZ * 0.35, mRate);

      // Direct 3D vector aiming: Player's left arm -> Dyna's leftArm/leftForeArm; right -> right!
      aimRigLimb(glb, 'leftArm', mp.leftUpperDir.x, mp.leftUpperDir.y, mp.leftUpperDir.z, mRate);
      aimRigLimb(glb, 'leftForeArm', mp.leftLowerDir.x, mp.leftLowerDir.y, mp.leftLowerDir.z, mRate);
      aimRigLimb(glb, 'rightArm', mp.rightUpperDir.x, mp.rightUpperDir.y, mp.rightUpperDir.z, mRate);
      aimRigLimb(glb, 'rightForeArm', mp.rightLowerDir.x, mp.rightLowerDir.y, mp.rightLowerDir.z, mRate);
      return;
    }

    // Priority 4: Heroic Ultraman Dyna Idle Combat Guard Stance (no stiff T-pose!)
    rotateRigBone(glb, 'spine1', 0.08 + breathe * 0.02, -0.18, 0, rate);
    rotateRigBone(glb, 'spine2', 0.06, -0.12, 0, rate);
    rotateRigBone(glb, 'head', -0.08, 0.28, 0, rate);

    // Forward martial guard arms
    aimRigLimb(glb, 'leftArm', 0.38, -0.58, 0.72, rate);
    aimRigLimb(glb, 'leftForeArm', -0.18, 0.65, 0.74, rate);
    aimRigLimb(glb, 'rightArm', -0.42, -0.68, 0.60, rate);
    aimRigLimb(glb, 'rightForeArm', 0.16, 0.48, 0.86, rate);
  }

  // Snap Ultraman Dyna instantaneously into a cool hero pose for the 3D Photo Booth cutout!
  applyPhotoPose(poseId = 'solgent') {
    this.beamGroup.visible = false;
    this.shieldGroup.visible = false;
    this.transformGroup.visible = false;
    this.punchAura.visible = false;
    this.dashAura.material.opacity = 0;

    if (this.customGLB && this.customGLB.hasRig) {
      const glb = this.customGLB;
      glb.wrapper.position.y = 0;
      glb.wrapper.rotation.set(0, 0, 0);
      glb.wrapper.updateMatrixWorld(true);

      // Grounded heroic leg stance
      aimRigLimb(glb, 'leftUpLeg', 0.2, -0.94, 0.24, 1);
      aimRigLimb(glb, 'leftLeg', 0.15, -0.98, -0.05, 1);
      aimRigLimb(glb, 'rightUpLeg', -0.22, -0.94, -0.16, 1);
      aimRigLimb(glb, 'rightLeg', -0.15, -0.98, -0.08, 1);

      if (poseId === 'flasher') {
        // Pose 2: Iconic Dyna Sky-High Flasher Victory Fist!
        rotateRigBone(glb, 'spine1', -0.06, 0.14, 0.04, 1);
        rotateRigBone(glb, 'spine2', -0.05, 0.12, 0.04, 1);
        rotateRigBone(glb, 'head', -0.08, -0.18, 0, 1);
        aimRigLimb(glb, 'rightArm', -0.24, 0.88, 0.4, 1);
        aimRigLimb(glb, 'rightForeArm', -0.12, 0.96, 0.25, 1);
        aimRigLimb(glb, 'leftArm', 0.52, -0.78, 0.34, 1);
        aimRigLimb(glb, 'leftForeArm', -0.15, 0.36, 0.92, 1);
      } else if (poseId === 'hero') {
        // Pose 3: Cool Tokusatsu Hero Martial Guard (one arm forward-high, one hand braced low!)
        rotateRigBone(glb, 'spine1', 0.06, -0.26, 0.04, 1);
        rotateRigBone(glb, 'spine2', 0.05, -0.2, 0.04, 1);
        rotateRigBone(glb, 'head', -0.04, 0.36, 0, 1);
        aimRigLimb(glb, 'rightArm', -0.48, -0.18, 0.86, 1);
        aimRigLimb(glb, 'rightForeArm', 0.18, 0.62, 0.76, 1);
        aimRigLimb(glb, 'leftArm', 0.55, -0.78, 0.28, 1);
        aimRigLimb(glb, 'leftForeArm', -0.35, -0.45, 0.82, 1);
      } else {
        // Pose 1: Movie-Accurate Ultraman Dyna Solgent Beam L-Pose (clear cross right in front of chest!)
        rotateRigBone(glb, 'spine1', 0.05, -0.16, 0, 1);
        rotateRigBone(glb, 'spine2', 0.04, -0.1, 0, 1);
        rotateRigBone(glb, 'head', -0.04, 0.22, 0, 1);
        aimRigLimb(glb, 'rightArm', 0.22, -0.34, 0.91, 1);
        aimRigLimb(glb, 'rightForeArm', 0.06, 0.96, 0.27, 1);
        aimRigLimb(glb, 'leftArm', -0.36, -0.38, 0.85, 1);
        aimRigLimb(glb, 'leftForeArm', -0.96, 0.05, 0.28, 1);
      }
      glb.wrapper.updateMatrixWorld(true);
      return;
    }

    if (this.body) {
      this._updateProceduralMaterials(0);
      this.body.position.y = 0;
      if (poseId === 'flasher') {
        this.torso.rotation.set(-0.08, 0.15, 0);
        this.head.rotation.set(-0.1, -0.15, 0);
        this.rightArm.shoulder.rotation.set(-2.6, 0, -0.25);
        this.rightArm.elbow.rotation.set(-0.2, 0, 0);
        this.leftArm.shoulder.rotation.set(-0.6, 0.25, 0.45);
        this.leftArm.elbow.rotation.set(-1.3, 0, 0);
      } else if (poseId === 'hero') {
        this.torso.rotation.set(0.06, -0.2, 0);
        this.head.rotation.set(-0.04, 0.22, 0);
        this.rightArm.shoulder.rotation.set(-1.2, -0.15, -0.3);
        this.rightArm.elbow.rotation.set(-1.1, 0, 0);
        this.leftArm.shoulder.rotation.set(-0.9, 0.25, 0.42);
        this.leftArm.elbow.rotation.set(-1.05, 0, 0);
      } else {
        this.torso.rotation.set(0.06, -0.18, 0);
        this.head.rotation.set(-0.04, 0.18, 0);
        this.rightArm.shoulder.rotation.set(-1.48, 0.18, -0.18);
        this.rightArm.elbow.rotation.set(-1.48, 0, 0);
        this.leftArm.shoulder.rotation.set(-1.15, -0.68, 0.45);
        this.leftArm.elbow.rotation.set(-0.25, 0, 1.38);
      }
    }
  }

  _updateProceduralMaterials(time) {
    // Color Timer & Forehead Crystal glow
    const isCritical = this.hp / this.maxHp < 0.35;
    if (isCritical) {
      const blink = Math.sin(time * 12) > 0;
      this.colorTimerMat.color.setHex(0xff3347);
      this.colorTimerMat.emissive.setHex(0xff1128);
      this.colorTimerMat.emissiveIntensity = blink ? 3.8 : 0.4;
      this.colorTimerLight.color.setHex(0xff2238);
      this.colorTimerLight.intensity = blink ? 3.4 : 0.3;
    } else {
      this.colorTimerMat.color.setHex(0x6ef6ff);
      this.colorTimerMat.emissive.setHex(0x00d8ff);
      this.colorTimerMat.emissiveIntensity = 2.6 + Math.sin(time * 4) * 0.35;
      this.colorTimerLight.color.setHex(0x28e4ff);
      this.colorTimerLight.intensity = 2.0;
    }

    this.foreheadCrystalMat.emissiveIntensity = this.isFiringBeam
      ? 4.6 + Math.sin(time * 24) * 0.8
      : 2.6 + Math.sin(time * 3.5) * 0.3;

    const flashHex = this.hurtTimer > 0 ? 0x551010 : 0x000000;
    for (const mat of this.hurtFlashMats) {
      mat.emissive.setHex(flashHex);
    }
  }

  animate(time, dt, horizontalSpeed) {
    if (this.dashCooldown > 0) this.dashCooldown -= dt;
    if (this.invulnTimer > 0) this.invulnTimer -= dt;
    if (this.hurtTimer > 0) this.hurtTimer -= dt;
    if (this.comboResetTimer > 0) this.comboResetTimer -= dt;

    this.dashAura.material.opacity =
      this.dashTimer > 0 ? 0.55 : Math.max(0, this.dashAura.material.opacity - dt * 4);

    // Transformation golden pillar visual
    this.transformGroup.visible = this.isTransforming;
    if (this.isTransforming) {
      const p = Math.max(0.15, this.transformProgress);
      this.transformCore.scale.set(0.6 + p * 0.85, 1, 0.6 + p * 0.85);
      this.transformCore.material.opacity = 0.22 + p * 0.52;
      this.transformRing.position.y = ((time * 9) % 10) + 0.4;
      this.transformRing.scale.setScalar(0.85 + p * 0.65);
    }

    this.shieldGroup.visible = this.isShielding;
    if (this.isShielding) {
      this.shieldGroup.rotation.z = time * 1.4;
      this.shieldInner.rotation.z = -time * 2.8;
      this.shieldDisk.material.opacity = 0.28 + Math.sin(time * 14) * 0.08;
      this.shieldGroup.scale.setScalar(0.96 + Math.sin(time * 12) * 0.04);
    }

    this.beamCharge = THREE.MathUtils.lerp(
      this.beamCharge,
      this.isFiringBeam ? 1 : 0,
      Math.min(1, dt * 14)
    );

    if (this.customGLB) {
      this._animateCustomGLB(time, dt);
    } else if (this.body) {
      this._updateProceduralMaterials(time);
      const lerpRate = Math.min(1, dt * 16);
      const lerpRot = (obj, x, y, z) => {
        obj.rotation.x = THREE.MathUtils.lerp(obj.rotation.x, x, lerpRate);
        obj.rotation.y = THREE.MathUtils.lerp(obj.rotation.y, y, lerpRate);
        obj.rotation.z = THREE.MathUtils.lerp(obj.rotation.z, z, lerpRate);
      };

      const fingerCurl = this.isFiringBeam ? 0.05 : 1.15;
      this.rightArm.fingers.rotation.x = THREE.MathUtils.lerp(this.rightArm.fingers.rotation.x, fingerCurl, lerpRate);
      this.leftArm.fingers.rotation.x = THREE.MathUtils.lerp(this.leftArm.fingers.rotation.x, fingerCurl, lerpRate);

      // Priority 1: Solgent Beam / Ultra Barrier Cross-Arm L-Pose
      if (this.isFiringBeam || this.isShielding) {
        this.body.position.y = THREE.MathUtils.lerp(this.body.position.y, -0.18, lerpRate);
        lerpRot(this.torso, 0.08, -0.18, 0);
        lerpRot(this.head, -0.05, 0.18, 0);

        lerpRot(this.rightArm.shoulder, -1.48, 0.18, -0.18);
        lerpRot(this.rightArm.elbow, -1.48, 0, 0);

        lerpRot(this.leftArm.shoulder, -1.15, -0.68, 0.45);
        lerpRot(this.leftArm.elbow, -0.25, 0, 1.38);

        lerpRot(this.leftLeg.hip, -0.24, 0, 0.18);
        lerpRot(this.leftLeg.knee, 0.34, 0, 0);
        lerpRot(this.rightLeg.hip, 0.28, 0, -0.16);
        lerpRot(this.rightLeg.knee, 0.25, 0, 0);
      }
      // Priority 2: Exaggerated heroic melee combo animation
      else if (this.attackTimer > 0) {
        const progress = 1 - this.attackTimer / this.attackDuration;
        const swing = Math.sin(progress * Math.PI);
        const wind = progress < 0.25 ? -(progress / 0.25) : swing;

        if (this.attackCombo === 1) {
          lerpRot(this.torso, 0.34 * wind, 0.92 * wind, 0);
          lerpRot(this.leftArm.shoulder, -1.95 * wind, 0.25, 0.3);
          lerpRot(this.leftArm.elbow, progress < 0.25 ? -1.4 : -0.08, 0, 0);
          lerpRot(this.rightArm.shoulder, 0.85, 0, -0.45);
          lerpRot(this.rightArm.elbow, -1.3, 0, 0);
        } else if (this.attackCombo === 2) {
          lerpRot(this.torso, 0.34 * wind, -0.92 * wind, 0);
          lerpRot(this.rightArm.shoulder, -1.95 * wind, -0.25, -0.3);
          lerpRot(this.rightArm.elbow, progress < 0.25 ? -1.4 : -0.08, 0, 0);
          lerpRot(this.leftArm.shoulder, 0.85, 0, 0.45);
          lerpRot(this.leftArm.elbow, -1.3, 0, 0);
        } else {
          lerpRot(this.torso, 0.38 * wind, 0, 0);
          lerpRot(this.leftArm.shoulder, -1.85 * wind, -0.2, 0.35);
          lerpRot(this.rightArm.shoulder, -1.85 * wind, 0.2, -0.35);
          lerpRot(this.leftArm.elbow, -0.15, 0, 0);
          lerpRot(this.rightArm.elbow, -0.15, 0, 0);
        }
        lerpRot(this.head, -0.15, 0, 0);
      }
      // Priority 3: Airborne / Jump
      else if (!this.onGround) {
        this.body.position.y = THREE.MathUtils.lerp(this.body.position.y, 0.1, lerpRate);
        lerpRot(this.torso, 0.18, 0, 0);
        lerpRot(this.head, -0.1, 0, 0);
        lerpRot(this.leftArm.shoulder, -0.85, 0, 0.55);
        lerpRot(this.leftArm.elbow, -0.85, 0, 0);
        lerpRot(this.rightArm.shoulder, -0.85, 0, -0.55);
        lerpRot(this.rightArm.elbow, -0.85, 0, 0);
        lerpRot(this.leftLeg.hip, -0.55, 0, 0.1);
        lerpRot(this.leftLeg.knee, 0.85, 0, 0);
        lerpRot(this.rightLeg.hip, 0.3, 0, -0.1);
        lerpRot(this.rightLeg.knee, 0.4, 0, 0);
      }
      // Priority 4: Running
      else if (horizontalSpeed > 0.8) {
        const stride = Math.sin(time * 11.5);
        const bob = Math.abs(Math.cos(time * 11.5)) * 0.22;
        this.body.position.y = THREE.MathUtils.lerp(this.body.position.y, bob, lerpRate);
        lerpRot(this.torso, 0.22, stride * 0.12, 0);
        lerpRot(this.head, -0.14, 0, 0);

        lerpRot(this.leftLeg.hip, stride * 0.78, 0, 0.05);
        lerpRot(this.leftLeg.knee, Math.max(0, -stride * 0.85) + 0.15, 0, 0);
        lerpRot(this.rightLeg.hip, -stride * 0.78, 0, -0.05);
        lerpRot(this.rightLeg.knee, Math.max(0, stride * 0.85) + 0.15, 0, 0);

        lerpRot(this.leftArm.shoulder, -stride * 0.65, 0, 0.16);
        lerpRot(this.leftArm.elbow, -0.85, 0, 0);
        lerpRot(this.rightArm.shoulder, stride * 0.65, 0, -0.16);
        lerpRot(this.rightArm.elbow, -0.85, 0, 0);
      }
      // Priority 5: Classic Ultraman Dyna Heroic Combat Stance
      else {
        const breathe = Math.sin(time * 3.0);
        this.body.position.y = THREE.MathUtils.lerp(this.body.position.y, -0.1 + breathe * 0.05, lerpRate);
        lerpRot(this.torso, 0.12 + breathe * 0.02, -0.24, 0);
        lerpRot(this.head, -0.08, 0.24, 0);

        lerpRot(this.leftArm.shoulder, -1.02, 0.28, 0.34);
        lerpRot(this.leftArm.elbow, -1.12, 0, 0);
        lerpRot(this.rightArm.shoulder, -0.68, -0.22, -0.38);
        lerpRot(this.rightArm.elbow, -1.22, 0, 0);

        lerpRot(this.leftLeg.hip, -0.22, 0, 0.14);
        lerpRot(this.leftLeg.knee, 0.32, 0, 0);
        lerpRot(this.rightLeg.hip, 0.22, 0, -0.14);
        lerpRot(this.rightLeg.knee, 0.25, 0, 0);
      }

      // Real-time webcam upper-body pose mirroring
      if (this.motionPose && !this.isFiringBeam && !this.isShielding && this.attackTimer <= 0) {
        const mp = this.motionPose;
        const mirrorRate = Math.min(1, dt * 14);
        const lerpMirror = (obj, x, y, z) => {
          obj.rotation.x = THREE.MathUtils.lerp(obj.rotation.x, x, mirrorRate);
          obj.rotation.y = THREE.MathUtils.lerp(obj.rotation.y, y, mirrorRate);
          obj.rotation.z = THREE.MathUtils.lerp(obj.rotation.z, z, mirrorRate);
        };

        lerpMirror(this.torso, horizontalSpeed > 0.8 ? 0.16 : 0.08, 0, mp.torsoZ);
        lerpMirror(this.head, -0.05, mp.headY, -mp.torsoZ * 0.4);

        lerpMirror(
          this.rightArm.shoulder,
          mp.localPosXArm.shoulderX,
          mp.localPosXArm.shoulderY,
          mp.localPosXArm.shoulderZ
        );
        lerpMirror(this.rightArm.elbow, mp.localPosXArm.elbowX, 0, mp.localPosXArm.elbowZ);

        lerpMirror(
          this.leftArm.shoulder,
          mp.localNegXArm.shoulderX,
          mp.localNegXArm.shoulderY,
          mp.localNegXArm.shoulderZ
        );
        lerpMirror(this.leftArm.elbow, mp.localNegXArm.elbowX, 0, mp.localNegXArm.elbowZ);
      }
    }

    // Update Glowing Punch Fist Aura during active strike phase
    if (this.attackTimer > 0) {
      const p = 1 - this.attackTimer / this.attackDuration;
      const showAura = p >= 0.2 && p <= 0.78;
      this.punchAura.visible = showAura;
      if (showAura) {
        this.getPunchOriginWorld(this.punchAura.position);
        const pulse = 0.85 + Math.sin(p * Math.PI) * 0.65;
        this.punchAura.scale.setScalar(pulse);
        this.punchAura.rotation.z = time * 14;
        this.punchAura.rotation.y = this.facingYaw;
      }
    } else {
      this.punchAura.visible = false;
    }

    const forward = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
    const right = new THREE.Vector3(Math.cos(this.facingYaw), 0, -Math.sin(this.facingYaw));
    if (this.customGLB && this.customGLB.hasRig && this.customGLB.rig.rightHand) {
      this.customGLB.rig.rightHand.updateMatrixWorld(true);
      this.customGLB.rig.rightHand.getWorldPosition(this.beamOriginWorld);
      this.beamOriginWorld.addScaledVector(forward, 0.45);
    } else {
      this.beamOriginWorld
        .copy(this.position)
        .add(new THREE.Vector3(0, 5.25, 0))
        .addScaledVector(forward, 1.65)
        .addScaledVector(right, 0.24);
    }
    this.beamDirWorld.copy(forward);
  }
}
