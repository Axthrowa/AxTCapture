// Kütüphane listesinin saf hesapları. Sınama: npm test

// Süzgeçteki olay türleri. Ace, clutch ve headshot da birer öldürmedir.
export const KINDS = [['kill', 'Öldürme'], ['death', 'Ölüm'], ['assist', 'Asist'], ['knock', 'Yere yıkma'], ['goal', 'Gol'], ['win', 'Galibiyet']];
const KNOWN = new Set(KINDS.map(([kind]) => kind));
const SAME = { ace: 'kill', clutch: 'kill', headshot: 'kill' };

export function clipKinds(clip) {
  const all = [clip.eventType, ...(clip.markers || []).map((m) => m.kind)];
  return new Set(all.map((kind) => SAME[kind] || kind).filter((kind) => KNOWN.has(kind)));
}

// [değer, klip sayısı] çiftleri, çoktan aza.
export function tally(clips, pick) {
  const counts = new Map();
  for (const clip of clips) for (const value of pick(clip)) if (value) counts.set(value, (counts.get(value) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

// Ekranda görünen satır aralığı [ilk, son). `top`: listenin başından ekranın üst kenarına uzaklık.
export function visibleRows({ top, height, rowHeight, rows, extra }) {
  const clamp = (n, min) => Math.max(min, Math.min(rows, n));
  const first = Math.min(clamp(Math.floor(top / rowHeight) - extra, 0), Math.max(0, rows - 1));
  return [first, clamp(Math.ceil((top + height) / rowHeight) + extra, first + 1)];
}
