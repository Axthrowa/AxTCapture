// Geçişler: uTex = önceki (from), uTex2 = sonraki (to), uProgress 0..1.
// Her geçiş "vec4 transition(vec2 uv)" gövdesi tanımlar.

const HEAD = `
uniform float uProgress;
uniform float uRatio;
uniform float uSeed;
vec4 getFrom(vec2 uv){ return texture(uTex, uv); }
vec4 getTo(vec2 uv){ return texture(uTex2, uv); }
bool inside(vec2 uv){ return uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0; }
`;

const T = {
  fade: `vec4 transition(vec2 uv){ return mix(getFrom(uv), getTo(uv), uProgress); }`,
  fadeBlack: `vec4 transition(vec2 uv){ vec4 b = vec4(0.0, 0.0, 0.0, 1.0);
    return uProgress < 0.5 ? mix(getFrom(uv), b, uProgress * 2.0) : mix(b, getTo(uv), (uProgress - 0.5) * 2.0); }`,
  fadeWhite: `vec4 transition(vec2 uv){ vec4 w = vec4(1.0);
    return uProgress < 0.5 ? mix(getFrom(uv), w, uProgress * 2.0) : mix(w, getTo(uv), (uProgress - 0.5) * 2.0); }`,
  flash: `vec4 transition(vec2 uv){ float f = sin(uProgress * PI); vec4 c = mix(getFrom(uv), getTo(uv), smoothstep(0.4, 0.6, uProgress));
    return vec4(mix(c.rgb, vec3(1.0) * c.a, f * f), c.a); }`,
  wipeLeft: `vec4 transition(vec2 uv){ float e = 1.0 - uProgress; return mix(getFrom(uv), getTo(uv), smoothstep(e - 0.01, e + 0.01, uv.x * 1.02 - 0.01)); }`,
  wipeRight: `vec4 transition(vec2 uv){ float e = uProgress; return mix(getTo(uv), getFrom(uv), smoothstep(e - 0.01, e + 0.01, uv.x * 1.02 - 0.01)); }`,
  wipeUp: `vec4 transition(vec2 uv){ float e = uProgress; return mix(getTo(uv), getFrom(uv), smoothstep(e - 0.01, e + 0.01, uv.y * 1.02 - 0.01)); }`,
  wipeDown: `vec4 transition(vec2 uv){ float e = 1.0 - uProgress; return mix(getFrom(uv), getTo(uv), smoothstep(e - 0.01, e + 0.01, uv.y * 1.02 - 0.01)); }`,
  slideLeft: `vec4 transition(vec2 uv){ float p = uProgress * uProgress * (3.0 - 2.0 * uProgress);
    return uv.x < 1.0 - p ? getFrom(uv + vec2(p, 0.0)) : getTo(uv - vec2(1.0 - p, 0.0)); }`,
  slideRight: `vec4 transition(vec2 uv){ float p = uProgress * uProgress * (3.0 - 2.0 * uProgress);
    return uv.x > p ? getFrom(uv - vec2(p, 0.0)) : getTo(uv + vec2(1.0 - p, 0.0)); }`,
  slideUp: `vec4 transition(vec2 uv){ float p = uProgress * uProgress * (3.0 - 2.0 * uProgress);
    return uv.y > p ? getFrom(uv - vec2(0.0, p)) : getTo(uv + vec2(0.0, 1.0 - p)); }`,
  slideDown: `vec4 transition(vec2 uv){ float p = uProgress * uProgress * (3.0 - 2.0 * uProgress);
    return uv.y < 1.0 - p ? getFrom(uv + vec2(0.0, p)) : getTo(uv - vec2(0.0, 1.0 - p)); }`,
  whipPan: `vec4 transition(vec2 uv){ float p = uProgress; float e = p * p * (3.0 - 2.0 * p); vec4 acc = vec4(0.0);
    float blur = sin(p * PI) * 0.12;
    for (int i = 0; i < 16; i++){ float o = (float(i) / 15.0 - 0.5) * blur; vec2 u = uv + vec2(e + o, 0.0);
      acc += u.x < 1.0 ? getFrom(u) : getTo(u - vec2(1.0, 0.0)); }
    return acc / 16.0; }`,
  simpleZoom: `vec4 transition(vec2 uv){ float p = uProgress; vec2 c = vec2(0.5);
    vec4 a = getFrom(c + (uv - c) / (1.0 + p * 1.5)); return mix(a, getTo(uv), smoothstep(0.6, 1.0, p)); }`,
  crossZoom: `vec4 transition(vec2 uv){ float p = uProgress; float s = sin(p * PI) * 0.4; vec2 c = vec2(0.5); vec4 acc = vec4(0.0);
    float dissolve = smoothstep(0.3, 0.7, p);
    for (int i = 0; i < 20; i++){ float t = float(i) / 19.0; vec2 u = c + (uv - c) * (1.0 - s * t);
      acc += mix(getFrom(u), getTo(u), dissolve); }
    return acc / 20.0; }`,
  circleOpen: `vec4 transition(vec2 uv){ vec2 d = (uv - 0.5) * vec2(uRatio, 1.0); float r = uProgress * length(vec2(uRatio, 1.0)) * 0.5;
    return mix(getTo(uv), getFrom(uv), smoothstep(r - 0.01, r + 0.01, length(d))); }`,
  circleCrop: `vec4 transition(vec2 uv){ vec2 d = (uv - 0.5) * vec2(uRatio, 1.0); float m = length(vec2(uRatio, 1.0)) * 0.5;
    float r = abs(uProgress - 0.5) * 2.0 * m; vec4 c = uProgress < 0.5 ? getFrom(uv) : getTo(uv);
    return mix(c, vec4(0.0, 0.0, 0.0, 1.0), smoothstep(r - 0.005, r + 0.005, length(d))); }`,
  diamond: `vec4 transition(vec2 uv){ float d = abs(uv.x - 0.5) + abs(uv.y - 0.5); float e = uProgress * 1.1;
    return mix(getTo(uv), getFrom(uv), smoothstep(e - 0.03, e, d)); }`,
  heart: `vec4 transition(vec2 uv){ vec2 o = (uv - vec2(0.5, 0.4)) * vec2(uRatio, 1.0) / max(uProgress * 1.6, 1e-4);
    o.y = -o.y; float a = o.x * o.x + o.y * o.y - 0.3; float h = a * a * a - o.x * o.x * o.y * o.y * o.y;
    return h < 0.0 ? getTo(uv) : getFrom(uv); }`,
  bowtieH: `vec4 transition(vec2 uv){ float dy = abs(uv.y - 0.5); float dx = abs(uv.x - 0.5);
    return dy < (dx - 0.5 + uProgress) * 2.0 ? getTo(uv) : getFrom(uv); }`,
  bowtieV: `vec4 transition(vec2 uv){ float dy = abs(uv.y - 0.5); float dx = abs(uv.x - 0.5);
    return dx < (dy - 0.5 + uProgress) * 2.0 ? getTo(uv) : getFrom(uv); }`,
  directional: `vec4 transition(vec2 uv){ vec2 dir = normalize(vec2(1.0, 1.0)); vec2 p = uv + uProgress * sign(dir);
    vec2 f = fract(p); return mix(getTo(f), getFrom(f), step(0.0, p.y) * step(p.y, 1.0) * step(0.0, p.x) * step(p.x, 1.0)); }`,
  glitchMemories: `vec4 transition(vec2 uv){ vec2 block = floor(uv * vec2(16.0, 12.0)) / vec2(16.0, 12.0);
    vec2 noise = vec2(hash(block + uSeed), hash(block * 1.7 + uSeed)) - 0.5; float k = sin(uProgress * PI) * 0.12;
    vec2 off = noise * k; vec4 a = mix(getFrom(uv + off), getTo(uv + off), smoothstep(0.35, 0.65, uProgress));
    vec4 r = mix(getFrom(uv + off * 1.6), getTo(uv + off * 1.6), smoothstep(0.35, 0.65, uProgress));
    vec4 b = mix(getFrom(uv - off * 1.6), getTo(uv - off * 1.6), smoothstep(0.35, 0.65, uProgress));
    return vec4(r.r, a.g, b.b, a.a); }`,
  linearBlur: `vec4 transition(vec2 uv){ float k = sin(uProgress * PI) * 0.1; vec4 a = vec4(0.0), b = vec4(0.0);
    for (int i = 0; i < 16; i++){ vec2 o = vec2(hash(vec2(float(i), 1.3)) - 0.5, hash(vec2(float(i), 7.1)) - 0.5) * k;
      a += getFrom(uv + o); b += getTo(uv + o); }
    return mix(a / 16.0, b / 16.0, uProgress); }`,
  polkaDots: `vec4 transition(vec2 uv){ float dots = 18.0; vec2 c = fract(uv * vec2(dots * uRatio, dots)) - 0.5;
    float dist = distance(uv, vec2(0.5)); float r = uProgress * 1.6 - dist * 0.8;
    return length(c) < r ? getTo(uv) : getFrom(uv); }`,
  waterDrop: `vec4 transition(vec2 uv){ vec2 dir = uv - 0.5; float dist = length(dir * vec2(uRatio, 1.0));
    if (dist > uProgress) return mix(getFrom(uv), getTo(uv), uProgress);
    vec2 off = dir * sin(dist * 30.0 - uProgress * 30.0) * 0.03 * (1.0 - uProgress);
    return mix(getFrom(uv + off), getTo(uv), uProgress); }`,
  windowSlice: `vec4 transition(vec2 uv){ float count = 12.0; float smoothness = 0.5; float pr = smoothstep(-smoothness, 0.0, uv.x - uProgress * (1.0 + smoothness));
    float s = step(pr, fract(count * uv.x)); return mix(getFrom(uv), getTo(uv), s); }`,
  wrap: `vec4 transition(vec2 uv){ float p = uProgress; float x = uv.x + p * 1.0; float bend = sin(uv.y * PI) * 0.15 * sin(p * PI);
    x += bend; return x < 1.0 ? getFrom(vec2(x, uv.y)) : getTo(vec2(x - 1.0, uv.y)); }`,
  morph: `vec4 transition(vec2 uv){ float s = 0.1; vec4 a = getFrom(uv); vec4 b = getTo(uv); vec2 oa = ((a.rg + a.b) * 0.5) * 2.0 - 1.0; vec2 ob = ((b.rg + b.b) * 0.5) * 2.0 - 1.0;
    vec2 o = mix(oa, ob, 0.5) * s; return mix(getFrom(uv + o * uProgress), getTo(uv - o * (1.0 - uProgress)), uProgress); }`,
  mosaic: `vec4 transition(vec2 uv){ float k = sin(uProgress * PI); float n = mix(400.0, 12.0, k); vec2 s = vec2(n * uRatio, n);
    vec2 p = (floor(uv * s) + 0.5) / s; return uProgress < 0.5 ? getFrom(p) : getTo(p); }`,
  radial: `vec4 transition(vec2 uv){ vec2 d = uv - 0.5; float a = atan(d.x, d.y); float t = (a + PI) / (2.0 * PI);
    return mix(getTo(uv), getFrom(uv), smoothstep(uProgress - 0.01, uProgress + 0.01, 1.0 - t)); }`,
  wave: `vec4 transition(vec2 uv){ float w = sin(uv.y * 14.0 + uProgress * 8.0) * 0.05; float e = uProgress * 1.2 - 0.1;
    return mix(getFrom(uv), getTo(uv), smoothstep(e - 0.02, e + 0.02, 1.0 - uv.x + w)); }`,
  pageCurl: `vec4 transition(vec2 uv){ float p = uProgress; float x = 1.0 - p * 1.3 + (1.0 - uv.y) * 0.3;
    if (uv.x < x - 0.12) return getFrom(uv);
    if (uv.x > x) { float shade = smoothstep(x, x + 0.08, uv.x) * 0.5 + 0.5; vec4 t = getTo(uv); return vec4(t.rgb * shade, t.a); }
    float k = (x - uv.x) / 0.12; vec2 m = vec2(x + (x - uv.x) * 0.6, uv.y); vec4 back = inside(m) ? getFrom(m) : getTo(uv);
    return vec4(mix(back.rgb * 0.7 + 0.2, getFrom(uv).rgb, k * k), 1.0); }`,
  stereo: `vec4 transition(vec2 uv){ float p = uProgress; float s = sin(p * PI); vec2 c = vec2(0.5);
    vec2 u1 = c + (uv - c) * (1.0 + s * 0.3) + vec2(s * 0.03, 0.0); vec2 u2 = c + (uv - c) * (1.0 + s * 0.3) - vec2(s * 0.03, 0.0);
    vec4 a = mix(getFrom(u1), getTo(u1), p); vec4 b = mix(getFrom(u2), getTo(u2), p);
    return vec4(a.r, b.g, b.b, 1.0) * (1.0 - s * 0.2); }`,
  spin: `vec4 transition(vec2 uv){ float p = uProgress; float a = p * PI * 2.0; float z = 1.0 + sin(p * PI) * 2.0;
    vec2 d = (uv - 0.5) * vec2(uRatio, 1.0) * z; float s = sin(a), c = cos(a); d = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
    vec2 u = d / vec2(uRatio, 1.0) + 0.5; vec4 o = p < 0.5 ? getFrom(u) : getTo(u); return inside(u) ? o : vec4(0.0, 0.0, 0.0, 1.0); }`,
  swirl: `vec4 transition(vec2 uv){ float r = 1.0; float p = uProgress; vec2 d = uv - 0.5; float dist = length(d);
    if (dist < r) { float pct = (r - dist) / r; float a = pct * pct * sin(p * PI) * 8.0; float s = sin(a), c = cos(a); d = vec2(d.x * c - d.y * s, d.x * s + d.y * c); }
    vec2 u = d + 0.5; return mix(getFrom(u), getTo(u), p); }`,
  dreamy: `vec4 transition(vec2 uv){ float k = sin(uProgress * PI); vec2 o = vec2(0.0, sin(uv.x * 30.0) * 0.03 * k);
    return mix(getFrom(uv + o), getTo(uv + o), uProgress); }`,
  burn: `vec4 transition(vec2 uv){ float n = fbm(uv * 6.0 + uSeed); float t = uProgress * 1.3 - 0.15;
    float edge = smoothstep(t, t + 0.05, n); vec4 c = mix(getTo(uv), getFrom(uv), edge);
    float glow = (1.0 - abs(n - t - 0.025) / 0.03); glow = clamp(glow, 0.0, 1.0) * step(0.01, uProgress) * step(uProgress, 0.99);
    return vec4(c.rgb + vec3(1.0, 0.5, 0.1) * glow, 1.0); }`,
  dissolve: `vec4 transition(vec2 uv){ float n = hash(floor(uv * vec2(uRatio * 200.0, 200.0))); return n < uProgress ? getTo(uv) : getFrom(uv); }`,
  doorway: `vec4 transition(vec2 uv){ float p = uProgress; float half_ = p * 0.5;
    if (uv.x > 0.5 - half_ && uv.x < 0.5 + half_) { vec2 c = vec2(0.5); return getTo(c + (uv - c) * (0.6 + 0.4 * p)); }
    vec2 u = uv.x < 0.5 ? vec2(uv.x + half_, uv.y) : vec2(uv.x - half_, uv.y); return vec4(getFrom(u).rgb * (1.0 - p * 0.6), 1.0); }`,
  squeeze: `vec4 transition(vec2 uv){ float p = uProgress; float y0 = 0.5 * p; if (uv.y < y0 || uv.y > 1.0 - y0) return getTo(uv);
    vec2 u = vec2(uv.x, (uv.y - y0) / max(1.0 - 2.0 * y0, 1e-4)); return mix(getFrom(u), getTo(uv), p * p); }`,
  rgbFlash: `vec4 transition(vec2 uv){ float k = sin(uProgress * PI); vec2 o = vec2(0.03 * k, 0.0); float m = smoothstep(0.4, 0.6, uProgress);
    float r = mix(getFrom(uv + o), getTo(uv + o), m).r; float g = mix(getFrom(uv), getTo(uv), m).g; float b = mix(getFrom(uv - o), getTo(uv - o), m).b;
    return vec4(vec3(r, g, b) + k * k * 0.3, 1.0); }`,
  pixelize: `vec4 transition(vec2 uv){ float k = sin(uProgress * PI); float steps = 6.0; float sz = floor(k * steps) * 0.02 + 0.0005; vec2 s = vec2(sz / uRatio, sz);
    vec2 p = s.x > 0.0006 ? (floor(uv / s) + 0.5) * s : uv; return mix(getFrom(p), getTo(p), uProgress); }`,
  ripple: `vec4 transition(vec2 uv){ vec2 d = uv - 0.5; float dist = length(d); float k = sin(uProgress * PI);
    vec2 o = d / max(dist, 1e-4) * sin(dist * 50.0 - uProgress * 25.0) * 0.02 * k; return mix(getFrom(uv + o), getTo(uv + o), uProgress); }`,
};

