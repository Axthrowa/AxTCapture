import { shiftKeyframes, allKeyframeTimes } from './engine/keyframes';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, Volume2, VolumeX, Film, Type, Shapes, Sparkles, Music, Image as ImageIcon, Lock, Unlock, Plus, Mic, Headphones, Gamepad2, Monitor, AppWindow, Link2, MousePointer2, ArrowRightToLine, BetweenHorizontalStart, FoldHorizontal, Gauge, Scissors, UnfoldHorizontal, MoveHorizontal, Hand, Ban } from 'lucide-react';
import { itemEnd, fmtTime, sourceTime } from './model';
import { hasRamp } from './engine/ramp';
import { clampTrim, moveItem, patchItem, cohortIds, eventTimes, removeMarker, setSpeed, unlinkItems, relinkItems, groupItems, ungroupItems, removeEmptyTracks } from './actions';
import { TOOLS, LABEL_COLORS, rippleTrim, rollEdit, rateStretch, slipItem, slideItem, razor, selectForward, gapAt, toggleEnabled, insertTrack, deleteTrack } from './timelineTools';
import { useWaveform, useFilmstrip, WAVE_RATE, STRIP_FRAMES } from './assets';
import { MarkerIcon, markerStyle } from '../shell/eventMarkers';

const RULER_H = 40;
const HEAD_W = 156;
const ROW_H = { video: 42, audio: 36 };

function rowHeight(track) {
  return track.height || ROW_H[track.kind] || 40;
}

export const TOOL_ICON = { select: MousePointer2, trackfwd: ArrowRightToLine, ripple: BetweenHorizontalStart, rolling: FoldHorizontal, rate: Gauge, razor: Scissors, slip: UnfoldHorizontal, slide: MoveHorizontal, hand: Hand };
const TOOL_CURSOR = { select: '', trackfwd: 'e-resize', ripple: 'col-resize', rolling: 'col-resize', rate: 'col-resize', razor: 'crosshair', slip: 'ew-resize', slide: 'move', hand: 'grab' };

