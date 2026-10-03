import React, { useState, useEffect } from 'react';
import { 
  Gamepad2, 
  Plus, 
  Search, 
  CheckCircle2, 
  ShieldCheck, 
  Zap, 
  Sliders, 
  Play, 
  Sparkles,
  Layers,
  HelpCircle
} from 'lucide-react';

export default function GamesView({ activeGame }) {
  const [games, setGames] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [newProcess, setNewProcess] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('Custom');
  const [isAdding, setIsAdding] = useState(false);
  const [message, setMessage] = useState(null);

  const fetchGames = async () => {
    try {
      const res = await fetch('/api/games/supported');
      const data = await res.json();
      setGames(data.games || []);
    } catch (e) {
      console.warn('Fetch games error:', e.message);
    }
  };

  useEffect(() => {
    fetchGames();
  }, []);

  const handleAddGame = async (e) => {
    e.preventDefault();
    if (!newProcess) return;

    let proc = newProcess.trim();
    if (!proc.toLowerCase().endsWith('.exe')) {
      proc += '.exe';
    }

    try {
      const res = await fetch('/api/games/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          process: proc,
          name: newName.trim() || proc.replace('.exe', ''),
          category: newCategory
        })
      });
      const data = await res.json();
      if (data.success) {
        setMessage(`✓ "${newName || proc}" başarıyla oyun kütüphanesine eklendi!`);
        setNewProcess('');
        setNewName('');
        setIsAdding(false);
        fetchGames();
        setTimeout(() => setMessage(null), 3000);
      }
    } catch (err) {
      setMessage(`Hata: ${err.message}`);
    }
  };

  const categories = ['all', 'FPS', 'Hero Shooter', 'MOBA', 'Battle Royale', 'Action', 'Sports', 'RPG', 'Sandbox', 'Custom'];

  const filteredGames = games.filter(g => {
    const matchesSearch = g.name.toLowerCase().includes(search.toLowerCase()) || g.process.toLowerCase().includes(search.toLowerCase());
    const matchesCategory = selectedCategory === 'all' || g.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  return (
    <div className="p-8 space-y-8 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-800/80 pb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center space-x-2.5">
            <Gamepad2 className="w-6 h-6 text-indigo-400" />
            <span>Evrensel Oyun Desteği (Tüm Oyunlar)</span>
            <span className="text-xs font-mono font-semibold px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              {games.length}+ Oyun Hazır
            </span>
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            AxTCapture tüm popüler rekabetçi ve AAA oyunları otomatik tanır; dilediğiniz özel oyunu da tek tıkla ekleyebilirsiniz.
          </p>
        </div>

        <button
          onClick={() => setIsAdding(!isAdding)}
          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center space-x-2 shadow-lg shadow-indigo-600/30 transition active:scale-95"
        >
          <Plus className="w-4 h-4" />
          <span>Özel Oyun Ekle</span>
        </button>
      </div>

      {/* Active Game Real-Time Banner */}
      <div className="p-5 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950/40 to-slate-900 border border-slate-800 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center space-x-3.5">
          <div className={`w-3.5 h-3.5 rounded-full ${activeGame ? 'bg-emerald-400 animate-ping' : 'bg-amber-400'}`} />
          <div>
            <div className="flex items-center space-x-2">
              <span className="text-xs font-mono uppercase tracking-wider text-slate-400">Aktif Oyun Durumu:</span>
              <span className="text-sm font-bold text-white font-mono">
                {activeGame ? activeGame : 'Oyun Bekleniyor (Oyun Başlatıldığında Otomatik Algılanır)'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Herhangi bir oyundayken <kbd className="px-1.5 py-0.5 bg-black/40 border border-white/10 rounded font-mono text-[11px] text-cyan-300">F8</kbd> tuşuna basarak son 30 saniyenin anında klibini alabilirsiniz.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2 text-xs font-mono bg-slate-950/80 px-3.5 py-2 rounded-xl border border-slate-800">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span className="text-slate-300">Sıfır FPS Etkisi • NVENC AV1</span>
        </div>
      </div>

      {/* Custom Game Add Modal/Form */}
      {isAdding && (
        <form onSubmit={handleAddGame} className="p-6 rounded-2xl bg-slate-900/90 border border-indigo-500/50 shadow-2xl space-y-4 animate-in fade-in">
          <h2 className="text-base font-bold text-white flex items-center space-x-2">
            <Plus className="w-4 h-4 text-indigo-400" />
            <span>Yeni Oyun veya Süreç (.exe) Ekle</span>
          </h2>
          <p className="text-xs text-slate-400">
            Eklemek istediğiniz oyunun Windows Görev Yöneticisi'ndeki işlem adını girin (Örn: <code className="text-indigo-300 font-mono">palworld.exe</code> veya <code className="text-indigo-300 font-mono">mygame.exe</code>).
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase block mb-1">İşlem Adı (.exe)</label>
              <input
                type="text"
                placeholder="ornek_oyun.exe"
                value={newProcess}
                onChange={(e) => setNewProcess(e.target.value)}
                required
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500 font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase block mb-1">Oyun Başlığı</label>
              <input
                type="text"
                placeholder="Örn: Palworld"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase block mb-1">Kategori</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              >
                {categories.filter(c => c !== 'all').map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end space-x-2 pt-2">
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold hover:bg-slate-700"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-500 shadow-md shadow-indigo-600/30"
            >
              Oyunu Kaydet & Aktifleştir
            </button>
          </div>
        </form>
      )}

      {message && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-medium">
          {message}
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          {/* Search Box */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Oyun adı veya .exe ara (Örn: Valorant, GTA, r5apex)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-10 pr-4 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-medium"
            />
          </div>

          {/* Category Chips */}
          <div className="flex flex-wrap gap-1.5 text-xs">
            {categories.map(c => (
              <button
                key={c}
                onClick={() => setSelectedCategory(c)}
                className={`px-3 py-1.5 rounded-xl font-medium transition ${
                  selectedCategory === c
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
                }`}
              >
                {c === 'all' ? 'Tümü' : c}
              </button>
            ))}
          </div>
        </div>

        {/* Supported Games Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 pt-2">
          {filteredGames.map((game, idx) => (
            <div
              key={idx}
              className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800/80 hover:border-indigo-500/40 transition-all flex flex-col justify-between space-y-2 group"
            >
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-xs font-bold text-white group-hover:text-indigo-400 transition-colors line-clamp-1">
                    {game.name}
                  </h3>
                  <code className="text-[11px] text-slate-500 font-mono block mt-0.5">
                    {game.process}
                  </code>
                </div>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700/60 uppercase">
                  {game.category}
                </span>
              </div>

              <div className="pt-2 border-t border-slate-800/60 flex items-center justify-between text-[10px] text-slate-500">
                <span className="flex items-center space-x-1 text-emerald-400 font-medium">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Otomatik Klip Hazır</span>
                </span>
                <span className="font-mono">F8 / Alt+F8</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
