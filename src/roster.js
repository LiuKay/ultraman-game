// Hero (Ultraman) & Kaiju Roster Definitions for real-time 3D character switching

export const ROSTER_STORAGE_KEY = 'ultraman-dyna-roster-v1';

export const HERO_ROSTER = [
  {
    id: 'dyna_flash',
    shortName: '戴拿·闪亮',
    cnName: '戴拿奥特曼',
    enName: 'ULTRAMAN DYNA',
    typeTag: 'FLASH TYPE · 闪亮型',
    badge: '⚡ 经典',
    portrait: 'images/roster/dyna_flash.webp',
    modelPath: 'models/ultraman-dyna.glb',
    originOnly: false,
    expectedBytes: 479228,
    stripMeshPatterns: [],
    useStickerPoses: true,
    photoPoses: [
      { id: 'solgent', label: '⚡ 索尔捷特光线', tip: '和戴拿一起摆 L / 十字光线姿势！', glow: 'rgba(56, 232, 255, 0.52)', image: 'images/dyna-poses/solgent.webp', drawW: 318, drawH: 477, offsetX: 16, offsetY: 16 },
      { id: 'flasher', label: '✊ 闪光高举右拳', tip: '和戴拿一起高举拳头变身！', glow: 'rgba(255, 224, 92, 0.55)', image: 'images/dyna-poses/flasher.webp', drawW: 318, drawH: 477, offsetX: 18, offsetY: 16 },
      { id: 'hero', label: '👍 戴拿点赞合影', tip: '站在左侧和戴拿一起竖起大拇指比酷！', glow: 'rgba(92, 218, 255, 0.52)', image: 'images/dyna-poses/hero.webp', drawW: 324, drawH: 486, offsetX: 14, offsetY: 12 },
    ],
    beamName: '索尔捷特光线',
    energyLabel: 'SOLGENT 必杀星能',
    accentCss: '#38e8ff',
    beamColors: {
      core: 0xffffff,
      sheath: 0x00d8ff,
      halo: 0x0066ff,
      flare: 0x8ef7ff,
      rings: [0xffffff, 0x00eaff, 0xffdf5e],
      light: 0x3ae8ff,
      shield: 0x38e8ff,
    },
    slashColors: {
      small: 0xffb800,
      smallGlow: 0xfff078,
      big: 0x00d9ff,
      bigGlow: 0x6ef6ff,
    },
  },
  {
    id: 'tiga_multi',
    shortName: '迪迦·复合',
    cnName: '迪迦奥特曼',
    enName: 'ULTRAMAN TIGA',
    typeTag: 'MULTI TYPE · 复合型',
    badge: '✨ 超古代',
    portrait: 'images/roster/tiga_multi.webp',
    modelPath: 'models/ultraman_tiga.glb',
    originOnly: true,
    expectedBytes: 903000,
    stripMeshPatterns: [],
    useStickerPoses: true,
    photoPoses: [
      { id: 'solgent', label: '⚡ 哉佩利敖光线', tip: '和迪迦一起摆 L / 十字光线姿势！', glow: 'rgba(192, 132, 252, 0.54)', image: 'images/hero-poses/tiga_multi/beam.webp', drawW: 318, drawH: 477, offsetX: 16, offsetY: 16 },
      { id: 'flasher', label: '✊ 迪迦高举右拳', tip: '和迪迦一起高举右拳变身！', glow: 'rgba(255, 224, 102, 0.54)', image: 'images/hero-poses/tiga_multi/rise.webp', drawW: 318, drawH: 477, offsetX: 18, offsetY: 16 },
      { id: 'hero', label: '👍 迪迦点赞合影', tip: '站在左侧和迪迦一起竖起大拇指比酷！', glow: 'rgba(176, 114, 255, 0.52)', image: 'images/hero-poses/tiga_multi/hero.webp', drawW: 324, drawH: 486, offsetX: 14, offsetY: 12 },
    ],
    beamName: '哉佩利敖光线',
    energyLabel: 'ZEPERION 必杀星能',
    accentCss: '#c084fc',
    beamColors: {
      core: 0xffffff,
      sheath: 0xb072ff,
      halo: 0x4c28e8,
      flare: 0xe6ccff,
      rings: [0xffffff, 0xc084fc, 0xffe478],
      light: 0xb072ff,
      shield: 0xc084fc,
    },
    slashColors: {
      small: 0xc084fc,
      smallGlow: 0xf3e8ff,
      big: 0x7c3aed,
      bigGlow: 0xddd6fe,
    },
  },
  {
    id: 'zero_beyond',
    shortName: '无限赛罗',
    cnName: '赛罗奥特曼',
    enName: 'ULTRAMAN ZERO',
    typeTag: 'ZERO BEYOND · 无限形态',
    badge: '⚔️ 双头镖',
    portrait: 'images/roster/zero_beyond.webp',
    modelPath: 'models/ultraman_zero__beyond.glb',
    originOnly: true,
    expectedBytes: 984000,
    stripMeshPatterns: [],
    useStickerPoses: true,
    photoPoses: [
      { id: 'solgent', label: '⚡ 双生赛罗射线', tip: '和无限赛罗一起摆 L / 十字光线姿势！', glow: 'rgba(86, 240, 255, 0.54)', image: 'images/hero-poses/zero_beyond/beam.webp', drawW: 318, drawH: 477, offsetX: 16, offsetY: 16 },
      { id: 'flasher', label: '✊ 赛罗高举右拳', tip: '和无限赛罗一起高举拳头出击！', glow: 'rgba(192, 132, 252, 0.52)', image: 'images/hero-poses/zero_beyond/rise.webp', drawW: 318, drawH: 477, offsetX: 18, offsetY: 16 },
      { id: 'hero', label: '👍 赛罗点赞合影', tip: '站在左侧和无限赛罗一起竖起大拇指比酷！', glow: 'rgba(86, 240, 255, 0.52)', image: 'images/hero-poses/zero_beyond/hero.webp', drawW: 324, drawH: 486, offsetX: 14, offsetY: 12 },
    ],
    beamName: '双生赛罗射线',
    energyLabel: 'ZERO BEYOND 星能',
    accentCss: '#56f0ff',
    beamColors: {
      core: 0xffffff,
      sheath: 0x38f2ff,
      halo: 0x7e3af2,
      flare: 0xbaf9ff,
      rings: [0xffffff, 0x38f2ff, 0xc084fc],
      light: 0x38f2ff,
      shield: 0x56f0ff,
    },
    slashColors: {
      small: 0x38f2ff,
      smallGlow: 0xd8fdff,
      big: 0x9333ea,
      bigGlow: 0x7df6ff,
    },
  },
  {
    id: 'ginga',
    shortName: '银河奥特曼',
    cnName: '银河奥特曼',
    enName: 'ULTRAMAN GINGA',
    typeTag: 'GALAXY · 未来之光',
    badge: '💎 水晶',
    portrait: 'images/roster/ginga.webp',
    modelPath: 'models/ginga.glb',
    originOnly: true,
    expectedBytes: 820000,
    // Strip the detached floating Ginga Spark Lance mesh so Ginga centers & scales cleanly
    stripMeshPatterns: [/HHQ/i],
    useStickerPoses: true,
    photoPoses: [
      { id: 'solgent', label: '⚡ 银河十字光线', tip: '和银河一起摆 L / 十字光线姿势！', glow: 'rgba(56, 189, 248, 0.56)', image: 'images/hero-poses/ginga/beam.webp', drawW: 318, drawH: 477, offsetX: 16, offsetY: 16 },
      { id: 'flasher', label: '✊ 银河高举右拳', tip: '和银河一起高举拳头变身！', glow: 'rgba(96, 165, 250, 0.54)', image: 'images/hero-poses/ginga/rise.webp', drawW: 318, drawH: 477, offsetX: 18, offsetY: 16 },
      { id: 'hero', label: '👍 银河点赞合影', tip: '站在左侧和银河一起竖起大拇指比酷！', glow: 'rgba(56, 232, 255, 0.54)', image: 'images/hero-poses/ginga/hero.webp', drawW: 324, drawH: 486, offsetX: 14, offsetY: 12 },
    ],
    beamName: '银河十字光线',
    energyLabel: 'GINGA CROSS 星能',
    accentCss: '#38bdf8',
    beamColors: {
      core: 0xffffff,
      sheath: 0x1cb5ff,
      halo: 0x0048ff,
      flare: 0x99e9ff,
      rings: [0xffffff, 0x38bdf8, 0x93c5fd],
      light: 0x1cb5ff,
      shield: 0x38bdf8,
    },
    slashColors: {
      small: 0x38bdf8,
      smallGlow: 0xe0f2fe,
      big: 0x2563eb,
      bigGlow: 0x7dd3fc,
    },
  },
  {
    id: 'dyna_strong',
    shortName: '戴拿·强壮',
    cnName: '戴拿·强壮型',
    enName: 'ULTRAMAN DYNA',
    typeTag: 'STRONG TYPE · 强壮型',
    badge: '🔥 炽焰',
    portrait: 'images/roster/dyna_strong.webp',
    modelPath: 'models/dyna_strong.glb',
    originOnly: true,
    expectedBytes: 2573000,
    stripMeshPatterns: [],
    useStickerPoses: true,
    photoPoses: [
      { id: 'solgent', label: '⚡ 加尔奈特轰炸', tip: '和戴拿强壮型一起摆 L / 十字光线姿势！', glow: 'rgba(255, 107, 74, 0.55)', image: 'images/hero-poses/dyna_strong/beam.webp', drawW: 318, drawH: 477, offsetX: 16, offsetY: 16 },
      { id: 'flasher', label: '✊ 强壮高举右拳', tip: '和戴拿强壮型一起高举重拳！', glow: 'rgba(255, 196, 72, 0.55)', image: 'images/hero-poses/dyna_strong/rise.webp', drawW: 318, drawH: 477, offsetX: 18, offsetY: 16 },
      { id: 'hero', label: '👍 强壮点赞合影', tip: '站在左侧和戴拿强壮型一起竖起大拇指比酷！', glow: 'rgba(255, 122, 69, 0.52)', image: 'images/hero-poses/dyna_strong/hero.webp', drawW: 324, drawH: 486, offsetX: 14, offsetY: 12 },
    ],
    beamName: '加尔奈特轰炸',
    energyLabel: 'GARNATE 必杀星能',
    accentCss: '#ff6b4a',
    beamColors: {
      core: 0xfff8e6,
      sheath: 0xff5a1f,
      halo: 0xcc1820,
      flare: 0xffb366,
      rings: [0xfff3c4, 0xff6b2b, 0xffd166],
      light: 0xff5a1f,
      shield: 0xff7a45,
    },
    slashColors: {
      small: 0xff6229,
      smallGlow: 0xffd180,
      big: 0xff1e42,
      bigGlow: 0xffdf78,
    },
  },
  {
    id: 'dyna_miracle',
    shortName: '戴拿·奇迹',
    cnName: '戴拿·奇迹型',
    enName: 'ULTRAMAN DYNA',
    typeTag: 'MIRACLE TYPE · 奇迹型',
    badge: '🌌 星海',
    portrait: 'images/roster/dyna_miracle.webp',
    modelPath: 'models/dyna_miracle.glb',
    originOnly: true,
    expectedBytes: 2903000,
    stripMeshPatterns: [],
    useStickerPoses: true,
    photoPoses: [
      { id: 'solgent', label: '⚡ 立波留姆光波', tip: '和戴拿奇迹型一起摆 L / 十字光线姿势！', glow: 'rgba(96, 165, 250, 0.55)', image: 'images/hero-poses/dyna_miracle/beam.webp', drawW: 318, drawH: 477, offsetX: 16, offsetY: 16 },
      { id: 'flasher', label: '✊ 奇迹高举右拳', tip: '和戴拿奇迹型一起高举右拳变身！', glow: 'rgba(129, 140, 248, 0.54)', image: 'images/hero-poses/dyna_miracle/rise.webp', drawW: 318, drawH: 477, offsetX: 18, offsetY: 16 },
      { id: 'hero', label: '👍 奇迹点赞合影', tip: '站在左侧和戴拿奇迹型一起竖起大拇指比酷！', glow: 'rgba(96, 165, 250, 0.54)', image: 'images/hero-poses/dyna_miracle/hero.webp', drawW: 324, drawH: 486, offsetX: 14, offsetY: 12 },
    ],
    beamName: '立波留姆光波',
    energyLabel: 'REVOLIUM 必杀星能',
    accentCss: '#60a5fa',
    beamColors: {
      core: 0xffffff,
      sheath: 0x3b82f6,
      halo: 0x4f46e5,
      flare: 0x93c5fd,
      rings: [0xffffff, 0x60a5fa, 0x818cf8],
      light: 0x3b82f6,
      shield: 0x60a5fa,
    },
    slashColors: {
      small: 0x3b82f6,
      smallGlow: 0xbfdbfe,
      big: 0x6366f1,
      bigGlow: 0xa5b4fc,
    },
  },
];

