// Giriş / çıkış / döngü animasyonları. Her biri ilerlemeye göre dönüşüm farkı üretir.
// state: { dx, dy (kare oranı), scale, sx, sy, rot (derece), opacity, mask [x0,y0,x1,y1] (yerel, y aşağı), blur (px), hue }

export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutBack = (t) => { const c1 = 1.70158; const c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
export const easeOutElastic = (t) => (t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1);
export const easeOutBounce = (x) => {
  const n1 = 7.5625; const d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
};

export function identityState() {
  return { dx: 0, dy: 0, scale: 1, sx: 1, sy: 1, rot: 0, opacity: 1, mask: [0, 0, 1, 1], blur: 0, hue: 0 };
}

// p: 0 => başlangıç (görünmez taraf), 1 => tam görünür
const IN = {
  fadeIn: (p, s) => { s.opacity *= easeOutCubic(p); },
  scaleUp1: (p, s) => { s.scale *= Math.max(0, easeOutBack(p)); },
  scaleUp2: (p, s) => { const e = easeOutCubic(p); s.scale *= 1.6 - 0.6 * e; s.opacity *= e; },
  scaleDown1: (p, s) => { const e = easeOutCubic(p); s.scale *= 0.6 + 0.4 * e; s.opacity *= e; },
  slideUp1: (p, s) => { const e = easeOutCubic(p); s.dy += (1 - e) * 0.15; s.opacity *= e; },
  slideUp2: (p, s) => { const e = easeOutCubic(p); s.dy += (1 - e) * 1.1; },
  slideDown1: (p, s) => { const e = easeOutCubic(p); s.dy -= (1 - e) * 0.15; s.opacity *= e; },
  slideDown2: (p, s) => { const e = easeOutCubic(p); s.dy -= (1 - e) * 1.1; },
  slideLeft1: (p, s) => { const e = easeOutCubic(p); s.dx += (1 - e) * 0.15; s.opacity *= e; },
  slideLeft2: (p, s) => { const e = easeOutCubic(p); s.dx += (1 - e) * 1.1; },
  slideRight1: (p, s) => { const e = easeOutCubic(p); s.dx -= (1 - e) * 0.15; s.opacity *= e; },
  slideRight2: (p, s) => { const e = easeOutCubic(p); s.dx -= (1 - e) * 1.1; },
  revealUp1: (p, s) => { s.mask[1] = 1 - easeOutCubic(p); },
  revealUp2: (p, s) => { const e = easeOutCubic(p); s.mask[1] = 1 - e; s.dy += (1 - e) * 0.08; },
  revealDown1: (p, s) => { s.mask[3] = easeOutCubic(p); },
  revealDown2: (p, s) => { const e = easeOutCubic(p); s.mask[3] = e; s.dy -= (1 - e) * 0.08; },
  revealLeft1: (p, s) => { s.mask[0] = 1 - easeOutCubic(p); },
  revealLeft2: (p, s) => { const e = easeOutCubic(p); s.mask[0] = 1 - e; s.dx += (1 - e) * 0.08; },
  revealRight1: (p, s) => { s.mask[2] = easeOutCubic(p); },
  revealRight2: (p, s) => { const e = easeOutCubic(p); s.mask[2] = e; s.dx -= (1 - e) * 0.08; },
  revealCenter: (p, s) => { const e = easeOutCubic(p) / 2; s.mask[0] = 0.5 - e; s.mask[2] = 0.5 + e; },
  swirlFwd: (p, s) => { const e = easeOutCubic(p); s.rot -= (1 - e) * 360; s.scale *= e; s.opacity *= Math.min(1, p * 2); },
  swirlBwd: (p, s) => { const e = easeOutCubic(p); s.rot += (1 - e) * 360; s.scale *= e; s.opacity *= Math.min(1, p * 2); },
  pop: (p, s) => { s.scale *= Math.max(0, easeOutElastic(p)); },
  drop: (p, s) => { s.dy -= (1 - easeOutBounce(p)) * 0.6; s.opacity *= Math.min(1, p * 3); },
  blurIn: (p, s) => { const e = easeOutCubic(p); s.blur += (1 - e) * 40; s.opacity *= e; },
  flipIn: (p, s) => { s.sx *= Math.max(0.001, Math.abs(Math.cos((1 - easeOutCubic(p)) * Math.PI / 2))); },
  flipInV: (p, s) => { s.sy *= Math.max(0.001, Math.abs(Math.cos((1 - easeOutCubic(p)) * Math.PI / 2))); },
  stretchIn: (p, s) => { const e = easeOutBack(p); s.sx *= Math.max(0, e); s.sy *= Math.max(0, 2 - e); s.opacity *= Math.min(1, p * 2); },
  spinIn: (p, s) => { const e = easeOutBack(p); s.rot += (1 - e) * 90; s.opacity *= Math.min(1, p * 2); },
  glitchIn: (p, s, seed) => {
    if (p < 1) {
      const r = Math.sin(seed * 999 + Math.floor(p * 18) * 12.9898) * 43758.5453;
      const n = r - Math.floor(r);
      s.dx += (n - 0.5) * 0.06 * (1 - p);
      s.opacity *= n > 0.35 || p > 0.8 ? 1 : 0;
      s.hue += (n - 0.5) * 120 * (1 - p);
    }
  },
  zoomBlurIn: (p, s) => { const e = easeOutCubic(p); s.scale *= 1 + (1 - e) * 0.5; s.blur += (1 - e) * 25; s.opacity *= e; },
};

export const IN_ANIMS = [
  ['fadeIn', 'Belirme'], ['scaleUp1', 'Büyüyerek 1'], ['scaleUp2', 'Büyüyerek 2'], ['scaleDown1', 'Küçülerek'],
  ['slideUp1', 'Yukarı kay 1'], ['slideUp2', 'Yukarı kay 2'], ['slideDown1', 'Aşağı kay 1'], ['slideDown2', 'Aşağı kay 2'],
  ['slideLeft1', 'Sola kay 1'], ['slideLeft2', 'Sola kay 2'], ['slideRight1', 'Sağa kay 1'], ['slideRight2', 'Sağa kay 2'],
  ['revealUp1', 'Yukarı açıl 1'], ['revealUp2', 'Yukarı açıl 2'], ['revealDown1', 'Aşağı açıl 1'], ['revealDown2', 'Aşağı açıl 2'],
  ['revealLeft1', 'Sola açıl 1'], ['revealLeft2', 'Sola açıl 2'], ['revealRight1', 'Sağa açıl 1'], ['revealRight2', 'Sağa açıl 2'],
  ['revealCenter', 'Ortadan açıl'], ['swirlFwd', 'Girdap ileri'], ['swirlBwd', 'Girdap geri'], ['pop', 'Fırla'], ['drop', 'Düş & zıpla'],
  ['blurIn', 'Bulanıktan net'], ['flipIn', 'Yatay çevir'], ['flipInV', 'Dikey çevir'], ['stretchIn', 'Esneyerek'], ['spinIn', 'Dönerek'],
  ['glitchIn', 'Glitch'], ['zoomBlurIn', 'Zoom bulanık'],
].map(([id, name]) => ({ id, name }));

export const OUT_ANIMS = IN_ANIMS.map((a) => ({ id: a.id, name: a.name.replace('Belirme', 'Kaybolma') }));

const LOOP = {
  pulse: (t, s, k) => { s.scale *= 1 + Math.sin(t * Math.PI * 2 * k) * 0.06; },
  breathe: (t, s, k) => { s.scale *= 1 + Math.sin(t * Math.PI * 2 * 0.5 * k) * 0.03; s.opacity *= 0.85 + 0.15 * (0.5 + 0.5 * Math.sin(t * Math.PI * k)); },
  shake: (t, s, k) => { s.dx += Math.sin(t * 50 * k) * 0.006; s.dy += Math.cos(t * 43 * k) * 0.006; },
  wiggle: (t, s, k) => { s.rot += Math.sin(t * Math.PI * 4 * k) * 6; },
  float: (t, s, k) => { s.dy += Math.sin(t * Math.PI * k) * 0.02; },
  spin: (t, s, k) => { s.rot += t * 120 * k; },
  swing: (t, s, k) => { s.rot += Math.sin(t * Math.PI * 2 * k * 0.6) * 12; },
  heartbeat: (t, s, k) => { const ph = (t * k) % 1; s.scale *= 1 + (ph < 0.15 ? Math.sin(ph / 0.15 * Math.PI) * 0.12 : ph < 0.35 && ph > 0.2 ? Math.sin((ph - 0.2) / 0.15 * Math.PI) * 0.08 : 0); },
  flicker: (t, s, k) => { const r = Math.sin(Math.floor(t * 20 * k) * 12.9898) * 43758.5453; s.opacity *= (r - Math.floor(r)) > 0.15 ? 1 : 0.2; },
  bounce: (t, s, k) => { s.dy -= Math.abs(Math.sin(t * Math.PI * 1.5 * k)) * 0.04; },
  jelly: (t, s, k) => { const v = Math.sin(t * Math.PI * 3 * k) * 0.06; s.sx *= 1 + v; s.sy *= 1 - v; },
  rainbow: (t, s, k) => { s.hue += (t * 180 * k) % 360; },
  orbit: (t, s, k) => { s.dx += Math.cos(t * Math.PI * k) * 0.02; s.dy += Math.sin(t * Math.PI * k) * 0.02; },
  zoomPulse: (t, s, k) => { const ph = (t * k) % 1; s.scale *= 1 + Math.pow(1 - ph, 4) * 0.12; },
};

export const LOOP_ANIMS = [
  ['pulse', 'Nabız'], ['breathe', 'Nefes'], ['shake', 'Titreme'], ['wiggle', 'Kıpırdama'], ['float', 'Süzülme'], ['spin', 'Dönme'],
  ['swing', 'Sallanma'], ['heartbeat', 'Kalp atışı'], ['flicker', 'Yanıp sönme'], ['bounce', 'Zıplama'], ['jelly', 'Jöle'],
  ['rainbow', 'Gökkuşağı'], ['orbit', 'Yörünge'], ['zoomPulse', 'Ritim zoom'],
].map(([id, name]) => ({ id, name }));

// FAZ I6: zamanlama eğrisi (animasyonun kendi yumuşatmasının önüne uygulanır)
export const ANIM_TIMINGS = [['', 'Varsayılan'], ['easeIn', 'Yavaş başla'], ['easeOut', 'Hızlı başla'], ['smooth', 'Yumuşak'], ['snappy', 'Keskin']];
const TIMING = {
  easeIn: (p) => p * p,
  easeOut: (p) => 1 - (1 - p) * (1 - p),
  smooth: (p) => p * p * (3 - 2 * p),
  snappy: (p) => 1 - Math.pow(1 - p, 4),
};
const timed = (a, p) => (a?.ease && TIMING[a.ease] ? TIMING[a.ease](p) : p);

// Giriş + çıkış birlikte (kombo) hazırları
export const ANIM_COMBOS = [
  { id: 'fade', name: 'Belir · kaybol', in: 'fadeIn', out: 'fadeIn' },
  { id: 'popfade', name: 'Fırla · kaybol', in: 'pop', out: 'fadeIn' },
  { id: 'slideLR', name: 'Soldan gel · sağa git', in: 'slideRight1', out: 'slideRight1' },
  { id: 'slideUp', name: 'Aşağıdan gel · yukarı git', in: 'slideUp1', out: 'slideDown1' },
  { id: 'zoom', name: 'Büyü · küçül', in: 'scaleUp1', out: 'scaleUp1' },
  { id: 'blur', name: 'Bulanık gir · çık', in: 'blurIn', out: 'blurIn' },
  { id: 'spin', name: 'Dönerek gir · çık', in: 'swirlFwd', out: 'swirlBwd' },
];

// local: öğe başından itibaren saniye; duration: öğe süresi
export function animState(anim, local, duration, seed = 0) {
  const s = identityState();
  if (!anim) return s;
  const inA = anim.in;
  const outA = anim.out;
  if (inA?.type && IN[inA.type]) {
    const d = Math.max(0.05, Math.min(inA.duration || 0.5, duration));
    if (local < d) IN[inA.type](timed(inA, Math.max(0, local / d)), s, seed);
  }
  if (outA?.type && IN[outA.type]) {
    const d = Math.max(0.05, Math.min(outA.duration || 0.5, duration));
    const rem = duration - local;
    if (rem < d) IN[outA.type](timed(outA, Math.max(0, rem / d)), s, seed + 1);
  }
  if (anim.loop?.type && LOOP[anim.loop.type]) {
    LOOP[anim.loop.type](local, s, anim.loop.speed || 1);
  }
  return s;
}
