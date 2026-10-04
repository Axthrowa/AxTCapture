import React, { useState, useEffect } from 'react';
import { Camera, Download, Trash2, Maximize2, ExternalLink, Image as ImageIcon, Sparkles } from 'lucide-react';

export default function ScreenshotsView({ onTakeScreenshot }) {
  const [screenshots, setScreenshots] = useState([]);
  const [selectedShot, setSelectedShot] = useState(null);
  const [snapping, setSnapping] = useState(false);
  const [selectedGame, setSelectedGame] = useState('all');

  const fetchScreenshots = async () => {
    try {
      const res = await fetch('/api/screenshots');
      const data = await res.json();
      setScreenshots(data || []);
    } catch (e) {
      console.warn('Fetch screenshots error:', e.message);
    }
  };

  useEffect(() => {
    fetchScreenshots();
  }, []);

  const handleSnap = async () => {
    setSnapping(true);
    try {
      const res = await fetch('/api/screenshots', { method: 'POST' });
      const data = await res.json();
      if (data.screenshot) {
        setScreenshots(prev => [data.screenshot, ...prev]);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setTimeout(() => setSnapping(false), 500);
    }
  };

  const handleDelete = async (id) => {
    try {
      await fetch(`/api/screenshots/${id}`, { method: 'DELETE' });
      setScreenshots(prev => prev.filter(s => s.id !== id));
      if (selectedShot?.id === id) setSelectedShot(null);
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-800/80 pb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center space-x-2.5">
            <Camera className="w-6 h-6 text-cyan-400" />
            <span>Ekran Görüntüleri Galerisi</span>
            <span className="text-xs font-mono font-semibold px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
              {screenshots.length} Görüntü
            </span>
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Tek tuşla (F7) alınan donanım ivmeli, kayıpsız ve yüksek çözünürlüklü oyun içi ekran görüntüleri.
          </p>
        </div>

        <button
          onClick={handleSnap}
          disabled={snapping}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white font-bold text-xs flex items-center space-x-2 shadow-lg shadow-cyan-500/20 transition active:scale-95"
        >
          <Camera className={`w-4 h-4 ${snapping ? 'animate-spin' : ''}`} />
          <span>{snapping ? 'Çekiliyor...' : 'Ekran Görüntüsü Al'}</span>
          <kbd className="ml-1 px-1.5 py-0.5 bg-black/40 rounded text-[10px] font-mono text-cyan-200 border border-white/10">F7</kbd>
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {['all', ...new Set(screenshots.map((shot) => shot.game).filter(Boolean))].map((game) => (
          <button
            key={game}
            onClick={() => setSelectedGame(game)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium ${selectedGame === game ? 'bg-cyan-600 text-white' : 'bg-slate-900 text-slate-400 border border-slate-800'}`}
          >
            {game === 'all' ? 'Tüm oyunlar' : game}
          </button>
        ))}
      </div>

      {/* Grid */}
      {screenshots.filter((shot) => selectedGame === 'all' || shot.game === selectedGame).length === 0 ? (
        <div className="text-center py-20 rounded-2xl border border-dashed border-slate-800 bg-slate-900/20 space-y-3">
          <ImageIcon className="w-12 h-12 text-slate-700 mx-auto" />
          <h3 className="text-sm font-bold text-white">Henüz Ekran Görüntüsü Yok</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Oyun sırasında <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-slate-300">F7</kbd> tuşuna basarak anında yüksek çözünürlüklü ekran görüntüsü yakalayabilirsiniz.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {screenshots.filter((shot) => selectedGame === 'all' || shot.game === selectedGame).map((shot) => (
            <div
              key={shot.id}
              className="group rounded-2xl overflow-hidden bg-slate-900/80 border border-slate-800 hover:border-cyan-500/50 transition-all flex flex-col justify-between shadow-lg"
            >
              <div 
                onClick={() => setSelectedShot(shot)}
                className="relative aspect-video bg-black cursor-pointer overflow-hidden"
              >
                <img
                  src={shot.thumbnailUrl || shot.url}
                  alt={shot.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <Maximize2 className="w-6 h-6 text-white" />
                </div>
              </div>

              <div className="p-3.5 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-white truncate">{shot.game}</span>
                  <span className="text-[10px] font-mono text-slate-400">
                    {(shot.fileSize / 1024 / 1024).toFixed(1)} MB
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-800/80 flex justify-between items-center text-xs">
                  <span className="text-[11px] text-slate-500 font-mono">
                    {new Date(shot.createdAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <div className="flex space-x-1">
                    <a
                      href={shot.url}
                      download
                      className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
                      title="İndir"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                    <button
                      onClick={() => handleDelete(shot.id)}
                      className="p-1.5 text-slate-400 hover:text-red-400 rounded-lg hover:bg-slate-800 transition"
                      title="Sil"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Fullscreen Preview Modal */}
      {selectedShot && (
        <div 
          onClick={() => setSelectedShot(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-6 cursor-zoom-out"
        >
          <div className="max-w-6xl max-h-[90vh] space-y-3" onClick={e => e.stopPropagation()}>
            <img
              src={selectedShot.url}
              alt={selectedShot.title}
              className="max-w-full max-h-[80vh] object-contain rounded-2xl border border-slate-800 shadow-2xl mx-auto"
            />
            <div className="flex justify-between items-center text-xs text-slate-300 px-2">
              <span className="font-bold text-white">{selectedShot.title} • {selectedShot.resolution}</span>
              <a
                href={selectedShot.url}
                download
                className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl font-bold flex items-center space-x-1.5"
              >
                <Download className="w-4 h-4" />
                <span>Orijinal Çözünürlükte İndir</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
