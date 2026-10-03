import React, { useState } from 'react';
import { 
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

export default function MatchesView({ matches = [], analytics }) {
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

  const stats = analytics || defaultHltvStats;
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
                <span className="text-xs text-slate-400 font-mono">Counter-Strike 2 • de_mirage</span>
              </div>
              <h2 className="text-2xl font-black text-white tracking-tight">
                Maç Sonu Oyuncu Değerlendirmesi
              </h2>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400 font-mono pt-1">
                <span>Skor: <strong className="text-emerald-400">13 - 9 (Zafer)</strong></span>
                <span>•</span>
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
        <h2 className="text-base font-bold text-white tracking-tight flex items-center space-x-2">
          <Layers className="w-4 h-4 text-indigo-400" />
          <span>Kayıtlı Espor Maçları & HLTV Karnesi</span>
        </h2>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden shadow-xl">
          <table className="w-full text-left text-xs">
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
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-300">
              {/* Match 1 */}
              <tr className="hover:bg-slate-800/30 transition">
                <td className="p-4 font-medium text-white flex items-center space-x-2.5">
                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                  <div>
                    <span className="font-bold">Counter-Strike 2</span>
                    <span className="text-slate-500 ml-1.5 font-mono">de_mirage</span>
                  </div>
                </td>
                <td className="p-4 text-slate-400 font-mono">Bugün, 14:30</td>
                <td className="p-4">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-bold border border-emerald-500/20 font-mono">
                    13 - 9 (Zafer)
                  </span>
                </td>
                <td className="p-4 font-mono">
                  <span className="px-2.5 py-1 rounded-lg font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    1.38
                  </span>
                </td>
                <td className="p-4 font-mono font-semibold text-emerald-400">22 - 11 (+11)</td>
                <td className="p-4 font-mono font-semibold text-white">89.4</td>
                <td className="p-4 font-mono text-cyan-400 font-semibold">%78</td>
                <td className="p-4 font-mono text-emerald-400 font-semibold">%64</td>
                <td className="p-4 text-right font-mono text-indigo-400 font-bold">12 Klip</td>
              </tr>

              {/* Match 2 */}
              <tr className="hover:bg-slate-800/30 transition">
                <td className="p-4 font-medium text-white flex items-center space-x-2.5">
                  <div className="w-2.5 h-2.5 rounded-full bg-cyan-400" />
                  <div>
                    <span className="font-bold">Counter-Strike 2</span>
                    <span className="text-slate-500 ml-1.5 font-mono">de_inferno</span>
                  </div>
                </td>
                <td className="p-4 text-slate-400 font-mono">Dün, 22:15</td>
                <td className="p-4">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-bold border border-emerald-500/20 font-mono">
                    13 - 11 (Zafer)
                  </span>
                </td>
                <td className="p-4 font-mono">
                  <span className="px-2.5 py-1 rounded-lg font-bold bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
                    1.21
                  </span>
                </td>
                <td className="p-4 font-mono font-semibold text-cyan-400">19 - 14 (+5)</td>
                <td className="p-4 font-mono font-semibold text-white">81.2</td>
                <td className="p-4 font-mono text-cyan-400 font-semibold">%72</td>
                <td className="p-4 font-mono text-emerald-400 font-semibold">%58</td>
                <td className="p-4 text-right font-mono text-indigo-400 font-bold">9 Klip</td>
              </tr>

              {/* Match 3 */}
              <tr className="hover:bg-slate-800/30 transition">
                <td className="p-4 font-medium text-white flex items-center space-x-2.5">
                  <div className="w-2.5 h-2.5 rounded-full bg-indigo-400" />
                  <div>
                    <span className="font-bold">League of Legends</span>
                    <span className="text-slate-500 ml-1.5 font-mono">Summoner's Rift</span>
                  </div>
                </td>
                <td className="p-4 text-slate-400 font-mono">2 gün önce</td>
                <td className="p-4">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-bold border border-emerald-500/20 font-mono">
                    32 - 18 (Zafer)
                  </span>
                </td>
                <td className="p-4 font-mono">
                  <span className="px-2.5 py-1 rounded-lg font-bold bg-purple-500/20 text-purple-400 border border-purple-500/30">
                    MVP
                  </span>
                </td>
                <td className="p-4 font-mono font-semibold text-emerald-400">11 / 3 / 14</td>
                <td className="p-4 font-mono text-slate-400 font-semibold">685 DPM</td>
                <td className="p-4 font-mono text-cyan-400 font-semibold">%88 KP</td>
                <td className="p-4 font-mono text-slate-500">-</td>
                <td className="p-4 text-right font-mono text-indigo-400 font-bold">8 Klip</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
