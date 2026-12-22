import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { releaseWhenIdle } from './idle';

// Dinleyiciyi bırakan işlevi hemen döner. `listen` sonucunu beklemeden bırakılırsa da dinleyici geride kalmaz.
export function onEvent(name, handler) {
  const off = listen(name, handler);
  return () => { off.then((stop) => stop()).catch(() => {}); };
}

const inApp = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
let shown = true;
const watchers = new Set();
const setShown = (next) => {
  if (next === shown) return;
  shown = next;
  watchers.forEach((fn) => fn(next));
};

// Uygulama tepsideyken ya da küçültülmüşken document.hidden değişmiyor; pencere durumunu Rust bildirir.
if (inApp) {
  const { label } = getCurrentWindow();
  listen('window-shown', (e) => { if (e.payload?.label === label) setShown(!!e.payload.shown); }).catch(() => {});
  // Simge durumunda başlatıldıysa olay bu dinleyiciden önce yollanmıştır.
  if (label === 'main') getCurrentWindow().isVisible().then((v) => { if (!v) setShown(false); }).catch(() => {});
}

export const isShown = () => shown && !document.hidden;

// Pencere görünürlüğü değişince çağrılır; dinlemeyi bırakan işlevi döner.
export function onShown(fn) {
  const run = () => fn(isShown());
  watchers.add(run);
  document.addEventListener('visibilitychange', run);
  return () => { watchers.delete(run); document.removeEventListener('visibilitychange', run); };
}

// Pencere `ms` boyunca gizli kalırsa kapatılır; hemen önce `before` çağrılır.
export function closeWhenHidden(ms, before) {
  if (!inApp) return () => {};
  return releaseWhenIdle({
    ms,
    isShown,
    onShown,
    release: () => {
      before?.();
      invoke('release_window').catch(() => {});
    },
  });
}

// Pencere görünürken `ms` aralıkla yoklar; gizliyken durur, yeniden görününce hemen bir kez çalışır.
export function pollShown(fn, ms) {
  const timer = setInterval(() => { if (isShown()) fn(); }, ms);
  const stop = onShown((now) => { if (now) fn(); });
  return () => { clearInterval(timer); stop(); };
}
