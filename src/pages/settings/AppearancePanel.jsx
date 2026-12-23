import React, { useEffect, useRef, useState } from 'react';
import { loadScale, setScale, PRESETS, DEFAULT_SCALE } from '../../lib/uiScale';

/** Arayüz boyutu: kaydırıcı ve hazır boyutlar; değişiklik hemen uygulanır ve kaydedilir. */
export default function AppearancePanel() {
  const [scale, setLocal] = useState(DEFAULT_SCALE);
  const timer = useRef(null);

  useEffect(() => {
    loadScale().then(setLocal);
    const onChange = (e) => setLocal(e.detail);
    window.addEventListener('ui-scale', onChange);
    return () => window.removeEventListener('ui-scale', onChange);
  }, []);

  const apply = (value, delay = 0) => {
    setLocal(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setScale(value), delay);
  };

  return (
    <div className="border-b border-gray-800 py-4 space-y-4">
      <div className="flex items-center justify-between gap-6">
        <div>
          <div className="text-sm font-semibold text-white">Arayüz boyutu</div>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-gray-400">Yazılar, düğmeler, klip kartları ve düzenleyici birlikte büyür.</p>
        </div>
        <span className="font-mono text-lg font-bold text-brand-300">%{Math.round(scale * 100)}</span>
      </div>
      <input aria-label="Arayüz boyutu"
        type="range"
        min="80"
        max="175"
        step="5"
        value={Math.round(scale * 100)}
        onChange={(e) => apply(Number(e.target.value) / 100, 350)}
        className="w-full accent-brand-500"
      />
      <div className="flex flex-wrap gap-2">
        {PRESETS.map(([value, label]) => (
          <button
            key={value}
            onClick={() => apply(value)}
            className={`rounded-lg px-3 py-2 text-xs font-semibold ${Math.abs(scale - value) < 0.01 ? 'bg-brand-600 text-on-brand' : 'bg-gray-800 text-gray-200 hover:bg-gray-700'}`}
          >
            {label} · %{Math.round(value * 100)}
          </button>
        ))}
      </div>
    </div>
  );
}
