// Hız rampası: tek klipte değişen hız.
// item.ramp = [{ t, v }] — t: öğe başından saniye (zaman çizelgesi), v: hız çarpanı.
// Kaynak zamanı hız eğrisinin integralidir; ilk noktadan önce ve son noktadan sonra hız sabittir.

export const hasRamp = (it) => Array.isArray(it?.ramp) && it.ramp.length >= 2 && !it.freeze;

function valueAt(ramp, local) {
  if (local <= ramp[0].t) return ramp[0].v;
  for (let i = 0; i < ramp.length - 1; i++) {
    const a = ramp[i];
    const b = ramp[i + 1];
    if (local <= b.t) return a.v + (b.v - a.v) * ((local - a.t) / Math.max(1e-6, b.t - a.t));
  }
  return ramp[ramp.length - 1].v;
}

export function speedAt(it, local) {
  return hasRamp(it) ? valueAt(it.ramp, local) : it?.speed || 1;
}

// 0..local aralığında tüketilen kaynak saniyesi.
export function rampIntegral(ramp, local) {
  if (local <= 0) return 0;
  const first = ramp[0];
  if (local <= first.t) return local * first.v;
  let acc = first.t * first.v;
  for (let i = 0; i < ramp.length - 1; i++) {
    const a = ramp[i];
    const b = ramp[i + 1];
    const end = Math.min(local, b.t);
    if (end > a.t) acc += ((end - a.t) * (a.v + valueAt(ramp, end))) / 2;
    if (local <= b.t) return acc;
  }
  const last = ramp[ramp.length - 1];
  return acc + (local - last.t) * last.v;
}

export function sourceLength(it) {
  return hasRamp(it) ? rampIntegral(it.ramp, it.duration) : it.duration * (it.speed || 1);
}

// Kaynakta `available` saniye varken öğe en fazla ne kadar uzun olabilir.
export function maxRampDuration(it, available) {
  const used = rampIntegral(it.ramp, it.duration);
  const tail = it.ramp[it.ramp.length - 1].v;
  return Math.max(0.05, it.duration + (available - used) / Math.max(0.05, tail));
}

// Bölme/kırpma için [from, to) aralığındaki eğri (t'ler from'a göre).
export function rampSlice(ramp, from, to) {
  if (!Array.isArray(ramp) || ramp.length < 2) return ramp;
  const inner = ramp.filter((p) => p.t > from + 1e-4 && p.t < to - 1e-4).map((p) => ({ t: p.t - from, v: p.v }));
  return [{ t: 0, v: valueAt(ramp, from) }, ...inner, { t: to - from, v: valueAt(ramp, to) }];
}

// Hazır eğriler: [konum (0..1), hız]
export const RAMP_PRESETS = [
  { id: 'slowmid', name: 'Ortada ağır çekim', shape: [[0, 1], [0.35, 1], [0.45, 0.3], [0.7, 0.3], [0.8, 1], [1, 1]] },
  { id: 'speedup', name: 'Hızlan', shape: [[0, 0.5], [1, 2]] },
  { id: 'slowdown', name: 'Yavaşla', shape: [[0, 2], [1, 0.4]] },
  { id: 'flash', name: 'Flaş rampa', shape: [[0, 1], [0.3, 3], [0.45, 0.25], [0.75, 0.25], [1, 1]] },
  { id: 'montage', name: 'Montaj vuruşu', shape: [[0, 2], [0.4, 2], [0.5, 0.2], [0.8, 0.2], [1, 2]] },
];

// Aynı kaynak aralığını koruyarak eğriyi uygular; süre eğrinin ortalamasına göre değişir.
export function rampPatch(item, shape) {
  const S = sourceLength(item);
  let mean = 0;
  for (let i = 0; i < shape.length - 1; i++) mean += ((shape[i + 1][0] - shape[i][0]) * (shape[i][1] + shape[i + 1][1])) / 2;
  const D = Math.max(0.1, S / Math.max(0.05, mean));
  return { ramp: shape.map(([p, v]) => ({ t: p * D, v })), duration: D, speed: 1 };
}

// Dışa aktarma sesi: eğriyi sabit hızlı parçalara böler ("parçalı atempo").
export function rampChunks(it, step = 0.25) {
  const out = [];
  for (let a = 0; a < it.duration - 1e-4; a += step) {
    const b = Math.min(it.duration, a + step);
    const s0 = rampIntegral(it.ramp, a);
    const s1 = rampIntegral(it.ramp, b);
    out.push({ a, b, inPoint: (it.in || 0) + s0, speed: Math.max(0.05, (s1 - s0) / (b - a)) });
  }
  return out;
}
