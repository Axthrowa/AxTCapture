import { hasRamp, rampSlice, rampPatch, sourceLength } from './engine/ramp';
// Proje üzerinde saf düzenleme işlemleri (her biri yeni proje nesnesi döner).
import {
  uid, itemEnd, findFreeTrack, overlaps, trackKindFor, sourceTime, maxDuration, addTrack, defaultAnim,
} from './model';
import { shiftKeyframes } from './engine/keyframes';

export function mapItem(p, id, fn) {
  return { ...p, items: p.items.map((i) => (i.id === id ? fn(i) : i)) };
}

export function patchItem(p, id, patch) {
  return mapItem(p, id, (i) => ({ ...i, ...(typeof patch === 'function' ? patch(i) : patch) }));
}

// ---- Bağlı öğeler (video + ayrı ses izleri): birlikte taşınır, kırpılır, bölünür, silinir ----
export function linkedIds(p, ids) {
  const list = Array.isArray(ids) ? ids : [ids];
  const groups = new Set(p.items.filter((i) => list.includes(i.id) && i.linkGroup).map((i) => i.linkGroup));
  if (!groups.size) return [...list];
  const out = new Set(list);
  for (const i of p.items) if (i.linkGroup && groups.has(i.linkGroup)) out.add(i.id);
  return [...out];
}

// Kullanıcı grubu (bundleId) + ses bağlantısı. Grup üyeleri birlikte taşınır, bölünür ve silinir.
export function cohortIds(p, ids) {
  const base = linkedIds(p, ids);
  const bundles = new Set(p.items.filter((i) => base.includes(i.id) && i.bundleId).map((i) => i.bundleId));
  if (!bundles.size) return base;
  const out = new Set(base);
  for (const i of p.items) if (i.bundleId && bundles.has(i.bundleId)) out.add(i.id);
  return linkedIds(p, [...out]);
}

export function groupItems(p, ids) {
  const list = [...new Set(ids || [])];
  if (list.length < 2) return p;
  const bundleId = uid('bg');
  const set = new Set(list);
  return { ...p, items: p.items.map((i) => (set.has(i.id) ? { ...i, bundleId } : i)) };
}

export function ungroupItems(p, ids) {
  const bundles = new Set(p.items.filter((i) => (ids || []).includes(i.id) && i.bundleId).map((i) => i.bundleId));
  if (!bundles.size) return p;
  return { ...p, items: p.items.map((i) => (i.bundleId && bundles.has(i.bundleId) ? { ...i, bundleId: undefined } : i)) };
}

export const linkedPeers = (p, id) => {
  const it = p.items.find((i) => i.id === id);
  if (!it?.linkGroup) return [];
  return p.items.filter((i) => i.linkGroup === it.linkGroup && i.id !== id);
};

// Kopyalanan öğelere yeni bağ kimliği verir (kopya, özgünle bağlı kalmasın)
export function regroup(items) {
  const map = new Map();
  const bundles = new Map();
  return items.map((i) => {
    let next = i;
    if (i.linkGroup) {
      if (!map.has(i.linkGroup)) map.set(i.linkGroup, uid('lg'));
      next = { ...next, linkGroup: map.get(i.linkGroup) };
    }
    if (i.bundleId) {
      if (!bundles.has(i.bundleId)) bundles.set(i.bundleId, uid('bg'));
      next = { ...next, bundleId: bundles.get(i.bundleId) };
    }
    return next;
  });
}

export function unlinkItems(p, ids) {
  const set = new Set(linkedIds(p, ids));
  return { ...p, items: p.items.map((i) => (set.has(i.id) && i.linkGroup ? { ...i, linkGroup: null } : i)) };
}

// Aynı kaynaktan, zamanı örtüşen video ve ses öğelerini yeniden bağlar
export function relinkItems(p, ids) {
  const sel = p.items.filter((i) => ids.includes(i.id) && (i.type === 'video' || i.type === 'audio'));
  if (sel.length < 2) return p;
  const group = uid('lg');
  const set = new Set(sel.map((i) => i.id));
  return { ...p, items: p.items.map((i) => (set.has(i.id) ? { ...i, linkGroup: group } : i)) };
}

