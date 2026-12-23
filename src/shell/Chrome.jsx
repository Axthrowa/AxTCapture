import React, { useEffect, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Search, Zap, Film, Camera, Disc, Scissors, Sparkles, Trophy,
  Gamepad2, Crosshair, Settings, Radio, CircleDot, FolderHeart,
} from 'lucide-react';
import { desktop, formatBytes } from '../lib/desktop';
import { pollShown } from '../lib/events';
import Jobs from './Jobs';
import logo from '../assets/logo.png';

function Key({ children }) {
  return (
    <kbd className="min-w-[22px] h-[22px] px-1.5 inline-flex items-center justify-center rounded-md bg-white/10 text-[10px] font-bold text-white/90 font-sans">
      {children}
    </kbd>
  );
}

function Hotkey({ combo, label }) {
  const parts = String(combo || '').split('+').filter(Boolean);
  return (
    <div className="hidden lg:flex items-center gap-1.5 text-[12px] font-semibold text-white/80">
      {parts.map((part) => <Key key={part}>{part.toUpperCase()}</Key>)}
      <span>{label}</span>
    </div>
  );
}

export function TopBar({ status, hotkeys, clipSeconds, canBack, canForward, onBack, onForward, search, onSearch, onToggleReplay, isSessionRecording, onToggleSession }) {
  const game = status?.activeGame;
  const recording = status?.isActive;
  return (
    <header className="h-12 shrink-0 flex items-center gap-3 pl-3 pr-4 bg-[#0c0c0d] border-b border-white/5 select-none">
      <img src={logo} alt="AxT Capture" title="AxT Capture" draggable={false} className="w-8 h-8 rounded-lg shadow-[0_0_12px_rgba(16,185,129,0.35)]" />
      <button aria-label="Geri" disabled={!canBack} onClick={onBack} className="p-1 rounded text-white/60 hover:text-white disabled:opacity-25">
        <ArrowLeft className="w-4 h-4" />
      </button>
      <button aria-label="İleri" disabled={!canForward} onClick={onForward} className="p-1 rounded text-white/60 hover:text-white disabled:opacity-25">
        <ArrowRight className="w-4 h-4" />
      </button>

      <button
        onClick={onToggleReplay}
        title={recording ? 'Anlık tekrar açık — kapatmak için tıkla' : 'Anlık tekrar kapalı — açmak için tıkla'}
        className="relative h-12 -my-px px-4 flex flex-col justify-center text-left min-w-[190px] overflow-hidden"
      >
        <span className="absolute inset-0 bg-gradient-to-r from-lime-500/10 to-transparent" />
        <span className="relative flex items-center gap-1.5 text-[10px] font-semibold text-white/60">
          <span className={`w-1.5 h-1.5 rounded-full ${recording ? 'bg-lime-400 animate-pulse' : 'bg-white/30'}`} />
          {recording ? (isSessionRecording ? 'Uzun kayıt sürüyor' : 'Şu an kaydediliyor') : 'Kayıt kapalı'}
        </span>
        <span className="relative text-[13px] font-bold text-white truncate max-w-[220px]">
          {game || (recording ? 'Masaüstü' : 'Açmak için tıkla')}
        </span>
      </button>

      <Hotkey combo={hotkeys?.clipHotkey || 'F8'} label={`Klip ${clipSeconds || 30}sn`} />
      <button onClick={onToggleSession} className="hidden lg:flex items-center gap-1.5 text-[12px] font-semibold text-white/80 hover:text-white">
        {String(hotkeys?.sessionHotkey || 'F9').split('+').map((part) => <Key key={part}>{part.toUpperCase()}</Key>)}
        <span className={isSessionRecording ? 'text-red-400' : ''}>{isSessionRecording ? 'Kaydı bitir' : 'Uzun kayıt'}</span>
        {isSessionRecording && <CircleDot className="w-3.5 h-3.5 text-red-400 animate-pulse" />}
      </button>
      <Hotkey combo={hotkeys?.shotHotkey || 'F7'} label="Ekran görüntüsü" />

      <div className="flex-1" />

      {recording && (
        <div className="hidden md:flex items-center gap-1.5 text-[11px] font-mono text-lime-300/80" title="Anlık tekrar tamponu">
          <Radio className="w-3.5 h-3.5" />
          {status?.bufferDurationSeconds || 0}/{status?.bufferTargetSeconds || 60} sn
        </div>
      )}
      <Jobs />
      <label className="flex items-center gap-2 h-8 px-2.5 rounded-lg bg-white/5 focus-within:bg-white/10 w-56">
        <Search className="w-4 h-4 text-white/50" />
        <input
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            document.querySelector('main [data-open]')?.focus();
          }}
          placeholder="Klip, kişi, #etiket ara"
          className="bg-transparent outline-none text-[12px] text-white placeholder:text-white/50 w-full"
        />
      </label>
    </header>
  );
}

