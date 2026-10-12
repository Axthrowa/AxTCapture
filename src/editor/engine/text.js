import { SHAPE_GROUPS, shapeFromKey, extraDefaults, isFxShape, isStrokeMark, extraPath, fillPaint, drawFx, drawEmoji, drawBadge, drawStrokeMark } from './shapes';
// Metin ve şekil çizimi (Canvas 2D -> doku).
import { easeOutBack, easeOutCubic } from './animations';

export const FONTS = [
  'Segoe UI', 'Segoe UI Black', 'Bahnschrift', 'Bahnschrift Condensed', 'Impact', 'Arial', 'Arial Black', 'Verdana', 'Tahoma',
  'Trebuchet MS', 'Georgia', 'Times New Roman', 'Consolas', 'Courier New', 'Lucida Console', 'Comic Sans MS',
  'Segoe Script', 'Segoe Print', 'Ink Free', 'Gabriola', 'Franklin Gothic Medium', 'Candara', 'Corbel', 'Cambria',
];

const base = {
  content: 'Metin',
  font: 'Segoe UI',
  size: 72,
  weight: 700,
  italic: false,
  color: '#ffffff',
  gradient: null, // ['#ff0', '#f0f']
  stroke: '#000000',
  strokeWidth: 0,
  bg: false,
  bgColor: '#000000',
  bgOpacity: 0.6,
  bgPad: 0.25,
  bgRadius: 0.15,
  shadow: false,
  shadowColor: '#000000',
  shadowBlur: 12,
  shadowOffset: 4,
  glow: 0,
  glowColor: '#00ffff',
  align: 'center',
  letterSpacing: 0,
  lineHeight: 1.15,
  uppercase: false,
  pixel: 0,
  textAnim: null,
  textAnimSpeed: 1,
  barColor: '#c8ff00',
};

export const TEXT_PRESETS = [
  { id: 'plain', name: 'Düz', style: { weight: 400 } },
  { id: 'bold', name: 'Kalın', style: { weight: 800, strokeWidth: 0, shadow: true, shadowBlur: 8, shadowOffset: 2 } },
  { id: 'clipped', name: 'Klipli', style: { font: 'Bahnschrift Condensed', weight: 800, italic: true, color: '#c8ff00', uppercase: true, shadow: true, shadowColor: '#000000', shadowBlur: 0, shadowOffset: 5, size: 96 } },
  { id: 'highlighter', name: 'Fosforlu', style: { weight: 700, color: '#000000', bg: true, bgColor: '#e6ff00', bgOpacity: 1, bgPad: 0.18, bgRadius: 0.05 } },
  { id: 'hackerman', name: 'Hacker', style: { font: 'Consolas', weight: 400, color: '#39ff6a', glow: 14, glowColor: '#39ff6a', letterSpacing: 0.05 } },
  { id: 'intuition', name: 'Sezgi', style: { font: 'Segoe UI', weight: 300, letterSpacing: 0.12, size: 64 } },
  { id: 'meme', name: 'Meme', style: { font: 'Impact', weight: 400, uppercase: true, strokeWidth: 0.09, stroke: '#000000', size: 96 } },
  { id: 'outline', name: 'Kontur', style: { weight: 800, color: 'transparent', strokeWidth: 0.04, stroke: '#ffffff' } },
  { id: 'pixel', name: 'Piksel', style: { font: 'Consolas', weight: 700, pixel: 6, uppercase: true, color: '#ffffff', shadow: true, shadowBlur: 0, shadowOffset: 6, shadowColor: '#000000' } },
  { id: 'signature', name: 'İmza', style: { font: 'Segoe Script', weight: 400, size: 80 } },
  { id: 'neon', name: 'Neon', style: { weight: 600, color: '#ffffff', glow: 24, glowColor: '#ff2bd6' } },
  { id: 'gradient', name: 'Gradyan', style: { weight: 900, font: 'Segoe UI Black', gradient: ['#ffd400', '#ff2d55'], uppercase: true } },
  { id: 'retro', name: 'Retro', style: { font: 'Arial Black', weight: 900, italic: true, gradient: ['#ff9a00', '#ff00a8'], strokeWidth: 0.03, stroke: '#2b0040', shadow: true, shadowBlur: 0, shadowOffset: 8, shadowColor: '#00e5ff' } },
  { id: 'subtitle', name: 'Altyazı', style: { weight: 700, size: 54, strokeWidth: 0.08, stroke: '#000000' } },
  { id: 'boxed', name: 'Kutulu', style: { weight: 600, bg: true, bgColor: '#000000', bgOpacity: 0.7, bgPad: 0.35, bgRadius: 0.3 } },
];

