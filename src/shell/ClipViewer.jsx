import React, { useEffect, useMemo, useRef, useState } from 'react';
import logo from '../assets/logo.png';
import {
  Mic,
  X, ChevronLeft, ChevronRight, Play, Pause, Volume2, VolumeX, Maximize, Scissors, FolderOpen, Star,
  Zap, AtSign, Plus, Hash, Monitor, Trash2, Clapperboard, Check, Smartphone,
} from 'lucide-react';
import { call, clipSource, desktop, eventLabel, fileUrl, formatBytes, formatClock, longDate } from '../lib/desktop';
import { useHold } from '../lib/useHold';
import { useFocusTrap } from '../components/ui';
import { slideKey } from '../lib/keys';
import ShareMenu from './ShareMenu';
import { useTrackMixer } from './trackMixer';
import { MarkerIcon, laneMarkers, markerStyle, releaseVideo } from './eventMarkers';

function Avatar({ person, size = 18 }) {
  if (person?.avatar) {
    return <img src={person.avatar} alt="" width={size} height={size} className="rounded-full shrink-0" style={{ width: size, height: size }} />;
  }
  return (
    <span className="rounded-full bg-white/15 shrink-0 flex items-center justify-center text-[9px] font-bold text-white/80" style={{ width: size, height: size }}>
      {(person?.name || '?').slice(0, 1).toUpperCase()}
    </span>
  );
}

function Section({ title, children }) {
  return (
    <div className="space-y-2">
      <p className="text-[11px] font-bold tracking-wide text-white/50">{title}</p>
      {children}
    </div>
  );
}

function AddInput({ placeholder, options, onAdd, onClose, prefix }) {
  const [value, setValue] = useState('');
  const listId = useMemo(() => `opts-${Math.random().toString(36).slice(2)}`, []);
  const submit = () => {
    const v = value.trim();
    if (v) onAdd(v);
    setValue('');
  };
  return (
    <div className="flex items-center gap-1.5">
      <div className="flex-1 flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/10 ring-1 ring-lime-400/40">
        {prefix}
        <input
          autoFocus
          list={listId}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') submit();
            if (e.key === 'Escape') onClose();
          }}
          placeholder={placeholder}
          className="bg-transparent outline-none text-[12px] text-white w-full"
        />
        <datalist id={listId}>
          {options.map((o) => <option key={o} value={o} />)}
        </datalist>
      </div>
      <button onClick={submit} className="h-8 px-2.5 rounded-lg bg-lime-400 text-black text-[12px] font-bold">Ekle</button>
      <button aria-label="Vazgeç" onClick={onClose} className="h-8 px-2 rounded-lg bg-white/10 text-white/70"><X className="w-3.5 h-3.5" /></button>
    </div>
  );
}

function Pill({ children, onRemove, muted, onClick, title }) {
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      title={title}
      onClick={onClick}
      className={`group inline-flex items-center gap-1.5 h-7 pl-1.5 pr-2 rounded-full text-[12px] font-semibold ${
        muted ? 'bg-white/5 text-white/50 hover:bg-white/10 hover:text-white cursor-pointer' : 'bg-white/10 text-white'
      }`}
    >
      {children}
      {onRemove && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          title="Kaldır"
          className="opacity-50 hover:opacity-100"
        >
          <X className="w-3 h-3" />
        </button>
      )}
    </Tag>
  );
}

