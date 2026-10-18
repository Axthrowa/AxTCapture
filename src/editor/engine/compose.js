// Bir kareyi oluşturur: izler alttan üste, öğe katmanları, geçişler, VFX (ayar) katmanları.
import { GL, COMMON, VERT_ITEM } from './gl';
import { SHADERS, applyEffects } from './effects';
import { GRADE_FRAG, gradeUniforms, isNeutralColor } from './filters';
import { LUT_FRAG } from './lut';
import { transitionShaders, easeProgress } from './transitions';
import { animState } from './animations';
import { itemEnd } from '../model';
import { hexToRgb } from './effects';
import { liveItem } from './keyframes';

const ITEM_FRAG = `
in vec2 vLocal;
uniform vec4 uMask;
uniform float uOpacity;
// FAZ C6: şekil maskesi (0 yok, 1 dikdörtgen, 2 elips) — öğenin kendi 0..1 alanında, yumuşak kenarlı
uniform int uShapeMask; uniform vec4 uShapeRect; uniform float uShapeFeather; uniform int uShapeInvert;
void main(){
  if (vLocal.x < uMask.x || vLocal.y < uMask.y || vLocal.x > uMask.z || vLocal.y > uMask.w) { outColor = vec4(0.0); return; }
  float m = 1.0;
  if (uShapeMask > 0) {
    vec2 c = uShapeRect.xy + uShapeRect.zw * 0.5;
    vec2 hs = max(uShapeRect.zw * 0.5, vec2(1e-4));
    vec2 q = (vLocal - c) / hs;
    float f = max(uShapeFeather, 0.001);
    if (uShapeMask == 2) m = 1.0 - smoothstep(1.0 - f, 1.0, length(q));
    else { vec2 d = abs(q); m = (1.0 - smoothstep(1.0 - f, 1.0, d.x)) * (1.0 - smoothstep(1.0 - f, 1.0, d.y)); }
    if (uShapeInvert == 1) m = 1.0 - m;
  }
  outColor = texture(uTex, vUv) * uOpacity * m;
}`;

// FAZ C6: karışım modları (önceden çarpılmış alfa). uMode: 1 ekran, 2 çarp, 3 ekle, 4 kaplama, 5 aç, 6 koyu, 7 luma anahtar
const BLEND_FRAG = `
uniform int uMode;
vec3 blendf(vec3 b, vec3 s){
  if (uMode == 1) return 1.0 - (1.0 - b) * (1.0 - s);
  if (uMode == 2) return b * s;
  if (uMode == 3) return min(b + s, 1.0);
  if (uMode == 4) return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, b));
  if (uMode == 5) return max(b, s);
  if (uMode == 6) return min(b, s);
  return s;
}
void main(){
  vec4 B = texture(uTex, vUv);
  vec4 S = texture(uTex2, vUv);
  vec3 b = B.a > 0.0001 ? B.rgb / B.a : vec3(0.0);
  vec3 s = S.a > 0.0001 ? S.rgb / S.a : vec3(0.0);
  float a = S.a;
  if (uMode == 7) { a *= smoothstep(0.04, 0.5, luma(s)); outColor = vec4(B.rgb * (1.0 - a) + s * a, B.a + a * (1.0 - B.a)); return; }
  vec3 mixed = blendf(b, s);
  outColor = vec4(B.rgb * (1.0 - a) + mixed * a * B.a + s * a * (1.0 - B.a), B.a + a * (1.0 - B.a));
}`;

export const BLEND_MODES = [['normal', 'Normal'], ['screen', 'Ekran'], ['multiply', 'Çarp'], ['add', 'Ekle'], ['overlay', 'Kaplama'], ['lighten', 'Aç'], ['darken', 'Koyulaştır'], ['luma', 'Luma anahtar (siyahı sil)']];
const BLEND_ID = { screen: 1, multiply: 2, add: 3, overlay: 4, lighten: 5, darken: 6, luma: 7 };

function composite(gl, layer, accum, item) {
  const mode = BLEND_ID[item?.blend];
  if (!mode) {
    gl.run('copy', {}, [layer], accum, { blend: true });
    return accum;
  }
  const out = gl.pass('blendmode', { uMode: mode }, [accum, layer]);
  gl.release(accum);
  return out;
}

