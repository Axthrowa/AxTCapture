// FAZ K9 · "Yer aç" penceresi (Medal: Free-up Space): depolama analizi, depolama sınırı, editör dosyalarını temizle.
import React, { useEffect, useState } from 'react';
import { X, HardDrive, Trash2, FolderOpen, Loader2, Check, Minimize2, Pause } from 'lucide-react';
import { listen } from '@tauri-apps/api/event';
import { desktop, formatBytes } from '../lib/desktop';

const LIMITS = [['off', 'Yok'], ...[1, 5, 10, 25, 50, 100, 250, 500].map((v) => [String(v), `${v} GB`])];

const PARTS = [
  { key: 'clips', label: 'Klipler', color: '#c6f432', hint: (a) => `Klipler ${formatBytes(a.clips.clips)} · uzun kayıtlar ${formatBytes(a.clips.sessions)} · ekran görüntüleri ${formatBytes(a.clips.shots)}` },
  { key: 'editor', label: 'Editör dosyaları', color: '#60a5fa', hint: (a) => `Önizleme önbelleği ${formatBytes(a.editor.cache)} · yarım kalan dışa aktarmalar ${formatBytes(a.editor.render)} · taslaklar ${formatBytes(a.editor.drafts)} · içe aktarılan medya ${formatBytes(a.editor.imported)}` },
  { key: 'extra', label: 'Ek dosyalar', color: '#f472b6', hint: (a) => `Küçük resimler ${formatBytes(a.extra.thumbnails)} · kayıt tamponu ${formatBytes(a.extra.buffer)} · altyazı modelleri ${formatBytes(a.extra.whisper)} · efekt paketleri ${formatBytes(a.extra.packs)} · geçici ${formatBytes(a.extra.temp)}` },
];

async function saveLimit(value) {
  const config = await fetch('/api/settings').then((r) => r.json());
  const clipOptions = { ...(config.clipOptions || {}) };
  if (value === 'off') clipOptions.cleanupEnabled = false;
  else Object.assign(clipOptions, { cleanupEnabled: true, storageGb: Number(value) });
  await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...config, clipOptions }) });
}