export function insertItem(p, item, { preferTrack } = {}) {
  const kind = trackKindFor(item);
  const { project, trackId } = findFreeTrack(p, kind, item.start, itemEnd(item), preferTrack);
  const placed = { ...item, trackId };
  return { project: { ...project, items: [...project.items, placed] }, item: placed };
}

export function removeItems(p, ids) {
  const set = new Set(ids);
  return { ...p, items: p.items.filter((i) => !set.has(i.id)) };
}

export function splitItem(p, id, t) {
  const it = p.items.find((i) => i.id === id);
  if (!it || t <= it.start + 0.02 || t >= itemEnd(it) - 0.02) return p;
  const leftDur = t - it.start;
  const anim = it.anim || defaultAnim();
  const ramped = hasRamp(it);
  const left = {
    ...it,
    duration: leftDur,
    anim: { ...anim, out: { ...anim.out, type: null } },
    transitionOut: null, // klip sonu geçişi sağ parçada kalır
    keyframes: shiftKeyframes(it.keyframes, 0, leftDur),
    ...(ramped ? { ramp: rampSlice(it.ramp, 0, leftDur) } : {}),
  };
  const right = {
    ...it,
    id: uid(),
    start: t,
    duration: it.duration - leftDur,
    in: it.freeze ? it.in : sourceTime(it, t),
    ...(ramped ? { ramp: rampSlice(it.ramp, leftDur, it.duration) } : {}),
    transitionIn: null,
    fadeIn: 0,
    anim: { ...anim, in: { ...anim.in, type: null } },
    effects: (it.effects || []).map((e) => ({ ...e, uid: uid('fx') })),
    keyframes: shiftKeyframes(it.keyframes, -leftDur, it.duration - leftDur),
    // Aynı anda bölünen bağlı öğelerin sağ parçaları kendi aralarında bağlı kalır.
    ...(it.linkGroup ? { linkGroup: `${it.linkGroup}@${Math.round(t * 1000)}` } : {}),
  };
  if (left.fadeOut) left.fadeOut = 0;
  return { ...p, items: p.items.flatMap((i) => (i.id === id ? [left, right] : [i])) };
}

export function splitAt(p, t, ids) {
  let out = p;
  const targets = ids?.length ? cohortIds(p, ids) : p.items.filter((i) => t > i.start && t < itemEnd(i)).map((i) => i.id);
  for (const id of targets) out = splitItem(out, id, t);
  return out;
}

export function trimStartTo(p, id, t) {
  const it = p.items.find((i) => i.id === id);
  if (!it || t <= it.start || t >= itemEnd(it) - 0.05) return p;
  const d = t - it.start;
  return patchItem(p, id, {
    start: t,
    duration: it.duration - d,
    in: it.freeze ? it.in : sourceTime(it, t),
    keyframes: shiftKeyframes(it.keyframes, -d, it.duration - d),
    ...(hasRamp(it) ? { ramp: rampSlice(it.ramp, d, it.duration) } : {}),
  });
}

export function trimEndTo(p, id, t) {
  const it = p.items.find((i) => i.id === id);
  if (!it || t <= it.start + 0.05 || t >= itemEnd(it)) return p;
  return patchItem(p, id, { duration: t - it.start });
}

// Dalga formunun başındaki ve sonundaki sessizliği kırpar. peaks: saniyede `rate` örnek, 0..255.
export function trimSilencePatch(item, peaks, rate = 50, threshold = 8) {
  if (!item || !peaks?.length) return null;
  const speed = item.speed > 0 ? item.speed : 1;
  const start = Math.max(0, Math.floor((item.in || 0) * rate));
  const count = Math.max(1, Math.floor(item.duration * speed * rate));
  const end = Math.min(peaks.length, start + count);
  if (end - start < 3) return null;
  let a = start;
  let b = end - 1;
  while (a < b && peaks[a] < threshold) a += 1;
  while (b > a && peaks[b] < threshold) b -= 1;
  if (a <= start && b >= end - 1) return null;
  const cutIn = (a - start) / rate / speed;
  const cutOut = (end - 1 - b) / rate / speed;
  const duration = Math.max(0.05, item.duration - cutIn - cutOut);
  return {
    in: (item.in || 0) + cutIn * speed,
    duration,
    fadeIn: Math.min(item.fadeIn || 0, duration / 2),
    fadeOut: Math.min(item.fadeOut || 0, duration / 2),
  };
}