export const KAIJU_ROSTER = [
  {
    id: 'gomora_3d',
    shortName: '哥莫拉',
    cnName: '古代怪兽 · 哥莫拉',
    enName: 'GOMORA',
    tagPrefix: '古代怪兽',
    badge: '🦖 3D 经典',
    portrait: 'images/roster/gomora_3d.webp',
    modelPath: 'models/gomora.glb',
    originOnly: true,
    expectedBytes: 454200,
    targetHeight: 8.8,
    heightSpec: '40 米',
    weightSpec: '20,000 吨',
    skillSpec: '巨石投掷 · 超振动波',
    accentCss: '#ff7a2f',
    beamCore: 0xfff3c4,
    beamColor: 0xff4e14,
    ringColor: 0xff5a14,
    boulderColor: 0x5c4c45,
    boulderEmissive: 0xff4e14,
  },
  {
    id: 'five_king',
    shortName: '五帝王',
    cnName: '超合体怪兽 · 五帝王',
    enName: 'FIVE KING',
    tagPrefix: '超合体怪兽',
    badge: '👁️ 巨眼魔翼',
    portrait: 'images/roster/five_king.webp',
    modelPath: 'models/kaiju_five_king.glb',
    originOnly: true,
    expectedBytes: 1113000,
    targetHeight: 9.0,
    heightSpec: '75 米',
    weightSpec: '55,000 吨',
    skillSpec: '美尔巴魔翼 · 眼Q光弹 · 五帝毁灭波',
    accentCss: '#c04dff',
    beamCore: 0xffd6ff,
    beamColor: 0xb026ff,
    ringColor: 0xc04dff,
    boulderColor: 0x452b58,
    boulderEmissive: 0xb026ff,
  },
  {
    id: 'vulcan_classic',
    shortName: '熔岩巨兽',
    cnName: '熔岩巨兽 · 经典版',
    enName: 'VULCAN-GOMORA',
    tagPrefix: '古代怪兽',
    badge: '🌋 复古方块',
    portrait: 'images/roster/vulcan_classic.webp',
    modelPath: null,
    originOnly: false,
    expectedBytes: 0,
    targetHeight: 9.0,
    heightSpec: '65 米',
    weightSpec: '20,000 吨',
    skillSpec: '巨石投掷 · 熔岩射线',
    accentCss: '#ff5a14',
    beamCore: 0xfff3c4,
    beamColor: 0xff4e14,
    ringColor: 0xff5a14,
    boulderColor: 0x5c4c45,
    boulderEmissive: 0xff4e14,
  },
];

export function getHeroById(id) {
  return HERO_ROSTER.find((h) => h.id === id) || HERO_ROSTER[0];
}

export function getKaijuById(id) {
  return KAIJU_ROSTER.find((k) => k.id === id) || KAIJU_ROSTER[0];
}

export function loadSavedRosterSelection() {
  const fallback = { heroId: HERO_ROSTER[0].id, kaijuId: KAIJU_ROSTER[0].id };
  try {
    const saved = JSON.parse(window.localStorage.getItem(ROSTER_STORAGE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return fallback;
    return {
      heroId: HERO_ROSTER.some((h) => h.id === saved.heroId) ? saved.heroId : fallback.heroId,
      kaijuId: KAIJU_ROSTER.some((k) => k.id === saved.kaijuId) ? saved.kaijuId : fallback.kaijuId,
    };
  } catch {
    return fallback;
  }
}

export function saveRosterSelection(heroId, kaijuId) {
  try {
    window.localStorage.setItem(ROSTER_STORAGE_KEY, JSON.stringify({ heroId, kaijuId }));
  } catch {
    // Storage may be restricted in private mode
  }
}
