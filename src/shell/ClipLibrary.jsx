import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Star, Copy, HardDrive, Users, Hash, Gamepad2, MapPin, FolderOpen, Check, LayoutGrid, List, ArrowDownUp,
  Trash2, FolderPlus, Sparkles, Download, X, CheckSquare, Square, Clapperboard, FileX2, Film, Zap, Mic,
} from 'lucide-react';
import VirtualGrid from '../components/VirtualGrid';
import { clipSource, desktop, eventIcon, formatBytes, formatClock, timeAgo } from '../lib/desktop';
import { useHold } from '../lib/useHold';
import { KINDS, clipKinds, tally } from '../lib/library';
import { releaseVideo } from './eventMarkers';

// Klibi kim aldı: oyun olayı (otomatik) ya da sesli komut. Kısayolla alınanlarda rozet yok.
function SourceBadge({ clip, className = '' }) {
  const source = clipSource(clip);
  if (source === 'auto') {
    return (
      <span title="Oyun olayıyla otomatik alındı" className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-lime-400 text-[10px] font-bold text-black ${className}`}>
        <Zap className="w-3 h-3 fill-black" /> OTOMATİK
      </span>
    );
  }
  if (source === 'voice') {
    return (
      <span title="Sesli komutla alındı" className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-400 text-[10px] font-bold text-black ${className}`}>
        <Mic className="w-3 h-3" /> SESLİ KOMUT
      </span>
    );
  }
  return null;
}

const SORTS = [
  ['date', 'Tarih'],
  ['score', 'Puan'],
  ['duration', 'Süre'],
  ['size', 'Boyut'],
  ['game', 'Oyun'],
];

// Çip olarak gösterilen oyun sayısı; fazlası açılır listeden seçilir.
const TOP_GAMES = 6;

// Görünüm tercihleri yalnızca bu cihazda hatırlanır.
function usePref(key, fallback) {
  const [value, setValue] = useState(() => {
    try {
      return localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  });
  const set = (next) => {
    setValue(next);
    try {
      localStorage.setItem(key, next);
    } catch {
      // depolama kapalıysa yalnızca oturum boyunca geçerli
    }
  };
  return [value, set];
}

function Filter({ icon: Icon, value, onChange, options, placeholder }) {
  return (
    <label className={`flex items-center gap-1.5 h-8 pl-2.5 pr-1 rounded-lg text-[12px] ${value ? 'bg-lime-400/15 text-lime-200' : 'bg-white/5 text-white/70'}`}>
      <Icon className="w-3.5 h-3.5" />
      <select aria-label={placeholder} value={value} onChange={(e) => onChange(e.target.value)} className="bg-transparent outline-none pr-1 max-w-[150px] cursor-pointer">
        <option value="" className="bg-gray-900">{placeholder}</option>
        {options.map((option) => {
          const [val, label] = Array.isArray(option) ? option : [option, option];
          return <option key={val} value={val} className="bg-gray-900">{label}</option>;
        })}
      </select>
    </label>
  );
}

// Açılıp kapanan süzgeç çipi; yanında klip sayısı.
function Chip({ on, onClick, label, count }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[12px] ${on ? 'bg-lime-400/15 text-lime-200' : 'bg-white/5 text-white/70 hover:text-white'}`}
    >
      {label} <span className="text-[11px] text-white/50">{count}</span>
    </button>
  );
}

function SelectBox({ selected, onToggle, className = '' }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onToggle(e);
      }}
      className={`p-1 rounded-md ${selected ? 'bg-lime-400 text-black' : 'bg-black/55 text-white'} ${className}`}
      title={selected ? 'Seçimi kaldır' : 'Seç'}
    >
      {selected ? <Check className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
    </button>
  );
}

function useCopy(path) {
  const [copied, setCopied] = useState(false);
  const copy = async (e) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(path);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      desktop.reveal(path);
    }
  };
  return [copied, copy];
}

// Küçük resim: dosyası silinmiş klipte uyarı, küçük resmi açılamayan klipte düz yer tutucu
// (tarayıcının kırık resim simgesi görünmesin).
export function Thumb({ clip, className = 'absolute inset-0 w-full h-full object-cover', small = false }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [clip.thumbnailUrl]);
  if (clip.missing) {
    return (
      <div className={`${className} flex flex-col items-center justify-center gap-1 bg-[#161618] text-white/50`}>
        <FileX2 className={small ? 'w-4 h-4' : 'w-6 h-6'} />
        {!small && <span className="text-[11px] font-semibold">Dosya bulunamadı</span>}
      </div>
    );
  }
  if (!clip.thumbnailUrl || failed) {
    return (
      <div className={`${className} flex items-center justify-center bg-gradient-to-br from-[#1b1b1e] to-[#121214] text-white/20`}>
        <Film className={small ? 'w-4 h-4' : 'w-7 h-7'} />
      </div>
    );
  }
  return <img src={clip.thumbnailUrl} alt="" className={className} loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}