export default function FreeUpSpace({ onClose, onLibrary, notify, onChanged }) {
  const [a, setA] = useState(null);
  const [drafts, setDrafts] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState('');
  const load = () => desktop.storageAnalysis().then((v) => {
    setA(v);
    setLimit(v.limitBytes ? String(Math.round(v.limitBytes / 1024 ** 3)) : 'off');
  }).catch((e) => notify?.(String(e)));
  // Toplu sıkıştırma (kalite korunarak)
  const [cinfo, setCinfo] = useState(null);
  const [prog, setProg] = useState(null);
  useEffect(() => {
    desktop.compressInfo().then(setCinfo).catch(() => {});
    const off = listen('compress-progress', (e) => {
      setProg(e.payload);
      if (!e.payload.running) {
        desktop.compressInfo().then(setCinfo).catch(() => {});
        load();
      }
    });
    return () => { off.then((f) => f()).catch(() => {}); };
  }, []);
  const running = prog?.running || cinfo?.running;
  useEffect(() => {
    load();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const purgeable = a ? a.purgeable + (drafts ? a.purgeableDrafts : 0) : 0;
  const total = a ? Math.max(1, a.usedBytes) : 1;
  const limitBytes = a?.limitBytes || 0;
  const purge = async () => {
    setBusy(true);
    try {
      const freed = await desktop.purgeEditorFiles(drafts);
      notify?.(`${formatBytes(freed)} boşaltıldı`);
      setConfirm(false);
      await load();
      onChanged?.();
    } catch (e) {
      notify?.(String(e));
    }
    setBusy(false);
  };
  const changeLimit = async (v) => {
    setLimit(v);
    try {
      await saveLimit(v);
      notify?.(v === 'off' ? 'Depolama sınırı kaldırıldı' : `Depolama sınırı ${v} GB`);
      await load();
      onChanged?.();
    } catch (e) {
      notify?.(String(e));
    }
  };

  return (
    <div className="fixed inset-0 z-[160] bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="w-[620px] max-w-full max-h-[92vh] overflow-y-auto rounded-2xl bg-[#18181b] ring-1 ring-white/10 p-6 text-white">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-[18px] font-bold flex items-center gap-2"><HardDrive className="w-5 h-5 text-[#c6f432]" /> Yer aç</div>
            <div className="mt-1 text-[12px] text-white/55">
              {a ? (
                <>Kullanılan: <b className="text-white">{formatBytes(a.usedBytes)}</b>{limitBytes ? ` / ${formatBytes(limitBytes)}` : ' · sınır yok'} <span className="mx-1.5 text-white/25">|</span> Boş: <b className="text-white">{formatBytes(a.freeBytes)}</b>{a.drive ? ` (${a.drive}\\)` : ''}</>
              ) : 'Hesaplanıyor…'}
            </div>
          </div>
          <button onClick={onClose} className="text-white/50 hover:text-white"><X className="w-5 h-5" /></button>
        </div>

        <div className="mt-5">
          <div className="flex items-center justify-between text-[13px] font-bold">
            Depolama analizi
            <button onClick={() => { onLibrary?.(); onClose(); }} className="text-[12px] font-semibold text-[#c6f432] hover:underline flex items-center gap-1"><FolderOpen className="w-3.5 h-3.5" /> Kütüphaneye git</button>
          </div>
          <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-white/10">
            {a && PARTS.map((p) => (
              <div key={p.key} title={`${p.label}: ${formatBytes(a[p.key].total)}`} style={{ width: `${(a[p.key].total / total) * 100}%`, background: p.color }} />
            ))}
          </div>
          <div className="mt-3 space-y-2">
            {PARTS.map((p) => (
              <div key={p.key} className="flex items-start gap-2.5">
                <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between text-[12px] font-semibold"><span>{p.label}</span><span className="font-mono">{a ? formatBytes(a[p.key].total) : '—'}</span></div>
                  {a && <div className="text-[11px] text-white/45 leading-snug">{p.hint(a)}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between gap-4 border-t border-white/10 pt-4">
          <div>
            <div className="text-[13px] font-bold">Depolama sınırı koy</div>
            <div className="text-[11px] text-white/45">Sınır aşılınca en eski klipler silinir; favoriler ve albümdekiler korunur.</div>
          </div>
          <select value={LIMITS.some(([v]) => v === limit) ? limit : 'custom'} onChange={(e) => e.target.value !== 'custom' && changeLimit(e.target.value)} className="h-9 rounded-md bg-white/10 px-3 text-[12px] outline-none">
            {LIMITS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            {!LIMITS.some(([v]) => v === limit) && <option value="custom">{limit} GB (özel)</option>}
          </select>
        </div>

        <div className="mt-4 border-t border-white/10 pt-4">
          <div className="text-[13px] font-bold flex items-center gap-2"><Minimize2 className="w-4 h-4 text-[#c6f432]" /> Videoları sıkıştır (kalite korunur)</div>
          <div className="text-[11px] text-white/45">Klipler sabit kalite modunda AV1/HEVC ile yeniden kodlanır; görüntü aynı kalır, dosyalar genelde %40–70 küçülür. Zaten verimli olan ya da %15'ten az kazandıracak dosyalara dokunulmaz; yeni dosya doğrulanmadan eskisi değiştirilmez. Oyun açıkken bekler.</div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-[12px] text-white/60">
              {running && prog ? (
                <>{prog.paused ? 'Oyun açık, bekliyor… ' : ''}{prog.done}/{prog.total} · <b className="text-white">{formatBytes(prog.saved)}</b> kazanıldı{prog.current ? <span className="text-white/40"> · {prog.current}</span> : null}</>
              ) : prog && !prog.running && prog.total ? (
                <>Bitti: <b className="text-white">{formatBytes(prog.saved)}</b> kazanıldı.</>
              ) : cinfo ? (
                cinfo.count ? <>{cinfo.count} video · {formatBytes(cinfo.bytes)} incelenecek</> : 'Sıkıştırılacak video yok.'
              ) : '…'}
            </span>
            {running ? (
              <button onClick={() => desktop.compressStop()} className="h-9 px-4 rounded-md bg-white/10 text-[12px] font-semibold flex items-center gap-1.5"><Pause className="w-3.5 h-3.5" /> Durdur</button>
            ) : (
              <button disabled={!cinfo?.count} onClick={() => desktop.compressStart().then(() => setProg({ running: true, done: 0, total: cinfo.count, saved: 0 })).catch((e) => notify?.(String(e)))} className="h-9 px-4 rounded-md bg-[#c6f432] text-black text-[12px] font-bold disabled:opacity-40 flex items-center gap-1.5"><Minimize2 className="w-3.5 h-3.5" /> Sıkıştırmayı başlat</button>
            )}
          </div>
          {running && prog?.total > 0 && (
            <div className="mt-2 h-1.5 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-[#c6f432] transition-all" style={{ width: `${(prog.done / prog.total) * 100}%` }} /></div>
          )}
        </div>

        <div className="mt-4 border-t border-white/10 pt-4">
          <div className="text-[13px] font-bold">Dosyaları temizle</div>
          <div className="text-[11px] text-white/45">Önizleme önbelleği (proxy, dalga formu, film şeridi), yarım kalan dışa aktarmalar ve geçici dosyalar silinir; gerektiğinde yeniden oluşturulur. Kliplere dokunulmaz.</div>
          <label className="mt-2 flex items-center gap-2 text-[12px] text-white/80 cursor-pointer">
            <input type="checkbox" checked={drafts} onChange={(e) => setDrafts(e.target.checked)} className="accent-[#c6f432]" />
            Kaydedilmemiş düzenlemeleri de sil (taslaklar + editöre içe aktarılan medya{a ? ` · ${formatBytes(a.purgeableDrafts)}` : ''})
          </label>
          <div className="mt-3 flex items-center justify-between">
            <span className="text-[12px] text-white/60">Bu işlem <b className="text-white">{formatBytes(purgeable)}</b> boşaltacak.</span>
            {!confirm ? (
              <button disabled={!a || purgeable <= 0} onClick={() => setConfirm(true)} className="h-9 px-4 rounded-md bg-[#c6f432] text-black text-[12px] font-bold disabled:opacity-40 flex items-center gap-1.5"><Trash2 className="w-3.5 h-3.5" /> Dosyaları temizle</button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-amber-300">{drafts ? 'Taslaklar geri alınamaz.' : 'Emin misin?'}</span>
                <button onClick={() => setConfirm(false)} className="h-9 px-3 rounded-md bg-white/10 text-[12px] font-semibold">Vazgeç</button>
                <button disabled={busy} onClick={purge} className="h-9 px-4 rounded-md bg-red-600 text-white text-[12px] font-bold flex items-center gap-1.5">
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Evet, temizle
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
