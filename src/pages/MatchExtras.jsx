// FAZ M3 + M12 · Maç zaman çizelgesi (olay simgeleri, türe göre süzgeç, tıklayınca o ana atla), skor tablosu ve Supercut.
import React, { useEffect, useMemo, useState } from 'react';
import { Scissors, X, Loader2, Clapperboard, Filter, Users, FileDown, RefreshCw } from 'lucide-react';
import { call, desktop } from '../lib/desktop';
import { MarkerIcon } from '../shell/eventMarkers';

const KIND_LABELS = {
  kill: 'Kill', death: 'Ölüm', assist: 'Asist', headshot: 'Headshot', ace: 'Ace', clutch: 'Clutch',
  '2k': '2K', '3k': '3K', '4k': '4K', '5k': '5K', double: 'Double', triple: 'Triple', quadra: 'Quadra', penta: 'Penta',
  knife: 'Bıçak', dragon: 'Ejder', baron: 'Baron', herald: 'Herald', tower: 'Kule', inhibitor: 'İnhibitör', objective: 'Hedef',
  goal: 'Gol', save: 'Kurtarış', demolish: 'Demo', assist_goal: 'Gol asisti', aegis: 'Aegis', roshan: 'Roshan',
  highlight: 'Olası an', bookmark: 'Yer imi', win: 'Galibiyet', matchend: 'Maç sonu',
};
export const kindLabel = (k) => KIND_LABELS[String(k).toLowerCase()] || k;
// Zaman çizelgesinde headshot kill ayrı simgeyle (nişangâh) gösterilir.
const iconKind = (e) => (e.headshot ? 'headshot' : String(e.kind).toLowerCase());

const SKIP = new Set(['manual', 'replay', 'match', 'supercut', 'summary', 'montage', 'trim', 'edit', 'export', 'autoedit', 'voice', '']);

/** Maçın penceresine düşen olay klipleri. */
function matchClips(match, clips, start, end) {
  return clips.filter((c) => c.game === match.game && c.kind !== 'screenshot' && c.createdAt >= start && c.createdAt <= end + 10 * 60000);
}

/** Bir anı kapsayan klip (tıklayınca o ana atlamak için). */
function clipAt(window, at) {
  for (const c of window) {
    if (SKIP.has(String(c.eventType || '').toLowerCase()) && c.eventType !== 'match') continue;
    const from = c.eventType === 'match' ? Date.parse(c.createdAt) : c.createdAt - (c.duration || 0) * 1000;
    const to = c.eventType === 'match' ? from + (c.duration || 0) * 1000 : c.createdAt;
    if (at >= from - 1000 && at <= to + 1000) return { clip: c, seek: Math.max(0, (at - from) / 1000 - 2) };
  }
  return null;
}

