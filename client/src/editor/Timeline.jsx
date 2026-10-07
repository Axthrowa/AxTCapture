import { shiftKeyframes, allKeyframeTimes } from './engine/keyframes';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, Volume2, VolumeX, Film, Type, Shapes, Sparkles, Music, Image as ImageIcon, Lock, Plus } from 'lucide-react';
import { itemEnd, fmtTime, sourceTime } from './model';
import { hasRamp } from './engine/ramp';
import { clampTrim, moveItem, patchItem } from './actions';
import { useWaveform, useFilmstrip, WAVE_RATE, STRIP_FRAMES } from './assets';

const RULER_H = 26;
const HEAD_W = 44;
const ROW_H = { video: 42, audio: 36 };

function rowHeight(track) {
  return ROW_H[track.kind] || 40;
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
  const data = useWaveform(item.media?.path);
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

function TimelineItem({ item, zoom, height, selected, onPointerDown, showWave, onSelectTransition, transitionSelected, ghost }) {
  const left = item.start * zoom;
  const width = Math.max(4, item.duration * zoom);
  const Icon = TYPE_ICON[item.type] || Film;
  const label = item.type === 'text' ? item.text?.content?.split('\n')[0] || 'Metin' : item.name;
  const tr = item.transitionIn;
  return (
    <div
      data-item-id={item.id}
      onPointerDown={(e) => onPointerDown(e, item, 'move')}
      className={`absolute top-[3px] rounded-md overflow-hidden cursor-grab active:cursor-grabbing ring-1 ${TYPE_STYLE[item.type] || 'bg-white/20'} ${selected ? '!ring-2 !ring-white z-10' : ''} ${ghost ? 'opacity-60' : ''}`}
      style={{ left, width, height: height - 6 }}
    >
      {item.type === 'video' && <Filmstrip item={item} width={width} height={height - 6} zoom={zoom} />}
      {(item.type === 'image' || item.type === 'gif') && item.media?.url && (
        <div className="absolute inset-0 opacity-60" style={{ backgroundImage: `url("${item.media.url}")`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' }} />
      )}
      {(item.type === 'audio' || (item.type === 'video' && showWave && item.media?.hasAudio !== false)) && (
        <div className={`absolute inset-x-0 ${item.type === 'video' ? 'bottom-0 h-1/2 bg-black/30' : 'inset-y-0'}`}>
          <Waveform item={item} width={width} height={item.type === 'video' ? Math.round((height - 6) / 2) : height - 6} />
        </div>
      )}
      <div className="absolute left-1.5 top-1 right-2 flex items-center gap-1 min-w-0 pointer-events-none">
        <span className="shrink-0 w-4 h-4 rounded bg-black/40 flex items-center justify-center">
          <Icon className="w-2.5 h-2.5 text-white" />
        </span>
        <span className="text-[11px] font-semibold text-white truncate drop-shadow">{label}</span>
        {item.effects?.length > 0 && <Sparkles className="w-3 h-3 text-lime-300 shrink-0" />}
        {hasRamp(item) ? (
          <span className="text-[9px] px-1 rounded bg-black/40 text-white shrink-0">rampa</span>
        ) : item.speed && item.speed !== 1 && <span className="text-[9px] px-1 rounded bg-black/40 text-white shrink-0">{item.speed}x</span>}
        {item.duck > 0 && <span className="text-[9px] px-1 rounded bg-black/40 text-white shrink-0">kısma</span>}
        {item.freeze && <span className="text-[9px] px-1 rounded bg-black/40 text-white shrink-0">❄</span>}
        {item.muted && <VolumeX className="w-3 h-3 text-white/80 shrink-0" />}
      </div>
      {item.fadeIn > 0 && <div className="absolute left-0 top-0 bottom-0 bg-gradient-to-r from-black/50 to-transparent pointer-events-none" style={{ width: item.fadeIn * zoom }} />}
      {item.fadeOut > 0 && <div className="absolute right-0 top-0 bottom-0 bg-gradient-to-l from-black/50 to-transparent pointer-events-none" style={{ width: item.fadeOut * zoom }} />}
      <div onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e, item, 'left'); }} className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/0 hover:bg-white/40 flex items-center justify-center">
        <span className="w-0.5 h-3 bg-white/80 rounded" />
      </div>
      <div onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e, item, 'right'); }} className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/0 hover:bg-white/40 flex items-center justify-center">
        <span className="w-0.5 h-3 bg-white/80 rounded" />
      </div>
      {(item.beats || []).map((b) => {
        const local = (b - (item.in || 0)) / (item.speed || 1);
        if (local < 0 || local > item.duration) return null;
        return <span key={`b${b}`} className="absolute top-0 bottom-0 w-px bg-[#c6f432]/70 pointer-events-none" style={{ left: local * zoom }} />;
      })}
      {allKeyframeTimes(item).map((t) => (
        <span key={t} title="Anahtar kare" className="absolute bottom-0.5 w-2 h-2 -ml-1 rotate-45 bg-amber-300 ring-1 ring-black/60 pointer-events-none" style={{ left: t * zoom }} />
      ))}
      {tr?.type && (
        <button
          title="Geçiş"
          onPointerDown={(e) => { e.stopPropagation(); onSelectTransition(item.id); }}
          className={`absolute top-1/2 -translate-y-1/2 w-5 h-5 rotate-45 rounded-sm ${transitionSelected ? 'bg-[#c6f432]' : 'bg-white'} shadow`}
          style={{ left: -2 }}
        />
      )}
    </div>
  );
}