// Kartın tamamını kaplayan düğme: klavyeyle odaklanır, tıklaması karta ulaşır. Üstündeki düğmeler ondan sonra gelir.
function OpenButton({ label, selected }) {
  return <button type="button" data-open aria-label={label} aria-pressed={selected} className="axt-cover absolute inset-0 rounded-xl" />;
}

function ClipCard({ clip, onOpen, onFavorite, selected, selecting, onSelect }) {
  const videoRef = useRef(null);
  const hoverTimer = useRef(0);
  const [hover, setHover] = useState(false);
  const [copied, copy] = useCopy(clip.path);
  const icon = eventIcon(clip);
  // Önizleme videosu kapanınca bağlantısını bırak; yoksa izleyicideki klipler yüklenmez.
  useEffect(() => {
    if (!hover) return undefined;
    const el = videoRef.current;
    return () => releaseVideo(el);
  }, [hover]);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);
  return (
    <div className="group">
      <div
        onClick={(e) => (selecting || e.ctrlKey || e.shiftKey ? onSelect(e) : onOpen(clip))}
        // Kaydırırken imlecin altından geçen her kart video açmasın diye kısa bekleme.
        onMouseEnter={() => { hoverTimer.current = setTimeout(() => setHover(true), 150); }}
        onMouseLeave={() => {
          clearTimeout(hoverTimer.current);
          setHover(false);
        }}
        className={`relative aspect-video rounded-xl overflow-hidden bg-white/5 cursor-pointer ring-1 transition ${
          selected ? 'ring-2 ring-lime-400' : 'ring-white/5 group-hover:ring-lime-400/50'
        }`}
      >
        <Thumb clip={clip} />
        {hover && !selecting && !clip.missing && clip.kind !== 'screenshot' && clip.videoUrl && (
          <video ref={videoRef} src={clip.videoUrl} autoPlay muted playsInline loop className="absolute inset-0 w-full h-full object-cover" />
        )}
        <OpenButton label={`${clip.title} · aç`} selected={selecting ? selected : undefined} />
        {clip.kind !== 'screenshot' && (
          <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-black/70 text-[11px] font-semibold text-white">
            {formatClock(clip.duration)}
          </span>
        )}
        {clip.kind === 'session' && (
          <span className="absolute top-2 left-10 px-1.5 py-0.5 rounded-md bg-red-500/80 text-[10px] font-bold text-white">UZUN KAYIT</span>
        )}
        <div className="absolute bottom-2 left-2 flex items-center gap-1">
          <SourceBadge clip={clip} />
          {clip.people?.length > 0 && (
            <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/70 text-[11px] text-white">
              <Users className="w-3 h-3" />
              {clip.people.length}
            </span>
          )}
        </div>
        <SelectBox
          selected={selected}
          onToggle={onSelect}
          className={`absolute top-2 left-2 transition ${selected || selecting ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
        />
        <button
          title={clip.favorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
          onClick={(e) => {
            e.stopPropagation();
            onFavorite(clip);
          }}
          className={`absolute top-2 right-2 p-1.5 rounded-lg bg-black/50 transition ${clip.favorite ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
        >
          <Star className={`w-3.5 h-3.5 ${clip.favorite ? 'text-yellow-300 fill-yellow-300' : 'text-white'}`} />
        </button>
      </div>
      <div className="pt-2 px-0.5">
        <p className="text-[13px] font-semibold text-white truncate">
          {icon && <span className="mr-1">{icon}</span>}
          {clip.title}
        </p>
        <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-white/50 truncate">
          <span className="w-4 h-4 rounded bg-white/10 flex items-center justify-center text-[8px] font-bold text-white/70 shrink-0">
            {(clip.game || '?').slice(0, 2).toUpperCase()}
          </span>
          <HardDrive className="w-3 h-3 shrink-0" />
          <span>Cihazda</span>
          <span>·</span>
          <span>{formatBytes(clip.sizeBytes)}</span>
          <span>·</span>
          <span className="truncate">{timeAgo(clip.createdAt)}</span>
        </div>
        <button onClick={copy} className="mt-1.5 flex items-center gap-1.5 text-[11px] text-white/50 hover:text-white">
          {copied ? <Check className="w-3 h-3 text-lime-400" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Kopyalandı' : 'Dosya yolunu kopyala'}
        </button>
      </div>
    </div>
  );
}

function ClipRow({ clip, onOpen, onFavorite, selected, selecting, onSelect }) {
  const [copied, copy] = useCopy(clip.path);
  const icon = eventIcon(clip);
  return (
    <div
      onClick={(e) => (selecting || e.ctrlKey || e.shiftKey ? onSelect(e) : onOpen(clip))}
      className={`group relative flex items-center gap-3 px-2 py-1.5 rounded-xl cursor-pointer ${selected ? 'bg-lime-400/10 ring-1 ring-lime-400/60' : 'hover:bg-white/5'}`}
    >
      <OpenButton label={`${clip.title} · aç`} selected={selecting ? selected : undefined} />
      <SelectBox selected={selected} onToggle={onSelect} className={`relative ${selected || selecting ? '' : 'opacity-0 group-hover:opacity-100'}`} />
      <div className="relative w-28 aspect-video rounded-lg overflow-hidden bg-white/5 shrink-0">
        <Thumb clip={clip} className="w-full h-full object-cover" small />
        {clip.kind !== 'screenshot' && (
          <span className="absolute bottom-1 right-1 px-1 rounded bg-black/70 text-[10px] font-semibold text-white">{formatClock(clip.duration)}</span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold text-white truncate flex items-center gap-1.5">
          {icon && <span>{icon}</span>}
          <span className="truncate">{clip.title}</span>
          <SourceBadge clip={clip} className="shrink-0" />
        </p>
        <p className="text-[11px] text-white/50 truncate">
          {clip.game}
          {clip.map ? ` · ${clip.map}` : ''}
          {clip.people?.length ? ` · ${clip.people.join(', ')}` : ''}
        </p>
      </div>
      <span className="w-28 text-[11px] text-white/50 truncate hidden md:block">{(clip.hashtags || []).map((t) => `#${t}`).join(' ')}</span>
      <span className="w-16 text-right text-[12px] text-white/60 tabular-nums">{formatBytes(clip.sizeBytes)}</span>
      <span className="w-28 text-right text-[12px] text-white/50 truncate">{timeAgo(clip.createdAt)}</span>
      <button
        title={clip.favorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
        onClick={(e) => {
          e.stopPropagation();
          onFavorite(clip);
        }}
        className={`relative p-1.5 rounded-lg ${clip.favorite ? '' : 'opacity-0 group-hover:opacity-100'}`}
      >
        <Star className={`w-3.5 h-3.5 ${clip.favorite ? 'text-yellow-300 fill-yellow-300' : 'text-white/60'}`} />
      </button>
      <button onClick={copy} title="Dosya yolunu kopyala" className="relative p-1.5 rounded-lg opacity-0 group-hover:opacity-100 text-white/60 hover:text-white">
        {copied ? <Check className="w-3.5 h-3.5 text-lime-400" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
}

export function matchesSearch(clip, search) {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  if (q.startsWith('#')) return (clip.hashtags || []).some((t) => t.includes(q.slice(1)));
  return [clip.title, clip.game, clip.map, ...(clip.people || []), ...(clip.hashtags || []), ...(clip.albums || [])]
    .filter(Boolean)
    .some((value) => String(value).toLowerCase().includes(q));
}

function sortClips(list, sort) {
  const by = {
    date: (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
    score: (a, b) => (b.score ?? -1) - (a.score ?? -1) || (b.createdAt || 0) - (a.createdAt || 0),
    duration: (a, b) => (b.duration || 0) - (a.duration || 0),
    size: (a, b) => (b.sizeBytes || 0) - (a.sizeBytes || 0),
    game: (a, b) => String(a.game || '').localeCompare(String(b.game || ''), 'tr') || (b.createdAt || 0) - (a.createdAt || 0),
  }[sort] || (() => 0);
  return [...list].sort(by);
}

// Bugün alınan, puanı en yüksek 5 klip (olay sayısı + ses tepesi + hareket).
function TopToday({ clips, onOpen }) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const best = clips
    .filter((c) => c.score != null && (c.createdAt || 0) >= start.getTime())
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  if (best.length < 2) return null;
  return (
    <div className="mb-6">
      <div className="flex items-center gap-2 mb-2">
        <Sparkles className="w-4 h-4 text-lime-400" />
        <h2 className="text-[13px] font-bold text-white">Günün en iyi {best.length} klibi</h2>
        <span className="text-[11px] text-white/50">olaylar, ses ve hareket yoğunluğuna göre</span>
      </div>
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
        {best.map((clip, i) => (
          <button key={clip.id} onClick={() => onOpen(clip)} className="group text-left">
            <div className="relative aspect-video rounded-xl overflow-hidden bg-white/5 ring-1 ring-white/5 group-hover:ring-lime-400/50">
              <Thumb clip={clip} />
              <span className="absolute top-1.5 left-1.5 w-6 h-6 rounded-full bg-black/75 text-[12px] font-black text-lime-300 flex items-center justify-center">{i + 1}</span>
              <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-lime-400 text-[11px] font-bold text-black">{Math.round(clip.score)}</span>
            </div>
            <p className="mt-1 text-[12px] font-semibold text-white truncate">{clip.title}</p>
          </button>
        ))}
      </div>
    </div>
  );
}

function BulkBar({ count, hidden, total, onAll, onClear, actions }) {
  const [album, setAlbum] = useState(null);
  return (
    <div className="sticky top-0 z-20 -mx-6 mb-4 px-6 py-2 bg-gray-950/95 backdrop-blur border-b border-white/10 flex flex-wrap items-center gap-2">
      <span className="text-[13px] font-bold text-white mr-1">{count} seçili{hidden > 0 && ` (${hidden} tanesi süzgeç dışında)`}</span>
      <button onClick={count === total ? onClear : onAll} className="flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-[12px] text-white/80">
        <CheckSquare className="w-3.5 h-3.5" /> {count === total ? 'Hiçbiri' : 'Tümünü seç'}
      </button>
      <div className="w-px h-5 bg-white/10 mx-1" />
      {album !== null ? (
        <span className="flex items-center gap-1.5">
          <input
            autoFocus
            value={album}
            onChange={(e) => setAlbum(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && album.trim()) {
                actions.album(album.trim());
                setAlbum(null);
              }
              if (e.key === 'Escape') setAlbum(null);
            }}
            list="bulk-albums"
            placeholder="Albüm adı"
            className="h-8 w-44 px-2.5 rounded-lg bg-white/10 ring-1 ring-lime-400/40 outline-none text-[12px] text-white"
          />
          <datalist id="bulk-albums">{actions.albums.map((a) => <option key={a} value={a} />)}</datalist>
          <button
            onClick={() => {
              if (album.trim()) actions.album(album.trim());
              setAlbum(null);
            }}
            className="h-8 px-2.5 rounded-lg bg-lime-400 text-black text-[12px] font-bold"
          >
            Ekle
          </button>
        </span>
      ) : (
        <button onClick={() => setAlbum('')} className="flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-[12px] text-white">
          <FolderPlus className="w-3.5 h-3.5" /> Albüme ekle
        </button>
      )}
      {actions.montage && (
        <button onClick={actions.montage} className="flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-[12px] text-white">
          <Sparkles className="w-3.5 h-3.5" /> Montaj sihirbazı
        </button>
      )}
      <button onClick={actions.export} className="flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-[12px] text-white">
        <Download className="w-3.5 h-3.5" /> Klasöre aktar
      </button>
      <button onClick={actions.remove} className="flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-red-300 hover:bg-red-500/15 text-[12px]">
        <Trash2 className="w-3.5 h-3.5" /> Sil
      </button>
      <div className="flex-1" />
      <button onClick={onClear} className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10" title="Seçimden çık (Esc)">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

/**
 * Klip ızgarası / listesi. `tabs` verilirse başlık yanında sekmeler gösterilir;
 * `bulk` verilirse çoklu seçim ve toplu işlemler açılır.
 */
export default function ClipLibrary({ clips, search, onOpen, onFavorite, title = 'Klipler', empty, tabs, activeTab, onTab, bulk, children, notice, toolbar }) {
  const [pickedGame, setGame] = useState('');
  const [pickedKinds, setKinds] = useState([]);
  const [map, setMap] = useState('');
  const [person, setPerson] = useState('');
  const [tag, setTag] = useState('');
  const [album, setAlbum] = useState('');
  const [onlyFav, setOnlyFav] = useState(false);
  const [view, setView] = usePref('axt.library.view', 'grid');
  const [sort, setSort] = usePref('axt.library.sort', 'date');
  const [selected, setSelected] = useState(() => new Set());
  useHold(selected.size > 0);
  const [confirm, setConfirm] = useState(false);
  const anchor = useRef(null);

  const unique = (pick) => [...new Set(clips.flatMap(pick).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'));
  const gameCounts = useMemo(() => tally(clips, (c) => [c.game]), [clips]);
  const games = useMemo(() => unique((c) => [c.game]), [clips]);
  const maps = useMemo(() => unique((c) => [c.map]), [clips]);
  const people = useMemo(() => unique((c) => c.people || []), [clips]);
  const tags = useMemo(() => unique((c) => c.hashtags || []), [clips]);
  const albums = useMemo(() => unique((c) => c.albums || []), [clips]);

  // Çipi artık görünmeyen süzgeç (son klibi silinen oyun, seçili oyunda olmayan olay) listeyi gizlice boşaltmasın.
  const game = games.includes(pickedGame) ? pickedGame : '';
  const kindCounts = useMemo(() => new Map(tally(game ? clips.filter((c) => c.game === game) : clips, clipKinds)), [clips, game]);
  const kinds = pickedKinds.filter((kind) => kindCounts.has(kind));
  const kindKey = kinds.join();

  const shown = useMemo(() => sortClips(
    clips.filter((c) =>
      (!game || c.game === game) &&
      (!kinds.length || kinds.some((kind) => clipKinds(c).has(kind))) &&
      (!map || c.map === map) &&
      (!person || (c.people || []).includes(person)) &&
      (!tag || (c.hashtags || []).includes(tag)) &&
      (!album || (c.albums || []).includes(album)) &&
      (!onlyFav || c.favorite) &&
      matchesSearch(c, search)
    ),
    sort
  ), [clips, game, kindKey, map, person, tag, album, onlyFav, search, sort]);

  // Kaybolan kliplerin seçimini temizle.
  useEffect(() => {
    setSelected((prev) => {
      const alive = new Set(clips.map((c) => c.id));
      const next = new Set([...prev].filter((id) => alive.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [clips]);

  useEffect(() => {
    if (!selected.size) return undefined;
    const key = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) return;
      if (e.key === 'Escape') setSelected(new Set());
      if (e.key === 'Delete') setConfirm(true);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [selected.size]);

  const toggle = (clip, e) => {
    if (!bulk) return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (e?.shiftKey && anchor.current) {
        const ids = shown.map((c) => c.id);
        const [a, b] = [ids.indexOf(anchor.current), ids.indexOf(clip.id)].sort((x, y) => x - y);
        if (a >= 0 && b >= 0) ids.slice(a, b + 1).forEach((id) => next.add(id));
      } else if (next.has(clip.id)) {
        next.delete(clip.id);
      } else {
        next.add(clip.id);
      }
      anchor.current = clip.id;
      return next;
    });
  };

  const ids = [...selected];
  const clear = () => {
    setSelected(new Set());
    setConfirm(false);
  };
  const actions = bulk && {
    albums,
    album: async (name) => {
      await bulk.album(ids, name);
      clear();
    },
    montage: bulk.montage && (async () => {
      await bulk.montage(ids);
      clear();
    }),
    export: async () => {
      await bulk.export(ids);
    },
    remove: () => setConfirm(true),
  };
  const selecting = selected.size > 0;
  const hidden = useMemo(() => {
    const visible = new Set(shown.map((c) => c.id));
    return [...selected].filter((id) => !visible.has(id)).length;
  }, [selected, shown]);
  const Item = view === 'list' ? ClipRow : ClipCard;
  // Görüntüleyicide sonraki/önceki, ekrandaki süzülmüş sırayla gezer.
  const open = (clip) => onOpen(clip, shown);

  return (
    <div className="px-6 py-4">
      {bulk && selecting && (
        <BulkBar count={selected.size} hidden={hidden} total={shown.length} onAll={() => setSelected(new Set(shown.map((c) => c.id)))} onClear={clear} actions={actions} />
      )}
      {confirm && (
        <div className="mb-4 flex items-center gap-3 rounded-xl bg-red-500/10 ring-1 ring-red-500/40 px-4 py-3 text-[13px] text-white">
          <Trash2 className="w-4 h-4 text-red-300" />
          {selected.size} klip silinsin mi?{hidden > 0 && ` ${hidden} tanesi süzgeç yüzünden listede görünmüyor.`} {bulk?.deleteNote || 'Bu işlem geri alınamaz.'}
          <div className="flex-1" />
          <button
            onClick={async () => {
              await bulk.remove(ids);
              clear();
            }}
            className="h-8 px-3 rounded-lg bg-red-500 text-white font-bold"
          >
            Sil
          </button>
          <button autoFocus onClick={() => setConfirm(false)} className="h-8 px-3 rounded-lg bg-white/10">Vazgeç</button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {tabs ? (
          <div className="flex items-center gap-1 mr-3">
            {tabs.map((t) => (
              <button
                key={t.id}
                aria-pressed={activeTab === t.id}
                onClick={() => onTab(t.id)}
                className={`h-8 px-3 rounded-lg text-[13px] font-bold ${activeTab === t.id ? 'bg-white/10 text-white' : 'text-white/50 hover:text-white'}`}
              >
                {t.label}
                {t.count !== undefined && <span className="ml-1.5 text-[11px] font-normal text-white/50">{t.count}</span>}
              </button>
            ))}
          </div>
        ) : (
          <>
            <h1 className="text-lg font-bold text-white mr-2">{title}</h1>
            <span className="text-[12px] text-white/50 mr-3">{shown.length}</span>
          </>
        )}
        {!children && (
          <>
            {games.length > TOP_GAMES && <Filter icon={Gamepad2} value={game} onChange={setGame} options={games} placeholder="Oyun" />}
            <Filter icon={MapPin} value={map} onChange={setMap} options={maps} placeholder="Harita" />
            <Filter icon={Users} value={person} onChange={setPerson} options={people} placeholder="Kişi" />
            <Filter icon={Hash} value={tag} onChange={setTag} options={tags} placeholder="Etiket" />
            <Filter icon={FolderOpen} value={album} onChange={setAlbum} options={albums} placeholder="Albüm" />
            <button
              aria-pressed={onlyFav}
              onClick={() => setOnlyFav((v) => !v)}
              className={`flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12px] ${onlyFav ? 'bg-yellow-300/15 text-yellow-200' : 'bg-white/5 text-white/70'}`}
            >
              <Star className={`w-3.5 h-3.5 ${onlyFav ? 'fill-yellow-300 text-yellow-300' : ''}`} />
              Favoriler
            </button>
            <div className="flex-1" />
            {toolbar}
            <Filter icon={ArrowDownUp} value={sort} onChange={(v) => setSort(v || 'date')} options={SORTS} placeholder="Sırala" />
            <div className="flex items-center rounded-lg bg-white/5 p-0.5">
              <button aria-pressed={view === 'grid'} onClick={() => setView('grid')} title="Izgara" className={`p-1.5 rounded-md ${view === 'grid' ? 'bg-white/15 text-white' : 'text-white/50'}`}>
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button aria-pressed={view === 'list'} onClick={() => setView('list')} title="Liste" className={`p-1.5 rounded-md ${view === 'list' ? 'bg-white/15 text-white' : 'text-white/50'}`}>
                <List className="w-4 h-4" />
              </button>
            </div>
          </>
        )}
      </div>
      {!children && (gameCounts.length > 1 || kindCounts.size > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 mb-4">
          {gameCounts.length > 1 && gameCounts.slice(0, TOP_GAMES).map(([name, count]) => (
            <Chip key={name} label={name} count={count} on={game === name} onClick={() => setGame(game === name ? '' : name)} />
          ))}
          {gameCounts.length > 1 && kindCounts.size > 0 && <span className="w-px h-5 bg-white/10 mx-1" />}
          {KINDS.filter(([kind]) => kindCounts.has(kind)).map(([kind, label]) => (
            <Chip key={kind} label={label} count={kindCounts.get(kind)} on={kinds.includes(kind)} onClick={() => setKinds(kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind])} />
          ))}
        </div>
      )}
      {notice}
      {!children && !selecting && <TopToday clips={clips} onOpen={onOpen} />}
      {children || (shown.length === 0 ? (
        <div className="py-24 text-center text-white/50 text-sm">
          {clips.length > 0 ? 'Aramaya ve süzgeçlere uyan kayıt yok.' : empty || 'Henüz klip yok. Oyundayken klip kısayoluna bas.'}
        </div>
      ) : (
        <VirtualGrid key={view} items={shown} {...(view === 'list' ? { gapY: 2 } : { minWidth: 240, gapX: 16, gapY: 20 })}>
          {(clip) => (
            <Item key={clip.id} clip={clip} onOpen={open} onFavorite={onFavorite} selected={selected.has(clip.id)} selecting={selecting} onSelect={(e) => toggle(clip, e)} />
          )}
        </VirtualGrid>
      ))}
    </div>
  );
}

/** Editör projeleri (taslaklar). Taslağı silmek yalnızca proje dosyasını siler, kaynak klibe dokunmaz. */
export function DraftGrid({ drafts, onOpen, onDelete }) {
  const [confirm, setConfirm] = useState(null);
  if (!drafts.length) {
    return <div className="py-24 text-center text-white/50 text-sm">Henüz taslak yok. Düzenleyicide yaptığın projeler burada otomatik saklanır.</div>;
  }
  return (
    <div className="grid gap-x-4 gap-y-5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}>
      {drafts.map((draft) => (
        <div key={draft.id} className="group">
          <div onClick={() => onOpen(draft)} className="relative aspect-video rounded-xl overflow-hidden bg-white/5 cursor-pointer ring-1 ring-white/5 group-hover:ring-lime-400/50">
            {draft.thumb ? (
              <img src={draft.thumb} alt="" className="absolute inset-0 w-full h-full object-cover" loading="lazy" />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center text-white/25"><Clapperboard className="w-8 h-8" /></div>
            )}
            <OpenButton label={`${draft.name || 'Adsız proje'} · aç`} />
            <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-black/70 text-[10px] font-bold text-white">TASLAK</span>
            {draft.duration > 0 && (
              <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-black/70 text-[11px] font-semibold text-white">{formatClock(draft.duration)}</span>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation();
                setConfirm(draft.id);
              }}
              className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/55 text-white opacity-0 group-hover:opacity-100 hover:text-red-300"
              title="Taslağı sil"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="pt-2 px-0.5">
            <p className="text-[13px] font-semibold text-white truncate">{draft.name || 'Adsız proje'}</p>
            <p className="text-[11px] text-white/50">
              {draft.items} öğe · {timeAgo(draft.updatedAt)}
            </p>
            {confirm === draft.id && (
              <div className="mt-1.5 flex items-center gap-2 text-[11px] text-white/70">
                Taslak silinsin mi? (klip silinmez)
                <button onClick={() => onDelete(draft).then(() => setConfirm(null))} className="px-2 py-0.5 rounded bg-red-500 text-white font-bold">Sil</button>
                <button onClick={() => setConfirm(null)} className="px-2 py-0.5 rounded bg-white/10">Vazgeç</button>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
