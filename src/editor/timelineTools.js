// Premiere Pro tarzı zaman çizelgesi düzenlemeleri (saf işlevler: her biri yeni proje döner).
// Araçlar: seçim (V), ileri iz seçimi (A), dalgalı düzenleme (B), yuvarlanan düzenleme (N), hız esnetme (R),
// jilet (C), kaydırma/slip (Y), kayma/slide (U), el (H).
import { itemEnd, sourceTime, maxDuration, uid } from './model';
import { hasRamp } from './engine/ramp';
import { shiftKeyframes } from './engine/keyframes';
import { patchItem, linkedIds, splitItem, clampTrim, rippleDelete } from './actions';

export const TOOLS = [
  { id: 'select', key: 'v', label: 'Seçim aracı', hint: 'Taşı, kırp, seç' },
  { id: 'trackfwd', key: 'a', label: 'İleri iz seçimi', hint: 'Tıklanan andan sonraki her şeyi seçer (Shift: yalnız bu iz)' },
  { id: 'ripple', key: 'b', label: 'Dalgalı düzenleme', hint: 'Kenarı kırpınca sonraki klipler de kayar, boşluk kalmaz' },
  { id: 'rolling', key: 'n', label: 'Yuvarlanan düzenleme', hint: 'İki klibin birleşme noktasını birlikte taşır' },
  { id: 'rate', key: 'r', label: 'Hız esnetme', hint: 'Kenarı sürükleyince klibin hızı süreye uyar' },
  { id: 'razor', key: 'c', label: 'Jilet', hint: 'Tıklanan yerden böler (Shift: tüm izler)' },
  { id: 'slip', key: 'y', label: 'Slip (içerik kaydır)', hint: 'Klibin yeri ve süresi aynı kalır, gösterilen kaynak aralığı kayar' },
  { id: 'slide', key: 'u', label: 'Slide (klibi kaydır)', hint: 'Klip kayar, komşu kliplerin kenarları uyum sağlar' },
  { id: 'hand', key: 'h', label: 'El', hint: 'Zaman çizelgesini sürükleyerek kaydır' },
];

export const LABEL_COLORS = [
  ['', 'Varsayılan'], ['#7c3aed', 'Menekşe'], ['#2563eb', 'Mavi'], ['#0891b2', 'Camgöbeği'], ['#16a34a', 'Yeşil'],
  ['#ca8a04', 'Hardal'], ['#ea580c', 'Mandalina'], ['#dc2626', 'Kırmızı'], ['#db2777', 'Pembe'], ['#64748b', 'Arduvaz'],
];

const isTimed = (it) => it && (it.type === 'video' || it.type === 'audio' || it.type === 'gif') && !it.freeze;
const sameTrackAfter = (p, it) => p.items.filter((i) => i.trackId === it.trackId && i.id !== it.id && i.start >= itemEnd(it) - 1e-4).sort((a, b) => a.start - b.start);
const sameTrackBefore = (p, it) => p.items.filter((i) => i.trackId === it.trackId && i.id !== it.id && itemEnd(i) <= it.start + 1e-4).sort((a, b) => itemEnd(b) - itemEnd(a));
const locked = (p, trackId) => !!p.tracks.find((t) => t.id === trackId)?.locked;

// Sol kenarı t anına taşıyan kırpma alanları (kaynak başlangıcı ve anahtar kareler birlikte).
function leftTrimPatch(it, newStart) {
  const d = newStart - it.start;
  return {
    start: newStart,
    duration: it.duration - d,
    in: it.freeze || !isTimed(it) ? it.in : Math.max(0, sourceTime(it, newStart)),
    ...(it.keyframes ? { keyframes: shiftKeyframes(it.keyframes, -d, it.duration - d) } : {}),
  };
}

