import React from 'react';
import { slideKey } from '../lib/keys';
import { Crosshair, Skull, Shield, Crown, Zap } from 'lucide-react';

export default function TimelineScrubber({ currentTime, duration, onSeek, events = [] }) {
  const formatTime = (secs) => {
    if (!secs || isNaN(secs)) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;

  const handleBarClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const newPercent = Math.max(0, Math.min(1, clickX / rect.width));
    onSeek(newPercent * duration);
  };

  return (
    <div className="w-full space-y-2 select-none">
      {/* Event Pins Track */}
      <div className="relative h-7 w-full flex items-center">
        {events.map((ev, idx) => {
          const evTime = ev.timeSeconds ?? (duration * 0.5); // Fallback to middle if single clip
          const posPercent = duration > 0 ? Math.min(98, Math.max(2, (evTime / duration) * 100)) : 50;

          let Icon = Crosshair;
          let colorClass = 'bg-emerald-500 text-white shadow-emerald-500/30';
          let borderClass = 'border-emerald-400';

          if (ev.type === 'death') {
            Icon = Skull;
            colorClass = 'bg-red-500 text-white shadow-red-500/30';
            borderClass = 'border-red-400';
          } else if (ev.type === 'assist') {
            Icon = Shield;
            colorClass = 'bg-amber-500 text-white shadow-amber-500/30';
            borderClass = 'border-amber-400';
          } else if (ev.type === 'ace') {
            Icon = Crown;
            colorClass = 'bg-yellow-400 text-black shadow-yellow-400/40';
            borderClass = 'border-yellow-300';
          }

          return (
            <button
              key={idx}
              onClick={() => onSeek(evTime)}
              style={{ left: `${posPercent}%` }}
              className={`absolute -translate-x-1/2 w-6 h-6 rounded-full flex items-center justify-center border shadow-md transition-all hover:scale-110 active:scale-95 group z-10 ${colorClass} ${borderClass}`}
              title={`${ev.title || ev.type} (${formatTime(evTime)})`}
            >
              <Icon className="w-3 h-3" />
              <div className="absolute bottom-full mb-1.5 left-1/2 -translate-x-1/2 hidden group-hover:flex flex-col items-center pointer-events-none z-30">
                <div className="bg-gray-900 border border-gray-700 text-gray-200 px-2.5 py-1 rounded text-[11px] font-mono whitespace-nowrap shadow-xl">
                  {ev.title || ev.type} • {formatTime(evTime)}
                </div>
                <div className="w-2 h-2 bg-gray-900 border-r border-b border-gray-700 rotate-45 -mt-1" />
              </div>
            </button>
          );
        })}
      </div>

      {/* Progress & Scrubbing Bar */}
      <div 
        role="slider"
        tabIndex={0}
        aria-label="Oynatma konumu"
        aria-valuemin={0}
        aria-valuemax={duration || 0}
        aria-valuenow={currentTime || 0}
        aria-valuetext={formatTime(currentTime)}
        onKeyDown={(e) => {
          const next = slideKey(e.key, currentTime || 0, { min: 0, max: duration || 0, step: 1, page: 5 });
          if (next === null) return;
          e.preventDefault();
          e.stopPropagation();
          onSeek(next);
        }}
        onClick={handleBarClick}
        className="relative h-3 w-full bg-gray-800/80 hover:h-4 rounded-full cursor-pointer transition-all overflow-visible group"
      >
        {/* Background track fill */}
        <div 
          className="h-full bg-gradient-to-r from-brand-500 via-brand-400 to-cyan-400 rounded-full relative transition-all duration-200 ease-linear"
          style={{ width: `${progressPercent}%` }}
        >
          {/* Thumb handle */}
          <div className="absolute right-0 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-white shadow-lg ring-2 ring-brand-500 opacity-0 group-hover:opacity-100 transition-opacity" />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {events.map((ev, idx) => (
          <button
            key={`chip-${idx}`}
            onClick={() => onSeek(ev.timeSeconds ?? 0)}
            className="px-2 py-0.5 rounded-md bg-gray-950 border border-gray-700 text-[10px] font-semibold text-gray-200"
          >
            {ev.title || ev.type} · {formatTime(ev.timeSeconds ?? 0)}
          </button>
        ))}
      </div>

      {/* Timestamps */}
      <div className="flex items-center gap-1.5 text-xs font-mono text-gray-400 px-1">
        <span className="text-white">{formatTime(currentTime)}</span>
        <span className="text-gray-400">/</span>
        <span>{formatTime(duration)}</span>
      </div>
    </div>
  );
}