export function duplicateItems(p, ids) {
  let out = p;
  const created = [];
  const all = cohortIds(p, ids);
  // Bağlı grup birlikte, grubun sonundan itibaren kopyalanır
  const keyOf = (it) => (it?.linkGroup ? `l:${it.linkGroup}` : it?.bundleId ? `b:${it.bundleId}` : null);
  const groupEnd = new Map();
  for (const id of all) {
    const it = p.items.find((i) => i.id === id);
    const key = keyOf(it);
    if (key) groupEnd.set(key, Math.max(groupEnd.get(key) || 0, itemEnd(it)));
  }
  const groupStart = new Map();
  for (const id of all) {
    const it = p.items.find((i) => i.id === id);
    const key = keyOf(it);
    if (key) groupStart.set(key, Math.min(groupStart.get(key) ?? Infinity, it.start));
  }
  const copies = regroup(all.map((id) => p.items.find((i) => i.id === id)).filter(Boolean).map((it) => {
    const key = keyOf(it);
    const shift = key ? groupEnd.get(key) - groupStart.get(key) : it.duration;
    return { ...structuredClone(it), id: uid(), start: it.start + shift, _src: it.trackId };
  }));
  for (const c of copies) {
    const { _src, ...copy } = c;
    const it = { trackId: _src };
    const res = insertItem(out, copy, { preferTrack: it.trackId });
    out = res.project;
    created.push(res.item.id);
  }
  return { project: out, created };
}

// Ripple: belirli izde t'den sonraki öğeleri kaydırır
export function rippleShift(p, trackId, from, delta, exceptId) {
  return {
    ...p,
    items: p.items.map((i) => (i.trackId === trackId && i.id !== exceptId && i.start >= from - 1e-4 ? { ...i, start: i.start + delta } : i)),
  };
}

export function insertFreeze(p, id, t, seconds) {
  const it = p.items.find((i) => i.id === id);
  if (!it || it.type !== 'video') return { project: p };
  const at = Math.max(it.start, Math.min(itemEnd(it), t));
  let out = p;
  const srcT = sourceTime(it, at);
  if (at > it.start + 0.02 && at < itemEnd(it) - 0.02) out = splitItem(out, id, at);
  out = rippleShift(out, it.trackId, at, seconds);
  // Bağlı ses izleri de aynı noktadan kayar (dondurma süresince sessizlik)
  for (const peer of linkedPeers(p, id)) {
    if (at > peer.start + 0.02 && at < itemEnd(peer) - 0.02) out = splitItem(out, peer.id, at);
    if (peer.trackId !== it.trackId) out = rippleShift(out, peer.trackId, at, seconds);
  }
  const freeze = {
    ...structuredClone(it),
    id: uid(),
    name: `${it.name} (dondur)`,
    start: at,
    duration: seconds,
    in: srcT,
    freeze: true,
    linkGroup: null,
    transitionIn: null,
    anim: defaultAnim(),
  };
  return { project: { ...out, items: [...out.items, freeze] }, item: freeze };
}

export function detachAudio(p, id) {
  const it = p.items.find((i) => i.id === id);
  if (!it) return p;
  // Ayrı ses izleri zaten varsa "ayır" = bağlantıyı kopar
  if (it.linkGroup) return unlinkItems(p, [id]);
  if (it.type !== 'video') return p;
  const audio = {
    id: uid(),
    type: 'audio',
    name: `${it.name} (ses)`,
    start: it.start,
    duration: it.duration,
    media: { ...it.media, kind: 'audio' },
    in: it.in,
    speed: it.speed,
    preservePitch: it.preservePitch,
    freeze: false,
    volume: it.volume ?? 1,
    muted: false,
    fadeIn: it.fadeIn || 0,
    fadeOut: it.fadeOut || 0,
  };
  const res = insertItem(patchItem(p, id, { muted: true }), audio);
  return res.project;
}