export const TRANSITIONS = [
  ['fade', 'Çapraz geçiş'], ['fadeBlack', 'Siyaha geçiş'], ['fadeWhite', 'Beyaza geçiş'], ['flash', 'Flaş'],
  ['bowtieH', 'Papyon yatay'], ['bowtieV', 'Papyon dikey'], ['directional', 'Yönlü'], ['glitchMemories', 'Glitch anılar'],
  ['pageCurl', 'Sayfa kıvrımı'], ['linearBlur', 'Doğrusal bulanık'], ['polkaDots', 'Puantiye'], ['simpleZoom', 'Basit zoom'],
  ['stereo', 'Stereo görüntü'], ['waterDrop', 'Su damlası'], ['windowSlice', 'Pencere dilimi'], ['wrap', 'Sarma'],
  ['morph', 'Dönüşüm'], ['wipeLeft', 'Sola sil'], ['wipeRight', 'Sağa sil'], ['wipeUp', 'Yukarı sil'], ['wipeDown', 'Aşağı sil'],
  ['circleCrop', 'Daire kırp'], ['circleOpen', 'Daire aç'], ['mosaic', 'Mozaik'], ['radial', 'Saat yönü'], ['wave', 'Dalga'],
  ['slideLeft', 'Sola kaydır'], ['slideRight', 'Sağa kaydır'], ['slideUp', 'Yukarı kaydır'], ['slideDown', 'Aşağı kaydır'],
  ['whipPan', 'Hızlı kaydırma'], ['crossZoom', 'Zoom bulanık'], ['diamond', 'Elmas'], ['heart', 'Kalp'], ['spin', 'Dönerek'],
  ['swirl', 'Girdap'], ['dreamy', 'Rüya'], ['burn', 'Yanma'], ['dissolve', 'Çözülme'], ['doorway', 'Kapı'], ['squeeze', 'Sıkıştır'],
  ['rgbFlash', 'RGB flaş'], ['pixelize', 'Pikselleş'], ['ripple', 'Halka dalga'],
].map(([id, name]) => ({ id, name }));

