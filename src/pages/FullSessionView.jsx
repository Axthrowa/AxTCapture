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
  Monitor,
  Trash2,
  Sliders,
  Settings,
  Check,
  AlertTriangle,
  Film,
  Scissors
} from 'lucide-react';
import { desktop } from '../lib/desktop';
import { MarkerIcon, markerStyle } from '../shell/eventMarkers';

function EventBar({ marks = [], duration = 0 }) {
  const span = Math.max(duration || 0, ...marks.map((m) => Number(m.seconds) || 0), 1);
  if (!marks.length) return null;
  return (
    <div className="relative h-8 rounded-lg bg-slate-950 border border-slate-800">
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

export default function FullSessionView({ activeGame }) {
  const [sessionStatus, setSessionStatus] = useState({ isRecording: false, durationSeconds: 0, bookmarks: [] });
  const [sessions, setSessions] = useState([]);
  const [elapsed, setElapsed] = useState(0);
  const [activeMonitor, setActiveMonitor] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [showConfig, setShowConfig] = useState(false);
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

  // Quality & Encoding Settings
  const [resolution, setResolution] = useState('2560x1440');
  const [fps, setFps] = useState(60);
  const [bitrate, setBitrate] = useState('30M');
  const [encoder, setEncoder] = useState('av1_nvenc');
  const [cq, setCq] = useState(23);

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
      .then(d => {
        if (d.selected) setActiveMonitor(d.selected);
      })
      .catch(console.error);

    fetch('/api/config')
      .then(r => r.json())
      .then(cfg => {
        if (cfg.session) {
          if (cfg.session.resolution) setResolution(cfg.session.resolution);
          if (cfg.session.fps) setFps(cfg.session.fps);
          if (cfg.session.bitrate) setBitrate(cfg.session.bitrate);
          if (cfg.session.encoder) setEncoder(cfg.session.encoder);
          if (cfg.session.cq) setCq(cfg.session.cq);
        } else if (cfg.video) {
          if (cfg.video.resolution) setResolution(cfg.video.resolution);
          if (cfg.video.fps) setFps(cfg.video.fps);
          if (cfg.video.encoder) setEncoder(cfg.video.encoder);
        }
      })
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
      // Start with selected quality settings
      const res = await fetch('/api/session/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          game: activeGame || 'Genel PC Oyun Oturumu',
          resolution,
          fps,
          bitrate,
          encoder,
          cq
        })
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

  const handleDeleteSession = async (sessionId) => {
    try {
      const res = await fetch(`/api/session/${sessionId}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setSessions(prev => prev.filter(s => s.id !== sessionId));
        setConfirmDeleteId(null);
      }
    } catch (e) {
      console.error('Delete session error:', e);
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
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-800/80 pb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center space-x-2.5">
            <Disc className={`w-6 h-6 ${sessionStatus.isRecording ? 'text-red-500 animate-pulse' : 'text-indigo-400'}`} />
            <span>Tam Oturum & Maç Kaydı (Longplay)</span>
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Kısa kliplerin ötesinde; tüm maçı veya yayın oturumunuzu kesintisiz kaydedin, anında silin veya yönetin.
          </p>
        </div>

        <button
          onClick={() => setShowConfig(!showConfig)}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center space-x-2 transition border ${
            showConfig 
              ? 'bg-indigo-600 text-white border-indigo-500' 
              : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
          }`}
        >
          <Sliders className="w-4 h-4" />
          <span>Kayıt & Kalite Ayarları</span>
        </button>
      </div>

      {/* Quality Settings Panel */}
      {showConfig && (
        <div className="p-6 rounded-2xl bg-slate-900/95 border border-indigo-500/40 shadow-2xl space-y-4 animate-in fade-in">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center space-x-2 text-white font-bold text-sm">
              <Settings className="w-4 h-4 text-indigo-400" />
              <span>Oturum Kayıt Parametreleri (FPS, Çözünürlük, Bit Hızı & Kodlayıcı)</span>
            </div>
            <span className="text-[11px] font-mono text-cyan-400 bg-cyan-950/40 px-2.5 py-1 rounded-full border border-cyan-800/40">
              NVIDIA RTX NVENC Donanım Hızlandırmalı
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {/* Resolution */}
            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase block mb-1.5">Çözünürlük</label>
              <select
                value={resolution}
                onChange={(e) => setResolution(e.target.value)}
                disabled={sessionStatus.isRecording}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white font-mono focus:outline-none focus:border-indigo-500 disabled:opacity-50"
              >
                <option value="2560x1440">2560x1440 (2K QHD - Yerel)</option>
                <option value="3840x2160">3840x2160 (4K UHD)</option>
                <option value="1920x1080">1920x1080 (1080p FHD)</option>
                <option value="1280x720">1280x720 (720p HD)</option>
              </select>
            </div>

            {/* FPS */}
            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase block mb-1.5">Kare Hızı (FPS)</label>
              <select
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                disabled={sessionStatus.isRecording}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white font-mono focus:outline-none focus:border-indigo-500 disabled:opacity-50"
              >
                <option value={60}>60 FPS (Akıcı Espor Standardı)</option>
                <option value={120}>120 FPS (Yüksek Yenileme Hızı)</option>
                <option value={144}>144 FPS (Ultra Espor)</option>
                <option value={240}>240 FPS (Maksimum Turnuva)</option>
                <option value={30}>30 FPS (Tasarruf Modu)</option>
              </select>
            </div>

            {/* Bitrate */}
            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase block mb-1.5">Bit Hızı (Bitrate)</label>
              <select
                value={bitrate}
                onChange={(e) => setBitrate(e.target.value)}
                disabled={sessionStatus.isRecording}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white font-mono focus:outline-none focus:border-indigo-500 disabled:opacity-50"
              >
                <option value="15M">15 Mbps (Dengeli / Web)</option>
                <option value="30M">30 Mbps (Yüksek Kalite - Önerilen)</option>
                <option value="50M">50 Mbps (Ultra ESPOR Master)</option>
                <option value="80M">80 Mbps (Kayıpsıza Yakın / Arşiv)</option>
              </select>
            </div>

            {/* Encoder */}
            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase block mb-1.5">Donanım Kodlayıcı</label>
              <select
                value={encoder}
                onChange={(e) => setEncoder(e.target.value)}
                disabled={sessionStatus.isRecording}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white font-mono focus:outline-none focus:border-indigo-500 disabled:opacity-50"
              >
                <option value="av1_nvenc">AV1 NVENC (En Yüksek Kalite / RTX)</option>
                <option value="hevc_nvenc">HEVC / H.265 NVENC</option>
                <option value="h264_nvenc">H.264 NVENC (Evrensel)</option>
              </select>
            </div>

            {/* Quality CQ */}
            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase block mb-1.5">Kalite (CQ Puanı)</label>
              <select
                value={cq}
                onChange={(e) => setCq(Number(e.target.value))}
                disabled={sessionStatus.isRecording}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white font-mono focus:outline-none focus:border-indigo-500 disabled:opacity-50"
              >
                <option value={18}>CQ 18 (Kusursuz / Ultra Net)</option>
                <option value={20}>CQ 20 (Çok Yüksek Kalite)</option>
                <option value={23}>CQ 23 (Dengeli Espor - Varsayılan)</option>
                <option value={26}>CQ 26 (Kompakt Dosya Boyutu)</option>
                <option value={28}>CQ 28 (Maksimum Sıkıştırma)</option>
              </select>
            </div>
          </div>
        </div>
      )}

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
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 mt-1">
              <span>Oyun: <strong className="text-slate-200">{activeGame || 'Tüm Ekran'}</strong></span>
              <span>•</span>
              <span className="flex items-center space-x-1 text-cyan-400 font-medium">
                <Monitor className="w-3.5 h-3.5" />
                <span>{activeMonitor?.name || 'Monitör 1 (Birincil Oyun Ekranı)'}</span>
              </span>
              <span>•</span>
              <span className="text-indigo-400 font-mono font-semibold">
                {resolution} @ {fps} FPS • {bitrate}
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
          <EventBar marks={sessionStatus.bookmarks} duration={elapsed || sessionStatus.durationSeconds} />
          <div className="flex flex-wrap gap-2">
            {sessionStatus.bookmarks.map((bm, i) => (
              <span key={i} className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-[11px] font-mono text-slate-300">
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
            <Layers className="w-4 h-4 text-indigo-400" />
            <span>Kaydedilen Oturumlar & Maçlar ({sessions.length})</span>
          </h2>
          <span className="text-xs text-slate-500">
            Disk üzerindeki tam oturum videolarınızı buradan izleyebilir, indirebilir veya silebilirsiniz.
          </span>
        </div>

        {sessions.length === 0 ? (
          <div className="text-center py-16 bg-slate-900/40 rounded-2xl border border-dashed border-slate-800 text-xs text-slate-500">
            Henüz kayıtlı tam oturum bulunmuyor. F9 tuşuna basarak veya yukarıdaki butona tıklayarak dilediğiniz zaman başlatabilirsiniz.
          </div>
        ) : (
          <div className="space-y-3">
            {sessions.map((sess) => (
              <div
                key={sess.id}
                className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 hover:border-slate-700 transition"
              >
                <div>
                  <div className="flex items-center space-x-2">
                    <Film className="w-4 h-4 text-indigo-400" />
                    <h3 className="text-sm font-bold text-white">{sess.title}</h3>
                  </div>
                  
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 mt-1.5 font-mono">
                    <span className="flex items-center space-x-1">
                      <Clock className="w-3 h-3 text-slate-500" />
                      <span>{formatTimer(sess.duration)}</span>
                    </span>
                    <span>•</span>
                    <span className="flex items-center space-x-1 text-cyan-400">
                      <HardDrive className="w-3 h-3" />
                      <span>{(sess.fileSize / 1024 / 1024).toFixed(1)} MB</span>
                    </span>
                    <span>•</span>
                    <span className="text-slate-300">
                      {sess.resolution || '2560x1440'} @ {sess.fps || 60} FPS
                    </span>
                    {sess.bitrate && (
                      <>
                        <span>•</span>
                        <span className="text-indigo-400 font-semibold">{sess.bitrate}</span>
                      </>
                    )}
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
                    className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center space-x-1.5 transition disabled:opacity-50"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    <span>{splitting === sess.id ? 'Bölünüyor…' : 'Maçlara böl'}</span>
                  </button>
                  <a
                    href={sess.videoUrl}
                    download
                    className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center space-x-1.5 transition"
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
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] transition"
                      >
                        İptal
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmDeleteId(sess.id)}
                      className="px-3 py-1.5 rounded-xl bg-slate-800/80 hover:bg-red-500/20 text-slate-400 hover:text-red-400 border border-transparent hover:border-red-500/30 text-xs font-semibold flex items-center space-x-1.5 transition"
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
