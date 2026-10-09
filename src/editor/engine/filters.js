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

export const DEFAULT_COLOR = {
  r: 1, g: 1, b: 1, opacity: 1,
  saturation: 1, hue: 0, vibrance: 0,
  brightness: 1, contrast: 1, gamma: 1,
};

export function isNeutralColor(c) {
  if (!c) return true;
  return Object.keys(DEFAULT_COLOR).every((k) => Math.abs((c[k] ?? DEFAULT_COLOR[k]) - DEFAULT_COLOR[k]) < 1e-4);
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
  outColor = pre(vec4(clamp(c, 0.0, 1.0), s.a * uOpacity));
}`;
