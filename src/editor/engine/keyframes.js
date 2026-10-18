// Anahtar kare (keyframe) animasyonu: konum, ölçek, döndürme, opaklık ve efekt parametreleri.
// item.keyframes = { x: [{ t, v, ease }], y: [...], scale: [...], rotation: [...], opacity: [...],
//                    'fx:<efekt uid>:<parametre>': [...] }
// t: öğe başından itibaren saniye (zaman çizelgesi saniyesi).
import { EFFECT_MAP } from './effects';

export const KF_PROPS = {
  x: { label: 'Konum X', get: (it) => it.transform?.x ?? 0.5 },
  y: { label: 'Konum Y', get: (it) => it.transform?.y ?? 0.5 },
  scale: { label: 'Ölçek', get: (it) => it.transform?.scale ?? 1 },
  rotation: { label: 'Döndürme', get: (it) => it.transform?.rotation ?? 0 },
  opacity: { label: 'Opaklık', get: (it) => it.color?.opacity ?? 1 },
  volume: { label: 'Ses düzeyi', get: (it) => it.volume ?? 1 },
};

export const EASES = [
  ['linear', 'Doğrusal'],
  ['ease', 'Yumuşak'],
  ['easeIn', 'Hızlanan'],
  ['easeOut', 'Yavaşlayan'],
  ['hold', 'Basamak'],
];

const EASE_FN = {
  linear: (p) => p,
  ease: (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
  easeIn: (p) => p * p * p,
  easeOut: (p) => 1 - Math.pow(1 - p, 3),
  hold: () => 0,
};

export const KF_EPS = 1 / 120;

// Efekt parametresi anahtar kare adı
export const fxProp = (uid, key) => `fx:${uid}:${key}`;
export const isFxProp = (prop) => String(prop).startsWith('fx:');
function parseFx(prop) {
  const [, uid, ...rest] = String(prop).split(':');
  return { uid, key: rest.join(':') };
}

// Anahtar karesi olmayan (temel) değer
function baseValue(item, prop) {
  if (isFxProp(prop)) {
    const { uid, key } = parseFx(prop);
    const fx = (item.effects || []).find((e) => e.uid === uid);
    const def = EFFECT_MAP[fx?.type]?.params?.find((p) => p.key === key);
    return Number(fx?.params?.[key] ?? def?.default ?? 0);
  }
  return KF_PROPS[prop]?.get(item) ?? 0;
}

// Temel değeri yazan yama
function writeBase(item, prop, v) {
  if (isFxProp(prop)) {
    const { uid, key } = parseFx(prop);
    return { effects: (item.effects || []).map((e) => (e.uid === uid ? { ...e, params: { ...(e.params || {}), [key]: v } } : e)) };
  }
  if (prop === 'opacity') return { color: { ...(item.color || {}), opacity: v } };
  if (prop === 'volume') return { volume: Math.max(0, v) };
  return { transform: { ...(item.transform || {}), [prop]: v } };
}

export function hasKeyframes(item, prop) {
  if (!item?.keyframes) return false;
  if (prop) return (item.keyframes[prop]?.length || 0) > 0;
  return Object.values(item.keyframes).some((l) => l?.length);
}

export function evalProp(item, prop, local) {
  const list = item.keyframes?.[prop];
  if (!list?.length) return baseValue(item, prop);
  if (local <= list[0].t) return list[0].v;
  const last = list[list.length - 1];
  if (local >= last.t) return last.v;
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i];
    const b = list[i + 1];
    if (local >= a.t && local <= b.t) {
      const p = (local - a.t) / Math.max(1e-6, b.t - a.t);
      const f = EASE_FN[a.ease || 'ease'] || EASE_FN.ease;
      return a.v + (b.v - a.v) * f(p);
    }
  }
  return last.v;
}

// Anahtar karelerin uygulandığı "canlı" öğe (dönüşüm + opaklık)
export function liveItem(item, local) {
  if (!hasKeyframes(item)) return item;
  const transform = { ...(item.transform || {}) };
  for (const k of ['x', 'y', 'scale', 'rotation']) if (hasKeyframes(item, k)) transform[k] = evalProp(item, k, local);
  const color = { ...(item.color || {}) };
  if (hasKeyframes(item, 'opacity')) color.opacity = Math.max(0, Math.min(1, evalProp(item, 'opacity', local)));
  const volume = hasKeyframes(item, 'volume') ? Math.max(0, evalProp(item, 'volume', local)) : item.volume;
  let { effects } = item;
  const fxKeys = Object.keys(item.keyframes).filter((k) => isFxProp(k) && item.keyframes[k]?.length);
  if (fxKeys.length && effects?.length) {
    effects = effects.map((e) => {
      let params = e.params;
      for (const k of fxKeys) {
        const { uid, key } = parseFx(k);
        if (uid === e.uid) params = { ...params, [key]: evalProp(item, k, local) };
      }
      return params === e.params ? e : { ...e, params };
    });
  }
  return { ...item, transform, color, effects, volume };
}