export const TRANSITION_MAP = Object.fromEntries(TRANSITIONS.map((t) => [t.id, t]));

export function transitionShaders() {
  const out = {};
  for (const [id, body] of Object.entries(T)) {
    out[`tr_${id}`] = `${HEAD}${body}\nvoid main(){ outColor = transition(vUv); }`;
  }
  return out;
}

// FAZ E1: kategoriler
export const TRANSITION_CATEGORIES = [
  ['all', 'Tümü'], ['basic', 'Temel'], ['wipe', 'Kaydırma / Silme'], ['zoom', 'Zoom'], ['distort', 'Bozulma'], ['shape', 'Şekil'], ['style', 'Stil'],
];
const TR_CAT = {
  fade: 'basic', fadeBlack: 'basic', fadeWhite: 'basic', flash: 'basic', dissolve: 'basic',
  wipeLeft: 'wipe', wipeRight: 'wipe', wipeUp: 'wipe', wipeDown: 'wipe', slideLeft: 'wipe', slideRight: 'wipe', slideUp: 'wipe', slideDown: 'wipe',
  whipPan: 'wipe', directional: 'wipe', windowSlice: 'wipe', radial: 'wipe', pageCurl: 'wipe', doorway: 'wipe', squeeze: 'wipe', wrap: 'wipe',
  simpleZoom: 'zoom', crossZoom: 'zoom', spin: 'zoom', stereo: 'zoom', linearBlur: 'zoom',
  glitchMemories: 'distort', rgbFlash: 'distort', pixelize: 'distort', mosaic: 'distort', morph: 'distort', wave: 'distort', ripple: 'distort', swirl: 'distort', waterDrop: 'distort',
  circleOpen: 'shape', circleCrop: 'shape', diamond: 'shape', heart: 'shape', bowtieH: 'shape', bowtieV: 'shape', polkaDots: 'shape',
  burn: 'style', dreamy: 'style',
};
for (const t of TRANSITIONS) t.cat = TR_CAT[t.id] || 'style';

