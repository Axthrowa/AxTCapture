import React, { useRef, useState } from 'react';
import { Check, FolderOpen, Film, Loader2 } from 'lucide-react';
import { Segmented } from './ui';
import { Dialog } from '../components/ui';
import { RESOLUTIONS, frameSize, projectDuration, fmtTime } from './model';
import { toSrt } from './srt';
import { exportProject } from './engine/exporter';
import { editorApi } from './api';

// Platform hazırları: çözünürlük, FPS, biçim, hedef boyut (MB)
const PRESETS = [
  { id: 'custom', label: 'Özel' },
  { id: 'youtube', label: 'YouTube 1080p', res: 1080, fps: 60, format: 'mp4', targetMb: 0, quality: 'high' },
  { id: 'youtube4k', label: 'YouTube 4K', res: 2160, fps: 60, format: 'mp4', targetMb: 0, quality: 'max' },
  { id: 'master', label: 'Ana kopya 4K', res: 2160, fps: 60, format: 'mp4', targetMb: 0, quality: 'max' },
  { id: 'tiktok', label: 'TikTok', res: 1080, fps: 60, format: 'mp4', targetMb: 0, portrait: true },
  { id: 'shorts', label: 'YouTube Shorts', res: 1080, fps: 60, format: 'mp4', targetMb: 0, portrait: true },
  { id: 'reels', label: 'Instagram Reels', res: 1080, fps: 30, format: 'mp4', targetMb: 0, portrait: true },
  { id: 'discord25', label: 'Discord (25 MB)', res: 1080, fps: 60, format: 'mp4', targetMb: 24 },
  { id: 'discord10', label: 'Discord (10 MB)', res: 720, fps: 30, format: 'mp4', targetMb: 9.5 },
  { id: 'gif', label: 'GIF', res: 720, fps: 30, format: 'gif', targetMb: 0 },
];
const FORMATS = [['mp4', 'MP4'], ['webm', 'WebM'], ['gif', 'GIF'], ['mp3', 'MP3 (ses)'], ['wav', 'WAV (ses)']];

