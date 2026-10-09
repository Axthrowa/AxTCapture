// Şablonlar: tek tıkla efekt + ses + metin + hız kombinasyonları.
// Hazır şablonlar build(ctx) ile "plan" üretir; kullanıcı şablonları kaydedilmiş öğelerdir.
// Plan: { items: [öğe], slowmo?: { id, at, len, speed }, freeze?: { id, at, seconds }, sfx: [{ id, at }], aspect? }
import { adjustmentItem, textItem, uid, itemEnd } from './model';
import { EFFECT_MAP, defaultParams } from './engine/effects';

const fx = (type, params = {}) => ({ uid: uid('fx'), type, params: { ...defaultParams(EFFECT_MAP[type]), ...params }, enabled: true });

function adj(t, duration, effects, extra = {}) {
  const a = adjustmentItem(null, Math.max(0, t), duration);
  a.effects = effects;
  a.name = extra.name || 'Şablon VFX';
  if (extra.filter) a.filter = { name: extra.filter, intensity: extra.intensity ?? 1 };
  if (extra.anim) a.anim = { ...a.anim, ...extra.anim };
  if (extra.keyframes) a.keyframes = extra.keyframes;
  a.fromTemplate = true;
  return a;
}

function text(t, duration, preset, content, opts = {}) {
  const it = textItem(null, Math.max(0, t), preset, !!opts.animated, duration);
  it.text = { ...it.text, content, ...(opts.style || {}) };
  it.name = content;
  it.transform = { ...it.transform, ...(opts.transform || {}) };
  if (opts.anim) it.anim = { ...it.anim, ...opts.anim };
  it.fromTemplate = true;
  return it;
}

