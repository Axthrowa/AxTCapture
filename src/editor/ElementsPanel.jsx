// FAZ C: Öğeler paneli — Yeşil ekran, Şekiller, GIF'ler, Sticker'lar, Paketler.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Upload, FolderPlus, Loader2, Download, Trash2, KeyRound, Package, Check } from 'lucide-react';
import { Tile, Empty } from './ui';
import { editorApi, onAssetProgress, isDesktop } from './api';
import { rasterShape, defaultShape } from './engine/text';
import { SHAPE_GROUPS, STICKER_GROUPS, FX_SHAPES, isFxShape, fxDuration } from './engine/shapes';

const drag = (payload) => (e) => {
  e.dataTransfer.setData('application/x-axt', JSON.stringify(payload));
  e.dataTransfer.effectAllowed = 'copy';
};

// Katalog anahtarından küçük resim (şekil, sticker, efekt)
const thumbCache = new Map();
export function elementThumb(key) {
  if (thumbCache.has(key)) return thumbCache.get(key);
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 108;
  const x = c.getContext('2d');
  x.fillStyle = '#0b0b0d';
  x.fillRect(0, 0, 192, 108);
  const s = defaultShape(key);
  const unit = Math.min(160 / Math.max(1, s.w), 90 / Math.max(1, s.h), 0.3);
  const d = isFxShape(s.kind) ? fxDuration(s.kind) : 1;
  const r = rasterShape(s, { unit, k: 1, local: d * (s.kind === 'fx_killbanner' ? 0.5 : 0.3), duration: d });
  x.drawImage(r.canvas, (192 - r.canvas.width) / 2, (108 - r.canvas.height) / 2);
  const url = c.toDataURL();
  thumbCache.set(key, url);
  return url;
}

function Header({ title, children }) {
  return (
    <div className="flex items-center justify-between mb-2">
      <div className="text-[11px] font-bold text-white/70">{title}</div>
      <div className="flex gap-2">{children}</div>
    </div>
  );
}

function Chips({ value, options, onChange }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map(([id, label]) => (
        <button key={id} onClick={() => onChange(id)} className={`h-6 px-2 rounded-full text-[11px] font-semibold ${value === id ? 'bg-white text-black' : 'bg-white/[0.06] text-white/70 hover:text-white'}`}>{label}</button>
      ))}
    </div>
  );
}

export const KEY_FIELD = { giphy: 'giphyKey', pixabay: 'pixabayKey', freesound: 'freesoundKey' };
const KEY_SITE = { giphy: 'developers.giphy.com', pixabay: 'pixabay.com/api/docs', freesound: 'freesound.org/apiv2/apply' };
const KEY_NAME = { giphy: 'GIPHY', pixabay: 'Pixabay', freesound: 'Freesound' };
export function KeyBox({ provider, ctx }) {
  const [v, setV] = useState('');
  const field = KEY_FIELD[provider];
  const site = KEY_SITE[provider];
  return (
    <div className="rounded-lg bg-white/[0.04] p-3 space-y-2">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white/80"><KeyRound className="w-3.5 h-3.5" /> {KEY_NAME[provider]} API anahtarı</div>
      <div className="text-[10px] text-white/45 leading-relaxed">Ücretsiz anahtarı <b className="text-white/70">{site}</b> adresinden alıp buraya yapıştır. Anahtar yalnızca bu bilgisayarda saklanır.</div>
      <div className="flex gap-1.5">
        <input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="Anahtar"
          className="flex-1 min-w-0 h-8 rounded-md bg-black/40 border border-white/10 px-2 text-[12px] text-white outline-none" />
        <button disabled={!v.trim()} onClick={() => ctx.updateLibrary({ [field]: v.trim() })} className="h-8 px-3 rounded-md bg-brand-400 text-black text-[11px] font-bold disabled:opacity-40">Kaydet</button>
      </div>
    </div>
  );
}