export default function RenderDialog({ project, onClose, onDone, defaultGame, selectionRange, selectionLabel = 'Seçili öğeler' }) {
  const [preset, setPreset] = useState('custom');
  const [format, setFormat] = useState('mp4');
  const [targetMb, setTargetMb] = useState(0);
  const [gifWidth, setGifWidth] = useState(480);
  const [separateTracks, setSeparateTracks] = useState(false);
  // FAZ H5: altyazı dışa aktarma biçimi
  const subs = project.items.filter((i) => i.subtitle && i.text?.content);
  const [subMode, setSubMode] = useState('burn'); // burn | soft | both
  const anySolo = project.tracks.some((t) => t.solo && t.kind === 'audio');
  const audioTrackCount = project.tracks.filter((t) => t.kind === 'audio' && !t.muted && (!anySolo || t.solo) && project.items.some((i) => i.trackId === t.id && i.type === 'audio' && !i.muted && (i.volume ?? 1) > 0)).length;
  const [res, setRes] = useState(1080);
  const [fps, setFps] = useState(project.fps || 60);
  const [quality, setQuality] = useState('high');
  const [title, setTitle] = useState(project.name);
  const [state, setState] = useState({ phase: 'setup' });
  const abort = useRef(null);
  const jobId = useRef(null);
  const total = projectDuration(project);
  const base = frameSize(project.aspect, 1080);
  const [custom, setCustom] = useState({ w: base.w, h: base.h });
  const [rangeMode, setRangeMode] = useState('all');
  const [customRange, setCustomRange] = useState({ start: 0, end: total });
  const range = rangeMode === 'selection' && selectionRange ? selectionRange : rangeMode === 'custom' ? customRange : { start: 0, end: total };
  const dur = Math.max(0, Math.min(total, range.end) - Math.max(0, range.start));
  const size = res === 'custom' ? { w: Math.round(custom.w / 2) * 2, h: Math.round(custom.h / 2) * 2 } : frameSize(project.aspect, res);
  const num = (v, min, max) => Math.max(min, Math.min(max, Number(String(v).replace(',', '.')) || 0));

  // Ses ve dosya adımı Rust tarafında sürer; iptali iş listesi üzerinden durdurulur.
  const cancel = () => {
    abort.current?.abort();
    if (jobId.current != null) editorApi.jobCancel(jobId.current).catch(() => {});
  };

  const start = async () => {
    const ctrl = new AbortController();
    abort.current = ctrl;
    setState({ phase: 'running', stage: 'proxy', value: 0 });
    const job = await editorApi.jobOpen(title || project.name).catch(() => null);
    jobId.current = job;
    let told = 0;
    // "İşler" listesindeki iptal, ilerleme bildirilince öğrenilir.
    const report = (p) => {
      if (job == null || performance.now() - told < 300) return;
      told = performance.now();
      const value = p.stage === 'render' ? 0.1 + p.value * 0.8 : p.stage === 'mux' ? 0.9 : (p.value || 0) * 0.1;
      editorApi.jobReport(job, value, p.frame != null ? `${p.frame} / ${p.frames} kare` : p.label || '').then((on) => { if (!on) ctrl.abort(); }).catch(() => {});
    };
    try {
      const wantSoft = subs.length > 0 && format === 'mp4' && subMode !== 'burn';
      const r0 = Math.max(0, range.start);
      const r1 = Math.min(total, range.end);
      const srt = wantSoft
        ? toSrt(subs.filter((x) => x.start < r1 && x.start + x.duration > r0).sort((a, b) => a.start - b.start)
          .map((x) => ({ start: Math.max(0, x.start - r0), end: Math.min(r1, x.start + x.duration) - r0, text: x.text.content })))
        : '';
      // Yalnızca ayrı iz istendiyse altyazılar görüntüye basılmaz
      const renderProject = wantSoft && subMode === 'soft' ? { ...project, items: project.items.filter((i) => !i.subtitle) } : project;
      const clip = await exportProject(renderProject, {
        softSubtitles: srt,
        subtitleLanguage: project.subtitleLanguage || 'tr',
        resolution: res === 'custom' ? 1080 : res,
        size: res === 'custom' ? size : null,
        range,
        fps,
        quality,
        title,
        game: defaultGame,
        signal: ctrl.signal,
        format,
        targetMb: format === 'mp4' || format === 'webm' ? targetMb : 0,
        gifWidth,
        separateTracks: format === 'mp4' && targetMb === 0 && separateTracks,
        job,
        onProgress: (p) => { report(p); setState({ phase: 'running', ...p }); },
      });
      if (job != null) editorApi.jobClose(job).catch(() => {});
      setState({ phase: 'done', clip });
      onDone?.(clip);
    } catch (e) {
      const error = String(e?.message || e);
      if (job != null) editorApi.jobClose(job, error).catch(() => {});
      setState({ phase: 'error', error });
    }
  };

  const stageLabel = state.stage === 'proxy' ? (state.label || 'Kaynaklar hazırlanıyor…') : state.stage === 'mux' ? 'Ses miksajı ve dosya yazılıyor…' : 'Kareler işleniyor…';
  const pct = state.stage === 'render' ? state.value : state.stage === 'mux' ? 1 : state.value || 0;

  return (
    <Dialog title="Videoyu dışa aktar" icon={Film} onClose={state.phase === 'running' ? undefined : onClose} backdropClose={false} className="w-[440px] space-y-4">
        {state.phase === 'setup' && (
          <>
            <div className="space-y-1">
              <div className="text-[11px] text-white/60">Başlık</div>
              <input aria-label="Başlık" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.stopPropagation()} className="w-full h-9 rounded-md bg-black/40 border border-white/10 px-3 text-[13px] outline-none" />
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-white/60">Hazır ayar</div>
              <select aria-label="Çıktı ayarı"
                value={preset}
                onChange={(e) => {
                  const pr = PRESETS.find((x) => x.id === e.target.value);
                  setPreset(pr.id);
                  if (pr.res) setRes(pr.res);
                  if (pr.fps) setFps(pr.fps);
                  if (pr.format) setFormat(pr.format);
                  if (pr.targetMb !== undefined) setTargetMb(pr.targetMb);
                  if (pr.quality) setQuality(pr.quality);
                }}
                className="w-full h-9 rounded-md bg-black/40 border border-white/10 px-2 text-[12px] outline-none"
              >
                {PRESETS.map((pr) => <option key={pr.id} value={pr.id}>{pr.label}</option>)}
              </select>
              {PRESETS.find((x) => x.id === preset)?.portrait && !['portrait', 'vertical45'].includes(project.aspect) && (
                <div className="text-[10px] text-amber-300/90">Bu platform dikey (9:16) video bekler; proje yatay. En-boy oranını Dikey yap ya da klibe “Bulanık arka” düzenini uygula.</div>
              )}
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-white/60">Biçim</div>
              <Segmented value={format} onChange={(v) => { setFormat(v); setPreset('custom'); }} options={FORMATS} />
              {(format === 'mp4' || format === 'webm') && (
                <div className="flex items-center gap-2 pt-1 text-[11px] text-white/60">
                  Hedef boyut
                  <input aria-label="Hedef boyut (MB)" value={targetMb} onChange={(e) => setTargetMb(num(e.target.value, 0, 4000))} onKeyDown={(e) => e.stopPropagation()} className="w-16 h-7 rounded-md bg-black/40 border border-white/10 px-2 text-[12px] outline-none" />
                  MB <span className="text-white/50">(0 = sınırsız)</span>
                </div>
              )}
              {format === 'mp4' && targetMb === 0 && audioTrackCount > 0 && (
                <label className="flex items-center gap-2 pt-1 text-[11px] text-white/60 cursor-pointer" title="Karışık sesin yanında her ses izi (oyun, Discord, mikrofon, müzik) ayrı iz olarak yazılır; başka bir editörde ayrı ayrı düzenleyebilirsin.">
                  <input type="checkbox" checked={separateTracks} onChange={(e) => setSeparateTracks(e.target.checked)} className="accent-lime-400" />
                  Ses izlerini ayrı tut (MKV, {audioTrackCount + 1} ses izi)
                </label>
              )}
              {format === 'mp4' && subs.length > 0 && (
                <div className="pt-1 space-y-1">
                  <div className="text-[11px] text-white/60">Altyazılar ({subs.length})</div>
                  <Segmented value={subMode} onChange={setSubMode} options={[['burn', 'Videoya göm'], ['soft', 'Ayrı iz'], ['both', 'İkisi']]} />
                  {subMode !== 'burn' && <div className="text-[10px] text-white/50">Ayrı iz: oynatıcıda açılıp kapatılabilen altyazı ({separateTracks && targetMb === 0 ? 'MKV' : 'MP4'} içinde).</div>}
                </div>
              )}
              {format === 'gif' && (
                <div className="pt-1"><Segmented value={gifWidth} onChange={setGifWidth} options={[[320, '320 px'], [480, '480 px'], [720, '720 px']]} /></div>
              )}
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-white/60">Çözünürlük</div>
              <Segmented value={res} onChange={setRes} options={[...RESOLUTIONS.map((r) => [r.short, r.label]), ['custom', 'Özel']]} />
              {res === 'custom' && (
                <div className="flex items-center gap-2 pt-1 text-[11px] text-white/60">
                  <input aria-label="Genişlik" value={custom.w} onChange={(e) => setCustom({ ...custom, w: e.target.value })} onBlur={() => setCustom({ ...custom, w: num(custom.w, 16, 7680) })} onKeyDown={(e) => e.stopPropagation()} className="w-20 h-8 rounded-md bg-black/40 border border-white/10 px-2 text-[12px] outline-none" />
                  ×
                  <input aria-label="Yükseklik" value={custom.h} onChange={(e) => setCustom({ ...custom, h: e.target.value })} onBlur={() => setCustom({ ...custom, h: num(custom.h, 16, 7680) })} onKeyDown={(e) => e.stopPropagation()} className="w-20 h-8 rounded-md bg-black/40 border border-white/10 px-2 text-[12px] outline-none" />
                  <span>piksel</span>
                </div>
              )}
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-white/60">Kare hızı</div>
              <Segmented value={fps} onChange={setFps} options={[[24, '24'], [30, '30'], [60, '60'], [120, '120'], [144, '144']]} />
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-white/60">Aralık</div>
              <Segmented value={rangeMode} onChange={setRangeMode} options={[['all', 'Tüm proje'], ...(selectionRange ? [['selection', selectionLabel]] : []), ['custom', 'Özel']]} />
              {rangeMode === 'custom' && (
                <div className="flex items-center gap-2 pt-1 text-[11px] text-white/60">
                  <input aria-label="Başlangıç (saniye)" value={customRange.start} onChange={(e) => setCustomRange({ ...customRange, start: e.target.value })} onBlur={() => setCustomRange({ ...customRange, start: num(customRange.start, 0, total) })} onKeyDown={(e) => e.stopPropagation()} className="w-20 h-8 rounded-md bg-black/40 border border-white/10 px-2 text-[12px] outline-none" />
                  –
                  <input aria-label="Bitiş (saniye)" value={customRange.end} onChange={(e) => setCustomRange({ ...customRange, end: e.target.value })} onBlur={() => setCustomRange({ ...customRange, end: num(customRange.end, 0, total) })} onKeyDown={(e) => e.stopPropagation()} className="w-20 h-8 rounded-md bg-black/40 border border-white/10 px-2 text-[12px] outline-none" />
                  <span>saniye</span>
                </div>
              )}
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-white/60">Kalite</div>
              <Segmented value={quality} onChange={setQuality} options={[['medium', 'Orta'], ['high', 'Yüksek'], ['max', 'En yüksek']]} />
            </div>
            <div className="text-[11px] text-white/50">
              {size.w}×{size.h} · {fmtTime(dur)} · {format === 'mp4' && separateTracks && targetMb === 0 && audioTrackCount > 0 ? 'H.264 + çok izli AAC (MKV)' : format === 'mp4' ? 'H.264 + AAC (MP4)' : format === 'webm' ? 'VP9 + Opus (WebM)' : format === 'gif' ? `GIF ${gifWidth}px · 15 FPS` : format.toUpperCase()}
              {targetMb > 0 && (format === 'mp4' || format === 'webm') ? ` · en fazla ${targetMb} MB` : ''}
            </div>
            <button disabled={dur <= 0} onClick={start} className="w-full h-10 rounded-lg bg-brand-400 hover:bg-[#d4ff4a] text-black font-bold text-[13px] disabled:opacity-40">Dışa aktar</button>
          </>
        )}

        {state.phase === 'running' && (
          <>
            <div className="text-[12px] text-white/70 flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> {stageLabel}</div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div className="h-full bg-brand-400 transition-[width]" style={{ width: `${Math.round(pct * 100)}%` }} />
            </div>
            <div className="flex justify-between text-[11px] text-white/50 font-mono">
              <span>{state.frame != null ? `${state.frame} / ${state.frames} kare` : ''}</span>
              <span>{state.eta != null ? `~${Math.ceil(state.eta)} sn kaldı` : `${Math.round(pct * 100)}%`}</span>
            </div>
            <button onClick={cancel} className="w-full h-9 rounded-lg bg-white/10 hover:bg-white/15 text-[12px] font-semibold">İptal</button>
          </>
        )}

        {state.phase === 'done' && (
          <>
            <div className="flex items-center gap-3 p-3 rounded-lg bg-emerald-500/10 ring-1 ring-emerald-500/30">
              <Check className="w-5 h-5 text-emerald-400" />
              <div className="text-[12px]">{format === 'mp3' || format === 'wav' ? 'Ses dosyası hazır.' : 'Video hazır ve kütüphanene eklendi.'}</div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => editorApi.reveal(state.clip.path)} className="h-9 rounded-lg bg-white/10 hover:bg-white/15 text-[12px] font-semibold flex items-center justify-center gap-1.5"><FolderOpen className="w-3.5 h-3.5" /> Klasörde göster</button>
              <button onClick={onClose} className="h-9 rounded-lg bg-brand-400 text-black text-[12px] font-bold">Tamam</button>
            </div>
          </>
        )}

        {state.phase === 'error' && (
          <>
            <div className="p-3 rounded-lg bg-red-500/10 ring-1 ring-red-500/30 text-[12px] text-red-300 whitespace-pre-wrap max-h-40 overflow-auto">{state.error}</div>
            <button onClick={() => setState({ phase: 'setup' })} className="w-full h-9 rounded-lg bg-white/10 hover:bg-white/15 text-[12px] font-semibold">Geri dön</button>
          </>
        )}
    </Dialog>
  );
}
