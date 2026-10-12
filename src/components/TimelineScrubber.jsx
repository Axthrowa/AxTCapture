import React from 'react';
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
                <div className="bg-slate-900 border border-slate-700 text-slate-200 px-2.5 py-1 rounded text-[11px] font-mono whitespace-nowrap shadow-xl">
                  {ev.title || ev.type} • {formatTime(evTime)}
                </div>
                <div className="w-2 h-2 bg-slate-900 border-r border-b border-slate-700 rotate-45 -mt-1" />
              </div>
            </button>
          );
        })}
      </div>

      {/* Progress & Scrubbing Bar */}
      <div 
        onClick={handleBarClick}
        className="relative h-3 w-full bg-slate-800/80 hover:h-4 rounded-full cursor-pointer transition-all overflow-visible group"
      >
        {/* Background track fill */}
        <div 
          className="h-full bg-gradient-to-r from-indigo-500 via-indigo-400 to-cyan-400 rounded-full relative transition-all duration-200 ease-linear"
          style={{ width: `${progressPercent}%` }}
        >
          {/* Thumb handle */}
          <div className="absolute right-0 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-white shadow-lg ring-2 ring-indigo-500 opacity-0 group-hover:opacity-100 transition-opacity" />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {events.map((ev, idx) => (
          <button
            key={`chip-${idx}`}
            onClick={() => onSeek(ev.timeSeconds ?? 0)}
            className="px-2 py-0.5 rounded-md bg-slate-950 border border-slate-700 text-[10px] font-semibold text-slate-200"
          >
            {ev.title || ev.type} · {formatTime(ev.timeSeconds ?? 0)}
          </button>
        ))}
      </div>

      {/* Timestamps */}
      <div className="flex items-center gap-1.5 text-xs font-mono text-slate-400 px-1">
        <span className="text-white">{formatTime(currentTime)}</span>
        <span className="text-slate-500">/</span>
        <span>{formatTime(duration)}</span>
      </div>
    </div>
  );
}
