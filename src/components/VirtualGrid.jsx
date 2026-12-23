import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { gridMove } from '../lib/keys';
import { visibleRows } from '../lib/library';

/**
 * Uzun ızgara ya da liste: yalnızca görünen satırları çizer, kaydıran öğe sayfanın `<main>` öğesidir.
 * Ok tuşları odağı komşu öğenin `data-open` düğmesine taşır.
 * Öğelerin hepsi aynı yükseklikte olmalı; yükseklik ilk öğeden ölçülür. `minWidth` verilmezse tek sütun.
 */
export default function VirtualGrid({ items, minWidth = 0, gapX = 0, gapY = 0, children }) {
  const box = useRef(null);
  const [view, setView] = useState({ cols: 1, rowHeight: 0, first: 0, last: 12 });
  const now = useRef(view);
  const rows = Math.ceil(items.length / view.cols);
  const first = Math.min(view.first, Math.max(0, rows - 1));
  const last = Math.min(view.last, rows);

  const measure = useCallback(() => {
    const el = box.current;
    const scroller = el?.closest('main');
    const card = el?.firstElementChild?.getBoundingClientRect().height;
    if (!scroller || !card) return;
    const cols = minWidth ? Math.max(1, Math.floor((el.clientWidth + gapX) / (minWidth + gapX))) : 1;
    const was = now.current;
    // Yarım pikselden küçük fark yok sayılır: binlerce satırda birikip listeyi kaydırır.
    const rowHeight = Math.abs(card + gapY - was.rowHeight) > 0.5 ? card + gapY : was.rowHeight;
    const [from, to] = visibleRows({
      top: scroller.getBoundingClientRect().top - el.getBoundingClientRect().top,
      height: scroller.clientHeight,
      rowHeight,
      rows: Math.ceil(items.length / cols),
      extra: 3,
    });
    // Aynı değerle setState de yeniden çizdirir; her çizim yeniden ölçtüğü için sonsuz döngü olur.
    if (was.cols === cols && was.rowHeight === rowHeight && was.first === from && was.last === to) return;
    now.current = { cols, rowHeight, first: from, last: to };
    setView(now.current);
  }, [items.length, minWidth, gapX, gapY]);

  // Üstteki şeritler açılıp kapanınca listenin yeri değişir; bu yüzden her çizimden sonra ölçülür.
  useLayoutEffect(measure);
  useEffect(() => {
    const scroller = box.current.closest('main');
    const resize = new ResizeObserver(measure);
    resize.observe(box.current);
    if (scroller) resize.observe(scroller);
    scroller?.addEventListener('scroll', measure, { passive: true });
    return () => {
      resize.disconnect();
      scroller?.removeEventListener('scroll', measure);
    };
  }, [measure]);

  const onKeyDown = (e) => {
    if (e.target.dataset.open === undefined) return;
    const skipped = first * view.cols;
    const cells = [...box.current.children];
    const to = gridMove(e.key, skipped + cells.findIndex((el) => el.contains(e.target)), view.cols, items.length);
    if (to === null) return;
    e.preventDefault();
    cells[to - skipped]?.querySelector('[data-open]')?.focus();
  };

  return (
    <div
      ref={box}
      onKeyDown={onKeyDown}
      className="grid"
      style={{
        gridTemplateColumns: `repeat(${view.cols}, minmax(0, 1fr))`,
        columnGap: gapX,
        rowGap: gapY,
        paddingTop: first * view.rowHeight,
        paddingBottom: (rows - last) * view.rowHeight,
        overflowAnchor: 'none',
      }}
    >
      {items.slice(first * view.cols, last * view.cols).map(children)}
    </div>
  );
}
