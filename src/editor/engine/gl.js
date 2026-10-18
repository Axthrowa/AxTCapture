// Küçük WebGL2 yardımcı katmanı: program önbelleği, FBO havuzu, tam ekran geçişler.
// Tüm dokular "premultiplied alpha" ve sol-alt orijinlidir (UNPACK_FLIP_Y).

export const VERT_FULL = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

// Öğe çizimi: birim kare (0..1, y aşağı) -> klip uzayı (uMat), örnekleme uv'si ayrı.
export const VERT_ITEM = `#version 300 es
in vec2 aPos;
uniform mat3 uMat;
uniform vec4 uCrop; // u0, v0, u1, v1 (y aşağı, kaynak içinde)
uniform vec2 uFlip;
out vec2 vLocal;
out vec2 vUv;
void main(){
  vec2 local = aPos * 0.5 + 0.5;          // 0..1, y yukarı
  local.y = 1.0 - local.y;                // y aşağı
  vLocal = local;
  vec3 p = uMat * vec3(local, 1.0);
  vec2 l = local;
  if (uFlip.x > 0.5) l.x = 1.0 - l.x;
  if (uFlip.y > 0.5) l.y = 1.0 - l.y;
  vec2 src = mix(uCrop.xy, uCrop.zw, l);
  vUv = vec2(src.x, 1.0 - src.y);
  gl_Position = vec4(p.xy, 0.0, 1.0);
}`;

