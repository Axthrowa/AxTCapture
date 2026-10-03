import React, { useState } from 'react';
import { 
  Play, 
  Trash2, 
  Download, 
  Crosshair, 
  Skull, 
  Crown, 
  Zap, 
  Filter, 
  Share2, 
  Clock, 
  HardDrive,
  Gamepad2
} from 'lucide-react';

export default function LibraryView({ clips = [], onSelectClip, onDeleteClip, onSimulateEvent }) {
  const [selectedGame, setSelectedGame] = useState('all');
  const [selectedEvent, setSelectedEvent] = useState('all');

  const filteredClips = clips.filter(c => {
    if (selectedGame !== 'all' && !c.game?.toLowerCase().includes(selectedGame)) return false;
    if (selectedEvent !== 'all' && c.eventType !== selectedEvent) return false;
    return true;
  });

  const formatSize = (bytes) => {
    if (!bytes) return '0 MB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const getEventBadge = (type) => {
    switch (type) {
      case 'kill':
      case 'headshot':
        return { label: 'KILL', bg: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' };
      case 'death':
        return { label: 'DEATH', bg: 'bg-red-500/20 text-red-400 border-red-500/30' };
      case 'assist':
        return { label: 'ASSIST', bg: 'bg-amber-500/20 text-amber-400 border-amber-500/30' };
      case 'ace':
        return { label: 'ACE', bg: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30' };
      default:
        return { label: 'REPLAY', bg: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30' };
    }
  };

  return (
    <div className="p-8 space-y-6 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-800/80 pb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center space-x-2.5">
            <span>Klipler & VOD Kütüphanesi</span>
            <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
              {filteredClips.length} Klip
            </span>
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Otomatik yakalanan kill/death anları ve kaydedilen yüksek çözünürlüklü AV1 klipleriniz.
          </p>
        </div>

        {/* Quick Test Simulator Button */}
        <div className="flex items-center space-x-2">
          <button
            onClick={() => onSimulateEvent('cs2', 'kill')}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700 transition"
            title="CS2 Kill simülasyonu çalıştırarak klip kesimini test et"
          >
            <Crosshair className="w-3.5 h-3.5 text-emerald-400" />
            <span>Test Kill Üret</span>
          </button>
          <button
            onClick={() => onSimulateEvent('cs2', 'death')}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700 transition"
          >
            <Skull className="w-3.5 h-3.5 text-red-400" />
            <span>Test Death Üret</span>
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Game Tabs */}
        <div className="flex items-center space-x-1.5 bg-slate-900/80 border border-slate-800 p-1 rounded-xl">
          {[
            { id: 'all', label: 'Tüm Oyunlar' },
            { id: 'cs2', label: 'Counter-Strike 2' },
            { id: 'lol', label: 'League of Legends' },
            { id: 'valorant', label: 'VALORANT' }
          ].map(g => (
            <button
              key={g.id}
              onClick={() => setSelectedGame(g.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                selectedGame === g.id 
                  ? 'bg-indigo-600 text-white shadow-sm' 
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        {/* Event Filter Pills */}
        <div className="flex items-center space-x-1 text-xs">
          <span className="text-slate-500 mr-1.5 font-medium">Olay:</span>
          {['all', 'kill', 'death', 'assist', 'ace'].map(e => (
            <button
              key={e}
              onClick={() => setSelectedEvent(e)}
              className={`px-2.5 py-1 rounded-md capitalize font-medium transition ${
                selectedEvent === e
                  ? 'bg-slate-700 text-white ring-1 ring-slate-500'
                  : 'text-slate-400 hover:text-slate-200 bg-slate-900/50'
              }`}
            >
              {e === 'all' ? 'Hepsi' : e}
            </button>
          ))}
        </div>
      </div>

      {/* Clip Cards Grid */}
      {filteredClips.length === 0 ? (
        <div className="text-center py-20 rounded-2xl border border-dashed border-slate-800 bg-slate-900/20 space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/10 flex items-center justify-center text-indigo-400 border border-indigo-500/20">
            <Gamepad2 className="w-7 h-7" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white">Henüz Kaydedilmiş Klip Yok</h3>
            <p className="text-xs text-slate-400 max-w-sm mx-auto mt-1">
              Oyununuz başladığında kill veya death anlarınız otomatik klip olarak buraya düşecektir. Dilerseniz yukarıdaki <span className="text-indigo-300 font-semibold">Test Kill Üret</span> butonu ile test edebilirsiniz.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredClips.map((clip) => {
            const badge = getEventBadge(clip.eventType);
            return (
              <div
                key={clip.id}
                className="group rounded-2xl overflow-hidden bg-slate-900/80 border border-slate-800/80 hover:border-indigo-500/50 transition-all duration-200 shadow-lg hover:shadow-indigo-500/5 flex flex-col justify-between"
              >
                {/* Thumbnail Area */}
                <div 
                  onClick={() => onSelectClip(clip)}
                  className="relative aspect-video bg-slate-950 cursor-pointer overflow-hidden"
                >
                  {clip.thumbnailUrl ? (
                    <img 
                      src={clip.thumbnailUrl} 
                      alt={clip.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950/40">
                      <Crosshair className="w-10 h-10 text-slate-700" />
                    </div>
                  )}

                  {/* Play Overlay Icon */}
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center backdrop-blur-[2px]">
                    <div className="w-12 h-12 rounded-full bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-600/40 group-hover:scale-110 transition-transform">
                      <Play className="w-5 h-5 ml-0.5 fill-white" />
                    </div>
                  </div>

                  {/* Top Left Event Badge */}
                  <div className="absolute top-2.5 left-2.5">
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wider uppercase border shadow-sm ${badge.bg}`}>
                      {badge.label}
                    </span>
                  </div>

                  {/* Bottom Duration & Size Badges */}
                  <div className="absolute bottom-2.5 right-2.5 flex items-center space-x-1.5">
                    <span className="px-2 py-0.5 rounded bg-black/75 backdrop-blur text-[10px] font-mono text-slate-200 border border-white/10 flex items-center space-x-1">
                      <Clock className="w-2.5 h-2.5 text-slate-400" />
                      <span>{clip.duration}s</span>
                    </span>
                    <span className="px-2 py-0.5 rounded bg-black/75 backdrop-blur text-[10px] font-mono text-cyan-300 border border-white/10 flex items-center space-x-1">
                      <HardDrive className="w-2.5 h-2.5" />
                      <span>{formatSize(clip.fileSize)}</span>
                    </span>
                  </div>
                </div>

                {/* Content & Actions */}
                <div className="p-4 space-y-3">
                  <div>
                    <h3 className="text-sm font-bold text-white line-clamp-1 group-hover:text-indigo-400 transition-colors">
                      {clip.title}
                    </h3>
                    <div className="flex items-center space-x-2 text-xs text-slate-400 mt-1">
                      <span className="font-medium text-slate-300">{clip.game}</span>
                      <span>•</span>
                      <span>{new Date(clip.createdAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</span>
                      {clip.metadata?.weapon && (
                        <>
                          <span>•</span>
                          <span className="text-indigo-400 font-mono font-medium">{clip.metadata.weapon}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Bottom Action Buttons */}
                  <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between">
                    <button
                      onClick={() => onSelectClip(clip)}
                      className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 flex items-center space-x-1"
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                      <span>Taktik İncele</span>
                    </button>

                    <div className="flex items-center space-x-1">
                      <a
                        href={clip.videoUrl}
                        download
                        className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
                        title="İndir"
                      >
                        <Download className="w-4 h-4" />
                      </a>
                      <button
                        onClick={() => onDeleteClip(clip.id)}
                        className="p-1.5 text-slate-400 hover:text-red-400 rounded-lg hover:bg-slate-800 transition"
                        title="Sil"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