function Timeline({ clip, duration, time, onSeek, trim, setTrim, reel }) {
  const ref = useRef(null);
  const drag = useRef(null);
  const step = duration <= 40 ? 5 : duration <= 120 ? 10 : duration <= 600 ? 60 : 300;
  const ticks = [];
  for (let t = 0; t <= duration + 0.01; t += step) ticks.push(t);
  const pct = (t) => `${duration ? (t / duration) * 100 : 0}%`;
  const at = (clientX) => {
    const rect = ref.current.getBoundingClientRect();
    return Math.min(duration, Math.max(0, ((clientX - rect.left) / rect.width) * duration));
  };
  useEffect(() => {
    const move = (e) => {
      if (!drag.current) return;
      const t = at(e.clientX);
      if (drag.current === 'start') setTrim(([, end]) => [Math.min(t, end - 0.5), end]);
      else if (drag.current === 'end') setTrim(([start]) => [start, Math.max(t, start + 0.5)]);
      else onSeek(t);
    };
    const up = () => (drag.current = null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  });
  const [start, end] = trim;
  // Klavye: oklar yarım saniye, PageUp/PageDown beş saniye kaydırır.
  const slider = (label, value, min, max, set) => ({
    role: 'slider',
    tabIndex: 0,
    'aria-label': label,
    'aria-valuemin': min,
    'aria-valuemax': max,
    'aria-valuenow': value,
    'aria-valuetext': `${value.toFixed(1)} sn`,
    onKeyDown: (e) => {
      const next = slideKey(e.key, value, { min, max, step: 0.5, page: 5 });
      if (next === null) return;
      e.preventDefault();
      e.stopPropagation();
      set(next);
    },
  });
  const placed = laneMarkers(clip.markers || [], duration);
  const lanes = placed.reduce((n, p) => Math.max(n, p.lane + 1), 0);
  return (
    <div className="select-none">
      <div className="relative h-6 mx-2">
        {ticks.map((t) => (
          <span key={t} className="absolute -translate-x-1/2 text-[11px] text-white/60" style={{ left: pct(t) }}>
            {formatClock(t)}
          </span>
        ))}
      </div>
      <div className="relative h-3 mx-2">
        {Array.from({ length: Math.max(2, Math.floor(duration) + 1) }).map((_, i) => (
          <span key={i} className={`absolute bottom-0 w-px ${i % step === 0 ? 'h-3 bg-white/40' : 'h-1.5 bg-white/15'}`} style={{ left: pct(i) }} />
        ))}
      </div>
      {lanes > 0 && (
        <div className="relative mx-2 mt-1" style={{ height: lanes * 24 + 4 }}>
          {placed.map(({ marker, pct: left, lane }, i) => (
            <button
              key={i}
              title={`${formatClock(marker.seconds)} · ${marker.label || markerStyle(marker).name}`}
              onClick={() => onSeek(Math.max(0, marker.seconds - 2))}
              className="absolute -translate-x-1/2 hover:scale-125 transition-transform"
              style={{ left: `${left}%`, bottom: lane * 24 }}
            >
              <MarkerIcon marker={marker} size={22} dim={time + 0.1 < marker.seconds} />
            </button>
          ))}
        </div>
      )}
      <div
        ref={ref}
        onPointerDown={(e) => {
          drag.current = 'seek';
          onSeek(at(e.clientX));
        }}
        className="relative h-14 mx-2 mt-1 rounded-lg overflow-visible cursor-pointer"
      >
        <div
          className="absolute inset-0 rounded-lg bg-white/5 overflow-hidden"
          style={reel ? { backgroundImage: `url(${reel})`, backgroundSize: '100% 100%' } : undefined}
        >
          {!reel && clip.thumbnailUrl && <img src={clip.thumbnailUrl} alt="" className="w-full h-full object-cover opacity-40" />}
        </div>
        <div className="absolute inset-y-0 left-0 bg-black/65 rounded-l-lg" style={{ width: pct(start) }} />
        <div className="absolute inset-y-0 right-0 bg-black/65 rounded-r-lg" style={{ left: pct(end) }} />
        <div className="absolute inset-y-0 border-y-2 border-white rounded-md pointer-events-none" style={{ left: pct(start), width: `calc(${pct(end)} - ${pct(start)})` }} />
        {['start', 'end'].map((side) => (
          <div
            key={side}
            {...(side === 'start'
              ? slider('Kırpma başlangıcı', start, 0, Math.max(0, end - 0.5), (t) => { setTrim([t, end]); onSeek(t); })
              : slider('Kırpma bitişi', end, Math.min(duration, start + 0.5), duration, (t) => setTrim([start, t])))}
            onPointerDown={(e) => {
              e.stopPropagation();
              drag.current = side;
            }}
            className="absolute -top-0.5 -bottom-0.5 w-3 -ml-1.5 rounded-md bg-white cursor-ew-resize flex items-center justify-center"
            style={{ left: pct(side === 'start' ? start : end) }}
          >
            <span className="w-0.5 h-4 rounded bg-black/50" />
          </div>
        ))}
        {(clip.markers || []).map((m, i) => (
          <button
            key={i}
            title={`${formatClock(m.seconds)} · ${m.label || markerStyle(m).name}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              onSeek(Math.max(0, m.seconds - 2));
            }}
            className="absolute bottom-1 -translate-x-1/2 z-10 hover:scale-110"
            style={{ left: pct(m.seconds) }}
          >
            <MarkerIcon marker={m} size={18} dim={time + 0.1 < m.seconds} />
          </button>
        ))}
        <div {...slider('Oynatma konumu', time, 0, duration, onSeek)} className="absolute -top-3 -bottom-1 w-0.5 -ml-px bg-lime-400 pointer-events-none" style={{ left: pct(time) }}>
          <span className="absolute -top-1 -left-[5px] w-3 h-3 rounded-sm bg-lime-400" />
        </div>
      </div>
    </div>
  );
}

export default function ClipViewer({ clip, index, total, startAt = 0, onClose, onNavigate, onDelete, onChanged, onOpenEditor, onNotify }) {
  const videoRef = useRef(null);
  const box = useRef(null);
  useFocusTrap(box);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(clip.duration || 0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [trim, setTrim] = useState([0, clip.duration || 0]);
  const [reel, setReel] = useState('');
  const [tab, setTab] = useState('details');
  const [title, setTitle] = useState(clip.title);
  const [note, setNote] = useState(clip.notes || '');
  const [adding, setAdding] = useState('');
  const [catalog, setCatalog] = useState({ friends: [], people: [], hashtags: [], albums: [] });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tracksOpen, setTracksOpen] = useState(false);
  const isShot = clip.kind === 'screenshot';

  useEffect(() => {
    setTitle(clip.title);
    setNote(clip.notes || '');
    setTime(0);
    setDuration(clip.duration || 0);
    setTrim([0, clip.duration || 0]);
    setReel('');
    setAdding('');
    setConfirmDelete(false);
    if (!isShot) {
      desktop.filmReel(clip.id).then((path) => setReel(fileUrl(path))).catch(() => {});
    }
    desktop.refreshPeople(clip.id).then((raw) => merge(raw)).catch(() => {});
  }, [clip.id]);

  const mixer = useTrackMixer(videoRef, isShot ? null : clip.path, { volume, muted });

  // Her klipte yeni bir <video> açılır; eskisinin dosya bağlantısı bırakılmazsa birkaç klip
  // sonra yeni videolar yüklenmez. Ses ayarı yeni öğeye taşınır, oynatma açıkça başlatılır.
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return undefined;
    // React geliştirme modunda efekt iki kez çalışır: ilk temizlik kaynağı bırakmışsa geri ver
    if (!el.getAttribute('src') && clip.videoUrl) el.src = clip.videoUrl;
    el.volume = volume;
    el.muted = muted;
    el.play?.().catch(() => {});
    return () => releaseVideo(el);
  }, [clip.id]);

  useEffect(() => {
    desktop.tagCatalog().then(setCatalog).catch(() => {});
  }, []);

  const merge = (raw) => {
    if (!raw) return;
    onChanged({
      ...clip,
      title: raw.title,
      favorite: raw.favorite,
      people: raw.people || [],
      peopleSuggested: raw.peopleSuggested || [],
      hashtags: raw.hashtags || [],
      albums: raw.albums || [],
      notes: raw.coachNote ?? clip.notes,
    });
  };

  const update = async (patch) => {
    try {
      merge(await desktop.updateClip(clip.id, patch));
    } catch (e) {
      onNotify?.(String(e));
    }
  };

  // Klavye: ← → klipler arası, Del sil, Boşluk oynat, Esc kapat.
  useEffect(() => {
    const key = (e) => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName);
      if (typing) return;
      if (e.key === 'ArrowLeft') onNavigate(-1);
      else if (e.key === 'ArrowRight') onNavigate(1);
      else if (e.key === 'Escape') onClose();
      else if (e.key === 'Delete') setConfirmDelete(true);
      else if (e.key === ' ' && videoRef.current && !e.target?.closest?.('button')) {
        e.preventDefault();
        videoRef.current.paused ? videoRef.current.play() : videoRef.current.pause();
      } else return;
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onNavigate, onClose]);

  const seek = (t) => {
    if (videoRef.current) videoRef.current.currentTime = t;
    setTime(t);
  };

  const trimmed = duration > 0 && (trim[0] > 0.25 || trim[1] < duration - 0.25);
  useHold(trimmed || !!adding || title !== clip.title || note !== (clip.notes || ''));
  const saveTrim = async () => {
    try {
      await desktop.trim(clip.id, trim[0], trim[1]);
      onNotify?.('Kırpılan klip kaydedildi');
    } catch (e) {
      onNotify?.(String(e));
    }
  };

  const suggested = clip.peopleSuggested || [];
  const tagged = clip.people || [];
  const personFor = (name) => suggested.find((p) => p.name === name) || catalog.friends.find((p) => p.name === name) || { name };
  const untagged = suggested.filter((p) => !tagged.some((n) => n.toLowerCase() === p.name.toLowerCase()));
  const peopleOptions = [...new Set([...catalog.friends.map((f) => f.name), ...catalog.people])].filter((n) => !tagged.includes(n));
  const sourceLabel = { 'takım': 'Takım arkadaşı', 'lobi': 'Lobi', 'rakip': 'Rakip', 'maç': 'Aynı maç', 'arkadaş': 'Arkadaş' };

  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label={clip.title} tabIndex={-1} className="fixed inset-0 z-[60] flex bg-black/85 backdrop-blur-sm outline-none" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      {/* Sol: oynatıcı ve zaman çizgisi */}
      <div className="flex-1 min-w-0 flex flex-col items-center justify-center px-14 py-6 relative" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
        <button aria-label="Önceki klip" disabled={index <= 0} onClick={() => onNavigate(-1)} className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full text-white/70 hover:text-white hover:bg-white/10 disabled:opacity-20">
          <ChevronLeft className="w-7 h-7" />
        </button>
        <button aria-label="Sonraki klip" disabled={index >= total - 1} onClick={() => onNavigate(1)} className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full text-white/70 hover:text-white hover:bg-white/10 disabled:opacity-20">
          <ChevronRight className="w-7 h-7" />
        </button>

        <div className="w-full max-w-[1280px] rounded-2xl overflow-hidden bg-gray-950 ring-1 ring-white/10">
          <div className="relative bg-black aspect-video group">
            {clip.missing ? (
              <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-center px-8">
                <div className="text-[15px] font-bold text-white">Klip dosyası bulunamadı</div>
                <p className="text-[12px] text-white/50 max-w-md break-all">{clip.path}</p>
                <p className="text-[12px] text-white/50 max-w-md">Dosya silinmiş, taşınmış ya da bağlı olduğu disk takılı değil. Kütüphane kaydını kaldırabilirsin; diskte hiçbir şey silinmez.</p>
                <button onClick={() => onDelete(clip)} className="h-9 px-4 rounded-lg bg-white/10 hover:bg-white/15 text-[12px] font-bold text-white">Kütüphaneden kaldır</button>
              </div>
            ) : isShot ? (
              <img src={clip.videoUrl} alt="" className="w-full h-full object-contain" />
            ) : (
              <>
                <video
                  key={clip.id}
                  ref={videoRef}
                  src={clip.videoUrl}
                  autoPlay
                  className="w-full h-full object-contain"
                  onClick={() => (videoRef.current.paused ? videoRef.current.play() : videoRef.current.pause())}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration;
                    if (Number.isFinite(d) && d > 0) {
                      setDuration(d);
                      setTrim([0, d]);
                      // Maç zaman çizelgesinden gelindiyse o ana atla
                      if (startAt > 0 && startAt < d) e.currentTarget.currentTime = startAt;
                    }
                  }}
                  onTimeUpdate={(e) => {
                    const t = e.currentTarget.currentTime;
                    setTime(t);
                    if (trimmed && t >= trim[1]) {
                      e.currentTarget.currentTime = trim[0];
                    }
                  }}
                />
                <div className="absolute inset-x-0 bottom-0 px-4 pb-2 pt-8 bg-gradient-to-t from-black/80 to-transparent opacity-0 group-hover:opacity-100 transition">
                  <div className="relative h-1 rounded bg-white/25 mb-2 cursor-pointer" onPointerDown={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    seek(((e.clientX - rect.left) / rect.width) * duration);
                  }}>
                    <div className="absolute inset-y-0 left-0 rounded bg-lime-400" style={{ width: `${duration ? (time / duration) * 100 : 0}%` }} />
                    {(clip.markers || []).map((m, i) => (
                      <span key={i} className="absolute -top-[7px] -translate-x-1/2" style={{ left: `${(m.seconds / (duration || 1)) * 100}%` }}>
                        <MarkerIcon marker={m} size={14} dim={time + 0.1 < m.seconds} />
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-3 text-white">
                    <button aria-label={playing ? 'Duraklat' : 'Oynat'} onClick={() => (playing ? videoRef.current.pause() : videoRef.current.play())}>
                      {playing ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white" />}
                    </button>
                    <span className="text-[12px] font-semibold tabular-nums">{formatClock(time)} / {formatClock(duration)}</span>
                    <button aria-label={muted ? 'Sesi aç' : 'Sesi kapat'} onClick={() => {
                      videoRef.current.muted = !muted;
                      setMuted(!muted);
                    }}>
                      {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                    <input aria-label="Ses düzeyi" type="range" min="0" max="1" step="0.05" value={muted ? 0 : volume} onChange={(e) => {
                      const v = Number(e.target.value);
                      videoRef.current.volume = v;
                      videoRef.current.muted = v === 0;
                      setVolume(v);
                      setMuted(v === 0);
                    }} className="w-20 accent-lime-400" />
                    {mixer.tracks.length > 1 && (
                      <div className="relative">
                        <button aria-expanded={tracksOpen} onClick={() => setTracksOpen((o) => !o)} title="Ses izleri" className={`text-[11px] font-bold px-2 h-6 rounded ${mixer.active ? 'bg-lime-400 text-black' : 'bg-white/15 text-white'}`}>
                          İzler {mixer.active ? `${mixer.tracks.length - mixer.off.size}/${mixer.tracks.length}` : ''}
                        </button>
                        {tracksOpen && (
                          <div className="absolute bottom-8 left-0 z-20 w-44 rounded-lg bg-[#16161a] border border-white/10 p-2 space-y-1 shadow-xl">
                            <div className="text-[10px] text-white/50 px-1 pb-1">Duymak istediğin sesler</div>
                            {mixer.tracks.map((t) => (
                              <label key={t.index} className="flex items-center gap-2 px-1 py-1 rounded hover:bg-white/5 cursor-pointer text-[12px]">
                                <input type="checkbox" className="accent-lime-400" checked={!mixer.off.has(t.index)} onChange={() => mixer.toggle(t.index)} />
                                {t.label}
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="flex-1" />
                    <img src={logo} alt="AxT" draggable={false} className="w-5 h-5 rounded opacity-80" />
                    <button aria-label="Tam ekran" onClick={() => videoRef.current?.requestFullscreen?.()}>
                      <Maximize className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {!isShot && (
            <div className="px-3 pt-3 pb-3 space-y-3">
              <Timeline clip={clip} duration={duration} time={time} onSeek={seek} trim={trim} setTrim={setTrim} reel={reel} />
              <div className="flex flex-wrap items-center gap-2 px-2">
                <button onClick={() => onOpenEditor(clip)} className="flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-[12px] font-semibold text-white">
                  <Clapperboard className="w-3.5 h-3.5" /> Düzenleyicide aç
                </button>
                <button
                  onClick={() => onOpenEditor(clip, { layout: 'blur' })}
                  title="9:16 dikey proje, bulanık arka planla"
                  className="flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-[12px] font-semibold text-white"
                >
                  <Smartphone className="w-3.5 h-3.5" /> Dikey kırp
                </button>
                <button disabled={!trimmed} onClick={saveTrim} className="flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-35 text-[12px] font-semibold text-white">
                  <Scissors className="w-3.5 h-3.5" /> {trimmed ? `Kırp (${formatClock(trim[1] - trim[0])})` : 'Kırp'}
                </button>
                <button onClick={() => desktop.reveal(clip.path)} className="flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-[12px] font-semibold text-white">
                  <FolderOpen className="w-3.5 h-3.5" /> Klasörde göster
                </button>
                <ShareMenu clip={clip} onChanged={onChanged} onNotify={onNotify} />
                <div className="flex-1" />
                {confirmDelete ? (
                  <span className="flex items-center gap-2 text-[12px] text-white/80">
                    {clip.external ? 'Kütüphaneden kaldırılsın mı? (dosya silinmez)' : 'Silinsin mi?'}
                    <button onClick={() => onDelete(clip)} className="h-8 px-3 rounded-lg bg-red-500 text-white font-bold">Sil</button>
                    <button autoFocus={true} onClick={() => setConfirmDelete(false)} className="h-8 px-3 rounded-lg bg-white/10 text-white">Vazgeç</button>
                  </span>
                ) : (
                  <button onClick={() => setConfirmDelete(true)} className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-white/60 hover:text-red-300 hover:bg-red-500/10 text-[12px]">
                    <Trash2 className="w-3.5 h-3.5" /> {clip.external ? 'Kütüphaneden kaldır' : 'Sil'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        <p className="mt-3 text-[12px] text-white/50 flex items-center gap-1.5">
          Klipler arasında <kbd className="px-1.5 rounded bg-white/10 text-white/80">←</kbd> ve <kbd className="px-1.5 rounded bg-white/10 text-white/80">→</kbd> ile geç,
          <kbd className="px-1.5 rounded bg-white/10 text-white/80">DEL</kbd> ile sil.
        </p>
      </div>

      {/* Sağ: ayrıntılar */}
      <aside className="w-[380px] shrink-0 bg-gray-950 border-l border-white/10 flex flex-col">
        <div className="flex items-center justify-between px-5 pt-4">
          <div className="flex gap-5 text-[13px] font-semibold">
            {[['details', 'Ayrıntılar'], ['notes', 'Notlar']].map(([id, label]) => (
              <button aria-pressed={tab === id} key={id} onClick={() => setTab(id)} className={`pb-2 border-b-2 ${tab === id ? 'text-white border-white' : 'text-white/50 border-transparent hover:text-white'}`}>
                {label}
              </button>
            ))}
          </div>
          <button aria-label="Kapat" onClick={onClose} className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {tab === 'notes' ? (
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => call('save_coach_note', { id: clip.id, note }).catch(() => {})}
              placeholder="Bu klip hakkında not al…"
              className="w-full h-64 rounded-xl bg-white/5 ring-1 ring-white/10 focus:ring-lime-400/50 outline-none p-3 text-[13px] text-white resize-none"
            />
          ) : (
            <>
              <textarea aria-label="Klip başlığı"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => title.trim() && title !== clip.title && update({ title })}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
                rows={3}
                className="w-full rounded-xl bg-transparent ring-1 ring-white/10 hover:ring-white/20 focus:ring-lime-400/50 outline-none p-3 text-[14px] font-semibold text-white resize-none"
              />
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-white/60">
                <span>{longDate(clip.createdAt)}</span>
                {!isShot && (<><span className="text-white/20">|</span><span>{formatClock(duration)}</span></>)}
                <span className="text-white/20">|</span>
                <span className="flex items-center gap-1 text-white/80">{clipSource(clip) === 'voice' ? <Mic className="w-3.5 h-3.5 text-sky-400" /> : <Zap className="w-3.5 h-3.5 text-lime-400 fill-lime-400" />}{eventLabel(clip)}</span>
                <span className="text-white/20">|</span>
                <button onClick={() => desktop.favorite(clip.id).then(merge).catch(() => {})} title="Favori">
                  <Star className={`w-4 h-4 ${clip.favorite ? 'text-yellow-300 fill-yellow-300' : 'text-white/60 hover:text-white'}`} />
                </button>
              </div>

              <Section title="KİŞİLER">
                <div className="flex flex-wrap gap-1.5">
                  {tagged.map((name) => (
                    <Pill key={name} onRemove={() => update({ people: tagged.filter((n) => n !== name) })}>
                      <Avatar person={personFor(name)} />
                      {name}
                    </Pill>
                  ))}
                  {untagged.map((person) => (
                    <Pill
                      key={person.steamId || person.name}
                      muted
                      title={`${sourceLabel[person.source] || 'Öneri'}${person.friend ? ' · Steam arkadaşı' : ''} — etiketlemek için tıkla`}
                      onClick={() => update({ people: [...tagged, person.name] })}
                    >
                      <Avatar person={person} />
                      {person.name}
                      <Plus className="w-3 h-3" />
                    </Pill>
                  ))}
                </div>
                {suggested.length === 0 && tagged.length === 0 && (
                  <p className="text-[11px] text-white/50">
                    Maçtaki oyuncular burada önerilir (CS2'de izlediğin takım arkadaşları, LoL oyuncu listesi, Steam'de birlikte oynadıkların).
                  </p>
                )}
                {adding === 'people' ? (
                  <AddInput
                    placeholder="Kişi adı"
                    options={peopleOptions}
                    prefix={<AtSign className="w-3.5 h-3.5 text-white/50" />}
                    onAdd={(name) => update({ people: [...tagged, name] })}
                    onClose={() => setAdding('')}
                  />
                ) : (
                  <button onClick={() => setAdding('people')} className="flex items-center gap-1.5 h-8 px-3 rounded-full bg-white/10 hover:bg-white/15 text-[12px] font-semibold text-white">
                    <AtSign className="w-3.5 h-3.5" /> Kişi etiketle
                  </button>
                )}
              </Section>

              <Section title="ALBÜMLER">
                <div className="flex flex-wrap gap-1.5">
                  {(clip.albums || []).map((album) => (
                    <Pill key={album} onRemove={() => update({ albums: clip.albums.filter((a) => a !== album) })}>{album}</Pill>
                  ))}
                </div>
                {adding === 'albums' ? (
                  <AddInput
                    placeholder="Albüm adı"
                    options={catalog.albums.filter((a) => !(clip.albums || []).includes(a))}
                    onAdd={(album) => update({ albums: [...(clip.albums || []), album] })}
                    onClose={() => setAdding('')}
                  />
                ) : (
                  <button onClick={() => setAdding('albums')} className="flex items-center gap-1.5 h-8 px-3 rounded-full bg-white/10 hover:bg-white/15 text-[12px] font-semibold text-white">
                    <Plus className="w-3.5 h-3.5" /> Ekle veya kaldır
                  </button>
                )}
              </Section>

              <Section title="ETİKETLER">
                <div className="flex flex-wrap gap-1.5">
                  {(clip.hashtags || []).map((tag) => (
                    <Pill key={tag} onRemove={() => update({ hashtags: clip.hashtags.filter((t) => t !== tag) })}># {tag}</Pill>
                  ))}
                  {adding !== 'hashtags' && (
                    <button onClick={() => setAdding('hashtags')} className="flex items-center gap-1 h-7 px-2.5 rounded-full bg-white/10 hover:bg-white/15 text-[12px] font-semibold text-white">
                      <Hash className="w-3 h-3" /> Etiket ekle
                    </button>
                  )}
                </div>
                {adding === 'hashtags' && (
                  <AddInput
                    placeholder="etiket"
                    options={catalog.hashtags.filter((t) => !(clip.hashtags || []).includes(t))}
                    prefix={<Hash className="w-3.5 h-3.5 text-white/50" />}
                    onAdd={(tag) => update({ hashtags: [...(clip.hashtags || []), tag] })}
                    onClose={() => setAdding('')}
                  />
                )}
              </Section>

              <Section title="OYUN">
                <p className="flex items-center gap-2 text-[13px] font-semibold text-white">
                  <span className="w-5 h-5 rounded bg-white/10 flex items-center justify-center text-[8px] font-bold">{(clip.game || '?').slice(0, 2).toUpperCase()}</span>
                  {clip.game || 'Bilinmiyor'}
                  {clip.map && <span className="text-white/50 font-normal">· {clip.map}</span>}
                </p>
              </Section>

              <Section title="DOSYA KONUMU">
                <button onClick={() => desktop.reveal(clip.path)} className="flex items-center gap-2 text-[13px] font-semibold text-white hover:text-lime-300">
                  <Monitor className="w-4 h-4" /> Cihazda
                  <span className="text-white/50 font-normal">· {formatBytes(clip.sizeBytes)}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <p className="text-[11px] text-white/50 break-all">{clip.path}</p>
              </Section>

              {(clip.markers || []).length > 0 && (
                <Section title="OLAYLAR">
                  <div className="space-y-1">
                    {clip.markers.map((m, i) => (
                      <button key={i} onClick={() => seek(Math.max(0, m.seconds - 1.5))} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/5 text-left">
                        <MarkerIcon marker={m} size={18} />
                        <span className="text-[12px] text-white/80 flex-1 truncate">{m.label}</span>
                        <span className="text-[11px] text-white/50 tabular-nums">{formatClock(m.seconds)}</span>
                      </button>
                    ))}
                  </div>
                </Section>
              )}
            </>
          )}
        </div>
        {clip.people?.length > 0 && (
          <div className="px-5 py-3 border-t border-white/5 text-[11px] text-white/50 flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5 text-lime-400" />
            {clip.people.length} kişi etiketli
          </div>
        )}
      </aside>
    </div>
  );
}
