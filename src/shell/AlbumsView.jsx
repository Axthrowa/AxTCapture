// FAZ J: Albümler — kendi albümlerin (sıra, kapak, sürükle-bırak) ve otomatik albümler
// (oyuna, olaya, kişiye göre; otomatik klipler; bulunduğum klipler).
import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, FolderOutput, Sparkles, Star, X, Album, Gamepad2, Zap, Users, Bot, User, Check, GripVertical } from 'lucide-react';
import { desktop, formatClock, eventIcon } from '../lib/desktop';
import { Thumb } from './ClipLibrary';

const EVENT_NAMES = { ace: "Ace'ler", clutch: "Clutch'lar", kill: 'Kill', headshot: 'Headshot', '2k': '2K', '3k': '3K', '4k': '4K', assist: 'Asist', death: 'Ölüm', win: 'Galibiyet', goal: 'Gol', highlight: 'Olası anlar' };
const MANUAL = new Set(['manual', 'replay', 'clip', 'session', 'edit', 'trim', 'screenshot', 'import', 'obs', 'montage', '']);

function SideItem({ active, icon: Icon, cover, label, count, onClick, onDrop }) {
  const [over, setOver] = useState(false);
  return (
    <button
      onClick={onClick}
      onDragOver={onDrop ? (e) => { if (e.dataTransfer.types.includes('application/x-axt-clips')) { e.preventDefault(); setOver(true); } } : undefined}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop ? (e) => { e.preventDefault(); setOver(false); onDrop(JSON.parse(e.dataTransfer.getData('application/x-axt-clips') || '[]')); } : undefined}
      className={`w-full flex items-center gap-2.5 px-2 h-11 rounded-lg text-left transition ${active ? 'bg-white/10' : 'hover:bg-white/[0.05]'} ${over ? 'ring-2 ring-[#c6f432]' : ''}`}
    >
      <div className="relative w-12 h-7 rounded overflow-hidden bg-white/5 shrink-0 flex items-center justify-center">
        {cover ? <Thumb clip={cover} small /> : <Icon className="w-3.5 h-3.5 text-white/40" />}
      </div>
      <div className="flex-1 min-w-0 text-[12px] font-semibold truncate">{label}</div>
      <span className="text-[11px] text-white/40 tabular-nums">{count}</span>
    </button>
  );
}

function Group({ title, children }) {
  return (
    <div className="space-y-0.5">
      <div className="px-2 pt-3 pb-1 text-[10px] font-bold uppercase tracking-wide text-white/35">{title}</div>
      {children}
    </div>
  );
}