export function createGL(canvas, opts) {
  const gl = new GL(canvas, opts);
  for (const [name, body] of Object.entries(SHADERS)) gl.register(name, COMMON + body);
  for (const [name, body] of Object.entries(transitionShaders())) gl.register(name, COMMON + body);
  gl.register('grade', COMMON + GRADE_FRAG);
  gl.register('lut3d', COMMON + LUT_FRAG);
  gl.register('item', COMMON.replace('in vec2 vUv;', 'in vec2 vUv;') + ITEM_FRAG, VERT_ITEM);
  gl.register('blendmode', COMMON + BLEND_FRAG);
  return gl;
}

function seedOf(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 9973;
  return h / 9973;
}

// Öğenin kare üzerindeki matrisi (birim kare -> klip uzayı) ve piksel köşeleri
export function itemGeometry(item, natural, st, W, H) {
  const tr = item.transform || {};
  const cx = ((tr.x ?? 0.5) + st.dx) * W;
  const cy = ((tr.y ?? 0.5) + st.dy) * H;
  const scale = (tr.scale ?? 1) * st.scale;
  const ux = natural.w * scale * st.sx;
  const vy = natural.h * scale * st.sy;
  const r = (((tr.rotation || 0) + st.rot) * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const a = (cos * ux * 2) / W;
  const c = (-sin * vy * 2) / W;
  const e = ((cx - cos * ux * 0.5 + sin * vy * 0.5) * 2) / W - 1;
  const b = (-(sin * ux) * 2) / H;
  const d = (-(cos * vy) * 2) / H;
  const f = 1 - ((cy - sin * ux * 0.5 - cos * vy * 0.5) * 2) / H;
  const mat = new Float32Array([a, b, 0, c, d, 0, e, f, 1]);
  const corner = (u, v) => [cx + cos * (u - 0.5) * ux - sin * (v - 0.5) * vy, cy + sin * (u - 0.5) * ux + cos * (v - 0.5) * vy];
  return { mat, cx, cy, w: ux, h: vy, rot: r, corners: [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)] };
}

// Doğal boyut (kare pikseli cinsinden)
export function naturalSize(item, src, W, H) {
  if (item.type === 'text' || item.type === 'shape') return { w: src.width, h: src.height };
  const crop = item.transform?.crop || [0, 0, 1, 1];
  const sw = (src.w || 1) * (crop[2] - crop[0]);
  const sh = (src.h || 1) * (crop[3] - crop[1]);
  const fit = item.transform?.fit === 'cover' ? Math.max(W / sw, H / sh) : item.transform?.fit === 'stretch' ? null : Math.min(W / sw, H / sh);
  if (fit === null) return { w: W, h: H };
  return { w: sw * fit, h: sh * fit };
}

export function isActive(item, t) {
  return !item.disabled && t >= item.start - 1e-6 && t < itemEnd(item) - 1e-6;
}