export const TEXT_ANIM_PRESETS = [
  { id: 'typewriter', name: 'Daktilo', style: { font: 'Consolas', weight: 700, textAnim: 'typewriter' } },
  { id: 'letterPop', name: 'Harf patlaması', style: { weight: 900, font: 'Segoe UI Black', uppercase: true, textAnim: 'letterPop', strokeWidth: 0.05 } },
  { id: 'barReveal', name: 'Bar açılış', style: { weight: 800, uppercase: true, textAnim: 'barReveal', barColor: '#c8ff00' } },
  { id: 'wave', name: 'Dalga', style: { weight: 800, textAnim: 'wave', color: '#8af3ff' } },
  { id: 'glitchText', name: 'Glitch yazı', style: { font: 'Consolas', weight: 700, textAnim: 'glitch', uppercase: true } },
  { id: 'fadeWords', name: 'Kelime kelime', style: { weight: 700, textAnim: 'fadeWords' } },
  { id: 'bounceLetters', name: 'Zıplayan harfler', style: { weight: 900, font: 'Arial Black', textAnim: 'bounce', color: '#ffd400', strokeWidth: 0.05 } },
  { id: 'slideLetters', name: 'Kayan harfler', style: { weight: 700, textAnim: 'slideLetters', letterSpacing: 0.04 } },
  { id: 'stamp', name: 'Damga', style: { weight: 900, font: 'Impact', uppercase: true, textAnim: 'stamp', color: '#ff2d55', strokeWidth: 0.05, stroke: '#ffffff' } },
  { id: 'karaoke', name: 'Karaoke', style: { weight: 800, textAnim: 'karaoke', barColor: '#ffd400', strokeWidth: 0.06 } },
  { id: 'scramble', name: 'Şifre çözme', style: { font: 'Consolas', weight: 700, textAnim: 'scramble', color: '#39ff6a' } },
  { id: 'rainbowText', name: 'Gökkuşağı', style: { weight: 900, textAnim: 'rainbow', strokeWidth: 0.04 } },
];

export function makeTextStyle(presetId, animated = false) {
  const list = animated ? TEXT_ANIM_PRESETS : TEXT_PRESETS;
  const preset = list.find((p) => p.id === presetId) || TEXT_PRESETS[0];
  return { ...base, ...preset.style, preset: preset.id, content: animated ? 'Hareketli Başlık' : preset.name === 'Düz' ? 'Metin' : preset.name };
}

export function textIsAnimated(t) {
  return !!t?.textAnim;
}

let measureCanvas = null;
function mctx() {
  if (!measureCanvas) measureCanvas = document.createElement('canvas');
  return measureCanvas.getContext('2d');
}

function fontString(t, px) {
  return `${t.italic ? 'italic ' : ''}${t.weight || 400} ${px}px "${t.font}", "Segoe UI", "Segoe UI Emoji", "Segoe UI Symbol", sans-serif`;
}

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&@*';