// Hız değişimi: kaynak aralığı sabit kalır, süre değişir
export function setSpeed(p, id, speed) {
  let out = setSpeedOne(p, id, speed);
  for (const peer of linkedPeers(p, id)) if (peer.type === 'video' || peer.type === 'audio') out = setSpeedOne(out, peer.id, speed);
  return out;
}

function setSpeedOne(p, id, speed) {
  const it = p.items.find((i) => i.id === id);
  if (!it) return p;
  speed = Math.max(0.1, Math.min(8, speed));
  // Sabit hıza geçince rampa kalkar; kaynak aralığı korunur.
  const srcLen = sourceLength(it);
  let duration = srcLen / speed;
  // sağdaki öğeye çarpmasın
  const next = p.items
    .filter((i) => i.trackId === it.trackId && i.id !== it.id && i.start >= itemEnd(it) - 1e-4)
    .sort((a, b) => a.start - b.start)[0];
  let out = patchItem(p, id, { speed, duration, ramp: null });
  if (next && it.start + duration > next.start) {
    out = rippleShift(out, it.trackId, next.start, it.start + duration - next.start, id);
  }
  return out;
}

// Öğeyi taşı (zaman/iz). Çakışma varsa yeni iz açar.
export function moveItem(p, id, start, trackId) {
  const it = p.items.find((i) => i.id === id);
  if (!it) return p;
  start = Math.max(0, start);
  const track = p.tracks.find((t) => t.id === trackId);
  let target = track && track.kind === trackKindFor(it) ? trackId : it.trackId;
  let out = p;
  if (overlaps(out, target, start, start + it.duration, id)) {
    const idx = out.tracks.findIndex((t) => t.id === target);
    const res = addTrack(out, trackKindFor(it), trackKindFor(it) === 'video' ? idx : idx + 1);
    out = res.project;
    target = res.trackId;
  }
  return patchItem(out, id, { start, trackId: target });
}

export function clampTrim(p, it, side, value) {
  // value: yeni başlangıç (left) ya da yeni süre (right)
  const neighbors = p.items.filter((i) => i.trackId === it.trackId && i.id !== it.id);
  if (side === 'left') {
    const end = itemEnd(it);
    let min = 0;
    for (const n of neighbors) if (itemEnd(n) <= it.start + 1e-4) min = Math.max(min, itemEnd(n));
    if ((it.type === 'video' || it.type === 'audio') && !it.freeze) min = Math.max(min, it.start - (it.in || 0) / (it.speed || 1));
    return Math.max(min, Math.min(value, end - 0.05));
  }
  let max = maxDuration(it);
  for (const n of neighbors) if (n.start >= itemEnd(it) - 1e-4) max = Math.min(max, n.start - it.start);
  return Math.max(0.05, Math.min(value, max));
}

export function removeEmptyTracks(p) {
  const used = new Set(p.items.map((i) => i.trackId));
  const keepVideo = p.tracks.filter((t) => t.kind === 'video');
  const keepAudio = p.tracks.filter((t) => t.kind === 'audio');
  const tracks = p.tracks.filter((t) => {
    if (used.has(t.id)) return true;
    const pool = t.kind === 'video' ? keepVideo : keepAudio;
    // en az bir boş iz kalsın
    const emptyOfKind = pool.filter((x) => !used.has(x.id));
    return emptyOfKind[0]?.id === t.id;
  });
  return tracks.length === p.tracks.length ? p : { ...p, tracks };
}

// Bir aralığı yavaşlatır/hızlandırır: [at, at+len) bölünür, ortadaki parçaya hız verilir.
export function speedSegment(p, id, at, len, speed) {
  const it = p.items.find((i) => i.id === id);
  if (!it || it.type !== 'video' || it.freeze) return { project: p };
  const a = Math.max(it.start, at);
  const b = Math.min(itemEnd(it), a + len);
  if (b - a < 0.05) return { project: p };
  let out = splitItem(p, id, a);
  const mid = out.items.find((i) => i.trackId === it.trackId && Math.abs(i.start - a) < 1e-4 && i.media?.path === it.media?.path) || out.items.find((i) => i.id === id);
  out = splitItem(out, mid.id, b);
  const piece = out.items.find((i) => i.trackId === it.trackId && Math.abs(i.start - a) < 1e-4);
  out = setSpeed(out, piece.id, (piece.speed || 1) * speed);
  return { project: out, item: out.items.find((i) => i.id === piece.id) };
}

