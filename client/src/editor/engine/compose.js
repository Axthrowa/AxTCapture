// Bir kareyi oluşturur: izler alttan üste, öğe katmanları, geçişler, VFX (ayar) katmanları.
import { GL, COMMON, VERT_ITEM } from './gl';
import { SHADERS, applyEffects } from './effects';
import { GRADE_FRAG, gradeUniforms, isNeutralColor } from './filters';
import { transitionShaders } from './transitions';
import { animState } from './animations';
import { itemEnd } from '../model';
import { hexToRgb } from './effects';
import { liveItem } from './keyframes';

const ITEM_FRAG = `
in vec2 vLocal;
uniform vec4 uMask;
uniform float uOpacity;
void main(){
  if (vLocal.x < uMask.x || vLocal.y < uMask.y || vLocal.x > uMask.z || vLocal.y > uMask.w) { outColor = vec4(0.0); return; }
  outColor = texture(uTex, vUv) * uOpacity;
}`;

export function createGL(canvas, opts) {
  const gl = new GL(canvas, opts);
  for (const [name, body] of Object.entries(SHADERS)) gl.register(name, COMMON + body);
  for (const [name, body] of Object.entries(transitionShaders())) gl.register(name, COMMON + body);
  gl.register('grade', COMMON + GRADE_FRAG);
  gl.register('item', COMMON.replace('in vec2 vUv;', 'in vec2 vUv;') + ITEM_FRAG, VERT_ITEM);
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
  return t >= item.start - 1e-6 && t < itemEnd(item) - 1e-6;
}

// sources: { get(item, t, gl) -> {tex holder, w, h, width, height, nearest} | null }
export function composeFrame(gl, project, t, sources, { present = true } = {}) {
  const W = gl.width;
  const H = gl.height;
  const unit = H / 1080;
  const bg = hexToRgb(project.background || '#000000');
  let accum = gl.acquire();
  gl.clear(accum, bg[0], bg[1], bg[2], 1);

  const tracks = [...project.tracks].reverse();
  for (const track of tracks) {
    if (track.kind !== 'video' || track.hidden) continue;
    const items = project.items.filter((i) => i.trackId === track.id).sort((a, b) => a.start - b.start);
    const handled = new Set();
    // Geçişler
    for (let idx = 0; idx < items.length; idx++) {
      const B = items[idx];
      const tr = B.transitionIn;
      if (!tr?.type || B.type === 'adjustment') continue;
      const d = Math.max(0.05, Math.min(tr.duration || 0.6, B.duration));
      const a0 = B.start - d / 2;
      const a1 = B.start + d / 2;
      if (t < a0 || t >= a1) continue;
      const A = items.slice(0, idx).reverse().find((x) => Math.abs(itemEnd(x) - B.start) < 0.02 && x.type !== 'adjustment');
      const p = Math.min(1, Math.max(0, (t - a0) / d));
      const layerA = A ? renderLayer(gl, A, t, sources, unit, true) : null;
      const layerB = renderLayer(gl, B, t, sources, unit, true);
      const empty = layerA && layerB ? null : gl.acquire();
      if (empty) gl.clear(empty, 0, 0, 0, 0);
      const out = gl.acquire();
      gl.run(`tr_${tr.type}`, { uProgress: p, uRatio: W / H, uSeed: seedOf(B.id) }, [layerA || empty, layerB || empty], out);
      gl.run('copy', {}, [out], accum, { blend: true });
      gl.release(out);
      gl.release(empty);
      gl.release(layerA);
      gl.release(layerB);
      if (A) handled.add(A.id);
      handled.add(B.id);
    }
    for (const item of items) {
      if (handled.has(item.id) || !isActive(item, t)) continue;
      if (item.type === 'adjustment') {
        accum = applyAdjustment(gl, item, t, accum, unit);
        continue;
      }
      const layer = renderLayer(gl, item, t, sources, unit, false);
      if (!layer) continue;
      gl.run('copy', {}, [layer], accum, { blend: true });
      gl.release(layer);
    }
  }
  if (present) gl.run('copy', {}, [accum], null);
  gl.release(accum);
}

function itemCtx(item, t, gl, unit) {
  const local = Math.max(0, Math.min(item.duration, t - item.start));
  return { scale: unit, time: t, local, progress: local / Math.max(item.duration, 1e-3), duration: item.duration, width: gl.width, height: gl.height };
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
  }, [src], layer);
  const ctx = itemCtx(item, tt, gl, unit);
  if (!isNeutralColor(item.color) || (item.filter?.name && item.filter.name !== 'normal') || st.hue) {
    const g = gl.pass('grade', gradeUniforms(item.color, item.filter, 1, st.hue), [layer]);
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

function applyAdjustment(gl, baseItem, t, accum, unit) {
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
  if (item.effects?.length) {
    const r = applyEffects(gl, cur, item.effects, itemCtx(item, t, gl, unit), owned);
    cur = r.tex;
    owned = r.owned;
  }
  const moved = st.dx || st.dy || st.scale !== 1 || st.sx !== 1 || st.sy !== 1 || st.rot || (item.transform && (item.transform.scale !== 1 || item.transform.rotation || item.transform.x !== 0.5 || item.transform.y !== 0.5));
  if (moved) {
    const geo = itemGeometry(item, { w: W, h: H }, { ...st, mask: [0, 0, 1, 1] }, W, H);
    const out = gl.acquire();
    gl.clear(out, 0, 0, 0, 1);
    gl.run('item', { uMat: geo.mat, uCrop: [0, 0, 1, 1], uFlip: [0, 0], uMask: [0, 0, 1, 1], uOpacity: 1 }, [cur], out);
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
  const amount = Math.max(0, Math.min(1, (item.color?.opacity ?? 1) * st.opacity));
  if (amount >= 0.999) {
    gl.release(accum);
    return cur;
  }
  const mixed = gl.pass('mixop', { uAmount: amount }, [accum, cur]);
  gl.release(cur);
  gl.release(accum);
  return mixed;
}
