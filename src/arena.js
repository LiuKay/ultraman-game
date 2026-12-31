import * as THREE from 'three';

export const ARENA_RADIUS = 38;

function createGentleMeadowPlazaTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  // Calm, eye-friendly natural meadow grass (soft Ghibli greens, never neon or glaring)
  const grassGrad = ctx.createRadialGradient(512, 512, 220, 512, 512, 690);
  grassGrad.addColorStop(0, '#629c55');
  grassGrad.addColorStop(0.65, '#508a48');
  grassGrad.addColorStop(1, '#3f733b');
  ctx.fillStyle = grassGrad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Soft natural grass texture speckles
  for (let i = 0; i < 12000; i++) {
    const x = Math.random() * 1024;
    const y = Math.random() * 1024;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(130, 185, 108, 0.16)' : 'rgba(34, 78, 34, 0.14)';
    ctx.fillRect(x, y, 3, 3);
  }

  // Soft warm stone park paths
  ctx.fillStyle = '#9aa5ae';
  ctx.fillRect(460, 0, 104, 1024);
  ctx.fillRect(0, 460, 1024, 104);

  ctx.fillStyle = '#b7c2cb';
  ctx.fillRect(455, 0, 5, 1024);
  ctx.fillRect(564, 0, 5, 1024);
  ctx.fillRect(0, 455, 1024, 5);
  ctx.fillRect(0, 564, 1024, 5);

  // Central battle plaza: gentle muted slate-sandstone (easy on the eyes + makes laser beam pop!)
  const plazaGrad = ctx.createRadialGradient(512, 512, 30, 512, 512, 345);
  plazaGrad.addColorStop(0, '#adb7c2');
  plazaGrad.addColorStop(0.75, '#99a5b2');
  plazaGrad.addColorStop(1, '#8795a3');
  ctx.fillStyle = plazaGrad;
  ctx.beginPath();
  ctx.arc(512, 512, 342, 0, Math.PI * 2);
  ctx.fill();

  // Subtle tile rings
  ctx.strokeStyle = 'rgba(72, 88, 108, 0.28)';
  ctx.lineWidth = 3;
  [92, 178, 262, 336].forEach((r) => {
    ctx.beginPath();
    ctx.arc(512, 512, r, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Subtle radial stonework lines
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(512 + Math.cos(a) * 92, 512 + Math.sin(a) * 92);
    ctx.lineTo(512 + Math.cos(a) * 336, 512 + Math.sin(a) * 336);
    ctx.stroke();
  }

  // Soft sky-blue & muted gold plaza rings
  ctx.strokeStyle = 'rgba(54, 146, 224, 0.65)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(512, 512, 326, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(232, 192, 92, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(512, 512, 314, 0, Math.PI * 2);
  ctx.stroke();

  // Outer stone curb
  ctx.strokeStyle = '#c8d1da';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(512, 512, 344, 0, Math.PI * 2);
  ctx.stroke();

  // Soft crosswalk bars
  ctx.fillStyle = 'rgba(225, 232, 240, 0.72)';
  for (let offset = -38; offset <= 38; offset += 19) {
    ctx.fillRect(512 + offset - 4, 148, 9, 24);
    ctx.fillRect(512 + offset - 4, 852, 9, 24);
    ctx.fillRect(148, 512 + offset - 4, 24, 9);
    ctx.fillRect(852, 512 + offset - 4, 24, 9);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSoftDaytimeBuildingTexture(paletteIdx) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Calm, gentle pastel-neutral architectural tones (zero glaring white walls)
  const palettes = [
    { wall: '#b8c3cf', band: '#9facba', win1: '#4c88bf', win2: '#75addc' },
    { wall: '#cbc1b2', band: '#b3a796', win1: '#4a84b8', win2: '#74a9d6' },
    { wall: '#a8bfd4', band: '#8fa9c2', win1: '#3f7ab0', win2: '#689fd0' },
    { wall: '#c9b6ab', band: '#b09b90', win1: '#4c86bc', win2: '#75abdb' },
    { wall: '#b3c2b6', band: '#99ab9d', win1: '#4882b6', win2: '#70a6d4' },
  ];
  const p = palettes[paletteIdx % palettes.length];

  ctx.fillStyle = p.wall;
  ctx.fillRect(0, 0, 256, 512);

  // Subtle floor ledges
  ctx.fillStyle = p.band;
  for (let y = 0; y < 512; y += 28) {
    ctx.fillRect(0, y, 256, 5);
  }

  // Soft sky-reflecting blue windows
  for (let y = 10; y < 496; y += 28) {
    for (let x = 14; x < 242; x += 26) {
      const grad = ctx.createLinearGradient(x, y, x + 16, y + 16);
      grad.addColorStop(0, p.win2);
      grad.addColorStop(1, p.win1);
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, 16, 15);

      ctx.fillStyle = 'rgba(235, 246, 255, 0.24)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 8, y);
      ctx.lineTo(x, y + 8);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createGentleBlueSkyDome() {
  const geo = new THREE.SphereGeometry(280, 32, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#2f72b8') },
      midColor: { value: new THREE.Color('#6baae0') },
      horizonColor: { value: new THREE.Color('#b6daf2') },
      sunDir: { value: new THREE.Vector3(-0.42, 0.44, -0.79).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.30, h));
        col = mix(col, topColor, smoothstep(0.28, 0.85, h));
        // Gentle soft sun warmth (no harsh white glare)
        float sunAmt = max(dot(dir, sunDir), 0.0);
        col += vec3(0.95, 0.90, 0.78) * pow(sunAmt, 14.0) * 0.16;
        col += vec3(1.0, 0.96, 0.86) * pow(sunAmt, 200.0) * 0.45;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

function createFluffyCloud(scale = 1) {
  const cloud = new THREE.Group();
  // Soft warm-creamy cloud material with natural shading (never blinding pure-white emissive)
  const mat = new THREE.MeshStandardMaterial({
    color: 0xeaf2fa,
    roughness: 0.96,
    metalness: 0.0,
    emissive: 0x8cb8dc,
    emissiveIntensity: 0.12,
  });
  const puffs = [
    { x: 0, y: 0.4, z: 0, r: 4.8 },
    { x: -4.2, y: -0.5, z: 0.5, r: 3.6 },
    { x: 4.4, y: -0.4, z: -0.3, r: 3.8 },
    { x: -1.8, y: 2.0, z: -0.4, r: 3.4 },
    { x: 2.1, y: 1.6, z: 0.6, r: 3.1 },
    { x: -6.8, y: -1.0, z: -0.2, r: 2.4 },
    { x: 7.0, y: -0.9, z: 0.2, r: 2.5 },
  ];
  puffs.forEach((p) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(p.r, 12, 10), mat);
    m.position.set(p.x, p.y, p.z);
    m.scale.set(1.22, 0.74, 0.92);
    cloud.add(m);
  });
  cloud.scale.setScalar(scale);
  return cloud;
}

function createParkTree(scale = 1, hueShift = 0, castShadow = true) {
  const tree = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a543d, roughness: 0.92 });
  const leafColor = new THREE.Color().setHSL(0.33 + hueShift, 0.44, 0.36);
  const leafMat = new THREE.MeshStandardMaterial({ color: leafColor, roughness: 0.88 });

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.52, 2.8, 8), trunkMat);
  trunk.position.y = 1.4;
  trunk.castShadow = castShadow;
  tree.add(trunk);

  const canopy1 = new THREE.Mesh(new THREE.SphereGeometry(1.9, 10, 10), leafMat);
  canopy1.position.set(0, 3.6, 0);
  canopy1.castShadow = castShadow;
  tree.add(canopy1);

  const canopy2 = new THREE.Mesh(new THREE.SphereGeometry(1.4, 10, 10), leafMat);
  canopy2.position.set(1.1, 3.0, 0.6);
  tree.add(canopy2);

  const canopy3 = new THREE.Mesh(new THREE.SphereGeometry(1.35, 10, 10), leafMat);
  canopy3.position.set(-1.05, 3.1, -0.5);
  tree.add(canopy3);

  tree.scale.setScalar(scale);
  return tree;
}

