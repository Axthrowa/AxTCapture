import React, { useEffect, useState } from 'react';
import { MatchScoreboard, MatchTimeline, SupercutDialog } from './MatchExtras';
import {
  Trash2,
  Trophy,
  Crosshair,
  ShieldCheck,
  Flame,
  Layers,
  Swords,
  Star,
  Radio,
  Info
} from 'lucide-react';

const dash = (value, suffix = '') => (value == null || value === '' ? '—' : `${value}${suffix}`);

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 16);
  return date.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function duration(start, end) {
  if (!start || !end) return null;
  const minutes = Math.round((new Date(end) - new Date(start)) / 60000);
  return minutes > 0 ? `${minutes} dk` : null;
}

function ratingStyle(rating) {
  const r = parseFloat(rating);
  if (Number.isNaN(r)) return 'bg-gray-800/60 text-gray-400 border-gray-700';
  if (r >= 1.3) return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40';
  if (r >= 1.15) return 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40';
  if (r >= 1.0) return 'bg-blue-500/20 text-blue-400 border-blue-500/40';
  if (r >= 0.85) return 'bg-amber-500/20 text-amber-400 border-amber-500/40';
  return 'bg-red-500/20 text-red-400 border-red-500/40';
}

function resultStyle(result) {
  if (result === 'Zafer') return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
  if (result === 'Mağlubiyet') return 'bg-red-500/10 text-red-400 border-red-500/20';
  if (result === 'Devam ediyor') return 'bg-brand-500/10 text-brand-300 border-brand-500/30';
  return 'bg-gray-800/60 text-gray-400 border-gray-700';
}

