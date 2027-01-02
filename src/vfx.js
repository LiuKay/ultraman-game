import * as THREE from 'three';

export class VFXManager {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.shockwaves = [];
    this.fireballs = [];
    this.explosions = [];
    this.punchWaves = [];
    this.healRings = [];
    this.boulders = [];
    this.oscillatoryWaves = [];

    // Shared geometries & materials
    this.sparkGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
    this.sphereGeo = new THREE.SphereGeometry(1, 14, 12);
    this.ringGeo = new THREE.RingGeometry(0.75, 1.0, 40);
    this.boulderGeo = new THREE.DodecahedronGeometry(1.55, 0);
    this.boulderReticleGeo = new THREE.RingGeometry(1.95, 2.3, 28);
    this.oscOuterGeo = new THREE.TorusGeometry(1.75, 0.24, 10, 32);
    this.oscInnerGeo = new THREE.TorusGeometry(1.12, 0.16, 8, 28);
    this.oscReticleGeo = new THREE.RingGeometry(2.15, 2.45, 28);

    this.oscOuterMat = new THREE.MeshBasicMaterial({
      color: 0xff8c1a,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.oscInnerMat = new THREE.MeshBasicMaterial({
      color: 0xfff3a8,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.oscCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffe466,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.slashSmallMat = new THREE.MeshBasicMaterial({
      color: 0xffb800,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
    });
    this.slashSmallGlowMat = new THREE.MeshBasicMaterial({
      color: 0xfff078,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.slashBigMat = new THREE.MeshBasicMaterial({
      color: 0x00d9ff,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
    });
    this.slashBigGlowMat = new THREE.MeshBasicMaterial({
      color: 0x6ef6ff,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.slashCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
    });

    this.fireballCoreMat = new THREE.MeshBasicMaterial({ color: 0xfff0b3 });
    this.fireballOuterMat = new THREE.MeshBasicMaterial({
      color: 0xff4d12,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.boulderMat = new THREE.MeshStandardMaterial({
      color: 0x5c4c45,
      emissive: 0xff4e14,
      emissiveIntensity: 0.45,
      roughness: 0.85,
      metalness: 0.15,
    });
    this.reticleMat = new THREE.MeshBasicMaterial({
      color: 0xffe048,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.heroSlashColors = {
      small: 0xffb800,
      smallGlow: 0xfff078,
      big: 0x00d9ff,
      bigGlow: 0x6ef6ff,
    };
    this.kaijuVfxTheme = {
      beamCore: 0xfff3c4,
      beamColor: 0xff4e14,
      boulderColor: 0x5c4c45,
      boulderEmissive: 0xff4e14,
    };

    this._buildBeamClashRig();
    this._buildEyeLaserRig();
  }

  setHeroTheme(heroConfig) {
    if (!heroConfig) return;
    if (heroConfig.slashColors) {
      this.heroSlashColors = { ...heroConfig.slashColors };
      this.slashSmallMat.color.setHex(this.heroSlashColors.small);
      this.slashSmallGlowMat.color.setHex(this.heroSlashColors.smallGlow);
      this.slashBigMat.color.setHex(this.heroSlashColors.big);
      this.slashBigGlowMat.color.setHex(this.heroSlashColors.bigGlow);
    }
    if (heroConfig.beamColors) {
      this.clashOrbOuter.material.color.setHex(heroConfig.beamColors.sheath);
      this.clashRingA.material.color.setHex(heroConfig.beamColors.flare);
    }
  }

  setKaijuTheme(kaijuConfig) {
    if (!kaijuConfig) return;
    this.kaijuVfxTheme = {
      beamCore: kaijuConfig.beamCore ?? 0xfff3c4,
      beamColor: kaijuConfig.beamColor ?? 0xff4e14,
      boulderColor: kaijuConfig.boulderColor ?? 0x5c4c45,
      boulderEmissive: kaijuConfig.boulderEmissive ?? 0xff4e14,
    };
    this.kaijuBeamCore.material.color.setHex(this.kaijuVfxTheme.beamCore);
    this.kaijuBeamSheath.material.color.setHex(this.kaijuVfxTheme.beamColor);
    this.clashRingB.material.color.setHex(this.kaijuVfxTheme.beamColor);
    this.fireballCoreMat.color.setHex(this.kaijuVfxTheme.beamCore);
    this.fireballOuterMat.color.setHex(this.kaijuVfxTheme.beamColor);
    this.boulderMat.color.setHex(this.kaijuVfxTheme.boulderColor);
    this.boulderMat.emissive.setHex(this.kaijuVfxTheme.boulderEmissive);
  }

  _buildBeamClashRig() {
    // Kaiju counter-beam (fiery orange-red magma ray) + central clash orb!
    this.clashGroup = new THREE.Group();
    this.clashGroup.visible = false;

    const kCoreGeo = new THREE.CylinderGeometry(0.26, 0.26, 1, 14, 1, true);
    kCoreGeo.rotateX(Math.PI / 2);
    kCoreGeo.translate(0, 0, 0.5);

    this.kaijuBeamGroup = new THREE.Group();
    this.kaijuBeamCore = new THREE.Mesh(
      kCoreGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfff3c4,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const kSheathGeo = new THREE.CylinderGeometry(0.68, 0.52, 1, 16, 1, true);
    kSheathGeo.rotateX(Math.PI / 2);
    kSheathGeo.translate(0, 0, 0.5);
    this.kaijuBeamSheath = new THREE.Mesh(
      kSheathGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff4e14,
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.kaijuBeamGroup.add(this.kaijuBeamCore);
    this.kaijuBeamGroup.add(this.kaijuBeamSheath);
    this.clashGroup.add(this.kaijuBeamGroup);

    // Blazing central clash sphere where Ultraman's cyan beam meets Kaiju's magma beam!
    this.clashOrbGroup = new THREE.Group();
    this.clashOrbCore = new THREE.Mesh(
      this.sphereGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.98,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.clashOrbOuter = new THREE.Mesh(
      this.sphereGeo,
      new THREE.MeshBasicMaterial({
        color: 0x56f0ff,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.clashRingA = new THREE.Mesh(
      new THREE.TorusGeometry(2.1, 0.16, 8, 28),
      new THREE.MeshBasicMaterial({
        color: 0x4df4ff,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.clashRingB = new THREE.Mesh(
      new THREE.TorusGeometry(2.3, 0.16, 8, 28),
      new THREE.MeshBasicMaterial({
        color: 0xff7b28,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.clashLight = new THREE.PointLight(0xffffff, 10, 32);
    this.clashOrbGroup.add(
      this.clashOrbCore,
      this.clashOrbOuter,
      this.clashRingA,
      this.clashRingB,
      this.clashLight
    );
    this.clashGroup.add(this.clashOrbGroup);

    this.scene.add(this.clashGroup);
  }

  // Dedicated Five King Left-Hand Giant Gan-Q Eye Laser Beam (crackling violet-cyan beam + spinning hypnosis rings!)
  _buildEyeLaserRig() {
    this.eyeLaserGroup = new THREE.Group();
    this.eyeLaserGroup.visible = false;

    const coreGeo = new THREE.CylinderGeometry(0.18, 0.24, 1, 14, 1, true);
    coreGeo.rotateX(Math.PI / 2);
    coreGeo.translate(0, 0, 0.5);

    this.eyeLaserCore = new THREE.Mesh(
      coreGeo,
      new THREE.MeshBasicMaterial({
        color: 0xe2ffff,
        transparent: true,
        opacity: 0.98,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.eyeLaserGroup.add(this.eyeLaserCore);

    const sheathGeo = new THREE.CylinderGeometry(0.56, 0.44, 1, 16, 1, true);
    sheathGeo.rotateX(Math.PI / 2);
    sheathGeo.translate(0, 0, 0.5);
    this.eyeLaserSheath = new THREE.Mesh(
      sheathGeo,
      new THREE.MeshBasicMaterial({
        color: 0xb538ff,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.eyeLaserGroup.add(this.eyeLaserSheath);

    const auraGeo = new THREE.CylinderGeometry(0.95, 0.74, 1, 16, 1, true);
    auraGeo.rotateX(Math.PI / 2);
    auraGeo.translate(0, 0, 0.5);
    this.eyeLaserAura = new THREE.Mesh(
      auraGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff2ec4,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.eyeLaserGroup.add(this.eyeLaserAura);

    this.eyeLaserMuzzle = new THREE.Mesh(
      this.sphereGeo,
      new THREE.MeshBasicMaterial({
        color: 0x70f8ff,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.eyeLaserGroup.add(this.eyeLaserMuzzle);

    this.eyeLaserImpact = new THREE.Mesh(
      this.sphereGeo,
      new THREE.MeshBasicMaterial({
        color: 0xd866ff,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.eyeLaserGroup.add(this.eyeLaserImpact);

    this.eyeLaserRings = [];
    const eRingGeo = new THREE.TorusGeometry(0.82, 0.09, 8, 26);
    for (let i = 0; i < 5; i++) {
      const ring = new THREE.Mesh(
        eRingGeo,
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0x56f0ff : 0xe056ff,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      this.eyeLaserGroup.add(ring);
      this.eyeLaserRings.push(ring);
    }

    this.eyeLaserLight = new THREE.PointLight(0xc04dff, 0, 28);
    this.eyeLaserGroup.add(this.eyeLaserLight);
    this.scene.add(this.eyeLaserGroup);
  }

  updateEyeLaser(active, origin, targetPos, time) {
    if (!this.eyeLaserGroup) return;
    this.eyeLaserGroup.visible = Boolean(active);
    if (!active) {
      this.eyeLaserLight.intensity = 0;
      return;
    }
    const len = Math.max(0.8, origin.distanceTo(targetPos));
    this.eyeLaserGroup.position.copy(origin);
    this.eyeLaserGroup.lookAt(targetPos);

    const pulse = 1 + Math.sin(time * 62) * 0.16;
    this.eyeLaserCore.scale.set(pulse, pulse, len);
    this.eyeLaserSheath.scale.set(1.06 + Math.cos(time * 46) * 0.18, 1.06 + Math.cos(time * 46) * 0.18, len);
    this.eyeLaserAura.scale.set(1.22, 1.22, len);

    this.eyeLaserMuzzle.scale.setScalar(0.95 + Math.sin(time * 40) * 0.22);
    this.eyeLaserImpact.position.set(0, 0, len);
    this.eyeLaserImpact.scale.setScalar(1.15 + Math.cos(time * 48) * 0.26);

    this.eyeLaserLight.position.set(0, 0, len * 0.5);
    this.eyeLaserLight.intensity = 8.5;

    const count = this.eyeLaserRings.length;
    for (let i = 0; i < count; i++) {
      const t = (time * 3.8 + i / count) % 1;
      const ring = this.eyeLaserRings[i];
      ring.position.set(0, 0, t * len);
      const s = 0.72 + Math.sin(t * Math.PI) * 0.65;
      ring.scale.setScalar(s);
      ring.rotation.z = -time * 11 + i;
      ring.material.opacity = (1 - Math.abs(t - 0.5) * 1.35) * 0.92;
    }
  }

  updateBeamClash(active, kaijuMouthPos, clashPoint, time) {
    this.clashGroup.visible = active;
    if (!active) return;

    const len = Math.max(0.5, kaijuMouthPos.distanceTo(clashPoint));
    this.kaijuBeamGroup.position.copy(kaijuMouthPos);
    this.kaijuBeamGroup.lookAt(clashPoint);
    const pulse = 1 + Math.sin(time * 52) * 0.15;
    this.kaijuBeamCore.scale.set(pulse, pulse, len);
    this.kaijuBeamSheath.scale.set(1.1 + Math.cos(time * 38) * 0.16, 1.1 + Math.cos(time * 38) * 0.16, len);

    this.clashOrbGroup.position.copy(clashPoint);
    const orbScale = 1.45 + Math.sin(time * 42) * 0.25;
    this.clashOrbCore.scale.setScalar(orbScale * 0.72);
    this.clashOrbOuter.scale.setScalar(orbScale * 1.38);
    this.clashRingA.rotation.set(time * 7, time * 5, 0);
    this.clashRingB.rotation.set(-time * 6, 0, time * 8);
  }

  clear() {
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      p.mesh.material.dispose();
    }
    for (const s of this.shockwaves) {
      this.scene.remove(s.mesh);
      s.mesh.material.dispose();
    }
    for (const f of this.fireballs) this.scene.remove(f.group);
    for (const e of this.explosions) {
      this.scene.remove(e.mesh);
      e.mesh.material.dispose();
    }
    for (const pw of this.punchWaves) this.scene.remove(pw.group);
    for (const hr of this.healRings) {
      this.scene.remove(hr.mesh);
      hr.mesh.material.dispose();
    }
    for (const b of this.boulders) this.scene.remove(b.group);
    for (const ow of this.oscillatoryWaves) this.scene.remove(ow.group);
    this.particles.length = 0;
    this.shockwaves.length = 0;
    this.fireballs.length = 0;
    this.explosions.length = 0;
    this.punchWaves.length = 0;
    this.healRings.length = 0;
    this.boulders.length = 0;
    this.oscillatoryWaves.length = 0;
    this.clashGroup.visible = false;
    if (this.eyeLaserGroup) {
      this.eyeLaserGroup.visible = false;
      this.eyeLaserLight.intensity = 0;
    }
  }

  spawnSparks(origin, colorHex, count = 14, speed = 16) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.copy(origin);
      const scale = 0.65 + Math.random() * 1.15;
      mesh.scale.setScalar(scale);

      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.35 + 0.25,
        (Math.random() - 0.5) * 2
      )
        .normalize()
        .multiplyScalar(speed * (0.45 + Math.random() * 0.75));

      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel,
        life: 0.32 + Math.random() * 0.36,
        maxLife: 0.68,
        gravity: 22,
      });
    }
  }

  spawnExplosion(origin, scale = 2.6, colorHex = 0xff6a1a) {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.sphereGeo, mat);
    mesh.position.copy(origin);
    mesh.scale.setScalar(0.4);
    this.scene.add(mesh);
    this.explosions.push({
      mesh,
      targetScale: scale,
      life: 0.52,
      maxLife: 0.52,
    });

    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xfff5d6,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flash = new THREE.Mesh(this.sphereGeo, flashMat);
    flash.position.copy(origin);
    flash.scale.setScalar(0.3);
    this.scene.add(flash);
    this.explosions.push({
      mesh: flash,
      targetScale: scale * 0.62,
      life: 0.26,
      maxLife: 0.26,
    });

    this.spawnSparks(origin, colorHex, Math.round(scale * 7), 18 + scale * 3);
  }

  spawnShockwave(origin, maxRadius = 24, speed = 12, colorHex = 0xff6a1a, hazardous = true) {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(origin.x, 0.28, origin.z);
    mesh.scale.setScalar(1.5);
    this.scene.add(mesh);

    this.shockwaves.push({
      mesh,
      origin: new THREE.Vector3(origin.x, 0, origin.z),
      radius: 1.5,
      maxRadius,
      speed,
      hazardous,
      hitPlayer: false,
      dodgedAwarded: false,
    });
  }

  spawnFireball(origin, direction, speed = 13) {
    const group = new THREE.Group();
    group.position.copy(origin);

    const core = new THREE.Mesh(this.sphereGeo, this.fireballCoreMat);
    core.scale.setScalar(0.62);
    group.add(core);

    const outer = new THREE.Mesh(this.sphereGeo, this.fireballOuterMat);
    outer.scale.setScalar(1.08);
    group.add(outer);

    const light = new THREE.PointLight(this.kaijuVfxTheme.beamColor, 3.5, 14);
    group.add(light);

    this.scene.add(group);
    this.fireballs.push({
      group,
      vel: direction.clone().normalize().multiplyScalar(speed),
      life: 4.0,
      radius: 1.15,
      trailAccum: 0,
    });
  }

  // Interactive Arcade Thrown Boulder / Debris Chunk (with bright spinning target reticle!)
  spawnThrownBoulder(origin, targetPos, speed = 9.5) {
    const group = new THREE.Group();
    group.position.copy(origin);

    const rock = new THREE.Mesh(this.boulderGeo, this.boulderMat);
    rock.castShadow = true;
    group.add(rock);

    // Bright rotating golden target crosshair ring so kids instantly know to SMASH IT!
    const reticle = new THREE.Mesh(this.boulderReticleGeo, this.reticleMat);
    group.add(reticle);

    const dir = new THREE.Vector3().subVectors(targetPos, origin).normalize();

    this.scene.add(group);
    this.boulders.push({
      group,
      rock,
      reticle,
      vel: dir.multiplyScalar(speed),
      hp: 1, // Single energetic punch wave shatters it in spectacular style!
      life: 4.5,
      radius: 2.1,
    });
  }

  // Gomora Signature Skill: Giant Golden-Orange Super Oscillatory Wave Rings fired from nasal horn!
  spawnOscillatoryWave(origin, targetPos, speed = 10.6) {
    const group = new THREE.Group();
    group.position.copy(origin);
    group.lookAt(targetPos);

    const outerRing = new THREE.Mesh(this.oscOuterGeo, this.oscOuterMat);
    const innerRing = new THREE.Mesh(this.oscInnerGeo, this.oscInnerMat);
    const core = new THREE.Mesh(this.sphereGeo, this.oscCoreMat);
    core.scale.setScalar(0.55);
    const reticle = new THREE.Mesh(this.oscReticleGeo, this.reticleMat);
    const light = new THREE.PointLight(0xffa424, 4.5, 16);
    group.add(outerRing, innerRing, core, reticle, light);

    const dir = new THREE.Vector3().subVectors(targetPos, origin).normalize();
    this.scene.add(group);
    this.oscillatoryWaves.push({
      group,
      outerRing,
      innerRing,
      reticle,
      vel: dir.multiplyScalar(speed),
      life: 4.5,
      radius: 2.25,
      trailAccum: 0,
    });
  }

  // Sculpt a razor-sharp curved crescent energy blade (月牙弯刀 / 手刀光波) geometry pointing forward (+Z)
  _createCrescentBladeGeo(radius, thickness, depth) {
    const shape = new THREE.Shape();
    const outerSpan = Math.PI * 0.78;
    const steps = 24;

    // Outer leading edge arc (curving forward in +Y of 2D shape -> rotated to +Z in 3D!)
    for (let i = 0; i <= steps; i++) {
      const a = -outerSpan * 0.5 + (outerSpan * i) / steps;
      const x = Math.sin(a) * radius;
      const y = Math.cos(a) * radius;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }

    // Inner trailing concave arc tapering smoothly into sharp crescent tips!
    const innerR = radius * 0.94;
    const innerOffset = thickness;
    for (let i = steps; i >= 0; i--) {
      const a = -outerSpan * 0.5 + (outerSpan * i) / steps;
      const t = Math.sin((i / steps) * Math.PI); // 0 at tips, 1 at center
      const x = Math.sin(a) * (radius - (radius - innerR) * t);
      const y = Math.cos(a) * radius - innerOffset * Math.pow(t, 0.85);
      shape.lineTo(x, y);
    }
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: depth * 0.35,
      bevelSize: thickness * 0.08,
      bevelSegments: 2,
      curveSegments: 16,
    });
    // Center along Z thickness and rotate so crescent curves forward along +Z (facing target)
    geo.translate(0, -radius * 0.55, -depth * 0.5);
    geo.rotateX(Math.PI / 2);
    return geo;
  }

  // Heroic Ultraman Crescent Hand-Blade Energy Slash (弯刀型手刀光波!)
  spawnPunchWave(origin, targetPos, isBig = false, onHitKaiju = null, onSmashBoulder = null, handSide = 'right') {
    const group = new THREE.Group();
    group.position.copy(origin);

    const dir = new THREE.Vector3().subVectors(targetPos, origin).normalize();
    group.lookAt(targetPos);

    if (!this._crescentSmallGeo) {
      this._crescentSmallGeo = this._createCrescentBladeGeo(2.05, 0.68, 0.14);
      this._crescentSmallCoreGeo = this._createCrescentBladeGeo(2.0, 0.32, 0.2);
      this._crescentBigGeo = this._createCrescentBladeGeo(2.75, 0.88, 0.18);
      this._crescentBigCoreGeo = this._createCrescentBladeGeo(2.7, 0.42, 0.24);
    }

    const buildSlashBlade = (rollAngle, big) => {
      const bladeWrap = new THREE.Group();
      bladeWrap.rotation.z = rollAngle;

      // High-contrast solid luminous outer crescent (pops clearly against bright daytime blue sky!)
      const mainBlade = new THREE.Mesh(
        big ? this._crescentBigGeo : this._crescentSmallGeo,
        big ? this.slashBigMat : this.slashSmallMat
      );
      bladeWrap.add(mainBlade);

      // Razor-white inner cutting edge
      const coreBlade = new THREE.Mesh(
        big ? this._crescentBigCoreGeo : this._crescentSmallCoreGeo,
        this.slashCoreMat
      );
      coreBlade.position.z = 0.08;
      bladeWrap.add(coreBlade);

      // Soft additive luminous aura halo wrapping the crescent blade
      const auraBlade = new THREE.Mesh(
        big ? this._crescentBigGeo : this._crescentSmallGeo,
        big ? this.slashBigGlowMat : this.slashSmallGlowMat
      );
      auraBlade.scale.set(1.16, 1.35, 1.12);
      bladeWrap.add(auraBlade);

      return bladeWrap;
    };

    if (isBig) {
      // Twin crossed Ultra Crescent X-Slash for heavy 3rd combo!
      group.add(buildSlashBlade(0.46, true));
      group.add(buildSlashBlade(-0.46, true));
    } else {
      // Dynamic diagonal karate hand-blade slash tilted by left/right hand!
      const tilt = handSide === 'left' ? 0.38 : -0.38;
      group.add(buildSlashBlade(tilt, false));
    }

    this.scene.add(group);
    this.punchWaves.push({
      group,
      vel: dir.multiplyScalar(isBig ? 29 : 27),
      targetPos: targetPos.clone(),
      life: 1.15,
      trailAccum: 0,
      isBig,
      onHitKaiju,
      onSmashBoulder,
    });
  }

  // Rising emerald-gold healing aura ring around Kaiju during regeneration
  spawnHealRing(origin, big = false) {
    const mat = new THREE.MeshBasicMaterial({
      color: big ? 0x36ff88 : 0x7eff9e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: big ? 0.85 : 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(origin.x, 0.5, origin.z);
    mesh.scale.setScalar(big ? 4.4 : 3.4);
    this.scene.add(mesh);

    this.healRings.push({
      mesh,
      life: 1.0,
      maxLife: 1.0,
      speedY: big ? 8.5 : 6.0,
    });
  }

  update(dt, ultraman, callbacks = {}) {
    const { onPlayerHitByHazard, onShockwaveDodged, onFireballSmashed, onOscillatorySmashed } = callbacks;

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.mesh.position.y < 0.12) {
        p.mesh.position.y = 0.12;
        p.vel.y *= -0.35;
      }
      p.mesh.rotation.x += dt * 7;
      p.mesh.rotation.y += dt * 5;
      p.mesh.material.opacity = Math.max(0, p.life / p.maxLife);
    }

    // Update explosions
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const e = this.explosions[i];
      e.life -= dt;
      if (e.life <= 0) {
        this.scene.remove(e.mesh);
        e.mesh.material.dispose();
        this.explosions.splice(i, 1);
        continue;
      }
      const progress = 1 - e.life / e.maxLife;
      const easeOut = 1 - Math.pow(1 - progress, 3);
      e.mesh.scale.setScalar(0.4 + easeOut * e.targetScale);
      e.mesh.material.opacity = Math.max(0, (1 - progress) * 0.92);
    }

    // Update expanding shockwaves (with jump-dodge reward detection!)
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      const prevRadius = s.radius;
      s.radius += s.speed * dt;
      if (s.radius >= s.maxRadius) {
        this.scene.remove(s.mesh);
        s.mesh.material.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      s.mesh.scale.setScalar(s.radius);
      const t = s.radius / s.maxRadius;
      s.mesh.material.opacity = (1 - t) * 0.9;

      if (s.hazardous && ultraman) {
        const dx = ultraman.position.x - s.origin.x;
        const dz = ultraman.position.z - s.origin.z;
        const dist = Math.hypot(dx, dz);

        if (!s.hitPlayer && Math.abs(dist - s.radius) < 1.15 && ultraman.position.y < 1.3) {
          s.hitPlayer = true;
          if (onPlayerHitByHazard) onPlayerHitByHazard(45, null, 'shockwave');
        } else if (
          !s.hitPlayer &&
          !s.dodgedAwarded &&
          prevRadius < dist &&
          s.radius >= dist &&
          ultraman.position.y >= 1.3
        ) {
          s.dodgedAwarded = true;
          if (onShockwaveDodged) onShockwaveDodged();
        }
      }
    }

    // Update thrown boulders
    for (let i = this.boulders.length - 1; i >= 0; i--) {
      const b = this.boulders[i];
      b.life -= dt;
      b.group.position.addScaledVector(b.vel, dt);
      b.rock.rotation.x += dt * 2.2;
      b.rock.rotation.y += dt * 3.1;
      b.reticle.rotation.z -= dt * 4.5;

      if (b.life <= 0 || b.group.position.y < 0.8) {
        this.spawnExplosion(b.group.position, 2.8, 0xff8833);
        this.scene.remove(b.group);
        this.boulders.splice(i, 1);
        continue;
      }

      if (ultraman) {
        const ultraCenter = new THREE.Vector3(
          ultraman.position.x,
          ultraman.position.y + 4.0,
          ultraman.position.z
        );
        if (b.group.position.distanceTo(ultraCenter) < b.radius + 1.4) {
          this.spawnExplosion(b.group.position, 3.2, 0xff6a1a);
          if (onPlayerHitByHazard) onPlayerHitByHazard(45, null, 'boulder');
          this.scene.remove(b.group);
          this.boulders.splice(i, 1);
        }
      }
    }

    // Update Kaiju fireballs
    for (let i = this.fireballs.length - 1; i >= 0; i--) {
      const f = this.fireballs[i];
      f.life -= dt;
      f.group.position.addScaledVector(f.vel, dt);
      f.trailAccum += dt;
      if (f.trailAccum > 0.04) {
        f.trailAccum = 0;
        this.spawnSparks(f.group.position, 0xff7722, 1, 3.5);
      }

      if (f.group.position.y <= 0.65 || f.life <= 0) {
        this.spawnExplosion(f.group.position, 2.0, 0xff5a14);
        this.scene.remove(f.group);
        this.fireballs.splice(i, 1);
        continue;
      }

      if (ultraman) {
        const ultraCenter = new THREE.Vector3(
          ultraman.position.x,
          ultraman.position.y + 3.8,
          ultraman.position.z
        );
        if (f.group.position.distanceTo(ultraCenter) < f.radius + 1.35) {
          this.spawnExplosion(f.group.position, 2.4, 0xff5a14);
          if (onPlayerHitByHazard) onPlayerHitByHazard(40, null, 'fireball');
          this.scene.remove(f.group);
          this.fireballs.splice(i, 1);
        }
      }
    }

    // Update Gomora Super Oscillatory Wave Rings
    for (let i = this.oscillatoryWaves.length - 1; i >= 0; i--) {
      const ow = this.oscillatoryWaves[i];
      ow.life -= dt;
      ow.group.position.addScaledVector(ow.vel, dt);
      ow.outerRing.rotation.z += dt * 7.5;
      ow.innerRing.rotation.z -= dt * 11;
      ow.reticle.rotation.z += dt * 4.2;
      ow.trailAccum += dt;
      if (ow.trailAccum > 0.045) {
        ow.trailAccum = 0;
        this.spawnSparks(ow.group.position, 0xffc83d, 2, 5.0);
      }

      if (ow.life <= 0 || ow.group.position.y < 0.7) {
        this.spawnExplosion(ow.group.position, 2.8, 0xffa024);
        this.scene.remove(ow.group);
        this.oscillatoryWaves.splice(i, 1);
        continue;
      }

      if (ultraman) {
        const ultraCenter = new THREE.Vector3(
          ultraman.position.x,
          ultraman.position.y + 4.0,
          ultraman.position.z
        );
        if (ow.group.position.distanceTo(ultraCenter) < ow.radius + 1.35) {
          this.spawnExplosion(ow.group.position, 3.2, 0xff981a);
          if (onPlayerHitByHazard) onPlayerHitByHazard(42, null, 'oscillatory');
          this.scene.remove(ow.group);
          this.oscillatoryWaves.splice(i, 1);
        }
      }
    }

    // Update Ultraman's flying Energy Punch Waves (smashes boulders & fireballs AND hits Kaiju!)
    for (let i = this.punchWaves.length - 1; i >= 0; i--) {
      const pw = this.punchWaves[i];
      pw.life -= dt;
      pw.group.position.addScaledVector(pw.vel, dt);
      // Expand crescent slash slightly as it surges forward like a classic Ultraman hand-blade wave!
      const grow = 1 + (1.15 - pw.life) * 0.28;
      pw.group.scale.set(grow, 1, grow);
      pw.trailAccum = (pw.trailAccum || 0) + dt;
      if (pw.trailAccum >= 0.025) {
        pw.trailAccum = 0;
        this.spawnSparks(pw.group.position, pw.isBig ? 0x38f2ff : 0xffd238, 2, 5.5);
      }

      // Smash thrown boulders mid-air!
      let smashedBoulder = false;
      for (let j = this.boulders.length - 1; j >= 0; j--) {
        const b = this.boulders[j];
        if (pw.group.position.distanceTo(b.group.position) < b.radius + 2.3) {
          const hitPos = b.group.position.clone();
          this.spawnExplosion(hitPos, 4.2, 0xffe048);
          this.spawnSparks(hitPos, 0x38f2ff, 22, 22);
          this.scene.remove(b.group);
          this.boulders.splice(j, 1);
          if (pw.onSmashBoulder) pw.onSmashBoulder(hitPos);
          smashedBoulder = true;
          break;
        }
      }
      if (smashedBoulder) {
        this.scene.remove(pw.group);
        this.punchWaves.splice(i, 1);
        continue;
      }

      // Smash Gomora Super Oscillatory Wave rings mid-air!
      let smashedOscillatory = false;
      for (let j = this.oscillatoryWaves.length - 1; j >= 0; j--) {
        const ow = this.oscillatoryWaves[j];
        if (pw.group.position.distanceTo(ow.group.position) < ow.radius + 2.4) {
          const hitPos = ow.group.position.clone();
          this.spawnExplosion(hitPos, 4.4, 0xffe466);
          this.spawnSparks(hitPos, 0x38f2ff, 22, 22);
          this.scene.remove(ow.group);
          this.oscillatoryWaves.splice(j, 1);
          if (onOscillatorySmashed) onOscillatorySmashed(hitPos);
          smashedOscillatory = true;
          break;
        }
      }
      if (smashedOscillatory) {
        this.scene.remove(pw.group);
        this.punchWaves.splice(i, 1);
        continue;
      }

      // Smash fireballs mid-air!
      for (let j = this.fireballs.length - 1; j >= 0; j--) {
        const fb = this.fireballs[j];
        if (pw.group.position.distanceTo(fb.group.position) < 2.8) {
          const fbPos = fb.group.position.clone();
          this.spawnExplosion(fbPos, 2.8, 0xffe266);
          this.scene.remove(fb.group);
          this.fireballs.splice(j, 1);
          if (onFireballSmashed) onFireballSmashed(fbPos);
        }
      }

      if (pw.group.position.distanceTo(pw.targetPos) < 2.8 || pw.life <= 0) {
        if (pw.onHitKaiju && pw.life > 0) {
          pw.onHitKaiju(pw.group.position);
        }
        this.scene.remove(pw.group);
        this.punchWaves.splice(i, 1);
      }
    }

    // Update rising Kaiju Heal Rings
    for (let i = this.healRings.length - 1; i >= 0; i--) {
      const hr = this.healRings[i];
      hr.life -= dt;
      if (hr.life <= 0) {
        this.scene.remove(hr.mesh);
        hr.mesh.material.dispose();
        this.healRings.splice(i, 1);
        continue;
      }
      hr.mesh.position.y += hr.speedY * dt;
      hr.mesh.material.opacity = (hr.life / hr.maxLife) * 0.78;
    }
  }

  interceptHazardsWithBeam(beamOrigin, beamDir, beamLength) {
    let destroyed = 0;
    const closest = new THREE.Vector3();

    for (let i = this.fireballs.length - 1; i >= 0; i--) {
      const f = this.fireballs[i];
      const toOrb = new THREE.Vector3().subVectors(f.group.position, beamOrigin);
      const proj = THREE.MathUtils.clamp(toOrb.dot(beamDir), 0, beamLength);
      closest.copy(beamOrigin).addScaledVector(beamDir, proj);
      if (closest.distanceTo(f.group.position) < f.radius + 1.4) {
        this.spawnExplosion(f.group.position, 2.5, 0x38e8ff);
        this.scene.remove(f.group);
        this.fireballs.splice(i, 1);
        destroyed++;
      }
    }

    for (let i = this.boulders.length - 1; i >= 0; i--) {
      const b = this.boulders[i];
      const toB = new THREE.Vector3().subVectors(b.group.position, beamOrigin);
      const proj = THREE.MathUtils.clamp(toB.dot(beamDir), 0, beamLength);
      closest.copy(beamOrigin).addScaledVector(beamDir, proj);
      if (closest.distanceTo(b.group.position) < b.radius + 1.6) {
        this.spawnExplosion(b.group.position, 3.8, 0x38e8ff);
        this.scene.remove(b.group);
        this.boulders.splice(i, 1);
        destroyed++;
      }
    }

    for (let i = this.oscillatoryWaves.length - 1; i >= 0; i--) {
      const ow = this.oscillatoryWaves[i];
      const toO = new THREE.Vector3().subVectors(ow.group.position, beamOrigin);
      const proj = THREE.MathUtils.clamp(toO.dot(beamDir), 0, beamLength);
      closest.copy(beamOrigin).addScaledVector(beamDir, proj);
      if (closest.distanceTo(ow.group.position) < ow.radius + 1.7) {
        this.spawnExplosion(ow.group.position, 4.0, 0xffe466);
        this.scene.remove(ow.group);
        this.oscillatoryWaves.splice(i, 1);
        destroyed++;
      }
    }

    return destroyed;
  }
}