// local: saniye (öğe başından). unit: kare yüksekliği/1080. k: çözünürlük çarpanı
export function rasterText(t, { unit = 1, k = 1, local = 0, duration = 3 } = {}) {
  const content = String(t.uppercase ? (t.content || '').toLocaleUpperCase('tr-TR') : t.content || '');
  const pixel = t.pixel > 0;
  const scaleK = pixel ? 1 / Math.max(1, t.pixel / 2) : 1;
  const px = Math.max(4, t.size * unit * k * scaleK);
  const ctx = mctx();
  ctx.font = fontString(t, px);
  // Kutu genişliği (1080p'de piksel): verilirse satırlar kelime kelime kaydırılır.
  const boxW = (t.boxWidth || 0) * unit * k * scaleK;
  const lines = [];
  for (const raw of content.split('\n')) {
    if (!boxW) {
      lines.push(raw);
      continue;
    }
    let line = '';
    for (const word of raw.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > boxW) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  const spacing = (t.letterSpacing || 0) * px;
  const measure = (s) => {
    if (!spacing) return ctx.measureText(s).width;
    let w = 0;
    for (const ch of s) w += ctx.measureText(ch).width + spacing;
    return Math.max(0, w - spacing);
  };
  const widths = lines.map(measure);
  const lineH = px * (t.lineHeight || 1.15);
  const textW = Math.max(1, ...widths);
  const textH = lineH * lines.length;
  const strokeW = (t.strokeWidth || 0) * px;
  const glow = (t.glow || 0) * unit * k * scaleK;
  const shadowPad = t.shadow ? (Math.abs(t.shadowOffset) + t.shadowBlur) * unit * k * scaleK : 0;
  const bgPad = t.bg ? (t.bgPad ?? 0.25) * px : 0;
  const pad = Math.ceil(Math.max(strokeW, glow * 2, shadowPad, bgPad) + px * 0.25 + (t.textAnim ? px * 0.6 : 0));
  const W = Math.ceil(textW + pad * 2);
  const H = Math.ceil(textH + pad * 2);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  c.font = fontString(t, px);
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.miterLimit = 2;

  const anim = t.textAnim;
  const sp = t.textAnimSpeed || 1;
  const chars = [];
  lines.forEach((line, li) => {
    const lw = widths[li];
    let x = t.align === 'left' ? pad : t.align === 'right' ? W - pad - lw : (W - lw) / 2;
    const y = pad + lineH * li + lineH / 2;
    for (const ch of line) {
      const w = ctx.measureText(ch).width;
      chars.push({ ch, x, y, w, line: li });
      x += w + spacing;
    }
  });
  const total = chars.length || 1;
  // Kelime aralıkları (kelime vurgusu): her karakterin ait olduğu kelimenin [from, to] dizinleri
  const wordOf = [];
  for (let i = 0; i < chars.length;) {
    if (!chars[i].ch.trim()) {
      wordOf[i] = null;
      i++;
      continue;
    }
    let j = i;
    while (j < chars.length && chars[j].ch.trim() && chars[j].line === chars[i].line) j++;
    for (let q = i; q < j; q++) wordOf[q] = { from: i, to: j - 1 };
    i = j;
  }

  // Arka plan kutusu
  if (t.bg) {
    c.save();
    c.globalAlpha = t.bgOpacity ?? 0.6;
    c.fillStyle = t.bgColor;
    lines.forEach((line, li) => {
      if (!line.trim()) return;
      const lw = widths[li];
      const x = t.align === 'left' ? pad : t.align === 'right' ? W - pad - lw : (W - lw) / 2;
      const y = pad + lineH * li;
      let bw = lw + bgPad * 2;
      if (anim === 'barReveal') bw *= Math.min(1, easeOutCubic(Math.min(1, local * sp / 0.5)));
      roundRect(c, x - bgPad, y + lineH * 0.02, bw, lineH * 0.96, (t.bgRadius ?? 0.15) * px);
      c.fill();
    });
    c.restore();
  }

  if (anim === 'barReveal') {
    const p = Math.min(1, (local * sp) / 0.9);
    const barP = p < 0.5 ? easeOutCubic(p * 2) : 1 - easeOutCubic((p - 0.5) * 2);
    c.save();
    c.fillStyle = t.barColor || '#c8ff00';
    const x0 = (W - textW) / 2;
    const bw = textW * (p < 0.5 ? barP : 1);
    const bx = p < 0.5 ? x0 : x0 + textW * (1 - barP);
    c.fillRect(bx, pad - px * 0.05, p < 0.5 ? bw : textW * barP, textH + px * 0.1);
    c.restore();
    if (p < 0.5) return finish(canvas, k, pixel, t);
  }

  const fillStyle = () => {
    if (t.gradient && t.gradient.length >= 2) {
      const g = c.createLinearGradient(0, pad, 0, pad + textH);
      t.gradient.forEach((col, i) => g.addColorStop(i / (t.gradient.length - 1), col));
      return g;
    }
    return t.color;
  };

  const drawChar = (item, i) => {
    let { ch } = item;
    let dx = 0;
    let dy = 0;
    let alpha = 1;
    let sc = 1;
    let color = null;
    const tt = local * sp;
    if (anim === 'typewriter') {
      const shown = Math.floor(tt * 18);
      if (i >= shown) return;
    } else if (anim === 'letterPop') {
      const st = i * 0.04;
      const p = Math.max(0, Math.min(1, (tt - st) / 0.35));
      sc = Math.max(0, easeOutBack(p));
      alpha = Math.min(1, p * 3);
    } else if (anim === 'wave') {
      dy = Math.sin(tt * 6 - i * 0.5) * px * 0.12;
    } else if (anim === 'glitch') {
      const r = rnd(i * 7.1 + Math.floor(tt * 15));
      if (r > 0.85) ch = GLYPHS[Math.floor(rnd(i + tt) * GLYPHS.length)] || ch;
      dx = (rnd(i * 3.3 + Math.floor(tt * 20)) - 0.5) * px * (tt < 0.6 ? 0.3 : 0.05);
      if (rnd(i + Math.floor(tt * 12)) > 0.93) color = '#ff2d55';
    } else if (anim === 'fadeWords') {
      const words = chars.slice(0, i + 1).filter((c2) => c2.ch === ' ').length;
      const p = Math.max(0, Math.min(1, (tt - words * 0.25) / 0.3));
      alpha = p;
      dy = (1 - easeOutCubic(p)) * px * 0.3;
    } else if (anim === 'bounce') {
      const st = i * 0.05;
      const p = Math.max(0, Math.min(1, (tt - st) / 0.5));
      dy = -Math.abs(Math.sin(p * Math.PI * 2)) * (1 - p) * px * 0.8;
      alpha = p > 0 ? 1 : 0;
    } else if (anim === 'slideLetters') {
      const st = i * 0.03;
      const p = Math.max(0, Math.min(1, (tt - st) / 0.4));
      dx = (1 - easeOutCubic(p)) * px * 1.5;
      alpha = p;
    } else if (anim === 'stamp') {
      const p = Math.max(0, Math.min(1, tt / 0.35));
      sc = 1 + (1 - easeOutCubic(p)) * 2.5;
      alpha = Math.min(1, p * 2);
    } else if (anim === 'karaoke') {
      const p = (local / Math.max(0.1, duration)) * total;
      if (i < p) color = t.barColor || '#ffd400';
    } else if (anim === 'wordHighlight') {
      // Kelime kelime vurgu: konuşma süresi kelimelerin uzunluğuna göre paylaştırılır
      const p = (local / Math.max(0.1, duration)) * total;
      const w = wordOf[i];
      if (w && p >= w.from && p < w.to + 0.001) {
        color = t.barColor || '#ffd400';
        sc = 1.12;
      }
    } else if (anim === 'scramble') {
      const reveal = tt * 14;
      if (i > reveal && ch !== ' ') ch = GLYPHS[Math.floor(rnd(i * 1.7 + Math.floor(tt * 25)) * GLYPHS.length)];
    } else if (anim === 'rainbow') {
      color = `hsl(${(i * 25 + tt * 200) % 360}, 95%, 60%)`;
    }
    if (alpha <= 0 || sc <= 0.001) return;
    c.save();
    c.globalAlpha *= alpha;
    const cx = item.x + item.w / 2 + dx;
    const cy = item.y + dy;
    c.translate(cx, cy);
    if (sc !== 1) c.scale(sc, sc);
    c.textAlign = 'center';
    if (strokeW > 0) {
      c.lineWidth = strokeW * 2;
      c.strokeStyle = t.stroke;
      c.strokeText(ch, 0, 0);
    }
    if (t.color !== 'transparent' || color) {
      c.fillStyle = color || (t.gradient ? fillStyle() : t.color);
      if (t.gradient && !color) c.translate(-cx, -cy), c.fillText(ch, cx, cy);
      else c.fillText(ch, 0, 0);
    }
    c.restore();
  };

  const drawAll = () => chars.forEach(drawChar);

  if (t.shadow) {
    c.save();
    c.shadowColor = t.shadowColor;
    c.shadowBlur = t.shadowBlur * unit * k * scaleK;
    c.shadowOffsetX = t.shadowOffset * unit * k * scaleK;
    c.shadowOffsetY = t.shadowOffset * unit * k * scaleK;
    drawAll();
    c.restore();
  }
  if (glow > 0) {
    c.save();
    c.shadowColor = t.glowColor;
    c.shadowBlur = glow;
    drawAll();
    drawAll();
    c.restore();
  }
  if (!t.shadow && glow <= 0) drawAll();
  else drawAll();
  return finish(canvas, k, pixel, t);
}

function finish(canvas, k, pixel, t) {
  if (!pixel) return { canvas, width: canvas.width / k, height: canvas.height / k, nearest: false };
  const f = Math.max(1, t.pixel / 2);
  return { canvas, width: (canvas.width * f) / k, height: (canvas.height * f) / k, nearest: true };
}

function rnd(x) {
  const r = Math.sin(x * 12.9898 + 78.233) * 43758.5453;
  return r - Math.floor(r);
}

export function roundRect(c, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

export const SHAPES = [
  { id: 'rect', name: 'Kare' },
  { id: 'circle', name: 'Daire' },
  { id: 'triangle', name: 'Üçgen' },
  { id: 'star', name: 'Yıldız' },
  { id: 'arrow', name: 'Ok' },
  { id: 'heart', name: 'Kalp' },
  { id: 'line', name: 'Çizgi' },
  { id: 'ring', name: 'Halka' },
  { id: 'bubble', name: 'Konuşma balonu' },
  ...SHAPE_GROUPS.flatMap(([, , list]) => list)
    .filter(([id]) => !['rect', 'circle', 'triangle', 'star', 'arrow', 'heart', 'line', 'ring', 'bubble'].includes(id))
    .map(([id, name]) => ({ id, name })),
];

export function defaultShape(kind) {
  const sticker = shapeFromKey(kind);
  if (sticker) return sticker;
  const base = {
    kind,
    w: kind === 'line' ? 600 : kind === 'arrow' ? 420 : kind === 'bubble' ? 520 : 300,
    h: kind === 'line' ? 12 : kind === 'arrow' ? 200 : kind === 'bubble' ? 300 : 300,
    fill: '#ffffff',
    fillOpacity: 1,
    stroke: '#000000',
    strokeWidth: 0,
    radius: kind === 'rect' ? 0 : 0.1,
  };
  const extra = extraDefaults(kind);
  return extra ? { ...base, ...extra } : base;
}

export function rasterShape(s, { unit = 1, k = 1, local = 0, duration = 1 } = {}) {
  const w = Math.max(2, s.w * unit * k);
  const h = Math.max(2, s.h * unit * k);
  const sw = (s.strokeWidth || 0) * unit * k;
  const shadow = s.shadow ? Math.max(w, h) * 0.06 * s.shadow : 0;
  const pad = Math.ceil(sw + 2 + shadow * 1.5);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w + pad * 2);
  canvas.height = Math.ceil(h + pad * 2);
  const c = canvas.getContext('2d');
  c.translate(pad, pad);
  const done = () => ({ canvas, width: canvas.width / k, height: canvas.height / k, nearest: false });
  if (isFxShape(s.kind)) { drawFx(c, s, w, h, local, duration); return done(); }
  if (s.kind === 'emoji') { drawEmoji(c, { ...s, strokeWidth: sw }, w, h); return done(); }
  if (s.kind === 'badge') { drawBadge(c, { ...s, shadow: s.shadow ?? 0.6 }, w, h, sw); return done(); }
  if (shadow > 0) {
    c.shadowColor = 'rgba(0,0,0,0.55)';
    c.shadowBlur = shadow;
    c.shadowOffsetY = shadow * 0.35;
  }
  if (isStrokeMark(s.kind)) { drawStrokeMark(c, s, w, h, sw); return done(); }
  c.beginPath();
  let rule = 'evenodd';
  if (s.kind === 'rect') roundRect(c, 0, 0, w, h, (s.radius || 0) * Math.min(w, h));
  else if (s.kind === 'circle') c.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (s.kind === 'ring') { c.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); c.ellipse(w / 2, h / 2, w * 0.32, h * 0.32, 0, 0, Math.PI * 2, true); }
  else if (s.kind === 'triangle') { c.moveTo(w / 2, 0); c.lineTo(w, h); c.lineTo(0, h); c.closePath(); }
  else if (s.kind === 'star') {
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 0.5 : 0.21;
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const x = w / 2 + Math.cos(a) * w * r;
      const y = h / 2 + Math.sin(a) * h * r + h * 0.04;
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.closePath();
  } else if (s.kind === 'arrow') {
    c.moveTo(0, h * 0.32); c.lineTo(w * 0.62, h * 0.32); c.lineTo(w * 0.62, 0); c.lineTo(w, h / 2);
    c.lineTo(w * 0.62, h); c.lineTo(w * 0.62, h * 0.68); c.lineTo(0, h * 0.68); c.closePath();
  } else if (s.kind === 'heart') {
    c.moveTo(w / 2, h * 0.95);
    c.bezierCurveTo(-w * 0.15, h * 0.5, w * 0.1, -h * 0.1, w / 2, h * 0.25);
    c.bezierCurveTo(w * 0.9, -h * 0.1, w * 1.15, h * 0.5, w / 2, h * 0.95);
    c.closePath();
  } else if (s.kind === 'line') {
    roundRect(c, 0, 0, w, h, h / 2);
  } else if (s.kind === 'bubble') {
    roundRect(c, 0, 0, w, h * 0.78, Math.min(w, h) * 0.18);
    c.moveTo(w * 0.22, h * 0.76); c.lineTo(w * 0.16, h); c.lineTo(w * 0.42, h * 0.76);
  } else {
    const r = extraPath(c, s, w, h);
    if (r === 'fill-nonzero') rule = 'nonzero';
  }
  c.globalAlpha = s.fillOpacity ?? 1;
  c.fillStyle = fillPaint(c, s, w, h);
  c.fill(rule);
  c.globalAlpha = 1;
  c.shadowColor = 'transparent';
  if (sw > 0) {
    c.lineWidth = sw;
    c.strokeStyle = s.stroke;
    c.lineJoin = 'round';
    if (s.dash) c.setLineDash([sw * 2.5, sw * 1.6]);
    c.stroke();
  }
  return done();
}
