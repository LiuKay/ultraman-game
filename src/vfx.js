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

    // Shared geometries & materials to keep draw overhead light
    this.sparkGeo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
    this.sphereGeo = new THREE.SphereGeometry(1, 12, 12);
    this.ringGeo = new THREE.RingGeometry(0.75, 1.0, 40);
    this.fireballCoreMat = new THREE.MeshBasicMaterial({ color: 0xfff0b3 });
    this.fireballOuterMat = new THREE.MeshBasicMaterial({
      color: 0xff4d12,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
  }

  clear() {
    for (const p of this.particles) this.scene.remove(p.mesh);
    for (const s of this.shockwaves) this.scene.remove(s.mesh);
    for (const f of this.fireballs) this.scene.remove(f.group);
    for (const e of this.explosions) this.scene.remove(e.mesh);
    for (const pw of this.punchWaves) this.scene.remove(pw.group);
    for (const hr of this.healRings) this.scene.remove(hr.mesh);
    this.particles.length = 0;
    this.shockwaves.length = 0;
    this.fireballs.length = 0;
    this.explosions.length = 0;
    this.punchWaves.length = 0;
    this.healRings.length = 0;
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
      const scale = 0.6 + Math.random() * 1.1;
      mesh.scale.setScalar(scale);

      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.3 + 0.2,
        (Math.random() - 0.5) * 2
      )
        .normalize()
        .multiplyScalar(speed * (0.45 + Math.random() * 0.75));

      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel,
        life: 0.3 + Math.random() * 0.35,
        maxLife: 0.65,
        gravity: 22,
      });
    }
  }

  spawnExplosion(origin, scale = 2.6, colorHex = 0xff6a1a) {
    // Expanding glowing fireball core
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

    // Secondary bright core flash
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

  spawnShockwave(origin, maxRadius = 22, speed = 22, colorHex = 0xff6a1a, hazardous = true) {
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
    mesh.position.set(origin.x, 0.25, origin.z);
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
    });
  }

  spawnFireball(origin, direction, speed = 26) {
    const group = new THREE.Group();
    group.position.copy(origin);

    const core = new THREE.Mesh(this.sphereGeo, this.fireballCoreMat);
    core.scale.setScalar(0.62);
    group.add(core);

    const outer = new THREE.Mesh(this.sphereGeo, this.fireballOuterMat);
    outer.scale.setScalar(1.08);
    group.add(outer);

    const light = new THREE.PointLight(0xff5a14, 3.5, 14);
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

  // Heroic flying Energy Punch Wave from Ultraman's exaggerated fist straight into the Kaiju!
  spawnPunchWave(origin, targetPos, isBig = false, onHitKaiju = null) {
    const group = new THREE.Group();
    group.position.copy(origin);

    const dir = new THREE.Vector3().subVectors(targetPos, origin).normalize();
    group.lookAt(targetPos);

    const waveColor = isBig ? 0x38f2ff : 0xffdf5e;
    const outerRing = new THREE.Mesh(
      new THREE.TorusGeometry(isBig ? 1.55 : 1.15, isBig ? 0.22 : 0.16, 10, 26),
      new THREE.MeshBasicMaterial({
        color: waveColor,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    group.add(outerRing);

    const coreSphere = new THREE.Mesh(
      this.sphereGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    coreSphere.scale.set(isBig ? 1.0 : 0.72, isBig ? 1.0 : 0.72, isBig ? 1.8 : 1.3);
    group.add(coreSphere);

    this.scene.add(group);
    this.punchWaves.push({
      group,
      vel: dir.multiplyScalar(38),
      targetPos: targetPos.clone(),
      life: 0.9,
      isBig,
      onHitKaiju,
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

  update(dt, ultraman, onPlayerHitByHazard) {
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

    // Update explosion spheres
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

    // Update expanding shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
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

      // Hit check against Ultraman (player can jump over shockwave!)
      if (s.hazardous && !s.hitPlayer && ultraman) {
        const dx = ultraman.position.x - s.origin.x;
        const dz = ultraman.position.z - s.origin.z;
        const dist = Math.hypot(dx, dz);
        if (Math.abs(dist - s.radius) < 1.2 && ultraman.position.y < 1.35) {
          s.hitPlayer = true;
          const kb = new THREE.Vector3(dx, 0, dz).normalize().multiplyScalar(10);
          onPlayerHitByHazard(50, kb, 'shockwave');
        }
      }
    }

    // Update Kaiju magma fireballs
    for (let i = this.fireballs.length - 1; i >= 0; i--) {
      const f = this.fireballs[i];
      f.life -= dt;
      f.group.position.addScaledVector(f.vel, dt);
      f.trailAccum += dt;
      if (f.trailAccum > 0.04) {
        f.trailAccum = 0;
        this.spawnSparks(f.group.position, 0xff7722, 1, 3.5);
      }

      // Ground impact
      if (f.group.position.y <= 0.65 || f.life <= 0) {
        this.spawnExplosion(f.group.position, 2.0, 0xff5a14);
        this.scene.remove(f.group);
        this.fireballs.splice(i, 1);
        continue;
      }

      // Hit check against Ultraman
      if (ultraman) {
        const ultraCenter = new THREE.Vector3(
          ultraman.position.x,
          ultraman.position.y + 3.8,
          ultraman.position.z
        );
        if (f.group.position.distanceTo(ultraCenter) < f.radius + 1.35) {
          this.spawnExplosion(f.group.position, 2.4, 0xff5a14);
          const kb = f.vel.clone().setY(0).normalize().multiplyScalar(0);
          onPlayerHitByHazard(40, kb, 'fireball');
          this.scene.remove(f.group);
          this.fireballs.splice(i, 1);
        }
      }
    }

    // Update Ultraman's flying Energy Punch Waves (can smash incoming fireballs AND blast Kaiju!)
    for (let i = this.punchWaves.length - 1; i >= 0; i--) {
      const pw = this.punchWaves[i];
      pw.life -= dt;
      pw.group.position.addScaledVector(pw.vel, dt);
      pw.group.rotation.z += dt * 12;

      // Smash any Kaiju fireballs in its path!
      for (let j = this.fireballs.length - 1; j >= 0; j--) {
        const fb = this.fireballs[j];
        if (pw.group.position.distanceTo(fb.group.position) < 2.6) {
          this.spawnExplosion(fb.group.position, 2.6, 0xffe266);
          this.scene.remove(fb.group);
          this.fireballs.splice(j, 1);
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

  // Specium Beam can intercept and vaporize incoming fireballs mid-air!
  interceptFireballsWithBeam(beamOrigin, beamDir, beamLength) {
    let destroyed = 0;
    const closest = new THREE.Vector3();
    for (let i = this.fireballs.length - 1; i >= 0; i--) {
      const f = this.fireballs[i];
      const toOrb = new THREE.Vector3().subVectors(f.group.position, beamOrigin);
      const proj = THREE.MathUtils.clamp(toOrb.dot(beamDir), 0, beamLength);
      closest.copy(beamOrigin).addScaledVector(beamDir, proj);
      if (closest.distanceTo(f.group.position) < f.radius + 1.35) {
        this.spawnExplosion(f.group.position, 2.5, 0x38e8ff);
        this.scene.remove(f.group);
        this.fireballs.splice(i, 1);
        destroyed++;
      }
    }
    return destroyed;
  }
}