function Ruler({ zoom, duration, width, onSeekStart }) {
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
        {isMajor && <div className="absolute bottom-3 -translate-x-1/2 text-[10px] text-white/55 font-mono whitespace-nowrap">{fmtRuler(t)}</div>}
      </div>,
    );
  }
  return (
    <div className="sticky top-0 z-20 bg-[#141416] cursor-pointer" style={{ height: RULER_H, width: total * zoom + 200 }} onPointerDown={onSeekStart}>
      {ticks}
    </div>
  );
}

function fmtRuler(t) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${Number.isInteger(s) ? s : s.toFixed(1)}`;
}

export default function Timeline({
  project, time, zoom, setZoom, selection, setSelection, commit, onSeek, onDropPayload, showWave, snapping, playing,
}) {
  const scrollRef = useRef(null);
  const tracksRef = useRef(null);
  const [drag, setDrag] = useState(null); // { ids, mode, preview: Map(id -> patch) }
  const [dropHint, setDropHint] = useState(null);
  const duration = useMemo(() => project.items.reduce((m, i) => Math.max(m, itemEnd(i)), 0), [project.items]);
  const [viewW, setViewW] = useState(1000);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Oynatırken oynatma kafasını görünür tut
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !playing) return;
    const x = time * zoom;
    if (x > el.scrollLeft + el.clientWidth - 60 || x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 120);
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

  const onItemPointerDown = (e, item, mode) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    let ids = selection.type === 'items' ? selection.ids : [];
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      ids = ids.includes(item.id) ? ids.filter((x) => x !== item.id) : [...ids, item.id];
      setSelection({ type: 'items', ids });
      return;
    }
    if (!ids.includes(item.id) || mode !== 'move') ids = [item.id];
    setSelection({ type: 'items', ids });
    const x0 = e.clientX;
    const y0 = e.clientY;
    const originals = new Map(ids.map((id) => [id, project.items.find((i) => i.id === id)]));
    const pts = snapPoints(ids);
    let moved = false;
    let last = null;
    const move = (ev) => {
      altRef.current = !!ev.altKey;
      const dx = (ev.clientX - x0) / zoom;
      if (!moved && Math.abs(ev.clientX - x0) < 3 && Math.abs(ev.clientY - y0) < 3) return;
      moved = true;
      const preview = new Map();
      if (mode === 'move') {
        const lead = originals.get(item.id);
        let ns = lead.start + dx;
        const s1 = snap(ns, pts);
        const s2 = snap(ns + lead.duration, pts) - lead.duration;
        ns = Math.abs(s1 - ns) <= Math.abs(s2 - ns) ? s1 : s2;
        ns = Math.max(0, ns);
        const delta = ns - lead.start;
        const row = ids.length === 1 ? rowFromClientY(ev.clientY) : null;
        for (const [id, o] of originals) {
          preview.set(id, { start: Math.max(0, o.start + delta), trackId: row && id === item.id ? row.track.id : o.trackId });
        }
      } else if (mode === 'left') {
        const o = originals.get(item.id);
        const ns = clampTrim(project, o, 'left', snap(o.start + dx, pts));
        const d = ns - o.start;
        preview.set(item.id, { start: ns, duration: o.duration - d, in: o.freeze ? o.in : Math.max(0, sourceTime(o, ns)), ...(o.keyframes ? { keyframes: shiftKeyframes(o.keyframes, -d, o.duration - d) } : {}) });
      } else if (mode === 'right') {
        const o = originals.get(item.id);
        const end = snap(o.start + o.duration + dx, pts);
        preview.set(item.id, { duration: clampTrim(project, o, 'right', end - o.start) });
      }
      last = preview;
      setDrag({ mode, preview });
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

  const onBackgroundPointerDown = (e) => {
    if (e.button !== 0) return;
    setSelection({ type: 'none' });
    startSeek(e);
  };

  const onWheel = (e) => {
    if (e.ctrlKey || e.metaKey) {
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
    onDropPayload(payload, { time: timeFromClientX(e.clientX), trackId: row?.track.id || null, itemId: target?.dataset.itemId || null });
  };

  const toggleTrack = (track, key) => {
    commit((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === track.id ? { ...t, [key]: !t[key] } : t)) }));
  };

  const contentW = Math.max(viewW, (duration + 30) * zoom + 200);
  const selectedIds = selection.type === 'items' ? selection.ids : [];

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#111113]">
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-auto relative"
        onDragOver={onDragOver}
        onDragLeave={() => setDropHint(null)}
        onDrop={onDrop}
      >
        <div className="relative" style={{ width: contentW + HEAD_W, minHeight: '100%' }}>
          <div className="flex sticky top-0 z-30">
            <div className="sticky left-0 z-30 bg-[#141416] shrink-0" style={{ width: HEAD_W, height: RULER_H }} />
            <Ruler zoom={zoom} duration={duration} width={contentW} onSeekStart={startSeek} />
          </div>
          <div className="flex">
            <div className="sticky left-0 z-20 shrink-0 bg-[#141416] border-r border-white/5" style={{ width: HEAD_W }}>
              {rows.map(({ track, h }) => (
                <div key={track.id} className="flex flex-col items-center justify-center gap-0.5 border-b border-white/[0.04]" style={{ height: h }} title={track.name}>
                  {track.kind === 'video' ? (
                    <button onClick={() => toggleTrack(track, 'hidden')} className="text-white/50 hover:text-white">
                      {track.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  ) : null}
                  <button onClick={() => toggleTrack(track, 'muted')} className="text-white/50 hover:text-white">
                    {track.muted ? <VolumeX className="w-3.5 h-3.5 text-red-400" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>
                </div>
              ))}
            </div>
            <div ref={tracksRef} className="relative flex-1" style={{ height: totalH + 40 }} onPointerDown={onBackgroundPointerDown}>
              {rows.map(({ track, y, h }) => (
                <div key={track.id} className={`absolute left-0 right-0 border-b border-white/[0.04] ${track.kind === 'audio' ? 'bg-white/[0.012]' : ''} ${track.hidden ? 'opacity-40' : ''}`} style={{ top: y, height: h }}>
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
                        transitionSelected={selection.type === 'transition' && selection.itemId === i.id}
                        onPointerDown={onItemPointerDown}
                        onSelectTransition={(id) => setSelection({ type: 'transition', itemId: id })}
                        showWave={showWave}
                        ghost={!!p}
                      />
                    );
                  })}
                </div>
              ))}
              <div className="absolute left-0 right-0 flex items-center gap-1 px-2 text-[10px] text-white/25" style={{ top: totalH + 8 }}>
                <Plus className="w-3 h-3" /> Yeni iz için öğeyi buraya bırak
              </div>
              {dropHint && (
                <div className="absolute pointer-events-none border-2 border-dashed border-[#c6f432] rounded-md" style={{ left: dropHint.t * zoom, top: dropHint.y + 2, width: 80, height: dropHint.h - 4 }} />
              )}
            </div>
          </div>
          <div className="absolute top-0 bottom-0 z-40 pointer-events-none" style={{ left: HEAD_W + time * zoom }}>
            <div className="absolute -left-[6px] top-0 w-3 h-3 rounded-b-full bg-white" />
            <div className="absolute left-0 top-0 bottom-0 w-px bg-white" />
          </div>
        </div>
      </div>
    </div>
  );
}

export { HEAD_W };
