// Renk filtreleri (hazır renk düzenleri). Hepsi tek "grade" shader'ı ile uygulanır.
const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function f(id, name, o = {}) {
  return {
    id,
    name,
    mat: o.mat || I,
    off: o.off || [0, 0, 0],
    sat: o.sat ?? 1,
    contrast: o.contrast ?? 1,
    bright: o.bright ?? 1,
    gamma: o.gamma ?? 1,
    shadow: o.shadow || [0, 0, 0],
    high: o.high || [0, 0, 0],
    fade: o.fade ?? 0,
    mode: o.mode ?? 0,
    vignette: o.vignette ?? 0,
    hue: o.hue ?? 0,
  };
}

const SEPIA = [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131];

export const FILTERS = [
  f('normal', 'Normal'),
  f('grayscale', 'Gri tonlama', { sat: 0 }),
  f('invert', 'Negatif', { mode: 1 }),
  f('sepia', 'Sepya', { mat: SEPIA }),
  f('solarize', 'Solarize', { mode: 2 }),
  f('dramatic', 'Dramatik', { contrast: 1.45, sat: 0.8, vignette: 0.35, shadow: [-0.02, 0.0, 0.04] }),
  f('bright', 'Parlak', { bright: 1.18, gamma: 1.12, contrast: 0.95 }),
  f('cold', 'Soğuk', { mat: [0.9, 0, 0, 0, 1.0, 0, 0, 0, 1.15], shadow: [0, 0.03, 0.08] }),
  f('warm', 'Sıcak', { mat: [1.12, 0, 0, 0, 1.02, 0, 0, 0, 0.86], high: [0.04, 0.02, 0] }),
  f('vibrant', 'Canlı', { sat: 1.6, contrast: 1.1 }),
  f('vintage', 'Vintage', { mat: [0.75, 0.25, 0.08, 0.2, 0.75, 0.08, 0.15, 0.25, 0.6], fade: 0.14, vignette: 0.35, contrast: 0.95 }),
  f('bluehour', 'Mavi saat', { shadow: [0.0, 0.03, 0.12], high: [0.08, 0.02, 0.05], sat: 0.9, contrast: 1.05 }),
  f('hardboost', 'Sert güç', { contrast: 1.6, sat: 1.3, gamma: 0.95 }),
  f('magic', 'Büyülü', { shadow: [0.08, 0.0, 0.14], high: [0.05, 0.0, 0.08], sat: 1.15, hue: -8 }),
  f('natural', 'Doğal', { sat: 1.1, contrast: 1.05, gamma: 1.05 }),
  f('lushgreen', 'Yemyeşil', { mat: [0.95, 0, 0, 0, 1.15, 0, 0, 0, 0.95], sat: 1.2, shadow: [0, 0.04, 0.0] }),
  f('orangeteal', 'Turuncu-Turkuaz', { shadow: [-0.02, 0.06, 0.09], high: [0.12, 0.05, -0.05], sat: 1.15, contrast: 1.08 }),
  f('shadow', 'Gölge', { bright: 0.78, contrast: 1.3, sat: 0.7 }),
  f('coffee', 'Kahve', { mat: [0.9, 0.12, 0.02, 0.1, 0.8, 0.02, 0.05, 0.1, 0.65], fade: 0.08, sat: 0.75 }),
  f('chemical', 'Kimyasal', { mat: [1.05, -0.05, 0.05, 0.0, 1.15, -0.1, 0.1, -0.1, 0.85], contrast: 1.2, sat: 1.25, shadow: [0.0, 0.05, 0.08] }),
  f('clay', 'Kil', { mat: [1.0, 0.05, 0.0, 0.05, 0.9, 0.0, 0.05, 0.05, 0.8], sat: 0.7, fade: 0.1, contrast: 1.05 }),
  f('cobalt', 'Kobalt', { mat: [0.6, 0.3, 0.1, 0.3, 0.6, 0.1, 0.35, 0.35, 0.9], contrast: 1.15 }),
  f('blush', 'Pembe', { high: [0.1, 0.02, 0.06], shadow: [0.04, 0.0, 0.02], fade: 0.12, sat: 0.9 }),
  f('western', 'Western', { mat: [1.1, 0.1, 0, 0.05, 0.95, 0, 0, 0.05, 0.7], contrast: 1.25, sat: 0.8, vignette: 0.3 }),
  f('noir', 'Noir', { sat: 0, contrast: 1.55, vignette: 0.45, gamma: 0.95 }),
  f('faded', 'Soluk', { fade: 0.25, sat: 0.75, contrast: 0.9 }),
  f('cyberpunk', 'Siberpunk', { shadow: [0.06, 0.0, 0.16], high: [0.12, -0.02, 0.1], sat: 1.3, contrast: 1.15, hue: 6 }),
  f('sunset', 'Gün batımı', { mat: [1.15, 0.05, 0, 0, 0.95, 0, 0.05, 0, 0.85], high: [0.1, 0.03, -0.02], shadow: [0.05, 0, 0.06] }),
  f('matrix', 'Matrix', { mat: [0.4, 0.3, 0.1, 0.3, 1.0, 0.2, 0.2, 0.3, 0.4], contrast: 1.2 }),
  f('polaroid', 'Polaroid', { mat: [1.438, -0.062, -0.062, -0.122, 1.378, -0.122, -0.016, -0.016, 1.483], off: [-0.03, 0.05, -0.02] }),
  f('kodak', 'Retro film', { mat: [1.13, -0.1, 0.06, 0.1, 0.92, 0.05, -0.12, 0.06, 1.12], contrast: 1.1, sat: 1.05 }),
  f('technicolor', 'Tekno renk', { mat: [1.91, -0.85, -0.09, -0.31, 1.76, -0.21, -0.23, -0.75, 1.69], off: [0.04, -0.02, 0.0], sat: 0.85 }),
  f('lomo', 'Lomo', { contrast: 1.3, sat: 1.25, vignette: 0.6 }),
  f('moonlight', 'Ay ışığı', { mat: [0.5, 0.4, 0.1, 0.5, 0.4, 0.1, 0.55, 0.45, 0.2], bright: 0.85, shadow: [0, 0.02, 0.08] }),
  f('posterize', 'Afiş', { mode: 3, sat: 1.2 }),
];

