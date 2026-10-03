import React from 'react';
import { 
  Trophy, 
  Target, 
  Crosshair, 
  ShieldCheck, 
  Zap, 
  TrendingUp, 
  Crown,
  Calendar,
  Layers
} from 'lucide-react';

export default function MatchesView({ matches = [], analytics }) {
  const stats = analytics || {
    kills: 18,
    deaths: 12,
    assists: 7,
    kdRatio: '1.50',
    headshotRate: 61,
    tradeRate: 75,
    impactRating: '1.42',
    aces: 1
  };

  return (
    <div className="p-8 space-y-8 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="border-b border-slate-800/80 pb-5">
        <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center space-x-2.5">
          <Trophy className="w-6 h-6 text-amber-400" />
          <span>Espor Performans & Maç Analizi</span>
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Takas verimliliği, headshot isabeti ve round etki analizleriyle profesyonel maç dökümü.
        </p>
      </div>

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* K/D Ratio */}
        <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800/80 space-y-2 shadow-lg">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>K/D ORANI</span>
            <Target className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold text-white font-mono">{stats.kdRatio}</span>
            <span className="text-xs text-emerald-400 font-semibold font-mono">+{stats.kills} K / {stats.deaths} D</span>
          </div>
          <p className="text-[11px] text-slate-500">Ortalama espor standardının üzerinde</p>
        </div>

        {/* Headshot Rate % */}
        <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800/80 space-y-2 shadow-lg">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>HEADSHOT İSABETİ</span>
            <Crosshair className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold text-cyan-400 font-mono">%{stats.headshotRate}</span>
            <span className="text-xs text-slate-400 font-mono">HS İsabeti</span>
          </div>
          <p className="text-[11px] text-slate-500">Birinci mermi kafadan vurma oranı</p>
        </div>

        {/* Trade Efficiency % */}
        <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800/80 space-y-2 shadow-lg">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>TAKAS VERİMLİLİĞİ (TRADE)</span>
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold text-emerald-400 font-mono">%{stats.tradeRate}</span>
            <span className="text-xs text-emerald-400 font-semibold font-mono">Takaslandı</span>
          </div>
          <p className="text-[11px] text-slate-500">Ölümlerin takımca intikam alınma oranı</p>
        </div>

        {/* Impact Rating */}
        <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800/80 space-y-2 shadow-lg">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>ESPOR ETKİ PUANI</span>
            <Crown className="w-4 h-4 text-amber-400" />
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold text-amber-300 font-mono">{stats.impactRating}</span>
            <span className="text-xs text-amber-400 font-mono">Rating 2.0</span>
          </div>
          <p className="text-[11px] text-slate-500">Round kazanma katkısı ve clutch faktörü</p>
        </div>
      </div>

      {/* Match History Table */}
      <div className="space-y-4">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center space-x-2">
          <Layers className="w-4 h-4 text-indigo-400" />
          <span>Kayıtlı Espor Maçları</span>
        </h2>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden shadow-xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/80 border-b border-slate-800 text-slate-400 font-semibold">
              <tr>
                <th className="p-4">Oyun & Harita</th>
                <th className="p-4">Tarih</th>
                <th className="p-4">Sonuç</th>
                <th className="p-4">K/D/A</th>
                <th className="p-4">HS %</th>
                <th className="p-4">Trade %</th>
                <th className="p-4 text-right">Klipler</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-300">
              <tr className="hover:bg-slate-800/30 transition">
                <td className="p-4 font-medium text-white flex items-center space-x-2.5">
                  <div className="w-2 h-2 rounded-full bg-emerald-400" />
                  <div>
                    <span className="font-bold">Counter-Strike 2</span>
                    <span className="text-slate-500 ml-1.5 font-mono">de_mirage</span>
                  </div>
                </td>
                <td className="p-4 text-slate-400 font-mono">Bugün, 14:30</td>
                <td className="p-4">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-bold border border-emerald-500/20">
                    13 - 9 (Zafer)
                  </span>
                </td>
                <td className="p-4 font-mono font-semibold">18 / 12 / 7</td>
                <td className="p-4 font-mono text-cyan-400 font-semibold">%61</td>
                <td className="p-4 font-mono text-emerald-400 font-semibold">%75</td>
                <td className="p-4 text-right font-mono text-indigo-400 font-bold">12 Klip</td>
              </tr>
              <tr className="hover:bg-slate-800/30 transition">
                <td className="p-4 font-medium text-white flex items-center space-x-2.5">
                  <div className="w-2 h-2 rounded-full bg-indigo-400" />
                  <div>
                    <span className="font-bold">League of Legends</span>
                    <span className="text-slate-500 ml-1.5 font-mono">Summoner's Rift</span>
                  </div>
                </td>
                <td className="p-4 text-slate-400 font-mono">Dün, 21:15</td>
                <td className="p-4">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-bold border border-emerald-500/20">
                    32 - 18 (Zafer)
                  </span>
                </td>
                <td className="p-4 font-mono font-semibold">11 / 3 / 14</td>
                <td className="p-4 font-mono text-slate-500">-</td>
                <td className="p-4 font-mono text-emerald-400 font-semibold">%88</td>
                <td className="p-4 text-right font-mono text-indigo-400 font-bold">8 Klip</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