/** Zaman kodu: SS:DD:SS:KK (Premiere biçimi). */
export function timecode(t, fps = 60) {
  const f = Math.max(1, Math.round(fps));
  const total = Math.max(0, Math.round(t * f));
  const fr = total % f;
  const sec = Math.floor(total / f);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(sec / 3600))}:${p(Math.floor(sec / 60) % 60)}:${p(sec % 60)}:${p(fr)}`;
}

/** Araç paleti (Premiere'deki dikey araç çubuğu). */
export function ToolPalette({ tool, setTool }) {
  return (
    <div className="w-9 shrink-0 flex flex-col items-center gap-0.5 py-1.5 bg-[#141416] border-r border-white/5">
      {TOOLS.map((t) => {
        const Icon = TOOL_ICON[t.id];
        const on = tool === t.id;
        return (
          <button key={t.id} onClick={() => setTool(t.id)} title={`${t.label} (${t.key.toUpperCase()}) — ${t.hint}`}
            className={`w-7 h-7 rounded-md flex items-center justify-center transition ${on ? 'bg-brand-400 text-black' : 'text-white/55 hover:text-white hover:bg-white/10'}`}>
            <Icon className="w-3.5 h-3.5" />
          </button>
        );
      })}
    </div>
  );
}

const TYPE_STYLE = {
  video: 'bg-[#1f6f2a] ring-[#3ea34f]',
  image: 'bg-[#2c4a7a] ring-[#4a76c0]',
  gif: 'bg-[#5b2c7a] ring-[#8a4ac0]',
  text: 'bg-[#6b3fd1] ring-[#9b74ff]',
  shape: 'bg-[#1f5c8a] ring-[#3d8fd1]',
  adjustment: 'bg-[#a8551b] ring-[#e0832f]',
  audio: 'bg-[#155e63] ring-[#2aa1a8]',
};

// Ayrı kaydedilmiş ses kaynakları: simge ve renk
const SOURCE_ICON = { mic: Mic, discord: Headphones, game: Gamepad2, desktop: Monitor, system: Monitor, app: AppWindow };
const SOURCE_STYLE = {
  game: 'bg-[#7a1f24] ring-[#c0454c]',
  discord: 'bg-[#3b3f8f] ring-[#6a70d8]',
  mic: 'bg-[#7a3f1f] ring-[#c0743d]',
  desktop: 'bg-[#4a4a55] ring-[#7a7a88]',
  system: 'bg-[#4a4a55] ring-[#7a7a88]',
  app: 'bg-[#1f5c5a] ring-[#3d9c98]',
};

const TYPE_ICON = { video: Film, image: ImageIcon, gif: ImageIcon, text: Type, shape: Shapes, adjustment: Sparkles, audio: Music };

function Filmstrip({ item, width, height, zoom }) {
  const url = useFilmstrip(item.media?.path);
  if (!url || !item.media?.duration) return null;
  const fw = Math.max(24, (height * 16) / 9);
  const count = Math.min(200, Math.ceil(width / fw));
  const tiles = [];
  for (let i = 0; i < count; i++) {
    const tl = item.start + ((i + 0.5) * fw) / zoom;
    const src = sourceTime(item, tl);
    const idx = Math.max(0, Math.min(STRIP_FRAMES - 1, Math.floor((src / item.media.duration) * STRIP_FRAMES)));
    tiles.push(
      <div
        key={i}
        className="h-full shrink-0 opacity-80"
        style={{
          width: fw,
          backgroundImage: `url("${url}")`,
          backgroundSize: `${fw * STRIP_FRAMES}px ${height}px`,
          backgroundPosition: `-${idx * fw}px 0`,
        }}
      />,
    );
  }
  return <div className="absolute inset-0 flex overflow-hidden pointer-events-none">{tiles}</div>;
}

function Waveform({ item, width, height, color = 'rgba(255,255,255,0.55)' }) {
  const data = useWaveform(item.media?.path, item.type === 'audio' ? item.stream || 0 : 0);
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !data) return;
    const w = Math.max(1, Math.min(8000, Math.floor(width)));
    c.width = w;
    c.height = height;
    const x = c.getContext('2d');
    x.clearRect(0, 0, w, height);
    x.fillStyle = color;
    const mid = height / 2;
    for (let px = 0; px < w; px++) {
      const t0 = sourceTime(item, item.start + (px / w) * item.duration);
      const t1 = sourceTime(item, item.start + ((px + 1) / w) * item.duration);
      let peak = 0;
      for (let k = Math.floor(t0 * WAVE_RATE); k <= Math.floor(t1 * WAVE_RATE) && k < data.length; k++) peak = Math.max(peak, data[k] || 0);
      const v = (peak / 255) * (item.muted ? 0.15 : Math.min(1.5, item.volume ?? 1));
      const hgt = Math.max(1, v * (height - 4));
      x.fillRect(px, mid - hgt / 2, 1, hgt);
    }
  }, [data, width, height, item.in, item.duration, item.speed, item.ramp, item.volume, item.muted, color]);
  if (!data) return null;
  return <canvas ref={ref} className="absolute inset-0 w-full h-full pointer-events-none" />;
}

// FAZ F4: ses zarfı tutamaçları — köşelerden yavaşça aç/kapat, yatay çizgiyle ses seviyesi
function AudioEnvelope({ item, zoom, height, onEnvelope }) {
  const h = height;
  const vol = item.muted ? 0 : item.volume ?? 1;
  const y = Math.round((1 - Math.min(2, vol) / 2) * (h - 8)) + 4;
  const drag = (kind) => (e) => {
    e.stopPropagation();
    e.preventDefault();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const start = { fadeIn: item.fadeIn || 0, fadeOut: item.fadeOut || 0, volume: item.volume ?? 1 };
    const key = `env-${kind}-${item.id}-${Date.now()}`;
    const move = (ev) => {
      const dx = (ev.clientX - x0) / zoom;
      const max = Math.min(10, item.duration / 2);
      if (kind === 'in') onEnvelope(item.id, { fadeIn: Math.max(0, Math.min(max, start.fadeIn + dx)) }, key);
      else if (kind === 'out') onEnvelope(item.id, { fadeOut: Math.max(0, Math.min(max, start.fadeOut - dx)) }, key);
      else onEnvelope(item.id, { volume: Math.max(0, Math.min(2, start.volume - ((ev.clientY - y0) / (h - 8)) * 2)) }, key);
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const fi = (item.fadeIn || 0) * zoom;
  const fo = (item.fadeOut || 0) * zoom;
  return (
    <>
      <div onPointerDown={drag('vol')} title={`Ses seviyesi %${Math.round(vol * 100)} — yukarı/aşağı sürükle`}
        className="absolute h-2 -mt-1 cursor-ns-resize group/vol" style={{ top: y, left: fi, right: fo }}>
        <div className="h-px mt-1 bg-brand-400 group-hover/vol:h-0.5" />
      </div>
      <div onPointerDown={drag('in')} title="Yavaşça aç — sürükle" className="absolute w-2.5 h-2.5 -ml-[5px] -mt-[5px] rounded-full bg-brand-400 ring-1 ring-black/60 cursor-ew-resize" style={{ left: Math.max(5, fi), top: y }} />
      <div onPointerDown={drag('out')} title="Yavaşça kapat — sürükle" className="absolute w-2.5 h-2.5 -mr-[5px] -mt-[5px] rounded-full bg-brand-400 ring-1 ring-black/60 cursor-ew-resize" style={{ right: Math.max(5, fo), top: y }} />
    </>
  );
}

function TimelineItem({ item, zoom, height, selected, linked, onPointerDown, showWave, onSelectTransition, transitionSelected, ghost, onEnvelope, cursor, onContextMenu, onSeek }) {
  const left = item.start * zoom;
  const width = Math.max(4, item.duration * zoom);
  const Icon = (item.type === 'audio' && SOURCE_ICON[item.sourceKind]) || TYPE_ICON[item.type] || Film;
  const style = (item.type === 'audio' && SOURCE_STYLE[item.sourceKind]) || TYPE_STYLE[item.type] || 'bg-white/20';
  const label = item.type === 'text' ? item.text?.content?.split('\n')[0] || 'Metin' : item.name;
  const tr = item.transitionIn;
  return (
    <div
      data-item-id={item.id}
      onPointerDown={(e) => onPointerDown(e, item, 'move')}
      onContextMenu={(e) => onContextMenu?.(e, item)}
      title={item.disabled ? 'Devre dışı (Shift+E ile etkinleştir)' : undefined}
      className={`absolute top-[3px] rounded-md overflow-hidden ${cursor ? '' : 'cursor-grab active:cursor-grabbing'} ring-1 ${style} ${selected ? '!ring-2 !ring-white z-10' : linked ? '!ring-1 !ring-white/60' : ''} ${ghost ? 'opacity-60' : ''} ${item.disabled ? 'opacity-40 saturate-0' : ''}`}
      style={{ left, width, height: height - 6, ...(cursor ? { cursor } : {}), ...(item.label ? { backgroundColor: item.label } : {}) }}
    >
      {item.disabled && <div className="absolute inset-0 pointer-events-none bg-[repeating-linear-gradient(135deg,rgba(0,0,0,0.35)_0_6px,transparent_6px_12px)]" />}
      {item.type === 'video' && <Filmstrip item={item} width={width} height={height - 6} zoom={zoom} />}
      {(item.type === 'image' || item.type === 'gif') && item.media?.url && (
        <div className="absolute inset-0 opacity-60" style={{ backgroundImage: `url("${item.media.url}")`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' }} />
      )}
      {(item.type === 'audio' || (item.type === 'video' && showWave && item.media?.hasAudio !== false && !item.audioSplit)) && (
        <div className={`absolute inset-x-0 ${item.type === 'video' ? 'bottom-0 h-1/2 bg-black/30' : 'inset-y-0'}`}>
          <Waveform item={item} width={width} height={item.type === 'video' ? Math.round((height - 6) / 2) : height - 6} />
        </div>
      )}
      <div className="absolute left-1.5 top-1 right-2 flex items-center gap-1 min-w-0 pointer-events-none">
        <span className="shrink-0 w-4 h-4 rounded bg-black/40 flex items-center justify-center">
          <Icon className="w-2.5 h-2.5 text-white" />
        </span>
        {item.disabled && <Ban className="w-3 h-3 text-white shrink-0" />}
        <span className="text-[11px] font-semibold text-white truncate drop-shadow">{label}</span>
        {item.effects?.length > 0 && <Sparkles className="w-3 h-3 text-lime-300 shrink-0" />}
        {hasRamp(item) ? (
          <span className="text-[9px] px-1 rounded bg-black/40 text-white shrink-0">rampa</span>
        ) : item.speed && item.speed !== 1 && <span className="text-[9px] px-1 rounded bg-black/40 text-white shrink-0">{item.speed}x</span>}
        {item.duck > 0 && <span className="text-[9px] px-1 rounded bg-black/40 text-white shrink-0">kısma</span>}
        {item.freeze && <span className="text-[9px] px-1 rounded bg-black/40 text-white shrink-0">❄</span>}
        {item.linkGroup && <Link2 className="w-3 h-3 text-white/70 shrink-0" title="Bağlı" />}
        {item.bundleId && <span className="text-[9px] font-black text-brand-400 shrink-0" title="Grup">G</span>}
        {item.muted && !item.audioSplit && <VolumeX className="w-3 h-3 text-white/80 shrink-0" />}
      </div>
      {item.fadeIn > 0 && <div className="absolute left-0 top-0 bottom-0 bg-gradient-to-r from-black/50 to-transparent pointer-events-none" style={{ width: item.fadeIn * zoom }} />}
      {item.fadeOut > 0 && <div className="absolute right-0 top-0 bottom-0 bg-gradient-to-l from-black/50 to-transparent pointer-events-none" style={{ width: item.fadeOut * zoom }} />}
      <div onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e, item, 'left'); }} className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/0 hover:bg-white/40 flex items-center justify-center">
        <span className="w-0.5 h-3 bg-white/80 rounded" />
      </div>
      <div onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e, item, 'right'); }} className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/0 hover:bg-white/40 flex items-center justify-center">
        <span className="w-0.5 h-3 bg-white/80 rounded" />
      </div>
      {selected && item.type === 'audio' && onEnvelope && <AudioEnvelope item={item} zoom={zoom} height={height - 6} onEnvelope={onEnvelope} />}
      {(item.beats || []).map((b) => {
        const local = (b - (item.in || 0)) / (item.speed || 1);
        if (local < 0 || local > item.duration) return null;
        return <span key={`b${b}`} className="absolute top-0 bottom-0 w-px bg-brand-400/70 pointer-events-none" style={{ left: local * zoom }} />;
      })}
      {allKeyframeTimes(item).map((t) => (
        <span key={t} title="Anahtar kare" className="absolute bottom-0.5 w-2 h-2 -ml-1 rotate-45 bg-amber-300 ring-1 ring-black/60 pointer-events-none" style={{ left: t * zoom }} />
      ))}
      {(item.type === 'video' ? item.media?.events || [] : []).map((ev, i) => {
        const local = (ev.seconds - (item.in || 0)) / (item.speed || 1);
        if (local < -0.05 || local > item.duration + 0.05) return null;
        const marker = { kind: ev.kind, label: ev.label };
        return (
          <button
            key={`ev${i}`}
            title={`${markerStyle(marker).name} · ${fmtTime(item.start + local)}`}
            onPointerDown={(e) => { e.stopPropagation(); onSeek?.(item.start + Math.max(0, local)); }}
            className="absolute bottom-0.5 -translate-x-1/2 z-10"
            style={{ left: local * zoom }}
          >
            <MarkerIcon marker={marker} size={14} />
          </button>
        );
      })}
      {tr?.type && (
        <button
          title="Geçiş"
          onPointerDown={(e) => { e.stopPropagation(); onSelectTransition(item.id, 'in'); }}
          className={`absolute top-1/2 -translate-y-1/2 w-5 h-5 rotate-45 rounded-sm ${transitionSelected === 'in' ? 'bg-brand-400' : 'bg-white'} shadow`}
          style={{ left: -2 }}
        />
      )}
      {item.transitionOut?.type && (
        <button
          title="Klip sonu geçişi"
          onPointerDown={(e) => { e.stopPropagation(); onSelectTransition(item.id, 'out'); }}
          className={`absolute top-1/2 -translate-y-1/2 w-5 h-5 rotate-45 rounded-sm ${transitionSelected === 'out' ? 'bg-brand-400' : 'bg-white'} shadow`}
          style={{ right: -2 }}
        />
      )}
    </div>
  );
}

function Ruler({ zoom, duration, width, onSeekStart, markers = [], events = [], onMarkerRemove, onJump, inOut }) {
  const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  const major = steps.find((s) => s * zoom >= 80) || 600;
  const minor = major / (major >= 1 ? 10 : 5);
  const ticks = [];
  const total = Math.max(duration + 30, width / zoom);
  for (let t = 0; t <= total; t += minor) {
    const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
    ticks.push(
      <div key={t.toFixed(3)} className="absolute bottom-0" style={{ left: t * zoom }}>
        <div className={`w-px ${isMajor ? 'h-2.5 bg-white/50' : 'h-1.5 bg-white/20'}`} />
        {isMajor && <div className={`absolute bottom-3 ${t < 1e-6 ? 'left-1' : '-translate-x-1/2'} text-[10px] text-white/55 font-mono whitespace-nowrap`}>{fmtRuler(t)}</div>}
      </div>,
    );
  }
  return (
    <div className="sticky top-0 z-20 bg-[#141416] cursor-pointer" style={{ height: RULER_H, width: total * zoom + 200 }} onPointerDown={onSeekStart}>
      {inOut && inOut.a != null && (
        <div className="absolute bottom-0 h-2 bg-brand-400/45 border-x-2 border-brand-400 pointer-events-none" title="Giriş / çıkış aralığı" style={{ left: inOut.a * zoom, width: Math.max(2, ((inOut.b ?? duration) - inOut.a) * zoom) }} />
      )}
      {ticks}
      {events.map((ev, i) => {
        const marker = { kind: ev.kind, label: ev.label };
        return (
          <button
            key={`e${i}`}
            title={`${ev.label || markerStyle(marker).name} · ${fmtTime(ev.t)}`}
            onPointerDown={(e) => { e.stopPropagation(); onJump(ev.t); }}
            className="absolute top-0.5 -translate-x-1/2 z-10"
            style={{ left: ev.t * zoom }}
          >
            <MarkerIcon marker={marker} size={16} />
          </button>
        );
      })}
      {markers.map((m) => (
        <button
          key={m.id}
          title={`İşaretçi · ${fmtTime(m.t)} — sağ tık: kaldır`}
          onPointerDown={(e) => { e.stopPropagation(); if (e.button === 0) onJump(m.t); }}
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onMarkerRemove(m.id); }}
          className="absolute top-0 -ml-[5px] w-[10px] h-3 bg-brand-400 [clip-path:polygon(0_0,100%_0,100%_65%,50%_100%,0_65%)]"
          style={{ left: m.t * zoom }}
        />
      ))}
    </div>
  );
}

function fmtRuler(t) {
  // Adımlar toplanırken kayan nokta hatası birikir (9.9999 → "0:010.0"); önce 0,1 sn'ye yuvarla.
  const tenths = Math.round(t * 10);
  const m = Math.floor(tenths / 600);
  const rest = tenths - m * 600;
  const sec = Math.floor(rest / 10);
  const frac = rest % 10;
  return `${m}:${String(sec).padStart(2, '0')}${frac ? `.${frac}` : ''}`;
}


const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2, 4];

function trackLabels(tracks) {
  const vids = tracks.filter((t) => t.kind === 'video');
  const auds = tracks.filter((t) => t.kind !== 'video');
  const out = {};
  vids.forEach((t, i) => { out[t.id] = `V${vids.length - i}`; });
  auds.forEach((t, i) => { out[t.id] = `A${i + 1}`; });
  return out;
}

function MenuItem({ children, onClick, disabled, hint, danger }) {
  return (
    <button disabled={disabled} onClick={onClick}
      className={`w-full flex items-center justify-between gap-6 px-3 py-1.5 text-left text-[12px] rounded-md disabled:opacity-35 ${danger ? 'text-red-300 hover:bg-red-500/20' : 'text-white/85 hover:bg-white/10'}`}>
      <span>{children}</span>{hint && <span className="text-[10px] text-white/50 font-mono">{hint}</span>}
    </button>
  );
}
const Sep = () => <div className="my-1 h-px bg-white/10" />;

export default function Timeline({
  project, time, zoom, setZoom, selection, setSelection, commit, onSeek, onDropPayload, showWave, snapping, playing,
  tool = 'select', setTool, inOut = null, linkSel = true, clipActions = {}, fps = 60,
}) {
  const scrollRef = useRef(null);
  const tracksRef = useRef(null);
  const [drag, setDrag] = useState(null); // { ids, mode, preview: Map(id -> patch), info }
  const [dropHint, setDropHint] = useState(null);
  const [menu, setMenu] = useState(null); // { kind: 'item'|'track', x, y, ... }
  const [renaming, setRenaming] = useState(null);
  const [hoverT, setHoverT] = useState(null);
  const duration = useMemo(() => project.items.reduce((m, i) => Math.max(m, itemEnd(i)), 0), [project.items]);
  const [viewW, setViewW] = useState(1000);
  const labels = useMemo(() => trackLabels(project.tracks), [project.tracks]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!menu) return undefined;
    const close = () => setMenu(null);
    const onKey = (e) => e.key === 'Escape' && close();
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', close);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', onKey); window.removeEventListener('blur', close); };
  }, [menu]);

  // Oynatırken oynatma kafasını görünür tut
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !playing) return;
    const x = time * zoom;
    if (x > el.scrollLeft + el.clientWidth - HEAD_W - 60 || x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 120);
  }, [time, zoom, playing]);

  const rows = useMemo(() => {
    let y = 0;
    return project.tracks.map((t) => {
      const h = rowHeight(t);
      const r = { track: t, y, h };
      y += h;
      return r;
    });
  }, [project.tracks]);
  const totalH = rows.reduce((s, r) => s + r.h, 0);

  const timeFromClientX = (clientX) => {
    const el = scrollRef.current;
    const rect = el.getBoundingClientRect();
    return Math.max(0, (clientX - rect.left - HEAD_W + el.scrollLeft) / zoom);
  };
  const rowFromClientY = (clientY) => {
    const rect = tracksRef.current.getBoundingClientRect();
    const y = clientY - rect.top;
    return rows.find((r) => y >= r.y && y < r.y + r.h) || null;
  };

  const snapPoints = (excludeIds) => {
    const pts = [0, time];
    if (inOut?.a != null) pts.push(inOut.a);
    if (inOut?.b != null) pts.push(inOut.b);
    for (const m of project.markers || []) pts.push(m.t);
    for (const it of project.items) {
      if (excludeIds.includes(it.id)) continue;
      pts.push(it.start, itemEnd(it));
      // Müzik vuruşları da mıknatısa yapışma noktasıdır
      for (const b of it.beats || []) {
        const t = it.start + (b - (it.in || 0)) / (it.speed || 1);
        if (t >= it.start && t <= itemEnd(it)) pts.push(t);
      }
    }
    return pts;
  };
  const altRef = useRef(false);
  const snap = (t, pts) => {
    if (!snapping || altRef.current) return t;
    const thr = 8 / zoom;
    let best = t;
    let bd = thr;
    for (const p of pts) {
      const d = Math.abs(p - t);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  };

  const startSeek = (e) => {
    e.preventDefault();
    onSeek(timeFromClientX(e.clientX));
    const move = (ev) => onSeek(timeFromClientX(ev.clientX));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // El aracı: zaman çizelgesini sürükleyerek kaydır
  const startPan = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const el = scrollRef.current;
    const sx = el.scrollLeft;
    const sy = el.scrollTop;
    const x0 = e.clientX;
    const y0 = e.clientY;
    el.style.cursor = 'grabbing';
    const move = (ev) => { el.scrollLeft = sx - (ev.clientX - x0); el.scrollTop = sy - (ev.clientY - y0); };
    const up = () => {
      el.style.cursor = '';
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // Araç işlemleri (dalgalı, yuvarlanan, hız, slip, slide): canlı önizleme, bırakınca tek geri alma adımı
  const runOp = (e, item, fn, describe) => {
    setSelection({ type: 'items', ids: [item.id] });
    const x0 = e.clientX;
    const base = project;
    const before = new Map(base.items.map((i) => [i.id, i]));
    let last = null;
    const move = (ev) => {
      altRef.current = !!ev.altKey;
      if (last === null && Math.abs(ev.clientX - x0) < 2) return;
      const dx = (ev.clientX - x0) / zoom;
      last = dx;
      const next = fn(base, dx);
      const preview = new Map();
      for (const it of next.items) if (before.get(it.id) !== it) preview.set(it.id, it);
      const now = next.items.find((i) => i.id === item.id);
      setDrag({ mode: 'op', preview, info: describe ? { text: describe(now, dx), x: ev.clientX, y: ev.clientY } : null });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      if (last === null) return;
      const dx = last;
      commit((p) => fn(p, dx));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const sec = (d) => `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(2)} sn`;

  const toolOp = (effTool, item, mode) => {
    const o = item;
    const end = itemEnd(o);
    const pts = () => snapPoints([o.id]);
    if (effTool === 'ripple' && mode !== 'move') {
      const P = pts();
      return [mode === 'left'
        ? (p, dx) => rippleTrim(p, o.id, 'left', snap(o.start + dx, P))
        : (p, dx) => rippleTrim(p, o.id, 'right', snap(end + dx, P) - o.start),
      (now) => `Dalgalı · süre ${(now?.duration ?? 0).toFixed(2)} sn (${sec((now?.duration ?? 0) - o.duration)})`];
    }
    if (effTool === 'rolling' && mode !== 'move') {
      const P = pts();
      if (mode === 'right') return [(p, dx) => rollEdit(p, o.id, snap(end + dx, P)), (now) => `Yuvarlanan · ${sec((now ? itemEnd(now) : end) - end)}`];
      const prev = project.items.find((i) => i.trackId === o.trackId && i.id !== o.id && Math.abs(itemEnd(i) - o.start) < 0.02);
      if (prev) return [(p, dx) => rollEdit(p, prev.id, snap(o.start + dx, P)), (now) => `Yuvarlanan · ${sec((now?.start ?? o.start) - o.start)}`];
      return null;
    }
    if (effTool === 'rate' && mode !== 'move') {
      const P = pts();
      const describe = (now) => `Hız %${Math.round((now?.speed || 1) * 100)} · ${(now?.duration ?? 0).toFixed(2)} sn`;
      if (mode === 'right') return [(p, dx) => rateStretch(p, o.id, snap(end + dx, P) - o.start), describe];
      return [(p, dx) => {
        const ns = Math.max(0, snap(o.start + dx, P));
        let out = rateStretch(p, o.id, end - ns);
        for (const it of out.items) {
          const was = p.items.find((x) => x.id === it.id);
          if (was && was !== it && Math.abs(was.start - o.start) < 0.02) out = patchItem(out, it.id, { start: Math.max(0, end - it.duration) });
        }
        return out;
      }, describe];
    }
    if (effTool === 'slip' && mode === 'move') return [(p, dx) => slipItem(p, o.id, -dx), (now) => `Slip · kaynak ${(now?.in ?? 0).toFixed(2)} sn (${sec((now?.in ?? 0) - (o.in || 0))})`];
    if (effTool === 'slide' && mode === 'move') {
      const P = pts();
      return [(p, dx) => {
        const s1 = snap(o.start + dx, P) - o.start;
        const s2 = snap(end + dx, P) - end;
        return slideItem(p, o.id, Math.abs(s1 - dx) <= Math.abs(s2 - dx) ? s1 : s2);
      }, (now) => `Slide · ${sec((now?.start ?? o.start) - o.start)}`];
    }
    return null;
  };

  const onItemPointerDown = (e, item, mode) => {
    if (e.button !== 0) return;
    if (tool === 'hand') { startPan(e); return; }
    e.preventDefault();
    e.stopPropagation();
    const lockedTrack = (it) => project.tracks.find((t) => t.id === it?.trackId)?.locked;
    if (tool === 'razor') {
      const t = snap(timeFromClientX(e.clientX), snapPoints([]));
      if (!lockedTrack(item)) commit((p) => razor(p, item.id, t, e.shiftKey));
      return;
    }
    // Seçim aracında Ctrl + kenar = dalgalı kırpma (Premiere gibi)
    const effTool = tool === 'select' && (e.ctrlKey || e.metaKey) && mode !== 'move' ? 'ripple' : tool;
    if (!lockedTrack(item)) {
      const op = toolOp(effTool, item, mode);
      if (op) { runOp(e, item, op[0], op[1]); return; }
    }
    let ids = selection.type === 'items' ? selection.ids : [];
    if (tool === 'trackfwd') {
      ids = selectForward(project, Math.min(item.start, timeFromClientX(e.clientX)), e.shiftKey ? item.trackId : null);
      setSelection({ type: 'items', ids });
      mode = 'move';
    } else if (e.ctrlKey || e.metaKey || e.shiftKey) {
      ids = ids.includes(item.id) ? ids.filter((x) => x !== item.id) : [...ids, item.id];
      setSelection({ type: 'items', ids });
      return;
    } else {
      if (!ids.includes(item.id) || mode !== 'move') ids = [item.id];
      setSelection({ type: 'items', ids });
    }
    if (lockedTrack(item)) return;
    // Bağlı öğeler (video + ayrı ses izleri) birlikte hareket eder; Alt ya da bağlı seçim kapalıyken tek başına
    const single = ids.length === 1;
    const moving = (e.altKey || !linkSel ? ids : cohortIds(project, ids)).filter((id) => !lockedTrack(project.items.find((i) => i.id === id)));
    const x0 = e.clientX;
    const y0 = e.clientY;
    const originals = new Map(moving.map((id) => [id, project.items.find((i) => i.id === id)]));
    const pts = snapPoints(moving);
    let moved = false;
    let last = null;
    const move = (ev) => {
      altRef.current = !!ev.altKey;
      const dx = (ev.clientX - x0) / zoom;
      if (!moved && Math.abs(ev.clientX - x0) < 3 && Math.abs(ev.clientY - y0) < 3) return;
      moved = true;
      const preview = new Map();
      let info = null;
      if (mode === 'move') {
        const lead = originals.get(item.id);
        let ns = lead.start + dx;
        const s1 = snap(ns, pts);
        const s2 = snap(ns + lead.duration, pts) - lead.duration;
        ns = Math.abs(s1 - ns) <= Math.abs(s2 - ns) ? s1 : s2;
        ns = Math.max(0, ns);
        const delta = ns - lead.start;
        const row = single ? rowFromClientY(ev.clientY) : null;
        const rowOk = row && !row.track.locked;
        for (const [id, o] of originals) {
          preview.set(id, { start: Math.max(0, o.start + delta), trackId: rowOk && id === item.id ? row.track.id : o.trackId });
        }
        info = `${sec(delta)} · ${timecode(ns, fps)}`;
      } else if (mode === 'left') {
        const o = originals.get(item.id);
        let d = clampTrim(project, o, 'left', snap(o.start + dx, pts)) - o.start;
        // Bağlı öğelerin hepsi aynı miktar kırpılır (en kısıtlı olana göre)
        for (const m of originals.values()) {
          if (m.id === o.id || Math.abs(m.start - o.start) > 0.02) continue;
          const dm = clampTrim(project, m, 'left', m.start + d) - m.start;
          d = d >= 0 ? Math.min(d, dm) : Math.max(d, dm);
        }
        for (const m of originals.values()) {
          if (m.id !== o.id && Math.abs(m.start - o.start) > 0.02) continue;
          const ns = m.start + d;
          preview.set(m.id, { start: ns, duration: m.duration - d, in: m.freeze ? m.in : Math.max(0, sourceTime(m, ns)), ...(m.keyframes ? { keyframes: shiftKeyframes(m.keyframes, -d, m.duration - d) } : {}) });
        }
        info = `Baş ${sec(d)} · süre ${(o.duration - d).toFixed(2)} sn`;
      } else if (mode === 'right') {
        const o = originals.get(item.id);
        const end = snap(o.start + o.duration + dx, pts);
        let nd = clampTrim(project, o, 'right', end - o.start);
        let d = nd - o.duration;
        const sameEnd = (m) => m.id === o.id || Math.abs(itemEnd(m) - itemEnd(o)) < 0.02;
        for (const m of originals.values()) {
          if (m.id === o.id || !sameEnd(m)) continue;
          const dm = clampTrim(project, m, 'right', m.duration + d) - m.duration;
          d = d >= 0 ? Math.min(d, dm) : Math.max(d, dm);
        }
        for (const m of originals.values()) if (sameEnd(m)) preview.set(m.id, { duration: m.duration + d });
        info = `Son ${sec(d)} · süre ${(o.duration + d).toFixed(2)} sn`;
      }
      last = preview;
      setDrag({ mode, preview, info: { text: info, x: ev.clientX, y: ev.clientY } });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      if (!moved || !last) return;
      const final = last;
      commit((p) => {
        let out = p;
        for (const [id, patch] of final) {
          if (mode === 'move') out = moveItem(out, id, patch.start, patch.trackId);
          else out = patchItem(out, id, patch);
        }
        return out;
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // Boş alanda tıklama: oynatma kafasını taşı (boşluğa tıklanırsa boşluğu seçer); sürükleme: kutu seçimi
  const [marquee, setMarquee] = useState(null);
  const onBackgroundPointerDown = (e) => {
    if (e.button !== 0) return;
    if (tool === 'hand') { startPan(e); return; }
    e.preventDefault();
    const rect = tracksRef.current.getBoundingClientRect();
    const t0 = timeFromClientX(e.clientX);
    if (tool === 'trackfwd') {
      const row = rowFromClientY(e.clientY);
      const ids = selectForward(project, t0, e.shiftKey && row ? row.track.id : null);
      setSelection(ids.length ? { type: 'items', ids } : { type: 'none' });
      return;
    }
    if (tool === 'razor' && e.shiftKey) {
      const t = snap(t0, snapPoints([]));
      commit((p) => razor(p, null, t, true));
      return;
    }
    const add = e.ctrlKey || e.metaKey || e.shiftKey;
    const base = add && selection.type === 'items' ? selection.ids : [];
    const x0 = e.clientX;
    const y0 = e.clientY;
    let box = null;
    const pick = (ev) => {
      const t1 = timeFromClientX(ev.clientX);
      const ya = Math.min(y0, ev.clientY) - rect.top;
      const yb = Math.max(y0, ev.clientY) - rect.top;
      const ta = Math.min(t0, t1);
      const tb = Math.max(t0, t1);
      const hitRows = new Set(rows.filter((r) => r.y < yb && r.y + r.h > ya).map((r) => r.track.id));
      const ids = project.items.filter((i) => hitRows.has(i.trackId) && i.start < tb && itemEnd(i) > ta).map((i) => i.id);
      return { ta, tb, ya, yb, ids: [...new Set([...base, ...ids])] };
    };
    const move = (ev) => {
      if (!box && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      box = pick(ev);
      setMarquee(box);
      setSelection(box.ids.length ? { type: 'items', ids: box.ids } : { type: 'none' });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setMarquee(null);
      if (!box) {
        const row = rowFromClientY(y0);
        const gap = !add && row ? gapAt(project, row.track.id, t0) : null;
        if (gap) setSelection({ type: 'gap', ...gap });
        else if (!add) setSelection({ type: 'none' });
        onSeek(t0);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onWheel = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) {
      e.preventDefault();
      const el = scrollRef.current;
      const t = timeFromClientX(e.clientX);
      const nz = Math.max(4, Math.min(600, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      setZoom(nz);
      requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect();
        el.scrollLeft = t * nz - (e.clientX - rect.left - HEAD_W);
      });
    }
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const h = (e) => onWheel(e);
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  });

  const onDragOver = (e) => {
    if (!e.dataTransfer.types.includes('application/x-axt')) return;
    e.preventDefault();
    const row = rowFromClientY(e.clientY);
    setDropHint({ t: timeFromClientX(e.clientX), y: row ? row.y : totalH, h: row ? row.h : 30 });
  };
  const onDrop = (e) => {
    const raw = e.dataTransfer.getData('application/x-axt');
    setDropHint(null);
    if (!raw) return;
    e.preventDefault();
    const payload = JSON.parse(raw);
    const row = rowFromClientY(e.clientY);
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-item-id]');
    onDropPayload(payload, { time: timeFromClientX(e.clientX), trackId: (!row?.track.locked && row?.track.id) || null, itemId: target?.dataset.itemId || null });
  };

  const patchTrack = (id, patch, key) => commit((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }), key ? { key } : undefined);
  const toggleTrack = (track, key) => patchTrack(track.id, { [key]: !track[key] });
  const toggleTarget = (track) => patchTrack(track.id, { target: track.target === false });

  // İz yüksekliğini alt kenardan sürükleyerek değiştir
  const startResize = (e, track) => {
    e.preventDefault();
    e.stopPropagation();
    const y0 = e.clientY;
    const h0 = rowHeight(track);
    const key = `trackh-${track.id}-${Date.now()}`;
    const move = (ev) => patchTrack(track.id, { height: Math.round(Math.max(28, Math.min(180, h0 + ev.clientY - y0))) }, key);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const openItemMenu = (e, item) => {
    e.preventDefault();
    e.stopPropagation();
    let ids = selection.type === 'items' ? selection.ids : [];
    if (!ids.includes(item.id)) {
      ids = [item.id];
      setSelection({ type: 'items', ids });
    }
    setMenu({ kind: 'item', x: e.clientX, y: e.clientY, ids, itemId: item.id });
  };
  const openTrackMenu = (e, track) => {
    e.preventDefault();
    setMenu({ kind: 'track', x: e.clientX, y: e.clientY, trackId: track.id });
  };
  const runMenu = (fn) => () => { setMenu(null); fn(); };

  const contentW = Math.max(viewW, (duration + 30) * zoom + 200);
  const events = useMemo(() => eventTimes(project), [project]);
  const selectedIds = selection.type === 'items' ? selection.ids : [];
  const linkedSel = new Set(project.items.filter((i) => selectedIds.includes(i.id) && i.linkGroup).map((i) => i.linkGroup));
  const bundleSel = new Set(project.items.filter((i) => selectedIds.includes(i.id) && i.bundleId).map((i) => i.bundleId));
  const cursor = TOOL_CURSOR[tool] || '';
  const gapRow = selection.type === 'gap' ? rows.find((r) => r.track.id === selection.trackId) : null;

  const renderMenu = () => {
    if (!menu) return null;
    const style = { left: Math.min(menu.x, window.innerWidth - 270), top: Math.max(8, Math.min(menu.y, window.innerHeight - (menu.kind === 'item' ? 500 : 260))) };
    if (menu.kind === 'track') {
      const tk = project.tracks.find((t) => t.id === menu.trackId);
      if (!tk) return null;
      const idx = project.tracks.findIndex((t) => t.id === tk.id);
      const firstAudio = project.tracks.findIndex((t) => t.kind !== 'video');
      const sameKind = project.tracks.filter((t) => t.kind === tk.kind).length;
      return (
        <div onPointerDown={(e) => e.stopPropagation()} className="fixed z-[400] w-56 rounded-lg bg-[#1c1c1f] ring-1 ring-white/10 shadow-2xl p-1" style={style}>
          <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-white/50">{labels[tk.id]} · {tk.name}</div>
          <MenuItem onClick={runMenu(() => commit((p) => insertTrack(p, 'video', tk.kind === 'video' ? idx : Math.max(0, firstAudio))))}>Video izi ekle</MenuItem>
          <MenuItem onClick={runMenu(() => commit((p) => insertTrack(p, 'audio', tk.kind === 'video' ? (firstAudio < 0 ? p.tracks.length : firstAudio) : idx + 1)))}>Ses izi ekle</MenuItem>
          <MenuItem onClick={runMenu(() => setRenaming(tk.id))}>Yeniden adlandır</MenuItem>
          <MenuItem onClick={runMenu(() => toggleTarget(tk))}>{tk.target === false ? 'Hedef iz yap' : 'Hedef izden çıkar'}</MenuItem>
          <MenuItem disabled={!tk.height} onClick={runMenu(() => patchTrack(tk.id, { height: undefined }))}>Yüksekliği sıfırla</MenuItem>
          <Sep />
          <MenuItem onClick={runMenu(() => commit((p) => removeEmptyTracks(p)))}>Boş izleri sil</MenuItem>
          <MenuItem danger disabled={sameKind <= 1} onClick={runMenu(() => commit((p) => deleteTrack(p, tk.id)))}>İzi sil (içindekilerle)</MenuItem>
        </div>
      );
    }
    const ids = menu.ids;
    const items = project.items.filter((i) => ids.includes(i.id));
    const timed = items.filter((i) => i.type === 'video' || i.type === 'audio');
    const anyLinked = items.some((i) => i.linkGroup);
    const allDisabled = items.length && items.every((i) => i.disabled);
    const a = clipActions;
    return (
      <div onPointerDown={(e) => e.stopPropagation()} className="fixed z-[400] w-64 max-h-[calc(100vh-16px)] overflow-y-auto rounded-lg bg-[#1c1c1f] ring-1 ring-white/10 shadow-2xl p-1" style={style}>
        <MenuItem hint="Ctrl+X" onClick={runMenu(() => a.cut?.())}>Kes</MenuItem>
        <MenuItem hint="Ctrl+C" onClick={runMenu(() => a.copy?.())}>Kopyala</MenuItem>
        <MenuItem hint="Ctrl+V" onClick={runMenu(() => a.paste?.())}>Oynatma kafasına yapıştır</MenuItem>
        <MenuItem hint="Ctrl+D" onClick={runMenu(() => a.duplicate?.(ids))}>Çoğalt</MenuItem>
        <Sep />
        <MenuItem hint="S" onClick={runMenu(() => a.split?.())}>Oynatma kafasından böl</MenuItem>
        <MenuItem hint="Shift+E" onClick={runMenu(() => commit((p) => toggleEnabled(p, ids)))}>{allDisabled ? 'Etkinleştir' : 'Devre dışı bırak'}</MenuItem>
        {anyLinked ? (
          <MenuItem onClick={runMenu(() => commit((p) => unlinkItems(p, ids)))}>Bağlantıyı kaldır</MenuItem>
        ) : (
          <MenuItem disabled={ids.length < 2} onClick={runMenu(() => commit((p) => relinkItems(p, ids)))}>Bağla</MenuItem>
        )}
        {items.some((i) => i.bundleId) ? (
          <MenuItem hint="Ctrl+Shift+G" onClick={runMenu(() => commit((p) => ungroupItems(p, ids)))}>Grubu çöz</MenuItem>
        ) : (
          <MenuItem hint="Ctrl+G" disabled={ids.length < 2} onClick={runMenu(() => commit((p) => groupItems(p, ids)))}>Grupla</MenuItem>
        )}
        <Sep />
        <div className="px-3 pt-1 pb-1.5">
          <div className="text-[10px] font-bold uppercase tracking-wide text-white/50 mb-1">Hız</div>
          <div className="flex flex-wrap gap-1">
            {SPEEDS.map((v) => (
              <button key={v} disabled={!timed.length} onClick={runMenu(() => commit((p) => timed.reduce((acc, it) => setSpeed(acc, it.id, v), p)))}
                className={`h-6 px-1.5 rounded text-[11px] font-semibold disabled:opacity-35 ${timed.length && timed.every((i) => (i.speed || 1) === v) ? 'bg-brand-400 text-black' : 'bg-white/10 text-white/80 hover:bg-white/20'}`}>{v}x</button>
            ))}
          </div>
        </div>
        <div className="px-3 pt-1 pb-1.5">
          <div className="text-[10px] font-bold uppercase tracking-wide text-white/50 mb-1">Etiket rengi</div>
          <div className="flex flex-wrap gap-1">
            {LABEL_COLORS.map(([c, name]) => (
              <button key={name} title={name} onClick={runMenu(() => commit((p) => ids.reduce((acc, id) => patchItem(acc, id, { label: c || undefined }), p)))}
                className="w-5 h-5 rounded ring-1 ring-white/20 hover:ring-white" style={{ background: c || 'repeating-linear-gradient(45deg,#555 0 3px,#333 3px 6px)' }} />
            ))}
          </div>
        </div>
        <Sep />
        <MenuItem hint="Shift+Del" onClick={runMenu(() => a.ripple?.())}>Dalgalı sil</MenuItem>
        <MenuItem danger hint="Del" onClick={runMenu(() => a.remove?.())}>Sil</MenuItem>
      </div>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex bg-gray-950">
      {setTool && <ToolPalette tool={tool} setTool={setTool} />}
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-auto relative"
        onDragOver={onDragOver}
        onDragLeave={() => setDropHint(null)}
        onDrop={onDrop}
      >
        <div className="relative" style={{ width: contentW + HEAD_W, minHeight: '100%' }}>
          <div className="flex sticky top-0 z-30">
            <div className="sticky left-0 z-30 bg-[#141416] shrink-0 flex items-center px-2 border-r border-b border-white/5" style={{ width: HEAD_W, height: RULER_H }}>
              <span className="font-mono text-[12px] font-bold text-brand-400 tracking-tight" title="Oynatma kafası (saat:dakika:saniye:kare)">{timecode(time, fps)}</span>
            </div>
            <Ruler
              zoom={zoom}
              duration={duration}
              width={contentW}
              onSeekStart={startSeek}
              markers={project.markers || []}
              events={events}
              onJump={onSeek}
              inOut={inOut}
              onMarkerRemove={(id) => commit((p) => removeMarker(p, id))}
            />
          </div>
          <div className="flex">
            <div className="sticky left-0 z-20 shrink-0 bg-[#141416] border-r border-white/5" style={{ width: HEAD_W }}>
              {rows.map(({ track, h }) => {
                const SrcIcon = SOURCE_ICON[track.source] || (track.kind === 'video' ? Film : Music);
                const target = track.target !== false;
                const compact = h < 40;
                return (
                  <div key={track.id} onContextMenu={(e) => openTrackMenu(e, track)} className={`relative flex ${compact ? 'flex-row items-center' : 'flex-col justify-center'} gap-1 pl-1.5 pr-1 border-b border-white/[0.06] ${track.kind === 'video' ? '' : 'bg-white/[0.015]'}`} style={{ height: h }}>
                    <div className="flex items-center gap-1.5 min-w-0 text-white/60 flex-1">
                      <button onClick={() => toggleTarget(track)} title={target ? 'Hedef iz (Kaldır/Çıkar ve yapıştırma bu izi kullanır) — tıkla: hedeften çıkar' : 'Hedef değil — tıkla: hedef yap'}
                        className={`shrink-0 w-6 h-4 rounded-[3px] text-[9px] font-black leading-none ${target ? (track.kind === 'video' ? 'bg-[#3d8fd1] text-white' : 'bg-[#2aa1a8] text-white') : 'ring-1 ring-white/25 text-white/50'}`}>{labels[track.id]}</button>
                      {!compact && <SrcIcon className="w-3.5 h-3.5 shrink-0" />}
                      {renaming === track.id ? (
                        <input aria-label="Kanal adı" autoFocus defaultValue={track.name} onPointerDown={(e) => e.stopPropagation()}
                          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(null); }}
                          onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v && v !== track.name) patchTrack(track.id, { name: v }); setRenaming(null); }}
                          className="min-w-0 flex-1 h-5 rounded bg-black/50 px-1 text-[11px] text-white outline-none ring-1 ring-brand-400" />
                      ) : (
                        <span onDoubleClick={() => setRenaming(track.id)} title={`${track.name} — çift tıkla: yeniden adlandır · sağ tık: iz menüsü`} className="text-[11px] font-semibold truncate cursor-text">{track.name}</span>
                      )}
                    </div>
                    <div className={`flex items-center gap-1.5 ${compact ? '' : 'pl-0.5'}`}>
                      {track.kind === 'video' ? (
                        <button title={track.hidden ? 'Göster' : 'Gizle'} onClick={() => toggleTrack(track, 'hidden')} className="text-white/50 hover:text-white">
                          {track.hidden ? <EyeOff className="w-3.5 h-3.5 text-amber-300" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      ) : null}
                      <button title={track.muted ? 'Sesi aç' : 'Sessize al'} onClick={() => toggleTrack(track, 'muted')} className="text-white/50 hover:text-white">
                        {track.muted ? <VolumeX className="w-3.5 h-3.5 text-red-400" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                      {track.kind === 'audio' && (
                        <button title="Solo: yalnızca bu izi dinle" onClick={() => toggleTrack(track, 'solo')} className={`w-4 h-4 rounded-[3px] text-[9px] font-black leading-none flex items-center justify-center ${track.solo ? 'bg-brand-400 text-black' : 'text-white/50 hover:text-white ring-1 ring-white/30'}`}>S</button>
                      )}
                      <button title={track.locked ? 'Kilidi aç' : 'Kilitle'} onClick={() => toggleTrack(track, 'locked')} className="text-white/50 hover:text-white">
                        {track.locked ? <Lock className="w-3.5 h-3.5 text-amber-300" /> : <Unlock className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <div onPointerDown={(e) => startResize(e, track)} title="İz yüksekliği — sürükle" className="absolute left-0 right-0 -bottom-[3px] h-[6px] cursor-row-resize z-10 hover:bg-brand-400/40" />
                  </div>
                );
              })}
              <button onClick={() => commit((p) => insertTrack(p, 'video', 0))} className="w-full h-7 flex items-center gap-1 px-2 text-[10px] text-white/50 hover:text-white"><Plus className="w-3 h-3" /> Video izi</button>
              <button onClick={() => commit((p) => insertTrack(p, 'audio', p.tracks.length))} className="w-full h-7 -mt-1 flex items-center gap-1 px-2 text-[10px] text-white/50 hover:text-white"><Plus className="w-3 h-3" /> Ses izi</button>
            </div>
            <div
              ref={tracksRef}
              className="relative flex-1"
              style={{ height: totalH + 56, cursor: cursor || undefined }}
              onPointerDown={onBackgroundPointerDown}
              onPointerMove={tool === 'razor' ? (e) => setHoverT(snap(timeFromClientX(e.clientX), snapPoints([]))) : undefined}
              onPointerLeave={() => setHoverT(null)}
            >
              {inOut?.a != null && (
                <div className="absolute top-0 bottom-0 bg-brand-400/[0.06] border-x border-brand-400/40 pointer-events-none" style={{ left: inOut.a * zoom, width: Math.max(1, ((inOut.b ?? duration) - inOut.a) * zoom) }} />
              )}
              {rows.map(({ track, y, h }) => (
                <div key={track.id} className={`absolute left-0 right-0 border-b border-white/[0.06] ${track.kind === 'audio' ? 'bg-white/[0.012]' : ''} ${track.hidden ? 'opacity-40' : ''}`} style={{ top: y, height: h }}>
                  {project.items.filter((i) => (drag?.preview.get(i.id)?.trackId || i.trackId) === track.id).map((i) => {
                    const p = drag?.preview.get(i.id);
                    const view = p ? { ...i, ...p } : i;
                    return (
                      <TimelineItem
                        key={i.id}
                        item={view}
                        zoom={zoom}
                        height={h}
                        selected={selectedIds.includes(i.id)}
                        linked={(!!i.linkGroup && linkedSel.has(i.linkGroup)) || (!!i.bundleId && bundleSel.has(i.bundleId))}
                        transitionSelected={selection.type === 'transition' && selection.itemId === i.id ? (selection.edge || 'in') : null}
                        onPointerDown={onItemPointerDown}
                        onContextMenu={openItemMenu}
                        onSelectTransition={(id, edge) => setSelection({ type: 'transition', itemId: id, edge: edge || 'in' })}
                        onEnvelope={(id, patch, key) => commit((p) => patchItem(p, id, patch), { key })}
                        showWave={showWave}
                        ghost={!!p}
                        cursor={cursor}
                        onSeek={onSeek}
                      />
                    );
                  })}
                </div>
              ))}
              {gapRow && (
                <div title="Boşluk — Delete ile kapat" className="absolute pointer-events-none rounded-sm bg-brand-400/15 ring-1 ring-brand-400" style={{ left: selection.start * zoom, width: (selection.end - selection.start) * zoom, top: gapRow.y + 3, height: gapRow.h - 6 }} />
              )}
              <div className="absolute left-0 right-0 flex items-center gap-1 px-2 text-[10px] text-white/25" style={{ top: totalH + 8 }}>
                <Plus className="w-3 h-3" /> Yeni iz için öğeyi buraya bırak
              </div>
              {marquee && (
                <div className="absolute pointer-events-none z-30 border border-brand-400 bg-brand-400/10 rounded-sm" style={{ left: marquee.ta * zoom, top: marquee.ya, width: Math.max(1, (marquee.tb - marquee.ta) * zoom), height: Math.max(1, marquee.yb - marquee.ya) }} />
              )}
              {(project.markers || []).map((m) => (
                <div key={`ml${m.id}`} className="absolute top-0 bottom-0 w-px bg-brand-400/35 pointer-events-none" style={{ left: m.t * zoom }} />
              ))}
              {tool === 'razor' && hoverT != null && (
                <div className="absolute top-0 w-px bg-red-400 pointer-events-none z-30" style={{ left: hoverT * zoom, height: totalH }} />
              )}
              {dropHint && (
                <div className="absolute pointer-events-none border-2 border-dashed border-brand-400 rounded-md" style={{ left: dropHint.t * zoom, top: dropHint.y + 2, width: 80, height: dropHint.h - 4 }} />
              )}
            </div>
          </div>
          <div className="absolute top-0 bottom-0 z-40 pointer-events-none" style={{ left: HEAD_W + time * zoom }}>
            <div className="absolute -left-[6px] top-0 w-3 h-3 rounded-b-full bg-white" />
            <div className="absolute left-0 top-0 bottom-0 w-px bg-white" />
          </div>
        </div>
      </div>
      {drag?.info?.text && (
        <div className="fixed z-[350] pointer-events-none px-2 py-1 rounded-md bg-black/85 ring-1 ring-white/15 text-[11px] font-mono text-white whitespace-nowrap" style={{ left: drag.info.x + 14, top: drag.info.y - 30 }}>{drag.info.text}</div>
      )}
      {renderMenu()}
    </div>
  );
}

export { HEAD_W };
