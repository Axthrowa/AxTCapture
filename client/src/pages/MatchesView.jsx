import React, { useState } from 'react';
import { 
  Trash2,
  Trophy, 
  Target, 
  Crosshair, 
  ShieldCheck, 
  Zap, 
  TrendingUp, 
  Crown,
  Calendar,
  Layers,
  Flame,
  Award,
  Swords,
  Activity,
  CheckCircle2,
  ChevronRight,
  Sparkles
} from 'lucide-react';

export default function MatchesView({ matches = [], analytics, onDeleteMatch, onClearMatches }) {
  // Default HLTV 2.0 sample data if no match selected
  const defaultHltvStats = {
    rating2: '1.38',
    impactRating: '1.45',
    kastPercent: 78,
    adr: 89.4,
    kills: 22,
    deaths: 11,
    assists: 6,
    kdRatio: '2.00',
    kdDiff: '+11',
    kpr: '0.96',
    dpr: '0.48',
    headshots: 14,
    headshotRate: 64,
    tradeRate: 82,
    tradedDeaths: 9,
    firstKills: 5,
    firstDeaths: 2,
    openingWinRate: 71,
    clutches: {
      '1v1': 2,
      '1v2': 1,
      '1v3': 0,
      '1v4': 0,
      '1v5': 0,
      total: 3
    },
    multiKills: {
      '1k': 8,
      '2k': 4,
      '3k': 2,
      '4k': 0,
      '5k': 1
    },
    totalRounds: 23,
    tier: 'MVP',
    tierColor: '#10b981',
    tierLabel: '👑 MVP / S-Tier (Godlike)'
  };

  const latest = matches[0];
  const stats = {
    ...defaultHltvStats,
    ...(analytics || {}),
    ...(latest ? {
      kills: latest.kills ?? defaultHltvStats.kills,
      deaths: latest.deaths ?? defaultHltvStats.deaths,
      assists: latest.assists ?? defaultHltvStats.assists,
      rating2: latest.rating2 || defaultHltvStats.rating2,
      headshots: latest.headshots ?? defaultHltvStats.headshots
    } : {})
  };
  const [selectedTab, setSelectedTab] = useState('overview');

  const getRatingBadgeStyle = (ratingStr) => {
    const r = parseFloat(ratingStr) || 1.0;
    if (r >= 1.30) return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 ring-2 ring-emerald-500/20';
    if (r >= 1.15) return 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40 ring-2 ring-cyan-500/20';
    if (r >= 1.05) return 'bg-blue-500/20 text-blue-400 border-blue-500/40';
    if (r >= 0.90) return 'bg-amber-500/20 text-amber-400 border-amber-500/40';
    return 'bg-red-500/20 text-red-400 border-red-500/40';
  };

  return (
    <div className="p-8 space-y-8 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-800/80 pb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center space-x-2.5">
            <Trophy className="w-6 h-6 text-amber-400" />
            <span>HLTV 2.0 / 3.0 Espor Performans Analizi</span>
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Resmi HLTV Rating 2.0 formülü, KAST %, ADR, Takas Verimliliği, İlk Kan (Opening Duels) ve Clutch dökümü.
          </p>
        </div>

        {/* Official HLTV Standard Badge */}
        <div className="flex items-center space-x-2 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs font-mono text-slate-300">
          <Award className="w-4 h-4 text-amber-400" />
          <span>Resmi HLTV 2.0 Algoritması</span>
        </div>
      </div>

      {/* Featured Match Hero Card (HLTV Match Card) */}
      <div className="p-6 rounded-3xl bg-gradient-to-r from-slate-900 via-indigo-950/40 to-slate-900 border border-indigo-500/30 shadow-2xl relative overflow-hidden">
        <div className="absolute right-0 top-0 w-96 h-96 bg-indigo-500/5 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 relative z-10">
          {/* Match Context & Player Rating */}
          <div className="flex items-center space-x-5">
            {/* Massive Rating 2.0 Badge */}
            <div className={`w-24 h-24 rounded-2xl flex flex-col items-center justify-center border font-mono shadow-2xl ${getRatingBadgeStyle(stats.rating2)}`}>
              <span className="text-xs uppercase font-extrabold tracking-wider opacity-80">HLTV 2.0</span>
              <span className="text-3xl font-black tracking-tight">{stats.rating2}</span>
              <span className="text-[10px] font-bold mt-0.5">RATING</span>
            </div>

            <div className="space-y-1">
              <div className="flex items-center space-x-2.5">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold font-mono bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                  {stats.tierLabel || '👑 MVP / S-Tier'}
                </span>
                <span className="text-xs text-slate-400 font-mono">{latest ? `${latest.game} • ${latest.mapName || 'harita yok'}` : 'Örnek maç • de_mirage'}</span>
              </div>
              <h2 className="text-2xl font-black text-white tracking-tight">
                Maç Sonu Oyuncu Değerlendirmesi
              </h2>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400 font-mono pt-1">
                <span className="inline-flex items-center gap-2">
                  <span>Skor</span>
                  <strong className="text-white">{stats.kills} / {stats.deaths} / {stats.assists}</strong>
                </span>
                <span className={`px-2 py-0.5 rounded border ${Number(stats.kills) >= Number(stats.deaths) ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : 'bg-red-500/10 text-red-400 border-red-500/20'}`}>
                  {Number(stats.kills) > Number(stats.deaths) ? 'Zafer' : Number(stats.kills) < Number(stats.deaths) ? 'Mağlubiyet' : 'Berabere'}
                </span>
                <span>Round: <strong>{stats.totalRounds || 22}</strong></span>
                <span>•</span>
                <span>KPR: <strong className="text-white">{stats.kpr || '0.96'}</strong></span>
                <span>•</span>
                <span>DPR: <strong className="text-white">{stats.dpr || '0.48'}</strong></span>
              </div>
            </div>
          </div>

          {/* Quick Stat Pill Highlights */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 w-full lg:w-auto">
            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3 text-center">
              <span className="text-[10px] uppercase font-bold text-slate-400 block font-mono">K-D FARKI</span>
              <span className="text-xl font-extrabold text-emerald-400 font-mono">{stats.kdDiff}</span>
              <span className="text-[10px] text-slate-500 block font-mono">{stats.kills}K / {stats.deaths}D</span>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3 text-center">
              <span className="text-[10px] uppercase font-bold text-slate-400 block font-mono">ADR (HASAR)</span>
              <span className="text-xl font-extrabold text-white font-mono">{stats.adr}</span>
              <span className="text-[10px] text-slate-500 block font-mono">Hasar/Round</span>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3 text-center">
              <span className="text-[10px] uppercase font-bold text-slate-400 block font-mono">KAST %</span>
              <span className="text-xl font-extrabold text-cyan-400 font-mono">%{stats.kastPercent}</span>
              <span className="text-[10px] text-slate-500 block font-mono">Katkı Oranı</span>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3 text-center">
              <span className="text-[10px] uppercase font-bold text-slate-400 block font-mono">IMPACT 2.0</span>
              <span className="text-xl font-extrabold text-amber-400 font-mono">{stats.impactRating}</span>
              <span className="text-[10px] text-slate-500 block font-mono">Etki Puanı</span>
            </div>
          </div>
        </div>
      </div>

      {/* Primary HLTV Stat Breakdown Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KAST % Card */}
        <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-3 shadow-lg">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span className="font-bold">KAST ORANI</span>
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold text-cyan-400 font-mono">%{stats.kastPercent}</span>
            <span className="text-xs text-slate-400 font-mono">Round Katkısı</span>
          </div>
          {/* Progress Bar */}
          <div className="w-full h-2 rounded-full bg-slate-950 overflow-hidden">
            <div 
              className="h-full bg-cyan-400 rounded-full transition-all duration-500" 
              style={{ width: `${Math.min(100, stats.kastPercent)}%` }} 
            />
          </div>
          <p className="text-[11px] text-slate-400">Kill, Asist, Hayatta Kalma veya Takaslanan round yüzdesi (Espor ortalaması: %70)</p>
        </div>

        {/* Headshot % Card */}
        <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-3 shadow-lg">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span className="font-bold">HEADSHOT İSABETİ</span>
            <Crosshair className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold text-emerald-400 font-mono">%{stats.headshotRate}</span>
            <span className="text-xs text-slate-400 font-mono">{stats.headshots} HS Kill</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-950 overflow-hidden">
            <div 
              className="h-full bg-emerald-400 rounded-full transition-all duration-500" 
              style={{ width: `${Math.min(100, stats.headshotRate)}%` }} 
            />
          </div>
          <p className="text-[11px] text-slate-400">Tüm kill'lerin kafa vuruşu ile sonlanma oranı (Elit espor düzeyi)</p>
        </div>

        {/* Opening Duels Card */}
        <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-3 shadow-lg">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span className="font-bold">İLK KAN & GİRİŞ DÜELLOLARI</span>
            <Swords className="w-4 h-4 text-amber-400" />
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold text-amber-400 font-mono">%{stats.openingWinRate || 71}</span>
            <span className="text-xs text-slate-300 font-mono">{stats.firstKills || 5}W - {stats.firstDeaths || 2}L</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-950 overflow-hidden">
            <div 
              className="h-full bg-amber-400 rounded-full transition-all duration-500" 
              style={{ width: `${Math.min(100, stats.openingWinRate || 71)}%` }} 
            />
          </div>
          <p className="text-[11px] text-slate-400">Round başı ilk temas kazanma yüzdesi (Entry Fragging)</p>
        </div>

        {/* Trade Kill Efficiency */}
        <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-3 shadow-lg">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span className="font-bold">TAKAS VERİMLİLİĞİ (TRADE %)</span>
            <Zap className="w-4 h-4 text-purple-400" />
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold text-purple-400 font-mono">%{stats.tradeRate}</span>
            <span className="text-xs text-slate-400 font-mono">Takaslandı</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-950 overflow-hidden">
            <div 
              className="h-full bg-purple-400 rounded-full transition-all duration-500" 
              style={{ width: `${Math.min(100, stats.tradeRate)}%` }} 
            />
          </div>
          <p className="text-[11px] text-slate-400">3.5 saniye içinde takım arkadaşları tarafından intikamı alınan ölümler</p>
        </div>
      </div>

      {/* Tactical Clutches & Multikill Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Clutches Won Panel */}
        <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-4 shadow-xl">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center space-x-2">
              <Trophy className="w-4 h-4 text-amber-400" />
              <span>Kazanılan Clutch Roundları ({stats.clutches?.total || 3})</span>
            </h3>
            <span className="text-xs text-amber-400 font-mono font-bold">1vX Başarısı</span>
          </div>

          <div className="grid grid-cols-5 gap-2 pt-1 font-mono text-center">
            {['1v1', '1v2', '1v3', '1v4', '1v5'].map((key) => {
              const count = stats.clutches?.[key] || 0;
              return (
                <div 
                  key={key}
                  className={`p-3 rounded-xl border flex flex-col items-center justify-center transition ${
                    count > 0 
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300' 
                      : 'bg-slate-950/60 border-slate-800 text-slate-600'
                  }`}
                >
                  <span className="text-[11px] font-bold opacity-80">{key}</span>
                  <span className="text-xl font-black mt-0.5">{count}</span>
                  <span className="text-[9px] uppercase font-bold">Galibiyet</span>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-500">
            Yalnız kalındığında takımın round'u kazanmasını sağlayan kritik 1vX senaryoları.
          </p>
        </div>

        {/* Multikills Distribution Panel */}
        <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-4 shadow-xl">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center space-x-2">
              <Flame className="w-4 h-4 text-red-400" />
              <span>Round Başına Çoklu Kill (Multikills) Dağılımı</span>
            </h3>
            <span className="text-xs text-red-400 font-mono font-bold">Round Etkisi</span>
          </div>

          <div className="grid grid-cols-5 gap-2 pt-1 font-mono text-center">
            {[
              { key: '1k', label: '1K', desc: 'Tekil' },
              { key: '2k', label: '2K', desc: 'Double' },
              { key: '3k', label: '3K', desc: 'Triple' },
              { key: '4k', label: '4K', desc: 'Quadra' },
              { key: '5k', label: 'ACE', desc: '5K Ace' }
            ].map(({ key, label, desc }) => {
              const count = stats.multiKills?.[key] || 0;
              const isAce = key === '5k';
              return (
                <div 
                  key={key}
                  className={`p-3 rounded-xl border flex flex-col items-center justify-center transition ${
                    count > 0 
                      ? isAce 
                        ? 'bg-amber-500/25 border-amber-400 text-amber-200 ring-2 ring-amber-400/30' 
                        : 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300' 
                      : 'bg-slate-950/60 border-slate-800 text-slate-600'
                  }`}
                >
                  <span className="text-[11px] font-bold opacity-80">{label}</span>
                  <span className="text-xl font-black mt-0.5">{count}</span>
                  <span className="text-[9px] uppercase font-bold">{desc}</span>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-500">
            Bir round'da alınan kill sayısı. HLTV Impact Rating 2.0 hesaplamasında en yüksek çarpan ACE ve 4K'ya aittir.
          </p>
        </div>
      </div>

      {/* Match History Table */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold text-white tracking-tight flex items-center space-x-2">
            <Layers className="w-4 h-4 text-indigo-400" />
            <span>Kayıtlı Espor Maçları & HLTV Karnesi</span>
          </h2>
          {matches.length > 0 && (
            <button
              onClick={onClearMatches}
              className="px-3 py-1.5 rounded-lg bg-red-500/10 text-red-300 border border-red-500/30 text-xs font-semibold"
            >
              Kayıtlı maçların hepsini sil
            </button>
          )}
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-x-auto shadow-xl">
          <table className="w-full min-w-[980px] text-left text-xs">
            <thead className="bg-slate-950/80 border-b border-slate-800 text-slate-400 font-semibold font-mono">
              <tr>
                <th className="p-4">Oyun & Harita</th>
                <th className="p-4">Tarih</th>
                <th className="p-4">Skor & Sonuç</th>
                <th className="p-4">HLTV Rating 2.0</th>
                <th className="p-4">K-D (Fark)</th>
                <th className="p-4">ADR</th>
                <th className="p-4">KAST %</th>
                <th className="p-4">HS %</th>
                <th className="p-4 text-right">Klipler</th>
                <th className="p-4 text-right">Sil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-300">
              {(matches.length ? matches : [
                { id: 'sample-1', game: 'Counter-Strike 2', mapName: 'de_mirage', date: 'Örnek', score: '22 / 11 / 6', result: 'Zafer', rating2: '1.38', kills: 22, deaths: 11, adr: '89.4', kast: 78, hs: 64, highlights: 12 },
                { id: 'sample-2', game: 'Counter-Strike 2', mapName: 'de_inferno', date: 'Örnek', score: '19 / 14 / 4', result: 'Zafer', rating2: '1.21', kills: 19, deaths: 14, adr: '81.2', kast: 72, hs: 58, highlights: 9 },
                { id: 'sample-3', game: 'League of Legends', mapName: "Summoner's Rift", date: 'Örnek', score: '11 / 3 / 14', result: 'Zafer', rating2: 'MVP', kills: 11, deaths: 3, adr: '685', kast: 88, hs: null, highlights: 8 }
              ]).map((match) => (
              <tr key={match.id} className="hover:bg-slate-800/30 transition">
                <td className="p-4">
                  <div className="flex items-center gap-2 font-medium text-white">
                    <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-bold truncate">{match.game}</div>
                      <div className="text-slate-500 font-mono truncate">{match.mapName || match.map || '—'}</div>
                    </div>
                  </div>
                </td>
                <td className="p-4 text-slate-400 font-mono whitespace-nowrap">{match.date ? String(match.date).slice(0, 16) : '—'}</td>
                <td className="p-4">
                  <div className="flex flex-col items-start gap-1">
                    <span className="font-mono text-white whitespace-nowrap">{match.score || `${match.kills ?? 0} / ${match.deaths ?? 0} / ${match.assists ?? 0}`}</span>
                    <span className={`px-2 py-0.5 rounded font-bold border font-mono whitespace-nowrap ${match.result === 'Mağlubiyet' ? 'bg-red-500/10 text-red-400 border-red-500/20' : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'}`}>
                      {match.result || 'Berabere'}
                    </span>
                  </div>
                </td>
                <td className="p-4 font-mono">
                  <span className="px-2.5 py-1 rounded-lg font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    {match.rating2 || '—'}
                  </span>
                </td>
                <td className="p-4 font-mono font-semibold text-emerald-400 whitespace-nowrap">{match.kills ?? 0} / {match.deaths ?? 0}</td>
                <td className="p-4 font-mono font-semibold text-white">{match.adr || '—'}</td>
                <td className="p-4 font-mono text-cyan-400 font-semibold">{match.kast != null ? `%${match.kast}` : '—'}</td>
                <td className="p-4 font-mono text-emerald-400 font-semibold">{match.hs != null ? `%${match.hs}` : (match.headshots != null ? match.headshots : '—')}</td>
                <td className="p-4 text-right font-mono text-indigo-400 font-bold whitespace-nowrap">{match.highlights || 0} Klip</td>
                <td className="p-4 text-right">
                  {String(match.id).startsWith('sample') ? (
                    <span className="text-[10px] text-slate-600">örnek</span>
                  ) : (
                    <button
                      onClick={() => onDeleteMatch?.(match.id)}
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
      </div>
    </div>
  );
}
