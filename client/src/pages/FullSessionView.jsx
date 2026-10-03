import React, { useState, useEffect } from 'react';
import { 
  Disc, 
  Square, 
  Bookmark, 
  Clock, 
  HardDrive, 
  Play, 
  Download, 
  Calendar, 
  Layers, 
  Sparkles,
  Monitor
} from 'lucide-react';

export default function FullSessionView({ activeGame }) {
  const [sessionStatus, setSessionStatus] = useState({ isRecording: false, durationSeconds: 0, bookmarks: [] });
  const [sessions, setSessions] = useState([]);
  const [elapsed, setElapsed] = useState(0);
  const [activeMonitor, setActiveMonitor] = useState(null);

  const fetchStatus = async () => {
    try {
      const res = await fetch('/api/session/status');
      const data = await res.json();
      setSessionStatus(data);
      if (data.isRecording) {
        setElapsed(data.durationSeconds || 0);
      }
    } catch (e) {
      console.warn(e);
    }
  };

  const fetchSessions = async () => {
    try {
      const res = await fetch('/api/sessions');
      const data = await res.json();
      setSessions(data || []);
    } catch (e) {
      console.warn(e);
    }
  };

  useEffect(() => {
    fetchStatus();
    fetchSessions();
    fetch('/api/monitors')
      .then(r => r.json())
      .then(d => setActiveMonitor(d.selected))
      .catch(console.error);

    const interval = setInterval(() => {
      fetchStatus();
    }, 2000);

    return () => clearInterval(interval);
  }, []);

  // Real-time counter when recording
  useEffect(() => {
    let timer = null;
    if (sessionStatus.isRecording) {
      timer = setInterval(() => {
        setElapsed(prev => prev + 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [sessionStatus.isRecording]);

  const handleToggleSession = async () => {
    if (sessionStatus.isRecording) {
      // Stop
      const res = await fetch('/api/session/stop', { method: 'POST' });
      const data = await res.json();
      fetchStatus();
      fetchSessions();
    } else {
      // Start
      const res = await fetch('/api/session/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game: activeGame || 'Genel PC Oyun Oturumu' })
      });
      fetchStatus();
    }
  };

  const handleDropBookmark = async () => {
    if (!sessionStatus.isRecording) return;
    try {
      await fetch('/api/session/bookmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'Önemli An' })
      });
      fetchStatus();
    } catch (e) {
      console.error(e);
    }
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
      <div className="border-b border-slate-800/80 pb-5">
        <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center space-x-2.5">
          <Disc className={`w-6 h-6 ${sessionStatus.isRecording ? 'text-red-500 animate-pulse' : 'text-indigo-400'}`} />
          <span>Tam Oturum & Maç Kaydı (Longplay)</span>
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Kısa kliplerin ötesinde; tüm maçı veya yayın oturumunuzu kesintisiz kaydedin ve canlı Bookmark (işaretçi) bırakın.
        </p>
      </div>

      {/* Live Recording Control Console */}
      <div className="p-6 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950/30 to-slate-900 border border-slate-800 shadow-2xl flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="flex items-center space-x-4">
          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center border shadow-xl ${
            sessionStatus.isRecording 
              ? 'bg-red-500/20 text-red-400 border-red-500/40 ring-4 ring-red-500/20 animate-pulse' 
              : 'bg-slate-800 text-slate-400 border-slate-700'
          }`}>
            <Disc className="w-8 h-8" />
          </div>

          <div>
            <div className="flex items-center space-x-2">
              <span className={`w-2.5 h-2.5 rounded-full ${sessionStatus.isRecording ? 'bg-red-500 animate-ping' : 'bg-slate-600'}`} />
              <span className="text-xs font-mono uppercase font-bold text-slate-400">
                {sessionStatus.isRecording ? 'CANLI TAM OTURUM KAYDI' : 'KAYIT BEKLEMEDE'}
              </span>
            </div>
            <div className="text-3xl font-extrabold text-white font-mono mt-0.5 tracking-tight">
              {formatTimer(elapsed)}
            </div>
            <div className="flex items-center space-x-2 text-xs text-slate-400 mt-1">
              <span>Oyun: <strong className="text-slate-200">{activeGame || 'Tüm Ekran'}</strong></span>
              <span>•</span>
              <span className="flex items-center space-x-1 text-cyan-400 font-medium">
                <Monitor className="w-3.5 h-3.5" />
                <span>{activeMonitor?.name || 'Monitör 1 (Birincil Oyun Ekranı)'}</span>
              </span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center space-x-3">
          {sessionStatus.isRecording && (
            <button
              onClick={handleDropBookmark}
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
              sessionStatus.isRecording
                ? 'bg-red-600 hover:bg-red-500 text-white shadow-red-600/30'
                : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/30'
            }`}
          >
            {sessionStatus.isRecording ? (
              <>
                <Square className="w-4 h-4 fill-white" />
                <span>Kaydı Bitir & Kaydet</span>
              </>
            ) : (
              <>
                <Disc className="w-4 h-4" />
                <span>Tam Oturum Kaydını Başlat</span>
                <kbd className="ml-1 px-1.5 py-0.5 bg-black/40 rounded text-[10px] font-mono text-indigo-200 border border-white/10">F9</kbd>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Active Bookmarks List */}
      {sessionStatus.isRecording && sessionStatus.bookmarks?.length > 0 && (
        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
          <h3 className="text-xs font-bold text-amber-400 flex items-center space-x-1.5">
            <Bookmark className="w-3.5 h-3.5" />
            <span>Bu Oturumda Bırakılan İşaretçiler ({sessionStatus.bookmarks.length})</span>
          </h3>
          <div className="flex flex-wrap gap-2">
            {sessionStatus.bookmarks.map((bm, i) => (
              <span key={i} className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-[11px] font-mono text-slate-300">
                📌 {bm.label}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Past Sessions List */}
      <div className="space-y-4">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center space-x-2">
          <Layers className="w-4 h-4 text-indigo-400" />
          <span>Kaydedilen Oturumlar & Maçlar ({sessions.length})</span>
        </h2>

        {sessions.length === 0 ? (
          <div className="text-center py-16 bg-slate-900/40 rounded-2xl border border-dashed border-slate-800 text-xs text-slate-500">
            Henüz tam oturum kaydı bulunmuyor.
          </div>
        ) : (
          <div className="space-y-3">
            {sessions.map((sess) => (
              <div
                key={sess.id}
                className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 hover:border-slate-700 transition"
              >
                <div>
                  <h3 className="text-sm font-bold text-white">{sess.title}</h3>
                  <div className="flex items-center space-x-3 text-xs text-slate-400 mt-1 font-mono">
                    <span className="flex items-center space-x-1">
                      <Clock className="w-3 h-3 text-slate-500" />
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
                </div>

                <div className="flex items-center space-x-2">
                  <a
                    href={sess.videoUrl}
                    download
                    className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center space-x-1.5 transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>İndir</span>
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