// GIPHY / Pixabay arama ızgarası. Seçilen öğe yerele indirilip zaman çizelgesine eklenir.
function RemoteGrid({ provider, kind, category, ctx, presets }) {
  const key = provider === 'giphy' ? ctx.library.giphyKey : ctx.library.pixabayKey;
  const [preset, setPreset] = useState(presets?.[0]?.[0] || '');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fetching, setFetching] = useState(null);
  const [page, setPage] = useState(1);
  const reqId = useRef(0);

  const run = async (q, p = 1) => {
    if (!key || !isDesktop()) return;
    const id = ++reqId.current;
    setBusy(true);
    setError('');
    try {
      const list = await editorApi.assetSearch({ provider, kind, query: q, key, page: p });
      if (id !== reqId.current) return;
      setResults((prev) => (p > 1 ? [...prev, ...list] : list));
      setPage(p);
    } catch (e) {
      if (id === reqId.current) setError(String(e.message || e));
    } finally {
      if (id === reqId.current) setBusy(false);
    }
  };
  const presetQuery = (id) => presets?.find((x) => x[0] === id)?.[2] ?? '';
  useEffect(() => { run(query || presetQuery(preset)); /* eslint-disable-next-line */ }, [key, preset]);

  const add = async (a) => {
    setFetching(a.id);
    try {
      const path = await editorApi.assetFetch({ url: a.url, folder: category, name: `${provider}-${a.id}`, license: a.license, author: a.author, source: a.source });
      await ctx.addPath(path, { category, top: true });
    } catch (e) {
      ctx.notify(String(e.message || e));
    } finally { setFetching(null); }
  };

  if (!isDesktop()) return <Empty>Çevrimiçi arama masaüstü uygulamasında çalışır.</Empty>;
  if (!key) return <KeyBox provider={provider} ctx={ctx} />;
  return (
    <div className="space-y-2">
      <form onSubmit={(e) => { e.preventDefault(); run(query || presetQuery(preset)); }} className="relative">
        <Search className="w-3.5 h-3.5 text-white/40 absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()}
          placeholder={provider === 'giphy' ? (kind === 'sticker' ? 'Sticker ara (ör. gg, wow)' : 'GIF ara (ör. victory, lol)') : 'Yeşil ekran ara (ör. explosion)'}
          className="w-full h-8 rounded-md bg-black/40 border border-white/10 pl-8 pr-2 text-[12px] text-white outline-none focus:border-white/30" />
      </form>
      {presets && <Chips value={preset} options={presets.map(([id, l]) => [id, l])} onChange={(id) => { setQuery(''); setPreset(id); }} />}
      {error && <div className="text-[11px] text-red-300">{error}{/anahtar/i.test(error) && <button className="ml-1 underline" onClick={() => ctx.updateLibrary({ [provider === 'giphy' ? 'giphyKey' : 'pixabayKey']: '' })}>anahtarı değiştir</button>}</div>}
      <div className="grid grid-cols-2 gap-2">
        {results.map((a) => (
          <RemoteTile key={`${a.id}-${a.url}`} a={a} busy={fetching === a.id} onClick={() => add(a)} checker={provider === 'giphy' && kind === 'sticker'} />
        ))}
      </div>
      {busy && <div className="flex justify-center py-2"><Loader2 className="w-4 h-4 animate-spin text-white/50" /></div>}
      {!busy && results.length > 0 && <button onClick={() => run(query || presetQuery(preset), page + 1)} className="w-full h-8 rounded-md bg-white/[0.06] hover:bg-white/10 text-[11px] font-semibold">Daha fazla</button>}
      {!busy && !error && results.length === 0 && <Empty>Sonuç yok.</Empty>}
      <div className="text-[10px] text-white/35 text-center pt-1">
        {provider === 'giphy' ? 'Powered by GIPHY' : 'Videolar Pixabay’den · Pixabay İçerik Lisansı'} · eklenen dosya yerele indirilir
      </div>
    </div>
  );
}

