import { hasRamp, rampChunks, sourceLength } from './ramp';
// Dışa aktarma: her kare WebGL ile çizilir, WebCodecs (H.264) ile kodlanır, ses ffmpeg ile miksajlanır.
import { createGL, composeFrame } from './compose';
import { Sources } from './media';
import { editorApi, fileUrl } from '../api';
import { frameSize, projectDuration, itemEnd } from '../model';
import { hasKeyframes } from './keyframes';

function bitrateFor(w, h, fps, quality) {
  const base = (w * h * fps) / (1920 * 1080 * 60);
  const q = quality === 'max' ? 40e6 : quality === 'high' ? 24e6 : quality === 'medium' ? 14e6 : 8e6;
  return Math.round(Math.max(2e6, q * Math.max(0.35, base)));
}

async function pickEncoderConfig(w, h, fps, bitrate) {
  if (typeof VideoEncoder === 'undefined') return null;
  const codecs = ['avc1.640034', 'avc1.640033', 'avc1.64002A', 'avc1.4D4034', 'avc1.42E034'];
  for (const accel of ['prefer-hardware', 'no-preference', 'prefer-software']) {
    for (const codec of codecs) {
      const config = {
        codec,
        width: w,
        height: h,
        bitrate,
        framerate: fps,
        hardwareAcceleration: accel,
        latencyMode: 'quality',
        bitrateMode: 'variable',
        avc: { format: 'annexb' },
      };
      try {
        const res = await VideoEncoder.isConfigSupported(config);
        if (res.supported) return res.config || config;
      } catch (e) { /* sıradaki */ }
    }
  }
  return null;
}

export function audioEntries(project) {
  const out = [];
  const anySolo = project.tracks.some((t) => t.solo && t.kind === 'audio');
  for (const item of project.items) {
    if (item.type !== 'video' && item.type !== 'audio') continue;
    const track = project.tracks.find((t) => t.id === item.trackId);
    if (item.disabled || item.muted || track?.muted || track?.hidden || item.freeze) continue;
    if (anySolo && !(track?.solo && track.kind === 'audio')) continue;
    if (item.type === 'video' && item.media?.hasAudio === false) continue;
    const volume = (item.volume ?? 1) * (track?.volume ?? 1);
    if (volume <= 0) continue;
    const base = {
      path: item.media.path,
      // Ayrı ses izi (0:a:N); videonun kendi sesi her zaman ilk (karışık) akıştır
      stream: item.type === 'audio' ? item.stream || 0 : 0,
      // Çok izli dışa aktarmada hedef iz: zaman çizelgesindeki iz adı (videonun kendi sesi "Video")
      group: item.type === 'audio' ? track?.name || 'Ses' : 'Video',
      preservePitch: item.preservePitch !== false,
      volume,
      volumePoints: hasKeyframes(item, 'volume')
        ? (item.keyframes.volume || []).map((k) => ({ t: k.t, v: Math.max(0, k.v) * (track?.volume ?? 1) }))
        : [],
      fx: item.audioFx || {},
      duck: item.duck || 0,
    };
    if (hasRamp(item)) {
      // Hız rampası: sabit hızlı kısa parçalar (parçalı atempo)
      const chunks = rampChunks(item);
      chunks.forEach((c, i) => out.push({
        ...base,
        start: item.start + c.a,
        duration: c.b - c.a,
        inPoint: c.inPoint,
        speed: c.speed,
        fadeIn: i === 0 ? item.fadeIn || 0 : 0,
        fadeOut: i === chunks.length - 1 ? item.fadeOut || 0 : 0,
      }));
      continue;
    }
    out.push({
      ...base,
      start: item.start,
      duration: item.duration,
      inPoint: item.in || 0,
      speed: item.speed || 1,
      fadeIn: item.fadeIn || 0,
      fadeOut: item.fadeOut || 0,
    });
  }
  return out;
}

function neededAt(project, t) {
  const list = [];
  for (const item of project.items) {
    const track = project.tracks.find((x) => x.id === item.trackId);
    if (track?.hidden) continue;
    let end = itemEnd(item);
    const next = project.items.find((x) => x.trackId === item.trackId && x.transitionIn?.type && Math.abs(x.start - end) < 0.02);
    if (next) end += (next.transitionIn.duration || 0.6) / 2;
    let start = item.start;
    if (item.transitionIn?.type) start -= (item.transitionIn.duration || 0.6) / 2;
    if (t >= start - 1e-6 && t < end) list.push(item);
  }
  return list;
}

// Sesleri dışa aktarma aralığına göre kırpar/kaydırır
export function audioInRange(entries, r0, r1) {
  const out = [];
  for (const e of entries) {
    let { start, duration, inPoint } = e;
    const end = start + duration;
    if (end <= r0 || start >= r1) continue;
    if (start < r0) {
      const cut = r0 - start;
      inPoint += cut * (e.speed || 1);
      duration -= cut;
      start = r0;
    }
    duration = Math.min(duration, r1 - start);
    out.push({ ...e, start: start - r0, duration, inPoint, fadeIn: start > e.start ? 0 : e.fadeIn, fadeOut: start + duration < end - 1e-3 ? 0 : e.fadeOut });
  }
  return out;
}

