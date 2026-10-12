// FAZ M3 + M12 · Maç zaman çizelgesi (olay işaretleri, türe göre süzgeç, tıklayınca o ana atla) ve Supercut.
import React, { useEffect, useMemo, useState } from 'react';
import { Scissors, X, Loader2, Clapperboard, Filter } from 'lucide-react';
import { desktop } from '../lib/desktop';

const KIND_LABELS = {
  kill: 'Kill', death: 'Ölüm', assist: 'Asist', headshot: 'Headshot', ace: 'Ace', clutch: 'Clutch',
  '2k': '2K', '3k': '3K', '4k': '4K', '5k': '5K', double: 'Double', triple: 'Triple', quadra: 'Quadra', penta: 'Penta',
  knife: 'Bıçak', dragon: 'Ejder', baron: 'Baron', herald: 'Herald', tower: 'Kule', inhibitor: 'İnhibitör', objective: 'Hedef',
  goal: 'Gol', save: 'Kurtarış', demolish: 'Demo', assist_goal: 'Gol asisti', aegis: 'Aegis', roshan: 'Roshan',
  highlight: 'Olası an', bookmark: 'Yer imi', win: 'Galibiyet',
};
const COLORS = { death: '#f87171', assist: '#60a5fa', headshot: '#fbbf24', ace: '#e879f9', clutch: '#c084fc', bookmark: '#94a3b8', highlight: '#94a3b8' };
export const kindLabel = (k) => KIND_LABELS[String(k).toLowerCase()] || k;
const colorOf = (k) => COLORS[String(k).toLowerCase()] || '#c6f432';

const SKIP = new Set(['manual', 'replay', 'match', 'supercut', 'summary', 'montage', 'trim', 'edit', 'export', 'autoedit', '']);

/** Maçın olayları: tüm maç videosunun işaretleri, yoksa maç süresinde alınan olay klipleri (saf işlev). */
export function matchEvents(match, clips) {
  const start = Date.parse(match.date);
  if (!Number.isFinite(start)) return { events: [], start: 0, end: 0, full: null };
  const end = Date.parse(match.endedAt) || Date.now();
  const window = clips.filter((c) => c.game === match.game && c.kind !== 'screenshot' && c.createdAt >= start && c.createdAt <= end + 10 * 60000);
  const full = window.find((c) => c.eventType === 'match') || null;
  const events = [];
  if (full) {
    // Tüm maç videosu maçtan ~3 sn önce başlar.
    const base = start - 3000;
    for (const m of full.markers || []) events.push({ at: base + m.seconds * 1000, kind: m.kind || 'bookmark', label: m.label, clip: full, seek: m.seconds });
  }
  for (const c of window) {
    if (c === full || SKIP.has(String(c.eventType || '').toLowerCase())) continue;
    const ms = (c.markers || []).filter((m) => m.kind);
    if (ms.length) {
      const base = c.createdAt - (c.duration || 0) * 1000;
      for (const m of ms) events.push({ at: base + m.seconds * 1000, kind: m.kind, label: m.label || c.title, clip: c, seek: Math.max(0, m.seconds - 2) });
    } else {
      events.push({ at: c.createdAt - 4000, kind: c.eventType, label: c.title, clip: c, seek: 0 });
    }
  }
  events.sort((a, b) => a.at - b.at);
  return { events, start, end: Math.max(end, events.length ? events[events.length - 1].at : end), full };
}

