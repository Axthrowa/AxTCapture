import React, { useEffect, useRef, useState } from 'react';

export const ACCENT = '#c6f432';

export function Section({ title, children, right, className = '' }) {
  return (
    <div className={`rounded-lg bg-white/[0.035] p-3 space-y-3 ${className}`}>
      {(title || right) && (
        <div className="flex items-center justify-between">
          <div className="text-[11px] font-semibold text-white/70">{title}</div>
          {right}
        </div>
      )}
      {children}
    </div>
  );
}

export function NumberBox({ value, onChange, step = 0.01, min, max, width = 'w-14' }) {
  const [text, setText] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(formatNum(value, step));
  }, [value, step]);
  const commit = () => {
    const n = parseFloat(String(text).replace(',', '.'));
    if (Number.isFinite(n)) onChange(clamp(n, min, max));
    else setText(formatNum(value, step));
  };
  return (
    <input
      value={text}
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; commit(); }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); e.stopPropagation(); }}
      onChange={(e) => setText(e.target.value)}
      className={`${width} h-8 rounded-md bg-black/40 border border-white/10 px-2 text-[12px] text-white outline-none focus:border-white/30`}
    />
  );
}

function clamp(v, min, max) {
  if (min != null && v < min) return min;
  if (max != null && v > max) return max;
  return v;
}

function formatNum(v, step) {
  if (!Number.isFinite(Number(v))) return '';
  const dec = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
  return String(Number(Number(v).toFixed(dec)));
}

export function Slider({ label, value, min = 0, max = 1, step = 0.01, onChange, onCommit, suffix, def }) {
  const clampPct = (v) => Math.max(0, Math.min(100, ((Number(v) - min) / (max - min)) * 100));
  const pct = clampPct(value);
  // Sıfırı aralığın içinde olan (ör. -1…1) kaydırıcılar dolguyu sıfırdan başlatır
  const origin = min < 0 && max > 0 ? clampPct(0) : 0;
  const from = Math.min(origin, pct);
  const to = Math.max(origin, pct);
  return (
    <div className="space-y-1">
      {label && (
        <div className="flex items-center justify-between text-[11px] text-white/60">
          <span>{label}</span>
          {def != null && Math.abs(value - def) > 1e-6 && (
            <button className="text-white/30 hover:text-white/70 text-[10px]" onClick={() => onChange(def)}>sıfırla</button>
          )}
        </div>
      )}
      <div className="flex items-center gap-2">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          onMouseUp={onCommit}
          onKeyDown={(e) => e.stopPropagation()}
          className="axt-range flex-1"
          style={{ '--from': `${from}%`, '--pct': `${to}%` }}
        />
        <NumberBox value={value} onChange={onChange} step={step} min={min} max={max} />
        {suffix && <span className="text-[10px] text-white/40 w-4">{suffix}</span>}
      </div>
    </div>
  );
}

export function Toggle({ label, value, onChange }) {
  return (
    <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
      {label && <span className="text-[11px] text-white/60">{label}</span>}
      <button
        type="button"
        onClick={() => onChange(!value)}
        role="switch"
        aria-checked={!!value}
        className={`w-9 h-5 shrink-0 rounded-full relative transition ${value ? 'bg-[#c6f432]' : 'bg-white/15'}`}
      >
        <span className={`absolute top-0.5 w-4 h-4 rounded-full transition-all ${value ? 'left-[18px] bg-[#0b0b0d]' : 'left-0.5 bg-white/70'}`} />
      </button>
    </label>
  );
}

export function Select({ label, value, options, onChange }) {
  return (
    <div className="space-y-1">
      {label && <div className="text-[11px] text-white/60">{label}</div>}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full h-8 rounded-md bg-black/40 border border-white/10 px-2 text-[12px] text-white outline-none"
      >
        {options.map(([v, l]) => <option key={v} value={v} className="bg-[#1a1a1d]">{l}</option>)}
      </select>
    </div>
  );
}

export function ColorInput({ label, value, onChange }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] text-white/60">{label}</span>
      <div className="flex items-center gap-2">
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          className="w-20 h-7 rounded-md bg-black/40 border border-white/10 px-2 text-[11px] text-white font-mono outline-none"
        />
        <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} className="w-7 h-7 rounded bg-transparent cursor-pointer" />
      </div>
    </div>
  );
}

export function Segmented({ value, options, onChange, className = '' }) {
  return (
    <div className={`grid gap-1.5 ${className}`} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([v, l]) => (
        <button
          key={String(v)}
          onClick={() => onChange(v)}
          className={`h-8 rounded-md text-[12px] font-semibold border transition ${value === v ? 'bg-white text-black border-white' : 'bg-black/30 text-white/80 border-white/10 hover:border-white/30'}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function Tile({ label, image, active, onClick, onDoubleClick, children, draggable, onDragStart, badge, title, dim }) {
  return (
    <button
      title={title || label}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      draggable={draggable}
      onDragStart={onDragStart}
      className="group text-left min-w-0"
    >
      <div
        className={`relative aspect-[16/9] rounded-md overflow-hidden bg-[#0d0d0f] ring-2 transition ${active ? 'ring-[#c6f432]' : 'ring-transparent group-hover:ring-white/40'}`}
      >
        {image && <img src={image} alt="" className={`w-full h-full object-cover ${dim ? 'opacity-60' : ''}`} draggable={false} />}
        {children}
        {badge && (
          <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-red-500 text-[9px] font-bold text-white">{badge}</span>
        )}
      </div>
      <div className="mt-1 text-[11px] text-white/85 truncate">{label}</div>
    </button>
  );
}

export function IconButton({ icon: Icon, title, onClick, active, disabled, className = '' }) {
  return (
    <button
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={`w-8 h-8 rounded-md flex items-center justify-center transition disabled:opacity-30 ${active ? 'bg-white/15 text-white' : 'text-white/70 hover:text-white hover:bg-white/10'} ${className}`}
    >
      <Icon className="w-4 h-4" />
    </button>
  );
}

export function PanelHeader({ title, onClose, onBack }) {
  return (
    <div className="h-11 shrink-0 flex items-center justify-between px-3">
      <div className="flex items-center gap-2">
        {onBack && (
          <button onClick={onBack} className="text-white/60 hover:text-white text-[16px] leading-none">←</button>
        )}
        <div className="text-[13px] font-bold text-white">{title}</div>
      </div>
      {onClose && (
        <button onClick={onClose} className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-white/70 text-[11px] flex items-center justify-center">✕</button>
      )}
    </div>
  );
}

export function Empty({ children }) {
  return <div className="text-[12px] text-white/40 p-4 text-center leading-relaxed">{children}</div>;
}
