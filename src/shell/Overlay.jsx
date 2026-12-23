import React, { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { X, Link2, Trash2, Star, Scissors, Check, Film, Gauge, Camera, Bookmark, Disc, Zap, HardDrive, Clock, Gamepad2 } from 'lucide-react';
import { api } from '../bridge';
import { call, desktop, formatBytes, formatClock, timeAgo } from '../lib/desktop';
import { closeWhenHidden, onShown, pollShown } from '../lib/events';

// FAZ M6 · Oyun içi pano: kayıt durumu, oynama süresi, depolama, kalite ve tıklanabilir kısayol eylemleri.
function since(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '—';
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} sa ${m} dk` : `${m} dk`;
}

function Dashboard({ onStatus, close }) {
  const [snap, setSnap] = useState(null);
  const [storage, setStorage] = useState(null);
  const [, tick] = useState(0);
  const load = () => {
    call('snapshot').then(setSnap).catch(() => {});
    desktop.storage().then(setStorage).catch(() => {});
  };
  useEffect(() => {
    load();
    const stop = pollShown(() => { desktop.storage().then(setStorage).catch(() => {}); tick((n) => n + 1); }, 5000);
    const off = listen('live', (e) => setSnap((s) => (s ? { ...s, live: e.payload } : s)));
    const back = onShown((now) => { if (now) load(); });
    return () => { stop(); back(); off.then((f) => f()).catch(() => {}); };
  }, []);
  const live = snap?.live || {};
  const s = snap?.settings || {};
  const session = live.mode === 'session';
  const recording = live.mode !== 'idle' && live.mode;
  const act = async (label, job) => {
    try {
      onStatus(await job());
      load();
    } catch (e) {
      onStatus(String(e));
    }
  };
  const actions = [
    { icon: Zap, label: 'Klip al', key: s.clipHotkey, run: () => act('clip', async () => { const c = await call('save_instant_clip', { seconds: s.clipSeconds || 30 }); return `Klip kaydedildi: ${c.title}`; }) },
    { icon: Camera, label: 'Ekran görüntüsü', key: s.shotHotkey, run: () => act('shot', async () => { await call('hide_overlay'); await new Promise((r) => setTimeout(r, 300)); await call('take_screenshot'); return 'Ekran görüntüsü alındı'; }) },
    { icon: Disc, label: session ? 'Uzun kaydı bitir' : 'Uzun kayıt başlat', key: s.sessionHotkey, run: () => act('session', async () => { await call(session ? 'stop_session' : 'start_session'); return session ? 'Uzun kayıt bitti' : 'Uzun kayıt başladı'; }) },
    { icon: Bookmark, label: 'Yer imi', key: s.markHotkey, run: () => act('mark', async () => { await call('add_bookmark', { label: 'Yer imi' }); return 'Yer imi eklendi'; }) },
  ];
  const quality = [s.resolution || '—', `${s.fps || '—'} FPS`, `${s.bitrateMbps || '—'} Mbps`, s.encoder || 'otomatik kodlayıcı'];
  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-white/5 p-4">
          <div className="text-[11px] text-white/50 flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full ${session ? 'bg-red-500 animate-pulse' : recording ? 'bg-lime-400' : 'bg-white/30'}`} /> Kayıt</div>
          <div className="mt-1 text-[15px] font-bold text-white">{session ? `Uzun kayıt · ${formatClock(live.sessionSeconds || 0)}` : recording ? `Anlık tekrar · ${live.bufferSeconds || 0} sn` : 'Kapalı'}</div>
          <div className="text-[11px] text-white/50 truncate" title={live.message}>{live.message || ''}</div>
        </div>
        <div className="rounded-xl bg-white/5 p-4">
          <div className="text-[11px] text-white/50 flex items-center gap-1.5"><Gamepad2 className="w-3.5 h-3.5" /> Oyun</div>
          <div className="mt-1 text-[15px] font-bold text-white truncate">{live.game || '—'}</div>
          <div className="text-[11px] text-white/50 flex items-center gap-1"><Clock className="w-3 h-3" /> {since(live.gameSince)} oynandı</div>
        </div>
        <div className="rounded-xl bg-white/5 p-4">
          <div className="text-[11px] text-white/50 flex items-center gap-1.5"><HardDrive className="w-3.5 h-3.5" /> Depolama</div>
          <div className="mt-1 text-[15px] font-bold text-white">{storage ? formatBytes(storage.bytes) : '—'}{storage?.limitBytes ? <span className="text-white/50 font-normal"> / {formatBytes(storage.limitBytes)}</span> : null}</div>
          <div className="text-[11px] text-white/50">{storage?.freeBytes ? `${formatBytes(storage.freeBytes)} boş` : ''}</div>
        </div>
        <div className="rounded-xl bg-white/5 p-4">
          <div className="text-[11px] text-white/50 flex items-center gap-1.5"><Gauge className="w-3.5 h-3.5" /> Kalite</div>
          <div className="mt-1 text-[15px] font-bold text-white">{quality.slice(0, 2).join(' · ')}</div>
          <div className="text-[11px] text-white/50 truncate">{quality.slice(2).join(' · ')} · {s.recordingMode === 'session' ? 'Uzun kayıt modu' : 'Klip modu'}</div>
        </div>
      </div>
      <div>
        <div className="text-[12px] font-bold text-white/70 mb-2">Kısayol eylemleri</div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {actions.map((a) => (
            <button key={a.label} onClick={a.run} className="rounded-xl bg-white/5 hover:bg-lime-400/15 hover:ring-1 hover:ring-lime-400/50 p-4 text-left transition">
              <a.icon className="w-5 h-5 text-lime-400" />
              <div className="mt-2 text-[13px] font-bold text-white">{a.label}</div>
              {a.key && <div className="mt-0.5 inline-block rounded bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-white/60">{a.key}</div>}
            </button>
          ))}
        </div>
      </div>
      {(live.feed || []).length > 0 && (
        <div>
          <div className="text-[12px] font-bold text-white/70 mb-2">Bu oturumda yakalananlar</div>
          <div className="flex flex-wrap gap-1.5">
            {live.feed.slice(0, 16).map((f, i) => <span key={i} className="rounded-full bg-white/5 px-2.5 py-1 text-[11px] text-white/70">{f.title || f.label || f.kind}</span>)}
          </div>
        </div>
      )}
      <p className="text-[11px] text-white/50">Pano ve kaplama kayda girmez. Aç/kapat: {s.overlayHotkey || 'Alt+X'} · Esc kapatır.</p>
    </div>
  );
}
import { MarkerIcon, releaseVideo } from './eventMarkers';
import logo from '../assets/logo.png';