export default function AlbumsView({ clips, meNames = [], onOpen, onMontage, notify, onChanged }) {
  const [albums, setAlbums] = useState([]);
  const [sel, setSel] = useState(null); // { kind: 'album'|'game'|'event'|'person'|'auto'|'me', key }
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState(null);
  const [picker, setPicker] = useState(false);
  const [picked, setPicked] = useState([]);
  const [dragId, setDragId] = useState(null);

  const byId = useMemo(() => new Map(clips.map((c) => [c.id, c])), [clips]);
  const load = () => desktop.albums().then((a) => setAlbums(Array.isArray(a) ? a : [])).catch(() => setAlbums([]));
  useEffect(() => { load(); }, [clips.length]);
  const apply = async (promise, msg) => {
    try {
      const next = await promise;
      if (Array.isArray(next)) setAlbums(next);
      if (msg) notify?.(msg);
      onChanged?.();
    } catch (e) { notify?.(String(e.message || e)); }
  };

  // Otomatik albümler
  const auto = useMemo(() => {
    const games = new Map();
    const events = new Map();
    const people = new Map();
    const autos = [];
    const lowerMe = meNames.map((n) => n.toLowerCase());
    const mine = [];
    for (const c of clips) {
      if (c.game) games.set(c.game, [...(games.get(c.game) || []), c.id]);
      const ev = String(c.eventType || '').toLowerCase();
      if (EVENT_NAMES[ev]) events.set(ev, [...(events.get(ev) || []), c.id]);
      for (const p of c.people || []) people.set(p, [...(people.get(p) || []), c.id]);
      if (!MANUAL.has(ev)) autos.push(c.id);
      if ((c.people || []).some((n) => lowerMe.includes(String(n).toLowerCase()))) mine.push(c.id);
    }
    return { games, events, people, autos, mine };
  }, [clips, meNames]);

  const current = useMemo(() => {
    if (!sel) return null;
    if (sel.kind === 'album') {
      const a = albums.find((x) => x.name === sel.key);
      return a ? { title: a.name, ids: a.clipIds, album: a } : null;
    }
    if (sel.kind === 'game') return { title: sel.key, ids: auto.games.get(sel.key) || [] };
    if (sel.kind === 'event') return { title: EVENT_NAMES[sel.key] || sel.key, ids: auto.events.get(sel.key) || [] };
    if (sel.kind === 'person') return { title: sel.key, ids: auto.people.get(sel.key) || [] };
    if (sel.kind === 'auto') return { title: 'Otomatik klipler', ids: auto.autos };
    if (sel.kind === 'me') return { title: 'Bulunduğum klipler', ids: auto.mine };
    return null;
  }, [sel, albums, auto]);
  useEffect(() => { if (!sel && albums.length) setSel({ kind: 'album', key: albums[0].name }); }, [albums, sel]);

  const list = (current?.ids || []).map((id) => byId.get(id)).filter(Boolean);
  const isAlbum = sel?.kind === 'album' && current?.album;

  const create = () => {
    const n = newName.trim();
    if (!n) return;
    setNewName('');
    apply(desktop.albumCreate(n), `“${n}” albümü oluşturuldu`).then(() => setSel({ kind: 'album', key: n }));
  };
  const saveAuto = () => {
    // otomatik albümü kalıcı albüme çevir
    if (!current || !list.length) return;
    apply(desktop.albumAdd(current.title, list.map((c) => c.id)), `“${current.title}” albümü kaydedildi`).then(() => setSel({ kind: 'album', key: current.title }));
  };
  const reorder = (targetId) => {
    if (!isAlbum || !dragId || dragId === targetId) return;
    const ids = [...current.ids];
    const from = ids.indexOf(dragId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    setAlbums((all) => all.map((a) => (a.name === current.album.name ? { ...a, clipIds: ids } : a)));
    apply(desktop.albumSet(current.album.name, { order: ids }));
  };
  const exportAlbum = async () => {
    try {
      const folder = await desktop.pickFolder();
      if (!folder) return;
      const n = await desktop.albumExport(current.title, folder);
      notify?.(`${n} klip klasöre kopyalandı`);
      desktop.reveal(folder);
    } catch (e) { notify?.(String(e.message || e)); }
  };

  return (
    <div className="flex-1 min-h-0 flex">
      <aside className="w-64 shrink-0 border-r border-white/5 overflow-y-auto p-2">
        <div className="px-2 pt-2 pb-2 text-[15px] font-bold flex items-center gap-2"><Album className="w-4 h-4 text-[#c6f432]" /> Albümler</div>
        <form onSubmit={(e) => { e.preventDefault(); create(); }} className="flex gap-1 px-1 pb-1">
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Yeni albüm adı" className="flex-1 min-w-0 h-8 rounded-md bg-white/[0.05] border border-white/10 px-2 text-[12px] outline-none focus:border-white/30" />
          <button disabled={!newName.trim()} className="w-8 h-8 rounded-md bg-[#c6f432] text-black flex items-center justify-center disabled:opacity-40"><Plus className="w-4 h-4" /></button>
        </form>
        <Group title="Albümlerim">
          {albums.length === 0 && <div className="px-2 py-2 text-[11px] text-white/35">Henüz albüm yok. Bir ad yazıp + ile oluştur; klipleri buraya sürükleyebilirsin.</div>}
          {albums.map((a) => (
            <SideItem key={a.name} icon={Album} cover={byId.get(a.coverClipId)} label={a.name} count={a.clipIds.filter((id) => byId.has(id)).length}
              active={sel?.kind === 'album' && sel.key === a.name} onClick={() => setSel({ kind: 'album', key: a.name })}
              onDrop={(ids) => apply(desktop.albumAdd(a.name, ids), `“${a.name}” albümüne eklendi`)} />
          ))}
        </Group>
        <Group title="Otomatik">
          <SideItem icon={Bot} label="Otomatik klipler" count={auto.autos.length} active={sel?.kind === 'auto'} onClick={() => setSel({ kind: 'auto' })} />
          <SideItem icon={User} label="Bulunduğum klipler" count={auto.mine.length} active={sel?.kind === 'me'} onClick={() => setSel({ kind: 'me' })} />
        </Group>
        {auto.events.size > 0 && (
          <Group title="Olaya göre">
            {[...auto.events.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, ids]) => (
              <SideItem key={k} icon={Zap} label={EVENT_NAMES[k]} count={ids.length} active={sel?.kind === 'event' && sel.key === k} onClick={() => setSel({ kind: 'event', key: k })} />
            ))}
          </Group>
        )}
        {auto.games.size > 0 && (
          <Group title="Oyuna göre">
            {[...auto.games.entries()].sort((a, b) => b[1].length - a[1].length).map(([g, ids]) => (
              <SideItem key={g} icon={Gamepad2} label={g} count={ids.length} active={sel?.kind === 'game' && sel.key === g} onClick={() => setSel({ kind: 'game', key: g })} />
            ))}
          </Group>
        )}
        {auto.people.size > 0 && (
          <Group title="Kişiye göre">
            {[...auto.people.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 20).map(([p, ids]) => (
              <SideItem key={p} icon={Users} label={p} count={ids.length} active={sel?.kind === 'person' && sel.key === p} onClick={() => setSel({ kind: 'person', key: p })} />
            ))}
          </Group>
        )}
      </aside>

      <section className="flex-1 min-w-0 overflow-y-auto p-6">
        {!current && <div className="text-[13px] text-white/40">Soldan bir albüm seç.</div>}
        {current && (
          <>
            <div className="flex items-center gap-3 mb-5">
              {renaming !== null ? (
                <form onSubmit={(e) => { e.preventDefault(); const n = renaming.trim(); setRenaming(null); if (n && n !== current.title) apply(desktop.albumRename(current.title, n), 'Albüm yeniden adlandırıldı').then(() => setSel({ kind: 'album', key: n })); }}>
                  <input autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} onBlur={() => setRenaming(null)} className="h-9 w-72 rounded-md bg-white/[0.06] border border-white/15 px-2 text-[18px] font-bold outline-none" />
                </form>
              ) : (
                <h1 className="text-[22px] font-bold truncate">{current.title}</h1>
              )}
              <span className="text-[12px] text-white/40">{list.length} klip</span>
              <div className="flex-1" />
              {isAlbum && (
                <>
                  <button onClick={() => { setPicker(true); setPicked([]); }} className="h-8 px-3 rounded-md bg-white/10 hover:bg-white/15 text-[12px] font-semibold flex items-center gap-1.5"><Plus className="w-3.5 h-3.5" /> Klip ekle</button>
                  <button title="Yeniden adlandır" onClick={() => setRenaming(current.title)} className="w-8 h-8 rounded-md bg-white/10 hover:bg-white/15 flex items-center justify-center"><Pencil className="w-3.5 h-3.5" /></button>
                </>
              )}
              {!isAlbum && list.length > 0 && <button onClick={saveAuto} className="h-8 px-3 rounded-md bg-white/10 hover:bg-white/15 text-[12px] font-semibold flex items-center gap-1.5"><Album className="w-3.5 h-3.5" /> Albüm olarak kaydet</button>}
              <button disabled={!list.length} onClick={() => onMontage?.(list.map((c) => c.id))} className="h-8 px-3 rounded-md bg-[#c6f432] text-black text-[12px] font-bold flex items-center gap-1.5 disabled:opacity-40"><Sparkles className="w-3.5 h-3.5" /> Montaj yap</button>
              {isAlbum && <button disabled={!list.length} title="Klasöre aktar" onClick={exportAlbum} className="w-8 h-8 rounded-md bg-white/10 hover:bg-white/15 flex items-center justify-center disabled:opacity-40"><FolderOutput className="w-3.5 h-3.5" /></button>}
              {isAlbum && (
                <button title="Albümü sil (klipler silinmez)" onClick={() => { if (window.confirm(`“${current.title}” albümü silinsin mi? Klipler silinmez.`)) apply(desktop.albumDelete(current.title), 'Albüm silindi').then(() => setSel(null)); }}
                  className="w-8 h-8 rounded-md bg-white/10 hover:bg-red-500/30 flex items-center justify-center"><Trash2 className="w-3.5 h-3.5" /></button>
              )}
            </div>
            {list.length === 0 && <div className="text-[13px] text-white/40">{isAlbum ? 'Bu albüm boş. "Klip ekle" ile ya da Klipler sayfasında seçip "Albüme ekle" ile doldur.' : 'Klip yok.'}</div>}
            <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
              {list.map((c) => (
                <div
                  key={c.id}
                  draggable
                  onDragStart={(e) => { setDragId(c.id); e.dataTransfer.setData('application/x-axt-clips', JSON.stringify([c.id])); e.dataTransfer.effectAllowed = 'copyMove'; }}
                  onDragEnd={() => setDragId(null)}
                  onDragOver={(e) => { if (isAlbum && dragId) e.preventDefault(); }}
                  onDrop={(e) => { e.preventDefault(); reorder(c.id); }}
                  className={`group relative ${dragId === c.id ? 'opacity-40' : ''}`}
                >
                  <button onClick={() => onOpen?.(list)(c)} className="block w-full text-left">
                    <div className="relative aspect-video rounded-lg overflow-hidden bg-white/5 ring-1 ring-white/5 group-hover:ring-white/30">
                      <Thumb clip={c} />
                      <span className="absolute bottom-1.5 right-1.5 px-1.5 rounded bg-black/70 text-[11px] font-mono">{formatClock(c.durationSecs || c.duration)}</span>
                      {isAlbum && current.album.coverClipId === c.id && <span className="absolute top-1.5 left-1.5 px-1.5 h-5 rounded bg-[#c6f432] text-black text-[10px] font-bold flex items-center">KAPAK</span>}
                    </div>
                    <div className="mt-1.5 text-[13px] font-semibold truncate">{eventIcon(c)} {c.title}</div>
                    <div className="text-[11px] text-white/40 truncate">{c.game}</div>
                  </button>
                  {isAlbum && (
                    <div className="absolute top-1.5 right-1.5 flex gap-1 opacity-0 group-hover:opacity-100">
                      <span title="Sürükleyerek sırala" className="w-6 h-6 rounded bg-black/70 flex items-center justify-center cursor-grab"><GripVertical className="w-3.5 h-3.5" /></span>
                      <button title="Kapak yap" onClick={() => apply(desktop.albumSet(current.album.name, { cover: c.id }))} className="w-6 h-6 rounded bg-black/70 hover:bg-[#c6f432] hover:text-black flex items-center justify-center"><Star className="w-3.5 h-3.5" /></button>
                      <button title="Albümden çıkar" onClick={() => apply(desktop.albumRemove(current.album.name, [c.id]))} className="w-6 h-6 rounded bg-black/70 hover:bg-red-500 flex items-center justify-center"><X className="w-3.5 h-3.5" /></button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {picker && isAlbum && (
        <div className="fixed inset-0 z-[150] bg-black/70 flex items-center justify-center" onClick={() => setPicker(false)}>
          <div onClick={(e) => e.stopPropagation()} className="w-[860px] max-h-[80vh] rounded-2xl bg-[#18181b] ring-1 ring-white/10 p-5 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <div className="text-[15px] font-bold">“{current.title}” albümüne klip ekle</div>
              <button onClick={() => setPicker(false)} className="text-white/50 hover:text-white"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
              {clips.filter((c) => !current.ids.includes(c.id)).map((c) => {
                const on = picked.includes(c.id);
                return (
                  <button key={c.id} onClick={() => setPicked((p) => (on ? p.filter((x) => x !== c.id) : [...p, c.id]))} className="text-left">
                    <div className={`relative aspect-video rounded-md overflow-hidden ring-2 ${on ? 'ring-[#c6f432]' : 'ring-transparent hover:ring-white/30'}`}>
                      <Thumb clip={c} small />
                      {on && <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#c6f432] text-black flex items-center justify-center"><Check className="w-3 h-3" /></span>}
                    </div>
                    <div className="mt-1 text-[11px] truncate">{c.title}</div>
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 pt-3">
              <button onClick={() => setPicker(false)} className="h-9 px-4 rounded-md bg-white/10 text-[12px] font-semibold">Vazgeç</button>
              <button disabled={!picked.length} onClick={() => { setPicker(false); apply(desktop.albumAdd(current.album.name, picked), `${picked.length} klip eklendi`); }}
                className="h-9 px-4 rounded-md bg-[#c6f432] text-black text-[12px] font-bold disabled:opacity-40">{picked.length ? `${picked.length} klip ekle` : 'Klip seç'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