export const BUILTIN_TEMPLATES = [
  {
    id: 'punchZoom',
    name: 'Bum! zoom',
    desc: 'Ani yakınlaşma, sarsıntı ve bas patlaması',
    tags: ['meme', 'vuruş'],
    build: ({ t }) => ({
      items: [adj(t, 0.8, [fx('zoom', { amount: 1.6, easeIn: 0.04, easeOut: 0.3 }), fx('shake', { intensity: 0.5, speed: 24 })], { name: 'Bum zoom' })],
      sfx: [{ id: 'boom', at: t }],
    }),
  },
  {
    id: 'slowmoHit',
    name: 'Ağır çekim vuruş',
    desc: 'Seçili klipte anı yavaşlatır, yakınlaştırır ve vuuş sesi ekler',
    needsVideo: true,
    tags: ['vuruş', 'hız'],
    build: ({ t, video }) => {
      const at = Math.max(video.start, t - 0.25);
      const len = Math.min(0.9, itemEnd(video) - at - 0.05);
      const speed = 0.35;
      const slowDur = len / speed;
      return {
        slowmo: { id: video.id, at, len, speed },
        items: [adj(at, slowDur, [fx('zoom', { amount: 1.18, easeIn: 0.25, easeOut: 0.3 }), fx('vignette', { amount: 0.6 })], { name: 'Ağır çekim', filter: 'dramatic', intensity: 0.6 })],
        sfx: [{ id: 'whoosh', at: Math.max(0, at - 0.1) }, { id: 'impact', at: at + slowDur * 0.4 }],
      };
    },
  },
  {
    id: 'freezeMeme',
    name: 'Dondur + şaşkınlık',
    desc: 'Kareyi dondurur, "??!" yazısı ve plak cızırtısı',
    needsVideo: true,
    tags: ['meme'],
    build: ({ t, video }) => ({
      freeze: { id: video.id, at: t, seconds: 1.6 },
      items: [
        adj(t, 1.6, [fx('zoom', { amount: 1.3, easeIn: 0.1, easeOut: 0 }), fx('duotone', { a: '#14002e', b: '#ffe14d' })], { name: 'Dondur VFX' }),
        text(t + 0.1, 1.5, 'meme', '??!', { transform: { y: 0.3, scale: 1.4 }, anim: { in: { type: 'pop', duration: 0.4 }, loop: { type: 'shake', speed: 0.6 } } }),
      ],
      sfx: [{ id: 'scratch', at: t }],
    }),
  },
  {
    id: 'glitchHit',
    name: 'Glitch vuruşu',
    desc: 'Kısa glitch + RGB ayrışma ve glitch sesi',
    tags: ['geçiş'],
    build: ({ t }) => ({
      items: [adj(t, 0.6, [fx('glitch', { amount: 0.8, slices: 30 }), fx('rgbSplit', { amount: 10 })], { name: 'Glitch' })],
      sfx: [{ id: 'glitch', at: t }],
    }),
  },
  {
    id: 'killHighlight',
    name: 'Öldürme vurgusu',
    desc: 'Yakınlaşma, parlama ve "ÖLDÜRME!" yazısı',
    tags: ['vuruş'],
    build: ({ t }) => ({
      items: [
        adj(t, 1.4, [fx('zoom', { amount: 1.25, easeIn: 0.1, easeOut: 0.35 }), fx('bloom', { strength: 0.5 })], { name: 'Vurgu' }),
        text(t, 1.4, 'clipped', 'ÖLDÜRME!', { transform: { y: 0.78 }, anim: { in: { type: 'slideUp1', duration: 0.25 }, out: { type: 'fadeIn', duration: 0.3 } } }),
      ],
      sfx: [{ id: 'ding', at: t }],
    }),
  },
  {
    id: 'sadEnd',
    name: 'Hüzünlü son',
    desc: 'Siyah-beyaz, vinyet, yavaş yakınlaşma ve hüzünlü trombon',
    tags: ['meme', 'son'],
    build: ({ t }) => ({
      items: [
        adj(t, 3, [fx('vignette', { amount: 0.85 })], {
          name: 'Hüzünlü son',
          filter: 'grayscale',
          keyframes: { scale: [{ t: 0, v: 1, ease: 'ease' }, { t: 3, v: 1.2, ease: 'ease' }] },
          anim: { in: { type: 'fadeIn', duration: 0.4 } },
        }),
        text(t + 0.6, 2.4, 'subtitle', 'oyun bitti...', { transform: { y: 0.82 }, anim: { in: { type: 'fadeIn', duration: 0.5 } } }),
      ],
      sfx: [{ id: 'sadTrombone', at: t + 0.2 }],
    }),
  },
  {
    id: 'victory',
    name: 'Zafer anı',
    desc: 'Parlama, ışık çakması ve alkış',
    tags: ['son'],
    build: ({ t }) => ({
      items: [
        adj(t, 2.2, [fx('bloom', { strength: 0.8 }), fx('godray', { gain: 0.45 })], { name: 'Zafer', filter: 'vibrant', intensity: 0.7 }),
        text(t + 0.1, 2.1, 'letterPop', 'ZAFER!', { animated: true, transform: { y: 0.42, scale: 1.3 }, style: { gradient: ['#ffd400', '#ff7a00'] } }),
      ],
      sfx: [{ id: 'victory', at: t }, { id: 'applause', at: t + 0.4 }],
    }),
  },
  {
    id: 'suspense',
    name: 'Gerilim',
    desc: 'Yavaş yakınlaşma, karanlık kenarlar ve kalp atışı',
    tags: ['gerilim'],
    build: ({ t }) => ({
      items: [adj(t, 2.5, [fx('vignette', { amount: 0.9, radius: 0.25 })], {
        name: 'Gerilim',
        filter: 'dramatic',
        keyframes: { scale: [{ t: 0, v: 1, ease: 'easeIn' }, { t: 2.5, v: 1.25, ease: 'easeIn' }] },
        anim: { in: { type: 'fadeIn', duration: 0.5 } },
      })],
      sfx: [{ id: 'heartbeat', at: t }, { id: 'heartbeat', at: t + 1.2 }],
    }),
  },
  {
    id: 'retroVhs',
    name: 'Retro VHS',
    desc: 'CRT, tarama çizgileri ve eski renkler (seçili klip boyunca)',
    tags: ['stil'],
    build: ({ t, video }) => {
      const start = video ? video.start : t;
      const dur = video ? video.duration : 4;
      return { items: [adj(start, dur, [fx('crt', { curvature: 2.5 }), fx('scanlines'), fx('noise', { amount: 0.15 })], { name: 'Retro VHS', filter: 'vintage' })], sfx: [] };
    },
  },
  {
    id: 'flashCut',
    name: 'Flaş kesme',
    desc: 'Beyaz flaş ve deklanşör sesi',
    tags: ['geçiş'],
    build: ({ t }) => ({
      items: [adj(t, 0.3, [fx('strobe', { rate: 3, amount: 1 })], { name: 'Flaş', anim: { out: { type: 'fadeIn', duration: 0.25 } } })],
      sfx: [{ id: 'shutter', at: t }],
    }),
  },
  {
    id: 'bassDropZoom',
    name: 'Bas düşüşü',
    desc: 'Yükselen gerilim → ani zoom + sarsıntı',
    tags: ['müzik'],
    build: ({ t }) => ({
      items: [
        adj(t, 1.8, [fx('zoom', { amount: 1.12, easeIn: 1.6, easeOut: 0 })], { name: 'Gerilim zoom' }),
        adj(t + 1.8, 0.9, [fx('zoom', { amount: 1.5, easeIn: 0.03, easeOut: 0.4 }), fx('shake', { intensity: 0.7 }), fx('rgbSplit', { amount: 8 })], { name: 'Drop' }),
      ],
      sfx: [{ id: 'riser', at: t - 0.6 }, { id: 'bassDrop', at: t + 1.8 }],
    }),
  },
  {
    id: 'cinematic',
    name: 'Sinematik',
    desc: 'Sinema şeritleri, dramatik renk ve yavaş yakınlaşma (seçili klip boyunca)',
    tags: ['stil'],
    build: ({ t, video }) => {
      const start = video ? video.start : t;
      const dur = video ? video.duration : 4;
      return {
        items: [adj(start, dur, [fx('vignette', { amount: 0.5 }), fx('letterbox')], {
          name: 'Sinematik',
          filter: 'orangeteal',
          intensity: 0.8,
          keyframes: { scale: [{ t: 0, v: 1, ease: 'linear' }, { t: dur, v: 1.08, ease: 'linear' }] },
        })],
        sfx: [],
      };
    },
  },
];

// Seçili öğelerden kullanıcı şablonu (göreli zamanlarla)
export function templateFromItems(name, items) {
  if (!items.length) return null;
  const t0 = Math.min(...items.map((i) => i.start));
  return {
    id: uid('tpl'),
    name,
    user: true,
    createdAt: new Date().toISOString(),
    items: items.map((i) => {
      const c = structuredClone(i);
      c.start -= t0;
      delete c.trackId;
      if (c.media) delete c.media.url;
      return c;
    }),
  };
}

// Kullanıcı şablonunu t anına yerleştirilecek öğelere çevirir
export function instantiateUserTemplate(tpl, t) {
  return tpl.items.map((i) => ({
    ...structuredClone(i),
    id: uid(),
    start: t + i.start,
    effects: (i.effects || []).map((e) => ({ ...e, uid: uid('fx') })),
  }));
}
