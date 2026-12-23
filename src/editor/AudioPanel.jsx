// FAZ F: Ses paneli — Soundbytes · Müzik · İçe aktarılan · Klasörlerim
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Star, Play, Pause, Plus, Loader2 } from 'lucide-react';
import { Empty } from './ui';
import { editorApi, isDesktop } from './api';
import { KeyBox, KEY_FIELD } from './ElementsPanel';
import {
  SFX_LIST, SFX_CATEGORIES, MUSIC_LIST, MUSIC_GENRES, sfxPeaks, previewSfx, previewMusic, playUrl, stopPreview,
} from './engine/sfx';

const drag = (payload) => (e) => {
  e.dataTransfer.setData('application/x-axt', JSON.stringify(payload));
  e.dataTransfer.effectAllowed = 'copy';
};
const fmt = (d) => {
  const s = Math.max(0, Math.round(d || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const LS_FAV = 'axt.audio.favs';
const readFavs = () => { try { return JSON.parse(localStorage.getItem(LS_FAV) || '[]'); } catch (e) { return []; } };

function MiniWave({ id }) {
  const ref = useRef(null);
  useEffect(() => {
    let alive = true;
    sfxPeaks(id, 40).then((p) => {
      const c = ref.current;
      if (!alive || !c) return;
      const x = c.getContext('2d');
      x.clearRect(0, 0, c.width, c.height);
      x.fillStyle = 'rgba(198,244,50,0.75)';
      const bw = c.width / p.length;
      p.forEach((v, i) => { const h = Math.max(1, v * c.height); x.fillRect(i * bw, (c.height - h) / 2, Math.max(1, bw - 1), h); });
    }).catch(() => {});
    return () => { alive = false; };
  }, [id]);
  return <canvas ref={ref} width={160} height={12} className="block w-full h-2.5 mt-0.5 opacity-70" />;
}

function Row({ title, sub, duration, playing, onPlay, onAdd, dragPayload, wave, fav, onFav, busy }) {
  return (
    <div draggable={!!dragPayload} onDragStart={dragPayload ? drag(dragPayload) : undefined} className="group flex items-center gap-1.5 h-11 px-1 rounded-md hover:bg-white/5 cursor-grab">
      <button aria-label={playing ? 'Duraklat' : 'Dinle'} onClick={onPlay} className="w-8 h-8 shrink-0 rounded-md bg-gradient-to-br from-white/15 to-white/5 flex items-center justify-center text-white">
        {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
      </button>
      <div className="flex-1 min-w-0">
        <div className="text-[12px] font-semibold truncate">{title}</div>
        {sub && <div className="text-[10px] text-white/50 truncate">{sub}</div>}
        {!sub && wave}
      </div>
      <span className="text-[10px] text-white/50 font-mono w-8 text-right">{fmt(duration)}</span>
      {onFav && (
        <button onClick={onFav} title={fav ? 'Favorilerden çıkar' : 'Favorilere ekle'} className={`w-5 h-5 flex items-center justify-center ${fav ? 'text-brand-400' : 'text-white/50 opacity-0 group-hover:opacity-100'}`}>
          <Star className="w-3 h-3" fill={fav ? 'currentColor' : 'none'} />
        </button>
      )}
      <button onClick={onAdd} disabled={busy} title="Zaman çizelgesine ekle" className="w-6 h-6 rounded bg-white/10 hover:bg-brand-400 hover:text-black opacity-0 group-hover:opacity-100 flex items-center justify-center disabled:opacity-100">
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
      </button>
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

function SearchBox({ value, onChange, onSubmit, placeholder }) {
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit?.(); }} className="relative">
      <Search className="w-3.5 h-3.5 text-white/50 absolute left-2.5 top-1/2 -translate-y-1/2" />
      <input value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder={placeholder}
        className="w-full h-8 rounded-md bg-black/40 border border-white/10 pl-8 pr-2 text-[12px] text-white outline-none focus:border-white/30" />
    </form>
  );
}

// Freesound CC0 araması (ses efekti ya da müzik)
function FreesoundList({ ctx, kind, query, playing, setPlaying }) {
  const key = ctx.library[KEY_FIELD.freesound];
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [fetching, setFetching] = useState(null);
  const req = useRef(0);
  const run = async (p = 1) => {
    if (!key) return;
    const id = ++req.current;
    setBusy(true);
    setError('');
    try {
      const list = await editorApi.assetSearch({ provider: 'freesound', kind, query, key, page: p });
      if (id !== req.current) return;
      setResults((prev) => (p > 1 ? [...prev, ...list] : list));
      setPage(p);
    } catch (e) {
      if (id === req.current) setError(String(e.message || e));
    } finally {
      if (id === req.current) setBusy(false);
    }
  };
  useEffect(() => { run(1); /* eslint-disable-next-line */ }, [key, query, kind]);
  const add = async (a) => {
    setFetching(a.id);
    try {
      const path = await editorApi.assetFetch({ url: a.url, folder: kind === 'music' ? 'music' : 'sfx', name: `freesound-${a.id}`, license: a.license, author: a.author, source: a.source });
      await ctx.addPath(path, { category: kind === 'music' ? 'music' : 'sound' });
    } catch (e) { ctx.notify(String(e.message || e)); } finally { setFetching(null); }
  };
  if (!isDesktop()) return <Empty>Çevrimiçi arama masaüstü uygulamasında çalışır.</Empty>;
  if (!key) return <KeyBox provider="freesound" ctx={ctx} />;
  return (
    <div>
      {error && <div className="text-[11px] text-red-300 mb-2">{error}{/anahtar/i.test(error) && <button className="ml-1 underline" onClick={() => ctx.updateLibrary({ [KEY_FIELD.freesound]: '' })}>anahtarı değiştir</button>}</div>}
      {results.map((a) => (
        <Row key={a.id} title={a.title} sub={`${a.author} · ${a.license}`} duration={a.duration} playing={playing === `fs:${a.id}`} busy={fetching === a.id}
          onPlay={() => {
            if (playing === `fs:${a.id}`) { stopPreview(); setPlaying(null); return; }
            setPlaying(`fs:${a.id}`);
            const el = playUrl(a.url);
            el.onended = () => setPlaying((p) => (p === `fs:${a.id}` ? null : p));
          }}
          onAdd={() => add(a)} />
      ))}
      {busy && <div className="flex justify-center py-2"><Loader2 className="w-4 h-4 animate-spin text-white/50" /></div>}
      {!busy && results.length > 0 && <button onClick={() => run(page + 1)} className="w-full h-8 mt-1 rounded-md bg-white/[0.06] hover:bg-white/10 text-[11px] font-semibold">Daha fazla</button>}
      {!busy && !error && results.length === 0 && <Empty>Sonuç yok.</Empty>}
      <div className="text-[10px] text-white/50 text-center pt-2">Freesound · yalnızca CC0 (kamu malı) sesler · eklenen ses yerele indirilir</div>
    </div>
  );
}

const MUSIC_QUERY = { all: 'music loop', phonk: 'phonk', hype: 'trap beat', lofi: 'lofi', cinematic: 'cinematic', funny: 'funny music' };

export default function AudioPanel({ ctx, Legacy }) {
  const [tab, setTab] = useState('sfx');
  const [src, setSrc] = useState('builtin');
  const [cat, setCat] = useState('all');
  const [genre, setGenre] = useState('all');
  const [q, setQ] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [playing, setPlaying] = useState(null);
  const [favs, setFavs] = useState(readFavs);
  useEffect(() => () => stopPreview(), []);
  useEffect(() => { stopPreview(); setPlaying(null); }, [tab, src]);

  const toggleFav = (id) => {
    const next = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id];
    setFavs(next);
    try { localStorage.setItem(LS_FAV, JSON.stringify(next)); } catch (e) { /* depolama yok */ }
  };
  const play = async (id, fn) => {
    if (playing === id) { stopPreview(); setPlaying(null); return; }
    setPlaying(id);
    const a = await fn();
    if (a) a.onended = () => setPlaying((p) => (p === id ? null : p));
  };
  const term = q.trim().toLocaleLowerCase('tr');
  const sfx = useMemo(() => SFX_LIST.filter((s) => (cat === 'all' || (cat === 'fav' ? favs.includes(s.id) : s.cat === cat)) && (!term || s.name.toLocaleLowerCase('tr').includes(term) || s.id.toLowerCase().includes(term))), [cat, favs, term]);
  const music = useMemo(() => MUSIC_LIST.filter((m) => (genre === 'all' || m.genre === genre) && (!term || m.name.toLocaleLowerCase('tr').includes(term))), [genre, term]);
  const sfxCats = favs.some((f) => !f.startsWith('music:')) ? [SFX_CATEGORIES[0], ['fav', '★ Favoriler'], ...SFX_CATEGORIES.slice(1)] : SFX_CATEGORIES;

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="px-3 grid grid-cols-4 border-b border-white/10">
        {[['sfx', 'Soundbytes'], ['music', 'Müzik'], ['imported', 'İçe akt.'], ['folders', 'Klasörler']].map(([id, l]) => (
          <button key={id} onClick={() => setTab(id)} className={`h-8 text-[11px] font-semibold border-b-2 ${tab === id ? 'text-white border-white' : 'text-white/50 border-transparent'}`}>{l}</button>
        ))}
      </div>
      {(tab === 'sfx' || tab === 'music') && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
          <Chips value={src} options={[['builtin', tab === 'sfx' ? 'Dahili sesler' : 'Dahili müzik'], ['freesound', 'Freesound (CC0)']]} onChange={setSrc} />
          <SearchBox value={q} onChange={setQ} onSubmit={() => setSubmitted(q)} placeholder={tab === 'sfx' ? 'Ses ara (ör. whoosh, ding)' : 'Müzik ara'} />
          {tab === 'sfx' && src === 'builtin' && (
            <>
              <Chips value={cat} options={sfxCats} onChange={setCat} />
              {sfx.length === 0 && <Empty>Eşleşen ses yok.</Empty>}
              {sfx.map((s) => (
                <Row key={s.id} title={s.name} duration={s.duration} playing={playing === s.id} wave={<MiniWave id={s.id} />}
                  fav={favs.includes(s.id)} onFav={() => toggleFav(s.id)}
                  onPlay={() => play(s.id, () => previewSfx(s.id))} onAdd={() => ctx.addSfx(s.id)} dragPayload={{ kind: 'sfx', id: s.id }} />
              ))}
            </>
          )}
          {tab === 'music' && src === 'builtin' && (
            <>
              <Chips value={genre} options={MUSIC_GENRES} onChange={setGenre} />
              <div className="text-[10px] text-white/50">Uygulamanın kendi ürettiği döngüler: telifsiz, vuruşlar hazır işaretli (mıknatıs ve “vuruşlara göre kes” için).</div>
              {music.length === 0 && <Empty>Eşleşen müzik yok.</Empty>}
              {music.map((m) => (
                <Row key={m.id} title={m.name} sub={`${MUSIC_GENRES.find((g) => g[0] === m.genre)?.[1]} · ${m.bpm} BPM`} duration={m.duration} playing={playing === `music:${m.id}`}
                  wave={<MiniWave id={`music:${m.id}`} />} fav={favs.includes(`music:${m.id}`)} onFav={() => toggleFav(`music:${m.id}`)}
                  onPlay={() => play(`music:${m.id}`, () => previewMusic(m.id))} onAdd={() => ctx.addMusic(m.id)} dragPayload={{ kind: 'music', id: m.id }} />
              ))}
            </>
          )}
          {src === 'freesound' && (
            <>
              {tab === 'music' && <Chips value={genre} options={MUSIC_GENRES} onChange={(g) => { setGenre(g); setSubmitted(''); setQ(''); }} />}
              <FreesoundList ctx={ctx} kind={tab === 'music' ? 'music' : 'sfx'} query={submitted || (tab === 'music' ? MUSIC_QUERY[genre] : '')} playing={playing} setPlaying={setPlaying} />
            </>
          )}
        </div>
      )}
      {tab === 'imported' && <Legacy key="imp" ctx={ctx} initialCat="mine" hideBuiltin />}
      {tab === 'folders' && <Legacy key="fold" ctx={ctx} hideBuiltin />}
    </div>
  );
}