function createFerrisWheel() {
  const group = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xdce6f0, roughness: 0.48, metalness: 0.25 });
  const supportMat = new THREE.MeshStandardMaterial({ color: 0x457eb8, roughness: 0.48, metalness: 0.3 });

  [-1, 1].forEach((side) => {
    const leg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 26, 8), supportMat);
    leg1.position.set(side * 5.2, 12.5, 2.2);
    leg1.rotation.z = side * 0.24;
    group.add(leg1);

    const leg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 26, 8), supportMat);
    leg2.position.set(side * 5.2, 12.5, -2.2);
    leg2.rotation.z = side * 0.24;
    group.add(leg2);
  });

  const wheel = new THREE.Group();
  wheel.position.set(0, 24, 0);
  group.add(wheel);

  const outerRim = new THREE.Mesh(new THREE.TorusGeometry(16, 0.45, 10, 42), whiteMat);
  wheel.add(outerRim);
  const innerRim = new THREE.Mesh(new THREE.TorusGeometry(11.5, 0.3, 8, 36), whiteMat);
  wheel.add(innerRim);

  // Soft pastel gondolas
  const cabinColors = [0xd96678, 0xdca94b, 0x52a8d8, 0x62b068, 0xd88454, 0x9479c9];
  const spokeCount = 12;
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 32, 6), whiteMat);
    spoke.rotation.z = a;
    wheel.add(spoke);

    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 2.1, 1.8),
      new THREE.MeshStandardMaterial({
        color: cabinColors[i % cabinColors.length],
        roughness: 0.48,
        metalness: 0.1,
      })
    );
    cabin.position.set(Math.cos(a) * 16.4, Math.sin(a) * 16.4, 0);
    wheel.add(cabin);
  }

  return { group, wheel };
}