export const COMMON = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform sampler2D uTex2;
uniform sampler2D uTex3;
uniform vec2 uRes;
uniform float uTime;
uniform float uScale;
#define PI 3.14159265359
vec4 unpre(vec4 c){ return c.a > 0.0001 ? vec4(c.rgb / c.a, c.a) : vec4(0.0); }
vec4 pre(vec4 c){ return vec4(c.rgb * c.a, c.a); }
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0.0; float a = 0.5; for (int i = 0; i < 5; i++){ v += a * vnoise(p); p *= 2.03; a *= 0.5; } return v; }
vec3 rgb2hsv(vec3 c){ vec4 K = vec4(0.0, -1.0/3.0, 2.0/3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y); float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x); }
vec3 hsv2rgb(vec3 c){ vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y); }
vec3 hueShift(vec3 c, float deg){ vec3 h = rgb2hsv(c); h.x = fract(h.x + deg / 360.0); return hsv2rgb(h); }
// kullanıcı noktası (0..1, y aşağı) -> uv
vec2 pt(vec2 p){ return vec2(p.x, 1.0 - p.y); }
`;

function isTex(v) {
  return v && typeof v === 'object' && v.__tex;
}

export class GL {
  constructor(canvas, { preserve = false } = {}) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: preserve,
    });
    if (!gl) throw new Error('WebGL2 desteklenmiyor');
    this.gl = gl;
    // Aynı canvas'ta önceki bir oynatıcı bağlamı bıraktıysa (React yeniden kurulumu) geri iste.
    // Kayıp bağlamda getExtension null döner; eklentiyi canvas üzerinde saklıyoruz.
    if (!canvas.__loseExt) canvas.__loseExt = gl.getExtension('WEBGL_lose_context');
    this.canvas = canvas;
    this.programs = new Map();
    this.sources = new Map();
    this.pool = [];
    this.held = new Map();
    this.holdSlot = new Map();
    this.lutCache = new Map();
    this._lut = null;
    this.width = canvas.width;
    this.height = canvas.height;
    // Bağlam kuşağı: GPU sıfırlanınca (sürücü, başka uygulama, uyku) bağlam kaybolur; geri gelince
    // eski dokular geçersizdir. Her doku kendi kuşağını taşır, eskiyse yeniden oluşturulur.
    this.gen = 0;
    this.onRestore = null;
    this.initState();
    this.lost = gl.isContextLost();
    if (this.lost) {
      try { canvas.__loseExt?.restoreContext(); } catch (err) { /* tarayıcı kendisi verecek */ }
    }
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      if (this.disposed) return;
      console.warn('WebGL bağlamı kayboldu; yeniden kurulacak');
      // Tarayıcı kendiliğinden geri vermezse bir süre sonra iste
      setTimeout(() => { if (this.lost && !this.disposed) { try { canvas.__loseExt?.restoreContext(); } catch (err) { /* zaten geliyor */ } } }, 1000);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (this.disposed) return;
      this.gen += 1;
      this.programs.clear();
      this.pool = [];
      this.held = new Map();
      this.holdSlot = new Map();
      this.lutCache = new Map();
      this.initState();
      this.lost = false;
      this.onRestore?.();
    });
  }

  initState() {
    const gl = this.gl;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  isLost() {
    return this.lost || this.gl.isContextLost();
  }

  resize(w, h) {
    w = Math.max(2, Math.round(w));
    h = Math.max(2, Math.round(h));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    if (w !== this.width || h !== this.height) {
      this.width = w;
      this.height = h;
      for (const t of this.pool) this.destroyTarget(t);
      this.pool = [];
      for (const t of this.held.values()) this.destroyTarget(t);
      this.held = new Map();
      this.holdSlot = new Map();
    }
  }

  register(name, frag, vert = VERT_FULL) {
    this.sources.set(name, { frag, vert });
  }

  program(name) {
    let p = this.programs.get(name);
    if (p) return p;
    const src = this.sources.get(name);
    if (!src) throw new Error(`Shader yok: ${name}`);
    const gl = this.gl;
    const compile = (type, text) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s);
        throw new Error(`Shader derlenemedi (${name}): ${log}`);
      }
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, src.vert));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, src.frag));
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Shader bağlanamadı (${name}): ${gl.getProgramInfoLog(prog)}`);
    }
    const uniforms = {};
    const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(prog, i);
      const key = info.name.replace(/\[0\]$/, '');
      uniforms[key] = { loc: gl.getUniformLocation(prog, info.name), type: info.type, size: info.size };
    }
    p = { prog, uniforms };
    this.programs.set(name, p);
    return p;
  }

  makeTexture() {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  // Görüntü/video/canvas kaynağından doku (yeniden kullanılabilir nesne).
  upload(holder, source, nearest = false) {
    const gl = this.gl;
    if (!holder.tex || holder.gen !== this.gen) {
      holder.tex = this.makeTexture();
      holder.gen = this.gen;
      holder.__tex = true;
    }
    gl.bindTexture(gl.TEXTURE_2D, holder.tex);
    const filter = nearest ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    holder.w = source.videoWidth || source.naturalWidth || source.displayWidth || source.width;
    holder.h = source.videoHeight || source.naturalHeight || source.displayHeight || source.height;
    return holder;
  }

  deleteTexture(holder) {
    if (holder?.tex) this.gl.deleteTexture(holder.tex);
    if (holder) holder.tex = null;
  }

  createTarget() {
    const gl = this.gl;
    const tex = this.makeTexture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.width, this.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { __tex: true, tex, fbo, w: this.width, h: this.height, target: true };
  }

  destroyTarget(t) {
    const gl = this.gl;
    gl.deleteTexture(t.tex);
    gl.deleteFramebuffer(t.fbo);
  }

  acquire() {
    const t = this.pool.pop() || this.createTarget();
    t.free = false;
    return t;
  }

  release(t) {
    if (!t || !t.target || t.free) return;
    if (t.w !== this.width || t.h !== this.height) {
      this.destroyTarget(t);
      return;
    }
    t.free = true;
    this.pool.push(t);
  }

  bindTarget(target) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, this.width, this.height);
  }

  clear(target, r = 0, g = 0, b = 0, a = 0) {
    const gl = this.gl;
    this.bindTarget(target);
    gl.disable(gl.BLEND);
    gl.clearColor(r, g, b, a);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  // Programı çalıştırır. inputs: [tex, tex2, tex3]. target null => ekran.
  run(name, uniforms, inputs, target, { blend = false } = {}) {
    const gl = this.gl;
    const { prog, uniforms: locs } = this.program(name);
    this.bindTarget(target);
    gl.useProgram(prog);
    gl.bindVertexArray(this.vao);
    if (blend) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    } else {
      gl.disable(gl.BLEND);
    }
    const names = ['uTex', 'uTex2', 'uTex3'];
    (inputs || []).forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t ? t.tex : null);
      if (locs[names[i]]) gl.uniform1i(locs[names[i]].loc, i);
    });
    // uScale: 1080p'ye göre ölçek (efektler piksel boyutlarını buna göre büyütür); efekt kendisi verirse o geçerli
    const all = { uRes: [this.width, this.height], uScale: this.height / 1080, ...uniforms };
    for (const key of Object.keys(all)) {
      const u = locs[key];
      if (!u) continue;
      this.setUniform(u, all[key]);
    }
    if (this._lut && locs.uLut) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_3D, this._lut);
      gl.uniform1i(locs.uLut.loc, 3);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  setUniform(u, v) {
    const gl = this.gl;
    switch (u.type) {
      case gl.FLOAT:
        if (u.size > 1) gl.uniform1fv(u.loc, v);
        else gl.uniform1f(u.loc, typeof v === 'boolean' ? (v ? 1 : 0) : Number(v) || 0);
        break;
      case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
      case gl.INT:
      case gl.BOOL:
        gl.uniform1i(u.loc, Math.round(Number(v) || 0));
        break;
      case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break;
      case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
      default:
        break;
    }
  }

  // Yeni hedefe tek geçiş; çağıran girdiyi serbest bırakır.
  pass(name, uniforms, inputs) {
    const out = this.acquire();
    this.run(name, uniforms, inputs, out);
    return out;
  }

  // Ayrılabilir gauss bulanıklığı. Yeni hedef döner, girdi korunur.
  blur(input, radius) {
    radius = Math.max(0, radius);
    if (radius < 0.3) return this.pass('copy', {}, [input]);
    let cur = input;
    let owned = false;
    // Büyük yarıçaplarda tekrarlı geçiş: her geçiş ~ 8px'e kadar.
    const steps = Math.max(1, Math.ceil(radius / 8));
    const r = radius / Math.sqrt(steps);
    for (let i = 0; i < steps; i++) {
      const h = this.pass('blur9', { uDir: [r / 4 / this.width, 0] }, [cur]);
      if (owned) this.release(cur);
      const v = this.pass('blur9', { uDir: [0, r / 4 / this.height] }, [h]);
      this.release(h);
      cur = v;
      owned = true;
    }
    return cur;
  }

  remember(key, source) {
    if (!source?.tex || this.isLost()) return;
    let held = this.held.get(key);
    if (!held || held.w !== this.width || held.h !== this.height) {
      if (held) this.destroyTarget(held);
      held = this.createTarget();
      this.held.set(key, held);
    }
    this.run('copy', {}, [source], held);
  }

  recall(key) {
    return this.held.get(key) || null;
  }

  holdSlot(key) {
    return this.holdSlot.get(key);
  }

  setHoldSlot(key, slot) {
    this.holdSlot.set(key, slot);
  }

  ensureLut(lut) {
    if (!lut?.size || !lut.data) return null;
    const key = `${lut.size}:${lut.data.length}:${String(lut.data).slice(0, 32)}`;
    const hit = this.lutCache.get(key);
    if (hit && hit.gen === this.gen) return hit.tex;
    let bytes;
    try {
      const bin = atob(lut.data);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } catch (e) {
      return null;
    }
    const count = lut.size ** 3;
    if (bytes.byteLength < count * 12) return null;
    const floats = new Float32Array(bytes.buffer, bytes.byteOffset, count * 3);
    const rgba = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) {
      rgba[i * 4] = Math.max(0, Math.min(255, Math.round(floats[i * 3] * 255)));
      rgba[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(floats[i * 3 + 1] * 255)));
      rgba[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(floats[i * 3 + 2] * 255)));
      rgba[i * 4 + 3] = 255;
    }
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA, lut.size, lut.size, lut.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    if (hit?.tex) gl.deleteTexture(hit.tex);
    this.lutCache.set(key, { tex, gen: this.gen });
    return tex;
  }

  passLut(input, lut, amount = 1) {
    const tex = this.ensureLut(lut);
    if (!tex) return this.pass('copy', {}, [input]);
    this._lut = tex;
    const out = this.pass('lut3d', { uAmount: amount, uLutSize: lut.size }, [input]);
    this._lut = null;
    return out;
  }

  readPixels() {
    const gl = this.gl;
    const out = new Uint8Array(this.width * this.height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  }

  dispose() {
    this.disposed = true;
    for (const t of this.pool) this.destroyTarget(t);
    this.pool = [];
    for (const t of this.held.values()) this.destroyTarget(t);
    this.held.clear();
    for (const hit of this.lutCache.values()) this.gl.deleteTexture(hit.tex);
    this.lutCache.clear();
    // GPU belleğini hemen bırak; aynı canvas yeniden kullanılırsa yeni GL onu geri ister.
    const ext = this.canvas.__loseExt || this.gl.getExtension('WEBGL_lose_context');
    this.canvas.__loseExt = ext;
    if (!this.gl.isContextLost()) ext?.loseContext();
  }
}

export { isTex };
