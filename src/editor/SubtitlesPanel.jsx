// FAZ H: Altyazı paneli — otomatik (Whisper: dil, model, kaynak iz, çeviri, satır uzunluğu),
// elle ekleme, SRT/VTT içe aktarma, liste düzenleyici (zaman, böl, birleştir, sil, bul-değiştir),
// stil hazırları ve konum.
import React, { useEffect, useRef, useState } from 'react';
import { Wand2, Pencil, FileText, RefreshCw, Download, Trash2, Scissors, Merge, Search, Check } from 'lucide-react';
import { Select, Toggle, Slider, Segmented, ACCENT } from './ui';
import { editorApi, onProgress } from './api';
import { parseSrt, toSrt } from './srt';
import { fmtTime } from './model';

const MODELS = [['tiny', 'Tiny · 75 MB · en hızlı'], ['base', 'Base · 142 MB · dengeli'], ['small', 'Small · 466 MB · daha doğru'], ['medium', 'Medium · 1,5 GB · en doğru']];
const LANGS = [['tr', 'Türkçe'], ['auto', 'Otomatik algıla'], ['en', 'İngilizce'], ['de', 'Almanca'], ['es', 'İspanyolca'], ['fr', 'Fransızca'], ['ru', 'Rusça'], ['pt', 'Portekizce']];

// Stil hazırları (tüm altyazılara uygulanır)
export const SUB_STYLES = [
  { id: 'classic', name: 'Klasik', style: { font: 'Segoe UI', weight: 700, size: 54, uppercase: false, color: '#ffffff', stroke: '#000000', strokeWidth: 0.08, bg: false, glow: 0, shadow: false, textAnim: null } },
  { id: 'tiktok', name: 'TikTok', style: { font: 'Segoe UI', weight: 900, size: 72, uppercase: true, color: '#ffffff', stroke: '#000000', strokeWidth: 0.16, bg: false, glow: 0, shadow: true, shadowBlur: 0, shadowOffset: 4, textAnim: null } },
  { id: 'karaoke', name: 'Kelime vurgulu', style: { font: 'Segoe UI', weight: 900, size: 66, uppercase: true, color: '#ffffff', stroke: '#000000', strokeWidth: 0.14, bg: false, glow: 0, textAnim: 'wordHighlight', barColor: '#ffd400' } },
  { id: 'boxed', name: 'Kutulu', style: { font: 'Segoe UI', weight: 700, size: 50, uppercase: false, color: '#ffffff', strokeWidth: 0, bg: true, bgColor: '#000000', bgOpacity: 0.72, bgPad: 0.3, bgRadius: 0.2, glow: 0, textAnim: null } },
  { id: 'hud', name: 'Oyun HUD', style: { font: 'Consolas', weight: 700, size: 48, uppercase: true, color: '#c6f432', stroke: '#000000', strokeWidth: 0.06, bg: true, bgColor: '#0b0b0d', bgOpacity: 0.55, bgPad: 0.25, bgRadius: 0.05, glow: 10, glowColor: '#c6f432', letterSpacing: 0.06, textAnim: null } },
  { id: 'yellow', name: 'Sarı film', style: { font: 'Segoe UI', weight: 600, size: 52, uppercase: false, color: '#ffe14d', stroke: '#000000', strokeWidth: 0.1, bg: false, glow: 0, textAnim: null } },
];
const POSITIONS = [['bottom', 'Alt', 0.86], ['middle', 'Orta', 0.5], ['top', 'Üst', 0.12]];

function TimeBox({ value, onChange }) {
  const [text, setText] = useState(value.toFixed(2));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(value.toFixed(2)); }, [value]);
  return (
    <input value={text} onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; const n = parseFloat(text.replace(',', '.')); if (Number.isFinite(n)) onChange(Math.max(0, n)); else setText(value.toFixed(2)); }}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }}
      onChange={(e) => setText(e.target.value)}
      title="Saniye" className="w-14 h-6 rounded bg-black/40 border border-white/10 px-1 text-[10px] font-mono text-white/80 outline-none focus:border-white/30" />
  );
}

