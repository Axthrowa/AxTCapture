import { hasRamp, rampIntegral, maxRampDuration } from './engine/ramp';
// Proje veri modeli ve yardımcılar.
import { DEFAULT_COLOR } from './engine/filters';
import { makeTextStyle, defaultShape } from './engine/text';
import { isFxShape, fxDuration, shapeName } from './engine/shapes';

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

export function shapeItem(trackId, start, kind, duration) {
  const shape = defaultShape(kind);
  const d = duration ?? (isFxShape(shape.kind) ? fxDuration(shape.kind) : 3);
  return { id: uid(), trackId, type: 'shape', name: shapeName(shape.kind, shape), start, duration: d, shape, ...baseVisual() };
}

export function adjustmentItem(trackId, start, duration = 3) {
  return { id: uid(), trackId, type: 'adjustment', name: 'VFX', start, duration, ...baseVisual() };
}

// ---- FAZ N · Geri uyumluluk: eski sürümlerde kaydedilmiş projeleri güncel biçime getirir ----
export const PROJECT_VERSION = 3;
const VISUAL = ['video', 'image', 'gif', 'text', 'shape', 'adjustment'];

export function upgradeProject(raw) {
  const p = { ...(raw || {}) };
  const now = new Date().toISOString();
  p.id = p.id || uid('p');
  p.name = p.name || 'Adsız proje';
  p.aspect = ASPECTS[p.aspect] ? p.aspect : 'landscape';
  p.fps = Number(p.fps) > 0 ? Number(p.fps) : 60;
  p.background = typeof p.background === 'string' && p.background ? p.background : '#000000';
  p.createdAt = p.createdAt || now;
  p.updatedAt = p.updatedAt || now;
  let tracks = Array.isArray(p.tracks) ? p.tracks.filter((t) => t && t.id).map((t) => ({ ...t, kind: t.kind === 'audio' ? 'audio' : 'video', name: t.name || (t.kind === 'audio' ? 'Ses' : 'Video') })) : [];
  if (!tracks.some((t) => t.kind === 'video')) tracks = [{ id: uid('t'), kind: 'video', name: 'Video 1' }, ...tracks];
  if (!tracks.some((t) => t.kind === 'audio')) tracks = [...tracks, { id: uid('t'), kind: 'audio', name: 'Ses 1' }];
  const firstOf = (kind) => tracks.find((t) => t.kind === kind)?.id;
  const items = (Array.isArray(p.items) ? p.items : [])
    .filter((i) => i && i.type && Number(i.duration) > 0)
    .map((raw) => {
      const i = { ...raw };
      i.id = i.id || uid();
      i.start = Math.max(0, Number(i.start) || 0);
      i.duration = Number(i.duration);
      const want = i.type === 'audio' ? 'audio' : 'video';
      if (!tracks.some((t) => t.id === i.trackId && t.kind === want)) i.trackId = firstOf(want);
      if (i.type === 'video' || i.type === 'audio' || i.type === 'gif') {
        i.in = Number(i.in) || 0;
        i.speed = Number(i.speed) > 0 ? Number(i.speed) : 1;
        i.volume = i.volume ?? 1;
        i.fadeIn = i.fadeIn || 0;
        i.fadeOut = i.fadeOut || 0;
      }
      if (VISUAL.includes(i.type)) {
        const base = baseVisual();
        i.transform = { ...base.transform, ...(i.transform || {}) };
        i.color = { ...base.color, ...(i.color || {}) };
        i.filter = i.filter && i.filter.name ? i.filter : base.filter;
        i.effects = Array.isArray(i.effects) ? i.effects.filter((fx) => fx && fx.type) : [];
        const a = i.anim || {};
        i.anim = { in: { ...base.anim.in, ...(a.in || {}) }, out: { ...base.anim.out, ...(a.out || {}) }, loop: { ...base.anim.loop, ...(a.loop || {}) } };
        if (i.transitionIn === undefined) i.transitionIn = null;
      }
      return i;
    });
  return { ...p, tracks, items, version: PROJECT_VERSION };
}

// ---- Ayrı kaydedilmiş ses akışları (oyun / Discord / mikrofon / masaüstü) ----
// Kayıt başlıkları: "Karışık", "Oyun", "Discord", "Mikrofon", "Masaüstü", "Sistem" ya da uygulama adı.
export function audioSourceKind(title = '') {
  const t = String(title).toLocaleLowerCase('tr');
  if (!t) return 'other';
  if (/^(karışık|karisik|mix|mixed|master)$/.test(t)) return 'mix';
  if (t.includes('mikrofon') || t.includes('microphone') || t === 'mic') return 'mic';
  if (t.includes('discord')) return 'discord';
  if (t.includes('masaüstü') || t.includes('desktop')) return 'desktop';
  if (t.includes('sistem') || t.includes('system')) return 'system';
  if (t.startsWith('oyun') || t.includes('game')) return 'game';
  return 'app';
}

export const AUDIO_SOURCE_LABEL = { mix: 'Karışık', mic: 'Mikrofon', discord: 'Discord', desktop: 'Masaüstü', system: 'Sistem', game: 'Oyun', app: 'Uygulama', other: 'Ses' };

// Editöre eklenince ayrı izlere açılacak akışlar. Tek akışlı dosyada boş döner (video kendi sesini taşır).
// Kayıt düzeni: 0 = karışık, 1.. = kaynaklar. Başlıksız çok izli dosyalarda (OBS) hepsi açılır.
export function splittableStreams(media) {
  const list = media?.audioStreams || [];
  if (list.length < 2) return [];
  // Adlandırılmış karışık iz atlanır. Hiçbir iz adlandırılmamışsa (eski MP4 kayıtlar, OBS) ilk iz
  // genelde karışımdır: "Karışık" olarak açılır ama sessiz gelir (iki kez duyulmasın, istenirse açılır).
  const untitled = list.every((s) => !s.title);
  return list
    .filter((s) => audioSourceKind(s.title) !== 'mix')
    .map((s) => {
      const mix = untitled && s.index === 0;
      const kind = mix ? 'mix' : audioSourceKind(s.title);
      const label = mix ? 'Karışık' : s.title ? (kind === 'app' || kind === 'other' ? s.title : AUDIO_SOURCE_LABEL[kind]) : `Ses ${s.index + 1}`;
      return { index: s.index, kind, label, mutedByDefault: mix };
    });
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
