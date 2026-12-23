// Klavyeyle gezinmenin saf hesapları. Sınama: npm test

/** Izgarada ok tuşuyla gidilecek sıra; gidilecek yer yoksa null. */
export function gridMove(key, index, cols, count) {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[key];
  if (!step) return null;
  const lastRow = Math.floor(index / cols) === Math.floor((count - 1) / cols);
  const to = key === 'ArrowDown' && !lastRow ? Math.min(index + step, count - 1) : index + step;
  return to < 0 || to >= count ? null : to;
}

/** Kaydırıcıda tuşla gelinen değer; kaydırıcı tuşu değilse null. */
export function slideKey(key, value, { min, max, step, page }) {
  const next = { ArrowLeft: value - step, ArrowDown: value - step, ArrowRight: value + step, ArrowUp: value + step, PageDown: value - page, PageUp: value + page, Home: min, End: max }[key];
  return next === undefined ? null : Math.min(max, Math.max(min, next));
}