function createRadioTower() {
  const tower = new THREE.Group();
  const redMat = new THREE.MeshStandardMaterial({
    color: 0xc9423a,
    roughness: 0.48,
    metalness: 0.3,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xdce4ee,
    roughness: 0.46,
    metalness: 0.22,
  });

  const sections = [
    { y: 7, rB: 8.5, rT: 5.5, h: 14, mat: redMat },
    { y: 20, rB: 5.5, rT: 3.4, h: 12, mat: whiteMat },
    { y: 31, rB: 3.4, rT: 2.0, h: 10, mat: redMat },
    { y: 40, rB: 2.0, rT: 1.1, h: 8, mat: whiteMat },
    { y: 49, rB: 1.0, rT: 0.25, h: 10, mat: redMat },
  ];

  sections.forEach((s) => {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(s.rT, s.rB, s.h, 4, 1, false),
      s.mat
    );
    mesh.position.y = s.y;
    mesh.rotation.y = Math.PI / 4;
    tower.add(mesh);
  });

  const deck = new THREE.Mesh(new THREE.BoxGeometry(8.5, 2.8, 8.5), whiteMat);
  deck.position.y = 24;
  tower.add(deck);

  const deckWindows = new THREE.Mesh(
    new THREE.BoxGeometry(8.8, 1.1, 8.8),
    new THREE.MeshStandardMaterial({ color: 0x4b94cf, roughness: 0.25, metalness: 0.4 })
  );
  deckWindows.position.y = 24;
  tower.add(deckWindows);

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.6, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0xe04848 })
  );
  beacon.position.y = 54.6;
  tower.add(beacon);

  return { tower, beacon };
}

