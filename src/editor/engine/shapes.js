// FAZ C3 / C5 / C2: genişletilmiş şekiller, sticker'lar (emoji + oyun rozetleri) ve
// kendi ürettiğimiz animasyonlu efekt katmanları (patlama, hitmarker, konfeti…).
// Hepsi vektörden, istenen çözünürlükte çizilir: 4K dışa aktarmada da keskin, telif sorunu yok.

const TAU = Math.PI * 2;

// ---------------- katalog ----------------
export const SHAPE_GROUPS = [
  ['basic', 'Temel', [
    ['rect', 'Kare'], ['roundrect', 'Yuvarlak kare'], ['circle', 'Daire'], ['triangle', 'Üçgen'], ['pentagon', 'Beşgen'], ['hexagon', 'Altıgen'],
    ['polygon', 'Çokgen'], ['star', 'Yıldız'], ['heart', 'Kalp'], ['line', 'Çizgi'], ['ring', 'Halka'], ['frame', 'Çerçeve'],
  ]],
  ['marks', 'İşaretler', [
    ['arrow', 'Ok'], ['arrowDouble', 'Çift ok'], ['arrowCurved', 'Kavisli ok'], ['plus', 'Artı'], ['cross', 'Çarpı'], ['check', 'Onay'],
    ['crosshair', 'Nişangah'], ['exclaim', 'Ünlem'], ['question', 'Soru'], ['scribble', 'Vurgu halkası'], ['lookHere', 'Buraya bak'],
  ]],
  ['bubbles', 'Balonlar', [['bubble', 'Konuşma'], ['thought', 'Düşünce'], ['shout', 'Bağırma']]],
];

export const STICKER_GROUPS = [
  ['game', 'Oyun', [
    ['badge:GG', 'GG'], ['badge:ACE', 'ACE'], ['badge:CLUTCH', 'CLUTCH'], ['badge:1v5', '1v5'], ['badge:MVP', 'MVP'], ['badge:HEADSHOT', 'HEADSHOT'],
    ['badge:EZ', 'EZ'], ['badge:WP', 'WP'], ['badge:NO SCOPE', 'NO SCOPE'], ['badge:DOUBLE KILL', 'DOUBLE KILL'], ['badge:TRIPLE KILL', 'TRIPLE KILL'], ['badge:VICTORY', 'VICTORY'],
  ]],
  ['reaction', 'Tepki', [
    ['emoji:💀', 'Kafatası'], ['emoji:😂', 'Gülme'], ['emoji:😱', 'Şok'], ['emoji:🤯', 'Beyin yandı'], ['emoji:😤', 'Hırs'], ['emoji:🥶', 'Donmuş'],
    ['emoji:🤡', 'Palyaço'], ['emoji:😎', 'Havalı'], ['emoji:🙏', 'Lütfen'], ['emoji:👀', 'Gözler'], ['emoji:🫡', 'Selam'], ['emoji:🤣', 'Kahkaha'],
  ]],
  ['symbols', 'Simgeler', [
    ['emoji:🔥', 'Alev'], ['emoji:👑', 'Taç'], ['emoji:🏆', 'Kupa'], ['emoji:💯', '100'], ['emoji:⚡', 'Şimşek'], ['emoji:💥', 'Patlama'],
    ['emoji:🎯', 'Hedef'], ['emoji:🎮', 'Oyun kolu'], ['emoji:❤️', 'Kalp'], ['emoji:⭐', 'Yıldız'], ['emoji:✅', 'Onay'], ['emoji:❌', 'Çarpı'],
  ]],
  ['text', 'Metin rozeti', [
    ['badge:WOW', 'WOW'], ['badge:NICE', 'NICE'], ['badge:OMG', 'OMG'], ['badge:LOL', 'LOL'], ['badge:BRUH', 'BRUH'], ['badge:SUBSCRIBE', 'ABONE OL'],
  ]],
];

export const FX_SHAPES = [
  ['fx_burst', 'Patlama'], ['fx_hitmarker', 'Hitmarker'], ['fx_shockwave', 'Şok dalgası'], ['fx_confetti', 'Konfeti'], ['fx_sparkle', 'Parıltı'],
  ['fx_flash', 'Flaş'], ['fx_speedlines', 'Hız çizgileri'], ['fx_smoke', 'Duman'], ['fx_killbanner', 'Kill bandı'], ['fx_glitch', 'Glitch bandı'],
];

