// FAZ D: VFX paneli — öne çıkanlar, kategoriler, arama, favoriler, son kullanılanlar,
// hazır kombinasyonlar ve fareyle üzerine gelince geçici önizleme.
import React, { useMemo, useState } from 'react';
import { Search, Star, Trash2, Layers, Crosshair } from 'lucide-react';
import { Tile, Empty, Segmented } from './ui';
import { EFFECTS, EFFECT_MAP, EFFECT_CATEGORIES, FEATURED_EFFECTS } from './engine/effects';
import { FILTERS } from './engine/filters';
import { IN_ANIMS, OUT_ANIMS, LOOP_ANIMS } from './engine/animations';
import { VFX_PRESETS } from './engine/vfxPresets';
import { thumb } from './engine/thumbs';

const drag = (payload) => (e) => {
  e.dataTransfer.setData('application/x-axt', JSON.stringify(payload));
  e.dataTransfer.effectAllowed = 'copy';
};

const LS_FAV = 'axt.vfx.favs';
const LS_RECENT = 'axt.vfx.recent';
const readLs = (k) => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { return []; } };
const writeLs = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* depolama yok */ } };

function Hover({ children, onEnter, onLeave }) {
  return <div onMouseEnter={onEnter} onMouseLeave={onLeave} className="relative group/vfx min-w-0 flex flex-col">{children}</div>;
}

