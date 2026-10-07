import React, { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { 
  Sliders, 
  Scissors, 
  ZoomIn, 
  Clock, 
  Type, 
  Volume2, 
  VolumeX, 
  Sparkles, 
  Play, 
  Download, 
  Check, 
  Layers,
  Film
} from 'lucide-react';

export default function VideoEditorView({ clips = [], onSelectClip, initialClipId }) {
  const initial = clips.find((clip) => clip.id === initialClipId) || clips[0];
  const [selectedClipId, setSelectedClipId] = useState(initial?.id || '');
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(initial?.duration || 18);
  const [speed, setSpeed] = useState(1.0);
  const [zoom, setZoom] = useState(1.0);
  const [textOverlay, setTextOverlay] = useState('');
  const [gameVol, setGameVol] = useState(100);
  const [micVol, setMicVol] = useState(100);
  const [discordVol, setDiscordVol] = useState(80);
  const [gameMuted, setGameMuted] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [discordMuted, setDiscordMuted] = useState(false);

  const [isRendering, setIsRendering] = useState(false);
  const [exportedClip, setExportedClip] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  const selectedClip = clips.find(c => c.id === selectedClipId) || clips[0];

  const handleClipChange = (id) => {
    setSelectedClipId(id);
    const clip = clips.find(c => c.id === id);
    if (clip) {
      setStartTime(0);
      setEndTime(clip.duration || 18);
    }
  };

  const handleExport = async () => {
    if (!selectedClip) return;
    setIsRendering(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/editor/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clipId: selectedClip.id,
          startTime: Number(startTime),
          endTime: Number(endTime),
          speed: Number(speed),
          zoom: Number(zoom),
          textOverlay: textOverlay.trim(),
          audioVolumes: {
            game: gameMuted ? 0 : Number(gameVol),
            mic: micMuted ? 0 : Number(micVol),
            discord: discordMuted ? 0 : Number(discordVol)
          },
          newTitle: `${selectedClip.title} (Edit)`
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Dışa aktarma başarısız');
      setExportedClip(data.clip);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsRendering(false);
    }
  };

  return (
    <div className="p-8 space-y-8 max-w-7xl mx-auto">
      {/* Header */}
      <div className="border-b border-slate-800/80 pb-5">
        <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center space-x-2.5">
          <Scissors className="w-6 h-6 text-indigo-400" />
          <span>Pro Dahili Espor Video Editörü</span>
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Harici programlara gerek kalmadan klibinizi kırpın, ağır çekim (Slow-Mo), yakınlaştırma (Zoom), yazı/meme ekleyin ve çok kanallı ses miksajı yapın.
        </p>
      </div>

      {/* Export Result Success Banner */}
      {exportedClip && (
        <div className="p-5 rounded-2xl bg-gradient-to-r from-indigo-950/60 to-slate-900 border border-indigo-500/40 flex items-center justify-between shadow-2xl">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/30">
              <Check className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Klip Başarıyla Düzenlendi & Dışa Aktarıldı!</h3>
              <p className="text-xs text-slate-400 font-mono">
                {exportedClip.title} • {exportedClip.duration}s • {(exportedClip.fileSize / 1024 / 1024).toFixed(1)} MB
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => onSelectClip(exportedClip)}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold flex items-center space-x-1.5 transition"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Oynat</span>
            </button>
            <a
              href={exportedClip.videoUrl}
              download
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 shadow-md shadow-indigo-600/30 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>İndir (.mp4)</span>
            </a>
          </div>
        </div>
      )}

      {/* Main Studio Editor Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left: Video Preview & Trimmer (2 cols) */}
        <div className="lg:col-span-2 space-y-4">
          {/* Select Clip Dropdown */}
          <div className="flex items-center space-x-3 bg-slate-900/80 p-3.5 rounded-2xl border border-slate-800">
            <Film className="w-4 h-4 text-indigo-400 shrink-0" />
            <div className="flex-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-0.5">Düzenlenecek Klibi Seçin</label>
              <select
                value={selectedClip?.id || ''}
                onChange={(e) => handleClipChange(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500 font-medium"
              >
                {clips.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.title} ({c.game} - {c.duration}s)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Player Container */}
          <div className="relative aspect-video bg-black rounded-2xl overflow-hidden border border-slate-800 shadow-2xl flex items-center justify-center">
            {selectedClip ? (
              <video
                src={selectedClip.videoUrl}
                controls
                className="w-full h-full object-contain"
                playsInline
              />
            ) : (
              <div className="text-xs text-slate-500">Klip seçilmedi</div>
            )}
          </div>

          {/* Trimmer Controls */}
          <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3">
            <div className="flex justify-between items-center text-xs">
              <span className="font-bold text-white flex items-center space-x-1.5">
                <Scissors className="w-4 h-4 text-indigo-400" />
                <span>Kırpma Zaman Aralığı (Trim Range)</span>
              </span>
              <span className="font-mono text-cyan-400 font-bold">
                Süre: {(endTime - startTime).toFixed(1)}s
              </span>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Başlangıç (sn)</label>
                <input
                  type="number"
                  min={0}
                  max={endTime}
                  step={0.5}
                  value={startTime}
                  onChange={(e) => setStartTime(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Bitiş (sn)</label>
                <input
                  type="number"
                  min={startTime}
                  max={selectedClip?.duration || 60}
                  step={0.5}
                  value={endTime}
                  onChange={(e) => setEndTime(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right: Visual Effects & Multi-Track Audio Mixer (1 col) */}
        <div className="space-y-4">
          {/* Visual Effects Tool */}
          <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-white flex items-center space-x-2">
              <Sparkles className="w-4 h-4 text-indigo-400" />
              <span>Görsel Efektler (Visual Effects)</span>
            </h3>

            {/* Slow-mo Buttons */}
            <div className="space-y-1.5 text-xs">
              <label className="text-slate-400 font-medium flex items-center space-x-1">
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                <span>Ağır Çekim (Slow-Mo)</span>
              </label>
              <div className="grid grid-cols-3 gap-2 font-mono">
                {[
                  { val: 1.0, label: '1.0x (Normal)' },
                  { val: 0.5, label: '0.5x (Ağır)' },
                  { val: 0.25, label: '0.25x (Matrix)' }
                ].map(s => (
                  <button
                    key={s.val}
                    onClick={() => setSpeed(s.val)}
                    className={`py-1.5 rounded-lg transition text-center ${
                      speed === s.val
                        ? 'bg-indigo-600 text-white font-bold shadow-sm'
                        : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Zoom / Punch-in */}
            <div className="space-y-1.5 text-xs">
              <label className="text-slate-400 font-medium flex items-center space-x-1">
                <ZoomIn className="w-3.5 h-3.5 text-cyan-400" />
                <span>Crosshair Yakınlaştırma (Digital Zoom)</span>
              </label>
              <div className="grid grid-cols-3 gap-2 font-mono">
                {[
                  { val: 1.0, label: '1.0x (Varsayılan)' },
                  { val: 1.2, label: '1.2x (Odaklan)' },
                  { val: 1.5, label: '1.5x (Vuruş)' }
                ].map(z => (
                  <button
                    key={z.val}
                    onClick={() => setZoom(z.val)}
                    className={`py-1.5 rounded-lg transition text-center ${
                      zoom === z.val
                        ? 'bg-cyan-600 text-white font-bold shadow-sm'
                        : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                    }`}
                  >
                    {z.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Text / Meme Caption */}
            <div className="space-y-1.5 text-xs">
              <label className="text-slate-400 font-medium flex items-center space-x-1">
                <Type className="w-3.5 h-3.5 text-emerald-400" />
                <span>Meme & Metin Başlığı (Caption)</span>
              </label>
              <input
                type="text"
                placeholder="Örn: NO SCOPE INSANE FLICK!"
                value={textOverlay}
                onChange={(e) => setTextOverlay(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500 font-bold"
              />
            </div>
          </div>

          {/* Multi-Track Audio Mixer */}
          <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-white flex items-center space-x-2">
              <Volume2 className="w-4 h-4 text-cyan-400" />
              <span>Çok Kanallı Ses Mikseri (Multi-Track)</span>
            </h3>

            {/* Game Sound */}
            <div className="space-y-1 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-slate-300 font-medium">Oyun Sesi (Game Sound)</span>
                <button
                  onClick={() => setGameMuted(!gameMuted)}
                  className={`p-1 rounded ${gameMuted ? 'text-red-400' : 'text-slate-400 hover:text-white'}`}
                >
                  {gameMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={150}
                value={gameMuted ? 0 : gameVol}
                onChange={(e) => setGameVol(Number(e.target.value))}
                className="w-full h-1.5 bg-slate-950 rounded-lg appearance-none cursor-pointer accent-indigo-500"
              />
            </div>

            {/* Microphone */}
            <div className="space-y-1 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-slate-300 font-medium">Mikrofon (Voice)</span>
                <button
                  onClick={() => setMicMuted(!micMuted)}
                  className={`p-1 rounded ${micMuted ? 'text-red-400' : 'text-slate-400 hover:text-white'}`}
                >
                  {micMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={150}
                value={micMuted ? 0 : micVol}
                onChange={(e) => setMicVol(Number(e.target.value))}
                className="w-full h-1.5 bg-slate-950 rounded-lg appearance-none cursor-pointer accent-cyan-500"
              />
            </div>

            {/* Discord */}
            <div className="space-y-1 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-slate-300 font-medium">Discord / Sesli Sohbet</span>
                <button
                  onClick={() => setDiscordMuted(!discordMuted)}
                  className={`p-1 rounded ${discordMuted ? 'text-red-400' : 'text-slate-400 hover:text-white'}`}
                >
                  {discordMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={150}
                value={discordMuted ? 0 : discordVol}
                onChange={(e) => setDiscordVol(Number(e.target.value))}
                className="w-full h-1.5 bg-slate-950 rounded-lg appearance-none cursor-pointer accent-amber-500"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
              {errorMsg}
            </div>
          )}

          {/* Export Button */}
          <button
            onClick={handleExport}
            disabled={isRendering || !selectedClip}
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-cyan-500 hover:from-indigo-500 hover:to-cyan-400 disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center space-x-2 shadow-xl shadow-indigo-600/25 transition active:scale-95"
          >
            <Sparkles className={`w-4 h-4 ${isRendering ? 'animate-spin' : ''}`} />
            <span>{isRendering ? 'NVENC ile Donanım Render Ediliyor...' : 'Klibi Düzenle & Dışa Aktar'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}