/** Demodan kendi olayların: kill / ölüm / asist, raunt başına ace ve clutch (1vX kazanılan raunt). */
function demoEvents(demo) {
  const me = demo.me;
  if (!me) return [];
  const events = [];
  const byRound = new Map();
  for (const k of demo.kills || []) {
    if (!byRound.has(k.round)) byRound.set(k.round, []);
    byRound.get(k.round).push(k);
    const enemy = k.attackerTeam && k.victimTeam && k.attackerTeam !== k.victimTeam;
    if (k.attackerId === me && enemy) {
      events.push({ second: k.second, kind: 'kill', headshot: k.headshot, round: k.round, label: `${k.victim} · ${k.weapon}${k.headshot ? ' · headshot' : ''}` });
    }
    if (k.victimId === me) {
      events.push({ second: k.second, kind: 'death', round: k.round, label: `${k.attacker || 'Dünya'} · ${k.weapon}` });
    }
    if (k.assisterId === me && enemy) {
      events.push({ second: k.second, kind: 'assist', round: k.round, label: `${k.attacker} → ${k.victim}` });
    }
  }
  for (const end of demo.roundEnds || []) {
    const kills = byRound.get(end.round) || [];
    const myTeam = kills.find((k) => k.attackerId === me)?.attackerTeam || kills.find((k) => k.victimId === me)?.victimTeam || kills.find((k) => k.assisterId === me)?.attackerTeam;
    if (!myTeam) continue;
    const mine = kills.filter((k) => k.attackerId === me && k.attackerTeam !== k.victimTeam);
    if (mine.length >= 5) events.push({ second: mine[mine.length - 1].second + 0.01, kind: 'ace', round: end.round, label: `${end.round}. raunt · 5 kill` });
    // Clutch: takım arkadaşlarının hepsi öldükten sonra rakip hayattayken raundu kazanmak.
    let mates = 0;
    let enemies = 0;
    let alone = null;
    for (const k of kills) {
      if (k.victimTeam === myTeam && k.victimId !== me) mates += 1;
      else if (k.victimTeam && k.victimTeam !== myTeam) enemies += 1;
      if (k.victimId === me) break;
      if (mates >= 4 && alone == null && enemies < 5) alone = 5 - enemies;
    }
    const died = kills.some((k) => k.victimId === me);
    if (alone && end.winner === myTeam && !died) {
      events.push({ second: end.second - 0.01, kind: 'clutch', round: end.round, label: `${end.round}. raunt · 1v${alone} kazanıldı` });
    }
  }
  events.sort((a, b) => a.second - b.second);
  return events;
}

/**
 * Maçın olayları. Kaynak sırası: maç demosu (tüm raundlar) → maç sırasında oyunun bildirdiği olaylar →
 * maçta alınan klipler / tüm maç videosunun işaretleri. Her olay, onu kapsayan klibe bağlanır (saf işlev).
 */
export function matchEvents(match, clips) {
  const start = Date.parse(match.date);
  if (!Number.isFinite(start)) return { events: [], start: 0, end: 0, full: null, source: 'yok' };
  const end = Date.parse(match.endedAt) || Date.now();
  const window = matchClips(match, clips, start, end);
  const full = window.find((c) => c.eventType === 'match') || null;
  const live = match.events || [];
  const attach = (e) => ({ ...e, ...(clipAt(window, e.at) || {}) });

  if (match.demo?.me) {
    const fromDemo = demoEvents(match.demo);
    // Demonun saati maç başlangıcıyla hizalanır: ilk ortak kill'in farkı (yoksa ısınma kadar kaydırılmaz).
    const firstLive = live.find((e) => e.kind === 'kill');
    const firstDemo = fromDemo.find((e) => e.kind === 'kill');
    const offset = firstLive && firstDemo ? firstLive.second - firstDemo.second : 0;
    const events = fromDemo.map((e) => attach({ ...e, at: start + (e.second + offset) * 1000 }));
    const span = Math.max(end, start + ((match.demo.durationSecs || 0) + offset) * 1000);
    return { events, start, end: span, full, source: 'demo' };
  }
  if (live.length) {
    const events = live
      .filter((e) => e.kind !== 'heartbeat')
      .map((e) => attach({ at: start + e.second * 1000, kind: e.kind, label: e.title, headshot: /headshot/i.test(e.title || '') }));
    return { events, start, end, full, source: 'oyun' };
  }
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
  return { events, start, end: Math.max(end, events.length ? events[events.length - 1].at : end), full, source: 'klip' };
}

const clock = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const SOURCE_TEXT = { demo: 'maç demosundan', oyun: 'oyun verisinden', klip: 'kliplerden' };

/** Yakın olaylar üst üste binmesin: her birine bir sıra (0..2). */
function lanes(events, start, span) {
  const last = [];
  return events.map((e) => {
    const pct = Math.min(1, Math.max(0, (e.at - start) / span)) * 100;
    let lane = last.findIndex((p) => pct - p >= 1.6);
    if (lane === -1) lane = last.length < 3 ? last.length : 0;
    last[lane] = pct;
    return { e, pct, lane };
  });
}