const ALL_NAMES = Object.fromEntries([
  ...SHAPE_GROUPS.flatMap(([, , list]) => list),
  ...STICKER_GROUPS.flatMap(([, , list]) => list),
  ...FX_SHAPES,
]);
export const shapeName = (kind, s) => (kind === 'emoji' || kind === 'badge' ? s?.text || 'Sticker' : ALL_NAMES[kind] || 'Şekil');

export const isFxShape = (kind) => typeof kind === 'string' && kind.startsWith('fx_');
export const shapeIsAnimated = (s) => !!s && isFxShape(s.kind);

const BADGE_THEMES = {
  GG: ['#22c55e', '#15803d'], ACE: ['#f59e0b', '#b45309'], CLUTCH: ['#ef4444', '#991b1b'], '1v5': ['#a855f7', '#6b21a8'], MVP: ['#eab308', '#a16207'],
  HEADSHOT: ['#ef4444', '#7f1d1d'], VICTORY: ['#facc15', '#ca8a04'], SUBSCRIBE: ['#ef4444', '#b91c1c'],
};

// Bir katalog anahtarından ("badge:GG", "emoji:🔥", "hexagon", "fx_burst") varsayılan şekil verisi
export function shapeFromKey(key) {
  const [kind, ...rest] = String(key).split(':');
  const text = rest.join(':');
  if (kind === 'emoji') return { kind: 'emoji', text, w: 300, h: 300, fill: '#ffffff', fillOpacity: 1, stroke: '#000000', strokeWidth: 0 };
  if (kind === 'badge') {
    const [a, b] = BADGE_THEMES[text] || ['#c6f432', '#65a30d'];
    const label = text === 'SUBSCRIBE' ? 'ABONE OL' : text;
    const w = Math.max(300, 120 + label.length * 70);
    return { kind: 'badge', text: label, w, h: 160, fill: a, fill2: b, textColor: '#ffffff', fillOpacity: 1, stroke: '#000000', strokeWidth: 6, shadow: 0.6 };
  }
  return null;
}

export function extraDefaults(kind) {
  if (isFxShape(kind)) {
    const full = kind === 'fx_flash' || kind === 'fx_speedlines' || kind === 'fx_glitch';
    const banner = kind === 'fx_killbanner';
    return {
      kind, w: full ? 1920 : banner ? 900 : 600, h: full ? 1080 : banner ? 180 : 600,
      fill: kind === 'fx_burst' ? '#ff8a00' : kind === 'fx_hitmarker' ? '#ffffff' : kind === 'fx_killbanner' ? '#ef4444' : '#ffffff',
      fill2: '#ffd400', fillOpacity: 1, stroke: '#000000', strokeWidth: 0, seed: 1, text: banner ? 'ELİMİNE EDİLDİ' : '',
    };
  }
  const sq = ['pentagon', 'hexagon', 'polygon', 'plus', 'cross', 'check', 'crosshair', 'frame', 'scribble', 'exclaim', 'question', 'roundrect'];
  if (sq.includes(kind)) return { w: kind === 'exclaim' ? 140 : 300, h: 300, sides: kind === 'polygon' ? 7 : undefined, radius: kind === 'roundrect' ? 0.22 : 0 };
  if (kind === 'arrowDouble') return { w: 480, h: 180 };
  if (kind === 'arrowCurved') return { w: 420, h: 300 };
  if (kind === 'thought' || kind === 'shout') return { w: 520, h: 320 };
  if (kind === 'lookHere') return { w: 560, h: 360, fill: '#ef4444' };
  return null;
}

export const fxDuration = (kind) => (kind === 'fx_flash' ? 0.6 : kind === 'fx_hitmarker' ? 0.6 : kind === 'fx_killbanner' ? 2.5 : kind === 'fx_confetti' || kind === 'fx_sparkle' || kind === 'fx_speedlines' || kind === 'fx_glitch' ? 3 : 1.5);

// ---------------- yol çizimleri ----------------
function regular(c, w, h, n, rot = -Math.PI / 2) {
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * TAU;
    const x = w / 2 + (Math.cos(a) * w) / 2;
    const y = h / 2 + (Math.sin(a) * h) / 2;
    if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
  }
  c.closePath();
}