function RemoteTile({ a, busy, onClick, checker }) {
  const [hover, setHover] = useState(false);
  return (
    <button onClick={onClick} disabled={busy} title={a.title || a.id} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} className="group text-left min-w-0">
      <div className={`relative aspect-[16/9] rounded-md overflow-hidden ring-2 ring-transparent group-hover:ring-white/40 transition ${checker ? 'bg-[length:12px_12px] bg-[conic-gradient(#2a2a2e_25%,#1b1b1e_0_50%,#2a2a2e_0_75%,#1b1b1e_0)]' : 'bg-[#0d0d0f]'}`}>
        {hover && a.previewVideo
          ? <video src={a.previewVideo} autoPlay muted loop playsInline className="w-full h-full object-cover" />
          : <img src={a.preview} alt="" loading="lazy" draggable={false} className={`w-full h-full ${checker ? 'object-contain' : 'object-cover'}`} />}
        {a.duration > 0 && <span className="absolute bottom-1 right-1 px-1 rounded bg-black/70 text-[9px] font-mono text-white">{Math.round(a.duration)}sn</span>}
        {busy && <div className="absolute inset-0 bg-black/60 flex items-center justify-center"><Loader2 className="w-4 h-4 animate-spin" /></div>}
      </div>
      <div className="mt-1 text-[11px] text-white/70 truncate">{a.title || '—'}</div>
    </button>
  );
}

function KeyTiles({ list, ctx }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {list.map(([key, name]) => (
        <Tile key={key} label={name} image={elementThumb(key)} onClick={() => ctx.addShape(key)} draggable onDragStart={drag({ kind: 'shape', shape: key })} />
      ))}
    </div>
  );
}

const CHROMA_PRESETS = [
  ['popular', 'Popüler', 'green screen'],
  ['meme', 'Meme', 'green screen meme'],
  ['explosion', 'Patlama', 'green screen explosion'],
  ['reaction', 'Tepki', 'green screen reaction'],
  ['text', 'Yazı/Banner', 'green screen text'],
  ['transition', 'Geçiş', 'green screen transition'],
  ['game', 'Oyun', 'green screen game'],
];

const GIF_PRESETS = [['trending', 'Trend', ''], ['win', 'Zafer', 'victory'], ['fail', 'Başarısız', 'fail'], ['lol', 'Gülme', 'lol'], ['hype', 'Coşku', 'hype'], ['gaming', 'Oyun', 'gaming']];
const STICKER_PRESETS = [['trending', 'Trend', ''], ['gg', 'GG', 'gg'], ['wow', 'Vay', 'wow'], ['fire', 'Alev', 'fire'], ['arrow', 'Ok', 'arrow'], ['subscribe', 'Abone', 'subscribe']];

function ChromaTab({ ctx, FolderGrid }) {
  const [src, setSrc] = useState('own');
  const chroma = ctx.library.folders.filter((f) => f.category === 'chroma');
  return (
    <div className="space-y-3">
      <Chips value={src} options={[['own', 'Hazır efektler'], ['online', 'Çevrimiçi'], ['mine', 'Klasörlerim']]} onChange={setSrc} />
      {src === 'own' && (
        <>
          <div className="text-[10px] text-white/40">Şeffaf arka planla çizilir; anahtarlama gerekmez, her çözünürlükte keskin.</div>
          <KeyTiles list={FX_SHAPES} ctx={ctx} />
        </>
      )}
      {src === 'online' && <RemoteGrid provider="pixabay" kind="video" category="chroma" ctx={ctx} presets={CHROMA_PRESETS} />}
      {src === 'mine' && (
        <div>
          <Header title="Yeşil ekran klasörleri">
            <button title="Dosya ekle" onClick={() => ctx.importFiles('video', 'chroma')} className="text-white/50 hover:text-white"><Upload className="w-3.5 h-3.5" /></button>
            <button title="Klasör ekle" onClick={() => ctx.addFolder('chroma')} className="text-white/50 hover:text-white"><FolderPlus className="w-3.5 h-3.5" /></button>
          </Header>
          {chroma.length === 0 && <Empty>Yeşil ekran videolarının olduğu bir klasör ekle.</Empty>}
          {chroma.map((f) => <FolderGrid key={f.path} folder={f} ctx={ctx} />)}
        </div>
      )}
      <div className="text-[10px] text-white/40">Eklenen yeşil ekran videosunda anahtar rengi ilk kareden otomatik bulunur; siyah zeminli efektlerde siyah alan silinir.</div>
      <button onClick={() => ctx.setLeft('audio')} className="w-full h-9 rounded-md bg-white/10 hover:bg-white/15 text-[12px] font-semibold">Meme sesi mi arıyorsun?</button>
    </div>
  );
}