export default function SubtitlesPanel({ ctx }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState('');
  const [lang, setLang] = useState(ctx.project.subtitleLanguage || 'tr');
  const [model, setModel] = useState('base');
  const [translate, setTranslate] = useState(false);
  const [maxLen, setMaxLen] = useState(42);
  const [progress, setProgress] = useState(null);
  const [showFind, setShowFind] = useState(false);
  const [find, setFind] = useState('');
  const [repl, setRepl] = useState('');
  const [openAdv, setOpenAdv] = useState(false);
  const fileRef = useRef(null);
  const subs = ctx.project.items.filter((i) => i.subtitle).sort((a, b) => a.start - b.start);
  const installed = status?.models || [];

  const refresh = () => editorApi.whisperStatus().then((s) => { setStatus(s); if (s?.models?.length && !s.models.includes(model)) setModel(s.models.includes('base') ? 'base' : s.models[0]); }).catch(() => setStatus({ available: false }));
  useEffect(() => { refresh(); return onProgress((p) => { if (p?.kind === 'whisper') setProgress(p); }); }, []); // eslint-disable-line

  const sourceTracks = ctx.project.tracks.filter((t) => t.kind === 'audio' && ctx.project.items.some((i) => i.trackId === t.id && i.type === 'audio'));
  const micTrack = sourceTracks.find((t) => t.source === 'mic');
  const [source, setSource] = useState(null);
  const src = source && (source === 'all' || sourceTracks.some((t) => t.id === source)) ? source : (micTrack?.id || 'all');
  const modelReady = status?.available && (installed.length === 0 || installed.includes(model));

  const auto = async () => {
    setBusy('Konuşmalar yazıya dökülüyor…');
    try {
      ctx.setProjectProp?.({ subtitleLanguage: translate ? 'en' : lang === 'auto' ? 'tr' : lang });
      await ctx.autoSubtitles(lang, src, { model, translate, maxLen });
    } catch (e) {
      ctx.notify(String(e.message || e));
    } finally {
      setBusy('');
    }
  };
  const install = async () => {
    setBusy(`Whisper ${model} indiriliyor…`);
    try {
      await editorApi.whisperInstall(model);
      await refresh();
    } catch (e) {
      ctx.notify(String(e.message || e));
    } finally {
      setBusy('');
      setProgress(null);
    }
  };
  const importSrt = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const entries = parseSrt(await f.text());
    ctx.addSubtitles(entries, ctx.time > 0 && window.confirm('Altyazılar oynatma kafasından itibaren mi eklensin? (Hayır: 0:00 dan)') ? ctx.time : 0);
  };
  const exportSrt = () => {
    const text = toSrt(subs.map((s) => ({ start: s.start, end: s.start + s.duration, text: s.text.content })));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = `${ctx.project.name.replace(/[^\w\- ]+/g, '')}.srt`;
    a.click();
  };
  const matches = find ? subs.filter((s) => s.text.content.toLocaleLowerCase('tr').includes(find.toLocaleLowerCase('tr'))).length : 0;
  const activeStyle = SUB_STYLES.find((st) => subs.length && subs.every((s) => Object.entries(st.style).every(([k, v]) => (s.text?.[k] ?? null) === v)))?.id;
  const posNow = subs[0]?.transform?.y;
  const activePos = POSITIONS.find(([, , y]) => posNow != null && Math.abs(posNow - y) < 0.02)?.[0];

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="p-3 space-y-2">
        <button onClick={modelReady ? auto : install} disabled={!!busy} className="w-full flex items-center gap-3 p-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.09] text-left disabled:opacity-50">
          <Wand2 className="w-4 h-4" style={{ color: ACCENT }} />
          <div>
            <div className="text-[12px] font-bold" style={{ color: ACCENT }}>{modelReady ? 'Otomatik altyazı oluştur' : `Whisper ${model} modelini indir`}</div>
            <div className="text-[10px] text-white/50">{modelReady ? 'Konuşmalar bu bilgisayarda (Whisper) yazıya dökülür' : 'Model bir kez indirilir; sonra internetsiz çalışır'}</div>
          </div>
        </button>
        <div className="grid grid-cols-2 gap-1.5">
          <Select value={lang} onChange={setLang} options={LANGS} />
          <Select value={model} onChange={setModel} options={MODELS.map(([id, l]) => [id, `${installed.includes(id) ? '✓ ' : ''}${l.split(' · ')[0]}`])} />
        </div>
        {sourceTracks.length > 1 && (
          <Select value={src} onChange={setSource} options={[['all', 'Kaynak: tüm sesler'], ...sourceTracks.map((t) => [t.id, `Kaynak: ${t.name}`])]} />
        )}
        <button onClick={() => setOpenAdv((v) => !v)} className="text-[10px] text-white/50 hover:text-white">{openAdv ? '▾' : '▸'} Gelişmiş ({MODELS.find((m) => m[0] === model)?.[1].split(' · ').slice(1).join(' · ')})</button>
        {openAdv && (
          <div className="rounded-lg bg-white/[0.035] p-2.5 space-y-2">
            <Toggle label="İngilizceye çevirerek yaz" value={translate} onChange={setTranslate} />
            <Slider label="Satır başına en fazla karakter" value={maxLen} min={16} max={80} step={1} def={42} onChange={setMaxLen} />
            {status?.available && !installed.includes(model) && <button onClick={install} disabled={!!busy} className="w-full h-7 rounded-md bg-white/10 hover:bg-white/15 text-[11px] font-semibold">Bu modeli indir</button>}
          </div>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          <button onClick={() => ctx.addSubtitles([{ start: 0, end: 2, text: 'Altyazı metni' }], ctx.time)} className="flex items-center gap-2 p-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.09] text-left">
            <Pencil className="w-3.5 h-3.5" /><span className="text-[11px] font-bold">Elle ekle</span>
          </button>
          <button onClick={() => fileRef.current?.click()} className="flex items-center gap-2 p-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.09] text-left">
            <FileText className="w-3.5 h-3.5" /><span className="text-[11px] font-bold">SRT / VTT</span>
          </button>
        </div>
        <input ref={fileRef} type="file" accept=".srt,.vtt" className="hidden" onChange={importSrt} />
        {busy && (
          <div className="text-[11px] text-white/60 flex items-center gap-2">
            <RefreshCw className="w-3 h-3 animate-spin" /> {busy} {progress?.value != null && `${Math.round(progress.value * 100)}%`}
          </div>
        )}
      </div>

      {subs.length > 0 && (
        <div className="px-3 pb-2 space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-[11px] font-bold text-white/60">{subs.length} altyazı</div>
            <div className="flex items-center gap-2">
              <button onClick={() => setShowFind((v) => !v)} title="Bul ve değiştir" className={`hover:text-white ${showFind ? 'text-white' : 'text-white/50'}`}><Search className="w-3.5 h-3.5" /></button>
              <button onClick={exportSrt} title="SRT olarak indir" className="text-white/50 hover:text-white"><Download className="w-3.5 h-3.5" /></button>
              <button onClick={() => ctx.removeSubtitles()} title="Tümünü sil" className="text-white/50 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          </div>
          {showFind && (
            <div className="rounded-lg bg-white/[0.04] p-2 space-y-1.5">
              <input value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="Bul"
                className="w-full h-7 rounded bg-black/40 border border-white/10 px-2 text-[11px] outline-none" />
              <div className="flex gap-1.5">
                <input value={repl} onChange={(e) => setRepl(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="Değiştir"
                  className="flex-1 min-w-0 h-7 rounded bg-black/40 border border-white/10 px-2 text-[11px] outline-none" />
                <button disabled={!find || !matches} onClick={() => { ctx.replaceInSubtitles(find, repl); }} className="h-7 px-2 rounded bg-white/10 hover:bg-white/15 text-[11px] font-semibold disabled:opacity-40">Tümü ({matches})</button>
              </div>
            </div>
          )}
          <div className="grid grid-cols-3 gap-1">
            {SUB_STYLES.map((st) => (
              <button key={st.id} onClick={() => ctx.styleSubtitles(st.style)} title="Tüm altyazılara uygula"
                className={`h-7 rounded-md text-[10px] font-semibold flex items-center justify-center gap-1 ${activeStyle === st.id ? 'bg-white text-black' : 'bg-white/[0.06] text-white/75 hover:text-white'}`}>
                {activeStyle === st.id && <Check className="w-3 h-3" />}{st.name}
              </button>
            ))}
          </div>
          <Segmented value={activePos || 'none'} onChange={(v) => ctx.positionSubtitles(POSITIONS.find((p) => p[0] === v)[2])} options={POSITIONS.map(([id, l]) => [id, l])} />
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3 space-y-1.5">
        {subs.map((s, i) => {
          const active = ctx.time >= s.start && ctx.time < s.start + s.duration;
          const hit = find && s.text.content.toLocaleLowerCase('tr').includes(find.toLocaleLowerCase('tr'));
          return (
            <div key={s.id} className={`group rounded-md p-2 ${active ? 'bg-white/10' : 'bg-white/[0.03]'} ${hit ? 'ring-1 ring-brand-400/60' : ''}`}>
              <div className="flex items-center gap-1">
                <button onClick={() => { ctx.seek(s.start); ctx.select(s.id); }} title="Oynatma kafasını buraya taşı" className="text-[10px] font-mono text-white/50 hover:text-white w-10 text-left">{fmtTime(s.start).slice(0, 5)}</button>
                <TimeBox value={s.start} onChange={(v) => ctx.timeSubtitle(s.id, v, s.start + s.duration)} />
                <span className="text-[10px] text-white/50">→</span>
                <TimeBox value={s.start + s.duration} onChange={(v) => ctx.timeSubtitle(s.id, s.start, v)} />
                <div className="flex-1" />
                <button onClick={() => ctx.splitSubtitle(s.id)} title="İkiye böl" className="text-white/50 hover:text-white opacity-0 group-hover:opacity-100"><Scissors className="w-3 h-3" /></button>
                <button onClick={() => ctx.mergeSubtitle(s.id)} disabled={i === subs.length - 1} title="Sonrakiyle birleştir" className="text-white/50 hover:text-white opacity-0 group-hover:opacity-100 disabled:hidden"><Merge className="w-3 h-3" /></button>
                <button onClick={() => ctx.removeItem(s.id)} title="Sil" className="text-white/50 hover:text-red-400 opacity-0 group-hover:opacity-100"><Trash2 className="w-3 h-3" /></button>
              </div>
              <textarea aria-label="Altyazı metni"
                value={s.text.content}
                rows={Math.min(3, s.text.content.split('\n').length)}
                onKeyDown={(e) => e.stopPropagation()}
                onChange={(e) => ctx.updateSubtitle(s.id, e.target.value)}
                className="w-full bg-transparent text-[12px] outline-none resize-none mt-1"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
