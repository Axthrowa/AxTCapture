import React, { useEffect, useMemo, useRef, useState } from 'react';
import SubtitlesPanelView from './SubtitlesPanel';
import RecordPanelView from './RecordPanel';
import AudioPanelView from './AudioPanel';
import VfxPanelView from './VfxPanel';
import ElementsPanelView from './ElementsPanel';
import {
  Library, Type, Shapes, Sparkles, ArrowLeftRight, Music, Mic, Captions, Search, FolderPlus, Upload, Play, Square,
  Pause, Plus, Trash2, Wand2, Pencil, FileText, Download, RefreshCw, Film, Image as ImageIcon, X, LayoutTemplate,
} from 'lucide-react';
import { PanelHeader, Tile, Empty, Select, ACCENT } from './ui';
import { TEXT_PRESETS, TEXT_ANIM_PRESETS, SHAPES, makeTextStyle, rasterText, rasterShape, defaultShape } from './engine/text';
import { EFFECTS } from './engine/effects';
import { FILTERS } from './engine/filters';
import { TRANSITIONS, TRANSITION_CATEGORIES } from './engine/transitions';
import { IN_ANIMS, LOOP_ANIMS } from './engine/animations';
import { SFX_LIST, previewSfx, playUrl, stopPreview } from './engine/sfx';
import { thumb, drawTransitionFrame } from './engine/thumbs';
import { editorApi, onProgress } from './api';
import { fmtTime } from './model';
import { parseSrt, toSrt } from './srt';

export const LEFT_TABS = [
  { id: 'library', label: 'Kütüphane', icon: Library },
  { id: 'text', label: 'Metin', icon: Type },
  { id: 'elements', label: 'Öğeler', icon: Shapes },
  { id: 'templates', label: 'Şablonlar', icon: LayoutTemplate },
  { id: 'vfx', label: 'VFX', icon: Sparkles },
  { id: 'transitions', label: 'Geçişler', icon: ArrowLeftRight },
  { id: 'audio', label: 'Ses', icon: Music },
  { id: 'record', label: 'Kayıt', icon: Mic },
  { id: 'subtitles', label: 'Altyazı', icon: Captions },
];

const drag = (payload) => (e) => {
  e.dataTransfer.setData('application/x-axt', JSON.stringify(payload));
  e.dataTransfer.effectAllowed = 'copy';
};

