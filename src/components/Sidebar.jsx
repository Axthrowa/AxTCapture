import React from 'react';
import { 
  Film, 
  Camera, 
  Disc, 
  Scissors, 
  Crosshair, 
  Trophy, 
  Sparkles, 
  Gamepad2, 
  Settings, 
  CheckCircle2 
} from 'lucide-react';

export default function Sidebar({ activeTab, onSelectTab, clipsCount = 0 }) {
  const navSections = [
    {
      title: 'Klip & Kayıt Stüdyosu',
      items: [
        { id: 'library', label: 'Klipler & VOD', icon: Film, badge: clipsCount },
        { id: 'screenshots', label: 'Ekran Görüntüleri', icon: Camera },
        { id: 'session', label: 'Tam Oturum & Kayıt', icon: Disc },
        { id: 'editor', label: 'Pro Video Editörü', icon: Scissors, highlight: true },
      ]
    },
    {
      title: 'Espor & Analiz',
      items: [
        { id: 'review', label: 'Taktik Telestrator', icon: Crosshair },
        { id: 'matches', label: 'Maçlar & İstatistikler', icon: Trophy },
        { id: 'montage', label: 'Akıllı Montajlayıcı', icon: Sparkles },
      ]
    },
    {
      title: 'Sistem & Oyunlar',
      items: [
        { id: 'games', label: 'Tüm Oyunlar & Ekle', icon: Gamepad2 },
        { id: 'settings', label: 'Donanım & Ayarlar', icon: Settings },
      ]
    }
  ];

  return (
    <aside className="w-64 border-r border-slate-800/80 bg-slate-900/60 flex flex-col justify-between py-4 select-none shrink-0 overflow-y-auto">
      <div className="space-y-5 px-3">
        {navSections.map((sec, sIdx) => (
          <div key={sIdx} className="space-y-1">
            <p className="px-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
              {sec.title}
            </p>
            {sec.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectTab(item.id)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl font-medium text-xs transition-all group ${
                    isActive 
                      ? 'bg-indigo-600/15 text-indigo-300 border border-indigo-500/30 shadow-sm shadow-indigo-500/10' 
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center space-x-2.5">
                    <Icon className={`w-4 h-4 transition-transform group-hover:scale-110 ${isActive ? 'text-indigo-400' : 'text-slate-500'}`} />
                    <span className="tracking-tight">{item.label}</span>
                  </div>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold ${
                      isActive ? 'bg-indigo-500/30 text-indigo-300' : 'bg-slate-800 text-slate-400'
                    }`}>
                      {item.badge}
                    </span>
                  )}
                  {item.highlight && !isActive && (
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                  )}
                </button>
              );
            })}
          </div>
        ))}

        {/* 100% Anti-Cheat Safe Box */}
        <div className="mx-2 p-3 rounded-xl bg-slate-950/70 border border-slate-800/80 space-y-1.5">
          <div className="flex items-center space-x-1.5 text-emerald-400 text-xs font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Anti-Cheat & Ban Koruması</span>
          </div>
          <p className="text-[10px] text-slate-400 leading-relaxed">
            Windows Graphics Capture + Resmi Valve/Riot API sayesinde sıfır ban riski ve %0.0 FPS kaybı.
          </p>
        </div>
      </div>

      {/* Footer Info */}
      <div className="px-5 pt-3 text-xs text-slate-500 space-y-1 border-t border-slate-800/60">
        <div className="flex items-center justify-between font-mono text-[10px]">
          <span>EDITION</span>
          <span className="text-cyan-400 font-semibold">ESPORTS PRO</span>
        </div>
        <div className="flex items-center justify-between font-mono text-[10px]">
          <span>GELİŞTİRİCİ</span>
          <span className="text-indigo-400 font-medium">Axthrowa</span>
        </div>
      </div>
    </aside>
  );
}
