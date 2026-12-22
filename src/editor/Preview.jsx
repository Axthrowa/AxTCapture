import { liveItem, applyTransformPatch } from './engine/keyframes';
import React, { useEffect, useRef, useState } from 'react';
import { Player } from './engine/player';
import { frameSize, isVisual, itemEnd } from './model';
import { patchItem } from './actions';

function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi)) c = !c;
  }
  return c;
}

export default function Preview({ project, onPlayer, selection, setSelection, commit, playing, onDropPayload, onError, onTime, onPlayState, onEditText }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const playerRef = useRef(null);
  const [box, setBox] = useState({ w: 640, h: 360 });
  const [, setTick] = useState(0);
  const [guides, setGuides] = useState({ xs: [], ys: [], safe: false });
  const projectRef = useRef(project);
  projectRef.current = project;
  const playingRef = useRef(playing);
  playingRef.current = playing;

  useEffect(() => {
    const player = new Player(canvasRef.current, {
      onTime: (t) => onTime?.(t),
      onState: (p) => onPlayState?.(p),
      onError: (e) => onError?.(e),
      onRender: () => { if (!playingRef.current) setTick((x) => (x + 1) % 1e6); },
    });
    player.setProject(projectRef.current);
    playerRef.current = player;
    onPlayer?.(player);
    return () => {
      player.dispose();
      playerRef.current = null;
      onPlayer?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    playerRef.current?.setProject(project);
  }, [project]);

  // Boyut: kutuya sığdır, iç çözünürlük sınırlı
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const fit = () => {
      const fs = frameSize(project.aspect, 1080);
      const aw = el.clientWidth - 24;
      const ah = el.clientHeight - 24;
      const s = Math.min(aw / fs.w, ah / fs.h);
      const w = Math.max(80, Math.floor(fs.w * s));
      const h = Math.max(45, Math.floor(fs.h * s));
      setBox({ w, h });
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const short = Math.min(w, h) * dpr;
      const internal = frameSize(project.aspect, Math.max(240, Math.min(720, Math.round(short / 2) * 2)));
      playerRef.current?.resize(internal.w, internal.h);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [project.aspect]);

  const player = playerRef.current;
  const selId = selection.type === 'items' && selection.ids.length === 1 ? selection.ids[0] : null;
  const selItem = selId ? project.items.find((i) => i.id === selId) : null;
  const geo = selItem && isVisual(selItem) && selItem.type !== 'adjustment' ? player?.sources.geo.get(selItem.id) : null;
  const scale = geo ? box.w / geo.W : 1;
  const poly = geo ? geo.corners.map(([x, y]) => [x * scale, y * scale]) : null;

  const toLocal = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const hitTest = (pt) => {
    if (!player) return null;
    const order = project.tracks.map((t) => t.id);
    const candidates = project.items
      .filter((i) => isVisual(i) && i.type !== 'adjustment' && player.time >= i.start && player.time < itemEnd(i))
      .sort((a, b) => order.indexOf(a.trackId) - order.indexOf(b.trackId));
    for (const it of candidates) {
      const g = player.sources.geo.get(it.id);
      if (!g) continue;
      const s = box.w / g.W;
      if (inside(pt, g.corners.map(([x, y]) => [x * s, y * s]))) return it;
    }
    return null;
  };

  const beginDrag = (e, mode) => {
    if (!selItem || !geo) return;
    e.preventDefault();
    e.stopPropagation();
    const start = toLocal(e);
    const local0 = (player?.time ?? 0) - selItem.start;
    const tr0 = { ...liveItem(selItem, local0).transform };
    const c = [geo.cx * scale, geo.cy * scale];
    const d0 = Math.hypot(start[0] - c[0], start[1] - c[1]) || 1;
    const a0 = Math.atan2(start[1] - c[1], start[0] - c[0]);
    const key = `xf-${selItem.id}-${Date.now()}`;
    const move = (ev) => {
      const p = toLocal(ev);
      let patch = null;
      if (mode === 'move') {
        let x = tr0.x + (p[0] - start[0]) / box.w;
        let y = tr0.y + (p[1] - start[1]) / box.h;
        // Merkez, kenar ve güvenli alan (%5) çizgilerine yapışma; Alt ile kapalı
        const xs = [];
        const ys = [];
        if (!ev.altKey) {
          const snapAxis = (v, half, targets, out) => {
            const thr = 0.012;
            for (const tg of targets) {
              for (const [off, line] of [[0, tg], [-half, tg], [half, tg]]) {
                if (Math.abs(v + off - tg) < thr) { out.push(line); return tg - off; }
              }
            }
            return v;
          };
          const hw = (Math.max(...geo.corners.map((q) => q[0])) - Math.min(...geo.corners.map((q) => q[0]))) / 2 / (box.w / scale);
          const hh = (Math.max(...geo.corners.map((q) => q[1])) - Math.min(...geo.corners.map((q) => q[1]))) / 2 / (box.h / scale);
          x = snapAxis(x, hw, [0.5, 0, 1, 0.05, 0.95], xs);
          y = snapAxis(y, hh, [0.5, 0, 1, 0.05, 0.95], ys);
        }
        setGuides({ xs, ys, safe: true });
        patch = { x, y };
      } else if (mode === 'scale') {
        const d = Math.hypot(p[0] - c[0], p[1] - c[1]);
        patch = { scale: Math.max(0.02, Math.min(20, tr0.scale * (d / d0))) };
      } else if (mode === 'rotate') {
        const a = Math.atan2(p[1] - c[1], p[0] - c[0]);
        let rot = tr0.rotation + ((a - a0) * 180) / Math.PI;
        if (ev.shiftKey) rot = Math.round(rot / 15) * 15;
        else if (Math.abs(rot % 90) < 3) rot = Math.round(rot / 90) * 90;
        patch = { rotation: rot };
      }
      if (patch) commit((pr) => patchItem(pr, selItem.id, (it) => applyTransformPatch(it, patch, local0)), { key });
    };
    const up = () => {
      setGuides({ xs: [], ys: [], safe: false });
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onCanvasDown = (e) => {
    const pt = toLocal(e);
    if (poly && inside(pt, poly)) return beginDrag(e, 'move');
    const hit = hitTest(pt);
    if (hit) {
      setSelection({ type: 'items', ids: [hit.id] });
      // seçimden hemen sonra sürüklemeye izin ver
      const g = player.sources.geo.get(hit.id);
      if (g) {
        const startP = toLocal(e);
        const hitLocal = (player?.time ?? 0) - hit.start;
        const tr0 = { ...liveItem(hit, hitLocal).transform };
        const key = `xf-${hit.id}-${Date.now()}`;
        const move = (ev) => {
          const p = toLocal(ev);
          commit((pr) => patchItem(pr, hit.id, (it) => applyTransformPatch(it, { x: tr0.x + (p[0] - startP[0]) / box.w, y: tr0.y + (p[1] - startP[1]) / box.h }, hitLocal)), { key });
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }
    } else {
      setSelection({ type: 'none' });
    }
    return undefined;
  };

  const onDragOver = (e) => {
    if (e.dataTransfer.types.includes('application/x-axt')) e.preventDefault();
  };
  const onDrop = (e) => {
    const raw = e.dataTransfer.getData('application/x-axt');
    if (!raw) return;
    e.preventDefault();
    const hit = hitTest(toLocal(e));
    onDropPayload(JSON.parse(raw), { time: player?.time || 0, trackId: null, itemId: hit?.id || null, fromPreview: true });
  };

  const handles = poly
    ? [
      ...poly.map((p, i) => ({ p, mode: 'scale', key: `c${i}` })),
    ]
    : [];
  let rotHandle = null;
  if (poly) {
    const top = [(poly[0][0] + poly[1][0]) / 2, (poly[0][1] + poly[1][1]) / 2];
    const cx = (poly[0][0] + poly[2][0]) / 2;
    const cy = (poly[0][1] + poly[2][1]) / 2;
    const dx = top[0] - cx;
    const dy = top[1] - cy;
    const len = Math.hypot(dx, dy) || 1;
    rotHandle = { from: top, p: [top[0] + (dx / len) * 26, top[1] + (dy / len) * 26] };
  }

  return (
    <div ref={wrapRef} className="flex-1 min-h-0 min-w-0 flex items-center justify-center relative" onDragOver={onDragOver} onDrop={onDrop}>
      <div className="relative shadow-2xl" style={{ width: box.w, height: box.h }}>
        <canvas
          ref={canvasRef}
          onPointerDown={onCanvasDown}
          onDoubleClick={() => { if (selItem?.type === 'text') onEditText?.(); }}
          className="absolute inset-0 w-full h-full bg-black"
          style={{ width: box.w, height: box.h }}
        />
        <svg className="absolute inset-0 pointer-events-none overflow-visible" width={box.w} height={box.h}>
          {guides.safe && <rect x={box.w * 0.05} y={box.h * 0.05} width={box.w * 0.9} height={box.h * 0.9} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="1" strokeDasharray="2 4" />}
          {guides.xs.map((gx) => <line key={`gx${gx}`} x1={box.w * gx} y1={0} x2={box.w * gx} y2={box.h} stroke="#ff3bd4" strokeWidth="1" strokeDasharray="4 3" />)}
          {guides.ys.map((gy) => <line key={`gy${gy}`} x1={0} y1={box.h * gy} x2={box.w} y2={box.h * gy} stroke="#ff3bd4" strokeWidth="1" strokeDasharray="4 3" />)}
          {poly && !playing && (
            <>
              <polygon points={poly.map((p) => p.join(',')).join(' ')} fill="transparent" stroke="#c6f432" strokeWidth="1.5" />
              {rotHandle && <line x1={rotHandle.from[0]} y1={rotHandle.from[1]} x2={rotHandle.p[0]} y2={rotHandle.p[1]} stroke="#c6f432" strokeWidth="1" />}
            </>
          )}
        </svg>
        {poly && !playing && handles.map((h) => (
          <div
            key={h.key}
            onPointerDown={(e) => beginDrag(e, h.mode)}
            className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-sm bg-white border border-black/40 cursor-nwse-resize"
            style={{ left: h.p[0], top: h.p[1] }}
          />
        ))}
        {rotHandle && !playing && (
          <div
            onPointerDown={(e) => beginDrag(e, 'rotate')}
            title="Döndür (Shift: 15°)"
            className="absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full bg-brand-400 border border-black/40 cursor-grab"
            style={{ left: rotHandle.p[0], top: rotHandle.p[1] }}
          />
        )}
      </div>
    </div>
  );
}