export async function exportProject(project, { resolution = 1080, size = null, fps = 60, quality = 'high', range = null, title, game, onProgress, signal, format = 'mp4', targetMb = 0, gifWidth = 0, separateTracks = false, softSubtitles = '', subtitleLanguage = '', job = null }) {
  const total = projectDuration(project);
  const r0 = Math.max(0, range?.start ?? 0);
  const r1 = Math.min(total, range?.end ?? total);
  const duration = r1 - r0;
  if (duration <= 0.05) throw new Error('Zaman çizelgesi boş.');
  const { w, h } = size ? { w: Math.round(size.w / 2) * 2, h: Math.round(size.h / 2) * 2 } : frameSize(project.aspect, resolution);
  const frames = Math.max(1, Math.round(duration * fps));
  const report = (stage, value, extra = {}) => onProgress?.({ stage, value, ...extra });

  // 1) Ara kopyalar (her karesi anahtar kare) — hızlı ve doğru konumlama için
  const proxies = new Map();
  const videos = project.items.filter((i) => i.type === 'video' && itemEnd(i) > r0 - 1 && i.start < r1 + 1);
  for (let i = 0; i < videos.length; i++) {
    if (signal?.aborted) throw new Error('İptal edildi');
    const item = videos[i];
    const tr = Math.max(item.transitionIn?.duration || 0, 0.6);
    const sp = item.freeze ? 0 : Math.max(item.speed || 1, ...(item.ramp || []).map((r) => r.v));
    const start = Math.max(0, (item.in || 0) - tr * sp - 0.2);
    const end = Math.min(item.media?.duration || 1e9, (item.in || 0) + (item.freeze ? 0 : sourceLength(item)) + tr * sp + 0.6);
    report('proxy', i / videos.length, { label: `Hazırlanıyor: ${item.name}` });
    const box = Math.max(w, h);
    const res = await editorApi.proxy(item.media.path, start, Math.max(end, start + 0.2), box, box);
    proxies.set(item.id, { url: fileUrl(res.path), offset: res.offset });
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const gl = createGL(canvas, { preserve: true });
  gl.resize(w, h);
  const sources = new Sources({ mode: 'export', proxies });
  sources.bind(gl);

  const bitrate = bitrateFor(w, h, fps, quality);
  const config = await pickEncoderConfig(w, h, fps, bitrate);
  const mode = config ? 'h264' : 'jpeg';
  const token = await editorApi.renderBegin({ width: w, height: h, fps, mode, quality });

  let pending = [];
  let pendingBytes = 0;
  let sendChain = Promise.resolve();
  let sendError = null;
  const flushSend = (force = false) => {
    if (!pendingBytes || (!force && pendingBytes < 4 * 1024 * 1024)) return;
    const buf = new Uint8Array(pendingBytes);
    let o = 0;
    for (const p of pending) { buf.set(p, o); o += p.length; }
    pending = [];
    pendingBytes = 0;
    sendChain = sendChain.then(() => editorApi.renderChunk(token, buf)).catch((e) => { sendError = e; });
  };
  const push = (bytes) => {
    pending.push(bytes);
    pendingBytes += bytes.length;
    flushSend();
  };

  let encoder = null;
  let encError = null;
  if (config) {
    encoder = new VideoEncoder({
      output: (chunk) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        push(data);
      },
      error: (e) => { encError = e; },
    });
    encoder.configure(config);
  }

  const started = performance.now();
  try {
    for (let f = 0; f < frames; f++) {
      if (signal?.aborted) throw new Error('İptal edildi');
      if (encError) throw encError;
      if (sendError) throw sendError;
      const t = r0 + f / fps;
      await sources.prepare(project, t, neededAt(project, t));
      composeFrame(gl, project, t, sources);
      if (encoder) {
        const frame = new VideoFrame(canvas, { timestamp: Math.round((f * 1e6) / fps), duration: Math.round(1e6 / fps) });
        encoder.encode(frame, { keyFrame: f % (fps * 2) === 0 });
        frame.close();
        while (encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 2));
      } else {
        const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality === 'max' ? 0.97 : 0.92));
        const bytes = new Uint8Array(await blob.arrayBuffer());
        push(bytes);
        flushSend(true);
        await sendChain;
      }
      if (f % 3 === 0) {
        const elapsed = (performance.now() - started) / 1000;
        const eta = f > 5 ? (elapsed / f) * (frames - f) : null;
        report('render', f / frames, { frame: f, frames, eta });
      }
      if (f % 20 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    if (encoder) {
      await encoder.flush();
      encoder.close();
    }
    flushSend(true);
    await sendChain;
    if (sendError) throw sendError;
    report('mux', 1, { label: 'Ses miksajlanıyor ve dosya yazılıyor…' });
    const clip = await editorApi.renderFinish({
      token,
      audio: audioInRange(audioEntries(project), r0, r1),
      duration,
      fps,
      title: title || project.name,
      game: game || '',
      format,
      targetMb,
      gifWidth,
      separateTracks,
      softSubtitles,
      subtitleLanguage,
      job,
    });
    return clip;
  } catch (e) {
    try { encoder?.close(); } catch (x) { /* yok */ }
    editorApi.renderCancel(token).catch(() => {});
    throw e;
  } finally {
    sources.dispose();
    gl.dispose();
  }
}

// Tek kareyi tam çözünürlükte PNG olarak verir
export async function renderStill(project, t, resolution = 1080) {
  const { w, h } = frameSize(project.aspect, resolution);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const gl = createGL(canvas, { preserve: true });
  gl.resize(w, h);
  const sources = new Sources({ mode: 'export' });
  sources.bind(gl);
  try {
    await sources.prepare(project, t, neededAt(project, t));
    // görseller/gif'ler yüklensin diye iki kez çiz
    composeFrame(gl, project, t, sources);
    await new Promise((r) => setTimeout(r, 30));
    await sources.prepare(project, t, neededAt(project, t));
    composeFrame(gl, project, t, sources);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    sources.dispose();
    gl.dispose();
  }
}
