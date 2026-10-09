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
  };
  if (left.fadeOut) left.fadeOut = 0;
  return { ...p, items: p.items.flatMap((i) => (i.id === id ? [left, right] : [i])) };
}

export function splitAt(p, t, ids) {
  let out = p;
  const targets = ids?.length ? ids : p.items.filter((i) => t > i.start && t < itemEnd(i)).map((i) => i.id);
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

export function duplicateItems(p, ids) {
  let out = p;
  const created = [];
  for (const id of ids) {
    const it = out.items.find((i) => i.id === id);
    if (!it) continue;
    const copy = { ...structuredClone(it), id: uid(), start: itemEnd(it) };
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
  const freeze = {
    ...structuredClone(it),
    id: uid(),
    name: `${it.name} (dondur)`,
    start: at,
    duration: seconds,
    in: srcT,
    freeze: true,
    transitionIn: null,
    anim: defaultAnim(),
  };
  return { project: { ...out, items: [...out.items, freeze] }, item: freeze };
}

export function detachAudio(p, id) {
  const it = p.items.find((i) => i.id === id);
  if (!it || it.type !== 'video') return p;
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
  const it = p.items.find((i) => i.id === id);
  if (!it || it.freeze) return p;
  if (!shape) return setSpeed(p, id, 1);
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
  for (const src of clipboard) {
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