export function MatchTimeline({ match, clips, onOpen, onSupercut }) {
  const { events, start, end, full, source } = useMemo(() => matchEvents(match, clips), [match, clips]);
  const kinds = useMemo(() => [...new Set(events.map(iconKind))], [events]);
  const [off, setOff] = useState([]);
  useEffect(() => setOff([]), [match.id]);
  const shown = events.filter((e) => !off.includes(iconKind(e)));
  const span = Math.max(1, end - start);
  const placed = lanes(shown, start, span);
  const height = 20 + (Math.max(0, ...placed.map((p) => p.lane)) + 1) * 24;
  const open = (e) => e.clip && onOpen(e);
  return (
    <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-4 shadow-xl">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-bold text-white flex items-center gap-2 mr-auto">
          <Clapperboard className="w-4 h-4 text-lime-400" /> Maç zaman çizelgesi
          <span className="text-[11px] font-normal text-slate-500">{events.length} olay · {SOURCE_TEXT[source] || ''}{full ? ' · tüm maç videosu' : ''}</span>
        </h3>
        {kinds.length > 1 && <Filter className="w-3.5 h-3.5 text-slate-500" />}
        {kinds.length > 1 && kinds.map((k) => {
          const on = !off.includes(k);
          return (
            <button key={k} onClick={() => setOff((o) => (on ? [...o, k] : o.filter((x) => x !== k)))}
              className={`h-7 pl-1 pr-2.5 rounded-full text-[11px] font-semibold border flex items-center gap-1.5 ${on ? 'border-white/20 text-white' : 'border-slate-800 text-slate-500 line-through opacity-60'}`}>
              <MarkerIcon marker={{ kind: k }} size={18} /> {kindLabel(k)} · {events.filter((e) => iconKind(e) === k).length}
            </button>
          );
        })}
        <button disabled={!events.length || match.live} onClick={onSupercut} title="Ctrl+M"
          className="h-8 px-3 rounded-lg bg-lime-400 text-black text-xs font-bold flex items-center gap-1.5 disabled:opacity-40">
          <Scissors className="w-3.5 h-3.5" /> Supercut
        </button>
      </div>
      {events.length === 0 ? (
        <p className="text-[12px] text-slate-500">Bu maçta olay yok. Olaylar maç demosundan, maç sırasında oyunun bildirdiklerinden ya da alınan kliplerden gelir.</p>
      ) : (
        <>
          <div className="relative rounded-xl bg-slate-950/70 border border-slate-800" style={{ height }}>
            <div className="absolute left-3 right-3 bottom-4 h-px bg-slate-700" />
            {placed.map(({ e, pct, lane }, i) => (
              <button key={i} onClick={() => open(e)} disabled={!e.clip}
                title={`${clock(e.at - start)}${e.round ? ` · ${e.round}. raunt` : ''} · ${kindLabel(iconKind(e))} · ${e.label || ''}${e.clip ? '' : ' (klip yok)'}`}
                className="absolute -translate-x-1/2 transition hover:scale-125 disabled:cursor-default disabled:hover:scale-100"
                style={{ left: `calc(12px + (100% - 24px) * ${pct / 100})`, bottom: 8 + lane * 24 }}>
                <MarkerIcon marker={{ kind: iconKind(e) }} size={20} dim={!e.clip} />
              </button>
            ))}
            <span className="absolute left-3 bottom-0.5 text-[9px] font-mono text-slate-600">0:00</span>
            <span className="absolute right-3 bottom-0.5 text-[9px] font-mono text-slate-600">{clock(span)}</span>
          </div>
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/60">
            {shown.map((e, i) => (
              <button key={i} onClick={() => open(e)} disabled={!e.clip}
                className="w-full flex items-center gap-3 py-1.5 text-left text-xs hover:bg-slate-800/40 disabled:hover:bg-transparent px-2 rounded">
                <span className="w-12 font-mono text-slate-500">{clock(e.at - start)}</span>
                <span className="w-14 font-mono text-slate-600">{e.round ? `R${e.round}` : ''}</span>
                <MarkerIcon marker={{ kind: iconKind(e) }} size={18} />
                <span className="w-20 font-semibold text-white">{kindLabel(iconKind(e))}</span>
                <span className="truncate text-slate-400 flex-1">{e.label}</span>
                {e.clip && <span className="text-[10px] text-lime-300 shrink-0">klipte izle</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** HLTV 2.0'ın yaygın yaklaşık formülü (takas verisi demodan gelir). */
function rating(p, rounds) {
  if (!rounds) return null;
  const kpr = p.kills / rounds;
  const dpr = p.deaths / rounds;
  const apr = p.assists / rounds;
  const adr = p.damage / rounds;
  const kast = (100 * p.kastRounds) / rounds;
  const impact = 2.13 * kpr + 0.42 * apr - 0.41;
  return 0.0073 * kast + 0.3591 * kpr - 0.5329 * dpr + 0.2372 * impact + 0.0032 * adr + 0.1587;
}

const TEAM_NAME = { T: 'Teröristler', CT: 'Terörle Mücadele' };

function TeamTable({ team, players, rounds, me, score, won }) {
  return (
    <div className="rounded-xl border border-slate-800 overflow-hidden">
      <div className={`flex items-center justify-between px-4 py-2 text-xs font-bold ${team === 'T' ? 'bg-amber-500/10 text-amber-300' : 'bg-sky-500/10 text-sky-300'}`}>
        <span>{TEAM_NAME[team]} ({team})</span>
        <span className="font-mono text-base text-white">{score}{won ? ' · KAZANDI' : ''}</span>
      </div>
      <table className="w-full text-left text-xs">
        <thead className="text-slate-500 font-mono">
          <tr className="border-b border-slate-800">
            <th className="px-4 py-2">Oyuncu</th>
            <th className="px-2 py-2 text-right">K</th>
            <th className="px-2 py-2 text-right">D</th>
            <th className="px-2 py-2 text-right">A</th>
            <th className="px-2 py-2 text-right">+/-</th>
            <th className="px-2 py-2 text-right">ADR</th>
            <th className="px-2 py-2 text-right">HS%</th>
            <th className="px-2 py-2 text-right">KAST</th>
            <th className="px-2 py-2 text-right" title="Açılış düellosu kazanılan / kaybedilen">Açılış</th>
            <th className="px-2 py-2 text-right">3K+</th>
            <th className="px-4 py-2 text-right">Rating</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800/60 text-slate-300 font-mono">
          {players.map((p) => {
            const r = rating(p, rounds);
            const diff = p.kills - p.deaths;
            return (
              <tr key={p.steamId} className={p.steamId === me ? 'bg-lime-400/10 text-white' : ''}>
                <td className="px-4 py-1.5 font-sans font-semibold truncate max-w-[180px]">
                  {p.name}{p.steamId === me && <span className="ml-1.5 rounded bg-lime-400 px-1 text-[9px] font-bold text-black">SEN</span>}
                </td>
                <td className="px-2 py-1.5 text-right text-white">{p.kills}</td>
                <td className="px-2 py-1.5 text-right">{p.deaths}</td>
                <td className="px-2 py-1.5 text-right">{p.assists}</td>
                <td className={`px-2 py-1.5 text-right ${diff > 0 ? 'text-emerald-400' : diff < 0 ? 'text-red-400' : ''}`}>{diff > 0 ? `+${diff}` : diff}</td>
                <td className="px-2 py-1.5 text-right">{rounds ? (p.damage / rounds).toFixed(1) : '—'}</td>
                <td className="px-2 py-1.5 text-right">{p.kills ? Math.round((100 * p.headshots) / p.kills) : 0}%</td>
                <td className="px-2 py-1.5 text-right">{rounds ? Math.round((100 * p.kastRounds) / rounds) : 0}%</td>
                <td className="px-2 py-1.5 text-right">{p.openingKills}-{p.openingDeaths}</td>
                <td className="px-2 py-1.5 text-right">{(p.multiKills?.[2] || 0) + (p.multiKills?.[3] || 0) + (p.multiKills?.[4] || 0)}</td>
                <td className={`px-4 py-1.5 text-right font-bold ${r >= 1.15 ? 'text-emerald-400' : r < 0.9 ? 'text-red-400' : 'text-white'}`}>{r == null ? '—' : r.toFixed(2)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** İki takımın tüm oyuncuları (maç demosundan). Demo yoksa nasıl ekleneceği anlatılır. */
export function MatchScoreboard({ match, onChanged, notify }) {
  const [busy, setBusy] = useState('');
  if (match.game !== 'Counter-Strike 2') return null;
  const demo = match.demo;
  const importDemo = async () => {
    setBusy('import');
    try {
      const updated = await call('import_match_demo', { id: match.id });
      if (updated) onChanged?.();
    } catch (e) {
      notify?.(String(e));
    } finally {
      setBusy('');
    }
  };
  const scan = async () => {
    setBusy('scan');
    try {
      const n = await call('attach_match_demos');
      notify?.(n ? `${n} maça demo bağlandı` : 'Bu maçla eşleşen indirilmiş demo bulunamadı');
      if (n) onChanged?.();
    } catch (e) {
      notify?.(String(e));
    } finally {
      setBusy('');
    }
  };
  if (!demo) {
    return (
      <div className="p-5 rounded-2xl bg-slate-900/80 border border-dashed border-slate-700 flex flex-col md:flex-row md:items-center gap-4">
        <Users className="w-8 h-8 text-slate-500 shrink-0" />
        <div className="flex-1 text-xs text-slate-400 space-y-1">
          <p className="text-sm font-bold text-white">Takım arkadaşların ve rakiplerin istatistikleri</p>
          <p>
            Oyun maç sırasında yalnızca senin istatistiğini veriyor. Tüm oyuncular için maçın demosu gerekir:
            CS2 → İzle → Maçlarınız → bu maçı indir. İndirince AxT Capture oyun kapalıyken demoyu kendiliğinden bulur ve bu maça ekler.
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button onClick={scan} disabled={!!busy || match.live} className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-800 px-3 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50">
            <RefreshCw className={`w-3.5 h-3.5 ${busy === 'scan' ? 'animate-spin' : ''}`} /> Demoları tara
          </button>
          <button onClick={importDemo} disabled={!!busy || match.live} className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50">
            <FileDown className="w-3.5 h-3.5" /> Demo seç…
          </button>
        </div>
      </div>
    );
  }
  const myTeam = demo.players.find((p) => p.steamId === demo.me)?.team;
  const teams = myTeam === 'CT' ? ['CT', 'T'] : ['T', 'CT'];
  const winner = demo.tScore > demo.ctScore ? 'T' : demo.ctScore > demo.tScore ? 'CT' : '';
  return (
    <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-4 shadow-xl">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-bold text-white flex items-center gap-2 mr-auto">
          <Users className="w-4 h-4 text-lime-400" /> Maç skor tablosu
          <span className="text-[11px] font-normal text-slate-500">{demo.map} · {demo.rounds} raunt · maç demosundan</span>
        </h3>
        {!demo.me && <span className="text-[11px] text-amber-300">Bu demoda Steam hesabın bulunamadı; yanlış demo seçilmiş olabilir.</span>}
        <button onClick={importDemo} disabled={!!busy} className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-800 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50">
          <FileDown className="w-3.5 h-3.5" /> Başka demo seç
        </button>
      </div>
      {teams.map((t) => (
        <TeamTable key={t} team={t} players={demo.players.filter((p) => p.team === t)} rounds={demo.rounds} me={demo.me}
          score={t === 'T' ? demo.tScore : demo.ctScore} won={winner === t} />
      ))}
      <p className="text-[10px] text-slate-500">Takımlar son yarıdaki taraflarıyla gösterilir. Rating, HLTV 2.0'ın yaygın yaklaşık formülüyle hesaplanır; KAST takasları içerir.</p>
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