// Hız eğrisi uygula/kaldır (aynı kaynak aralığı korunur, sağdaki öğeler kaydırılır)
export function applyRamp(p, id, shape) {
  let out = applyRampOne(p, id, shape);
  for (const peer of linkedPeers(p, id)) if (peer.type === 'video' || peer.type === 'audio') out = applyRampOne(out, peer.id, shape);
  return out;
}

function applyRampOne(p, id, shape) {
  const it = p.items.find((i) => i.id === id);
  if (!it || it.freeze) return p;
  if (!shape) return setSpeedOne(p, id, 1);
  const patch = rampPatch(it, shape);
  const next = p.items
    .filter((i) => i.trackId === it.trackId && i.id !== it.id && i.start >= itemEnd(it) - 1e-4)
    .sort((a, b) => a.start - b.start)[0];
  let out = patchItem(p, id, patch);
  if (next && it.start + patch.duration > next.start) out = rippleShift(out, it.trackId, next.start, it.start + patch.duration - next.start, id);
  return out;
}

// Seçili videoları zaman çizelgesindeki vuruş zamanlarında böler.
export function splitAtTimes(p, ids, times) {
  let out = p;
  ids = cohortIds(p, ids);
  for (const t of [...times].sort((a, b) => b - a)) {
    // Sondan başa böldüğümüz için sol parça özgün kimliği korur.
    const targets = out.items.filter((i) => ids.includes(i.id) && t > i.start + 0.05 && t < itemEnd(i) - 0.05);
    for (const it of targets) out = splitItem(out, it.id, t);
  }
  return out;
}

// Panoya kopyalanan öğeleri oynatma kafasına yapıştırır (göreli zamanlar korunur)
export function pasteItems(p, clipboard, t) {
  if (!clipboard?.length) return { project: p, created: [] };
  const t0 = Math.min(...clipboard.map((i) => i.start));
  let out = p;
  const created = [];
  // izleri olabildiğince koru: orijinal iz boşsa oraya koy
  for (const src of regroup(clipboard)) {
    const copy = {
      ...structuredClone(src),
      id: uid(),
      start: t + (src.start - t0),
      effects: (src.effects || []).map((e) => ({ ...e, uid: uid('fx') })),
    };
    const res = insertItem(out, copy, { preferTrack: src.trackId });
    out = res.project;
    created.push(res.item.id);
  }
  return { project: out, created };
}

// ---- Dikey (9:16) düzen hazırları ----
function sourceAspect(it) {
  const w = it.media?.width || 1920;
  const h = it.media?.height || 1080;
  return w / h;
}

// Ortada sığdırılmış video + arkasında bulanık, büyütülmüş kopya
export function layoutBlurBackground(p, id) {
  const it = p.items.find((i) => i.id === id);
  if (!it || !['video', 'image', 'gif'].includes(it.type)) return p;
  const idx = p.tracks.findIndex((t) => t.id === it.trackId);
  const res = addTrack(p, 'video', idx + 1);
  let out = res.project;
  const bg = {
    ...structuredClone(it),
    id: uid(),
    trackId: res.trackId,
    name: `${it.name} (arka plan)`,
    muted: true,
    volume: 0,
    transitionIn: null,
    anim: defaultAnim(),
    keyframes: {},
    transform: { ...it.transform, x: 0.5, y: 0.5, scale: 1.05, rotation: 0, fit: 'cover' },
    color: { ...(it.color || {}), brightness: 0.75, saturation: 1.1 },
    effects: [{ uid: uid('fx'), type: 'blur', params: { strength: 34 }, enabled: true }],
  };
  out = { ...out, items: [...out.items, bg] };
  return patchItem(out, id, (x) => ({ transform: { ...x.transform, x: 0.5, y: 0.5, scale: 1, fit: 'contain' } }));
}

export function layoutFill(p, id) {
  return patchItem(p, id, (x) => ({ transform: { ...x.transform, x: 0.5, y: 0.5, scale: 1, fit: 'cover', crop: [0, 0, 1, 1] } }));
}