function fmtDur(s) {
  s = Math.max(0, Math.round(s || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

// ---------------- Kütüphane ----------------
function LibraryPanel({ ctx }) {
  const [tab, setTab] = useState('clips');
  const [q, setQ] = useState('');
  const [album, setAlbum] = useState('');
  const albumNames = [...new Set((ctx.clips || []).flatMap((c) => c.albums || []))].sort((a, b) => a.localeCompare(b, 'tr'));
  const clips = (ctx.clips || []).filter((c) => c.kind !== 'screenshot'
    && (!album || (c.albums || []).some((a) => a.toLowerCase() === album.toLowerCase()))
    && (!q || `${c.title} ${c.game}`.toLowerCase().includes(q.toLowerCase())));
  const imported = ctx.imported.filter((m) => !q || m.name.toLowerCase().includes(q.toLowerCase()));
  const folders = ctx.library.folders.filter((f) => f.category === 'media');
  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="px-3 space-y-2">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-black/30">
          {[['clips', 'Kliplerim'], ['imported', 'Medya']].map(([id, l]) => (
            <button key={id} onClick={() => setTab(id)} className={`h-7 rounded-md text-[12px] font-semibold ${tab === id ? 'bg-white/15 text-white' : 'text-white/50 hover:text-white'}`}>{l}</button>
          ))}
        </div>
        <label className="flex items-center gap-2 h-8 px-2 rounded-md bg-black/30">
          <Search className="w-3.5 h-3.5 text-white/50" />
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="Ara" className="bg-transparent outline-none text-[12px] flex-1" />
        </label>
        {tab === 'clips' && albumNames.length > 0 && (
          <select value={album} onChange={(e) => setAlbum(e.target.value)} title="Albüme göre süz" className="w-full h-8 px-2 rounded-md bg-black/30 text-[12px] outline-none">
            <option value="">Tüm albümler</option>
            {albumNames.map((a) => <option key={a} value={a}>📁 {a}</option>)}
          </select>
        )}
        {tab === 'imported' && (
          <div className="grid grid-cols-2 gap-1.5">
            <button onClick={() => ctx.importFiles('media')} className="h-8 rounded-md bg-white/10 hover:bg-white/15 text-[12px] font-semibold flex items-center justify-center gap-1.5"><Upload className="w-3.5 h-3.5" /> İçe aktar</button>
            <button onClick={() => ctx.addFolder('media')} className="h-8 rounded-md bg-white/10 hover:bg-white/15 text-[12px] font-semibold flex items-center justify-center gap-1.5"><FolderPlus className="w-3.5 h-3.5" /> Klasör ekle</button>
          </div>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3">
        {tab === 'clips' && (
          clips.length ? (
            <div className="grid grid-cols-2 gap-2">
              {clips.map((c) => (
                <Tile
                  key={c.id}
                  label={c.title}
                  image={c.thumbnailUrl}
                  title={`${c.title} — ${fmtDur(c.duration)}`}
                  onClick={() => ctx.addClip(c)}
                  draggable
                  onDragStart={drag({ kind: 'clip', clip: { id: c.id, path: c.path, title: c.title, duration: c.duration, game: c.game } })}
                >
                  <span className="absolute bottom-1 right-1 px-1 rounded bg-black/70 text-[10px] font-mono">{fmtDur(c.duration)}</span>
                </Tile>
              ))}
            </div>
          ) : <Empty>Henüz klip yok.</Empty>
        )}
        {tab === 'imported' && (
          <>
            {imported.length ? (
              <div className="grid grid-cols-2 gap-2">
                {imported.map((m) => <MediaTile key={m.path} media={m} ctx={ctx} />)}
              </div>
            ) : <Empty>Dosyaları sürükleyip bırak ya da “İçe aktar”ı kullan.</Empty>}
            {folders.map((f) => <FolderGrid key={f.path} folder={f} ctx={ctx} />)}
          </>
        )}
      </div>
    </div>
  );
}

function MediaTile({ media, ctx }) {
  const Icon = media.kind === 'audio' ? Music : media.kind === 'video' ? Film : ImageIcon;
  return (
    <Tile
      label={media.name}
      image={media.kind === 'image' || media.kind === 'gif' ? media.url : media.thumb ? media.thumb : null}
      onClick={() => ctx.addMedia(media)}
      draggable
      onDragStart={drag({ kind: 'media', media })}
    >
      {media.kind === 'video' && <video src={media.url} crossOrigin="anonymous" muted preload="metadata" className="absolute inset-0 w-full h-full object-cover" />}
      {media.kind === 'audio' && <div className="absolute inset-0 flex items-center justify-center"><Icon className="w-6 h-6 text-white/50" /></div>}
      {media.duration > 0 && <span className="absolute bottom-1 right-1 px-1 rounded bg-black/70 text-[10px] font-mono">{fmtDur(media.duration)}</span>}
    </Tile>
  );
}

function groupFiles(files) {
  const map = new Map();
  for (const f of files) {
    const g = f.group || '';
    if (!map.has(g)) map.set(g, []);
    map.get(g).push(f);
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'tr'));
}

function FolderGrid({ folder, ctx }) {
  const files = ctx.folderFiles[folder.path];
  const [closed, setClosed] = useState({});
  useEffect(() => { if (!files) ctx.scanFolder(folder.path); }, [folder.path]); // eslint-disable-line
  const visual = (files || []).filter((f) => f.kind !== 'audio');
  const groups = groupFiles(visual);
  return (
    <div className="mt-4">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[11px] font-bold text-white/70 truncate" title={folder.path}>{folder.name}</div>
        <div className="flex gap-1">
          <button title="Yenile" onClick={() => ctx.scanFolder(folder.path)} className="text-white/50 hover:text-white"><RefreshCw className="w-3.5 h-3.5" /></button>
          <button title="Kaldır" onClick={() => ctx.removeFolder(folder.path)} className="text-white/50 hover:text-red-400"><X className="w-3.5 h-3.5" /></button>
        </div>
      </div>
      {!files ? <Empty>Taranıyor…</Empty> : visual.length === 0 ? <Empty>Bu klasörde desteklenen dosya yok.</Empty> : groups.map(([group, list]) => (
        <div key={group || '_root'} className="mb-3">
          {group && (
            <button onClick={() => setClosed((c) => ({ ...c, [group]: !c[group] }))} className="w-full flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-white/50 hover:text-white/80 mb-1.5">
              <span className="truncate">{group}</span>
              <span>{closed[group] ? '+' : '–'} {list.length}</span>
            </button>
          )}
          {!closed[group] && (
            <div className="grid grid-cols-2 gap-2">
              {list.map((m) => (
                <Tile
                  key={m.path}
                  label={m.name}
                  image={m.kind === 'image' || m.kind === 'gif' ? m.url : null}
                  onClick={() => ctx.addFile(m, folder.category)}
                  draggable
                  onDragStart={drag({ kind: 'file', file: m, category: folder.category })}
                >
                  {m.kind === 'video' && <video src={`${m.url}#t=0.5`} crossOrigin="anonymous" muted preload="metadata" className="absolute inset-0 w-full h-full object-cover" />}
                </Tile>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------------- Metin ----------------
const textThumbCache = new Map();
function textThumb(style) {
  const key = JSON.stringify(style);
  if (textThumbCache.has(key)) return textThumbCache.get(key);
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 108;
  const x = c.getContext('2d');
  x.fillStyle = '#0b0b0d';
  x.fillRect(0, 0, 192, 108);
  const t = { ...style, content: style.preset === 'plain' ? 'T' : style.content.split(' ')[0], size: 64 };
  try {
    const r = rasterText(t, { unit: 0.45, k: 1, local: 1.5, duration: 3 });
    const s = Math.min(1, 170 / r.canvas.width, 90 / r.canvas.height);
    const w = r.canvas.width * s * (r.nearest ? r.width / r.canvas.width : 1);
    const h = r.canvas.height * s * (r.nearest ? r.height / r.canvas.height : 1);
    x.imageSmoothingEnabled = !r.nearest;
    x.drawImage(r.canvas, (192 - w) / 2, (108 - h) / 2, w, h);
  } catch (e) { /* yok */ }
  const url = c.toDataURL();
  textThumbCache.set(key, url);
  return url;
}

function TextPanel({ ctx }) {
  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4">
      <div>
        <div className="text-[11px] font-bold text-white/70 mb-2">Standart</div>
        <div className="grid grid-cols-3 gap-2">
          {TEXT_PRESETS.map((p) => (
            <Tile key={p.id} label={p.name} image={textThumb(makeTextStyle(p.id))} onClick={() => ctx.addText(p.id, false)} draggable onDragStart={drag({ kind: 'text', preset: p.id, animated: false })} />
          ))}
        </div>
      </div>
      <div>
        <div className="text-[11px] font-bold text-white/70 mb-2">Hareketli</div>
        <div className="grid grid-cols-3 gap-2">
          {TEXT_ANIM_PRESETS.map((p) => (
            <Tile key={p.id} label={p.name} image={textThumb({ ...makeTextStyle(p.id, true), content: 'HAREKET' })} onClick={() => ctx.addText(p.id, true)} draggable onDragStart={drag({ kind: 'text', preset: p.id, animated: true })} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------- Öğeler ----------------
function ElementsPanel({ ctx }) {
  return <ElementsPanelView ctx={ctx} FolderGrid={FolderGrid} />;
}

// ---------------- VFX ----------------
function VfxPanel({ ctx }) {
  return <VfxPanelView ctx={ctx} AnimTile={AnimTile} />;
}

export function AnimTile({ anim, onClick, active, draggable, onDragStart, slot }) {
  const ref = useRef(null);
  const raf = useRef(0);
  const run = async () => {
    const { animState } = await import('./engine/animations');
    const t0 = performance.now();
    const s = anim.slot || slot || 'in';
    const loop = () => {
      const t = (performance.now() - t0) / 1000;
      const local = s === 'loop' ? t : Math.min(t, 1.2);
      const a = s === 'in' ? { in: { type: anim.id, duration: 0.8 } } : s === 'out' ? { out: { type: anim.id, duration: 0.8 } } : { loop: { type: anim.id, speed: 1 } };
      const st = animState(a, s === 'out' ? Math.min(1.2, 0.4 + t) : local, s === 'out' ? 1.2 : 99, 0.5);
      const el = ref.current;
      if (el) {
        el.style.transform = `translate(${st.dx * 100}%, ${st.dy * 100}%) rotate(${st.rot}deg) scale(${st.scale * st.sx}, ${st.scale * st.sy})`;
        el.style.opacity = String(st.opacity);
        el.style.filter = `blur(${st.blur * 0.1}px) hue-rotate(${st.hue}deg)`;
        const m = st.mask;
        el.style.clipPath = `inset(${m[1] * 100}% ${(1 - m[2]) * 100}% ${(1 - m[3]) * 100}% ${m[0] * 100}%)`;
      }
      if (t < (s === 'loop' ? 3 : 1.4)) raf.current = requestAnimationFrame(loop);
    };
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(loop);
  };
  const stop = () => {
    cancelAnimationFrame(raf.current);
    const el = ref.current;
    if (el) { el.style.transform = ''; el.style.opacity = '1'; el.style.filter = ''; el.style.clipPath = ''; }
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return (
    <button onClick={onClick} onMouseEnter={run} onMouseLeave={stop} draggable={draggable} onDragStart={onDragStart} className="group text-left min-w-0">
      <div className={`relative aspect-[16/9] rounded-md overflow-hidden bg-[#0d0d0f] ring-2 ${active ? 'ring-brand-400' : 'ring-transparent group-hover:ring-white/40'}`}>
        <div ref={ref} className="absolute inset-[18%] rounded bg-gradient-to-br from-sky-400 to-emerald-400 flex items-center justify-center text-[10px] font-black text-black">AxT</div>
      </div>
      <div className="mt-1 text-[11px] text-white/85 truncate">{anim.name}</div>
    </button>
  );
}

// ---------------- Geçişler ----------------
// Fareyle üzerine gelince A→B örneğini oynatan geçiş kutucuğu
export function TransitionTile({ t, active, onClick, draggable, onDragStart }) {
  const ref = useRef(null);
  const raf = useRef(0);
  const [hover, setHover] = useState(false);
  useEffect(() => {
    if (!hover) return undefined;
    const t0 = performance.now();
    const loop = () => {
      const k = ((performance.now() - t0) / 1000) % 1.8;
      if (ref.current) drawTransitionFrame(t.id, Math.min(1, Math.max(0, (k - 0.2) / 1.2)), ref.current);
      raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf.current);
  }, [hover, t.id]);
  return (
    <div onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} className="relative min-w-0 flex flex-col">
      <Tile label={t.name} image={thumb('transition', t.id)} active={active} onClick={onClick} draggable={draggable} onDragStart={onDragStart}>
        {hover && <canvas ref={ref} width={192} height={108} className="absolute inset-0 w-full h-full pointer-events-none" />}
      </Tile>
    </div>
  );
}

function TransitionsPanel({ ctx }) {
  const [cat, setCat] = useState('all');
  const [edge, setEdge] = useState('in');
  const list = TRANSITIONS.filter((t) => cat === 'all' || t.cat === cat);
  const p = ctx.project;
  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
      <div className="grid grid-cols-3 gap-1">
        {[['in', 'Kesim / baş'], ['out', 'Klip sonu']].map(([id, l]) => (
          <button key={id} onClick={() => setEdge(id)} className={`h-7 rounded-md text-[11px] font-semibold ${edge === id ? 'bg-white text-black' : 'bg-white/[0.06] text-white/70 hover:text-white'}`}>{l}</button>
        ))}
        <button onClick={() => ctx.applyTransitionAll('random')} title="Her kesime rastgele bir geçiş" className="h-7 rounded-md bg-white/[0.06] text-white/70 hover:text-white text-[11px] font-semibold">🎲 Rastgele</button>
      </div>
      <div className="text-[10px] text-white/50">
        {edge === 'in' ? 'Tıkla: seçili klibin başına / en yakın kesime ekler (önceki klip yoksa siyahtan açılır) · Sürükle: kesimdeki klibin üzerine bırak' : 'Tıkla: seçili klibin sonuna ekler (siyaha / boşluğa kapanış)'} · Üzerine gel: önizle
      </div>
      <div className="flex flex-wrap gap-1">
        {TRANSITION_CATEGORIES.map(([id, label]) => (
          <button key={id} onClick={() => setCat(id)} className={`h-6 px-2 rounded-full text-[11px] font-semibold ${cat === id ? 'bg-white text-black' : 'bg-white/[0.06] text-white/70 hover:text-white'}`}>{label}</button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {list.map((t) => (
          <TransitionTile key={t.id} t={t} onClick={() => ctx.applyTransition(t.id, undefined, edge)} draggable onDragStart={drag({ kind: 'transition', id: t.id })} />
        ))}
      </div>
      <div className="rounded-lg bg-white/[0.035] p-3 space-y-2">
        <div className="text-[11px] font-semibold text-white/70">Varsayılanlar</div>
        <div className="flex items-center gap-2 text-[11px] text-white/60">
          <span className="flex-1">Geçiş süresi</span>
          <input aria-label="Geçiş süresi (saniye)" type="range" min={0.1} max={3} step={0.05} value={p.transitionDuration || 0.6} onChange={(e) => ctx.setProjectProp({ transitionDuration: Number(e.target.value) })} className="axt-range w-24" style={{ '--pct': `${(((p.transitionDuration || 0.6) - 0.1) / 2.9) * 100}%` }} />
          <span className="w-10 text-right font-mono">{(p.transitionDuration || 0.6).toFixed(2)}</span>
        </div>
        <label className="flex items-center justify-between text-[11px] text-white/60 cursor-pointer">
          <span>Geçişe "vuuş" sesi ekle</span>
          <input type="checkbox" checked={!!p.transitionSound} onChange={(e) => ctx.setProjectProp({ transitionSound: e.target.checked })} />
        </label>
      </div>
    </div>
  );
}

// ---------------- Ses ----------------
function SoundRow({ name, duration, playing, onPlay, onAdd, dragPayload, icon }) {
  return (
    <div draggable onDragStart={drag(dragPayload)} className="group flex items-center gap-2 h-11 px-1.5 rounded-md hover:bg-white/5 cursor-grab">
      <button onClick={onPlay} className="w-9 h-9 shrink-0 rounded-md bg-gradient-to-br from-white/15 to-white/5 flex items-center justify-center text-white">
        {playing ? <Pause className="w-3.5 h-3.5" /> : icon || <Play className="w-3.5 h-3.5 fill-current" />}
      </button>
      <div className="flex-1 min-w-0 text-[12px] font-semibold truncate">{name}</div>
      <span className="text-[11px] text-white/50 font-mono">{fmtDur(duration)}</span>
      <button onClick={onAdd} title="Zaman çizelgesine ekle" className="w-6 h-6 rounded bg-white/10 hover:bg-brand-400 hover:text-black opacity-0 group-hover:opacity-100 flex items-center justify-center"><Plus className="w-3.5 h-3.5" /></button>
    </div>
  );
}

function AudioPanel({ ctx, initialCat = null, hideBuiltin = false }) {
  const [cat, setCat] = useState(initialCat);
  const [q, setQ] = useState('');
  const hit = (name) => !q || String(name).toLocaleLowerCase('tr').includes(q.toLocaleLowerCase('tr'));
  const [playing, setPlaying] = useState(null);
  const folders = ctx.library.folders.filter((f) => f.category === 'sound');
  useEffect(() => () => stopPreview(), []);
  const play = async (id, fn) => {
    if (playing === id) { stopPreview(); setPlaying(null); return; }
    setPlaying(id);
    const a = await fn();
    if (a) a.onended = () => setPlaying((p) => (p === id ? null : p));
  };
  useEffect(() => { for (const f of folders) if (!ctx.folderFiles[f.path]) ctx.scanFolder(f.path); }, [folders.length]); // eslint-disable-line
  if (!cat) {
    const cats = [
      ...(hideBuiltin ? [] : [{ id: 'builtin', name: 'Dahili efektler', count: SFX_LIST.length }]),
      ...folders.flatMap((f) => {
        const files = ctx.folderFiles[f.path];
        if (!files) return [{ id: `${f.path}::*`, name: f.name, count: undefined, folder: f }];
        const groups = groupFiles(files.filter((x) => x.kind === 'audio'));
        if (!groups.length) return [{ id: `${f.path}::*`, name: f.name, count: 0, folder: f }];
        return groups.map(([g, list]) => ({ id: `${f.path}::${g}`, name: g ? `${f.name} / ${g}` : f.name, count: list.length, folder: f }));
      }),
      ...(hideBuiltin ? [] : [{ id: 'mine', name: 'İçe aktarılan sesler', count: ctx.imported.filter((m) => m.kind === 'audio').length }]),
    ];
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
        {cats.map((c) => (
          <button key={c.id} onClick={() => setCat(c.id)} className="w-full flex items-center gap-3 p-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-left">
            <div className="w-10 h-10 rounded-md bg-gradient-to-br from-fuchsia-500/50 to-sky-500/50 flex items-center justify-center"><Music className="w-4 h-4" /></div>
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-bold truncate">{c.name}</div>
              {c.folder && <span role="button" tabIndex={0} title="Klasörü kaldır" onClick={(e) => { e.stopPropagation(); ctx.removeFolder(c.folder.path); }} className="float-right -mt-4 text-white/50 hover:text-red-400"><X className="w-3 h-3" /></span>}
              <div className="text-[11px] text-white/50">{c.count ?? '…'} ses</div>
            </div>
          </button>
        ))}
        <div className="grid grid-cols-2 gap-1.5 pt-2">
          <button onClick={() => ctx.addFolder('sound')} className="h-9 rounded-md bg-white/10 hover:bg-white/15 text-[12px] font-semibold flex items-center justify-center gap-1.5"><FolderPlus className="w-3.5 h-3.5" /> Ses klasörü</button>
          <button onClick={() => ctx.importFiles('audio')} className="h-9 rounded-md bg-white/10 hover:bg-white/15 text-[12px] font-semibold flex items-center justify-center gap-1.5"><Upload className="w-3.5 h-3.5" /> Ses dosyası</button>
        </div>
        <div className="text-[10px] text-white/50 leading-relaxed">Meme seslerini, müziklerini bir klasöre koy ve “Ses klasörü” ile ekle; burada kategori olarak görünür.</div>
      </div>
    );
  }
  let rows = [];
  let title = '';
  if (cat === 'builtin') {
    title = 'Dahili efektler';
    rows = SFX_LIST.filter((s) => hit(s.name)).map((s) => (
      <SoundRow key={s.id} name={s.name} duration={s.duration} playing={playing === s.id}
        onPlay={() => play(s.id, () => previewSfx(s.id))} onAdd={() => ctx.addSfx(s.id)} dragPayload={{ kind: 'sfx', id: s.id }} />
    ));
  } else if (cat === 'mine') {
    title = 'İçe aktarılan sesler';
    rows = ctx.imported.filter((m) => m.kind === 'audio' && hit(m.name)).map((m) => (
      <SoundRow key={m.path} name={m.name} duration={m.duration} playing={playing === m.path}
        onPlay={() => play(m.path, async () => playUrl(m.url))} onAdd={() => ctx.addMedia(m)} dragPayload={{ kind: 'media', media: m }} />
    ));
  } else {
    const [path, group] = cat.split('::');
    const folder = folders.find((f) => f.path === path);
    title = folder ? (group && group !== '*' ? `${folder.name} / ${group}` : folder.name) : 'Klasör';
    const files = (ctx.folderFiles[path] || []).filter((x) => x.kind === 'audio' && (group === '*' || (x.group || '') === group) && hit(x.name));
    rows = files.map((m) => (
      <SoundRow key={m.path} name={m.name} duration={m.duration} playing={playing === m.path}
        onPlay={() => play(m.path, async () => playUrl(m.url))} onAdd={() => ctx.addFile(m, 'sound')} dragPayload={{ kind: 'file', file: m, category: 'sound' }} />
    ));
  }
  return (
    <div className="flex flex-col flex-1 min-h-0">
      <PanelHeader title={title} onBack={initialCat ? undefined : () => { stopPreview(); setPlaying(null); setCat(null); setQ(''); }} />
      <label className="mx-2 mb-2 flex items-center gap-2 h-8 px-2 rounded-md bg-white/5">
        <Search className="w-3.5 h-3.5 text-white/50" />
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="Ses ara" className="bg-transparent outline-none text-[12px] w-full" />
      </label>
      <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-3">{rows.length ? rows : <Empty>Ses yok.</Empty>}</div>
    </div>
  );
}

// ---------------- Kayıt ----------------
function RecordPanel({ ctx }) {
  return <RecordPanelView ctx={ctx} />;
}

// ---------------- Altyazı ----------------
function SubtitlesPanel({ ctx }) {
  return <SubtitlesPanelView ctx={ctx} />;
}

// ---------------- Şablonlar ----------------
const TPL_COLORS = ['from-fuchsia-500/60 to-orange-400/60', 'from-sky-500/60 to-emerald-400/60', 'from-violet-500/60 to-pink-500/60', 'from-amber-400/60 to-red-500/60', 'from-lime-400/60 to-cyan-500/60'];

function TemplatesPanel({ ctx }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(null);
  const run = async (tpl) => {
    setBusy(tpl.id);
    try { await ctx.applyTemplate(tpl); } finally { setBusy(null); }
  };
  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4">
      <div className="text-[10px] text-white/50 leading-relaxed">Şablon, oynatma kafasının olduğu ana uygulanır. Video gerektirenler oynatma kafasının altındaki (ya da seçili) klibi kullanır.</div>
      <div className="grid grid-cols-2 gap-2">
        {ctx.templates.map((tpl, i) => (
          <button key={tpl.id} onClick={() => run(tpl)} disabled={!!busy}
            className="text-left rounded-lg overflow-hidden bg-white/[0.04] hover:bg-white/[0.08] ring-1 ring-white/5 disabled:opacity-60">
            <div className={`h-14 bg-gradient-to-br ${TPL_COLORS[i % TPL_COLORS.length]} flex items-center justify-center text-[12px] font-black tracking-wide`}>
              {busy === tpl.id ? '…' : tpl.name.toUpperCase()}
            </div>
            <div className="p-2">
              <div className="text-[11px] font-bold truncate">{tpl.name}</div>
              <div className="text-[10px] text-white/50 leading-snug line-clamp-2">{tpl.desc}</div>
              {tpl.needsVideo && <div className="mt-1 text-[9px] text-amber-300/80">Video gerekir</div>}
            </div>
          </button>
        ))}
      </div>
      <div className="space-y-2">
        <div className="text-[11px] font-bold text-white/70">Şablonlarım</div>
        <div className="flex gap-1.5">
          <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="Şablon adı"
            className="flex-1 min-w-0 h-8 rounded-md bg-black/40 border border-white/10 px-2 text-[12px] outline-none" />
          <button onClick={() => { ctx.saveTemplate(name.trim()); setName(''); }} disabled={!ctx.selectedCount}
            className="h-8 px-2.5 rounded-md bg-brand-400 text-black text-[11px] font-bold disabled:opacity-40">Kaydet</button>
        </div>
        <div className="text-[10px] text-white/50">Zaman çizelgesinde öğeleri seç (Ctrl ile çoklu), sonra kaydet. Efektler, metinler, sesler ve ayarlarıyla saklanır.</div>
        {ctx.userTemplates.length === 0 && <Empty>Henüz kayıtlı şablon yok.</Empty>}
        {ctx.userTemplates.map((tpl) => (
          <div key={tpl.id} className="flex items-center gap-2 p-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08]">
            <LayoutTemplate className="w-4 h-4 text-white/50 shrink-0" />
            <button onClick={() => run(tpl)} className="flex-1 min-w-0 text-left">
              <div className="text-[12px] font-semibold truncate">{tpl.name}</div>
              <div className="text-[10px] text-white/50">{tpl.items.length} öğe</div>
            </button>
            <button title="Sil" onClick={() => ctx.deleteTemplate(tpl.id)} className="text-white/50 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function LeftPanel({ tab, ctx, onClose }) {
  const def = LEFT_TABS.find((t) => t.id === tab);
  return (
    <div className="w-[260px] shrink-0 bg-gray-900 rounded-xl flex flex-col min-h-0 overflow-hidden">
      {tab !== 'audio' && <PanelHeader title={def?.label} onClose={onClose} />}
      {tab === 'audio' && <PanelHeader title="Ses" onClose={onClose} />}
      {tab === 'library' && <LibraryPanel ctx={ctx} />}
      {tab === 'text' && <TextPanel ctx={ctx} />}
      {tab === 'elements' && <ElementsPanel ctx={ctx} />}
      {tab === 'templates' && <TemplatesPanel ctx={ctx} />}
      {tab === 'vfx' && <VfxPanel ctx={ctx} />}
      {tab === 'transitions' && <TransitionsPanel ctx={ctx} />}
      {tab === 'audio' && <AudioPanelView ctx={ctx} Legacy={AudioPanel} SoundRow={SoundRow} />}
      {tab === 'record' && <RecordPanel ctx={ctx} />}
      {tab === 'subtitles' && <SubtitlesPanel ctx={ctx} />}
    </div>
  );
}
