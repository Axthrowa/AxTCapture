// Montaj sihirbazı: seçili kliplerden otomatik montaj.
// Her klipten olay işaretlerinin (öldürme, ace…) çevresi kesilir, aralara geçiş, alta müzik eklenir.
// "Ritme göre kes" açıksa parça uzunlukları müziğin vuruş aralığına yuvarlanır.
import React, { useMemo, useState } from 'react';
import { X, Sparkles, Music, Loader2, Check } from 'lucide-react';
import { Segmented } from './ui';
import { TRANSITIONS } from './engine/transitions';
import { detectBeats } from './engine/beats';
import { loadPeaks, WAVE_RATE } from './assets';
import { newProject, mediaItem, uid } from './model';
import { editorApi, fileUrl } from './api';

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Klibin en iyi anı: en "değerli" olay işareti, yoksa sona yakın (anlık klipler olaydan sonra kaydedilir). */
export function highlightWindow(clip, length) {
  const duration = clip.duration || clip.durationSecs || 0;
  const rank = { ace: 5, clutch: 4, kill: 3, goal: 3, headshot: 3, save: 2, assist: 1 };
  const markers = (clip.markers || []).filter((m) => m.seconds >= 0 && m.seconds <= duration);
  let center;
  if (markers.length) {
    const best = [...markers].sort((a, b) => (rank[b.kind] || 0) - (rank[a.kind] || 0) || b.seconds - a.seconds)[0];
    center = best.seconds;
  } else {
    center = Math.max(length / 2, duration - length * 0.6);
  }
  // Olaydan biraz önce başla: hazırlık + an + tepki
  const start = Math.max(0, Math.min(Math.max(0, duration - length), center - length * 0.6));
  return { start, length: Math.min(length, duration || length) };
}

