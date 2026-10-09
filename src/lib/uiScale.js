import { call, isDesktop } from './desktop';

// Arayüz ölçeği: Rust tarafı webview yakınlaştırmasını uygular ve ayarlara kaydeder.
export const STEPS = [0.8, 0.9, 1, 1.1, 1.15, 1.25, 1.35, 1.5, 1.65, 1.75];
export const PRESETS = [[1, 'Küçük'], [1.15, 'Orta'], [1.3, 'Büyük'], [1.5, 'Çok büyük']];

let current = 1.15;

export async function loadScale() {
  try {
    const snap = await call('snapshot');
    current = Number(snap?.settings?.uiScale) || 1.15;
  } catch {
    /* tarayıcı önizlemesi */
  }
  return current;
}

export async function setScale(value) {
  const next = Math.min(1.75, Math.max(0.8, Math.round(Number(value) * 20) / 20));
  current = next;
  window.dispatchEvent(new CustomEvent('ui-scale', { detail: next }));
  try {
    current = await call('set_ui_scale', { scale: next });
  } catch {
    /* tarayıcı önizlemesi */
  }
  return current;
}

export const DEFAULT_SCALE = 1.15;

function step(direction) {
  if (direction === 0) return setScale(DEFAULT_SCALE);
  const target = direction > 0
    ? STEPS.find((s) => s > current + 0.001) ?? STEPS[STEPS.length - 1]
    : [...STEPS].reverse().find((s) => s < current - 0.001) ?? STEPS[0];
  return setScale(target);
}

/** Ctrl + / Ctrl − / Ctrl 0 kısayolları. Kaldırma fonksiyonu döner. */
export function installZoomKeys() {
  if (!isDesktop()) return () => {};
  loadScale();
  const onKey = (e) => {
    if (!e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
      e.preventDefault();
      step(1);
    } else if (e.key === '-' || e.code === 'NumpadSubtract') {
      e.preventDefault();
      step(-1);
    } else if (e.key === '0' || e.code === 'Numpad0') {
      e.preventDefault();
      step(0);
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}