export function keyframeAt(item, prop, local) {
  return (item.keyframes?.[prop] || []).find((k) => Math.abs(k.t - local) <= KF_EPS);
}

// Değeri ayarlar: özellikte anahtar kare varsa oynatma kafasına anahtar kare yazar, yoksa temel değeri değiştirir.
export function setAnimatable(item, prop, value, local) {
  if (hasKeyframes(item, prop)) return upsertKeyframe(item, prop, local, value);
  return writeBase(item, prop, value);
}

export function upsertKeyframe(item, prop, local, value) {
  const t = Math.max(0, Math.min(item.duration, local));
  const v = value ?? evalProp(item, prop, t);
  const list = [...(item.keyframes?.[prop] || [])].filter((k) => Math.abs(k.t - t) > KF_EPS);
  list.push({ t, v, ease: item.keyframeEase || 'ease' });
  list.sort((a, b) => a.t - b.t);
  return { keyframes: { ...(item.keyframes || {}), [prop]: list } };
}

export function removeKeyframe(item, prop, local) {
  const list = (item.keyframes?.[prop] || []).filter((k) => Math.abs(k.t - local) > KF_EPS);
  const patch = { keyframes: { ...(item.keyframes || {}), [prop]: list } };
  // son anahtar kare silinince değeri temel değere yaz
  if (!list.length) Object.assign(patch, writeBase(item, prop, evalProp(item, prop, local)));
  return patch;
}

export function toggleKeyframe(item, prop, local) {
  return keyframeAt(item, prop, local) ? removeKeyframe(item, prop, local) : upsertKeyframe(item, prop, local);
}

// Bir özelliğin tüm anahtar karelerini siler; o anki değer temel değer olur.
export function clearKeyframes(item, prop, local = 0) {
  const v = evalProp(item, prop, local);
  return { keyframes: { ...(item.keyframes || {}), [prop]: [] }, ...writeBase(item, prop, v) };
}

// Bir efekt kaldırılınca ona ait anahtar kareleri de sil.
export function dropFxKeyframes(keyframes, uid) {
  if (!keyframes) return keyframes;
  return Object.fromEntries(Object.entries(keyframes).filter(([k]) => !k.startsWith(`fx:${uid}:`)));
}

// Takip sonucunu efekt parametrelerine anahtar kare olarak yazar: points [{ t (öğe sn), values: { key: v } }]
export function writeFxTrack(item, uid, points) {
  const kf = { ...(item.keyframes || {}) };
  const keys = new Set(points.flatMap((p) => Object.keys(p.values)));
  for (const key of keys) {
    kf[fxProp(uid, key)] = points
      .filter((p) => p.t >= -KF_EPS && p.t <= item.duration + KF_EPS)
      .map((p) => ({ t: Math.max(0, Math.min(item.duration, p.t)), v: p.values[key], ease: 'linear' }));
  }
  return { keyframes: kf };
}

export function setEase(item, ease) {
  const kf = {};
  for (const [k, list] of Object.entries(item.keyframes || {})) kf[k] = (list || []).map((x) => ({ ...x, ease }));
  return { keyframeEase: ease, keyframes: kf };
}

export function allKeyframeTimes(item) {
  const set = new Set();
  for (const list of Object.values(item.keyframes || {})) for (const k of list || []) set.add(Math.round(k.t * 1000) / 1000);
  return [...set].sort((a, b) => a - b);
}

// Bölme/kırpma sonrası anahtar kareleri kaydırır ve aralık dışını atar
export function shiftKeyframes(keyframes, delta, duration) {
  if (!keyframes) return keyframes;
  const out = {};
  for (const [k, list] of Object.entries(keyframes)) {
    out[k] = (list || []).map((x) => ({ ...x, t: x.t + delta })).filter((x) => x.t >= -KF_EPS && x.t <= duration + KF_EPS);
  }
  return out;
}

// Hazır "kamera hareketi": öğenin başından sonuna yavaş yakınlaşma (Ken Burns)
export function kenBurns(item, from = 1, to = 1.2) {
  const ease = item.keyframeEase || 'ease';
  return { keyframes: { ...(item.keyframes || {}), scale: [{ t: 0, v: from, ease }, { t: item.duration, v: to, ease }] } };
}

// Birden çok dönüşüm alanını aynı anda yazar (önizlemede sürükleme için).
export function applyTransformPatch(item, patch, local) {
  let cur = item;
  for (const [k, v] of Object.entries(patch)) {
    if (KF_PROPS[k]) cur = { ...cur, ...setAnimatable(cur, k, v, local) };
    else cur = { ...cur, transform: { ...(cur.transform || {}), [k]: v } };
  }
  return { transform: cur.transform, keyframes: cur.keyframes, color: cur.color };
}