export default function MontageWizard({ clips, preselected = [], onClose, onBuilt, notify }) {
  const usable = useMemo(() => clips.filter((c) => c.kind !== 'screenshot' && (c.duration || c.durationSecs) > 1), [clips]);
  const [chosen, setChosen] = useState(() => new Set(preselected.length ? preselected : usable.slice(0, 6).map((c) => c.id)));
  const [length, setLength] = useState(4);
  const [transition, setTransition] = useState('fade');
  const [transDur, setTransDur] = useState(0.4);
  const [aspect, setAspect] = useState('landscape');
  const [music, setMusic] = useState(null); // { path, name, duration }
  const [beatSync, setBeatSync] = useState(true);
  const [busy, setBusy] = useState('');

  const pickMusic = async () => {
    try {
      const files = await editorApi.pickFiles('audio');
      if (!files?.length) return;
      const info = await editorApi.probe(files[0]);
      setMusic(info);
    } catch (e) {
      notify(String(e.message || e));
    }
  };

  const build = async () => {
    const list = usable.filter((c) => chosen.has(c.id)).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    if (!list.length) return notify('En az bir klip seç.');
    setBusy('Klipler hazırlanıyor…');
    try {
      let unit = length;
      let beats = null;
      if (music && beatSync) {
        setBusy('Müziğin ritmi bulunuyor…');
        const peaks = await loadPeaks(music.path);
        const res = detectBeats(peaks, WAVE_RATE);
        if (res.beats.length > 4) {
          beats = res.beats;
          const beat = 60 / res.bpm;
          // Parça uzunluğu: tam vuruş katı (en az 2 vuruş)
          unit = Math.max(2, Math.round(length / beat)) * beat;
        }
      }
      const p = newProject(`Montaj - ${new Date().toLocaleDateString('tr-TR')}`);
      p.aspect = aspect;
      const video = p.tracks.find((t) => t.kind === 'video' && t.name === 'Video 1') || p.tracks.find((t) => t.kind === 'video');
      const audio = p.tracks.find((t) => t.kind === 'audio');
      let t = beats ? beats.find((b) => b > 0.05) || 0 : 0;
      for (let i = 0; i < list.length; i++) {
        const clip = list[i];
        setBusy(`Hazırlanıyor: ${clip.title}`);
        let info = null;
        try { info = await editorApi.probe(clip.path); } catch (e) { /* yedek bilgi */ }
        const media = {
          path: clip.path,
          url: info?.url || clip.videoUrl || fileUrl(clip.path),
          name: clip.title,
          kind: 'video',
          duration: info?.duration || clip.duration || 0,
          width: info?.width || 1920,
          height: info?.height || 1080,
          hasAudio: info ? info.hasAudio : true,
          thumb: clip.thumbnailUrl || '',
          game: clip.game || '',
        };
        const win = highlightWindow({ ...clip, duration: media.duration }, unit);
        const item = mediaItem(media, video.id, t);
        item.in = win.start;
        item.duration = win.length;
        item.volume = music ? 0.8 : 1;
        if (aspect !== 'landscape') item.transform = { ...item.transform, fit: 'cover' };
        if (i > 0 && transition) item.transitionIn = { type: transition, duration: Math.min(transDur, win.length / 2) };
        p.items.push(item);
        t += win.length;
      }
      if (music) {
        const m = mediaItem({ ...music, kind: 'audio', url: music.url || fileUrl(music.path) }, audio.id, 0);
        m.duration = Math.min(m.duration, t + 0.5);
        m.fadeOut = Math.min(2, m.duration / 4);
        m.duck = 0.7; // konuşma/oyun sesi yükselince müzik kısılır
        if (beats) {
          m.beats = beats;
          m.bpm = Math.round(60 / (beats[1] - beats[0]));
        }
        p.items.push(m);
      }
      p.media = [];
      p.id = uid('p');
      onBuilt(p);
      notify(`Montaj hazır: ${list.length} klip · ${fmt(t)}`);
    } catch (e) {
      notify(String(e.message || e));
    }
    setBusy('');
  };

  const toggle = (id) => setChosen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  return (
    <div className="fixed inset-0 z-[200] bg-black/70 flex items-center justify-center">
      <div className="w-[760px] max-h-[86vh] rounded-2xl bg-[#18181b] ring-1 ring-white/10 shadow-2xl p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div className="text-[15px] font-bold flex items-center gap-2"><Sparkles className="w-4 h-4 text-[#c6f432]" /> Montaj sihirbazı</div>
          {!busy && <button onClick={onClose} className="text-white/50 hover:text-white"><X className="w-4 h-4" /></button>}
        </div>
        <div className="text-[11px] text-white/50">
          Seçtiğin kliplerden olay anlarının çevresi kesilir (işaret yoksa klibin sonu), aralarına geçiş, alta müzik eklenir. {chosen.size} klip seçili.
        </div>
        <div className="grid grid-cols-4 gap-2 overflow-y-auto min-h-0 pr-1" style={{ maxHeight: '38vh' }}>
          {usable.map((c) => (
            <button key={c.id} onClick={() => toggle(c.id)} className={`relative rounded-lg overflow-hidden text-left ring-2 ${chosen.has(c.id) ? 'ring-[#c6f432]' : 'ring-transparent'}`}>
              <div className="aspect-video bg-white/5">{c.thumbnailUrl && <img src={c.thumbnailUrl} alt="" className="w-full h-full object-cover" />}</div>
              <div className="px-1.5 py-1 text-[10px] text-white/80 truncate bg-black/40">{c.title}</div>
              {chosen.has(c.id) && <span className="absolute top-1 right-1 w-4 h-4 rounded bg-[#c6f432] text-black flex items-center justify-center"><Check className="w-3 h-3" /></span>}
              {c.markers?.length > 0 && <span className="absolute top-1 left-1 px-1 rounded bg-black/60 text-[9px] text-white">{c.markers.length} olay</span>}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-4 text-[11px] text-white/60">
          <div className="space-y-1">
            <div>Klip başına süre: {length} sn</div>
            <input type="range" min="2" max="10" step="0.5" value={length} onChange={(e) => setLength(Number(e.target.value))} className="w-full accent-lime-400" />
          </div>
          <div className="space-y-1">
            <div>Geçiş</div>
            <div className="flex gap-2">
              <select value={transition} onChange={(e) => setTransition(e.target.value)} className="flex-1 h-8 rounded-md bg-black/40 border border-white/10 px-2 text-[12px] text-white outline-none">
                <option value="">Yok (kesme)</option>
                {TRANSITIONS.map((tr) => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
              </select>
              <input type="number" min="0.1" max="2" step="0.1" value={transDur} onChange={(e) => setTransDur(Number(e.target.value))} className="w-16 h-8 rounded-md bg-black/40 border border-white/10 px-2 text-[12px] text-white outline-none" />
            </div>
          </div>
          <div className="space-y-1">
            <div>En-boy</div>
            <Segmented value={aspect} onChange={setAspect} options={[['landscape', '16:9'], ['portrait', '9:16'], ['square', '1:1']]} />
          </div>
          <div className="space-y-1">
            <div>Müzik</div>
            <div className="flex items-center gap-2">
              <button onClick={pickMusic} className="h-8 px-3 rounded-md bg-white/10 hover:bg-white/15 text-[12px] text-white flex items-center gap-1.5"><Music className="w-3.5 h-3.5" /> {music ? 'Değiştir' : 'Müzik seç'}</button>
              <span className="truncate text-white/70">{music?.name || 'Yok'}</span>
            </div>
            {music && (
              <label className="flex items-center gap-1.5 pt-1">
                <input type="checkbox" checked={beatSync} onChange={(e) => setBeatSync(e.target.checked)} className="accent-lime-400" />
                Kesimleri ritme oturt
              </label>
            )}
          </div>
        </div>
        <button onClick={build} disabled={!!busy || !chosen.size} className="w-full h-10 rounded-lg bg-[#c6f432] hover:bg-[#d4ff4a] text-black font-bold text-[13px] disabled:opacity-40 flex items-center justify-center gap-2">
          {busy ? <><Loader2 className="w-4 h-4 animate-spin" /> {busy}</> : 'Montajı oluştur'}
        </button>
      </div>
    </div>
  );
}