export const FILTER_MAP = Object.fromEntries(FILTERS.map((x) => [x.id, x]));

// FAZ I4: filtre kategorileri
export const FILTER_CATEGORIES = [
  ['all', 'Tümü'],
  ['cinematic', 'Sinematik'],
  ['retro', 'Retro'],
  ['bw', 'S/B'],
  ['game', 'Oyun'],
  ['tone', 'Ton'],
];
export const FILTER_CATEGORY = {
  dramatic: 'cinematic', orangeteal: 'cinematic', bluehour: 'cinematic', shadow: 'cinematic', moonlight: 'cinematic', natural: 'cinematic', technicolor: 'cinematic',
  sepia: 'retro', vintage: 'retro', faded: 'retro', polaroid: 'retro', kodak: 'retro', lomo: 'retro', western: 'retro', coffee: 'retro',
  grayscale: 'bw', noir: 'bw', invert: 'bw', solarize: 'bw',
  cyberpunk: 'game', matrix: 'game', hardboost: 'game', vibrant: 'game', chemical: 'game', posterize: 'game', magic: 'game',
  bright: 'tone', cold: 'tone', warm: 'tone', lushgreen: 'tone', clay: 'tone', cobalt: 'tone', blush: 'tone', sunset: 'tone',
};

export const DEFAULT_COLOR = {
  r: 1, g: 1, b: 1, opacity: 1,
  saturation: 1, hue: 0, vibrance: 0,
  brightness: 1, contrast: 1, gamma: 1,
  // FAZ I3: ışık/beyaz dengesi (hepsi 0 = etkisiz; -1…1, pozlama stop cinsinden)
  exposure: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
};

// HSL bantları: kırmızı, turuncu, sarı, yeşil, camgöbeği, mavi, mor, macenta
export const HSL_BANDS = [
  ['red', 'Kırmızı', 0, '#ef4444'], ['orange', 'Turuncu', 30, '#f97316'], ['yellow', 'Sarı', 60, '#eab308'], ['green', 'Yeşil', 120, '#22c55e'],
  ['aqua', 'Camgöbeği', 180, '#06b6d4'], ['blue', 'Mavi', 240, '#3b82f6'], ['purple', 'Mor', 275, '#8b5cf6'], ['magenta', 'Macenta', 310, '#d946ef'],
];
export const CURVE_POINTS = 5; // x = 0, .25, .5, .75, 1
export const IDENTITY_CURVE = [0, 0.25, 0.5, 0.75, 1];
const CURVE_CH = ['m', 'r', 'g', 'b'];

