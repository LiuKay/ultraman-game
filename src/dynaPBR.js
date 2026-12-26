import * as THREE from 'three';

/**
 * Parametric non-circular 3D anatomical loft geometry builder.
 * Generates smooth, high-poly organic superhero anatomy (pecs, abs, deltoids,
 * brow ridges, cheekbones, jawlines, calves) with welded normals and clean UVs.
 *
 * Angle convention (matching Three.js character facing +Z):
 *   phi = 0       => +Z (front center)
 *   phi = +PI/2   => +X (character left / screen left when viewed from behind)
 *   phi = -PI/2   => -X (character right / screen right when viewed from behind)
 *   phi = ±PI     => -Z (back spine)
 *
 * UV convention:
 *   u = 0.5 => Front center (+Z)
 *   u = 0 / 1 => Back center (-Z)
 *   v = 0 => Bottom ring, v = 1 => Top ring
 */
export function createAnatomicalLoft(radialSegs, heightSegs, evalSurface) {
  const cols = radialSegs + 1;
  const rows = heightSegs + 1;
  const vertCount = cols * rows;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  const pt = { x: 0, y: 0, z: 0 };

  for (let iy = 0; iy < rows; iy++) {
    const v = iy / heightSegs;
    for (let ix = 0; ix < cols; ix++) {
      const u = ix / radialSegs;
      // Map u in [0, 1] -> phi in [-PI, +PI] so u=0.5 is phi=0 (+Z front center!)
      const phi = (u - 0.5) * Math.PI * 2;
      evalSurface(phi, v, pt);

      const idx = iy * cols + ix;
      positions[idx * 3] = pt.x;
      positions[idx * 3 + 1] = pt.y;
      positions[idx * 3 + 2] = pt.z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      // Outward counter-clockwise winding for phi increasing from -PI to +PI around +Y
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Stitch seam normals cleanly between ix = 0 and ix = radialSegs (back centerline)
  const norm = geo.attributes.normal;
  for (let iy = 0; iy < rows; iy++) {
    const i0 = iy * cols;
    const i1 = iy * cols + radialSegs;
    const nx = (norm.getX(i0) + norm.getX(i1)) * 0.5;
    const ny = (norm.getY(i0) + norm.getY(i1)) * 0.5;
    const nz = (norm.getZ(i0) + norm.getZ(i1)) * 0.5;
    const len = Math.hypot(nx, ny, nz) || 1;
    norm.setXYZ(i0, nx / len, ny / len, nz / len);
    norm.setXYZ(i1, nx / len, ny / len, nz / len);
  }
  norm.needsUpdate = true;
  return geo;
}

function gauss(x, mu, sigma) {
  const d = (x - mu) / sigma;
  return Math.exp(-0.5 * d * d);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates a realistic Sobel Normal Map from a grayscale height canvas.
 */
function heightCanvasToNormalTexture(heightCanvas, strength = 2.6) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d');
  const src = hCtx.getImageData(0, 0, w, h).data;

  const normCanvas = document.createElement('canvas');
  normCanvas.width = w;
  normCanvas.height = h;
  const nCtx = normCanvas.getContext('2d');
  const dstImg = nCtx.createImageData(w, h);
  const dst = dstImg.data;

  const sample = (x, y) => {
    const wx = (x + w) % w;
    const wy = Math.max(0, Math.min(h - 1, y));
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  nCtx.putImageData(dstImg, 0, 0);
  const tex = new THREE.CanvasTexture(normCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * High-res 1024x1024 Multi-Channel PBR Suit Material Set for Ultraman Dyna Torso.
 * Separates glossy metallic silver & gold armor from matte-satin neoprene red & blue wetsuit!
 */
export function createDynaTorsoPBRMaps() {
  const w = 1024;
  const h = 1024;

  const albedoC = document.createElement('canvas');
  const metalC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  const heightC = document.createElement('canvas');
  [albedoC, metalC, roughC, heightC].forEach((c) => {
    c.width = w;
    c.height = h;
  });

  const aCtx = albedoC.getContext('2d');
  const mCtx = metalC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const hCtx = heightC.getContext('2d');

  // Helper to paint simultaneously onto Albedo, Metalness, Roughness, and Height!
  const setStyle = (color, metal, rough, height) => {
    aCtx.fillStyle = color;
    mCtx.fillStyle = `rgb(${Math.round(metal * 255)},${Math.round(metal * 255)},${Math.round(metal * 255)})`;
    rCtx.fillStyle = `rgb(${Math.round(rough * 255)},${Math.round(rough * 255)},${Math.round(rough * 255)})`;
    hCtx.fillStyle = `rgb(${Math.round(height * 255)},${Math.round(height * 255)},${Math.round(height * 255)})`;
  };
  const fillAllRect = (x, y, rw, rh) => {
    aCtx.fillRect(x, y, rw, rh);
    mCtx.fillRect(x, y, rw, rh);
    rCtx.fillRect(x, y, rw, rh);
    hCtx.fillRect(x, y, rw, rh);
  };
  const drawPoly = (pts) => {
    [aCtx, mCtx, rCtx, hCtx].forEach((ctx) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.fill();
    });
  };
  const strokePath = (pts, width, color, metal, rough, height) => {
    const mV = Math.round(metal * 255);
    const rV = Math.round(rough * 255);
    const hV = Math.round(height * 255);
    const styles = [color, `rgb(${mV},${mV},${mV})`, `rgb(${rV},${rV},${rV})`, `rgb(${hV},${hV},${hV})`];
    [aCtx, mCtx, rCtx, hCtx].forEach((ctx, idx) => {
      ctx.strokeStyle = styles[idx];
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
    });
  };

  // 1. Base Metallic Silver Suit (glossy satin metal)
  setStyle('#dce5f2', 0.72, 0.24, 0.56);
  fillAllRect(0, 0, w, h);

  // Subtle tokusatsu wetsuit micro-weave height grain
  hCtx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let y = 0; y < h; y += 4) hCtx.fillRect(0, y, w, 1);

  // 2. Crimson Red Neoprene Upper Chest & Central Tapered V (matte-satin wetsuit!)
  setStyle('#d11d2d', 0.08, 0.46, 0.46);
  fillAllRect(0, 0, w, 340);

  // Front crimson V-stripe down to waist
  drawPoly([
    [304, 300],
    [720, 300],
    [624, 680],
    [590, 1024],
    [434, 1024],
    [400, 680],
  ]);

  // Back crimson spine panel (wraps at x=0 and x=1024)
  drawPoly([
    [0, 300],
    [164, 300],
    [110, 710],
    [88, 1024],
    [0, 1024],
  ]);
  drawPoly([
    [1024, 300],
    [860, 300],
    [914, 710],
    [936, 1024],
    [1024, 1024],
  ]);

  // 3. Signature Ultraman Dyna Cobalt Blue Side Flanks (rich satin neoprene)
  setStyle('#164ac4', 0.1, 0.44, 0.46);
  // Left flank (around x = 256)
  drawPoly([
    [148, 420],
    [258, 376],
    [366, 456],
    [388, 840],
    [354, 1024],
    [152, 1024],
    [132, 760],
  ]);
  // Right flank (around x = 768)
  drawPoly([
    [876, 420],
    [766, 376],
    [658, 456],
    [636, 840],
    [670, 1024],
    [872, 1024],
    [892, 760],
  ]);

  // 4. Raised Metallic Silver Suit Seam Piping (creates real 3D normal-mapped ridges!)
  strokePath(
    [
      [308, 326],
      [402, 686],
      [434, 1024],
    ],
    22,
    '#ebf2fc',
    0.78,
    0.2,
    0.74
  );
  strokePath(
    [
      [716, 326],
      [622, 686],
      [590, 1024],
    ],
    22,
    '#ebf2fc',
    0.78,
    0.2,
    0.74
  );
  // Subtle recessed dark seam grooves right beside silver borders (AO + height crease!)
  strokePath(
    [
      [294, 332],
      [388, 690],
      [420, 1024],
    ],
    5,
    '#2a364c',
    0.1,
    0.65,
    0.28
  );
  strokePath(
    [
      [730, 332],
      [636, 690],
      [604, 1024],
    ],
    5,
    '#2a364c',
    0.1,
    0.65,
    0.28
  );

  // 5. Gleaming Metallic Gold Chest Trim Lines echoing the 3D chest protector
  strokePath(
    [
      [320, 342],
      [512, 478],
      [704, 342],
    ],
    14,
    '#f2c44d',
    0.9,
    0.16,
    0.84
  );

  // 6. Sculpted Anatomical Muscle AO & Normal Relief (pectoral division, 6-pack abs, oblique ribs)
  // Soft height mounds for abs
  const paintMuscleMound = (cx, cy, rx, ry) => {
    const grad = hCtx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(rx, ry));
    grad.addColorStop(0, 'rgba(255,255,255,0.22)');
    grad.addColorStop(0.7, 'rgba(255,255,255,0.06)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    hCtx.save();
    hCtx.translate(cx, cy);
    hCtx.scale(1, ry / rx);
    hCtx.fillStyle = grad;
    hCtx.beginPath();
    hCtx.arc(0, 0, rx, 0, Math.PI * 2);
    hCtx.fill();
    hCtx.restore();
  };

  for (let row = 0; row < 3; row++) {
    const cy = 620 + row * 105;
    paintMuscleMound(472, cy, 34, 42);
    paintMuscleMound(552, cy, 34, 42);
  }
  // Subtle linea alba center groove in albedo & height
  aCtx.fillStyle = 'rgba(30, 10, 14, 0.14)';
  aCtx.fillRect(509, 530, 6, 380);
  hCtx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  hCtx.fillRect(508, 530, 8, 380);

  // Back shoulder blade & spine shadow
  aCtx.fillStyle = 'rgba(20, 10, 18, 0.14)';
  aCtx.fillRect(0, 340, 8, 520);
  aCtx.fillRect(1016, 340, 8, 520);

  const map = new THREE.CanvasTexture(albedoC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const metalnessMap = new THREE.CanvasTexture(metalC);
  metalnessMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.anisotropy = 8;

  const normalMap = heightCanvasToNormalTexture(heightC, 2.8);

  return { map, metalnessMap, roughnessMap, normalMap };
}

/**
 * Multi-channel PBR textures for Arms & Legs (crisp metallic silver vs satin red/blue neoprene + seam normal map).
 */
export function createDynaLimbPBRMaps(part) {
  const w = 512;
  const h = 512;
  const albedoC = document.createElement('canvas');
  const metalC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  const heightC = document.createElement('canvas');
  [albedoC, metalC, roughC, heightC].forEach((c) => {
    c.width = w;
    c.height = h;
  });

  const aCtx = albedoC.getContext('2d');
  const mCtx = metalC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const hCtx = heightC.getContext('2d');

  const setStyle = (color, metal, rough, height) => {
    aCtx.fillStyle = color;
    const m = Math.round(metal * 255);
    const r = Math.round(rough * 255);
    const hv = Math.round(height * 255);
    mCtx.fillStyle = `rgb(${m},${m},${m})`;
    rCtx.fillStyle = `rgb(${r},${r},${r})`;
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
  };
  const fillRect = (x, y, rw, rh) => {
    aCtx.fillRect(x, y, rw, rh);
    mCtx.fillRect(x, y, rw, rh);
    rCtx.fillRect(x, y, rw, rh);
    hCtx.fillRect(x, y, rw, rh);
  };

  if (part === 'upperArm') {
    setStyle('#e2eaf5', 0.72, 0.24, 0.55);
    fillRect(0, 0, w, h);
    // Crimson shoulder cap transitioning cleanly into bicep
    setStyle('#d11d2d', 0.08, 0.45, 0.48);
    fillRect(0, 0, w, 152);
    // Raised silver collar line
    setStyle('#f0f5fc', 0.8, 0.2, 0.72);
    fillRect(0, 148, w, 24);
    // Dyna cobalt blue bicep accent stripes
    setStyle('#164ac4', 0.1, 0.44, 0.48);
    fillRect(54, 198, 136, 230);
    fillRect(322, 198, 136, 230);
  } else if (part === 'forearm') {
    setStyle('#d11d2d', 0.08, 0.44, 0.48);
    fillRect(0, 0, w, h);
    // Raised metallic silver & gold wrist gauntlets
    setStyle('#eaf1fa', 0.78, 0.2, 0.72);
    fillRect(0, 0, w, 58);
    fillRect(0, 396, w, 50);
    setStyle('#f2c44d', 0.9, 0.16, 0.82);
    fillRect(0, 446, w, 32);
  } else if (part === 'thigh') {
    setStyle('#e3ebf6', 0.72, 0.24, 0.56);
    fillRect(0, 0, w, h);
    setStyle('#164ac4', 0.1, 0.44, 0.48);
    fillRect(68, 0, 128, 468);
    fillRect(316, 0, 128, 468);
    setStyle('#eef4fc', 0.78, 0.22, 0.68);
    fillRect(204, 0, 104, 512);
    setStyle('#d11d2d', 0.08, 0.46, 0.48);
    fillRect(212, 16, 88, 86);
  } else if (part === 'shin') {
    setStyle('#164ac4', 0.1, 0.44, 0.48);
    fillRect(0, 0, w, 236);
    setStyle('#d11d2d', 0.08, 0.42, 0.5);
    fillRect(0, 236, w, 276);
    // Raised silver V boot trim
    [aCtx, mCtx, rCtx, hCtx].forEach((ctx, idx) => {
      const cols = ['#eef5fd', 'rgb(205,205,205)', 'rgb(52,52,52)', 'rgb(195,195,195)'];
      ctx.strokeStyle = cols[idx];
      ctx.lineWidth = 28;
      ctx.beginPath();
      ctx.moveTo(0, 230);
      ctx.lineTo(256, 292);
      ctx.lineTo(512, 230);
      ctx.stroke();
    });
    // Raised silver front shin crest
    setStyle('#e8f0fa', 0.78, 0.2, 0.76);
    [aCtx, mCtx, rCtx, hCtx].forEach((ctx) => {
      ctx.beginPath();
      ctx.moveTo(224, 24);
      ctx.lineTo(288, 24);
      ctx.lineTo(276, 266);
      ctx.lineTo(236, 266);
      ctx.closePath();
      ctx.fill();
    });
  } else if (part === 'pelvis') {
    setStyle('#e3ebf6', 0.72, 0.24, 0.56);
    fillRect(0, 0, w, h);
    setStyle('#d11d2d', 0.08, 0.46, 0.48);
    [aCtx, mCtx, rCtx, hCtx].forEach((ctx) => {
      ctx.beginPath();
      ctx.moveTo(172, 0);
      ctx.lineTo(340, 0);
      ctx.lineTo(304, 512);
      ctx.lineTo(208, 512);
      ctx.closePath();
      ctx.fill();
    });
    fillRect(0, 0, 72, 512);
    fillRect(440, 0, 72, 512);
    setStyle('#164ac4', 0.1, 0.44, 0.48);
    fillRect(84, 38, 76, 424);
    fillRect(352, 38, 76, 424);
    setStyle('#eff5fd', 0.8, 0.2, 0.74);
    fillRect(0, 0, 512, 40);
    setStyle('#f2c44d', 0.9, 0.16, 0.84);
    fillRect(0, 36, 512, 16);
  }

  const map = new THREE.CanvasTexture(albedoC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const metalnessMap = new THREE.CanvasTexture(metalC);
  const roughnessMap = new THREE.CanvasTexture(roughC);
  const normalMap = heightCanvasToNormalTexture(heightC, 2.4);

  return { map, metalnessMap, roughnessMap, normalMap };
}

/**
 * High-poly sculpted Ultraman Dyna Helmet Mesh (~4,000 smooth triangles)
 * Includes real 3D brow ridge, recessed eye sockets, cheekbones, tapered V-jawline,
 * sculpted nose bridge, heroic mouthplate bevel, and smooth cranial dome!
 */
export function createSculptedDynaHelmetGeo() {
  return createAnatomicalLoft(56, 42, (phi, v, out) => {
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    const front = Math.max(0, cosP); // 1 at dead front (+Z), 0 on sides/back
    const back = Math.max(0, -cosP);
    const absPhi = Math.abs(phi);

    // Base vertical profile (height 0..1.38)
    const y = v * 1.38;

    // Heroic cranial silhouette width & depth
    let rx = 0.01;
    let rz = 0.01;
    if (v > 0.001 && v < 0.999) {
      // Smooth aerodynamic helmet dome tapering to sharp heroic chin at v=0
      const dome = Math.sin(Math.pow(v, 0.72) * Math.PI);
      rx = 0.54 * dome * (0.76 + 0.34 * smoothstep(0.08, 0.58, v));
      rz = 0.62 * dome * (0.78 + 0.30 * smoothstep(0.06, 0.52, v));
    }

    // Taper jawline gracefully toward chin
    const jawTaper = 1.0 - 0.24 * (1 - smoothstep(0.05, 0.45, v)) * (1 - front * 0.4);
    rx *= jawTaper;

    // Slight forward sweep of chin & heroic faceplate
    let zShift = 0.04 * smoothstep(0.05, 0.35, v) * (1 - smoothstep(0.65, 0.96, v));

    // Occipital back of helmet curves sleekly backward
    rz += 0.05 * back * gauss(v, 0.62, 0.22);

    // 1. Sculpted Eye Socket Recesses (twin indentations at phi ≈ ±0.45, v ≈ 0.52)
    const eyeSocketL = gauss(phi, 0.46, 0.21) * gauss(v, 0.51, 0.10);
    const eyeSocketR = gauss(phi, -0.46, 0.21) * gauss(v, 0.51, 0.10);
    const eyeRecess = (eyeSocketL + eyeSocketR) * 0.068;

    // 2. Sculpted Brow Ridge just above the eyes (v ≈ 0.62)
    const browRidge = (gauss(phi, 0.44, 0.24) + gauss(phi, -0.44, 0.24)) * gauss(v, 0.62, 0.055) * 0.042;

    // 3. Sculpted Cheekbone Planes below eyes (v ≈ 0.37, phi ≈ ±0.64)
    const cheeks = (gauss(phi, 0.64, 0.25) + gauss(phi, -0.64, 0.25)) * gauss(v, 0.37, 0.11) * 0.042;

    // 4. Sculpted Nose Bridge Ridge along front centerline (phi ≈ 0, v ≈ 0.35..0.56)
    const noseBridge = gauss(absPhi, 0, 0.14) * gauss(v, 0.45, 0.11) * 0.055;

    // 5. Sculpted Heroic Mouthplate & Chin Bevel (v ≈ 0.22 & v ≈ 0.10)
    const mouthGroove = gauss(absPhi, 0, 0.26) * gauss(v, 0.23, 0.025) * -0.022;
    const chinProtrusion = gauss(absPhi, 0, 0.28) * gauss(v, 0.11, 0.065) * 0.042;

    const rMod = browRidge + cheeks + noseBridge + mouthGroove + chinProtrusion - eyeRecess;

    out.x = sinP * (rx + rMod * 0.6);
    out.y = y;
    out.z = cosP * (rz + rMod) + zShift;
  });
}

/**
 * High-poly sculpted Ultraman Dyna Anatomical Torso Mesh (~4,500 smooth triangles)
 * Single seamless sculpt with broad hero chest, distinct pectoral mounds, central sternum
 * valley for the Color Timer, lats, narrow waist, and subtle 6-pack abs!
 */
export function createSculptedDynaTorsoGeo() {
  return createAnatomicalLoft(60, 46, (phi, v, out) => {
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    const front = Math.max(0, cosP);
    const back = Math.max(0, -cosP);
    const absPhi = Math.abs(phi);

    const y = v * 2.12;

    // Base V-taper width (rx) and chest-to-back depth (rz)
    let rx =
      0.66 +
      0.48 * smoothstep(0.08, 0.74, v) -
      0.72 * smoothstep(0.78, 1.0, v);
    let rz =
      0.54 +
      0.30 * smoothstep(0.10, 0.72, v) -
      0.44 * smoothstep(0.80, 1.0, v);

    // Broad muscular lats widening the upper torso sides
    const lats = gauss(absPhi, Math.PI * 0.56, 0.36) * gauss(v, 0.66, 0.18) * 0.13;
    rx += lats;

    // Sculpted Twin Pectoral Mounds + Central Sternum Valley (v ≈ 0.68)
    const pecL = gauss(phi, 0.44, 0.32) * gauss(v, 0.69, 0.13);
    const pecR = gauss(phi, -0.44, 0.32) * gauss(v, 0.69, 0.13);
    const pecBulge = (pecL + pecR) * 0.14;
    const sternumDip = gauss(absPhi, 0, 0.16) * gauss(v, 0.67, 0.13) * -0.045;

    // Collarbone / Trapezius ridge (v ≈ 0.87)
    const clavicle = gauss(v, 0.86, 0.05) * front * 0.035;

    // Sculpted 6-Pack Abdominal Contours (front lower torso)
    const absRow1 = gauss(v, 0.46, 0.045);
    const absRow2 = gauss(v, 0.33, 0.045);
    const absRow3 = gauss(v, 0.20, 0.045);
    const absSides = (gauss(phi, 0.22, 0.14) + gauss(phi, -0.22, 0.14)) * (absRow1 + absRow2 + absRow3) * 0.032;

    // Back Shoulder Blades (Scapulae) + Spine Valley
    const scapula = (gauss(absPhi, Math.PI - 0.42, 0.28)) * gauss(v, 0.72, 0.14) * 0.095;
    const spineValley = gauss(Math.PI - absPhi, 0, 0.14) * smoothstep(0.1, 0.82, v) * -0.05;

    // Natural slight S-curve posture of human spine
    const zPosture = 0.05 * Math.sin(v * Math.PI);

    const zAdd = pecBulge + sternumDip + clavicle + absSides + scapula + spineValley;

    out.x = sinP * rx;
    out.y = y;
    out.z = cosP * (rz + zAdd) + zPosture;
  });
}

/**
 * High-poly sculpted anatomical limb segments (non-circular bicep/tricep, forearm, quad/hamstring, calf!)
 */
export function createSculptedLimbGeo(type, length) {
  return createAnatomicalLoft(28, 22, (phi, v, out) => {
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    // v = 0 is bottom (-length), v = 1 is top (0)
    const y = (v - 1) * length;

    let rx = 0.24;
    let rz = 0.24;

    if (type === 'upperArm') {
      // Top deltoid flare -> muscular bicep (+Z) & tricep (-Z) -> elbow taper
      const base = 0.21 + 0.09 * Math.sin(v * Math.PI) + 0.04 * smoothstep(0.6, 1.0, v);
      const bicep = Math.max(0, cosP) * gauss(v, 0.56, 0.22) * 0.055;
      const tricep = Math.max(0, -cosP) * gauss(v, 0.62, 0.22) * 0.05;
      rx = base * 0.94;
      rz = base + bicep + tricep;
    } else if (type === 'forearm') {
      // Tapered wrist (v=0) -> muscular upper forearm (v=0.72) -> elbow join
      const base = 0.155 + 0.105 * smoothstep(0.0, 0.72, v) - 0.03 * smoothstep(0.75, 1.0, v);
      const brachio = Math.max(0, cosP) * gauss(v, 0.72, 0.22) * 0.032;
      rx = base * 0.92;
      rz = base * 1.04 + brachio;
    } else if (type === 'thigh') {
      // Knee (v=0) -> massive athletic quad (+Z) & hamstring (-Z) -> hip (v=1)
      const base = 0.255 + 0.13 * smoothstep(0.0, 0.85, v);
      const quad = Math.max(0, cosP) * gauss(v, 0.55, 0.26) * 0.075;
      const ham = Math.max(0, -cosP) * gauss(v, 0.62, 0.26) * 0.06;
      rx = base * 0.98;
      rz = base + quad + ham;
    } else if (type === 'shin') {
      // Ankle (v=0) -> high sculpted calf muscle (-Z) -> knee (v=1)
      const base = 0.185 + 0.095 * smoothstep(0.05, 0.68, v) - 0.02 * smoothstep(0.75, 1.0, v);
      const calf = Math.max(0, -cosP) * gauss(v, 0.62, 0.20) * 0.088;
      const shinBone = Math.max(0, cosP) * gauss(v, 0.5, 0.35) * 0.022;
      rx = base * 0.94;
      rz = base + calf + shinBone;
    }

    out.x = sinP * rx;
    out.y = y;
    out.z = cosP * rz;
  });
}
