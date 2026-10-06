import React, { useState } from 'react';
import { 
  Zap, 
  ShieldCheck, 
  Cpu, 
  Disc, 
  Radio, 
  Gamepad2,
  Camera,
  CircleDot
} from 'lucide-react';

export default function Navbar({ status, gpu, onTriggerClip, onTakeScreenshot, onToggleSession, onToggleReplay, isSessionRecording, activeGame, hotkeys }) {
  const [triggering, setTriggering] = useState(false);
  const [snapping, setSnapping] = useState(false);

  const handleManualClip = async () => {
    setTriggering(true);
    await onTriggerClip();
    setTimeout(() => setTriggering(false), 800);
  };

  const handleScreenshot = async () => {
    setSnapping(true);
    await onTakeScreenshot();
    setTimeout(() => setSnapping(false), 500);
  };

  return (
    <header className="h-16 border-b border-slate-800/80 bg-slate-900/90 backdrop-blur px-6 flex items-center justify-between select-none z-30">
      {/* Brand & Studio Title */}
      <div className="flex items-center space-x-4">
        <div className="flex items-center space-x-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-cyan-400 flex items-center justify-center shadow-lg shadow-indigo-500/25 ring-1 ring-white/20">
            <Zap className="w-5 h-5 text-white fill-white" />
          </div>
          <div>
            <div className="flex items-center space-x-1.5">
              <span className="font-extrabold text-base tracking-tight text-white font-mono">AxT<span className="text-cyan-400">CAPTURE</span></span>
              <span className="text-[10px] font-semibold tracking-wider uppercase px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">PRO ESPORTS STUDIO</span>
            </div>
            <p className="text-[11px] text-slate-400 -mt-0.5">Sıfır FPS Kaybı & Evrensel Klip Stüdyosu</p>
          </div>
        </div>

        {/* Vertical Divider */}
        <div className="h-6 w-px bg-slate-800 mx-1" />

        {/* Live Hardware Telemetry Pill */}
        <div className="hidden lg:flex items-center space-x-3 bg-slate-950/80 border border-slate-800/80 rounded-lg px-3 py-1.5 text-xs">
          <div className="flex items-center space-x-1.5 text-emerald-400">
            <ShieldCheck className="w-4 h-4" />
            <span className="font-medium">GPU yakalama</span>
          </div>
          <span className="text-slate-700">|</span>
          <div className="flex items-center space-x-1.5 text-slate-300">
            <Cpu className="w-3.5 h-3.5 text-cyan-400" />
            <span className="font-mono text-[11px] font-semibold">{gpu?.gpuName || 'Donanım'}</span>
          </div>
          <span className="text-slate-700">|</span>
          <div className="flex items-center space-x-1 text-slate-400 text-[11px] font-mono">
            <span className="text-indigo-400 font-semibold uppercase">{gpu?.optimalEncoder?.replace('_', ' ') || 'NVENC AV1'}</span>
          </div>
        </div>
      </div>

      {/* Right Controls & Quick Actions */}
      <div className="flex items-center space-x-2.5">
        {/* Active Game Pill */}
        <div className="hidden md:flex items-center space-x-2 bg-slate-950/60 border border-slate-800 rounded-lg px-3 py-1.5 text-xs">
          <div className={`w-2 h-2 rounded-full ${activeGame ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
          <Gamepad2 className="w-3.5 h-3.5 text-slate-400" />
          <span className="text-slate-300 font-medium truncate max-w-[140px]">
            {activeGame ? activeGame : 'Oyun Bekleniyor'}
          </span>
        </div>

        {/* Anlık tekrar durumu (Medal gibi her zaman açık) */}
        <button
          onClick={onToggleReplay}
          className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition active:scale-95 ${
            status?.isActive
              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20'
              : 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700'
          }`}
          title={status?.isActive ? 'Anlık tekrar açık — kapatmak için tıkla' : 'Anlık tekrar kapalı — açmak için tıkla'}
        >
          <Radio className={`w-3.5 h-3.5 ${status?.isActive ? 'text-emerald-400 animate-pulse' : 'text-slate-500'}`} />
          <span className="font-mono">
            {status?.isActive
              ? `${status?.bufferDurationSeconds || 0}/${status?.bufferTargetSeconds || 60} sn`
              : 'Tekrar kapalı'}
          </span>
        </button>

        {/* 1. Screenshot Button */}
        <button
          onClick={handleScreenshot}
          disabled={snapping}
          className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium transition active:scale-95"
          title="Anlık Ekran Görüntüsü Al"
        >
          <Camera className={`w-3.5 h-3.5 text-cyan-400 ${snapping ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Foto</span>
          <kbd className="px-1 py-0.2 bg-black/40 rounded text-[10px] font-mono text-cyan-300">{hotkeys?.hotkeyScreenshot || 'F7'}</kbd>
        </button>

        {/* 2. Full Session Recording Toggle */}
        <button
          onClick={onToggleSession}
          className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition active:scale-95 ${
            isSessionRecording
              ? 'bg-red-500/20 text-red-300 border-red-500/40 animate-pulse'
              : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
          }`}
          title="Tam Oturum Kaydı Başlat / Bitir"
        >
          <CircleDot className={`w-3.5 h-3.5 ${isSessionRecording ? 'text-red-400' : 'text-slate-400'}`} />
          <span className="hidden sm:inline">{isSessionRecording ? 'Kaydediyor' : 'Tam Kayıt'}</span>
          <kbd className="px-1 py-0.2 bg-black/40 rounded text-[10px] font-mono text-slate-300">{hotkeys?.hotkeySession || 'F9'}</kbd>
        </button>

        {/* 3. Instant Clip Button */}
        <button
          onClick={handleManualClip}
          disabled={triggering}
          className={`flex items-center space-x-2 px-4 py-2 rounded-xl font-bold text-xs shadow-md transition-all active:scale-95 ${
            triggering 
              ? 'bg-emerald-600 text-white shadow-emerald-500/25 ring-2 ring-emerald-400' 
              : 'bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white shadow-indigo-600/30'
          }`}
        >
          <Disc className={`w-4 h-4 ${triggering ? 'animate-spin' : ''}`} />
          <span>{triggering ? 'Klipleniyor...' : 'Klip Al'}</span>
          <kbd className="ml-1 px-1.5 py-0.5 bg-black/30 rounded text-[10px] font-mono text-indigo-200 border border-white/10">{hotkeys?.clipHotkey || 'F8'}</kbd>
        </button>
      </div>
    </header>
  );
}