function rr(c, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

// Dolgulu yollar: true döner. Çizgi tabanlılar (onay, nişangah…) "stroke" döner.
export function extraPath(c, s, w, h) {
  const m = Math.min(w, h);
  switch (s.kind) {
    case 'roundrect': rr(c, 0, 0, w, h, (s.radius ?? 0.22) * m); return 'fill';
    case 'pentagon': regular(c, w, h, 5); return 'fill';
    case 'hexagon': regular(c, w, h, 6, 0); return 'fill';
    case 'polygon': regular(c, w, h, Math.max(3, Math.min(16, Math.round(s.sides || 7)))); return 'fill';
    case 'plus': {
      const t = m * 0.3;
      c.rect((w - t) / 2, 0, t, h); c.rect(0, (h - t) / 2, w, t);
      return 'fill-nonzero';
    }
    case 'cross': {
      c.save(); c.translate(w / 2, h / 2); c.rotate(Math.PI / 4);
      const t = m * 0.26; const L = Math.hypot(w, h) * 0.62;
      c.rect(-t / 2, -L / 2, t, L); c.rect(-L / 2, -t / 2, L, t);
      c.restore();
      return 'fill-nonzero';
    }
    case 'frame': {
      const t = Math.max(4, m * 0.08);
      rr(c, 0, 0, w, h, (s.radius || 0) * m);
      rr(c, t, t, w - t * 2, h - t * 2, Math.max(0, (s.radius || 0) * m - t));
      return 'fill';
    }
    case 'arrowDouble':
      c.moveTo(0, h / 2); c.lineTo(w * 0.24, 0); c.lineTo(w * 0.24, h * 0.3); c.lineTo(w * 0.76, h * 0.3); c.lineTo(w * 0.76, 0);
      c.lineTo(w, h / 2); c.lineTo(w * 0.76, h); c.lineTo(w * 0.76, h * 0.7); c.lineTo(w * 0.24, h * 0.7); c.lineTo(w * 0.24, h); c.closePath();
      return 'fill';
    case 'exclaim': {
      const bw = w * 0.62;
      rr(c, (w - bw) / 2, 0, bw, h * 0.68, bw / 2);
      c.moveTo(w / 2 + bw / 2, h * 0.88); c.arc(w / 2, h * 0.88, bw / 2, 0, TAU);
      return 'fill-nonzero';
    }
    case 'thought': {
      c.ellipse(w / 2, h * 0.4, w / 2, h * 0.4, 0, 0, TAU);
      c.moveTo(w * 0.28, h * 0.86); c.ellipse(w * 0.24, h * 0.86, w * 0.06, h * 0.06, 0, 0, TAU);
      c.moveTo(w * 0.15, h * 0.97); c.ellipse(w * 0.12, h * 0.96, w * 0.035, h * 0.035, 0, 0, TAU);
      return 'fill-nonzero';
    }
    case 'shout': {
      const n = 14;
      for (let i = 0; i < n * 2; i++) {
        const a = (i / (n * 2)) * TAU;
        const r = i % 2 === 0 ? 0.5 : 0.36 + 0.05 * Math.sin(i * 1.7);
        const x = w / 2 + Math.cos(a) * w * r;
        const y = h / 2 + Math.sin(a) * h * r;
        if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.closePath();
      return 'fill';
    }
    default: return null;
  }
}

// Çizgi tabanlı işaretler (renk = dolgu rengi, kalınlık boyuta göre)
function strokeMark(c, s, w, h, extra = 0) {
  const m = Math.min(w, h);
  const lw = Math.max(3, m * (s.kind === 'scribble' ? 0.045 : 0.1));
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.lineWidth = lw + extra;
  c.beginPath();
  switch (s.kind) {
    case 'check':
      c.moveTo(w * 0.1, h * 0.55); c.lineTo(w * 0.4, h * 0.85); c.lineTo(w * 0.92, h * 0.15);
      break;
    case 'crosshair': {
      const r = m * 0.34;
      c.arc(w / 2, h / 2, r, 0, TAU);
      c.moveTo(w / 2, lw / 2); c.lineTo(w / 2, h / 2 - r * 0.45);
      c.moveTo(w / 2, h - lw / 2); c.lineTo(w / 2, h / 2 + r * 0.45);
      c.moveTo(lw / 2, h / 2); c.lineTo(w / 2 - r * 0.45, h / 2);
      c.moveTo(w - lw / 2, h / 2); c.lineTo(w / 2 + r * 0.45, h / 2);
      c.moveTo(w / 2 + lw * 0.3, h / 2); c.arc(w / 2, h / 2, lw * 0.3, 0, TAU);
      break;
    }
    case 'question':
      c.arc(w / 2, h * 0.3, m * 0.24, Math.PI * 1.05, Math.PI * 0.45);
      c.quadraticCurveTo(w / 2, h * 0.52, w / 2, h * 0.66);
      c.moveTo(w / 2, h * 0.88); c.lineTo(w / 2, h * 0.89);
      break;
    case 'arrowCurved': {
      c.moveTo(w * 0.08, h * 0.88);
      c.quadraticCurveTo(w * 0.15, h * 0.18, w * 0.84, h * 0.22);
      const hx = w * 0.84; const hy = h * 0.22;
      c.moveTo(hx - m * 0.2, hy - m * 0.17); c.lineTo(hx, hy); c.lineTo(hx - m * 0.16, hy + m * 0.2);
      break;
    }
    case 'scribble': {
      // el çizimi vurgu halkası: biraz kayan iki tur
      for (let i = 0; i <= 80; i++) {
        const a = (i / 80) * TAU * 1.15 - 0.4;
        const k = 1 + 0.05 * Math.sin(a * 3.1) - i * 0.0007;
        const x = w / 2 + Math.cos(a) * (w / 2 - lw) * k;
        const y = h / 2 + Math.sin(a) * (h / 2 - lw) * k * 0.96;
        if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      break;
    }
    case 'lookHere': {
      const cr = Math.min(w * 0.3, h * 0.42);
      c.ellipse(w - cr - lw, cr + lw, cr, cr * 0.9, 0, 0, TAU);
      c.moveTo(w * 0.04, h * 0.95);
      c.quadraticCurveTo(w * 0.18, h * 0.4, w - cr * 2 - lw * 1.5, cr + lw);
      const hx = w - cr * 2 - lw * 1.5; const hy = cr + lw;
      c.moveTo(hx - m * 0.13, hy - m * 0.08); c.lineTo(hx, hy); c.lineTo(hx - m * 0.05, hy + m * 0.14);
      break;
    }
    default: return false;
  }
  c.stroke();
  return true;
}

export const isStrokeMark = (kind) => ['check', 'crosshair', 'question', 'arrowCurved', 'scribble', 'lookHere'].includes(kind);

// Dolgu boyası: düz renk ya da iki renkli gradyan (dikey / yatay / radyal)
export function fillPaint(c, s, w, h) {
  if (!s.gradient || !s.fill2) return s.fill;
  let g;
  if (s.gradient === 'radial') g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) / 2);
  else if (s.gradient === 'horizontal') g = c.createLinearGradient(0, 0, w, 0);
  else g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, s.fill);
  g.addColorStop(1, s.fill2);
  return g;
}