const hslNeutral = (h) => !h || Object.values(h).every((b) => !b || (Math.abs(b.h || 0) < 1e-4 && Math.abs(b.s || 0) < 1e-4 && Math.abs(b.l || 0) < 1e-4));
const curveNeutral = (cv) => !cv || CURVE_CH.every((ch) => !cv[ch] || cv[ch].every((v, i) => Math.abs(v - IDENTITY_CURVE[i]) < 1e-4));

export function isNeutralColor(c) {
  if (!c) return true;
  return Object.keys(DEFAULT_COLOR).every((k) => Math.abs((c[k] ?? DEFAULT_COLOR[k]) - DEFAULT_COLOR[k]) < 1e-4) && hslNeutral(c.hsl) && curveNeutral(c.curves);
}

// grade shader uniform seti
export function gradeUniforms(color = DEFAULT_COLOR, filter = null, extraOpacity = 1, extraHue = 0) {
  const c = { ...DEFAULT_COLOR, ...(color || {}) };
  const fl = FILTER_MAP[filter?.name] || FILTER_MAP.normal;
  const amount = filter?.name && filter.name !== 'normal' ? (filter.intensity ?? 1) : 0;
  return {
    uRGB: [c.r, c.g, c.b],
    uOpacity: c.opacity * extraOpacity,
    uSat: c.saturation,
    uHue: c.hue + extraHue,
    uVib: c.vibrance,
    uBright: c.brightness,
    uContrast: c.contrast,
    uGamma: c.gamma,
    uLight: [c.exposure || 0, c.temperature || 0, c.tint || 0, 0],
    uTone: [c.shadows || 0, c.highlights || 0, c.whites || 0, c.blacks || 0],
    uHslOn: hslNeutral(c.hsl) ? 0 : 1,
    uHsl: new Float32Array(HSL_BANDS.flatMap(([id]) => { const b = c.hsl?.[id] || {}; return [b.h || 0, b.s || 0, b.l || 0]; })),
    uCurveOn: curveNeutral(c.curves) ? 0 : 1,
    uCurve: new Float32Array(CURVE_CH.flatMap((ch) => (c.curves?.[ch]?.length === CURVE_POINTS ? c.curves[ch] : IDENTITY_CURVE))),
    uFMat: new Float32Array([fl.mat[0], fl.mat[3], fl.mat[6], fl.mat[1], fl.mat[4], fl.mat[7], fl.mat[2], fl.mat[5], fl.mat[8]]),
    uFOff: fl.off,
    uFSat: fl.sat,
    uFContrast: fl.contrast,
    uFBright: fl.bright,
    uFGamma: fl.gamma,
    uFShadow: fl.shadow,
    uFHigh: fl.high,
    uFFade: fl.fade,
    uFMode: fl.mode,
    uFVignette: fl.vignette,
    uFHue: fl.hue,
    uFAmount: amount,
  };
}