// FAZ E7: yön ailesi — tek geçiş + yön seçimi
export const TRANSITION_FAMILIES = {
  wipe: { label: 'Silme', dirs: [['wipeLeft', '←'], ['wipeRight', '→'], ['wipeUp', '↑'], ['wipeDown', '↓']] },
  slide: { label: 'Kaydırma', dirs: [['slideLeft', '←'], ['slideRight', '→'], ['slideUp', '↑'], ['slideDown', '↓']] },
  bowtie: { label: 'Papyon', dirs: [['bowtieH', '↔'], ['bowtieV', '↕']] },
};
export function familyOf(id) {
  for (const [key, f] of Object.entries(TRANSITION_FAMILIES)) if (f.dirs.some(([d]) => d === id)) return { key, ...f };
  return null;
}

// FAZ E7: yumuşatma eğrisi (ilerlemeye uygulanır)
export const TRANSITION_EASES = [['linear', 'Doğrusal'], ['smooth', 'Yumuşak'], ['in', 'Yavaş başla'], ['out', 'Yavaş bitir'], ['snap', 'Keskin']];
export function easeProgress(p, ease) {
  const x = Math.max(0, Math.min(1, p));
  switch (ease) {
    case 'smooth': return x * x * (3 - 2 * x);
    case 'in': return x * x * x;
    case 'out': return 1 - Math.pow(1 - x, 3);
    case 'snap': return x < 0.5 ? 16 * x ** 5 : 1 - Math.pow(-2 * x + 2, 5) / 2;
    default: return x;
  }
}
