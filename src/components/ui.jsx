// Ortak yapı taşları. Yeni ekranlar düğme, anahtar, satır, diyalog ve bildirimi buradan alır.
import React, { createContext, useContext, useEffect, useRef } from 'react';
import { X } from 'lucide-react';

/** Ayarların Basit görünümü: başlığı verilen satırın saklanıp saklanmayacağını söyler. */
export const RowFilter = createContext(null);

/** Satırdaki adsız denetimler ekran okuyucuya satırın başlığıyla tanıtılır. */
const RowTitle = createContext(undefined);

export function Row({ title, text, children }) {
  if (useContext(RowFilter)?.(title)) return null;
  const name = typeof title === 'string' ? title : undefined;
  return (
    <div data-row role="group" aria-label={name} className="flex items-start justify-between gap-6 border-b border-gray-800 py-4">
      <div className="min-w-0">
        <div className="text-sm font-semibold text-white">{title}</div>
        {text && <p className="mt-1 max-w-xl text-xs leading-relaxed text-gray-400">{text}</p>}
      </div>
      <div className="shrink-0"><RowTitle.Provider value={name}>{children}</RowTitle.Provider></div>
    </div>
  );
}

export function Button({ tone = 'default', children, ...rest }) {
  const look = tone === 'primary' ? 'bg-brand-600 text-on-brand hover:bg-brand-500' : 'bg-gray-800 text-white hover:bg-gray-700';
  return (
    <button {...rest} className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50 ${look}`}>
      {children}
    </button>
  );
}

export function Toggle({ checked, onChange, disabled, label }) {
  const on = !!checked;
  const row = useContext(RowTitle);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label || row}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onChange(!on); }}
      className={`relative inline-block h-5 w-9 shrink-0 rounded-full align-middle transition disabled:opacity-40 ${on ? 'bg-brand-400' : 'bg-white/15 hover:bg-white/20'}`}
    >
      <span className={`absolute top-0.5 h-4 w-4 rounded-full transition-all ${on ? 'left-[18px] bg-on-brand' : 'left-0.5 bg-white/75'}`} />
    </button>
  );
}

/** Seçenekler: [değer, etiket] ya da { value, label }. */
export function Choice({ value, onChange, options, className = '', label }) {
  const row = useContext(RowTitle);
  return (
    <select
      aria-label={label || row}
      value={String(value ?? '')}
      onChange={(e) => onChange(e.target.value)}
      className={`max-w-[320px] rounded-lg border border-gray-700 bg-gray-950 px-3 py-2 text-xs font-medium text-white outline-none focus:border-brand-400/60 ${className}`}
    >
      {options.map((o) => (Array.isArray(o) ? o : [o.value, o.label])).map(([v, label]) => <option key={String(v)} value={String(v)}>{label}</option>)}
    </select>
  );
}

export function Slider({ value, onChange, min = 0, max = 200, suffix = '%', width = 'w-40', label }) {
  const row = useContext(RowTitle);
  return (
    <div className="flex items-center gap-3">
      <input type="range" aria-label={label || row} min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className={`${width} accent-brand-500`} />
      <span className="w-14 text-right font-mono text-xs text-brand-300">{value}{suffix}</span>
    </div>
  );
}

/** Klavye odağını açık pencerenin içinde tutar, kapanınca eski yerine döndürür. `box`: role="dialog" olan öğe. */
export function useFocusTrap(box) {
  useEffect(() => {
    const before = document.activeElement;
    if (!box.current.contains(before)) box.current.focus();
    const onKey = (e) => {
      if (e.key !== 'Tab' || !onTop(box.current)) return;
      const items = [...box.current.querySelectorAll('button, input, select, textarea, a[href], [tabindex="0"]')].filter((el) => !el.disabled && el.getClientRects().length);
      const inside = items.includes(document.activeElement);
      const edge = e.shiftKey ? items[0] : items[items.length - 1];
      if (inside && document.activeElement !== edge) return;
      e.preventDefault();
      (e.shiftKey ? items[items.length - 1] : items[0])?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      before?.focus?.();
    };
  }, []);
}

const onTop = (box) => [...document.querySelectorAll('[role="dialog"]')].pop() === box;

/** Ortadaki pencere. `onClose` verilmezse kapatılamaz (süren iş). Klavye odağı pencerenin içinde kalır, kapanınca geri döner. */
export function Dialog({ title, icon: Icon, subtitle, onClose, backdropClose = true, className = 'w-[480px]', children }) {
  const box = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useFocusTrap(box);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || !onTop(box.current)) return;
      e.stopPropagation();
      close.current?.();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4" onPointerDown={(e) => backdropClose && e.target === e.currentTarget && onClose?.()}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`max-h-[92vh] max-w-full overflow-y-auto rounded-2xl bg-gray-900 p-5 text-white shadow-2xl outline-none ring-1 ring-white/10 ${className}`}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[15px] font-bold">{Icon && <Icon className="h-4 w-4 text-brand-400" />} {title}</div>
            {subtitle && <div className="mt-1 text-[12px] text-white/55">{subtitle}</div>}
          </div>
          {onClose && <button onClick={onClose} aria-label="Kapat" className="text-white/50 hover:text-white"><X className="h-4 w-4" /></button>}
        </div>
        {children}
      </div>
    </div>
  );
}

/** Sağ altta kısa bildirim; açık diyaloğun da üstünde görünür. */
export function Toast({ children }) {
  return (
    <div role="status">
      {children && (
        <div className="fixed bottom-10 right-6 z-[300] flex items-center gap-2 rounded-xl bg-[#1c1c1f] px-4 py-3 text-xs font-semibold text-white shadow-2xl ring-1 ring-white/10">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
          <span>{children}</span>
        </div>
      )}
    </div>
  );
}