function StatCard({ icon: Icon, color, barColor, label, value, note, bar }) {
  return (
    <div className="p-5 rounded-2xl bg-gray-900/80 border border-gray-800 space-y-3 shadow-lg">
      <div className="flex items-center justify-between text-gray-400 text-xs">
        <span className="font-bold">{label}</span>
        <Icon className={`w-4 h-4 ${color}`} />
      </div>
      <div className={`text-3xl font-extrabold font-mono ${color}`}>{value}</div>
      {bar != null && (
        <div className="w-full h-2 rounded-full bg-gray-950 overflow-hidden">
          <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.min(100, bar)}%` }} />
        </div>
      )}
      <p className="text-[11px] text-gray-400">{note}</p>
    </div>
  );
}

export default function MatchesView({ matches = [], clips = [], onDeleteMatch, onClearMatches, onOpenEvent, onSupercutDone, notify }) {
  const [selectedId, setSelectedId] = useState(null);
  const [cutting, setCutting] = useState(false);
  const selected = matches.find((m) => m.id === selectedId) || matches[0];
  // Ctrl+M: seçili maç için Supercut (Outplayed kısayolu)
  useEffect(() => {
    const k = (e) => {
      if (e.ctrlKey && (e.key === 'm' || e.key === 'M') && selected && !selected.live) {
        e.preventDefault();
        setCutting(true);
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [selected?.id, selected?.live]);
  const stored = matches.filter((m) => !m.live);
  const kd = selected ? (selected.kills / Math.max(selected.deaths, 1)).toFixed(2) : null;
  const diff = selected ? selected.kills - selected.deaths : 0;
  const hasRounds = selected?.rounds > 0;

  return (
    <div className="p-8 space-y-8 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-gray-800/80 pb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center space-x-2.5">
            <Trophy className="w-6 h-6 text-amber-400" />
            <span>Maçlar</span>
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            Oyunun kendi verisinden (CS2 GSI, LoL, Dota) kaydedilen maçlar ve senin istatistiklerin.
          </p>
        </div>
      </div>

      {!selected ? (
        <div className="p-10 rounded-3xl border border-dashed border-gray-800 text-center space-y-2">
          <Layers className="w-8 h-8 text-gray-400 mx-auto" />
          <p className="text-white font-bold">Henüz kayıtlı maç yok</p>
          <p className="text-sm text-gray-400">
            Bir maç oynadığında burada belirir. CS2 için Ayarlar'dan GSI dosyasının kurulu olduğundan emin ol.
          </p>
        </div>
      ) : (
        <>
          <div className="p-6 rounded-3xl bg-gradient-to-r from-gray-900 via-brand-950/40 to-gray-900 border border-brand-500/30 shadow-2xl">
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
              <div className="flex items-center space-x-5">
                <div className={`w-24 h-24 rounded-2xl flex flex-col items-center justify-center border font-mono ${ratingStyle(selected.rating2)}`}>
                  <span className="text-[10px] uppercase font-extrabold tracking-wider opacity-80">Rating</span>
                  <span className="text-3xl font-black tracking-tight">{dash(selected.rating2)}</span>
                  <span className="text-[9px] font-bold mt-0.5">yaklaşık 2.0</span>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold font-mono border ${resultStyle(selected.result)}`}>
                      {selected.live && <Radio className="w-3 h-3 inline mr-1 -mt-0.5" />}
                      {selected.result || 'Sonuç bilinmiyor'}
                    </span>
                    <span className="text-xs text-gray-400 font-mono">{selected.game} • {selected.mapName || 'harita yok'}</span>
                  </div>
                  <h2 className="text-2xl font-black text-white tracking-tight">
                    {hasRounds ? `${selected.teamScore} : ${selected.enemyScore}` : `${selected.kills} / ${selected.deaths} / ${selected.assists}`}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-400 font-mono">
                    <span>K/D/A <strong className="text-white">{selected.kills} / {selected.deaths} / {selected.assists}</strong></span>
                    <span>Round <strong className="text-white">{dash(hasRounds ? selected.rounds : null)}</strong></span>
                    <span>KPR <strong className="text-white">{dash(selected.kpr)}</strong></span>
                    <span>DPR <strong className="text-white">{dash(selected.dpr)}</strong></span>
                    <span>{formatDate(selected.date)}{duration(selected.date, selected.endedAt) ? ` • ${duration(selected.date, selected.endedAt)}` : ''}</span>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 w-full lg:w-auto">
                {[
                  ['K-D FARKI', `${diff > 0 ? '+' : ''}${diff}`, `K/D ${kd}`, diff >= 0 ? 'text-emerald-400' : 'text-red-400'],
                  ['ADR', dash(selected.adr), 'Hasar/Round', 'text-white'],
                  ['MVP', selected.mvps || 0, `${selected.points || 0} puan`, 'text-amber-400'],
                  ['KLİP', selected.highlights || 0, 'Bu maçtan', 'text-brand-400']
                ].map(([label, value, note, color]) => (
                  <div key={label} className="bg-gray-950/70 border border-gray-800 rounded-2xl p-3 text-center">
                    <span className="text-[10px] uppercase font-bold text-gray-400 block font-mono">{label}</span>
                    <span className={`text-xl font-extrabold font-mono ${color}`}>{value}</span>
                    <span className="text-[10px] text-gray-400 block font-mono">{note}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard icon={ShieldCheck} color="text-cyan-400" barColor="bg-cyan-400" label="KAST" value={dash(selected.kast, '%')} bar={selected.kast}
              note="Kill, asist aldığın ya da hayatta kaldığın round oranı (takas hariç)." />
            <StatCard icon={Crosshair} color="text-emerald-400" barColor="bg-emerald-400" label="HEADSHOT" value={dash(selected.hs, '%')} bar={selected.hs}
              note={`${selected.headshots || 0} kafadan vuruşla kill.`} />
            <StatCard icon={Swords} color="text-amber-400" label="ETKİ (IMPACT)" value={dash(selected.impact)}
              note="Round başı kill ve asistten hesaplanan etki puanı." />
            <StatCard icon={Star} color="text-purple-400" label="ACE" value={selected.aces || 0}
              note="Bu maçta alınan ACE sayısı." />
          </div>

          <div className="p-6 rounded-2xl bg-gray-900/80 border border-gray-800 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-white flex items-center space-x-2">
              <Flame className="w-4 h-4 text-red-400" />
              <span>Round başına kill dağılımı</span>
            </h3>
            <div className="grid grid-cols-5 gap-2 font-mono text-center">
              {['1K', '2K', '3K', '4K', 'ACE'].map((label, i) => {
                const count = selected.multiKills?.[i] || 0;
                return (
                  <div key={label} className={`p-3 rounded-xl border flex flex-col items-center ${count > 0 ? 'bg-brand-500/15 border-brand-500/40 text-brand-300' : 'bg-gray-950/60 border-gray-800 text-gray-400'}`}>
                    <span className="text-[11px] font-bold opacity-80">{label}</span>
                    <span className="text-xl font-black mt-0.5">{count}</span>
                  </div>
                );
              })}
            </div>
            {!hasRounds && (
              <p className="text-[11px] text-gray-400 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5" />
                Round verisi yok: bu maç eski sürümle ya da round bilgisi vermeyen bir oyunla kaydedildi.
              </p>
            )}
          </div>

          <MatchScoreboard match={selected} onChanged={onSupercutDone} notify={notify} />
          <MatchTimeline match={selected} clips={clips} onOpen={(e) => onOpenEvent?.(e)} onSupercut={() => setCutting(true)} />
          {cutting && <SupercutDialog match={selected} clips={clips} onClose={() => setCutting(false)} onDone={onSupercutDone} notify={notify} />}
        </>
      )}

      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold text-white tracking-tight flex items-center space-x-2">
            <Layers className="w-4 h-4 text-brand-400" />
            <span>Maç geçmişi ({matches.length})</span>
          </h2>
          {stored.length > 0 && (
            <button onClick={onClearMatches} className="px-3 py-1.5 rounded-lg bg-red-500/10 text-red-300 border border-red-500/30 text-xs font-semibold">
              Kayıtlı maçların hepsini sil
            </button>
          )}
        </div>

        {matches.length > 0 && (
          <div className="rounded-2xl border border-gray-800 bg-gray-900/60 overflow-x-auto shadow-xl">
            <table className="w-full min-w-[980px] text-left text-xs">
              <thead className="bg-gray-950/80 border-b border-gray-800 text-gray-400 font-semibold font-mono">
                <tr>
                  <th className="p-4">Oyun & Harita</th>
                  <th className="p-4">Tarih</th>
                  <th className="p-4">Sonuç</th>
                  <th className="p-4">K / D / A</th>
                  <th className="p-4">Rating</th>
                  <th className="p-4">ADR</th>
                  <th className="p-4">KAST</th>
                  <th className="p-4">HS</th>
                  <th className="p-4 text-right">Klipler</th>
                  <th className="p-4 text-right">Sil</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800/60 text-gray-300">
                {matches.map((match) => (
                  <tr
                    key={match.id}
                    onClick={() => setSelectedId(match.id)}
                    className={`cursor-pointer transition ${match.id === selected?.id ? 'bg-brand-500/10' : 'hover:bg-gray-800/30'}`}
                  >
                    <td className="p-4">
                      {/* Tıklaması satıra ulaşır; satırı klavyeyle seçtirir. */}
                      <button aria-pressed={match.id === selected?.id} className="block max-w-full font-bold text-white truncate text-left">{match.game}</button>
                      <div className="text-gray-400 font-mono truncate">{match.mapName || '—'}</div>
                    </td>
                    <td className="p-4 text-gray-400 font-mono whitespace-nowrap">{formatDate(match.date)}</td>
                    <td className="p-4">
                      <div className="flex flex-col items-start gap-1">
                        {match.rounds > 0 && <span className="font-mono text-white">{match.teamScore} : {match.enemyScore}</span>}
                        <span className={`px-2 py-0.5 rounded font-bold border font-mono whitespace-nowrap ${resultStyle(match.result)}`}>
                          {match.result || '—'}
                        </span>
                      </div>
                    </td>
                    <td className="p-4 font-mono text-white whitespace-nowrap">{match.kills} / {match.deaths} / {match.assists}</td>
                    <td className="p-4 font-mono">
                      <span className={`px-2.5 py-1 rounded-lg font-bold border ${ratingStyle(match.rating2)}`}>{dash(match.rating2)}</span>
                    </td>
                    <td className="p-4 font-mono font-semibold text-white">{dash(match.adr)}</td>
                    <td className="p-4 font-mono text-cyan-400 font-semibold">{dash(match.kast, '%')}</td>
                    <td className="p-4 font-mono text-emerald-400 font-semibold">{dash(match.hs, '%')}</td>
                    <td className="p-4 text-right font-mono text-brand-400 font-bold whitespace-nowrap">{match.highlights || 0} Klip</td>
                    <td className="p-4 text-right">
                      {match.live ? (
                        <span className="text-[10px] text-brand-300">sürüyor</span>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteMatch?.(match.id);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-red-300 hover:bg-red-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Sil
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