const clock = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function MatchTimeline({ match, clips, onOpen, onSupercut }) {
  const { events, start, end, full } = useMemo(() => matchEvents(match, clips), [match, clips]);
  const kinds = useMemo(() => [...new Set(events.map((e) => String(e.kind).toLowerCase()))], [events]);
  const [off, setOff] = useState([]);
  useEffect(() => setOff([]), [match.id]);
  const shown = events.filter((e) => !off.includes(String(e.kind).toLowerCase()));
  const span = Math.max(1, end - start);
  return (
    <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-4 shadow-xl">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-bold text-white flex items-center gap-2 mr-auto">
          <Clapperboard className="w-4 h-4 text-lime-400" /> Maç zaman çizelgesi
          <span className="text-[11px] font-normal text-slate-500">{full ? 'tüm maç videosu' : `${new Set(events.map((e) => e.clip.id)).size} klip`} · {events.length} olay</span>
        </h3>
        {kinds.length > 1 && <Filter className="w-3.5 h-3.5 text-slate-500" />}
        {kinds.length > 1 && kinds.map((k) => {
          const on = !off.includes(k);
          return (
            <button key={k} onClick={() => setOff((o) => (on ? [...o, k] : o.filter((x) => x !== k)))}
              className={`h-7 px-2.5 rounded-full text-[11px] font-semibold border flex items-center gap-1.5 ${on ? 'border-white/20 text-white' : 'border-slate-800 text-slate-500 line-through'}`}>
              <span className="w-2 h-2 rounded-full" style={{ background: colorOf(k) }} /> {kindLabel(k)} · {events.filter((e) => String(e.kind).toLowerCase() === k).length}
            </button>
          );
        })}
        <button disabled={!events.length || match.live} onClick={onSupercut} title="Ctrl+M"
          className="h-8 px-3 rounded-lg bg-lime-400 text-black text-xs font-bold flex items-center gap-1.5 disabled:opacity-40">
          <Scissors className="w-3.5 h-3.5" /> Supercut
        </button>
      </div>
      {events.length === 0 ? (
        <p className="text-[12px] text-slate-500">Bu maçta işaretli olay yok. Olaylar, maç sırasında alınan otomatik kliplerden ya da “Tüm maç (Full Match)” kaydının işaretlerinden gelir.</p>
      ) : (
        <>
          <div className="relative h-12 rounded-xl bg-slate-950/70 border border-slate-800">
            <div className="absolute left-3 right-3 top-1/2 h-px bg-slate-700" />
            {shown.map((e, i) => (
              <button key={i} onClick={() => onOpen(e)} title={`${clock(e.at - start)} · ${kindLabel(e.kind)} · ${e.label || ''}`}
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full ring-2 ring-slate-950 hover:scale-150 transition"
                style={{ left: `calc(12px + (100% - 24px) * ${Math.min(1, Math.max(0, (e.at - start) / span))})`, background: colorOf(e.kind) }} />
            ))}
            <span className="absolute left-3 bottom-0.5 text-[9px] font-mono text-slate-600">0:00</span>
            <span className="absolute right-3 bottom-0.5 text-[9px] font-mono text-slate-600">{clock(span)}</span>
          </div>
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/60">
            {shown.map((e, i) => (
              <button key={i} onClick={() => onOpen(e)} className="w-full flex items-center gap-3 py-1.5 text-left text-xs hover:bg-slate-800/40 px-2 rounded">
                <span className="w-12 font-mono text-slate-500">{clock(e.at - start)}</span>
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: colorOf(e.kind) }} />
                <span className="w-20 font-semibold text-white">{kindLabel(e.kind)}</span>
                <span className="truncate text-slate-400">{e.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function SupercutDialog({ match, clips, onClose, onDone, notify }) {
  const { events } = useMemo(() => matchEvents(match, clips), [match, clips]);
  const kinds = [...new Set(events.map((e) => String(e.kind).toLowerCase()).filter((k) => k !== 'bookmark' && k !== 'highlight'))];
  const [picked, setPicked] = useState(() => kinds.filter((k) => k !== 'death'));
  const [pre, setPre] = useState(3);
  const [post, setPost] = useState(2);
  const [busy, setBusy] = useState(false);
  const count = events.filter((e) => picked.includes(String(e.kind).toLowerCase())).length;
  const run = async () => {
    setBusy(true);
    try {
      const clip = await desktop.supercut(match.id, picked, pre, post);
      notify?.(`Supercut hazır: ${clip.title}`);
      onDone?.(clip);
      onClose();
    } catch (e) {
      notify?.(String(e));
    }
    setBusy(false);
  };
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  return (
    <div className="fixed inset-0 z-[160] bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="w-[480px] max-w-full rounded-2xl bg-[#18181b] ring-1 ring-white/10 p-6 text-white space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-[17px] font-bold flex items-center gap-2"><Scissors className="w-4 h-4 text-[#c6f432]" /> Supercut oluştur</div>
            <div className="text-[12px] text-white/50 mt-0.5">{match.game} · {match.mapName || 'harita yok'} · {match.kills}/{match.deaths}/{match.assists}</div>
          </div>
          <button onClick={onClose} className="text-white/50 hover:text-white"><X className="w-5 h-5" /></button>
        </div>
        <div>
          <div className="text-[12px] font-bold mb-2">Olay türleri</div>
          <div className="flex flex-wrap gap-1.5">
            {kinds.map((k) => {
              const on = picked.includes(k);
              return (
                <button key={k} onClick={() => setPicked((p) => (on ? p.filter((x) => x !== k) : [...p, k]))}
                  className={`h-8 px-3 rounded-full text-[12px] font-semibold flex items-center gap-1.5 ${on ? 'bg-[#c6f432] text-black' : 'bg-white/10 text-white/70'}`}>
                  {kindLabel(k)} <span className="opacity-60">{events.filter((e) => String(e.kind).toLowerCase() === k).length}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 text-[12px]">
          <label className="space-y-1">
            <span className="text-white/60">Olay öncesi: <b className="text-white">{pre} sn</b></span>
            <input type="range" min="0" max="15" step="0.5" value={pre} onChange={(e) => setPre(Number(e.target.value))} className="w-full accent-[#c6f432]" />
          </label>
          <label className="space-y-1">
            <span className="text-white/60">Olay sonrası: <b className="text-white">{post} sn</b></span>
            <input type="range" min="0" max="15" step="0.5" value={post} onChange={(e) => setPost(Number(e.target.value))} className="w-full accent-[#c6f432]" />
          </label>
        </div>
        <p className="text-[11px] text-white/45">Yakın olaylar tek parçada birleşir. Parçalar yeniden kodlanmadan kesilir (hızlı); tüm ses izleri korunur. Sonuç kütüphanede ayrı bir klip olarak görünür.</p>
        <div className="flex items-center justify-between">
          <span className="text-[12px] text-white/60">{count} an seçili</span>
          <div className="flex gap-2">
            <button onClick={onClose} className="h-9 px-4 rounded-md bg-white/10 text-[12px] font-semibold">Vazgeç</button>
            <button disabled={!count || busy} onClick={run} className="h-9 px-4 rounded-md bg-[#c6f432] text-black text-[12px] font-bold disabled:opacity-40 flex items-center gap-1.5">
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Scissors className="w-3.5 h-3.5" />} Supercut oluştur
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
