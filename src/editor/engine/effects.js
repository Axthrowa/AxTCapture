// Efekt kataloğu: her efekt kendi parametreleri ve GLSL uygulamasıyla.
// apply(gl, tex, params, ctx) -> yeni hedef (girdi korunur) ya da aynı doku.
// ctx: { scale: H/1080, time, local, progress, width, height }

const P = (key, label, min, max, step, def, extra = {}) => ({ key, label, type: 'range', min, max, step, default: def, ...extra });
const C = (key, label, def) => ({ key, label, type: 'color', default: def });
const B = (key, label, def) => ({ key, label, type: 'bool', default: def });
const S = (key, label, options, def) => ({ key, label, type: 'select', options, default: def });

import { SHADERS2, EFFECTS2 } from './effects2';

export function hexToRgb(hex) {
  const h = String(hex || '#000000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h.slice(0, 6), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export const SHADERS = {
  copy: `void main(){ outColor = texture(uTex, vUv); }`,
  blur9: `uniform vec2 uDir;
    void main(){
      vec4 c = texture(uTex, vUv) * 0.2270270270;
      c += texture(uTex, vUv + uDir * 1.3846153846) * 0.3162162162;
      c += texture(uTex, vUv - uDir * 1.3846153846) * 0.3162162162;
      c += texture(uTex, vUv + uDir * 3.2307692308) * 0.0702702703;
      c += texture(uTex, vUv - uDir * 3.2307692308) * 0.0702702703;
      outColor = c; }`,
  mixop: `uniform float uAmount; void main(){ outColor = mix(texture(uTex, vUv), texture(uTex2, vUv), uAmount); }`,
  under: `void main(){ vec4 top = texture(uTex, vUv); vec4 bot = texture(uTex2, vUv); outColor = top + bot * (1.0 - top.a); }`,
  pixelate: `uniform float uSize;
    void main(){ vec2 s = vec2(max(1.0, uSize * uScale)); vec2 p = (floor(vUv * uRes / s) + 0.5) * s; outColor = texture(uTex, p / uRes); }`,
  noise: `uniform float uAmount; uniform float uSeed;
    void main(){ vec4 c = unpre(texture(uTex, vUv)); float n = hash(vUv * uRes + uSeed * 91.7) - 0.5;
      c.rgb += n * uAmount; outColor = pre(vec4(clamp(c.rgb, 0.0, 1.0), c.a)); }`,
  emboss: `uniform float uStrength;
    void main(){ vec2 px = 1.0 / uRes * uScale; vec4 c = texture(uTex, vUv);
      vec3 a = unpre(texture(uTex, vUv - px)).rgb; vec3 b = unpre(texture(uTex, vUv + px)).rgb;
      float g = 0.5 + luma(b - a) * uStrength;
      outColor = pre(vec4(vec3(g), c.a)); }`,
  crosshatch: `void main(){ vec4 c = unpre(texture(uTex, vUv)); float l = luma(c.rgb); vec2 p = vUv * uRes / max(uScale, 0.25);
      float ink = 0.0;
      if (l < 0.85 && fract((p.x + p.y) / 10.0) < 0.12) ink = 1.0;
      if (l < 0.6 && fract((p.x - p.y) / 10.0) < 0.12) ink = 1.0;
      if (l < 0.4 && fract((p.x + p.y - 5.0) / 10.0) < 0.12) ink = 1.0;
      if (l < 0.2 && fract((p.x - p.y - 5.0) / 10.0) < 0.12) ink = 1.0;
      outColor = pre(vec4(vec3(1.0 - ink), c.a)); }`,
  dot: `uniform float uSize; uniform float uAngle; uniform float uGray;
    void main(){ vec4 c = unpre(texture(uTex, vUv)); float s = sin(radians(uAngle)), co = cos(radians(uAngle));
      vec2 p = vUv * uRes; vec2 r = vec2(co * p.x - s * p.y, s * p.x + co * p.y) / max(1.0, uSize * uScale);
      float pattern = sin(r.x * PI) * sin(r.y * PI) * 4.0;
      vec3 base = mix(c.rgb, vec3(luma(c.rgb)), uGray);
      vec3 o = base * 10.0 - 5.0 + pattern;
      if (uGray > 0.5) o = vec3(luma(base) * 10.0 - 5.0 + pattern);
      outColor = pre(vec4(clamp(o, 0.0, 1.0), c.a)); }`,
  crt: `uniform float uCurve; uniform float uLine; uniform float uContrast; uniform float uNoise; uniform float uVig; uniform float uSeed;
    void main(){ vec2 uv = vUv * 2.0 - 1.0; vec2 off = uv.yx * uv.yx * uCurve * 0.1; uv = uv + uv * off; uv = uv * 0.5 + 0.5;
      if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) { outColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
      vec4 c = unpre(texture(uTex, uv));
      float line = 0.5 + 0.5 * sin(uv.y * uRes.y / max(1.0, uLine * uScale) * PI);
      c.rgb *= 1.0 - uContrast * (1.0 - line);
      c.rgb += (hash(uv * uRes + uSeed) - 0.5) * uNoise;
      float d = distance(uv, vec2(0.5)); c.rgb *= 1.0 - uVig * smoothstep(0.3, 0.75, d);
      outColor = pre(vec4(clamp(c.rgb, 0.0, 1.0), c.a)); }`,
  oldfilm: `uniform float uSepia; uniform float uNoise; uniform float uScratch; uniform float uVig; uniform float uSeed;
    void main(){ vec4 c = unpre(texture(uTex, vUv)); vec3 g = vec3(luma(c.rgb));
      vec3 sep = vec3(dot(c.rgb, vec3(0.393,0.769,0.189)), dot(c.rgb, vec3(0.349,0.686,0.168)), dot(c.rgb, vec3(0.272,0.534,0.131)));
      vec3 o = mix(c.rgb, sep, uSepia);
      o += (hash(vUv * uRes + uSeed * 13.1) - 0.5) * uNoise;
      float sx = hash(vec2(floor(uSeed * 7.0), 3.1)); float sw = 0.0015;
      if (hash(vec2(floor(uSeed * 7.0), 9.7)) < uScratch) o *= mix(1.0, 0.45, 1.0 - smoothstep(0.0, sw, abs(vUv.x - sx)));
      float flicker = 1.0 + (hash(vec2(floor(uSeed * 24.0), 1.0)) - 0.5) * 0.08;
      o *= flicker;
      float d = distance(vUv, vec2(0.5)); o *= 1.0 - uVig * smoothstep(0.25, 0.8, d);
      outColor = pre(vec4(clamp(o, 0.0, 1.0), c.a)); }`,
  outline: `uniform float uThick; uniform vec3 uColor; uniform float uAlpha;
    void main(){ vec4 c = texture(uTex, vUv); float m = 0.0; vec2 px = uThick * uScale / uRes;
      for (int i = 0; i < 16; i++){ float a = float(i) / 16.0 * 2.0 * PI; m = max(m, texture(uTex, vUv + vec2(cos(a), sin(a)) * px).a);
        m = max(m, texture(uTex, vUv + vec2(cos(a), sin(a)) * px * 0.5).a); }
      vec4 o = vec4(uColor, 1.0) * m * uAlpha;
      outColor = c + o * (1.0 - c.a); }`,
  alphaTint: `uniform vec3 uColor; uniform float uAlpha; uniform vec2 uOffset;
    void main(){ float a = texture(uTex, vUv - uOffset / uRes).a; outColor = vec4(uColor, 1.0) * a * uAlpha; }`,
  glowmix: `uniform float uOuter; uniform float uInner; uniform vec3 uColor;
    void main(){ vec4 c = texture(uTex, vUv); float g = texture(uTex2, vUv).a;
      vec4 glow = vec4(uColor, 1.0) * clamp(g * uOuter, 0.0, 1.0);
      vec4 o = c + glow * (1.0 - c.a);
      o.rgb += uColor * uInner * (1.0 - g) * c.a;
      outColor = o; }`,
  bevel: `uniform float uThick; uniform float uAngle; uniform float uLight; uniform float uShadow;
    void main(){ vec4 c = texture(uTex, vUv); vec2 d = vec2(cos(radians(uAngle)), sin(radians(uAngle))) * uThick * uScale / uRes;
      float a1 = texture(uTex, vUv + d).a; float a2 = texture(uTex, vUv - d).a;
      vec4 u = unpre(c); vec3 o = u.rgb;
      o = mix(o, vec3(1.0), clamp(a2 - a1, 0.0, 1.0) * uLight);
      o = mix(o, vec3(0.0), clamp(a1 - a2, 0.0, 1.0) * uShadow);
      if (c.a > 0.99) { float e = 1.0 - smoothstep(0.0, uThick * uScale, min(min(vUv.x, 1.0 - vUv.x) * uRes.x, min(vUv.y, 1.0 - vUv.y) * uRes.y));
        o = mix(o, vec3(1.0), e * uLight * step(0.5, (vUv.y + vUv.x) * 0.5 + 0.0) * 0.6);
        o = mix(o, vec3(0.0), e * uShadow * (1.0 - step(0.5, (vUv.y + vUv.x) * 0.5)) * 0.6); }
      outColor = pre(vec4(o, u.a)); }`,
  screenAdd: `uniform float uStrength; uniform float uBright;
    void main(){ vec4 c = texture(uTex, vUv); vec4 b = texture(uTex2, vUv) * uStrength;
      vec3 o = 1.0 - (1.0 - c.rgb * uBright) * (1.0 - b.rgb);
      outColor = vec4(o, max(c.a, b.a)); }`,
  bright: `uniform float uThreshold;
    void main(){ vec4 c = unpre(texture(uTex, vUv)); float l = luma(c.rgb); float k = smoothstep(uThreshold, uThreshold + 0.15, l);
      outColor = pre(vec4(c.rgb * k, c.a)); }`,
  addop: `uniform float uStrength; uniform float uBright;
    void main(){ vec4 c = texture(uTex, vUv); vec4 b = texture(uTex2, vUv); outColor = vec4(c.rgb * uBright + b.rgb * uStrength, c.a); }`,
  bulge: `uniform vec2 uCenter; uniform float uRadius; uniform float uStrength;
    void main(){ vec2 c = pt(uCenter); vec2 asp = vec2(uRes.x / uRes.y, 1.0); vec2 d = (vUv - c) * asp; float r = length(d);
      vec2 uv = vUv; float R = uRadius;
      if (r < R) { float pct = r / R;
        float k = uStrength >= 0.0 ? mix(1.0, smoothstep(0.0, 1.0, pct), uStrength * 0.75) : mix(1.0, 1.0 + (1.0 - pct) * 0.9, -uStrength);
        uv = c + d * k / asp; }
      outColor = texture(uTex, uv); }`,
  twist: `uniform vec2 uCenter; uniform float uRadius; uniform float uAngle;
    void main(){ vec2 c = pt(uCenter); vec2 asp = vec2(uRes.x / uRes.y, 1.0); vec2 d = (vUv - c) * asp; float r = length(d);
      vec2 uv = vUv; if (r < uRadius) { float pct = (uRadius - r) / uRadius; float th = pct * pct * radians(uAngle);
        float s = sin(th), co = cos(th); d = vec2(d.x * co - d.y * s, d.x * s + d.y * co); uv = c + d / asp; }
      outColor = texture(uTex, uv); }`,
  chroma: `uniform vec3 uKey; uniform float uSim; uniform float uSmooth; uniform float uSpill;
    vec2 rgb2uv(vec3 c){ return vec2(c.r * -0.169 + c.g * -0.331 + c.b * 0.5 + 0.5, c.r * 0.5 + c.g * -0.419 + c.b * -0.081 + 0.5); }
    void main(){ vec4 c = unpre(texture(uTex, vUv));
      float d = distance(rgb2uv(c.rgb), rgb2uv(uKey));
      float base = d - uSim; float a = pow(clamp(base / max(uSmooth, 0.0001), 0.0, 1.0), 1.5);
      float spill = pow(clamp(base / max(uSpill, 0.0001), 0.0, 1.0), 1.5);
      float l = luma(c.rgb); vec3 o = mix(vec3(l), c.rgb, spill);
      outColor = pre(vec4(o, c.a * a)); }`,
  overlay: `uniform vec3 uColor; uniform float uAlpha;
    void main(){ vec4 c = unpre(texture(uTex, vUv)); outColor = pre(vec4(mix(c.rgb, uColor, uAlpha), c.a)); }`,
  replace: `uniform vec3 uFrom; uniform vec3 uTo; uniform float uTol;
    void main(){ vec4 c = unpre(texture(uTex, vUv)); float d = distance(c.rgb, uFrom);
      float k = 1.0 - smoothstep(uTol * 0.7, uTol, d); vec3 o = mix(c.rgb, uTo + (c.rgb - uFrom) * 0.5, k);
      outColor = pre(vec4(clamp(o, 0.0, 1.0), c.a)); }`,
  godray: `uniform float uAngle; uniform float uGain; uniform float uLac; uniform float uSeed; uniform vec3 uColor;
    void main(){ vec4 c = texture(uTex, vUv); vec2 dir = vec2(cos(radians(uAngle)), sin(radians(uAngle)));
      vec2 p = vUv * vec2(uRes.x / uRes.y, 1.0);
      float across = dot(p, vec2(-dir.y, dir.x)); float along = dot(p, dir);
      float n = fbm(vec2(across * uLac * 6.0, uSeed * 0.3));
      float rays = smoothstep(0.35, 0.9, n) * uGain * (0.6 + 0.4 * (1.0 - fract(along)));
      vec3 o = c.rgb + uColor * rays * c.a;
      outColor = vec4(min(o, vec3(c.a)), c.a); }`,
  hsl: `uniform float uH; uniform float uS; uniform float uL; uniform float uColorize;
    void main(){ vec4 c = unpre(texture(uTex, vUv)); vec3 h = rgb2hsv(c.rgb);
      if (uColorize > 0.5) { h.x = fract(uH / 360.0); h.y = clamp(uS * 0.5 + 0.5, 0.0, 1.0); }
      else { h.x = fract(h.x + uH / 360.0); h.y = clamp(h.y * (1.0 + uS), 0.0, 1.0); }
      vec3 o = hsv2rgb(h); o = uL >= 0.0 ? mix(o, vec3(1.0), uL) : o * (1.0 + uL);
      outColor = pre(vec4(o, c.a)); }`,
  motionblur: `uniform vec2 uVel; uniform float uSamples;
    void main(){ vec4 acc = vec4(0.0); vec2 v = uVel * uScale / uRes; float n = 0.0;
      for (int i = 0; i < 32; i++){ if (float(i) >= uSamples) break; float t = float(i) / max(uSamples - 1.0, 1.0) - 0.5; acc += texture(uTex, vUv + v * t); n += 1.0; }
      outColor = acc / n; }`,
  radialblur: `uniform vec2 uCenter; uniform float uAngle; uniform float uRadius;
    void main(){ vec2 c = pt(uCenter); vec2 asp = vec2(uRes.x / uRes.y, 1.0); vec2 d = (vUv - c) * asp; float r = length(d);
      float k = uRadius > 0.0 ? clamp(r / uRadius, 0.0, 1.0) : 1.0; vec4 acc = vec4(0.0);
      for (int i = 0; i < 24; i++){ float t = (float(i) / 23.0 - 0.5) * radians(uAngle) * k; float s = sin(t), co = cos(t);
        vec2 dd = vec2(d.x * co - d.y * s, d.x * s + d.y * co); acc += texture(uTex, c + dd / asp); }
      outColor = acc / 24.0; }`,
  zoomblur: `uniform vec2 uCenter; uniform float uStrength; uniform float uInner;
    void main(){ vec2 c = pt(uCenter); vec2 d = vUv - c; float r = length(d * vec2(uRes.x/uRes.y, 1.0));
      float k = smoothstep(uInner, uInner + 0.2, r); vec4 acc = vec4(0.0);
      for (int i = 0; i < 24; i++){ float t = float(i) / 23.0; acc += texture(uTex, c + d * (1.0 - uStrength * k * t * 0.5)); }
      outColor = acc / 24.0; }`,
  reflection: `uniform float uBoundary; uniform float uAmp; uniform float uWave; uniform float uAlpha; uniform float uSeed;
    void main(){ float b = 1.0 - uBoundary; vec4 c = texture(uTex, vUv);
      if (vUv.y < b) { float k = (b - vUv.y) / b; float off = sin(k * uWave * 40.0 + uSeed * 3.0) * uAmp * 0.02 * k;
        vec2 uv = vec2(vUv.x + off, b + (b - vUv.y)); vec4 r = uv.y <= 1.0 ? texture(uTex, uv) : vec4(0.0);
        float a = mix(uAlpha, 0.0, k); outColor = r * a + c * (1.0 - r.a * a); }
      else outColor = c; }`,
  rgbsplit: `uniform float uAmount; uniform float uAngle;
    void main(){ vec2 d = vec2(cos(radians(uAngle)), sin(radians(uAngle))) * uAmount * uScale / uRes;
      vec4 r = texture(uTex, vUv + d); vec4 g = texture(uTex, vUv); vec4 b = texture(uTex, vUv - d);
      outColor = vec4(r.r, g.g, b.b, max(max(r.a, g.a), b.a)); }`,
  shockwave: `uniform vec2 uCenter; uniform float uAmp; uniform float uWave; uniform float uBright; uniform float uRadius;
    void main(){ vec2 c = pt(uCenter); vec2 asp = vec2(uRes.x / uRes.y, 1.0); vec2 d = (vUv - c) * asp; float r = length(d);
      float w = uWave; float diff = r - uRadius; vec2 uv = vUv; float bright = 1.0;
      if (abs(diff) < w) { float pd = diff / w; float ph = 1.0 - pow(abs(pd), 2.0); float k = sin(pd * PI) * uAmp * ph;
        uv = vUv - normalize(d + 1e-5) / asp * k; bright += (uBright - 1.0) * ph; }
      vec4 o = texture(uTex, uv); outColor = vec4(o.rgb * bright, o.a); }`,
  tiltshift: `uniform float uStart; uniform float uEnd;
    void main(){ vec4 a = texture(uTex, vUv); vec4 b = texture(uTex2, vUv); float y = 1.0 - vUv.y;
      float m = y < uStart ? (uStart - y) / max(uStart, 0.01) : (y > uEnd ? (y - uEnd) / max(1.0 - uEnd, 0.01) : 0.0);
      outColor = mix(a, b, clamp(m * 2.0, 0.0, 1.0)); }`,
  glitch: `uniform float uAmount; uniform float uSlices; uniform float uSeed; uniform float uColor;
    void main(){ float row = floor((1.0 - vUv.y) * uSlices); float t = floor(uSeed * 12.0);
      float r = hash(vec2(row, t)); float shift = r > 1.0 - uAmount * 0.6 ? (hash(vec2(row * 1.7, t + 3.0)) - 0.5) * uAmount * 0.15 : 0.0;
      vec2 uv = vec2(vUv.x + shift, vUv.y); float cs = uColor * 0.01 * uAmount;
      vec4 g = texture(uTex, uv); vec4 rr = texture(uTex, uv + vec2(cs, 0.0)); vec4 bb = texture(uTex, uv - vec2(cs, 0.0));
      outColor = vec4(rr.r, g.g, bb.b, g.a); }`,
  vignette: `uniform float uAmount; uniform float uRadius; uniform float uSoft; uniform vec3 uColor;
    void main(){ vec4 c = texture(uTex, vUv); vec2 d = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
      float v = smoothstep(uRadius, uRadius + uSoft, length(d)) * uAmount;
      outColor = vec4(mix(c.rgb, uColor * c.a, v), c.a); }`,
  sharpen: `uniform float uAmount;
    void main(){ vec2 px = 1.0 / uRes; vec4 c = texture(uTex, vUv);
      vec4 n = texture(uTex, vUv + vec2(px.x, 0.0)) + texture(uTex, vUv - vec2(px.x, 0.0)) + texture(uTex, vUv + vec2(0.0, px.y)) + texture(uTex, vUv - vec2(0.0, px.y));
      vec4 o = c + (c * 4.0 - n) * uAmount; outColor = vec4(clamp(o.rgb, 0.0, o.a), c.a); }`,
  posterize: `uniform float uLevels; void main(){ vec4 c = unpre(texture(uTex, vUv)); vec3 o = floor(c.rgb * uLevels + 0.5) / uLevels; outColor = pre(vec4(o, c.a)); }`,
  kaleido: `uniform float uSides; uniform float uAngle;
    void main(){ vec2 asp = vec2(uRes.x / uRes.y, 1.0); vec2 p = (vUv - 0.5) * asp; float r = length(p); float a = atan(p.y, p.x) + radians(uAngle);
      float seg = 2.0 * PI / max(uSides, 2.0); a = mod(a, seg); a = abs(a - seg * 0.5);
      vec2 uv = vec2(cos(a), sin(a)) * r / asp + 0.5; outColor = texture(uTex, uv); }`,
  ascii: `uniform float uSize; uniform float uColored;
    int glyph(float g){
      if (g < 0.12) return 0; if (g < 0.22) return 4096; if (g < 0.32) return 65600; if (g < 0.42) return 332772;
      if (g < 0.52) return 15255086; if (g < 0.62) return 23385164; if (g < 0.72) return 15252014; if (g < 0.82) return 13199452; return 11512810; }
    void main(){ float s = max(4.0, uSize * uScale); vec2 cell = floor(vUv * uRes / s) * s + s * 0.5;
      vec4 c = unpre(texture(uTex, cell / uRes)); float g = luma(c.rgb); int ch = glyph(g);
      vec2 p = mod(vUv * uRes, s) / s; vec2 q = floor(p * 5.0); int bit = int(q.x) + int(4.0 - q.y) * 5;
      float on = (bit >= 0 && bit < 25 && ((ch >> bit) & 1) == 1) ? 1.0 : 0.0;
      vec3 col = uColored > 0.5 ? c.rgb : vec3(1.0);
      outColor = pre(vec4(col * on, c.a)); }`,
  letterbox: `uniform float uRatio; uniform vec3 uColor; uniform float uSoft;
    void main(){ float frame = uRes.x / uRes.y; float visible = clamp(frame / max(uRatio, 0.1), 0.0, 1.0); float bar = (1.0 - visible) * 0.5;
      float d = min(vUv.y, 1.0 - vUv.y); float k = smoothstep(bar - uSoft, bar + uSoft, d);
      vec4 c = texture(uTex, vUv); outColor = mix(vec4(uColor, 1.0), c, k); }`,
  zoom: `uniform vec2 uCenter; uniform float uAmount;
    void main(){ vec2 c = pt(uCenter); vec2 uv = c + (vUv - c) / max(uAmount, 0.01); outColor = (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? vec4(0.0) : texture(uTex, uv); }`,
  shake: `uniform vec2 uOff; uniform float uRot; uniform float uZoom;
    void main(){ vec2 asp = vec2(uRes.x / uRes.y, 1.0); vec2 p = (vUv - 0.5) * asp; float s = sin(uRot), c = cos(uRot);
      p = vec2(p.x * c - p.y * s, p.x * s + p.y * c) / uZoom; vec2 uv = p / asp + 0.5 + uOff;
      outColor = texture(uTex, clamp(uv, 0.0, 1.0)); }`,
  mirror: `uniform int uMode;
    void main(){ vec2 uv = vUv;
      if (uMode == 0) uv.x = uv.x > 0.5 ? 1.0 - uv.x : uv.x;
      if (uMode == 1) uv.x = uv.x < 0.5 ? 1.0 - uv.x : uv.x;
      if (uMode == 2) uv.y = uv.y < 0.5 ? 1.0 - uv.y : uv.y;
      if (uMode == 3) uv.y = uv.y > 0.5 ? 1.0 - uv.y : uv.y;
      if (uMode == 4) { uv.x = uv.x > 0.5 ? 1.0 - uv.x : uv.x; uv.y = uv.y < 0.5 ? 1.0 - uv.y : uv.y; }
      outColor = texture(uTex, uv); }`,
  thermal: `void main(){ vec4 c = unpre(texture(uTex, vUv)); float l = luma(c.rgb);
      vec3 a = vec3(0.0, 0.0, 0.5), b = vec3(0.6, 0.0, 0.8), d = vec3(1.0, 0.2, 0.0), e = vec3(1.0, 1.0, 0.0), f = vec3(1.0);
      vec3 o = l < 0.25 ? mix(a, b, l * 4.0) : l < 0.5 ? mix(b, d, (l - 0.25) * 4.0) : l < 0.75 ? mix(d, e, (l - 0.5) * 4.0) : mix(e, f, (l - 0.75) * 4.0);
      outColor = pre(vec4(o, c.a)); }`,
  nightvision: `uniform float uSeed; uniform float uNoise;
    void main(){ vec4 c = unpre(texture(uTex, vUv)); float l = luma(c.rgb) * 1.6;
      l += (hash(vUv * uRes + uSeed * 50.0) - 0.5) * uNoise; l *= 0.85 + 0.15 * sin(vUv.y * uRes.y * 1.5);
      float d = distance(vUv, vec2(0.5)); l *= 1.0 - smoothstep(0.35, 0.7, d);
      outColor = pre(vec4(vec3(0.1, 1.0, 0.2) * l, c.a)); }`,
  edges: `uniform vec3 uColor; uniform float uStrength; uniform float uKeep;
    void main(){ vec2 px = uScale / uRes; float tl = luma(unpre(texture(uTex, vUv + vec2(-px.x, px.y))).rgb), t = luma(unpre(texture(uTex, vUv + vec2(0.0, px.y))).rgb),
      tr = luma(unpre(texture(uTex, vUv + px)).rgb), l = luma(unpre(texture(uTex, vUv - vec2(px.x, 0.0))).rgb), r = luma(unpre(texture(uTex, vUv + vec2(px.x, 0.0))).rgb),
      bl = luma(unpre(texture(uTex, vUv - px)).rgb), b = luma(unpre(texture(uTex, vUv - vec2(0.0, px.y))).rgb), br = luma(unpre(texture(uTex, vUv + vec2(px.x, -px.y))).rgb);
      float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br; float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
      float e = clamp(length(vec2(gx, gy)) * uStrength, 0.0, 1.0); vec4 c = unpre(texture(uTex, vUv));
      vec3 o = c.rgb * uKeep + uColor * e; outColor = pre(vec4(clamp(o, 0.0, 1.0), c.a)); }`,
  wave: `uniform float uAmp; uniform float uFreq; uniform float uSeed; uniform float uDir;
    void main(){ vec2 uv = vUv; if (uDir < 0.5) uv.x += sin(uv.y * uFreq * 20.0 + uSeed * 4.0) * uAmp * 0.02; else uv.y += sin(uv.x * uFreq * 20.0 + uSeed * 4.0) * uAmp * 0.02;
      outColor = texture(uTex, uv); }`,
  lenschroma: `uniform float uAmount;
    void main(){ vec2 d = (vUv - 0.5); float k = uAmount * 0.02;
      vec4 r = texture(uTex, 0.5 + d * (1.0 + k)); vec4 g = texture(uTex, vUv); vec4 b = texture(uTex, 0.5 + d * (1.0 - k));
      outColor = vec4(r.r, g.g, b.b, g.a); }`,
  flash: `uniform float uAmount; uniform vec3 uColor; void main(){ vec4 c = texture(uTex, vUv); outColor = vec4(mix(c.rgb, uColor * c.a, uAmount), c.a); }`,
  fisheye: `uniform float uAmount;
    void main(){ vec2 asp = vec2(uRes.x / uRes.y, 1.0); vec2 p = (vUv - 0.5) * asp; float r = length(p);
      float k = 1.0 + uAmount * r * r; vec2 uv = p / k / asp + 0.5;
      outColor = (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? vec4(0.0) : texture(uTex, uv); }`,
  duotone: `uniform vec3 uA; uniform vec3 uB; void main(){ vec4 c = unpre(texture(uTex, vUv)); outColor = pre(vec4(mix(uA, uB, luma(c.rgb)), c.a)); }`,
  regionmix: `uniform vec4 uRect; uniform float uEllipse; uniform float uFeather;
    void main(){ vec4 a = texture(uTex, vUv); vec4 b = texture(uTex2, vUv);
      vec2 c = uRect.xy + uRect.zw * 0.5; vec2 h = max(uRect.zw * 0.5, vec2(1e-4)); vec2 d = abs(vUv - c) / h;
      float dist = uEllipse > 0.5 ? length(d) : max(d.x, d.y);
      float f = max(uFeather, 1e-4); float m = 1.0 - smoothstep(1.0 - f, 1.0, dist);
      outColor = mix(a, b, m); }`,
  scanlines: `uniform float uSpacing; uniform float uAlpha; uniform float uSeed;
    void main(){ vec4 c = texture(uTex, vUv); float y = vUv.y * uRes.y / max(1.0, uSpacing * uScale) + uSeed * 4.0;
      float l = 0.5 + 0.5 * sin(y * PI * 2.0); outColor = vec4(c.rgb * (1.0 - uAlpha * (1.0 - l)), c.a); }`,
};

function ease(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function single(name, fn) {
  return (gl, tex, p, ctx) => gl.pass(name, fn(p, ctx), [tex]);
}

export const EFFECTS = [
  { id: 'zoom', name: 'Yakınlaştırma', isNew: true, params: [P('amount', 'Miktar', 1, 4, 0.01, 1.5), P('cx', 'Merkez X', 0, 1, 0.01, 0.5), P('cy', 'Merkez Y', 0, 1, 0.01, 0.5), P('easeIn', 'Giriş süresi (sn)', 0, 5, 0.05, 0.3), P('easeOut', 'Çıkış süresi (sn)', 0, 5, 0.05, 0.3)],
    apply: (gl, tex, p, ctx) => {
      const dur = Math.max(0.001, ctx.duration || 1);
      let k = 1;
      if (p.easeIn > 0 && ctx.local < p.easeIn) k = ease(ctx.local / p.easeIn);
      if (p.easeOut > 0 && ctx.local > dur - p.easeOut) k = Math.min(k, ease(Math.max(0, (dur - ctx.local) / p.easeOut)));
      return gl.pass('zoom', { uCenter: [p.cx, p.cy], uAmount: 1 + (p.amount - 1) * k }, [tex]);
    } },
  { id: 'shake', name: 'Kamera sarsıntısı', isNew: true, params: [P('intensity', 'Şiddet', 0, 1, 0.01, 0.3), P('speed', 'Hız', 1, 40, 1, 18), P('rotation', 'Dönme', 0, 1, 0.01, 0.2)],
    apply: (gl, tex, p, ctx) => {
      const t = ctx.time * p.speed;
      const n = (a) => Math.sin(t * 1.7 + a) * 0.5 + Math.sin(t * 3.1 + a * 2.3) * 0.3 + Math.sin(t * 7.3 + a * 0.7) * 0.2;
      const k = p.intensity * 0.04;
      return gl.pass('shake', { uOff: [n(1) * k, n(4) * k], uRot: n(9) * p.rotation * 0.08, uZoom: 1 + p.intensity * 0.12 }, [tex]);
    } },
  { id: 'advancedBloom', name: 'Gelişmiş parlama', params: [P('threshold', 'Eşik', 0, 1, 0.01, 0.5), P('bloomScale', 'Parlama', 0, 3, 0.01, 1), P('brightness', 'Parlaklık', 0, 2, 0.01, 1), P('blur', 'Bulanıklık', 0, 40, 1, 8)],
    apply: (gl, tex, p, ctx) => {
      const b = gl.pass('bright', { uThreshold: p.threshold }, [tex]);
      const bl = gl.blur(b, p.blur * ctx.scale);
      gl.release(b);
      const out = gl.pass('addop', { uStrength: p.bloomScale, uBright: p.brightness }, [tex, bl]);
      gl.release(bl);
      return out;
    } },
  { id: 'ascii', name: 'ASCII', params: [P('size', 'Boyut', 4, 32, 1, 8), B('colored', 'Renkli', true)],
    apply: single('ascii', (p) => ({ uSize: p.size, uColored: p.colored })) },
  { id: 'bevel', name: 'Kabartma kenar', params: [P('thickness', 'Kalınlık', 1, 20, 1, 4), P('angle', 'Açı', 0, 360, 1, 45), P('light', 'Işık', 0, 1, 0.01, 0.7), P('shadow', 'Gölge', 0, 1, 0.01, 0.7)],
    apply: single('bevel', (p) => ({ uThick: p.thickness, uAngle: p.angle, uLight: p.light, uShadow: p.shadow })) },
  { id: 'bloom', name: 'Parlama', params: [P('strength', 'Güç', 0, 2, 0.01, 0.6), P('blur', 'Yayılma', 0, 40, 1, 10)],
    apply: (gl, tex, p, ctx) => {
      const bl = gl.blur(tex, p.blur * ctx.scale);
      const out = gl.pass('screenAdd', { uStrength: p.strength, uBright: 1 }, [tex, bl]);
      gl.release(bl);
      return out;
    } },
  { id: 'blur', name: 'Bulanıklık', params: [P('strength', 'Güç', 0, 80, 1, 8)],
    apply: (gl, tex, p, ctx) => gl.blur(tex, p.strength * ctx.scale) },
  { id: 'bulge', name: 'Şişir / Sıkıştır', params: [P('cx', 'Merkez X', 0, 1, 0.01, 0.5), P('cy', 'Merkez Y', 0, 1, 0.01, 0.5), P('radius', 'Yarıçap', 0.05, 1.5, 0.01, 0.4), P('strength', 'Güç', -1, 1, 0.01, 0.6)],
    apply: single('bulge', (p) => ({ uCenter: [p.cx, p.cy], uRadius: p.radius, uStrength: p.strength })) },
  { id: 'chromaKey', name: 'Chroma Key', isNew: true, params: [C('color', 'Anahtar renk', '#00ff00'), P('similarity', 'Benzerlik', 0, 1, 0.005, 0.4), P('smoothness', 'Yumuşaklık', 0, 1, 0.005, 0.08), P('spill', 'Taşma azaltma', 0, 1, 0.005, 0.1)],
    apply: single('chroma', (p) => ({ uKey: hexToRgb(p.color), uSim: p.similarity, uSmooth: p.smoothness, uSpill: p.spill })) },
  { id: 'colorOverlay', name: 'Renk katmanı', params: [C('color', 'Renk', '#ff2d55'), P('alpha', 'Yoğunluk', 0, 1, 0.01, 0.5)],
    apply: single('overlay', (p) => ({ uColor: hexToRgb(p.color), uAlpha: p.alpha })) },
  { id: 'colorReplace', name: 'Renk değiştir', params: [C('from', 'Kaynak renk', '#ff0000'), C('to', 'Yeni renk', '#0000ff'), P('tolerance', 'Tolerans', 0, 1, 0.01, 0.4)],
    apply: single('replace', (p) => ({ uFrom: hexToRgb(p.from), uTo: hexToRgb(p.to), uTol: p.tolerance })) },
  { id: 'crossHatch', name: 'Tarama', params: [], apply: single('crosshatch', () => ({})) },
  { id: 'crt', name: 'CRT ekran', params: [P('curvature', 'Eğrilik', 0, 10, 0.1, 2), P('lineWidth', 'Satır', 1, 10, 0.5, 2), P('lineContrast', 'Satır kontrastı', 0, 1, 0.01, 0.3), P('noise', 'Gürültü', 0, 1, 0.01, 0.1), P('vignette', 'Vinyet', 0, 1, 0.01, 0.4)],
    apply: single('crt', (p, ctx) => ({ uCurve: p.curvature, uLine: p.lineWidth, uContrast: p.lineContrast, uNoise: p.noise, uVig: p.vignette, uSeed: ctx.time * 30 })) },
  { id: 'dot', name: 'Nokta (halftone)', params: [P('size', 'Boyut', 1, 20, 0.5, 3), P('angle', 'Açı', 0, 180, 1, 25), B('gray', 'Siyah-beyaz', true)],
    apply: single('dot', (p) => ({ uSize: p.size, uAngle: p.angle, uGray: p.gray })) },
  { id: 'dropShadow', name: 'Gölge', params: [P('distance', 'Uzaklık', 0, 60, 1, 10), P('angle', 'Açı', 0, 360, 1, 45), P('blur', 'Bulanıklık', 0, 40, 1, 6), P('alpha', 'Opaklık', 0, 1, 0.01, 0.6), C('color', 'Renk', '#000000')],
    apply: (gl, tex, p, ctx) => {
      const a = (p.angle * Math.PI) / 180;
      const off = [Math.cos(a) * p.distance * ctx.scale, -Math.sin(a) * p.distance * ctx.scale];
      const sh = gl.pass('alphaTint', { uColor: hexToRgb(p.color), uAlpha: p.alpha, uOffset: off }, [tex]);
      const bl = gl.blur(sh, p.blur * ctx.scale);
      gl.release(sh);
      const out = gl.pass('under', {}, [tex, bl]);
      gl.release(bl);
      return out;
    } },
  { id: 'emboss', name: 'Kabartma', params: [P('strength', 'Güç', 0, 20, 0.1, 5)], apply: single('emboss', (p) => ({ uStrength: p.strength })) },
  { id: 'glow', name: 'Işıltı', params: [P('distance', 'Uzaklık', 1, 40, 1, 10), P('outer', 'Dış güç', 0, 10, 0.1, 3), P('inner', 'İç güç', 0, 1, 0.01, 0), C('color', 'Renk', '#ffffff')],
    apply: (gl, tex, p, ctx) => {
      const bl = gl.blur(tex, p.distance * ctx.scale);
      const out = gl.pass('glowmix', { uOuter: p.outer, uInner: p.inner, uColor: hexToRgb(p.color) }, [tex, bl]);
      gl.release(bl);
      return out;
    } },
  { id: 'godray', name: 'Işık huzmesi', params: [P('angle', 'Açı', 0, 360, 1, 30), P('gain', 'Güç', 0, 1, 0.01, 0.5), P('lacunarity', 'Sıklık', 0.5, 5, 0.1, 2.5), B('animate', 'Hareketli', true), C('color', 'Renk', '#fff6d5')],
    apply: single('godray', (p, ctx) => ({ uAngle: p.angle, uGain: p.gain, uLac: p.lacunarity, uSeed: p.animate ? ctx.time * 3 : 0, uColor: hexToRgb(p.color) })) },
  { id: 'hsl', name: 'HSL ayarı', params: [P('hue', 'Ton', -180, 180, 1, 0), P('saturation', 'Doygunluk', -1, 1, 0.01, 0), P('lightness', 'Açıklık', -1, 1, 0.01, 0), B('colorize', 'Renklendir', false)],
    apply: single('hsl', (p) => ({ uH: p.hue, uS: p.saturation, uL: p.lightness, uColorize: p.colorize })) },
  { id: 'motionBlur', name: 'Hareket bulanıklığı', params: [P('vx', 'Yatay hız', -100, 100, 1, 30), P('vy', 'Dikey hız', -100, 100, 1, 0), P('samples', 'Örnek', 5, 32, 1, 15)],
    apply: single('motionblur', (p) => ({ uVel: [p.vx, -p.vy], uSamples: p.samples })) },
  { id: 'noise', name: 'Gürültü', params: [P('amount', 'Miktar', 0, 1, 0.01, 0.3), B('animate', 'Hareketli', true)],
    apply: single('noise', (p, ctx) => ({ uAmount: p.amount, uSeed: p.animate ? Math.floor(ctx.time * 30) : 1 })) },
  { id: 'oldFilm', name: 'Eski film', params: [P('sepia', 'Sepya', 0, 1, 0.01, 0.4), P('noise', 'Gürültü', 0, 1, 0.01, 0.3), P('scratch', 'Çizik', 0, 1, 0.01, 0.5), P('vignette', 'Vinyet', 0, 1, 0.01, 0.4)],
    apply: single('oldfilm', (p, ctx) => ({ uSepia: p.sepia, uNoise: p.noise, uScratch: p.scratch, uVig: p.vignette, uSeed: ctx.time })) },
  { id: 'outline', name: 'Dış çizgi', params: [P('thickness', 'Kalınlık', 1, 30, 1, 4), C('color', 'Renk', '#ffffff'), P('alpha', 'Opaklık', 0, 1, 0.01, 1)],
    apply: single('outline', (p) => ({ uThick: p.thickness, uColor: hexToRgb(p.color), uAlpha: p.alpha })) },
  { id: 'pixelate', name: 'Pikselleştir', params: [P('size', 'Boyut', 1, 80, 1, 12)], apply: single('pixelate', (p) => ({ uSize: p.size })) },
  { id: 'radialBlur', name: 'Dairesel bulanıklık', params: [P('angle', 'Açı', 0, 90, 1, 15), P('cx', 'Merkez X', 0, 1, 0.01, 0.5), P('cy', 'Merkez Y', 0, 1, 0.01, 0.5), P('radius', 'Yarıçap', 0, 1.5, 0.01, 0)],
    apply: single('radialblur', (p) => ({ uAngle: p.angle, uCenter: [p.cx, p.cy], uRadius: p.radius })) },
  { id: 'reflection', name: 'Yansıma', params: [P('boundary', 'Sınır', 0, 1, 0.01, 0.6), P('amplitude', 'Dalga boyu', 0, 2, 0.01, 0.4), P('wavelength', 'Dalga sıklığı', 0, 3, 0.01, 1), P('alpha', 'Opaklık', 0, 1, 0.01, 0.8)],
    apply: single('reflection', (p, ctx) => ({ uBoundary: p.boundary, uAmp: p.amplitude, uWave: p.wavelength, uAlpha: p.alpha, uSeed: ctx.time * 3 })) },
  { id: 'rgbSplit', name: 'RGB ayrışma', params: [P('amount', 'Miktar', 0, 40, 0.5, 6), P('angle', 'Açı', 0, 360, 1, 0)],
    apply: single('rgbsplit', (p) => ({ uAmount: p.amount, uAngle: p.angle })) },
  { id: 'shockwave', name: 'Şok dalgası', params: [P('cx', 'Merkez X', 0, 1, 0.01, 0.5), P('cy', 'Merkez Y', 0, 1, 0.01, 0.5), P('amplitude', 'Genlik', 0, 0.2, 0.001, 0.03), P('wavelength', 'Dalga', 0.01, 0.5, 0.005, 0.12), P('speed', 'Hız', 0.1, 3, 0.05, 0.8), P('brightness', 'Parlaklık', 0.5, 2, 0.01, 1.1)],
    apply: single('shockwave', (p, ctx) => ({ uCenter: [p.cx, p.cy], uAmp: p.amplitude, uWave: p.wavelength, uBright: p.brightness, uRadius: ctx.local * p.speed })) },
  { id: 'tiltShift', name: 'Minyatür (tilt-shift)', params: [P('blur', 'Bulanıklık', 0, 40, 1, 12), P('start', 'Bant başı', 0, 1, 0.01, 0.4), P('end', 'Bant sonu', 0, 1, 0.01, 0.6)],
    apply: (gl, tex, p, ctx) => {
      const bl = gl.blur(tex, p.blur * ctx.scale);
      const out = gl.pass('tiltshift', { uStart: p.start, uEnd: p.end }, [tex, bl]);
      gl.release(bl);
      return out;
    } },
  { id: 'twist', name: 'Burgu', params: [P('cx', 'Merkez X', 0, 1, 0.01, 0.5), P('cy', 'Merkez Y', 0, 1, 0.01, 0.5), P('radius', 'Yarıçap', 0.05, 1.5, 0.01, 0.4), P('angle', 'Açı', -720, 720, 1, 180)],
    apply: single('twist', (p) => ({ uCenter: [p.cx, p.cy], uRadius: p.radius, uAngle: p.angle })) },
  { id: 'zoomBlur', name: 'Yakınlaşma bulanıklığı', params: [P('strength', 'Güç', 0, 1, 0.01, 0.2), P('cx', 'Merkez X', 0, 1, 0.01, 0.5), P('cy', 'Merkez Y', 0, 1, 0.01, 0.5), P('inner', 'İç yarıçap', 0, 1, 0.01, 0.1)],
    apply: single('zoomblur', (p) => ({ uStrength: p.strength, uCenter: [p.cx, p.cy], uInner: p.inner })) },
  { id: 'glitch', name: 'Glitch', params: [P('amount', 'Miktar', 0, 1, 0.01, 0.5), P('slices', 'Dilim', 2, 80, 1, 20), P('color', 'Renk kayması', 0, 3, 0.01, 1), P('speed', 'Hız', 0, 3, 0.05, 1)],
    apply: single('glitch', (p, ctx) => ({ uAmount: p.amount, uSlices: p.slices, uColor: p.color, uSeed: ctx.time * p.speed })) },
  { id: 'vignette', name: 'Vinyet', params: [P('amount', 'Miktar', 0, 1, 0.01, 0.7), P('radius', 'Yarıçap', 0, 1, 0.01, 0.35), P('softness', 'Yumuşaklık', 0.01, 1, 0.01, 0.45), C('color', 'Renk', '#000000')],
    apply: single('vignette', (p) => ({ uAmount: p.amount, uRadius: p.radius, uSoft: p.softness, uColor: hexToRgb(p.color) })) },
  { id: 'sharpen', name: 'Keskinleştir', params: [P('amount', 'Miktar', 0, 3, 0.01, 0.6)], apply: single('sharpen', (p) => ({ uAmount: p.amount })) },
  { id: 'posterize', name: 'Posterize', params: [P('levels', 'Seviye', 2, 16, 1, 5)], apply: single('posterize', (p) => ({ uLevels: p.levels })) },
  { id: 'kaleidoscope', name: 'Kaleydoskop', params: [P('sides', 'Kenar', 2, 16, 1, 6), P('angle', 'Açı', 0, 360, 1, 0), P('spin', 'Dönme hızı', -90, 90, 1, 0)],
    apply: single('kaleido', (p, ctx) => ({ uSides: p.sides, uAngle: p.angle + p.spin * ctx.local })) },
  { id: 'mirror', name: 'Ayna', params: [S('mode', 'Mod', [['0', 'Sol → sağ'], ['1', 'Sağ → sol'], ['2', 'Üst → alt'], ['3', 'Alt → üst'], ['4', 'Dörtlü']], '0')],
    apply: single('mirror', (p) => ({ uMode: Number(p.mode) })) },
  { id: 'thermal', name: 'Termal kamera', params: [], apply: single('thermal', () => ({})) },
  { id: 'nightVision', name: 'Gece görüşü', params: [P('noise', 'Gürültü', 0, 1, 0.01, 0.25)], apply: single('nightvision', (p, ctx) => ({ uNoise: p.noise, uSeed: Math.floor(ctx.time * 30) })) },
  { id: 'edges', name: 'Neon kenar', params: [C('color', 'Renk', '#00e5ff'), P('strength', 'Güç', 0, 5, 0.01, 1.5), P('keep', 'Görüntüyü koru', 0, 1, 0.01, 0.2)],
    apply: single('edges', (p) => ({ uColor: hexToRgb(p.color), uStrength: p.strength, uKeep: p.keep })) },
  { id: 'wave', name: 'Dalga', params: [P('amplitude', 'Genlik', 0, 3, 0.01, 0.6), P('frequency', 'Sıklık', 0.1, 5, 0.05, 1), P('speed', 'Hız', 0, 10, 0.1, 3), S('dir', 'Yön', [['0', 'Yatay'], ['1', 'Dikey']], '0')],
    apply: single('wave', (p, ctx) => ({ uAmp: p.amplitude, uFreq: p.frequency, uSeed: ctx.time * p.speed, uDir: Number(p.dir) })) },
  { id: 'lensChroma', name: 'Lens renk kayması', params: [P('amount', 'Miktar', 0, 5, 0.01, 1)], apply: single('lenschroma', (p) => ({ uAmount: p.amount })) },
  { id: 'fisheye', name: 'Balık gözü', params: [P('amount', 'Miktar', -1, 3, 0.01, 0.8)], apply: single('fisheye', (p) => ({ uAmount: p.amount })) },
  { id: 'duotone', name: 'Çift ton', params: [C('a', 'Gölge rengi', '#1b0a4a'), C('b', 'Işık rengi', '#ffb547')], apply: single('duotone', (p) => ({ uA: hexToRgb(p.a), uB: hexToRgb(p.b) })) },
  { id: 'scanlines', name: 'Tarama çizgileri', params: [P('spacing', 'Aralık', 1, 20, 0.5, 4), P('alpha', 'Opaklık', 0, 1, 0.01, 0.35), B('move', 'Hareketli', true)],
    apply: single('scanlines', (p, ctx) => ({ uSpacing: p.spacing, uAlpha: p.alpha, uSeed: p.move ? ctx.time : 0 })) },
  { id: 'letterbox', name: 'Sinema şeritleri', isNew: true, params: [P('ratio', 'Oran', 1, 3, 0.01, 2.35), C('color', 'Renk', '#000000'), P('soft', 'Yumuşaklık', 0, 0.05, 0.001, 0)],
    apply: single('letterbox', (p) => ({ uRatio: p.ratio, uColor: hexToRgb(p.color), uSoft: p.soft })) },
  { id: 'regionBlur', name: 'Bölge bulanıklaştır', isNew: true,
    params: [
      S('shape', 'Şekil', [['rect', 'Dikdörtgen'], ['ellipse', 'Elips']], 'rect'),
      S('mode', 'Yöntem', [['blur', 'Bulanık'], ['pixel', 'Piksel'], ['black', 'Siyah kutu']], 'blur'),
      P('x', 'Sol', 0, 1, 0.001, 0.05), P('y', 'Üst', 0, 1, 0.001, 0.05), P('w', 'Genişlik', 0.01, 1, 0.001, 0.25), P('h', 'Yükseklik', 0.01, 1, 0.001, 0.12),
      P('strength', 'Güç', 1, 60, 1, 24), P('feather', 'Yumuşak kenar', 0, 0.5, 0.01, 0.08),
    ],
    apply: (gl, tex, p, ctx) => {
      let cover;
      if (p.mode === 'pixel') cover = gl.pass('pixelate', { uSize: p.strength }, [tex]);
      else if (p.mode === 'black') {
        cover = gl.acquire();
        gl.clear(cover, 0, 0, 0, 1);
      } else cover = gl.blur(tex, p.strength * ctx.scale);
      // GL doku koordinatı alttan başlar: üst kenarı çevir
      const out = gl.pass('regionmix', { uRect: [p.x, 1 - p.y - p.h, p.w, p.h], uEllipse: p.shape === 'ellipse' ? 1 : 0, uFeather: p.feather }, [tex, cover]);
      gl.release(cover);
      return out;
    } },
  { id: 'strobe', name: 'Flaş / Strobe', params: [C('color', 'Renk', '#ffffff'), P('rate', 'Sıklık (Hz)', 0.5, 20, 0.5, 4), P('amount', 'Güç', 0, 1, 0.01, 0.7)],
    apply: single('flash', (p, ctx) => ({ uColor: hexToRgb(p.color), uAmount: Math.max(0, Math.sin(ctx.local * p.rate * Math.PI * 2)) ** 6 * p.amount })) },
];

// FAZ D6: yeni efektler
Object.assign(SHADERS, SHADERS2);
EFFECTS.push(...EFFECTS2);

// FAZ D1: kategoriler ve öne çıkanlar
export const EFFECT_CATEGORIES = [
  ['all', 'Tümü'], ['camera', 'Kamera'], ['blur', 'Bulanıklık'], ['light', 'Işık'], ['distort', 'Bozulma'],
  ['retro', 'Retro'], ['color', 'Renk'], ['stylize', 'Stilize'], ['key', 'Anahtarlama'],
];
const CAT = {
  zoom: 'camera', shake: 'camera', motionBlur: 'camera', zoomBlur: 'camera', letterbox: 'camera', tiltShift: 'camera', fisheye: 'camera', mirror: 'camera', reflection: 'camera',
  blur: 'blur', radialBlur: 'blur', regionBlur: 'blur', sharpen: 'blur',
  advancedBloom: 'light', bloom: 'light', glow: 'light', godray: 'light', strobe: 'light', vignette: 'light', dropShadow: 'light',
  bulge: 'distort', twist: 'distort', wave: 'distort', shockwave: 'distort', glitch: 'distort', rgbSplit: 'distort', lensChroma: 'distort', kaleidoscope: 'distort',
  crt: 'retro', oldFilm: 'retro', scanlines: 'retro', noise: 'retro', pixelate: 'retro', ascii: 'retro', dot: 'retro', posterize: 'retro',
  colorOverlay: 'color', colorReplace: 'color', hsl: 'color', duotone: 'color', thermal: 'color', nightVision: 'color',
  bevel: 'stylize', crossHatch: 'stylize', emboss: 'stylize', outline: 'stylize', edges: 'stylize',
  chromaKey: 'key',
};
for (const e of EFFECTS) if (!e.cat) e.cat = CAT[e.id] || 'stylize';
export const FEATURED_EFFECTS = ['chromaKey', 'zoom', 'shake', 'motionBlur', 'hitFlash'];

export const EFFECT_MAP = Object.fromEntries(EFFECTS.map((e) => [e.id, e]));

export function defaultParams(def) {
  const out = {};
  for (const p of def?.params || []) out[p.key] = p.default;
  return out;
}

export function applyEffects(gl, tex, effects, ctx, owned) {
  let cur = tex;
  let curOwned = owned;
  for (const fx of effects || []) {
    if (fx.enabled === false) continue;
    const def = EFFECT_MAP[fx.type];
    if (!def) continue;
    const params = { ...defaultParams(def), ...(fx.params || {}) };
    const next = def.apply(gl, cur, params, ctx);
    if (next !== cur) {
      if (curOwned) gl.release(cur);
      cur = next;
      curOwned = true;
    }
  }
  return { tex: cur, owned: curOwned };
}