// sources: { get(item, t, gl) -> {tex holder, w, h, width, height, nearest} | null }
export function composeFrame(gl, project, t, sources, { present = true } = {}) {
  const W = gl.width;
  const H = gl.height;
  const unit = H / 1080;
  const bg = hexToRgb(project.background || '#000000');
  let accum = gl.acquire();
  gl.clear(accum, bg[0], bg[1], bg[2], 1);

  const tracks = [...project.tracks].reverse().filter((tk) => tk.kind === 'video' && !tk.hidden);
  const scopedBelow = (tk) => (tk ? project.items.filter((i) => i.trackId === tk.id && i.type === 'adjustment' && i.scope === 'below' && isActive(i, t)) : []);
  for (let ti = 0; ti < tracks.length; ti++) {
    const track = tracks[ti];
    const items = project.items.filter((i) => i.trackId === track.id).sort((a, b) => a.start - b.start);
    // FAZ D3: üstteki izde "yalnızca alttaki iz" kapsamlı VFX varsa bu iz ayrı katmana çizilir
    const above = scopedBelow(tracks[ti + 1]);
    let base = null;
    if (above.length) {
      base = accum;
      accum = gl.acquire();
      gl.clear(accum, 0, 0, 0, 0);
    }
    const handled = new Set();
    // Geçişler
    const runTransition = (tr, layerA, layerB, p, seedId) => {
      const empty = layerA && layerB ? null : gl.acquire();
      if (empty) gl.clear(empty, 0, 0, 0, 0);
      const out = gl.acquire();
      gl.run(`tr_${tr.type}`, { uProgress: easeProgress(p, tr.ease), uRatio: W / H, uSeed: seedOf(seedId) }, [layerA || empty, layerB || empty], out);
      gl.run('copy', {}, [out], accum, { blend: true });
      gl.release(out);
      gl.release(empty);
      gl.release(layerA);
      gl.release(layerB);
    };
    for (let idx = 0; idx < items.length; idx++) {
      const B = items[idx];
      const tr = B.transitionIn;
      if (!tr?.type || B.type === 'adjustment' || handled.has(B.id)) continue;
      const d = Math.max(0.05, Math.min(tr.duration || 0.6, B.duration));
      const A = items.slice(0, idx).reverse().find((x) => Math.abs(itemEnd(x) - B.start) < 0.02 && x.type !== 'adjustment');
      // Önceki klip yoksa (klip başı) geçiş kesimden başlar: siyahtan / boşluktan açılış
      const a0 = A ? B.start - d / 2 : B.start;
      const a1 = a0 + d;
      if (t < a0 || t >= a1) continue;
      const p = Math.min(1, Math.max(0, (t - a0) / d));
      const layerA = A ? renderLayer(gl, A, t, sources, unit, true) : null;
      const layerB = renderLayer(gl, B, t, sources, unit, true);
      runTransition(tr, layerA, layerB, p, B.id);
      if (A) handled.add(A.id);
      handled.add(B.id);
    }
    // FAZ E4: klip sonu geçişi (siyaha / boşluğa)
    for (const A of items) {
      const tr = A.transitionOut;
      if (!tr?.type || A.type === 'adjustment' || handled.has(A.id)) continue;
      const d = Math.max(0.05, Math.min(tr.duration || 0.6, A.duration));
      const a0 = itemEnd(A) - d;
      if (t < a0 || t >= itemEnd(A)) continue;
      const p = Math.min(1, Math.max(0, (t - a0) / d));
      runTransition(tr, renderLayer(gl, A, t, sources, unit, true), null, p, A.id);
      handled.add(A.id);
    }
    for (const item of items) {
      if (handled.has(item.id) || !isActive(item, t)) continue;
      if (item.type === 'adjustment') {
        if (item.scope === 'below') continue; // alttaki izin katmanında uygulandı
        accum = applyAdjustment(gl, item, t, accum, unit, true);
        continue;
      }
      const layer = renderLayer(gl, item, t, sources, unit, false);
      if (!layer) continue;
      accum = composite(gl, layer, accum, item);
      gl.release(layer);
    }
    if (base) {
      let own = accum;
      for (const adj of above) own = applyAdjustment(gl, adj, t, own, unit, false);
      gl.run('copy', {}, [own], base, { blend: true });
      gl.release(own);
      accum = base;
    }
  }
  if (present) gl.run('copy', {}, [accum], null);
  gl.release(accum);
}

function maskUniforms(m) {
  if (!m?.type || m.type === 'none') return { uShapeMask: 0, uShapeRect: [0, 0, 1, 1], uShapeFeather: 0.001, uShapeInvert: 0 };
  return {
    uShapeMask: m.type === 'ellipse' ? 2 : 1,
    uShapeRect: [m.x ?? 0.1, m.y ?? 0.1, m.w ?? 0.8, m.h ?? 0.8],
    uShapeFeather: Math.max(0.001, Math.min(1, m.feather ?? 0.15)),
    uShapeInvert: m.invert ? 1 : 0,
  };
}

function itemCtx(item, t, gl, unit) {
  const local = Math.max(0, Math.min(item.duration, t - item.start));
  return { scale: unit, time: t, local, progress: local / Math.max(item.duration, 1e-3), duration: item.duration, width: gl.width, height: gl.height, itemId: item.id };
}

