import React, { useState, useEffect } from 'react';
import { call } from '../lib/desktop';
import { useHold } from '../lib/useHold';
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
  HelpCircle,
  RefreshCw,
  Cpu,
  Monitor,
  Check,
  Flame,
  ArrowRight
} from 'lucide-react';

export default function GamesView({ activeGame, hotkeys }) {
  const [games, setGames] = useState([]);
  const [catalog, setCatalog] = useState([]);
  useEffect(() => {
    call('auto_clip_catalog').then((c) => setCatalog(c?.games || [])).catch(() => {});
  }, []);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [newProcess, setNewProcess] = useState('');
  const [newName, setNewName] = useState('');
  useHold(!!(newProcess || newName));
  const [newCategory, setNewCategory] = useState('Custom');
  const [isAdding, setIsAdding] = useState(false);
  const [message, setMessage] = useState(null);

  // Running Process Candidates (03.10.2026+ Scanner)
  const [scanning, setScanning] = useState(false);
  const [runningCandidates, setRunningCandidates] = useState([]);
  const [showScanner, setShowScanner] = useState(false);

  const fetchGames = async () => {
    try {
      const res = await fetch('/api/games/supported');
      const data = await res.json();
      setGames(data.games || []);
    } catch (e) {
      console.warn('Fetch games error:', e.message);
    }
  };

  const scanRunningProcesses = async () => {
    setScanning(true);
    setShowScanner(true);
    try {
      const res = await fetch('/api/games/running-processes');
      const data = await res.json();
      if (data.candidates) {
        setRunningCandidates(data.candidates);
      }
    } catch (err) {
      console.error('Scan error:', err);
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    fetchGames();
  }, []);

  const handleAddGame = async (e) => {
    if (e) e.preventDefault();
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
        setTimeout(() => setMessage(null), 3500);
      }
    } catch (err) {
      setMessage(`Hata: ${err.message}`);
    }
  };

  const handleOneClickAdd = async (candidate) => {
    try {
      const res = await fetch('/api/games/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          process: candidate.process,
          name: candidate.name,
          category: candidate.isEngineRecognized ? 'Gelecek Nesil (UE5/DX12)' : 'Özel Oyun'
        })
      });
      const data = await res.json();
      if (data.success) {
        setMessage(`✓ "${candidate.name}" (${candidate.process}) başarıyla eklendi ve takibe alındı!`);
        fetchGames();
        // Update local candidate state
        setRunningCandidates(prev => prev.map(c => c.process === candidate.process ? { ...c, isAlreadySupported: true } : c));
        setTimeout(() => setMessage(null), 3500);
      }
    } catch (err) {
      setMessage(`Hata: ${err.message}`);
    }
  };

  const categories = ['all', 'FPS', 'Hero Shooter', 'MOBA', 'Battle Royale', 'Action', 'Sports', 'RPG', 'Strategy', 'Sandbox', 'Custom'];

  // Aynı oyunun birden fazla .exe kaydı (PUBG gibi) tek kartta toplanır
  const grouped = Object.values(games.reduce((acc, g) => {
    const key = g.name.toLowerCase();
    if (!acc[key]) acc[key] = { ...g, processes: [g.process] };
    else if (!acc[key].processes.includes(g.process)) acc[key].processes.push(g.process);
    return acc;
  }, {}));
  const autoInfo = (name) => catalog.find((c) => c.game.toLowerCase() === String(name).toLowerCase());
  const SOURCE_LABEL = { api: 'Resmi API', plugin: 'Eklenti ile', log: 'Oyun günlüğü', replay: 'Replay + ekran', screen: 'Ekran algılama', generic: 'Genel algılama' };
  // Genel algılamada olaylar ancak bildirim öğretilince gelir.
  const isAuto = (name) => (autoInfo(name)?.source || 'generic') !== 'generic';
  const autoCount = grouped.filter((g) => isAuto(g.name)).length;

  const filteredGames = grouped.filter(g => {
    const matchesSearch = g.name.toLowerCase().includes(search.toLowerCase()) || g.processes.some((p) => p.toLowerCase().includes(search.toLowerCase()));
    const matchesCategory = selectedCategory === 'all' || g.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  return (
    <div className="p-8 space-y-8 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 border-b border-gray-800/80 pb-5">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center space-x-2.5">
            <Gamepad2 className="w-6 h-6 text-brand-400" />
            <span>Evrensel Oyun Kütüphanesi</span>
            <span className="text-xs font-mono font-semibold px-2.5 py-0.5 rounded-full bg-brand-500/20 text-brand-300 border border-brand-500/30">
              {grouped.length} oyun
            </span>
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            Tekrarlayan eski sürümlerden arındırılmış güncel kütüphane; 03.10.2026 ve sonrasında çıkacak tüm Unreal Engine 5, Unity 6 ve DX12 oyunlarını dinamik motor algılama ile anında tanır.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={scanRunningProcesses}
            disabled={scanning}
            className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-white/10 bg-white/10 px-3.5 text-xs font-semibold text-white transition hover:bg-white/15 disabled:opacity-50"
            title="Şu anda bilgisayarınızda açık olan oyun pencerelerini tarayın ve tek tıkla ekleyin"
          >
            <RefreshCw className={`h-4 w-4 shrink-0 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Taranıyor…' : 'Çalışan oyunları tara'}
          </button>
          <button
            onClick={() => setIsAdding(!isAdding)}
            className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg bg-brand-600 px-3.5 text-xs font-semibold text-on-brand transition hover:bg-brand-500"
          >
            <Plus className="h-4 w-4 shrink-0" />
            .exe ile oyun ekle
          </button>
        </div>
      </div>

      {/* 03.10.2026+ Future-Proof Engine Intelligence Banner */}
      <div className="p-5 rounded-2xl bg-gradient-to-r from-gray-900 via-cyan-950/20 to-gray-900 border border-cyan-500/30 shadow-xl flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center space-x-3.5">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-500/40 text-cyan-400 flex items-center justify-center">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold text-cyan-300 uppercase tracking-wider font-mono">
                Listede olmayan oyunlar da algılanır
              </span>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
            </div>
            <p className="text-xs text-gray-400 mt-0.5">
              Tam ekran ya da öndeki oyun penceresi kaydedilir (ör. <code className="text-cyan-300 font-mono text-[11px]">*Win64-Shipping.exe</code>). Algılanmayan bir oyunu aşağıdan .exe adıyla ekleyebilirsin. Otomatik klip yalnızca rozetli oyunlarda çalışır; diğerlerinde kısayol ve öğretilen ekran tetikleyicileri kullanılır.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2 text-xs font-mono bg-gray-950/80 px-3.5 py-2 rounded-xl border border-gray-800 whitespace-nowrap">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span className="text-gray-300">{grouped.length} oyun · {autoCount} oyunda otomatik klip</span>
        </div>
      </div>

      {/* Active Game Real-Time Status Card */}
      <div className="p-5 rounded-2xl bg-gray-900/80 border border-gray-800 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center space-x-3.5">
          <div className={`w-3.5 h-3.5 rounded-full ${activeGame ? 'bg-emerald-400 animate-ping' : 'bg-gray-600'}`} />
          <div>
            <div className="flex items-center space-x-2">
              <span className="text-xs font-mono uppercase tracking-wider text-gray-400">Algılanan Aktif Oyun:</span>
              <span className="text-sm font-bold text-white font-mono">
                {activeGame ? activeGame : 'Oyun Bekleniyor (Oyun Başlatıldığında Anında Algılanır)'}
              </span>
            </div>
            <p className="text-xs text-gray-400 mt-0.5">
              Oyundayken <kbd className="px-1.5 py-0.5 bg-black/40 border border-white/10 rounded font-mono text-[11px] text-lime-300">{hotkeys?.clipHotkey || 'F8'}</kbd> tuşuna basarak son 30 saniyenin anında klibini alabilir, <kbd className="px-1.5 py-0.5 bg-black/40 border border-white/10 rounded font-mono text-[11px] text-lime-300">{hotkeys?.hotkeySession || 'F9'}</kbd> ile tam maçı kaydedebilirsiniz.
            </p>
          </div>
        </div>

        {activeGame && (
          <span className="px-3 py-1 rounded-full text-xs font-bold font-mono bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
            KAYIT & REPLAY TAMPONU AKTİF
          </span>
        )}
      </div>

      {/* Running Process Scanner Drawer / Modal */}
      {showScanner && (
        <div className="p-6 rounded-2xl bg-gray-900 border border-cyan-500/40 shadow-2xl space-y-4 animate-in fade-in">
          <div className="flex items-center justify-between border-b border-gray-800 pb-3">
            <div className="flex items-center space-x-2">
              <RefreshCw className={`w-4 h-4 text-cyan-400 ${scanning ? 'animate-spin' : ''}`} />
              <h3 className="text-sm font-bold text-white">
                Şu Anda Bilgisayarınızda Çalışan Oyun Pencereleri ({runningCandidates.length})
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={scanRunningProcesses}
                disabled={scanning}
                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-gray-800 px-3 text-xs font-semibold text-gray-200 hover:bg-gray-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} /> Yeniden tara
              </button>
              <button
                onClick={() => setShowScanner(false)}
                className="inline-flex h-8 items-center whitespace-nowrap rounded-lg bg-gray-800 px-3 text-xs font-semibold text-gray-300 hover:bg-gray-700 hover:text-white"
              >
                Kapat
              </button>
            </div>
          </div>

          {scanning ? (
            <div className="py-8 text-center text-xs text-gray-400 flex items-center justify-center space-x-2">
              <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
              <span>Açık pencereler ve oyun işlemleri taranıyor...</span>
            </div>
          ) : runningCandidates.length === 0 ? (
            <div className="py-8 text-center text-xs text-gray-400">
              Şu anda çalışan ek bir oyun penceresi bulunamadı. Bir oyun açtığınızda "Çalışan Oyunları Tara" butonuna tıklayarak tek tıkla ekleyebilirsiniz.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 max-h-72 overflow-y-auto pr-1">
              {runningCandidates.map((cand, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl bg-gray-950/80 border border-gray-800 flex items-center justify-between gap-3 hover:border-cyan-500/40 transition"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">{cand.name}</div>
                    <code className="text-[11px] text-gray-500 font-mono block truncate mt-0.5">
                      {cand.process}
                    </code>
                    {cand.isEngineRecognized && (
                      <span className="inline-block mt-1 text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-mono">
                        ⚡ UE5 / DX12 Motorlu
                      </span>
                    )}
                  </div>

                  <div>
                    {cand.isAlreadySupported ? (
                      <span className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-gray-800 px-2.5 text-[11px] font-semibold text-gray-400">
                        <Check className="h-3.5 w-3.5 text-emerald-400" /> Kayıtlı
                      </span>
                    ) : (
                      <button
                        onClick={() => handleOneClickAdd(cand)}
                        className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-cyan-600 px-3 text-xs font-semibold text-white transition hover:bg-cyan-500"
                      >
                        <Plus className="h-3.5 w-3.5" /> Ekle
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Custom Game Add Form */}
      {isAdding && (
        <form onSubmit={handleAddGame} className="p-6 rounded-2xl bg-gray-900/90 border border-brand-500/50 shadow-2xl space-y-4 animate-in fade-in">
          <h2 className="text-base font-bold text-white flex items-center space-x-2">
            <Plus className="w-4 h-4 text-brand-400" />
            <span>Yeni Oyun veya Süreç (.exe) Ekle</span>
          </h2>
          <p className="text-xs text-gray-400">
            Eklemek istediğiniz oyunun Windows Görev Yöneticisi'ndeki işlem adını girin (Örn: <code className="text-brand-300 font-mono">palworld.exe</code> veya <code className="text-brand-300 font-mono">mygame.exe</code>).
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="text-[11px] font-bold text-gray-400 uppercase block mb-1">İşlem Adı (.exe)</label>
              <input
                type="text"
                placeholder="ornek_oyun.exe"
                value={newProcess}
                onChange={(e) => setNewProcess(e.target.value)}
                required
                className="w-full bg-gray-950 border border-gray-800 rounded-xl px-3.5 py-2 text-xs text-white placeholder-gray-600 focus:outline-none focus:border-brand-500 font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-gray-400 uppercase block mb-1">Oyun Başlığı</label>
              <input
                type="text"
                placeholder="Örn: GTA 6"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full bg-gray-950 border border-gray-800 rounded-xl px-3.5 py-2 text-xs text-white placeholder-gray-600 focus:outline-none focus:border-brand-500"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-gray-400 uppercase block mb-1">Kategori</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="w-full bg-gray-950 border border-gray-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-brand-500"
              >
                {categories.filter(c => c !== 'all').map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="inline-flex h-9 items-center whitespace-nowrap rounded-lg bg-gray-800 px-4 text-xs font-semibold text-gray-300 hover:bg-gray-700"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              className="inline-flex h-9 items-center whitespace-nowrap rounded-lg bg-brand-600 px-4 text-xs font-semibold text-on-brand hover:bg-brand-500"
            >
              Oyunu ekle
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
            <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Oyun adı veya .exe ara (Örn: CS2, Valorant, GTA, Delta Force)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-gray-900 border border-gray-800 rounded-xl pl-10 pr-4 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-brand-500 font-medium"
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
                    ? 'bg-brand-600 text-on-brand shadow-sm'
                    : 'bg-gray-900 text-gray-400 hover:text-white border border-gray-800'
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
              className="p-3.5 rounded-xl bg-gray-900/70 border border-gray-800/80 hover:border-brand-500/40 transition-all flex flex-col justify-between space-y-2 group"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-white group-hover:text-brand-400 transition-colors line-clamp-1">
                    {game.name}
                  </h3>
                  <code className="text-[11px] text-gray-500 font-mono block mt-0.5 line-clamp-1" title={game.processes.join(', ')}>
                    {game.processes[0]}{game.processes.length > 1 ? ` +${game.processes.length - 1}` : ''}
                  </code>
                </div>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-gray-800 text-gray-400 border border-gray-700/60 uppercase whitespace-nowrap shrink-0">
                  {game.category}
                </span>
              </div>

              <div className="pt-2 border-t border-gray-800/60 flex items-center justify-between text-[10px] text-gray-500">
                {isAuto(game.name) ? (
                  <span className="flex items-center space-x-1 text-lime-300 font-medium">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Otomatik klip · {SOURCE_LABEL[autoInfo(game.name).source] || 'destekleniyor'}</span>
                  </span>
                ) : (
                  <span className="text-gray-500">Klip kısayolu · öğretince otomatik klip</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
