import React, { useState } from 'react';
import { clipSource, desktop } from '../lib/desktop';
import { useHold } from '../lib/useHold';

const fmtDur = (v) => { const n = Math.max(0, Math.round(Number(v) || 0)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
import { 
  Sparkles, 
  Film, 
  Play, 
  CheckSquare, 
  Square, 
  Download, 
  Clock, 
  HardDrive,
  Zap,
  FolderOpen,
  Flag
} from 'lucide-react';

export default function MontageView({ clips = [], onSelectClip }) {
  const [selectedIds, setSelectedIds] = useState([]);
  const [title, setTitle] = useState('Espor Sezon Özeti & Kill Montajı');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedMontage, setGeneratedMontage] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  useHold(selectedIds.length > 0);

  // Otomatik ve sesli komut klipleri (kill, ace, clutch, maç sonu…); eskiden yeniye.
  const killClips = clips
    .filter((c) => c.kind === 'clip' && !c.missing && ['auto', 'voice'].includes(clipSource(c)) && c.eventType !== 'death')
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const isEnding = (c) => c.eventType === 'matchend' || c.eventType === 'win';

  const toggleSelect = (id) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter(i => i !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  const selectAll = () => {
    if (selectedIds.length === killClips.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(killClips.map(c => c.id));
    }
  };

  const handleGenerateMontage = async () => {
    const idsToUse = selectedIds.length > 0 ? selectedIds : killClips.map(c => c.id);
    if (idsToUse.length === 0) {
      setErrorMsg('Montaj oluşturmak için en az 1 adet klip bulunmalıdır.');
      return;
    }

    setIsGenerating(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/montage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clipIds: idsToUse,
          title: title || 'Espor Kill Montajı'
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Montaj oluşturulamadı');
      }

      setGeneratedMontage(data.montage);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="border-b border-gray-800/80 pb-5">
        <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center space-x-2.5">
          <Sparkles className="w-6 h-6 text-brand-400" />
          <span>Akıllı Espor Montajlayıcı</span>
        </h1>
        <p className="text-sm text-gray-400 mt-1">
          Seçtiğin klipler zaman sırasına dizilir, her biri olay anlarının çevresine kırpılır ve kısa geçişlerle tek videoda birleşir. Maçın bittiği sahne (skor ekranı) her zaman en sonda olur.
        </p>
      </div>

      {/* Generated Montage Result Card */}
      {generatedMontage && (
        <div className="p-6 rounded-2xl bg-gradient-to-r from-brand-950/60 to-gray-900 border border-brand-500/40 space-y-4 shadow-2xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2 text-emerald-400 font-bold text-sm">
              <Zap className="w-5 h-5 fill-emerald-400" />
              <span>Montaj Başarıyla Hazırlandı!</span>
            </div>
            <button
              onClick={() => onSelectClip(generatedMontage)}
              className="text-xs font-semibold text-brand-400 hover:text-brand-300 flex items-center space-x-1"
            >
              <Play className="w-4 h-4 fill-brand-400" />
              <span>Oynat & İncele</span>
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-white">{generatedMontage.title}</h3>
              <p className="text-xs text-gray-400 mt-0.5">
                Süre: {fmtDur(generatedMontage.duration)} • Dosya Boyutu: {(generatedMontage.fileSize / 1024 / 1024).toFixed(1)} MB
              </p>
            </div>
            {/* Video bağlantısı pencerenin tamamını videoya götürür (geri dönüş yok); dosya klasörde gösterilir. */}
            <button
              onClick={() => desktop.reveal(generatedMontage.path).catch(() => {})}
              className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg bg-brand-600 px-4 text-xs font-semibold text-on-brand transition hover:bg-brand-500"
            >
              <FolderOpen className="w-4 h-4" />
              Klasörde göster
            </button>
          </div>
        </div>
      )}

      {/* Montage Configuration Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 p-4 rounded-2xl bg-gray-900/80 border border-gray-800">
        <div className="flex-1">
          <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
            Montaj Başlığı
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full bg-gray-950 border border-gray-800 rounded-xl px-3.5 py-2 text-xs text-white placeholder-gray-600 focus:outline-none focus:border-brand-500"
            placeholder="Montaj için başlık girin..."
          />
        </div>

        <div className="flex items-end space-x-3">
          <button
            onClick={selectAll}
            className="px-3.5 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs font-semibold flex items-center space-x-2 transition"
          >
            {selectedIds.length === killClips.length && killClips.length > 0 ? (
              <>
                <CheckSquare className="w-4 h-4 text-brand-400" />
                <span>Seçimi Kaldır</span>
              </>
            ) : (
              <>
                <Square className="w-4 h-4 text-gray-500" />
                <span>Tümünü Seç ({killClips.length})</span>
              </>
            )}
          </button>

          <button
            onClick={handleGenerateMontage}
            disabled={isGenerating || killClips.length === 0}
            className="px-6 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-brand-700 hover:from-brand-500 hover:to-brand-600 disabled:opacity-40 text-on-brand font-bold text-xs flex items-center space-x-2 shadow-lg shadow-brand-600/25 transition active:scale-95"
          >
            <Sparkles className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`} />
            <span>{isGenerating ? 'Montaj Birleştiriliyor...' : 'Tek Tıkla Montaj Üret'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs">
          {errorMsg}
        </div>
      )}

      {/* Selectable Clips Grid */}
      <div className="space-y-3">
        <h2 className="text-sm font-bold text-gray-300">
          Kullanılabilir Kill & Vuruş Klipleri ({killClips.length})
        </h2>

        {killClips.length === 0 ? (
          <div className="text-center py-12 bg-gray-900/30 rounded-2xl border border-dashed border-gray-800">
            <p className="text-xs text-gray-500">Montaja eklenebilecek kill klibi henüz yok.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {killClips.map((clip) => {
              const isSelected = selectedIds.includes(clip.id);
              return (
                <div
                  key={clip.id}
                  onClick={() => toggleSelect(clip.id)}
                  className={`group relative rounded-xl overflow-hidden border cursor-pointer transition-all p-3 space-y-2 select-none ${
                    isSelected 
                      ? 'bg-brand-950/40 border-brand-500 ring-2 ring-brand-500/50' 
                      : 'bg-gray-900/80 border-gray-800/80 hover:border-gray-700'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-white line-clamp-1">{clip.title}</span>
                    {isSelected ? (
                      <CheckSquare className="w-4 h-4 text-brand-400 shrink-0 ml-1" />
                    ) : (
                      <Square className="w-4 h-4 text-gray-600 shrink-0 ml-1" />
                    )}
                  </div>
                  <div className="flex justify-between items-center text-[11px] text-gray-400 font-mono">
                    <span className="flex items-center gap-1">
                      {isEnding(clip) && <Flag className="w-3 h-3 text-amber-300" title="Maç sonu: montajın sonuna konur" />}
                      {clip.game}
                    </span>
                    <span>{fmtDur(clip.duration)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