export function drawStrokeMark(c, s, w, h, sw) {
  c.save();
  c.globalAlpha = s.fillOpacity ?? 1;
  if (sw > 0) {
    // kontur: işaretin altına daha kalın çizilir
    c.strokeStyle = s.stroke || '#000';
    strokeMark(c, s, w, h, sw * 2);
  }
  c.strokeStyle = fillPaint(c, s, w, h);
  strokeMark(c, s, w, h);
  c.restore();
}

// ---------------- sticker'lar ----------------
const EMOJI_FONT = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

export function drawEmoji(c, s, w, h) {
  const size = Math.min(w, h) * 0.86;
  c.save();
  c.globalAlpha = s.fillOpacity ?? 1;
  c.font = `${size}px ${EMOJI_FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  if (s.strokeWidth > 0) {
    c.shadowColor = s.stroke || '#000';
    c.shadowBlur = s.strokeWidth;
  }
  c.fillText(s.text || '🔥', w / 2, h / 2 + size * 0.06);
  c.restore();
}

export function drawBadge(c, s, w, h, sw) {
  const r = h * 0.28;
  c.save();
  c.globalAlpha = s.fillOpacity ?? 1;
  c.beginPath();
  // hafif eğik rozet
  c.translate(w / 2, h / 2);
  c.transform(1, 0, -0.12, 1, 0, 0);
  c.translate(-w / 2, -h / 2);
  rr(c, h * 0.08, 0, w - h * 0.16, h, r);
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, s.fill || '#c6f432');
  g.addColorStop(1, s.fill2 || s.fill || '#65a30d');
  if (s.shadow) { c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = h * 0.12 * s.shadow; c.shadowOffsetY = h * 0.05 * s.shadow; }
  c.fillStyle = g;
  c.fill();
  c.shadowColor = 'transparent';
  if (sw > 0) { c.lineWidth = sw; c.strokeStyle = s.stroke || '#000'; c.stroke(); }
  // üst parlama
  c.save();
  c.clip();
  c.globalAlpha = 0.18 * (s.fillOpacity ?? 1);
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, w, h * 0.45);
  c.restore();
  const text = s.text || 'GG';
  let size = h * 0.56;
  c.font = `900 ${size}px "Segoe UI", Arial Black, sans-serif`;
  const maxW = w - h * 0.7;
  const tw = c.measureText(text).width;
  if (tw > maxW) { size *= maxW / tw; c.font = `900 ${size}px "Segoe UI", Arial Black, sans-serif`; }
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = Math.max(2, size * 0.14);
  c.strokeStyle = 'rgba(0,0,0,0.45)';
  c.strokeText(text, w / 2, h / 2 + size * 0.04);
  c.fillStyle = s.textColor || '#ffffff';
  c.fillText(text, w / 2, h / 2 + size * 0.04);
  c.restore();
}

// ---------------- animasyonlu efektler ----------------
function rng(seed) {
  let x = (Math.floor((seed || 1) * 9301) % 233280) + 49297;
  return () => { x = (x * 9301 + 49297) % 233280; return x / 233280; };
}
const ease = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
const fade = (t, a, b) => Math.max(0, Math.min(1, (t - a) / Math.max(1e-3, b - a)));

// Ayarlanabilir FX parametreleri: speed (hız), amount (yoğunluk/kalınlık), glow (parlama),
// loop + cycle (döngü ve döngü süresi), fill/fill2 (renkler), textColor (bant yazısı), palette (konfeti).
export const FX_DEFAULTS = { speed: 1, amount: 1, glow: 0, loop: false, cycle: 0 };

export function drawFx(c, s, w, h, rawLocal, rawDuration) {
  const speed = Math.max(0.05, s.speed ?? 1);
  const A = Math.max(0.1, s.amount ?? 1);
  let local = rawLocal * speed;
  let duration = rawDuration;
  if (s.loop) {
    duration = Math.max(0.1, s.cycle || fxDuration(s.kind));
    local %= duration;
  } else {
    duration = rawDuration;
  }
  const p = Math.max(0, Math.min(1, local / Math.max(0.05, duration)));
  const R = rng(s.seed || 1);
  const m = Math.min(w, h);
  const alpha = s.fillOpacity ?? 1;
  const n = (base) => Math.max(1, Math.round(base * A));
  c.save();
  c.globalAlpha = alpha;
  if (s.glow > 0) {
    c.shadowColor = s.fill || '#ffffff';
    c.shadowBlur = m * 0.08 * s.glow;
  }
  switch (s.kind) {
    case 'fx_burst': {
      const cx = w / 2; const cy = h / 2;
      const core = ease(p * 2.2);
      const life = 1 - fade(p, 0.35, 1);
      // çekirdek parlama
      const g = c.createRadialGradient(cx, cy, 0, cx, cy, m * 0.45 * core);
      g.addColorStop(0, `rgba(255,255,230,${life})`);
      g.addColorStop(0.35, hexA(s.fill2 || '#ffd400', life * 0.95));
      g.addColorStop(0.7, hexA(s.fill || '#ff8a00', life * 0.6));
      g.addColorStop(1, hexA(s.fill || '#ff8a00', 0));
      c.fillStyle = g;
      c.beginPath(); c.arc(cx, cy, m * 0.45 * core + 1, 0, TAU); c.fill();
      // kıvılcımlar
      c.lineCap = 'round';
      for (let i = 0; i < n(28); i++) {
        const a = R() * TAU; const sp = 0.25 + R() * 0.3; const len = 0.04 + R() * 0.08;
        const d0 = ease(p * 1.4) * sp * m; const d1 = d0 + len * m * (1 - p);
        c.strokeStyle = hexA(i % 3 ? (s.fill2 || '#ffd400') : '#ffffff', life);
        c.lineWidth = Math.max(1, m * 0.012 * (1 - p));
        c.beginPath(); c.moveTo(cx + Math.cos(a) * d0, cy + Math.sin(a) * d0); c.lineTo(cx + Math.cos(a) * d1, cy + Math.sin(a) * d1); c.stroke();
      }
      // duman halkası
      const sm = fade(p, 0.15, 1);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU + R(); const d = m * (0.12 + 0.22 * ease(sm));
        const rad = m * (0.07 + 0.09 * sm);
        const gg = c.createRadialGradient(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 0, cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad);
        gg.addColorStop(0, `rgba(60,60,60,${0.35 * (1 - sm)})`);
        gg.addColorStop(1, 'rgba(60,60,60,0)');
        c.fillStyle = gg;
        c.beginPath(); c.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad, 0, TAU); c.fill();
      }
      break;
    }
    case 'fx_hitmarker': {
      const t = Math.min(1, local / 0.45);
      const a = 1 - fade(t, 0.45, 1);
      const sc = 1.25 - 0.25 * ease(t * 3);
      c.translate(w / 2, h / 2); c.scale(sc, sc);
      c.strokeStyle = hexA(s.fill || '#ffffff', a);
      c.lineWidth = m * 0.05 * A; c.lineCap = 'butt';
      for (let i = 0; i < 4; i++) {
        const ang = Math.PI / 4 + (i * Math.PI) / 2;
        c.beginPath(); c.moveTo(Math.cos(ang) * m * 0.12, Math.sin(ang) * m * 0.12); c.lineTo(Math.cos(ang) * m * 0.32, Math.sin(ang) * m * 0.32); c.stroke();
      }
      break;
    }
    case 'fx_shockwave': {
      for (let k = 0; k < 3; k++) {
        const q = fade(p, k * 0.12, 0.7 + k * 0.12);
        if (q <= 0 || q >= 1) continue;
        c.strokeStyle = hexA(s.fill || '#ffffff', (1 - q) * 0.9);
        c.lineWidth = Math.max(1, m * 0.05 * A * (1 - q));
        c.beginPath(); c.ellipse(w / 2, h / 2, (w / 2) * ease(q), (h / 2) * ease(q), 0, 0, TAU); c.stroke();
      }
      break;
    }
    case 'fx_confetti': {
      const colors = s.palette === 'custom' ? [s.fill || '#ffffff', s.fill2 || '#ffd400', '#ffffff'] : ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#c6f432'];
      for (let i = 0; i < n(70); i++) {
        const x0 = R() * w; const sp = 0.35 + R() * 0.5; const ph = R() * TAU; const sz = m * (0.015 + R() * 0.02);
        const y = ((-0.1 + (local * sp) / 1.6 + R()) % 1.1) * h;
        const x = x0 + Math.sin(local * 2 + ph) * m * 0.04;
        c.save(); c.translate(x, y); c.rotate(local * (2 + R() * 4) + ph); c.scale(1, Math.abs(Math.cos(local * 5 + ph)));
        c.fillStyle = colors[i % colors.length]; c.fillRect(-sz, -sz * 0.6, sz * 2, sz * 1.2); c.restore();
      }
      break;
    }
    case 'fx_sparkle': {
      for (let i = 0; i < n(16); i++) {
        const x = R() * w; const y = R() * h; const ph = R() * TAU; const sp = 1.5 + R() * 2;
        const k = Math.max(0, Math.sin(local * sp + ph));
        const r = m * (0.03 + R() * 0.05) * k;
        if (r < 0.5) continue;
        c.fillStyle = hexA(i % 2 && s.fill2 ? s.fill2 : (s.fill || '#ffffff'), k);
        c.beginPath();
        for (let j = 0; j < 8; j++) { const a = (j / 8) * TAU; const rr2 = j % 2 ? r * 0.18 : r; c.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); }
        c.closePath(); c.fill();
      }
      break;
    }
    case 'fx_flash': {
      const a = p < 0.15 ? p / 0.15 : 1 - fade(p, 0.15, 1);
      c.fillStyle = hexA(s.fill || '#ffffff', a);
      c.fillRect(0, 0, w, h);
      break;
    }
    case 'fx_speedlines': {
      const cx = w / 2; const cy = h / 2; const R0 = Math.hypot(w, h) / 2;
      const frame = Math.floor(local * 12);
      const Rf = rng((s.seed || 1) + frame);
      c.fillStyle = hexA(s.fill || '#ffffff', 0.85);
      for (let i = 0; i < n(60); i++) {
        const a = Rf() * TAU; const da = 0.004 + Rf() * 0.01; const inner = R0 * (0.45 + Rf() * 0.25);
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * R0, cy + Math.sin(a) * R0);
        c.lineTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        c.lineTo(cx + Math.cos(a + da) * R0, cy + Math.sin(a + da) * R0);
        c.fill();
      }
      break;
    }
    case 'fx_smoke': {
      const smoke = hexToRgb3(s.fill && s.fill !== '#ffffff' ? s.fill : '#aaaaaa');
      for (let i = 0; i < n(12); i++) {
        const q = fade(p, R() * 0.3, 1);
        const x = w / 2 + (R() - 0.5) * w * 0.5 * (0.4 + q);
        const y = h * 0.75 - q * h * (0.3 + R() * 0.3);
        const r = m * (0.12 + 0.25 * q);
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(${smoke},${0.45 * (1 - q)})`);
        g.addColorStop(1, `rgba(${smoke},0)`);
        c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
      }
      break;
    }
    case 'fx_killbanner': {
      const inP = ease(Math.min(1, local / 0.35));
      const outP = fade(local, duration - 0.35, duration);
      const bw = w * inP * (1 - outP);
      c.translate(w / 2, h / 2); c.transform(1, 0, -0.18, 1, 0, 0);
      c.fillStyle = hexA(s.fill || '#ef4444', 0.95);
      c.fillRect(-bw / 2, -h * 0.38, bw, h * 0.76);
      c.fillStyle = s.fill2 && s.fill2 !== '#ffd400' ? hexA(s.fill2, 0.9) : 'rgba(0,0,0,0.35)';
      c.fillRect(-bw / 2, h * 0.28, bw, h * 0.1);
      if (bw > w * 0.4) {
        const txt = s.text || 'ELİMİNE EDİLDİ';
        let size = h * 0.42;
        c.font = `900 ${size}px "Segoe UI", Arial Black, sans-serif`;
        const tw = c.measureText(txt).width;
        if (tw > bw * 0.9) { size *= (bw * 0.9) / tw; c.font = `900 ${size}px "Segoe UI", Arial Black, sans-serif`; }
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = s.textColor || '#ffffff';
        c.fillText(txt, 0, h * 0.02);
      }
      break;
    }
    case 'fx_glitch': {
      const frame = Math.floor(local * 15);
      const Rf = rng((s.seed || 1) * 7 + frame);
      const colors = s.palette === 'custom' ? [hexA(s.fill || '#ff0050', 0.55), hexA(s.fill2 || '#00ffff', 0.5), 'rgba(255,255,255,0.35)'] : ['rgba(255,0,80,0.55)', 'rgba(0,255,255,0.5)', 'rgba(255,255,255,0.35)'];
      for (let i = 0; i < n(9); i++) {
        if (Rf() < 0.35) continue;
        const y = Rf() * h; const bh = h * (0.01 + Rf() * 0.05); const x = (Rf() - 0.3) * w; const bw = w * (0.2 + Rf() * 0.7);
        c.fillStyle = colors[i % 3]; c.fillRect(x, y, bw, bh);
      }
      break;
    }
    default: break;
  }
  c.restore();
}

function hexA(hex, a) {
  const h = String(hex || '#ffffff').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h.slice(0, 6), 16) || 0;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}

function hexToRgb3(hex) {
  const h = String(hex || '#aaaaaa').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h.slice(0, 6), 16) || 0;
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}
