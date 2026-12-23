import React, { useState, useEffect } from 'react';
import { api } from '../bridge';
import { Disc, Square, Bookmark, Clock, HardDrive, Download, Layers, Monitor, Trash2, Sliders, Film, Scissors } from 'lucide-react';
import { call, desktop } from '../lib/desktop';
import { MarkerIcon, markerStyle } from '../shell/eventMarkers';

function EventBar({ marks = [], duration = 0 }) {
  const span = Math.max(duration || 0, ...marks.map((m) => Number(m.seconds) || 0), 1);
  if (!marks.length) return null;
  return (
    <div className="relative h-8 rounded-lg bg-gray-950 border border-gray-800">
      {marks.map((m, i) => {
        const marker = { kind: m.kind || 'bookmark', label: m.label };
        const left = Math.min(98, Math.max(2, ((Number(m.seconds) || 0) / span) * 100));
        return (
          <span
            key={i}
            title={`${markerStyle(marker).name}${m.label ? ` · ${m.label}` : ''} · ${Math.floor(m.seconds || 0)} sn`}
            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${left}%` }}
          >
            <MarkerIcon marker={marker} size={16} />
          </span>
        );
      })}
    </div>
  );
}

export default function FullSessionView({ status, sessions, onChanged, onSettings, notify }) {
  const recording = status?.mode === 'session';
  const elapsed = recording ? status.sessionSeconds : 0;
  const bookmarks = status?.bookmarks || [];
  const [activeMonitor, setActiveMonitor] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  // FAZ M2 · Uzun kaydı maçlara böl
  const [splitting, setSplitting] = useState(null);
  const [splitNote, setSplitNote] = useState({});
  const splitSession = async (id) => {
    setSplitting(id);
    try {
      const made = await desktop.splitSession(id);
      setSplitNote((n) => ({ ...n, [id]: `${made.length} maç klibi oluşturuldu: ${made.map((c) => c.title).join(', ')} · Kütüphanede “Maç” olarak görünür.` }));
    } catch (e) {
      setSplitNote((n) => ({ ...n, [id]: String(e.message || e) }));
    }
    setSplitting(null);
  };

  useEffect(() => {
    api.monitors().then((d) => setActiveMonitor(d.selected)).catch(() => {});
  }, []);

  const run = async (command, args) => {
    try {
      await call(command, args);
      return true;
    } catch (e) {
      notify(String(e?.message || e));
      return false;
    }
  };

  const handleToggleSession = async () => {
    if (await run(recording ? 'stop_session' : 'start_session')) onChanged();
  };

  const handleDeleteSession = async (id) => {
    if (await run('delete_clip', { id })) onChanged();
    setConfirmDeleteId(null);
  };

  const formatTimer = (totalSeconds) => {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return `${h > 0 ? h + ':' : ''}${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="p-8 space-y-8 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-gray-800/80 pb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center space-x-2.5">
            <Disc className={`w-6 h-6 ${recording ? 'text-red-500 animate-pulse' : 'text-brand-400'}`} />
            <span>Tam Oturum & Maç Kaydı (Longplay)</span>
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            Kısa kliplerin ötesinde; tüm maçı veya yayın oturumunuzu kesintisiz kaydedin, anında silin veya yönetin.
          </p>
        </div>

        <button
          onClick={onSettings}
          className="px-4 py-2 rounded-xl text-xs font-bold flex items-center space-x-2 transition border bg-gray-900 text-gray-300 border-gray-800 hover:border-gray-700"
        >
          <Sliders className="w-4 h-4" />
          <span>Kayıt & Kalite Ayarları</span>
        </button>
      </div>

      {/* Live Recording Control Console */}
      <div className="p-6 rounded-2xl bg-gradient-to-r from-gray-900 via-brand-950/30 to-gray-900 border border-gray-800 shadow-2xl flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="flex items-center space-x-4">
          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center border shadow-xl ${
            recording 
              ? 'bg-red-500/20 text-red-400 border-red-500/40 ring-4 ring-red-500/20 animate-pulse' 
              : 'bg-gray-800 text-gray-400 border-gray-700'
          }`}>
            <Disc className="w-8 h-8" />
          </div>

          <div>
            <div className="flex items-center space-x-2">
              <span className={`w-2.5 h-2.5 rounded-full ${recording ? 'bg-red-500 animate-ping' : 'bg-gray-600'}`} />
              <span className="text-xs font-mono uppercase font-bold text-gray-400">
                {recording ? 'CANLI TAM OTURUM KAYDI' : 'KAYIT BEKLEMEDE'}
              </span>
            </div>
            <div className="text-3xl font-extrabold text-white font-mono mt-0.5 tracking-tight">
              {formatTimer(elapsed)}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-400 mt-1">
              <span>Oyun: <strong className="text-gray-200">{status?.activeGame || 'Tüm Ekran'}</strong></span>
              <span>•</span>
              <span className="flex items-center space-x-1 text-cyan-400 font-medium">
                <Monitor className="w-3.5 h-3.5" />
                <span>{activeMonitor?.name || 'Monitör 1 (Birincil Oyun Ekranı)'}</span>
              </span>
              <span>•</span>
              <span className="text-brand-400 font-mono font-semibold">
                {status?.resolution} @ {status?.fps} FPS
              </span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center space-x-3">
          {recording && (
            <button
              onClick={() => run('add_bookmark', { label: 'Önemli An' })}
              className="px-4 py-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold flex items-center space-x-2 transition active:scale-95 shadow-lg shadow-amber-500/10"
              title="Kayıt sırasında önemli ana Bookmark bırak"
            >
              <Bookmark className="w-4 h-4 fill-amber-300" />
              <span>İşaretçi Bırak (Bookmark)</span>
              <kbd className="ml-1 px-1.5 py-0.5 bg-black/40 rounded text-[10px] font-mono text-amber-200 border border-white/10">F10</kbd>
            </button>
          )}

          <button
            onClick={handleToggleSession}
            className={`px-6 py-3 rounded-xl font-bold text-xs flex items-center space-x-2 shadow-xl transition active:scale-95 ${
              recording
                ? 'bg-red-600 hover:bg-red-500 text-white shadow-red-600/30'
                : 'bg-brand-600 hover:bg-brand-500 text-on-brand shadow-brand-600/30'
            }`}
          >
            {recording ? (
              <>
                <Square className="w-4 h-4 fill-white" />
                <span>Kaydı Bitir & Kaydet</span>
              </>
            ) : (
              <>
                <Disc className="w-4 h-4" />
                <span>Tam Oturum Kaydını Başlat</span>
                <kbd className="ml-1 px-1.5 py-0.5 bg-black/40 rounded text-[10px] font-mono text-brand-200 border border-white/10">F9</kbd>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Active Bookmarks List */}
      {recording && bookmarks.length > 0 && (
        <div className="p-4 rounded-xl bg-gray-900 border border-gray-800 space-y-2">
          <h3 className="text-xs font-bold text-amber-400 flex items-center space-x-1.5">
            <Bookmark className="w-3.5 h-3.5" />
            <span>Bu Oturumda Bırakılan İşaretçiler ({bookmarks.length})</span>
          </h3>
          <EventBar marks={bookmarks} duration={elapsed} />
          <div className="flex flex-wrap gap-2">
            {bookmarks.map((bm, i) => (
              <span key={i} className="px-2.5 py-1 rounded-lg bg-gray-800 border border-gray-700 text-[11px] font-mono text-gray-300">
                <MarkerIcon marker={{ kind: bm.kind || 'bookmark', label: bm.label }} size={14} className="mr-1" />
                {bm.label}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Past Sessions List */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-white tracking-tight flex items-center space-x-2">
            <Layers className="w-4 h-4 text-brand-400" />
            <span>Kaydedilen Oturumlar & Maçlar ({sessions.length})</span>
          </h2>
          <span className="text-xs text-gray-400">
            Disk üzerindeki tam oturum videolarınızı buradan izleyebilir, indirebilir veya silebilirsiniz.
          </span>
        </div>

        {sessions.length === 0 ? (
          <div className="text-center py-16 bg-gray-900/40 rounded-2xl border border-dashed border-gray-800 text-xs text-gray-400">
            Henüz kayıtlı tam oturum bulunmuyor. F9 tuşuna basarak veya yukarıdaki butona tıklayarak dilediğiniz zaman başlatabilirsiniz.
          </div>
        ) : (
          <div className="space-y-3">
            {sessions.map((sess) => (
              <div
                key={sess.id}
                className="p-4 rounded-2xl bg-gray-900/80 border border-gray-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 hover:border-gray-700 transition"
              >
                <div>
                  <div className="flex items-center space-x-2">
                    <Film className="w-4 h-4 text-brand-400" />
                    <h3 className="text-sm font-bold text-white">{sess.title}</h3>
                  </div>
                  
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-400 mt-1.5 font-mono">
                    <span className="flex items-center space-x-1">
                      <Clock className="w-3 h-3 text-gray-400" />
                      <span>{formatTimer(sess.duration)}</span>
                    </span>
                    <span>•</span>
                    <span className="flex items-center space-x-1 text-cyan-400">
                      <HardDrive className="w-3 h-3" />
                      <span>{(sess.fileSize / 1024 / 1024).toFixed(1)} MB</span>
                    </span>
                    {sess.bookmarks?.length > 0 && (
                      <>
                        <span>•</span>
                        <span className="text-amber-400 font-semibold">{sess.bookmarks.length} İşaretçi</span>
                      </>
                    )}
                  </div>
                  <div className="mt-2 w-full max-w-xl">
                    <EventBar marks={sess.markers?.length ? sess.markers : sess.bookmarks} duration={sess.duration} />
                  </div>
                  {splitNote[sess.id] && <p className="mt-1.5 text-[11px] text-lime-300/90">{splitNote[sess.id]}</p>}
                </div>

                <div className="flex items-center space-x-2">
                  <button
                    onClick={() => splitSession(sess.id)}
                    disabled={splitting === sess.id}
                    title="Kaydı, süresi içinde oynanan maçlara göre ayrı kliplere böler (asıl kayıt kalır). Maç verisi olan oyunlarda çalışır."
                    className="px-3.5 py-1.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-semibold flex items-center space-x-1.5 transition disabled:opacity-50"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    <span>{splitting === sess.id ? 'Bölünüyor…' : 'Maçlara böl'}</span>
                  </button>
                  <a
                    href={sess.videoUrl}
                    download
                    className="px-3.5 py-1.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-semibold flex items-center space-x-1.5 transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>İndir</span>
                  </a>

                  {confirmDeleteId === sess.id ? (
                    <div className="flex items-center space-x-1.5 bg-red-950/40 p-1 rounded-xl border border-red-800/60">
                      <span className="text-[11px] text-red-300 font-bold px-1.5">Silinsin mi?</span>
                      <button
                        onClick={() => handleDeleteSession(sess.id)}
                        className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white text-[11px] font-bold transition"
                      >
                        Evet, Sil
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-[11px] transition"
                      >
                        İptal
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmDeleteId(sess.id)}
                      className="px-3 py-1.5 rounded-xl bg-gray-800/80 hover:bg-red-500/20 text-gray-400 hover:text-red-400 border border-transparent hover:border-red-500/30 text-xs font-semibold flex items-center space-x-1.5 transition"
                      title="Bu oturum kaydını diskten kalıcı olarak sil"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Sil</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