// Oyun içi kaplama: oyundan çıkmadan son klipleri izle, kırp, sil, linkini kopyala.
// Ayrı bir saydam pencerede açılır (Rust: toggle_overlay); Esc veya boş alana tıklama kapatır.
export default function Overlay() {
  const [clips, setClips] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [trim, setTrim] = useState([0, 0]);
  const [duration, setDuration] = useState(0);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState(() => {
    try { return localStorage.getItem('axt.overlay.tab') || 'clips'; } catch { return 'clips'; }
  });
  const [dashOn, setDashOn] = useState(true);
  // Oyunda sık açılıp kapanır; hemen kapatılırsa her açılış pencereyi yeniden kurar.
  useEffect(() => closeWhenHidden(300000), []);
  useEffect(() => {
    call('snapshot').then((snap) => {
      const game = snap?.live?.game || '';
      const profile = (snap?.settings?.gameProfiles || []).find((p) => p.game && p.game.toLowerCase() === game.toLowerCase());
      const show = profile?.showDashboard != null ? !!profile.showDashboard : snap?.settings?.showDashboard !== false;
      setDashOn(show);
      if (!show) setTab('clips');
    }).catch(() => {});
  }, []);
  const pickTab = (t) => {
    setTab(t);
    try { localStorage.setItem('axt.overlay.tab', t); } catch {}
  };
  const videoRef = useRef(null);
  const selected = clips.find((c) => c.id === selectedId) || clips[0];

  const load = async () => {
    try {
      const recent = (await api.library()).clips
        .filter((c) => c.kind === 'clip' || c.kind === 'trim')
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 12);
      setClips(recent);
    } catch {
      setClips([]);
    }
  };

  const close = () => {
    videoRef.current?.pause();
    call('hide_overlay').catch(() => {});
  };

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    load();
    const unlisten = [listen('overlay-shown', () => { setSelectedId(null); setStatus(''); load(); }), listen('clip-saved', load)];
    const key = (e) => e.key === 'Escape' && close();
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      unlisten.forEach((p) => p.then((off) => off()).catch(() => {}));
    };
  }, []);

  useEffect(() => {
    const el = videoRef.current;
    setStatus('');
    setTrim([0, selected?.duration || 0]);
    setDuration(selected?.duration || 0);
    return () => releaseVideo(el);
  }, [selected?.id]);

  const run = async (label, job) => {
    setBusy(label);
    try {
      setStatus(await job());
    } catch (e) {
      setStatus(String(e));
    } finally {
      setBusy('');
    }
  };

  const copyLink = () => run('link', async () => {
    let url = selected.shareUrl;
    if (!url) {
      const snap = await call('snapshot');
      const shared = await call('share_clip', { id: selected.id, privacy: '', expiryDays: snap.settings.shareExpiryDays || 0 });
      url = shared.shareUrl;
      await load();
    }
    await call('copy_text', { text: url });
    return 'Link panoya kopyalandı';
  });

  const remove = () => run('delete', async () => {
    await call('delete_clip', { id: selected.id });
    setSelectedId(null);
    await load();
    return 'Klip silindi';
  });

  const saveTrim = () => run('trim', async () => {
    await desktop.trim(selected.id, trim[0], trim[1]);
    await load();
    return 'Kırpılan klip kaydedildi';
  });

  const favorite = () => run('fav', async () => {
    const raw = await desktop.favorite(selected.id);
    setClips((list) => list.map((c) => (c.id === selected.id ? { ...c, favorite: raw.favorite } : c)));
    return raw.favorite ? 'Favorilere eklendi' : 'Favorilerden çıkarıldı';
  });

  const trimmed = duration > 0 && (trim[0] > 0.25 || trim[1] < duration - 0.25);

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-10 select-none" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="w-full max-w-6xl h-full max-h-[720px] flex rounded-2xl overflow-hidden bg-gray-950/95 ring-1 ring-white/10 shadow-2xl">
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex items-center justify-between px-5 py-3 border-b border-white/10">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <img src={logo} alt="" className="w-5 h-5 rounded" /> AxT Capture
              <div className="ml-3 flex rounded-lg bg-white/5 p-0.5">
                {[['dash', 'Pano'], ['clips', 'Son klipler']].filter(([id]) => id !== 'dash' || dashOn).map(([id, l]) => (
                  <button key={id} onClick={() => pickTab(id)} className={`h-7 px-3 rounded-md text-[12px] font-semibold ${tab === id ? 'bg-white/15 text-white' : 'text-white/50 hover:text-white'}`}>{l}</button>
                ))}
              </div>
              {tab === 'dash' && status && <span className="ml-3 text-[12px] font-normal text-lime-300">{status}</span>}
            </div>
            <button onClick={close} className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white" title="Kapat (Esc)">
              <X className="w-4 h-4" />
            </button>
          </div>
          {tab === 'dash' ? (
            <Dashboard onStatus={setStatus} close={close} />
          ) : selected ? (
            <>
              <div className="relative flex-1 min-h-0 bg-black">
                <video
                  key={selected.id}
                  ref={videoRef}
                  src={selected.videoUrl}
                  autoPlay
                  controls
                  className="absolute inset-0 w-full h-full object-contain"
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration;
                    if (Number.isFinite(d) && d > 0) {
                      setDuration(d);
                      setTrim([0, d]);
                    }
                  }}
                />
              </div>
              <div className="px-5 py-3 space-y-3 border-t border-white/10">
                <div className="flex items-center gap-3 text-[11px] text-white/60">
                  <span className="w-14 tabular-nums">{formatClock(trim[0])}</span>
                  <div className="relative flex-1 h-6">
                    {(selected.markers || []).map((m, i) => (
                      <span key={i} className="absolute top-0 -translate-x-1/2" style={{ left: `${(m.seconds / (duration || 1)) * 100}%` }}>
                        <MarkerIcon marker={m} size={14} />
                      </span>
                    ))}
                  </div>
                  <span className="w-14 text-right tabular-nums">{formatClock(trim[1])}</span>
                </div>
                <div className="flex items-center gap-3">
                  <input type="range" min="0" max={duration || 0} step="0.1" value={trim[0]} onChange={(e) => setTrim(([, end]) => [Math.min(Number(e.target.value), end - 0.5), end])} className="flex-1 accent-lime-400" title="Başlangıç" />
                  <input type="range" min="0" max={duration || 0} step="0.1" value={trim[1]} onChange={(e) => setTrim(([start]) => [start, Math.max(Number(e.target.value), start + 0.5)])} className="flex-1 accent-lime-400" title="Bitiş" />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button disabled={!!busy} onClick={copyLink} className="flex items-center gap-1.5 h-9 px-4 rounded-lg bg-lime-400 text-black text-[13px] font-bold disabled:opacity-50">
                    <Link2 className="w-4 h-4" /> {busy === 'link' ? 'Yükleniyor…' : selected.shareUrl ? 'Linki kopyala' : 'Yükle ve linki kopyala'}
                  </button>
                  <button disabled={!trimmed || !!busy} onClick={saveTrim} className="flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-[13px] font-semibold text-white disabled:opacity-35">
                    <Scissors className="w-4 h-4" /> {trimmed ? `Kırp (${formatClock(trim[1] - trim[0])})` : 'Kırp'}
                  </button>
                  <button disabled={!!busy} onClick={favorite} className="flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-[13px] font-semibold text-white">
                    <Star className={`w-4 h-4 ${selected.favorite ? 'text-yellow-300 fill-yellow-300' : ''}`} /> Favori
                  </button>
                  <button disabled={!!busy} onClick={remove} className="flex items-center gap-1.5 h-9 px-3 rounded-lg text-white/70 hover:text-red-300 hover:bg-red-500/10 text-[13px]">
                    <Trash2 className="w-4 h-4" /> Sil
                  </button>
                  {status && (
                    <span className="ml-auto flex items-center gap-1.5 text-[12px] text-white/80">
                      <Check className="w-3.5 h-3.5 text-lime-400" /> {status}
                    </span>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-white/50 text-sm">Henüz klip yok. Oyunda kısayolla klip al.</div>
          )}
        </div>
        {tab === 'clips' && <aside className="w-[320px] shrink-0 border-l border-white/10 overflow-y-auto p-3 space-y-2">
          {clips.map((clip) => (
            <button
              key={clip.id}
              onClick={() => setSelectedId(clip.id)}
              className={`w-full flex gap-3 p-2 rounded-xl text-left transition ${clip.id === selected?.id ? 'bg-white/10 ring-1 ring-lime-400/60' : 'hover:bg-white/5'}`}
            >
              <div className="relative w-28 aspect-video rounded-lg overflow-hidden bg-white/5 shrink-0">
                {clip.thumbnailUrl && <img src={clip.thumbnailUrl} alt="" className="w-full h-full object-cover" />}
                <span className="absolute bottom-1 right-1 px-1 rounded bg-black/70 text-[10px] text-white">{formatClock(clip.duration)}</span>
              </div>
              <div className="min-w-0">
                <p className="text-[12px] font-semibold text-white line-clamp-2">{clip.title}</p>
                <p className="text-[11px] text-white/50 mt-0.5">{timeAgo(clip.createdAt)}</p>
                {clip.shareUrl && <p className="text-[10px] text-lime-300 mt-0.5 flex items-center gap-1"><Link2 className="w-3 h-3" /> paylaşıldı</p>}
              </div>
            </button>
          ))}
        </aside>}
      </div>
    </div>
  );
}