/** Dalgalı kırpma: kenar taşınır, aynı izdeki (ve bağlı izlerdeki) sonraki öğeler aradaki fark kadar kayar. */
export function rippleTrim(p, id, side, value) {
  const it = p.items.find((i) => i.id === id);
  if (!it || locked(p, it.trackId) || hasRamp(it)) return p;
  const ids = linkedIds(p, [id]).filter((x) => !locked(p, p.items.find((i) => i.id === x)?.trackId));
  const group = p.items.filter((i) => ids.includes(i.id));
  let delta; // süre farkı (+ uzar, - kısalır)
  if (side === 'left') {
    // Sol kenar: yeni kaynak başlangıcı; klip başlangıcı yerinde kalır, sonrası kayar
    const minIn = 0;
    const want = Math.max(minIn, (it.in || 0) + (value - it.start) * (it.speed || 1));
    const maxIn = (it.in || 0) + (it.duration - 0.05) * (it.speed || 1);
    const newIn = isTimed(it) ? Math.min(maxIn, want) : it.in || 0;
    const dSrc = isTimed(it) ? (newIn - (it.in || 0)) / (it.speed || 1) : Math.min(it.duration - 0.05, value - it.start);
    delta = -dSrc;
  } else {
    const newDur = Math.max(0.05, Math.min(value, maxDuration(it)));
    delta = newDur - it.duration;
  }
  if (Math.abs(delta) < 1e-4) return p;
  const edge = side === 'left' ? it.start : itemEnd(it);
  const tracks = new Set(group.map((g) => g.trackId));
  return {
    ...p,
    items: p.items.map((i) => {
      if (ids.includes(i.id)) {
        if (side === 'left') {
          const dSrc = -delta;
          return {
            ...i,
            duration: i.duration + delta,
            in: isTimed(i) ? (i.in || 0) + dSrc * (i.speed || 1) : i.in,
            ...(i.keyframes ? { keyframes: shiftKeyframes(i.keyframes, -dSrc, i.duration + delta) } : {}),
          };
        }
        return { ...i, duration: i.duration + delta };
      }
      if (tracks.has(i.trackId) && i.start >= edge - 1e-4 && !locked(p, i.trackId)) return { ...i, start: Math.max(0, i.start + delta) };
      return i;
    }),
  };
}

/** Yuvarlanan düzenleme: soldaki klibin sonu ve sağdaki komşunun başı birlikte t anına taşınır. */
export function rollEdit(p, leftId, t) {
  const a = p.items.find((i) => i.id === leftId);
  if (!a || locked(p, a.trackId)) return p;
  const b = sameTrackAfter(p, a)[0];
  if (!b || Math.abs(b.start - itemEnd(a)) > 0.02) {
    // Komşu yoksa sıradan kırpma
    return patchItem(p, a.id, { duration: clampTrim(p, a, 'right', t - a.start) });
  }
  const lo = Math.max(a.start + 0.05, isTimed(b) ? b.start - (b.in || 0) / (b.speed || 1) : -Infinity);
  const hi = Math.min(itemEnd(b) - 0.05, a.start + maxDuration(a));
  const cut = Math.max(lo, Math.min(hi, t));
  let out = patchItem(p, a.id, { duration: cut - a.start });
  out = patchItem(out, b.id, leftTrimPatch(b, cut));
  return out;
}

/** Hız esnetme: klibin yeni süresine göre hızı değişir (kaynak aralığı aynı kalır). */
export function rateStretch(p, id, newDuration) {
  const it = p.items.find((i) => i.id === id);
  if (!it || !isTimed(it) || hasRamp(it) || locked(p, it.trackId)) return p;
  const next = sameTrackAfter(p, it)[0];
  const maxD = next ? next.start - it.start : Infinity;
  const srcLen = it.duration * (it.speed || 1);
  const dur = Math.max(srcLen / 8, Math.min(srcLen / 0.1, Math.min(maxD, newDuration)));
  const speed = Math.round((srcLen / dur) * 1000) / 1000;
  let out = p;
  for (const x of linkedIds(p, [id])) {
    const peer = out.items.find((i) => i.id === x);
    if (!peer || !isTimed(peer) || Math.abs(peer.start - it.start) > 0.02) continue;
    out = patchItem(out, x, { speed, duration: (peer.duration * (peer.speed || 1)) / speed });
  }
  return out;
}

/** Slip: yer ve süre aynı, kaynak başlangıcı kayar (kaynak sınırlarında durur). */
export function slipItem(p, id, deltaSeconds) {
  const it = p.items.find((i) => i.id === id);
  if (!it || !isTimed(it) || locked(p, it.trackId)) return p;
  let out = p;
  for (const x of linkedIds(p, [id])) {
    const peer = out.items.find((i) => i.id === x);
    if (!peer || !isTimed(peer)) continue;
    const total = peer.media?.duration || Infinity;
    const span = peer.duration * (peer.speed || 1);
    const newIn = Math.max(0, Math.min(total - span, (peer.in || 0) + deltaSeconds * (peer.speed || 1)));
    out = patchItem(out, x, { in: newIn });
  }
  return out;
}