function ShapesTab({ ctx }) {
  return (
    <div className="space-y-4">
      {SHAPE_GROUPS.map(([id, title, list]) => (
        <div key={id}>
          <Header title={title} />
          <KeyTiles list={list} ctx={ctx} />
        </div>
      ))}
    </div>
  );
}

function GifsTab({ ctx, FolderGrid }) {
  const [src, setSrc] = useState('giphy');
  const gifs = ctx.library.folders.filter((f) => f.category === 'gif');
  return (
    <div className="space-y-3">
      <Chips value={src} options={[['giphy', 'GIPHY'], ['mine', 'Klasörlerim']]} onChange={setSrc} />
      {src === 'giphy' && <RemoteGrid provider="giphy" kind="gif" category="gif" ctx={ctx} presets={GIF_PRESETS} />}
      {src === 'mine' && (
        <div>
          <Header title="GIF klasörleri">
            <button title="Dosya ekle" onClick={() => ctx.importFiles('image', 'gif')} className="text-white/50 hover:text-white"><Upload className="w-3.5 h-3.5" /></button>
            <button title="Klasör ekle" onClick={() => ctx.addFolder('gif')} className="text-white/50 hover:text-white"><FolderPlus className="w-3.5 h-3.5" /></button>
          </Header>
          {gifs.length === 0 && <Empty>GIF / PNG / WebP klasörü ekle.</Empty>}
          {gifs.map((f) => <FolderGrid key={f.path} folder={f} ctx={ctx} />)}
        </div>
      )}
    </div>
  );
}