export function renderLayer(gl, baseItem, t, sources, unit, clampTime) {
  const W = gl.width;
  const H = gl.height;
  const tt = clampTime ? Math.max(baseItem.start, Math.min(t, itemEnd(baseItem) + 10)) : t;
  const local = Math.max(0, Math.min(baseItem.duration, tt - baseItem.start));
  const item = liveItem(baseItem, local);
  const st = animState(item.anim, local, item.duration, seedOf(item.id));
  const src = sources.get(item, tt, gl, unit, st);
  if (!src || !src.tex) return null;
  const natural = naturalSize(item, src, W, H);
  const geo = itemGeometry(item, natural, st, W, H);
  if (sources.geo) sources.geo.set(item.id, { corners: geo.corners, cx: geo.cx, cy: geo.cy, w: geo.w, h: geo.h, rot: geo.rot, natural, W, H, t });
  const crop = item.type === 'text' || item.type === 'shape' ? [0, 0, 1, 1] : item.transform?.crop || [0, 0, 1, 1];
  let layer = gl.acquire();
  gl.clear(layer, 0, 0, 0, 0);
  gl.run('item', {
    uMat: geo.mat,
    uCrop: crop,
    uFlip: [item.transform?.flipH ? 1 : 0, item.transform?.flipV ? 1 : 0],
    uMask: st.mask,
    uOpacity: Math.max(0, Math.min(1, st.opacity)),
    ...maskUniforms(item.maskShape),
  }, [src], layer);
  const ctx = itemCtx(item, tt, gl, unit);
  if (!isNeutralColor(item.color) || (item.filter?.name && item.filter.name !== 'normal') || st.hue) {
    const g = gl.pass('grade', gradeUniforms(item.color, item.filter, 1, st.hue), [layer]);
    gl.release(layer);
    layer = g;
  }
  if (item.color?.lut?.size) {
    const g = gl.passLut(layer, item.color.lut, item.color.lutAmount ?? 1);
    gl.release(layer);
    layer = g;
  }
  if (item.effects?.length) {
    const r = applyEffects(gl, layer, item.effects, ctx, true);
    layer = r.tex;
  }
  if (st.blur > 0.3) {
    const b = gl.blur(layer, st.blur * unit);
    gl.release(layer);
    layer = b;
  }
  return layer;
}

function applyAdjustment(gl, baseItem, t, accum, unit, opaque = true) {
  const W = gl.width;
  const H = gl.height;
  const local = Math.max(0, Math.min(baseItem.duration, t - baseItem.start));
  const item = liveItem(baseItem, local);
  const st = animState(item.anim, local, item.duration, seedOf(item.id));
  let cur = accum;
  let owned = false;
  const color = { ...(item.color || {}), opacity: 1 };
  if (!isNeutralColor(color) || (item.filter?.name && item.filter.name !== 'normal') || st.hue) {
    cur = gl.pass('grade', gradeUniforms(color, item.filter, 1, st.hue), [cur]);
    owned = true;
  }
  if (item.color?.lut?.size) {
    const next = gl.passLut(cur, item.color.lut, item.color.lutAmount ?? 1);
    if (owned) gl.release(cur);
    cur = next;
    owned = true;
  }
  if (item.effects?.length) {
    const r = applyEffects(gl, cur, item.effects, itemCtx(item, t, gl, unit), owned);
    cur = r.tex;
    owned = r.owned;
  }
  const moved = st.dx || st.dy || st.scale !== 1 || st.sx !== 1 || st.sy !== 1 || st.rot || (item.transform && (item.transform.scale !== 1 || item.transform.rotation || item.transform.x !== 0.5 || item.transform.y !== 0.5));
  if (moved) {
    const geo = itemGeometry(item, { w: W, h: H }, { ...st, mask: [0, 0, 1, 1] }, W, H);
    const out = gl.acquire();
    gl.clear(out, 0, 0, 0, opaque ? 1 : 0);
    gl.run('item', { uMat: geo.mat, uCrop: [0, 0, 1, 1], uFlip: [0, 0], uMask: [0, 0, 1, 1], uOpacity: 1, ...maskUniforms(null) }, [cur], out);
    if (owned) gl.release(cur);
    cur = out;
    owned = true;
  }
  if (st.blur > 0.3) {
    const b = gl.blur(cur, st.blur * unit);
    if (owned) gl.release(cur);
    cur = b;
    owned = true;
  }
  if (!owned) return accum;
  // FAZ D3: yoğunluk zarfı — efekt yavaşça gelir / gider (anahtar kare gerekmeden)
  const fi = Math.max(0, item.fxFadeIn || 0);
  const fo = Math.max(0, item.fxFadeOut || 0);
  let env = 1;
  if (fi > 0 && local < fi) env = Math.min(env, local / fi);
  if (fo > 0 && item.duration - local < fo) env = Math.min(env, (item.duration - local) / fo);
  const amount = Math.max(0, Math.min(1, (item.color?.opacity ?? 1) * st.opacity * env));
  if (amount >= 0.999) {
    gl.release(accum);
    return cur;
  }
  const mixed = gl.pass('mixop', { uAmount: amount }, [accum, cur]);
  gl.release(cur);
  gl.release(accum);
  return mixed;
}