/** Slide: klip (bağlılarıyla) kayar; soldaki komşunun sonu ve sağdaki komşunun başı birlikte uyum sağlar. */
function slideBounds(p, it) {
  const prev = sameTrackBefore(p, it)[0];
  const next = sameTrackAfter(p, it)[0];
  const touchPrev = prev && Math.abs(itemEnd(prev) - it.start) < 0.02;
  const touchNext = next && Math.abs(next.start - itemEnd(it)) < 0.02;
  let lo = -it.start;
  let hi = Infinity;
  if (touchPrev) {
    lo = Math.max(lo, -(prev.duration - 0.05));
    hi = Math.min(hi, maxDuration(prev) - prev.duration);
  } else if (prev) lo = Math.max(lo, itemEnd(prev) - it.start);
  if (touchNext) {
    hi = Math.min(hi, next.duration - 0.05);
    if (isTimed(next)) lo = Math.max(lo, -((next.in || 0) / (next.speed || 1)));
  } else if (next) hi = Math.min(hi, next.start - itemEnd(it));
  return { lo, hi, prev: touchPrev ? prev : null, next: touchNext ? next : null };
}

export function slideItem(p, id, delta) {
  const it = p.items.find((i) => i.id === id);
  if (!it || locked(p, it.trackId)) return p;
  const group = linkedIds(p, [id]).map((x) => p.items.find((i) => i.id === x)).filter((i) => i && !locked(p, i.trackId));
  const bounds = group.map((g) => [g, slideBounds(p, g)]);
  const lo = Math.max(...bounds.map(([, b]) => b.lo));
  const hi = Math.min(...bounds.map(([, b]) => b.hi));
  const d = Math.max(lo, Math.min(hi, delta));
  if (Math.abs(d) < 1e-4) return p;
  let out = p;
  for (const [g, b] of bounds) {
    out = patchItem(out, g.id, { start: g.start + d });
    if (b.prev) out = patchItem(out, b.prev.id, { duration: b.prev.duration + d });
    if (b.next) out = patchItem(out, b.next.id, leftTrimPatch(b.next, b.next.start + d));
  }
  return out;
}

/** Jilet: tıklanan klibi (bağlılarıyla) ya da Shift ile o andaki tüm klipleri böler. */
export function razor(p, id, t, allTracks = false) {
  const ids = allTracks
    ? p.items.filter((i) => t > i.start + 0.02 && t < itemEnd(i) - 0.02 && !locked(p, i.trackId)).map((i) => i.id)
    : linkedIds(p, [id]).filter((x) => !locked(p, p.items.find((i) => i.id === x)?.trackId));
  let out = p;
  for (const x of ids) out = splitItem(out, x, t);
  return out;
}

/** İleri iz seçimi: t anından sonra başlayan (ya da t'yi kapsayan) öğeler. */
export function selectForward(p, t, trackId = null) {
  return p.items.filter((i) => itemEnd(i) > t + 1e-4 && (!trackId || i.trackId === trackId)).map((i) => i.id);
}

/** Bir izdeki t anındaki boşluk (önceki klibin sonu → sonraki klibin başı). */
export function gapAt(p, trackId, t) {
  const items = p.items.filter((i) => i.trackId === trackId).sort((a, b) => a.start - b.start);
  if (items.some((i) => t >= i.start && t < itemEnd(i))) return null;
  let start = 0;
  let end = null;
  for (const i of items) {
    if (itemEnd(i) <= t + 1e-6) start = Math.max(start, itemEnd(i));
    else if (i.start > t) { end = i.start; break; }
  }
  if (end == null || end - start < 0.01) return null;
  return { trackId, start, end };
}

