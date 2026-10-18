// FAZ D6: yeni efektler — hız çizgileri, ışık sızıntısı, lens parlaması, ısı bozulması,
// kontrast vuruşu, ritimli RGB titreşimi, odak çekme, cam kırılması, vuruş flaşı.
// ctx: { scale: H/1080, time, local, progress, duration, width, height }

const P = (key, label, min, max, step, def, extra = {}) => ({ key, label, type: 'range', min, max, step, default: def, ...extra });
const C = (key, label, def) => ({ key, label, type: 'color', default: def });
const S = (key, label, options, def) => ({ key, label, type: 'select', options, default: def });

function rgb(hex) {
  const h = String(hex || '#000000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h.slice(0, 6), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const easeOut = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);

export const SHADERS2 = {
  speedlines: `uniform vec2 uCenter; uniform float uAmount; uniform float uDensity; uniform float uInner; uniform vec3 uColor; uniform float uT;
    void main(){ vec4 c = texture(uTex, vUv);
      vec2 d = (vUv - pt(uCenter)) * vec2(uRes.x / uRes.y, 1.0);
      float a = atan(d.y, d.x) / (2.0 * PI) + 0.5;
      float r = length(d);
      float frame = floor(uT * 12.0);
      float n = hash(vec2(floor(a * uDensity), frame));
      float line = step(1.0 - uAmount * 0.55, n);
      float m = line * smoothstep(uInner, uInner + 0.35, r);
      outColor = vec4(mix(c.rgb, uColor * max(c.a, 1.0), m * 0.9), max(c.a, m)); }`,
  lightleak: `uniform float uAmount; uniform vec3 uA; uniform vec3 uB; uniform float uT;
    void main(){ vec4 c = texture(uTex, vUv);
      vec2 p = vUv * vec2(uRes.x / uRes.y, 1.0);
      float f1 = fbm(p * 1.4 + vec2(uT * 0.25, -uT * 0.1));
      float f2 = fbm(p * 0.9 - vec2(uT * 0.15, uT * 0.2) + 7.0);
      float edge = smoothstep(0.35, 1.2, distance(vUv, vec2(0.9, 0.15)) * -1.0 + 1.3);
      vec3 leak = uA * smoothstep(0.45, 0.8, f1) + uB * smoothstep(0.5, 0.85, f2);
      leak *= edge * uAmount * 1.6;
      vec3 o = 1.0 - (1.0 - c.rgb) * (1.0 - clamp(leak, 0.0, 1.0));
      outColor = vec4(o, c.a); }`,
  lensflare: `uniform vec2 uPos; uniform float uAmount; uniform vec3 uColor;
    void main(){ vec4 c = texture(uTex, vUv);
      vec2 asp = vec2(uRes.x / uRes.y, 1.0);
      vec2 l = pt(uPos);
      vec2 d = (vUv - l) * asp;
      float sun = 0.02 / (dot(d, d) * 18.0 + 0.02);
      float rays = pow(max(0.0, 1.0 - abs(d.y) * 40.0), 3.0) * exp(-abs(d.x) * 2.5) * 0.6;
      vec3 f = uColor * (sun + rays);
      vec2 axis = vec2(0.5) - l;
      for (int i = 1; i <= 4; i++) {
        vec2 g = l + axis * (0.45 * float(i));
        float rr = 0.03 + 0.025 * float(i);
        float gd = length((vUv - g) * asp);
        f += uColor * vec3(0.6, 0.8, 1.0) * smoothstep(rr, rr * 0.6, gd) * 0.12;
      }
      outColor = vec4(c.rgb + f * uAmount, max(c.a, clamp(luma(f * uAmount), 0.0, 1.0))); }`,
  heathaze: `uniform float uAmount; uniform float uSize; uniform float uT;
    void main(){ vec2 p = vUv * vec2(uRes.x / uRes.y, 1.0) * uSize;
      vec2 o = vec2(fbm(p + vec2(0.0, uT * 1.3)) - 0.5, fbm(p + vec2(4.0, uT * 1.7)) - 0.5) * uAmount * 0.03;
      outColor = texture(uTex, vUv + o); }`,
  punch: `uniform float uK; uniform float uSat;
    void main(){ vec4 c = unpre(texture(uTex, vUv));
      vec3 o = (c.rgb - 0.5) * (1.0 + uK) + 0.5;
      float l = luma(o); o = mix(vec3(l), o, 1.0 + uSat);
      outColor = pre(vec4(clamp(o, 0.0, 1.0), c.a)); }`,
  rgbpulse: `uniform float uShift;
    void main(){ vec2 o = vec2(uShift / uRes.x, 0.0);
      vec4 c = texture(uTex, vUv);
      float r = texture(uTex, vUv + o).r; float b = texture(uTex, vUv - o).b;
      outColor = vec4(r, c.g, b, c.a); }`,
  glasscrack: `uniform vec2 uCenter; uniform float uAmount; uniform float uSeed;
    void main(){ vec2 asp = vec2(uRes.x / uRes.y, 1.0);
      vec2 d = (vUv - pt(uCenter)) * asp;
      float r = length(d); float a = atan(d.y, d.x);
      // radyal çatlaklar
      float sectors = 14.0;
      float sa = a / (2.0 * PI) * sectors + uSeed;
      float id = floor(sa);
      float jitter = (hash(vec2(id, uSeed)) - 0.5) * 0.6;
      float rad = abs(fract(sa + jitter * vnoise(vec2(r * 8.0, id))) - 0.5);
      float crack = (1.0 - smoothstep(0.0, 0.025 + r * 0.01, rad)) * step(r, 0.9 * uAmount + 0.05);
      // halkalar
      float ring = 1.0 - smoothstep(0.0, 0.006, abs(fract(r * 6.0 + vnoise(vec2(a * 3.0, uSeed)) * 0.4) - 0.5) - 0.48);
      ring *= step(r, 0.6 * uAmount) * step(0.04, r);
      float cr = max(crack, ring * 0.7);
      vec2 off = normalize(d + 1e-5) * cr * 0.006 + vec2(hash(vec2(id, 3.0)) - 0.5) * 0.01 * step(r, 0.9 * uAmount) * uAmount;
      vec4 c = texture(uTex, vUv + off);
      vec3 o = c.rgb + vec3(cr) * 0.75 * uAmount - vec3(crack) * 0.15;
      outColor = vec4(o, c.a); }`,
  echotrail: `uniform float uMix; uniform float uShift;
    void main(){ vec4 c = texture(uTex, vUv);
      vec2 o = vec2(uShift / max(uRes.x, 1.0), uShift * 0.4 / max(uRes.y, 1.0));
      vec4 p = texture(uTex2, vUv + o);
      outColor = vec4(clamp(c.rgb + p.rgb * uMix, 0.0, 1.0), max(c.a, p.a * uMix)); }`,
  hitflash: `uniform float uK; uniform vec3 uColor; uniform vec2 uCenter; uniform float uRadial;
    void main(){ vec4 c = texture(uTex, vUv);
      float d = distance(vUv * vec2(uRes.x / uRes.y, 1.0), pt(uCenter) * vec2(uRes.x / uRes.y, 1.0));
      float m = uK * mix(1.0, 1.0 - smoothstep(0.0, 0.9, d), uRadial);
      outColor = vec4(c.rgb + uColor * m * max(c.a, 0.0001), c.a); }`,
};

function pulseAt(ctx, p) {
  // efekt başından itibaren kısa vuruş (decay saniyede söner)
  const t = Math.max(0, ctx.local - (p.delay || 0));
  return Math.exp(-t / Math.max(0.02, p.decay || 0.25));
}

export const EFFECTS2 = [
  { id: 'speedLines', name: 'Hız çizgileri', isNew: true, cat: 'stylize',
    params: [P('amount', 'Yoğunluk', 0, 1, 0.01, 0.6), P('density', 'Çizgi sayısı', 20, 400, 1, 160), P('inner', 'Boş merkez', 0, 1, 0.01, 0.3), P('cx', 'Merkez X', 0, 1, 0.01, 0.5), P('cy', 'Merkez Y', 0, 1, 0.01, 0.5), C('color', 'Renk', '#ffffff')],
    apply: (gl, tex, p, ctx) => gl.pass('speedlines', { uCenter: [p.cx, p.cy], uAmount: p.amount, uDensity: p.density, uInner: p.inner, uColor: rgb(p.color), uT: ctx.time }, [tex]) },
  { id: 'lightLeak', name: 'Işık sızıntısı', isNew: true, cat: 'light',
    params: [P('amount', 'Güç', 0, 1, 0.01, 0.6), C('colorA', 'Renk 1', '#ff7a1a'), C('colorB', 'Renk 2', '#ff2d6f'), P('speed', 'Hız', 0, 3, 0.05, 1)],
    apply: (gl, tex, p, ctx) => gl.pass('lightleak', { uAmount: p.amount, uA: rgb(p.colorA), uB: rgb(p.colorB), uT: ctx.time * p.speed }, [tex]) },
  { id: 'lensFlare', name: 'Lens parlaması', isNew: true, cat: 'light',
    params: [P('x', 'Işık X', 0, 1, 0.01, 0.8), P('y', 'Işık Y', 0, 1, 0.01, 0.2), P('amount', 'Güç', 0, 2, 0.01, 0.8), C('color', 'Renk', '#fff1c9')],
    apply: (gl, tex, p) => gl.pass('lensflare', { uPos: [p.x, p.y], uAmount: p.amount, uColor: rgb(p.color) }, [tex]) },
  { id: 'heatHaze', name: 'Isı bozulması', isNew: true, cat: 'distort',
    params: [P('amount', 'Güç', 0, 1, 0.01, 0.4), P('size', 'Ölçek', 1, 20, 0.5, 6), P('speed', 'Hız', 0, 3, 0.05, 1)],
    apply: (gl, tex, p, ctx) => gl.pass('heathaze', { uAmount: p.amount, uSize: p.size, uT: ctx.time * p.speed }, [tex]) },
  { id: 'punch', name: 'Kontrast vuruşu', isNew: true, cat: 'color',
    params: [P('amount', 'Güç', 0, 2, 0.01, 0.6), P('saturation', 'Doygunluk', 0, 2, 0.01, 0.4), P('decay', 'Sönme (sn)', 0.05, 2, 0.01, 0.35), P('delay', 'Gecikme (sn)', 0, 5, 0.05, 0)],
    apply: (gl, tex, p, ctx) => { const k = ctx.local < (p.delay || 0) ? 0 : pulseAt(ctx, p); return gl.pass('punch', { uK: p.amount * k, uSat: p.saturation * k }, [tex]); } },
  { id: 'rgbPulse', name: 'Ritimli RGB titreşimi', isNew: true, cat: 'distort',
    params: [P('amount', 'Miktar (px)', 0, 60, 0.5, 18), P('bpm', 'BPM', 40, 220, 1, 120), P('sharpness', 'Keskinlik', 1, 20, 0.5, 6)],
    apply: (gl, tex, p, ctx) => {
      const beat = (ctx.time * p.bpm) / 60;
      const k = Math.exp(-(beat - Math.floor(beat)) * p.sharpness);
      return gl.pass('rgbpulse', { uShift: p.amount * k * ctx.scale }, [tex]);
    } },
  { id: 'focusPull', name: 'Odak çekme', isNew: true, cat: 'blur',
    params: [S('mode', 'Yön', [['in', 'Bulanıktan nete'], ['out', 'Netten bulanığa']], 'in'), P('strength', 'Bulanıklık', 0, 60, 1, 24), P('time', 'Süre (sn)', 0.05, 5, 0.05, 0.8)],
    apply: (gl, tex, p, ctx) => {
      const e = easeOut(ctx.local / Math.max(0.05, p.time));
      const k = p.mode === 'out' ? easeOut(Math.max(0, (ctx.local - Math.max(0, ctx.duration - p.time)) / Math.max(0.05, p.time))) : 1 - e;
      return k > 0.01 ? gl.blur(tex, p.strength * k * ctx.scale) : tex;
    } },
  { id: 'glassCrack', name: 'Ekran kırılması', isNew: true, cat: 'distort',
    params: [P('cx', 'Darbe X', 0, 1, 0.01, 0.55), P('cy', 'Darbe Y', 0, 1, 0.01, 0.45), P('amount', 'Büyüklük', 0.1, 1, 0.01, 0.8), P('seed', 'Desen', 1, 50, 1, 7), P('grow', 'Yayılma (sn)', 0, 1, 0.01, 0.12)],
    apply: (gl, tex, p, ctx) => {
      const g = p.grow > 0 ? easeOut(ctx.local / p.grow) : 1;
      return gl.pass('glasscrack', { uCenter: [p.cx, p.cy], uAmount: p.amount * g, uSeed: p.seed }, [tex]);
    } },
  { id: 'stutter', name: 'Kare atlatma', isNew: true, cat: 'camera',
    params: [P('fps', 'Gösterilen FPS', 2, 24, 1, 8)],
    apply: (gl, tex, p, ctx) => {
      const step = 1 / Math.max(2, p.fps || 8);
      const slot = Math.floor((ctx.local || 0) / step);
      const key = `stutter:${ctx.itemId || 'x'}`;
      if (gl.holdSlot(key) !== slot || !gl.recall(key)) {
        gl.remember(key, tex);
        gl.setHoldSlot(key, slot);
      }
      const held = gl.recall(key);
      return held ? gl.pass('copy', {}, [held]) : tex;
    } },
  { id: 'echoTrail', name: 'Hayalet iz', isNew: true, cat: 'stylize',
    params: [P('mix', 'İz gücü', 0, 1, 0.01, 0.45), P('shift', 'Kayma (px)', 0, 24, 0.5, 4)],
    apply: (gl, tex, p, ctx) => {
      const key = `echo:${ctx.itemId || 'x'}`;
      const prev = gl.recall(key);
      const mixed = prev ? gl.pass('echotrail', { uMix: p.mix, uShift: p.shift * (ctx.scale || 1) }, [tex, prev]) : tex;
      gl.remember(key, mixed);
      return mixed;
    } },
  { id: 'hitFlash', name: 'Vuruş flaşı', isNew: true, cat: 'light',
    params: [C('color', 'Renk', '#ffffff'), P('amount', 'Güç', 0, 2, 0.01, 0.9), P('decay', 'Sönme (sn)', 0.03, 1.5, 0.01, 0.18), P('radial', 'Merkezden', 0, 1, 0.01, 0.4), P('cx', 'Merkez X', 0, 1, 0.01, 0.5), P('cy', 'Merkez Y', 0, 1, 0.01, 0.5), P('delay', 'Gecikme (sn)', 0, 5, 0.05, 0)],
    apply: (gl, tex, p, ctx) => {
      const k = ctx.local < (p.delay || 0) ? 0 : pulseAt(ctx, p) * p.amount;
      return k > 0.002 ? gl.pass('hitflash', { uK: k, uColor: rgb(p.color), uCenter: [p.cx, p.cy], uRadial: p.radial }, [tex]) : tex;
    } },
];