// Soft sky-blue reflection environment (gives Ultraman metallic luster without blowing out scene brightness)
function createGentleSkyEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  const envSky = new THREE.Mesh(
    new THREE.SphereGeometry(20, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vPos;
        void main() {
          float y = vPos.y;
          vec3 sky = mix(vec3(0.58, 0.74, 0.88), vec3(0.24, 0.50, 0.78), clamp(y, 0.0, 1.0));
          vec3 ground = vec3(0.36, 0.50, 0.36);
          vec3 col = y >= 0.0 ? sky : mix(vec3(0.54, 0.64, 0.70), ground, clamp(-y * 2.0, 0.0, 1.0));
          float sun = max(dot(vPos, normalize(vec3(-0.4, 0.62, -0.68))), 0.0);
          col += vec3(0.65, 0.62, 0.54) * pow(sun, 22.0);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  envScene.add(envSky);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

export function buildArena(scene, renderer = null, options = {}) {
  const isMobileOrTablet = Boolean(options.isMobileOrTablet);
  scene.fog = new THREE.FogExp2('#a9d1ee', 0.0026);

  if (renderer) {
    scene.environment = createGentleSkyEnvironment(renderer);
    scene.environmentIntensity = 0.52;
  }

  // Gentle Blue Sky Dome
  scene.add(createGentleBlueSkyDome());

  // Soft, Eye-Friendly Balanced Daylight Lighting
  const hemi = new THREE.HemisphereLight('#94c8f0', '#4f7a4c', 0.72);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight('#fff0d8', 1.42);
  sun.position.set(-42, 64, -48);
  sun.castShadow = true;
  const shadowSize = isMobileOrTablet ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = isMobileOrTablet ? 140 : 190;
  // Tighter frustum on iPad/mobile keeps fighter shadows crisp at 1024x1024 (-75% shadow texels!)
  const d = isMobileOrTablet ? 24 : 56;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  // Subtle sky fill from front-right
  const fill = new THREE.DirectionalLight('#7eb8e6', 0.34);
  fill.position.set(36, 26, 42);
  scene.add(fill);

  // Soft Meadow & Stone Park Plaza
  const groundTex = createGentleMeadowPlazaTexture();
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(190, 190),
    new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.92,
      metalness: 0.02,
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Soft sky-blue arena boundary ring
  const ringGeo = new THREE.RingGeometry(ARENA_RADIUS - 0.35, ARENA_RADIUS + 0.15, 72);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x3ba6eb,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.38,
  });
  const boundaryRing = new THREE.Mesh(ringGeo, ringMat);
  boundaryRing.rotation.x = -Math.PI / 2;
  boundaryRing.position.y = 0.04;
  scene.add(boundaryRing);

  // Soft Pastel Daytime City Skyline
  const buildingTextures = [0, 1, 2, 3, 4].map((idx) => createSoftDaytimeBuildingTexture(idx));
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0xb9c5d1,
    roughness: 0.84,
    metalness: 0.05,
  });

  const buildings = [];
  let seed = 77;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < 46; i++) {
    const angle = (i / 46) * Math.PI * 2 + (nextRand() - 0.5) * 0.07;
    if (Math.abs(angle - (-Math.PI * 0.62)) < 0.16) continue;
    if (Math.abs(angle - (-Math.PI * 0.36)) < 0.16) continue;

    const isOuter = i % 2 === 1;
    const dist = isOuter ? 68 + nextRand() * 26 : 50 + nextRand() * 11;

    const w = 6.5 + nextRand() * 7.5;
    const dep = 6.5 + nextRand() * 7.5;
    const h = isOuter ? 18 + nextRand() * 30 : 10 + nextRand() * 18;

    const tex = buildingTextures[i % buildingTextures.length];
    const sideMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.66,
      metalness: 0.08,
    });

    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, dep),
      [sideMat, sideMat, roofMat, roofMat, sideMat, sideMat]
    );
    mesh.position.set(Math.cos(angle) * dist, h / 2, Math.sin(angle) * dist);
    mesh.rotation.y = (nextRand() - 0.5) * 0.3;
    mesh.castShadow = !isMobileOrTablet && !isOuter;
    mesh.receiveShadow = !isMobileOrTablet;
    scene.add(mesh);
    buildings.push(mesh);
  }

  // Lush Soft-Green Park Trees
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2 + 0.08;
    if (Math.abs(Math.sin(angle * 2)) < 0.18) continue;
    const r = ARENA_RADIUS + 3.8 + (i % 2) * 2.8;
    const tree = createParkTree(0.92 + (i % 3) * 0.22, ((i % 3) - 1) * 0.02, !isMobileOrTablet);
    tree.position.set(Math.cos(angle) * r, 0, Math.sin(angle) * r);
    scene.add(tree);
  }

  // Red-and-White Landmark Tower
  const { tower } = createRadioTower();
  tower.position.set(-28, 0, -78);
  scene.add(tower);

  // Soft Pastel Ferris Wheel
  const ferris = createFerrisWheel();
  ferris.group.position.set(36, 0, -76);
  ferris.group.rotation.y = -0.35;
  scene.add(ferris.group);

  // Abundant Fluffy Creamy White Clouds drifting across the gentle blue sky!
  const clouds = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 + (i % 2) * 0.12;
    const radius = 78 + (i % 3) * 34;
    const cloud = createFluffyCloud(1.35 + (i % 3) * 0.55);
    cloud.position.set(
      Math.cos(a) * radius,
      36 + (i % 5) * 9.5,
      Math.sin(a) * radius
    );
    cloud.rotation.y = -a;
    scene.add(cloud);
    clouds.push({ mesh: cloud, angle: a, radius, speed: 0.01 + (i % 3) * 0.004 });
  }

  // Gentle floating dandelion/sunlit motes
  const sparkleCount = 120;
  const sparklePositions = new Float32Array(sparkleCount * 3);
  for (let i = 0; i < sparkleCount; i++) {
    sparklePositions[i * 3] = (Math.random() - 0.5) * 95;
    sparklePositions[i * 3 + 1] = 1.5 + Math.random() * 22;
    sparklePositions[i * 3 + 2] = (Math.random() - 0.5) * 95;
  }
  const sparkleGeo = new THREE.BufferGeometry();
  sparkleGeo.setAttribute('position', new THREE.BufferAttribute(sparklePositions, 3));
  const sparkleMat = new THREE.PointsMaterial({
    color: 0xeaf6ff,
    size: 0.2,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const sparkles = new THREE.Points(sparkleGeo, sparkleMat);
  scene.add(sparkles);

  return {
    buildings,
    update(time, dt) {
      ferris.wheel.rotation.z = time * 0.16;

      for (const c of clouds) {
        c.angle += c.speed * dt;
        c.mesh.position.x = Math.cos(c.angle) * c.radius;
        c.mesh.position.z = Math.sin(c.angle) * c.radius;
        c.mesh.rotation.y = -c.angle;
      }

      const pos = sparkleGeo.attributes.position.array;
      for (let i = 0; i < sparkleCount; i++) {
        pos[i * 3 + 1] += dt * 0.28;
        if (pos[i * 3 + 1] > 24) pos[i * 3 + 1] = 1.5;
      }
      sparkleGeo.attributes.position.needsUpdate = true;
    },
  };
}
