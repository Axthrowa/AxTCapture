// FAZ M4 · Son Silinenler: elle silinen klipler N gün burada bekler; geri yükle ya da kalıcı sil.
import React, { useEffect, useState } from 'react';
import { RotateCcw, Trash2, Film, Image as ImageIcon, Check } from 'lucide-react';
import { desktop, fileUrl, formatBytes, formatClock } from '../lib/desktop';

function left(deletedAt, days) {
  const end = Date.parse(deletedAt) + days * 86400000;
  const ms = end - Date.now();
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return 'bugün silinecek';
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  return d > 0 ? `${d} gün ${h} sa kaldı` : `${Math.max(1, h)} sa kaldı`;
}

export default function TrashGrid({ days = 3, notify, onChanged, onCount }) {
  const [list, setList] = useState(null);
  const [picked, setPicked] = useState([]);
  const [confirm, setConfirm] = useState(false);
  const load = () => desktop.trashList().then((l) => {
    const items = Array.isArray(l) ? l : [];
    setList(items);
    onCount?.(items.length);
    setPicked((p) => p.filter((id) => items.some((e) => e.clip.id === id)));
  }).catch(() => setList([]));
  useEffect(() => {
    load();
  }, []);

  if (list === null) return <div className="py-24 text-center text-white/40 text-sm">Yükleniyor…</div>;
  if (!days) return <div className="py-24 text-center text-white/40 text-sm">Son Silinenler kapalı: silinen klipler hemen kaldırılıyor. Ayarlar → Depolama ve yedek → Son Silinenler'den açabilirsin.</div>;
  if (!list.length) return <div className="py-24 text-center text-white/40 text-sm">Son silinen klip yok. Sildiğin klipler {days} gün burada bekler ve geri yüklenebilir.</div>;

  const ids = picked.length ? picked : list.map((e) => e.clip.id);
  const total = list.filter((e) => ids.includes(e.clip.id)).reduce((s, e) => s + (e.bytes || 0), 0);
  const restore = async () => {
    try {
      const back = await desktop.trashRestore(ids);
      notify?.(`${back.length} klip geri yüklendi (favorilere eklendi)`);
      await load();
      onChanged?.();
    } catch (e) {
      notify?.(String(e));
    }
  };
  const purge = async () => {
    try {
      const freed = await desktop.trashPurge(picked.length ? picked : []);
      notify?.(`Kalıcı silindi · ${formatBytes(freed)} boşaldı`);
      setConfirm(false);
      await load();
    } catch (e) {
      notify?.(String(e));
    }
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-white/[0.03] px-4 py-2.5 text-[12px] text-white/60">
        <span className="flex-1">Silinen klipler {days} gün sonra kalıcı silinir. Burada bekleyenler depolama sınırına sayılmaz. Geri yüklenen klip favorilere eklenir.</span>
        <button onClick={restore} className="flex h-8 items-center gap-1.5 rounded-lg bg-brand-400 px-3 font-bold text-black">
          <RotateCcw className="h-3.5 w-3.5" /> {picked.length ? `${picked.length} klibi geri yükle` : 'Tümünü geri yükle'}
        </button>
        {!confirm ? (
          <button onClick={() => setConfirm(true)} className="flex h-8 items-center gap-1.5 rounded-lg bg-white/10 px-3 font-semibold text-white hover:bg-red-500/30">
            <Trash2 className="h-3.5 w-3.5" /> {picked.length ? 'Seçilenleri kalıcı sil' : 'Tümünü kalıcı sil'}
          </button>
        ) : (
          <span className="flex items-center gap-2">
            <span className="text-amber-300">{formatBytes(total)} kalıcı silinsin mi?</span>
            <button onClick={purge} className="h-8 rounded-lg bg-red-500 px-3 font-bold text-white">Sil</button>
            <button onClick={() => setConfirm(false)} className="h-8 rounded-lg bg-white/10 px-3">Vazgeç</button>
          </span>
        )}
      </div>
      <div className="grid gap-x-4 gap-y-5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
        {list.map((e) => {
          const c = e.clip;
          const on = picked.includes(c.id);
          const shot = c.kind === 'screenshot';
          const img = shot ? fileUrl(e.file) : e.thumb ? fileUrl(e.thumb) : '';
          return (
            <button key={c.id} onClick={() => setPicked((p) => (on ? p.filter((x) => x !== c.id) : [...p, c.id]))} className="group text-left">
              <div className={`relative aspect-video overflow-hidden rounded-xl bg-white/5 ring-2 ${on ? 'ring-brand-400' : 'ring-transparent group-hover:ring-white/20'}`}>
                {img ? <img src={img} alt="" className="absolute inset-0 h-full w-full object-cover opacity-60 grayscale-[40%]" loading="lazy" /> : (
                  <div className="absolute inset-0 flex items-center justify-center text-white/25">{shot ? <ImageIcon className="h-8 w-8" /> : <Film className="h-8 w-8" />}</div>
                )}
                <span className="absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-white/80">{left(e.deletedAt, days)}</span>
                {c.durationSecs > 0 && <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white">{formatClock(c.durationSecs)}</span>}
                {on && <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-brand-400 text-black"><Check className="h-3 w-3" /></span>}
              </div>
              <div className="px-0.5 pt-2">
                <p className="truncate text-[13px] font-semibold text-white/80">{c.title}</p>
                <p className="text-[11px] text-white/40">{c.game} · {formatBytes(e.bytes || 0)}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