const NAV = [
  { id: 'library', label: 'Klipler', icon: Film },
  { id: 'albums', label: 'Albümler', icon: FolderHeart },
  { id: 'screenshots', label: 'Ekran görüntüleri', icon: Camera },
  { id: 'session', label: 'Uzun kayıtlar', icon: Disc },
  { id: 'editor', label: 'Düzenleyici', icon: Scissors },
  { id: 'montage', label: 'Montaj', icon: Sparkles },
  { id: 'matches', label: 'Maçlar', icon: Trophy },
  { id: 'review', label: 'Taktik çizim', icon: Crosshair },
  { id: 'games', label: 'Oyunlar', icon: Gamepad2 },
];

function StorageRing({ onClick }) {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => desktop.storage().then((v) => alive && setInfo(v)).catch(() => {});
    load();
    const stop = pollShown(load, 15000);
    return () => {
      alive = false;
      stop();
    };
  }, []);
  const used = info?.bytes || 0;
  const limit = info?.limitBytes || 0;
  const ratio = limit ? Math.min(1, used / limit) : 0.08;
  const r = 9;
  const c = 2 * Math.PI * r;
  return (
    <button onClick={onClick} className="flex flex-col items-center gap-1 rounded-lg px-1 py-1 hover:bg-white/5" title={`${limit ? `${formatBytes(used)} / ${formatBytes(limit)}` : formatBytes(used)} · Yer aç`}>
      <svg width="24" height="24" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="2.5" />
        <circle cx="12" cy="12" r={r} fill="none" stroke={ratio > 0.9 && limit ? '#f87171' : '#a3e635'} strokeWidth="2.5" strokeDasharray={`${c * ratio} ${c}`} strokeLinecap="round" transform="rotate(-90 12 12)" />
      </svg>
      <span className="text-[9px] leading-tight text-white/50 text-center">
        {formatBytes(used)}
        <br />
        {limit ? `/ ${formatBytes(limit)}` : 'Sınırsız'}
      </span>
    </button>
  );
}

export function Rail({ activeTab, onSelectTab, onStorage }) {
  const item = (entry) => {
    const Icon = entry.icon;
    const active = activeTab === entry.id;
    return (
      <button
        key={entry.id}
        onClick={() => onSelectTab(entry.id)}
        title={entry.label}
        aria-current={active ? 'page' : undefined}
        className={`w-10 h-10 rounded-xl flex items-center justify-center transition ${
          active ? 'bg-white/10 text-white' : 'text-white/50 hover:text-white hover:bg-white/5'
        }`}
      >
        <Icon className="w-[18px] h-[18px]" />
      </button>
    );
  };
  return (
    <nav className="w-14 shrink-0 flex flex-col items-center justify-between py-3 bg-[#0c0c0d] border-r border-white/5 select-none">
      <div className="flex flex-col items-center gap-1.5">{NAV.map(item)}</div>
      <div className="flex flex-col items-center gap-3">
        <StorageRing onClick={onStorage} />
        {item({ id: 'settings', label: 'Ayarlar', icon: Settings })}
      </div>
    </nav>
  );
}