export default function VfxPanel({ ctx, AnimTile }) {
  const [tab, setTab] = useState('effects');
  const [cat, setCat] = useState('all');
  const [q, setQ] = useState('');
  const [animSlot, setAnimSlot] = useState('in');
  const [favs, setFavs] = useState(() => readLs(LS_FAV));
  const [recent, setRecent] = useState(() => readLs(LS_RECENT));
  const sel = ctx.selectedItem && ctx.selectedItem.type !== 'audio' && ctx.selectedItem.type !== 'adjustment' ? ctx.selectedItem : null;
  const [mode, setMode] = useState('layer'); // layer | item
  const toItem = mode === 'item' && !!sel;

  const remember = (id) => {
    const next = [id, ...recent.filter((x) => x !== id)].slice(0, 8);
    setRecent(next);
    writeLs(LS_RECENT, next);
  };
  const toggleFav = (id) => {
    const next = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id];
    setFavs(next);
    writeLs(LS_FAV, next);
  };
  const apply = (what) => {
    ctx.setVfxPreview(null);
    if (what.effect) remember(what.effect);
    if (toItem) ctx.applyVfxTo(sel.id, what);
    else ctx.addAdjustment(what);
  };
  const preview = (what) => () => ctx.setVfxPreview({ target: toItem ? sel.id : null, ...what });
  const unpreview = () => ctx.setVfxPreview(null);

  const filtered = useMemo(() => {
    const term = q.trim().toLocaleLowerCase('tr');
    return EFFECTS.filter((e) => (cat === 'all' || (cat === 'fav' ? favs.includes(e.id) : e.cat === cat)) && (!term || e.name.toLocaleLowerCase('tr').includes(term) || e.id.toLowerCase().includes(term)));
  }, [q, cat, favs]);

  const effectTile = (e, small) => (
    <Hover key={e.id} onEnter={preview({ effect: e.id })} onLeave={unpreview}>
      <Tile label={e.name} image={thumb('effect', e.id)} badge={!small && e.isNew ? 'YENİ' : null} onClick={() => apply({ effect: e.id })} draggable onDragStart={drag({ kind: 'effect', id: e.id })} />
      <button
        title={favs.includes(e.id) ? 'Favorilerden çıkar' : 'Favorilere ekle'}
        onClick={() => toggleFav(e.id)}
        className={`absolute top-1 right-1 w-5 h-5 rounded-full bg-black/60 flex items-center justify-center ${favs.includes(e.id) ? 'text-brand-400' : 'text-white/70 opacity-0 group-hover/vfx:opacity-100'}`}
      ><Star className="w-3 h-3" fill={favs.includes(e.id) ? 'currentColor' : 'none'} /></button>
    </Hover>
  );

  const userPresets = ctx.library.vfxPresets || [];
  const cats = favs.length ? [EFFECT_CATEGORIES[0], ['fav', '★ Favoriler'], ...EFFECT_CATEGORIES.slice(1)] : EFFECT_CATEGORIES;
  const animList = animSlot === 'in' ? IN_ANIMS : animSlot === 'out' ? OUT_ANIMS : LOOP_ANIMS;

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="px-3 space-y-2">
        {sel && (
          <Segmented value={toItem ? 'item' : 'layer'} onChange={setMode}
            options={[['layer', <span key="l" className="inline-flex items-center gap-1"><Layers className="w-3 h-3" /> Yeni katman</span>], ['item', <span key="i" className="inline-flex items-center gap-1 truncate"><Crosshair className="w-3 h-3" /> Seçili öğe</span>]]} />
        )}
        {!toItem && (
          <button onClick={() => ctx.addAdjustment({})} draggable onDragStart={drag({ kind: 'vfx' })} className="w-full h-8 rounded-md bg-white/10 hover:bg-white/15 text-[12px] font-bold">Boş VFX katmanı</button>
        )}
        <div className="grid grid-cols-4 border-b border-white/10">
          {[['effects', 'Efektler'], ['presets', 'Hazır'], ['filters', 'Filtreler'], ['anims', 'Animasyon']].map(([id, l]) => (
            <button key={id} onClick={() => setTab(id)} className={`h-8 text-[12px] font-semibold border-b-2 ${tab === id ? 'text-white border-white' : 'text-white/50 border-transparent'}`}>{l}</button>
          ))}
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        <div className="text-[10px] text-white/50">
          {toItem ? `Tıkla: "${sel.name}" öğesine uygular` : 'Tıkla: oynatma kafasına VFX katmanı ekler · Sürükle: bir öğenin üzerine bırak'} · Üzerine gel: önizle
        </div>

        {tab === 'effects' && (
          <>
            <div>
              <div className="text-[11px] font-bold text-white/70 mb-2">Öne çıkanlar</div>
              <div className="grid grid-cols-3 gap-2">{FEATURED_EFFECTS.map((id) => EFFECT_MAP[id]).filter(Boolean).map((e) => effectTile(e, true))}</div>
            </div>
            {recent.length > 0 && !q && cat === 'all' && (
              <div>
                <div className="text-[11px] font-bold text-white/70 mb-2">Son kullanılanlar</div>
                <div className="grid grid-cols-3 gap-2">{recent.map((id) => EFFECT_MAP[id]).filter(Boolean).slice(0, 6).map((e) => effectTile(e, true))}</div>
              </div>
            )}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-white/50 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="Efekt ara"
                className="w-full h-8 rounded-md bg-black/40 border border-white/10 pl-8 pr-2 text-[12px] text-white outline-none focus:border-white/30" />
            </div>
            <div className="flex flex-wrap gap-1">
              {cats.map(([id, label]) => (
                <button key={id} onClick={() => setCat(id)} className={`h-6 px-2 rounded-full text-[11px] font-semibold ${cat === id ? 'bg-white text-black' : 'bg-white/[0.06] text-white/70 hover:text-white'}`}>{label}</button>
              ))}
            </div>
            {filtered.length === 0 && <Empty>Eşleşen efekt yok.</Empty>}
            <div className="grid grid-cols-3 gap-2">{filtered.map((e) => effectTile(e))}</div>
          </>
        )}

        {tab === 'presets' && (
          <>
            <div className="grid grid-cols-2 gap-2">
              {VFX_PRESETS.map((pr) => (
                <Hover key={pr.id} onEnter={preview({ preset: pr })} onLeave={unpreview}>
                  <button onClick={() => apply({ preset: pr })} draggable onDragStart={drag({ kind: 'preset', preset: pr })}
                    className="w-full h-16 rounded-md bg-gradient-to-br from-white/[0.08] to-white/[0.02] ring-1 ring-white/10 hover:ring-white/40 p-2 text-left">
                    <div className="text-[12px] font-bold truncate">{pr.name}</div>
                    <div className="text-[10px] text-white/50 truncate">{pr.effects.map((e) => EFFECT_MAP[e[0]]?.name).filter(Boolean).join(' + ')}{pr.text ? ' + yazı' : ''}</div>
                  </button>
                </Hover>
              ))}
            </div>
            <div>
              <div className="text-[11px] font-bold text-white/70 mb-2">Kombinasyonlarım</div>
              {userPresets.length === 0 && <Empty>Bir VFX katmanını sağ panelde ayarlayıp “Kombinasyon olarak kaydet” ile buraya ekle.</Empty>}
              <div className="grid grid-cols-2 gap-2">
                {userPresets.map((pr) => (
                  <Hover key={pr.id} onEnter={preview({ preset: pr })} onLeave={unpreview}>
                    <button onClick={() => apply({ preset: pr })} className="w-full h-14 rounded-md bg-white/[0.05] ring-1 ring-white/10 hover:ring-white/40 p-2 text-left">
                      <div className="text-[12px] font-bold truncate pr-5">{pr.name}</div>
                      <div className="text-[10px] text-white/50 truncate">{pr.effects.length} efekt</div>
                    </button>
                    <button title="Sil" onClick={() => ctx.deleteVfxPreset(pr.id)} className="absolute top-1.5 right-1.5 text-white/50 hover:text-red-400 opacity-0 group-hover/vfx:opacity-100"><Trash2 className="w-3.5 h-3.5" /></button>
                  </Hover>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === 'filters' && (
          <div className="grid grid-cols-3 gap-2">
            {FILTERS.filter((f) => f.id !== 'normal').map((f) => (
              <Hover key={f.id} onEnter={preview({ filter: f.id })} onLeave={unpreview}>
                <Tile label={f.name} image={thumb('filter', f.id)} onClick={() => apply({ filter: f.id })} draggable onDragStart={drag({ kind: 'filter', id: f.id })} />
              </Hover>
            ))}
          </div>
        )}

        {tab === 'anims' && (
          <>
            <div className="grid grid-cols-3 border-b border-white/10">
              {[['in', 'Giriş'], ['out', 'Çıkış'], ['loop', 'Döngü']].map(([id, l]) => (
                <button key={id} onClick={() => setAnimSlot(id)} className={`h-7 text-[11px] font-semibold border-b-2 ${animSlot === id ? 'text-white border-white' : 'text-white/50 border-transparent'}`}>{l}</button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {animList.map((a) => (
                <AnimTile key={`${animSlot}-${a.id}`} anim={{ ...a, slot: animSlot }} slot={animSlot}
                  onClick={() => apply({ anim: { slot: animSlot, type: a.id } })} draggable onDragStart={drag({ kind: 'anim', slot: animSlot, id: a.id })} />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
