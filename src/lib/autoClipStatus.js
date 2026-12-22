// Otomatik klip ekranındaki durum rozetleri; değerler auto_status.rs ve engine/mod.rs'den gelir.
const OK = 'text-lime-300';
const WAIT = 'text-gray-400';
const FIX = 'text-amber-300';
const BAD = 'text-red-300';

export const STATE = {
  working: { label: 'çalışıyor', cls: OK },
  ready: { label: 'hazır', cls: WAIT },
  missing: { label: 'kurulum eksik', cls: FIX },
  untaught: { label: 'öğretilmedi', cls: FIX },
  silent: { label: 'olay gelmiyor', cls: BAD },
  absent: { label: 'yüklü değil', cls: WAIT },
  off: { label: 'kapalı', cls: WAIT },
};

export const RESULT = {
  saving: { label: 'kaydediliyor', cls: WAIT },
  clip: { label: 'klip', cls: OK },
  match: { label: 'maç sonunda', cls: OK },
  marked: { label: 'işaret', cls: WAIT },
  skipped: { label: 'atlandı', cls: FIX },
  failed: { label: 'kaydedilemedi', cls: BAD },
};

/** Eksiği gideren tek düğme: 'install' | 'teach' | 'name' ya da yok. */
export function actionFor(setup, state) {
  if (state === 'untaught') return 'teach';
  if (state !== 'missing') return null;
  return setup === 'warthunder' ? 'name' : 'install';
}