// Bölünmüş ekran: üstte kamera/köşe bölgesi, altta oyun. frame: { w, h } (dikey çıktı)
// camRegion: kaynakta kamera bölgesi [x0,y0,x1,y1] (varsayılan sol üst köşe)
export function layoutSplit(p, id, frame, camRegion = [0, 0, 0.3, 0.38], topShare = 0.4) {
  const it = p.items.find((i) => i.id === id);
  if (!it || it.type !== 'video') return p;
  const a = sourceAspect(it);
  const W = frame.w;
  const H = frame.h;
  const topH = H * topShare;
  const botH = H - topH;
  // alt: oyun, ortadan kırpılıp alt bölgeyi kaplar
  const botAspect = W / botH;
  let cw = 1;
  let ch = 1;
  if (a > botAspect) cw = botAspect / a;
  else ch = a / botAspect;
  const gameCrop = [0.5 - cw / 2, 0.5 - ch / 2, 0.5 + cw / 2, 0.5 + ch / 2];
  // contain ile sığan boyuttan bölgeyi kaplayan ölçeği hesapla
  const fitScale = (cropW, cropH, regionW, regionH) => {
    const sw = (it.media?.width || 1920) * cropW;
    const sh = (it.media?.height || 1080) * cropH;
    const contain = Math.min(W / sw, H / sh);
    return Math.max(regionW / (sw * contain), regionH / (sh * contain));
  };
  const game = {
    transform: { ...it.transform, crop: gameCrop, fit: 'contain', x: 0.5, y: (topH + botH / 2) / H, scale: fitScale(cw, ch, W, botH), rotation: 0 },
  };
  // üst: kamera bölgesi, üst bölgeyi kaplayacak şekilde
  const topAspect = W / topH;
  let [x0, y0, x1, y1] = camRegion;
  const regionAspect = ((x1 - x0) * (it.media?.width || 1920)) / ((y1 - y0) * (it.media?.height || 1080));
  if (regionAspect > topAspect) {
    const nw = (x1 - x0) * (topAspect / regionAspect);
    const cx = (x0 + x1) / 2;
    x0 = cx - nw / 2; x1 = cx + nw / 2;
  } else {
    const nh = (y1 - y0) * (regionAspect / topAspect);
    const cy = (y0 + y1) / 2;
    y0 = cy - nh / 2; y1 = cy + nh / 2;
  }
  const idx = p.tracks.findIndex((t) => t.id === it.trackId);
  const res = addTrack(p, 'video', idx);
  let out = res.project;
  const cam = {
    ...structuredClone(it),
    id: uid(),
    trackId: res.trackId,
    name: `${it.name} (kamera)`,
    muted: true,
    volume: 0,
    transitionIn: null,
    keyframes: {},
    anim: defaultAnim(),
    transform: { ...it.transform, crop: [x0, y0, x1, y1], fit: 'contain', x: 0.5, y: topH / 2 / H, scale: fitScale(x1 - x0, y1 - y0, W, topH), rotation: 0 },
  };
  out = { ...out, items: [...out.items, cam] };
  return patchItem(out, id, (x) => ({ transform: { ...x.transform, ...game.transform } }));
}

// ---- FAZ B2: dalgalı silme, boşluk kapatma, işaretçiler, efekt yapıştırma ----

const trackLocked = (p, trackId) => !!p.tracks.find((t) => t.id === trackId)?.locked;

// Bağlı grup aynı miktarda kayar; gruptaki en küçük kayma seçilir ki hiçbir üye
// izindeki önceki öğenin üstüne binmesin.
function applyShifts(p, shiftOf) {
  const groupShift = new Map();
  for (const it of p.items) {
    if (!it.linkGroup || !shiftOf.has(it.id)) continue;
    const s = shiftOf.get(it.id);
    groupShift.set(it.linkGroup, Math.min(groupShift.get(it.linkGroup) ?? Infinity, s));
  }
  const moved = p.items.map((it) => {
    if (!shiftOf.has(it.id)) return it;
    const s = it.linkGroup && groupShift.has(it.linkGroup) ? groupShift.get(it.linkGroup) : shiftOf.get(it.id);
    return s > 1e-6 ? { ...it, start: Math.max(0, it.start - s) } : it;
  });
  // Farklı kaymalar üst üste binme yaratmışsa izde sırayı koruyarak it
  const touched = new Set(moved.filter((it) => shiftOf.has(it.id)).map((it) => it.trackId));
  const fix = new Map();
  for (const tid of touched) {
    let end = 0;
    for (const it of moved.filter((i) => i.trackId === tid).sort((a, b) => a.start - b.start)) {
      const st = fix.get(it.id) ?? it.start;
      const ns = st < end - 1e-6 ? end : st;
      if (ns !== it.start) fix.set(it.id, ns);
      end = ns + it.duration;
    }
  }
  return { ...p, items: fix.size ? moved.map((it) => (fix.has(it.id) ? { ...it, start: fix.get(it.id) } : it)) : moved };
}