/** Boşluğu kapat (dalgalı sil): o izdeki ve bağlı izlerdeki sonraki öğeler boşluk kadar sola kayar. */
export function closeGap(p, gap) {
  if (!gap || locked(p, gap.trackId)) return p;
  const len = gap.end - gap.start;
  const after = p.items.filter((i) => i.trackId === gap.trackId && i.start >= gap.end - 1e-4).map((i) => i.id);
  const moving = new Set(linkedIds(p, after));
  // Bağlı öğeler başka izde boşluğa çarpıyorsa kaydırma o kadar sınırlanır
  let shift = len;
  for (const i of p.items) {
    if (!moving.has(i.id)) continue;
    const blockers = p.items.filter((o) => o.trackId === i.trackId && !moving.has(o.id) && itemEnd(o) <= i.start + 1e-4);
    const room = blockers.length ? i.start - Math.max(...blockers.map(itemEnd)) : i.start;
    shift = Math.min(shift, room);
  }
  if (shift <= 1e-4) return p;
  return { ...p, items: p.items.map((i) => (moving.has(i.id) ? { ...i, start: i.start - shift } : i)) };
}

/** Sonraki / önceki düzenleme noktası (klip başları ve sonları). */
export function editPoint(p, t, dir, trackIds = null) {
  const pts = new Set([0]);
  for (const i of p.items) {
    if (trackIds && !trackIds.includes(i.trackId)) continue;
    pts.add(Math.round(i.start * 1000) / 1000);
    pts.add(Math.round(itemEnd(i) * 1000) / 1000);
  }
  const list = [...pts].sort((a, b) => a - b);
  if (dir > 0) return list.find((x) => x > t + 1e-3) ?? null;
  for (let i = list.length - 1; i >= 0; i -= 1) if (list[i] < t - 1e-3) return list[i];
  return null;
}

/** Kaldır (Lift, ;): giriş-çıkış aralığını hedef izlerden siler, boşluk kalır. */
export function liftRange(p, a, b, trackIds) {
  if (!(b > a)) return p;
  const targets = new Set((trackIds?.length ? trackIds : p.tracks.map((t) => t.id)).filter((id) => !locked(p, id)));
  let out = p;
  // Aralık kenarlarından böl
  for (const t of [a, b]) {
    for (const it of out.items.filter((i) => targets.has(i.trackId) && t > i.start + 1e-3 && t < itemEnd(i) - 1e-3)) out = splitItem(out, it.id, t);
  }
  const del = new Set(out.items.filter((i) => targets.has(i.trackId) && i.start >= a - 1e-3 && itemEnd(i) <= b + 1e-3).map((i) => i.id));
  return { ...out, items: out.items.filter((i) => !del.has(i.id)) };
}

/** Çıkar (Extract, '): aralığı siler ve hedef izlerde sonrasını sola kaydırır. */
export function extractRange(p, a, b, trackIds) {
  if (!(b > a)) return p;
  const targets = new Set((trackIds?.length ? trackIds : p.tracks.map((t) => t.id)).filter((id) => !locked(p, id)));
  const lifted = liftRange(p, a, b, [...targets]);
  const len = b - a;
  return { ...lifted, items: lifted.items.map((i) => (targets.has(i.trackId) && i.start >= b - 1e-3 ? { ...i, start: i.start - len } : i)) };
}

/** Etkinleştir / devre dışı bırak (Shift+E): devre dışı öğe görünmez ve duyulmaz ama zaman çizelgesinde kalır. */
export function toggleEnabled(p, ids) {
  const all = linkedIds(p, ids);
  const anyEnabled = p.items.some((i) => all.includes(i.id) && !i.disabled);
  return { ...p, items: p.items.map((i) => (all.includes(i.id) ? { ...i, disabled: anyEnabled } : i)) };
}

/** İz ekle (kind türünde, index konumuna) ve izi sil (öğeleriyle). */
export function insertTrack(p, kind, index) {
  const count = p.tracks.filter((t) => t.kind === kind).length + 1;
  const track = { id: uid('t'), kind, name: `${kind === 'video' ? 'Video' : 'Ses'} ${count}` };
  const tracks = [...p.tracks];
  tracks.splice(Math.max(0, Math.min(tracks.length, index)), 0, track);
  return { ...p, tracks };
}

export function deleteTrack(p, trackId) {
  const t = p.tracks.find((x) => x.id === trackId);
  if (!t || p.tracks.filter((x) => x.kind === t.kind).length <= 1) return p;
  return { ...p, tracks: p.tracks.filter((x) => x.id !== trackId), items: p.items.filter((i) => i.trackId !== trackId) };
}

export { rippleDelete };