function StickersTab({ ctx }) {
  const [cat, setCat] = useState('game');
  const cats = [...STICKER_GROUPS.map(([id, title]) => [id, title]), ['giphy', 'GIPHY']];
  const group = STICKER_GROUPS.find(([id]) => id === cat);
  return (
    <div className="space-y-3">
      <Chips value={cat} options={cats} onChange={setCat} />
      {group && <KeyTiles list={group[2]} ctx={ctx} />}
      {cat === 'giphy' && <RemoteGrid provider="giphy" kind="sticker" category="sticker" ctx={ctx} presets={STICKER_PRESETS} />}
      {group && <div className="text-[10px] text-white/40">Sticker'lar vektörden çizilir; 4K dışa aktarmada da pikselleşmez. Yazı ve renkleri sağ panelden değiştirilebilir.</div>}
    </div>
  );
}

const fmtBytes = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round((b || 0) / 1e3)} KB`);
const safeName = (raw) => {
  let out = String(raw).replace(/[^\p{L}\p{N}\-_. ]/gu, '_');
  while (out.includes('..')) out = out.replace('..', '.');
  out = out.replace(/^[. ]+|[. ]+$/g, '');
  return (out || 'dosya').slice(0, 120);
};

function PacksTab({ ctx }) {
  const [url, setUrl] = useState(ctx.library.packManifest || '');
  const [remote, setRemote] = useState([]);
  const [installed, setInstalled] = useState({ packs: [], onlineBytes: 0 });
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(null);
  const refresh = () => editorApi.assetInstalled().then(setInstalled).catch(() => {});
  useEffect(() => { if (isDesktop()) refresh(); }, []);
  useEffect(() => onAssetProgress((p) => setProgress(p)), []);
  const load = async () => {
    setError('');
    ctx.updateLibrary({ packManifest: url.trim() });
    try { setRemote(await editorApi.assetManifest(url.trim())); } catch (e) { setError(String(e.message || e)); setRemote([]); }
  };
  const install = async (pack) => {
    setBusy(pack.id);
    setError('');
    try { await editorApi.assetInstall(pack); await refresh(); ctx.notify(`${pack.name} indirildi`); } catch (e) { setError(String(e.message || e)); } finally { setBusy(null); setProgress(null); }
  };
  const remove = async (id) => { await editorApi.assetRemove(id).catch((e) => setError(String(e))); refresh(); };
  const have = useMemo(() => new Set(installed.packs.map((p) => p.pack.id)), [installed]);
  const total = installed.packs.reduce((s, p) => s + p.size, 0) + (installed.onlineBytes || 0);
  if (!isDesktop()) return <Empty>Paketler masaüstü uygulamasında çalışır.</Empty>;
  return (
    <div className="space-y-3">
      <div className="text-[10px] text-white/45 leading-relaxed">Paket listesi (<code>packs.json</code>) adresini gir. Her pakette lisans ve yazar bilgisi bulunur, her dosyanın sha256 özeti olmalı; indirilen paketler çevrimdışı da çalışır.</div>
      <div className="flex gap-1.5">
        <input value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="https://…/packs.json"
          className="flex-1 min-w-0 h-8 rounded-md bg-black/40 border border-white/10 px-2 text-[12px] text-white outline-none" />
        <button onClick={load} disabled={!url.trim().startsWith('https://')} className="h-8 px-3 rounded-md bg-white/10 hover:bg-white/15 text-[11px] font-bold disabled:opacity-40">Getir</button>
      </div>
      {error && <div className="text-[11px] text-red-300">{error}</div>}
      {progress && busy && (
        <div className="space-y-1">
          <div className="text-[10px] text-white/50 truncate">{progress.label}</div>
          <div className="h-1 rounded bg-white/10 overflow-hidden"><div className="h-full bg-brand-400" style={{ width: `${Math.round((progress.value || 0) * 100)}%` }} /></div>
        </div>
      )}
      {remote.map((p) => (
        <div key={p.id} className="rounded-lg bg-white/[0.04] p-2.5 flex items-center gap-2">
          {p.thumbnail ? <img src={p.thumbnail} alt="" className="w-12 h-8 rounded object-cover" /> : <Package className="w-5 h-5 text-white/40" />}
          <div className="flex-1 min-w-0">
            <div className="text-[12px] font-semibold truncate">{p.name}</div>
            <div className="text-[10px] text-white/45 truncate">{p.files.length} dosya{p.size ? ` · ${fmtBytes(p.size)}` : ''} · {p.license || 'lisans belirtilmemiş'}{p.author ? ` · ${p.author}` : ''}</div>
          </div>
          {have.has(p.id)
            ? <span className="text-[10px] text-lime-300 flex items-center gap-1"><Check className="w-3 h-3" /> İndirildi</span>
            : <button onClick={() => install(p)} disabled={!!busy} className="h-7 px-2 rounded-md bg-brand-400 text-black text-[11px] font-bold flex items-center gap-1 disabled:opacity-40">{busy === p.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />} İndir</button>}
        </div>
      ))}
      <Header title={`İndirilenler · ${fmtBytes(total)}`} />
      {installed.packs.length === 0 && <Empty>Henüz indirilmiş paket yok.</Empty>}
      {installed.packs.map(({ pack, path, size }) => (
        <div key={pack.id} className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-[12px] font-semibold truncate">{pack.name} <span className="text-[10px] text-white/40 font-normal">· {fmtBytes(size)}</span></div>
            <button title="Kaldır" onClick={() => remove(pack.id)} className="text-white/40 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {pack.files.map((f) => (
              <button key={f.name} onClick={() => ctx.addPath(`${path}\\${safeName(f.name)}`, { category: pack.category === 'chroma' ? 'chroma' : pack.category, top: pack.category !== 'sfx' && pack.category !== 'music' })}
                className="h-8 px-2 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[11px] text-left truncate">{f.name}</button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

const TABS = [['chroma', 'Chroma'], ['shapes', 'Şekil'], ['gifs', 'GIF'], ['stickers', 'Sticker'], ['packs', 'Paket']];

export default function ElementsPanel({ ctx, FolderGrid }) {
  const [tab, setTab] = useState('chroma');
  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="px-3 pb-2 flex gap-1 overflow-x-auto border-b border-white/10">
        {TABS.map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`shrink-0 h-8 px-1.5 text-[12px] font-semibold border-b-2 ${tab === id ? 'text-white border-white' : 'text-white/50 border-transparent hover:text-white/80'}`}>{label}</button>
        ))}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3">
        {tab === 'chroma' && <ChromaTab ctx={ctx} FolderGrid={FolderGrid} />}
        {tab === 'shapes' && <ShapesTab ctx={ctx} />}
        {tab === 'gifs' && <GifsTab ctx={ctx} FolderGrid={FolderGrid} />}
        {tab === 'stickers' && <StickersTab ctx={ctx} />}
        {tab === 'packs' && <PacksTab ctx={ctx} />}
      </div>
    </div>
  );
}
