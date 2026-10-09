import React, { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { X, Link2, Trash2, Star, Scissors, Check, Film } from 'lucide-react';
import { call, desktop, formatClock, timeAgo } from '../lib/desktop';
import { MarkerIcon, releaseVideo } from './eventMarkers';

// Oyun içi kaplama: oyundan çıkmadan son klipleri izle, kırp, sil, linkini kopyala.
// Ayrı bir saydam pencerede açılır (Rust: toggle_overlay); Esc veya boş alana tıklama kapatır.
export default function Overlay() {
  const [clips, setClips] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [trim, setTrim] = useState([0, 0]);
  const [duration, setDuration] = useState(0);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState('');
  const videoRef = useRef(null);
  const selected = clips.find((c) => c.id === selectedId) || clips[0];

  const load = async () => {
    try {
      const list = await fetch('/api/clips').then((r) => r.json());
      const recent = (Array.isArray(list) ? list : [])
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
      <div className="w-full max-w-6xl h-full max-h-[720px] flex rounded-2xl overflow-hidden bg-[#111113]/95 ring-1 ring-white/10 shadow-2xl">
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex items-center justify-between px-5 py-3 border-b border-white/10">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <Film className="w-4 h-4 text-lime-400" /> AxT Capture
              <span className="text-white/40 font-normal">· son klipler</span>
            </div>
            <button onClick={close} className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white" title="Kapat (Esc)">
              <X className="w-4 h-4" />
            </button>
          </div>
          {selected ? (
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
        <aside className="w-[320px] shrink-0 border-l border-white/10 overflow-y-auto p-3 space-y-2">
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
                <p className="text-[11px] text-white/45 mt-0.5">{timeAgo(clip.createdAt)}</p>
                {clip.shareUrl && <p className="text-[10px] text-lime-300 mt-0.5 flex items-center gap-1"><Link2 className="w-3 h-3" /> paylaşıldı</p>}
              </div>
            </button>
          ))}
        </aside>
      </div>
    </div>
  );
}