export const GRADE_FRAG = `
uniform vec3 uRGB; uniform float uOpacity; uniform float uSat; uniform float uHue; uniform float uVib;
uniform float uBright; uniform float uContrast; uniform float uGamma;
uniform vec4 uLight; uniform vec4 uTone; uniform int uHslOn; uniform vec3 uHsl[8]; uniform int uCurveOn; uniform float uCurve[20];
const float HSL_C[8] = float[8](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 275.0, 310.0);
float curveAt(int base, float x){
  x = clamp(x, 0.0, 1.0) * 4.0;
  int i = int(min(floor(x), 3.0));
  float t = x - float(i);
  float a = uCurve[base + i]; float b = uCurve[base + i + 1];
  float m0 = (i > 0) ? (b - uCurve[base + i - 1]) * 0.5 : (b - a);
  float m1 = (i < 3) ? (uCurve[base + i + 2] - a) * 0.5 : (b - a);
  float t2 = t * t; float t3 = t2 * t;
  return (2.0 * t3 - 3.0 * t2 + 1.0) * a + (t3 - 2.0 * t2 + t) * m0 + (-2.0 * t3 + 3.0 * t2) * b + (t3 - t2) * m1;
}
vec3 hslBands(vec3 c){
  vec3 h = rgb2hsv(clamp(c, 0.0, 1.0));
  float deg = h.x * 360.0;
  // Komşu iki bant arasında doğrusal paylaşım: bant merkezinde etki tam, toplam ağırlık her yerde 1
  int i0 = 7; int i1 = 0; float t = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = HSL_C[i]; float b = (i < 7) ? HSL_C[i + 1] : 360.0;
    if (deg >= a && deg < b) { i0 = i; i1 = (i < 7) ? i + 1 : 0; t = (deg - a) / (b - a); }
  }
  vec3 d = mix(uHsl[i0], uHsl[i1], t);
  float k = smoothstep(0.02, 0.25, h.y);
  h.x = fract(h.x + d.x * k * 30.0 / 360.0 + 1.0);
  h.z = clamp(h.z * (1.0 + d.z * k * 0.6), 0.0, 1.0);
  vec3 o = hsv2rgb(h);
  // doygunluk luma'ya doğru (HSV'de kırmızı beyaza giderdi)
  return max(mix(vec3(luma(o)), o, 1.0 + d.y * k), 0.0);
}
uniform mat3 uFMat; uniform vec3 uFOff; uniform float uFSat; uniform float uFContrast; uniform float uFBright;
uniform float uFGamma; uniform vec3 uFShadow; uniform vec3 uFHigh; uniform float uFFade; uniform int uFMode;
uniform float uFVignette; uniform float uFHue; uniform float uFAmount;
vec3 satf(vec3 c, float s){ float l = luma(c); return mix(vec3(l), c, s); }
vec3 filt(vec3 c){
  vec3 o = uFMat * c + uFOff;
  if (uFMode == 1) o = 1.0 - o;
  if (uFMode == 2) o = mix(o, 1.0 - o, step(0.5, o));
  if (uFMode == 3) o = floor(o * 5.0 + 0.5) / 5.0;
  if (abs(uFHue) > 0.01) o = hueShift(clamp(o, 0.0, 1.0), uFHue);
  o = satf(o, uFSat);
  o = (o - 0.5) * uFContrast + 0.5;
  o *= uFBright;
  o = pow(max(o, 0.0), vec3(1.0 / uFGamma));
  float l = luma(clamp(o, 0.0, 1.0));
  o += uFShadow * (1.0 - smoothstep(0.0, 0.6, l)) + uFHigh * smoothstep(0.4, 1.0, l);
  o = mix(o, vec3(0.5) + o * 0.5, uFFade);
  float d = distance(vUv, vec2(0.5));
  o *= 1.0 - uFVignette * smoothstep(0.3, 0.85, d);
  return o;
}
void main(){
  vec4 s = unpre(texture(uTex, vUv));
  vec3 c = s.rgb;
  if (uFAmount > 0.0) c = mix(c, filt(c), uFAmount);
  c *= uRGB;
  c *= exp2(uLight.x);
  c *= vec3(1.0 + 0.18 * uLight.y, 1.0 - 0.12 * uLight.z, 1.0 - 0.18 * uLight.y);
  c.r *= 1.0 + 0.06 * uLight.z; c.b *= 1.0 + 0.06 * uLight.z;
  if (dot(abs(uTone), vec4(1.0)) > 0.0001) {
    float l = luma(clamp(c, 0.0, 1.0));
    c += uTone.x * 0.35 * (1.0 - smoothstep(0.0, 0.55, l));
    c += uTone.y * 0.35 * smoothstep(0.45, 1.0, l);
    c += uTone.z * 0.25 * smoothstep(0.7, 1.0, l);
    c += uTone.w * 0.25 * (1.0 - smoothstep(0.0, 0.3, l));
  }
  if (uHslOn == 1) c = hslBands(c);
  if (abs(uHue) > 0.01) c = hueShift(clamp(c, 0.0, 1.0), uHue);
  c = satf(c, uSat);
  if (abs(uVib) > 0.001) {
    float mx = max(c.r, max(c.g, c.b)); float mn = min(c.r, min(c.g, c.b));
    float sat = mx - mn;
    c = satf(c, 1.0 + uVib * (1.0 - sat) * 1.5);
  }
  c *= uBright;
  c = (c - 0.5) * uContrast + 0.5;
  c = pow(max(c, 0.0), vec3(1.0 / max(uGamma, 0.01)));
  if (uCurveOn == 1) {
    c = vec3(curveAt(5, c.r), curveAt(10, c.g), curveAt(15, c.b));
    c = vec3(curveAt(0, c.r), curveAt(0, c.g), curveAt(0, c.b));
  }
  outColor = pre(vec4(clamp(c, 0.0, 1.0), s.a * uOpacity));
}`;
