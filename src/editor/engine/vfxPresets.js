// FAZ D4: hazır VFX kombinasyonları. Her biri tek bir VFX katmanına (ya da seçili öğeye)
// birden çok efekt olarak eklenir; kullanıcı kendi kombinasyonunu da kaydedebilir.
import { EFFECT_MAP, defaultParams } from './effects';

let n = 0;
const fxUid = () => `fx${Date.now().toString(36)}${(n++).toString(36)}`;

export const VFX_PRESETS = [
  {
    id: 'killHit', name: 'Kill vuruşu', duration: 0.8,
    effects: [
      ['zoom', { amount: 1.22, easeIn: 0.06, easeOut: 0.5 }],
      ['hitFlash', { amount: 0.9, decay: 0.16, radial: 0.3 }],
      ['shake', { intensity: 0.45, speed: 26, rotation: 0.3 }],
      ['punch', { amount: 0.5, saturation: 0.4, decay: 0.4 }],
    ],
  },
  {
    id: 'slowMo', name: 'Ağır çekim an', duration: 2, fxFadeIn: 0.25, fxFadeOut: 0.35,
    effects: [['motionBlur', { vx: 18, vy: 0, samples: 12 }], ['vignette', { amount: 0.55, radius: 0.4 }], ['punch', { amount: 0.25, saturation: -0.2, decay: 2 }]],
  },
  {
    id: 'glitchCut', name: 'Glitch geçiş', duration: 0.6,
    effects: [['glitch', { amount: 0.75, slices: 26, color: 1.6, speed: 2 }], ['rgbSplit', { amount: 12 }], ['noise', { amount: 0.2 }]],
  },
  {
    id: 'vhs', name: 'Retro VHS', duration: 4,
    effects: [['crt', { curvature: 1.5, lineWidth: 2, lineContrast: 0.25, noise: 0.18, vignette: 0.45 }], ['rgbSplit', { amount: 3 }], ['scanlines', { spacing: 3, alpha: 0.25 }]],
    filter: 'faded', filterIntensity: 0.6,
  },
  {
    id: 'rec', name: 'Kamera kaydı (REC)', duration: 4,
    effects: [['vignette', { amount: 0.5, radius: 0.45 }], ['noise', { amount: 0.12 }], ['scanlines', { spacing: 4, alpha: 0.12 }]],
    text: {
      content: '● REC', preset: 'bold',
      style: { color: '#ff3b30', size: 56, font: 'Consolas', weight: 700 },
      transform: { x: 0.1, y: 0.09 },
    },
  },
  {
    id: 'cinematic', name: 'Sinematik', duration: 4, fxFadeIn: 0.4,
    effects: [['letterbox', { ratio: 2.35 }], ['vignette', { amount: 0.35, radius: 0.5 }]],
    filter: 'orangeteal', filterIntensity: 0.8,
  },
  {
    id: 'impact', name: 'Darbe (ekran kırılması)', duration: 1.2,
    effects: [['glassCrack', { amount: 0.85, grow: 0.08 }], ['shake', { intensity: 0.35, speed: 30 }], ['hitFlash', { amount: 0.6, decay: 0.12 }]],
  },
  {
    id: 'hype', name: 'Coşku (ritim)', duration: 4,
    effects: [['rgbPulse', { amount: 16, bpm: 120 }], ['speedLines', { amount: 0.35, inner: 0.4 }], ['lightLeak', { amount: 0.35 }]],
  },
];

// Hazır ya da kullanıcı kombinasyonundan katmana eklenecek efekt nesneleri
export function presetEffects(preset) {
  return (preset.effects || [])
    .map((e) => (Array.isArray(e) ? { type: e[0], params: e[1] } : e))
    .filter((e) => EFFECT_MAP[e.type])
    .map((e) => ({ uid: fxUid(), type: e.type, params: { ...defaultParams(EFFECT_MAP[e.type]), ...(e.params || {}) }, enabled: e.enabled !== false }));
}

// Bir öğenin efektlerinden kullanıcı kombinasyonu üret
export function presetFromItem(item, name) {
  return {
    id: `user-${Date.now().toString(36)}`,
    name: name || item.name || 'Kombinasyonum',
    duration: item.duration,
    user: true,
    effects: (item.effects || []).map((e) => ({ type: e.type, params: e.params, enabled: e.enabled !== false })),
    ...(item.filter?.name && item.filter.name !== 'normal' ? { filter: item.filter.name, filterIntensity: item.filter.intensity } : {}),
    ...(item.fxFadeIn ? { fxFadeIn: item.fxFadeIn } : {}),
    ...(item.fxFadeOut ? { fxFadeOut: item.fxFadeOut } : {}),
  };
}