// Aralıkları birleştirip t'den önce biten toplam uzunluğu verir
function removedBefore(intervals, t) {
  let sum = 0;
  for (const [a, b] of intervals) if (b <= t + 1e-6) sum += b - a;
  return sum;
}
function mergeIntervals(list) {
  const s = [...list].sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a, b] of s) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1e-6) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export function rippleDelete(p, ids) {
  const del = new Set(cohortIds(p, ids).filter((id) => !trackLocked(p, p.items.find((i) => i.id === id)?.trackId)));
  const removed = p.items.filter((i) => del.has(i.id));
  if (!removed.length) return p;
  const byTrack = new Map();
  for (const it of removed) {
    if (!byTrack.has(it.trackId)) byTrack.set(it.trackId, []);
    byTrack.get(it.trackId).push([it.start, itemEnd(it)]);
  }
  for (const [k, v] of byTrack) byTrack.set(k, mergeIntervals(v));
  const rest = { ...p, items: p.items.filter((i) => !del.has(i.id)) };
  const shiftOf = new Map();
  for (const it of rest.items) {
    const iv = byTrack.get(it.trackId);
    if (!iv || trackLocked(p, it.trackId)) continue;
    const s = removedBefore(iv, it.start);
    if (s > 0) shiftOf.set(it.id, s);
  }
  return applyShifts(rest, shiftOf);
}

// İzlerdeki boşlukları kapatır (trackIds verilmezse kilitsiz tüm izler).
export function closeGaps(p, trackIds) {
  const targets = new Set((trackIds?.length ? trackIds : p.tracks.map((t) => t.id)).filter((id) => !trackLocked(p, id)));
  const shiftOf = new Map();
  // Kaymalar birikimli: her öğenin kayması = kendinden önceki tüm boşlukların toplamı
  for (const tid of targets) {
    const items = p.items.filter((i) => i.trackId === tid).sort((a, b) => a.start - b.start);
    let acc = 0;
    let end = 0;
    for (const it of items) {
      const gap = Math.max(0, it.start - acc - end);
      acc += gap;
      if (acc > 1e-3) shiftOf.set(it.id, acc); else shiftOf.delete(it.id);
      end = Math.max(end, it.start - acc + it.duration);
    }
  }
  return applyShifts(p, shiftOf);
}

export function addMarker(p, t, label = '') {
  const markers = [...(p.markers || [])];
  if (markers.some((m) => Math.abs(m.t - t) < 0.05)) return p;
  markers.push({ id: uid(), t: Math.max(0, t), label });
  markers.sort((a, b) => a.t - b.t);
  return { ...p, markers };
}
export const removeMarker = (p, id) => ({ ...p, markers: (p.markers || []).filter((m) => m.id !== id) });

