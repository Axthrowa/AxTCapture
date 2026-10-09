import { hasRamp, rampIntegral, maxRampDuration } from './engine/ramp';
// Proje veri modeli ve yardımcılar.
import { DEFAULT_COLOR } from './engine/filters';
import { makeTextStyle, defaultShape } from './engine/text';

export const ASPECTS = {
  landscape: { label: 'Yatay (16:9)', w: 16, h: 9 },
  portrait: { label: 'Dikey (9:16)', w: 9, h: 16 },
  square: { label: 'Kare (1:1)', w: 1, h: 1 },
  vertical45: { label: 'Dikey (4:5)', w: 4, h: 5 },
  cinema: { label: 'Sinema (21:9)', w: 21, h: 9 },
};

export const RESOLUTIONS = [
  { id: '720', label: '720p', short: 720 },
  { id: '1080', label: '1080p', short: 1080 },
  { id: '1440', label: '1440p', short: 1440 },
  { id: '2160', label: '4K', short: 2160 },
];

export function frameSize(aspect, short = 1080) {
  const a = ASPECTS[aspect] || ASPECTS.landscape;
  let w;
  let h;
  if (a.w >= a.h) {
    h = short;
    w = (short * a.w) / a.h;
  } else {
    w = short;
    h = (short * a.h) / a.w;
  }
  return { w: Math.round(w / 2) * 2, h: Math.round(h / 2) * 2 };
}

let counter = 0;
export const uid = (p = 'i') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function newProject(name) {
  const now = new Date();
  return {
    id: uid('p'),
    name: name || `Proje - ${now.toLocaleDateString('tr-TR')} ${now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`,
    aspect: 'landscape',
    fps: 60,
    background: '#000000',
    tracks: [
      { id: uid('t'), kind: 'video', name: 'Video 2' },
      { id: uid('t'), kind: 'video', name: 'Video 1' },
      { id: uid('t'), kind: 'audio', name: 'Ses 1' },
    ],
    items: [],
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export const defaultAnim = () => ({ in: { type: null, duration: 0.5 }, out: { type: null, duration: 0.5 }, loop: { type: null, speed: 1 } });

function baseVisual() {
  return {
    transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, flipH: false, flipV: false, fit: 'contain', crop: [0, 0, 1, 1] },
    color: { ...DEFAULT_COLOR },
    filter: { name: 'normal', intensity: 1 },
    effects: [],
    anim: defaultAnim(),
    transitionIn: null,
  };
}

export function mediaItem(media, trackId, start = 0) {
  const kind = media.kind;
  const duration = kind === 'image' ? 5 : kind === 'gif' ? Math.max(1, media.duration || 3) : Math.max(0.1, media.duration || 5);
  const item = {
    id: uid(),
    trackId,
    type: kind === 'audio' ? 'audio' : kind,
    name: media.name || 'Medya',
    start,
    duration,
    media,
    in: 0,
    speed: 1,
    preservePitch: true,
    freeze: false,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
  };
  if (kind !== 'audio') Object.assign(item, baseVisual());
  return item;
}

export function textItem(trackId, start, presetId, animated = false, duration = 3) {
  const text = makeTextStyle(presetId, animated);
  return {
    id: uid(), trackId, type: 'text', name: text.content, start, duration, text,
    ...baseVisual(),
    transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, flipH: false, flipV: false, fit: 'contain', crop: [0, 0, 1, 1] },
  };
}

export function shapeItem(trackId, start, kind, duration = 3) {
  return { id: uid(), trackId, type: 'shape', name: 'Şekil', start, duration, shape: defaultShape(kind), ...baseVisual() };
}

export function adjustmentItem(trackId, start, duration = 3) {
  return { id: uid(), trackId, type: 'adjustment', name: 'VFX', start, duration, ...baseVisual() };
}

export const itemEnd = (it) => it.start + it.duration;
export const isVisual = (it) => it && it.type !== 'audio';
export const hasTimedSource = (it) => it && (it.type === 'video' || it.type === 'audio');

// Kaynak süresine göre en fazla uzunluk
export function maxDuration(it) {
  if (!hasTimedSource(it) || it.freeze) return Infinity;
  const total = it.media?.duration || 0;
  if (!total) return Infinity;
  if (hasRamp(it)) return maxRampDuration(it, total - (it.in || 0));
  return Math.max(0.05, (total - (it.in || 0)) / (it.speed || 1));
}

export function projectDuration(p) {
  let end = 0;
  for (const it of p.items) end = Math.max(end, itemEnd(it));
  return end;
}

export function trackOf(p, id) {
  return p.tracks.find((t) => t.id === id);
}

export function itemsOnTrack(p, trackId) {
  return p.items.filter((i) => i.trackId === trackId).sort((a, b) => a.start - b.start);
}

export function overlaps(p, trackId, start, end, ignoreId) {
  return p.items.some((i) => i.trackId === trackId && i.id !== ignoreId && i.start < end - 1e-4 && itemEnd(i) > start + 1e-4);
}

export function trackKindFor(item) {
  return item.type === 'audio' ? 'audio' : 'video';
}

// Uygun bir izi bulur ya da yenisini ekler. Dönen: { project, trackId }
export function findFreeTrack(p, kind, start, end, preferId) {
  const candidates = p.tracks.filter((t) => t.kind === kind);
  if (preferId) {
    const t = p.tracks.find((x) => x.id === preferId && x.kind === kind);
    if (t && !overlaps(p, t.id, start, end)) return { project: p, trackId: t.id };
  }
  // alttaki (indeksi büyük) videolar önce dolsun
  const ordered = kind === 'video' ? [...candidates].reverse() : candidates;
  for (const t of ordered) if (!overlaps(p, t.id, start, end)) return { project: p, trackId: t.id };
  return addTrack(p, kind);
}

export function addTrack(p, kind, index) {
  const n = p.tracks.filter((t) => t.kind === kind).length + 1;
  const track = { id: uid('t'), kind, name: `${kind === 'video' ? 'Video' : 'Ses'} ${n}` };
  const tracks = [...p.tracks];
  if (index != null) tracks.splice(index, 0, track);
  else if (kind === 'video') tracks.unshift(track);
  else tracks.push(track);
  return { project: { ...p, tracks }, trackId: track.id };
}

// Zaman çizelgesindeki t anı -> kaynak saniyesi
export function sourceTime(it, t) {
  if (it.freeze) return it.in || 0;
  if (hasRamp(it)) return (it.in || 0) + rampIntegral(it.ramp, t - it.start);
  return (it.in || 0) + (t - it.start) * (it.speed || 1);
}

export function cleanupTracks(p) {
  // boş fazlalık izleri bırak (en az 1 video 1 ses)
  return p;
}

export const fmtTime = (s) => {
  s = Math.max(0, s || 0);
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return `${String(m).padStart(2, '0')}:${sec.toFixed(1).padStart(4, '0')}`;
};