// Klipteki oyun olayları (kill, ölüm…) proje zamanına çevrilir
export function eventTimes(p) {
  const out = [];
  for (const it of p.items) {
    const evs = it.media?.events;
    if (!evs?.length || it.type !== 'video') continue;
    const speed = it.speed || 1;
    for (const ev of evs) {
      const t = it.start + (ev.seconds - (it.in || 0)) / speed;
      if (t >= it.start - 1e-3 && t <= itemEnd(it) + 1e-3) out.push({ t, kind: ev.kind, label: ev.label, itemId: it.id });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

export function jumpTarget(p, t, dir) {
  const pts = [...(p.markers || []).map((m) => m.t), ...eventTimes(p).map((e) => e.t)].sort((a, b) => a - b);
  if (dir > 0) return pts.find((x) => x > t + 0.02) ?? null;
  for (let i = pts.length - 1; i >= 0; i -= 1) if (pts[i] < t - 0.02) return pts[i];
  return null;
}

const STYLE_KEYS = ['color', 'filter', 'effects', 'anim'];
export function pasteStyle(p, source, ids) {
  if (!source) return p;
  const set = new Set(ids);
  return {
    ...p,
    items: p.items.map((it) => {
      if (!set.has(it.id) || it.id === source.id || it.type === 'audio' || trackLocked(p, it.trackId)) return it;
      const next = { ...it };
      for (const k of STYLE_KEYS) if (source[k] !== undefined) next[k] = structuredClone(source[k]);
      return next;
    }),
  };
}

// ---- FAZ I1: ters oynat ----
// Kullanılan kaynak bölümü [in, in + uzunluk]; bağlı ses izleri (ayrı akışlar) aynı ters dosyaya bağlanır
export function reverseSegment(it) {
  const len = it.freeze ? 0 : (it.duration || 0) * (it.speed || 1);
  return { start: it.in || 0, end: (it.in || 0) + len };
}

export function applyReverse(p, id, revPath, revUrl) {
  const it = p.items.find((i) => i.id === id);
  if (!it?.media) return p;
  const { start, end } = reverseSegment(it);
  const len = end - start;
  const srcPath = it.media.path;
  const targets = new Set([id, ...linkedPeers(p, id).filter((x) => x.media?.path === srcPath).map((x) => x.id)]);
  return {
    ...p,
    items: p.items.map((x) => {
      if (!targets.has(x.id)) return x;
      const off = Math.max(0, (x.in || 0) - start);
      const events = (x.media.events || [])
        .filter((e) => e.seconds >= start && e.seconds <= end)
        .map((e) => ({ ...e, seconds: len - (e.seconds - start) }));
      return {
        ...x,
        reversed: { media: x.media, in: x.in || 0 },
        in: Math.max(0, len - off - (x.duration || 0) * (x.speed || 1)),
        media: { ...x.media, path: revPath, url: revUrl, previewUrl: undefined, duration: len, events },
      };
    }),
  };
}

export function undoReverse(p, id) {
  const it = p.items.find((i) => i.id === id);
  if (!it?.reversed) return p;
  const targets = new Set([id, ...linkedPeers(p, id).filter((x) => x.reversed && x.media?.path === it.media.path).map((x) => x.id)]);
  return {
    ...p,
    items: p.items.map((x) => {
      if (!targets.has(x.id) || !x.reversed) return x;
      const { reversed, ...rest } = x;
      return { ...rest, media: reversed.media, in: reversed.in };
    }),
  };
}

// ---- FAZ F3: müziği videonun uzunluğuna sığdır (döngü / kırp + sonda yavaşça kapat) ----
export function fitAudioToVideo(p, id, fadeOut = 1.5) {
  const it = p.items.find((i) => i.id === id);
  if (!it) return p;
  const visual = p.items.filter((i) => i.type !== 'audio' && i.id !== id);
  const target = visual.length ? Math.max(...visual.map(itemEnd)) : 0;
  if (target <= it.start + 0.2) return p;
  const want = target - it.start;
  if (it.duration >= want - 0.01) {
    return patchItem(p, id, { duration: want, fadeOut: Math.min(fadeOut, want / 2) });
  }
  // döngü: aynı parça art arda, son kopya kırpılır
  let out = p;
  let at = itemEnd(it);
  const unit = it.duration;
  let lastId = id;
  let guard = 0;
  while (at < target - 0.05 && guard++ < 200) {
    const dur = Math.min(unit, target - at);
    const copy = { ...structuredClone(it), id: uid(), start: at, duration: dur, fadeIn: 0, fadeOut: 0, linkGroup: undefined };
    out = insertItem(out, copy, { preferTrack: it.trackId }).project;
    lastId = copy.id;
    at += dur;
  }
  return patchItem(out, lastId, (x) => ({ fadeOut: Math.min(fadeOut, x.duration / 2) }));
}
