// Medya kaynakları: video/ses öğeleri, görseller, GIF kareleri, metin/şekil rasterları.
import { rasterText, rasterShape, textIsAnimated } from './text';
import { shapeIsAnimated } from './shapes';
import { sourceTime, itemEnd } from '../model';
import { streamUrlFor } from '../assets';

export function kindFromName(name = '') {
  const ext = String(name).split('.').pop().toLowerCase();
  if (['mp4', 'mkv', 'mov', 'webm', 'avi', 'm4v', 'wmv', 'flv', 'ts'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'wma'].includes(ext)) return 'audio';
  if (ext === 'gif') return 'gif';
  if (['png', 'jpg', 'jpeg', 'webp', 'bmp', 'avif', 'svg'].includes(ext)) return 'image';
  return null;
}

const gifCache = new Map(); // url -> Promise<{frames, total}>

export function decodeGif(url) {
  if (gifCache.has(url)) return gifCache.get(url);
  const job = (async () => {
    if (typeof ImageDecoder === 'undefined') return null;
    const res = await fetch(url);
    const data = await res.arrayBuffer();
    const type = url.toLowerCase().includes('.webp') ? 'image/webp' : 'image/gif';
    const decoder = new ImageDecoder({ data, type });
    await decoder.tracks.ready;
    const track = decoder.tracks.selectedTrack;
    await decoder.completed.catch(() => {});
    const count = track.frameCount || 1;
    const frames = [];
    let at = 0;
    for (let i = 0; i < count; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      const bmp = await createImageBitmap(image);
      const dur = Math.max(0.02, (image.duration || 100000) / 1e6);
      image.close();
      frames.push({ bmp, start: at, dur });
      at += dur;
    }
    decoder.close();
    return { frames, total: Math.max(at, 0.02) };
  })().catch((e) => {
    console.warn('[gif]', e);
    return null;
  });
  gifCache.set(url, job);
  return job;
}

const imageCache = new Map();
export function loadImage(url) {
  if (imageCache.has(url)) return imageCache.get(url);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  imageCache.set(url, p);
  return p;
}

export class Sources {
  constructor({ mode = 'preview', audio = null, proxies = null, onFrame = null } = {}) {
    this.mode = mode;
    this.audio = audio; // { ctx, master }
    this.proxies = proxies; // Map itemId -> { url, offset }
    this.onFrame = onFrame;
    this.els = new Map(); // itemId -> entry
    this.images = new Map(); // url -> { img, holder }
    this.gifs = new Map(); // url -> { data, holder, index }
    this.rasters = new Map(); // itemId -> { key, holder, size }
    this.gl = null;
    this.geo = new Map();
  }

  bind(gl) {
    this.gl = gl;
  }

  urlFor(item) {
    if (this.proxies?.has(item.id)) return this.proxies.get(item.id).url;
    // Ayrı ses izi (oyun / Discord / mikrofon): tarayıcı yalnızca ilk akışı çaldığı için akış dosyası
    if (item.type === 'audio' && item.stream != null && item.media?.path) {
      return streamUrlFor(item.media.path, item.stream, () => this.onFrame?.()) || '';
    }
    // Önizlemede büyük/uzun kayıtlar için düşük çözünürlüklü ara kopya
    if (this.mode === 'preview' && item.media?.previewUrl) return item.media.previewUrl;
    return item.media?.url;
  }

  // Önizleme ses efektleri: EQ (bas/orta/tiz), telsiz, yankı. (Gürültü azaltma, normalleştirme ve
  // ses değiştiriciler dışa aktarmada ffmpeg ile uygulanır.)
  setFx(entry, fx) {
    if (!entry.gain || !this.audio?.ctx) return;
    const key = JSON.stringify(fx || {});
    if (entry.fxKey === key) return;
    entry.fxKey = key;
    const ctx = this.audio.ctx;
    try {
      entry.node.disconnect();
      for (const n of entry.fxNodes || []) n.disconnect();
    } catch (e) { /* yok */ }
    const chain = [];
    const add = (type, freq, gain, q) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      if (gain !== undefined) f.gain.value = gain;
      if (q !== undefined) f.Q.value = q;
      chain.push(f);
    };
    if (fx?.bass) add('lowshelf', 110, fx.bass);
    if (fx?.mid) add('peaking', 1000, fx.mid, 1);
    if (fx?.treble) add('highshelf', 6000, fx.treble);
    if (fx?.voice === 'radio') {
      add('highpass', 300);
      add('lowpass', 3400);
    }
    // Mono: tek kanala indir (açık kanal sayısı 1 → iki kulağa eşit dağılır)
    if (fx?.mono) {
      const m = ctx.createGain();
      m.channelCount = 1;
      m.channelCountMode = 'explicit';
      m.channelInterpretation = 'speakers';
      chain.push(m);
    }
    if (fx?.pan && ctx.createStereoPanner) {
      const pn = ctx.createStereoPanner();
      pn.pan.value = Math.max(-1, Math.min(1, fx.pan));
      chain.push(pn);
    }
    let last = entry.node;
    for (const n of chain) {
      last.connect(n);
      last = n;
    }
    if (fx?.voice === 'echo' || fx?.voice === 'hall') {
      const delay = ctx.createDelay(1);
      delay.delayTime.value = fx.voice === 'echo' ? 0.12 : 0.05;
      const fb = ctx.createGain();
      fb.gain.value = fx.voice === 'echo' ? 0.35 : 0.45;
      last.connect(delay);
      delay.connect(fb).connect(delay);
      delay.connect(entry.gain);
      chain.push(delay, fb);
    }
    last.connect(entry.gain);
    entry.fxNodes = chain;
  }

  offsetFor(item) {
    return this.proxies?.get(item.id)?.offset || 0;
  }

  element(item) {
    let entry = this.els.get(item.id);
    const url = this.urlFor(item);
    if (entry && entry.url !== url) {
      this.disposeEntry(entry);
      this.els.delete(item.id);
      entry = null;
    }
    if (entry) return entry;
    const el = document.createElement(item.type === 'audio' ? 'audio' : 'video');
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    el.playsInline = true;
    el.muted = this.mode === 'export';
    el.src = url || '';
    entry = { el, url, holder: {}, gain: null, node: null, lastUpload: -1, ready: false };
    el.addEventListener('loadeddata', () => { entry.ready = true; this.onFrame?.(); });
    el.addEventListener('seeked', () => { this.onFrame?.(); });
    if (this.mode === 'preview' && this.audio?.ctx) {
      try {
        entry.node = this.audio.ctx.createMediaElementSource(el);
        entry.gain = this.audio.ctx.createGain();
        entry.node.connect(entry.gain).connect(this.audio.master);
      } catch (e) {
        entry.node = null;
        entry.gain = null;
      }
    }
    this.els.set(item.id, entry);
    return entry;
  }

  setVolume(entry, v) {
    if (entry.gain) {
      entry.gain.gain.value = Math.max(0, v);
      entry.el.volume = 1;
    } else {
      entry.el.volume = Math.max(0, Math.min(1, v));
    }
  }

  disposeEntry(entry) {
    try {
      entry.el.pause();
      entry.el.removeAttribute('src');
      entry.el.load();
      entry.node?.disconnect();
      entry.gain?.disconnect();
    } catch (e) { /* yok */ }
    this.gl?.deleteTexture(entry.holder);
  }

  // Projede olmayan öğeleri temizler
  prune(project) {
    const ids = new Set(project.items.map((i) => i.id));
    for (const [id, entry] of this.els) {
      if (!ids.has(id)) {
        this.disposeEntry(entry);
        this.els.delete(id);
      }
    }
    for (const [id, r] of this.rasters) {
      if (!ids.has(id)) {
        this.gl?.deleteTexture(r.holder);
        this.rasters.delete(id);
      }
    }
  }

  pauseAll() {
    for (const e of this.els.values()) if (!e.el.paused) e.el.pause();
  }

  videoTarget(item, t) {
    const dur = item.media?.duration || Infinity;
    const raw = sourceTime(item, Math.max(item.start, Math.min(t, itemEnd(item) + 5)));
    return Math.max(0, Math.min(raw, dur - 0.02)) - this.offsetFor(item);
  }

  // Dışa aktarma: t anındaki tüm videoları hedef kareye sarar
  async prepare(project, t, needed) {
    const jobs = [];
    for (const item of needed) {
      if (item.type === 'video') {
        const entry = this.element(item);
        jobs.push(this.seekExact(entry, Math.max(0, this.videoTarget(item, t))));
      } else if (item.type === 'image') {
        jobs.push(this.ensureImage(item.media.url));
      } else if (item.type === 'gif') {
        jobs.push(this.ensureGif(item.media.url));
      }
    }
    await Promise.all(jobs);
  }

  seekExact(entry, target) {
    const el = entry.el;
    return new Promise((resolve) => {
      const go = () => {
        if (Math.abs(el.currentTime - target) < 0.0005 && el.readyState >= 2) return resolve();
        let done = false;
        const fin = () => {
          if (done) return;
          done = true;
          el.removeEventListener('seeked', fin);
          clearTimeout(timer);
          if (el.requestVideoFrameCallback && el.readyState < 2) {
            el.requestVideoFrameCallback(() => resolve());
          } else resolve();
        };
        const timer = setTimeout(fin, 4000);
        el.addEventListener('seeked', fin);
        el.currentTime = target;
      };
      if (el.readyState >= 1) go();
      else {
        const onMeta = () => { el.removeEventListener('loadedmetadata', onMeta); go(); };
        el.addEventListener('loadedmetadata', onMeta);
        el.addEventListener('error', () => resolve(), { once: true });
      }
    });
  }

  async ensureImage(url) {
    if (this.images.get(url)?.img) return;
    const img = await loadImage(url);
    this.images.set(url, { img, holder: {}, uploaded: false });
  }

  async ensureGif(url) {
    if (this.gifs.get(url)?.data) return;
    const data = await decodeGif(url);
    this.gifs.set(url, { data, holder: {}, index: -1 });
  }

  get(item, t, gl, unit, st) {
    if (item.type === 'video') {
      const entry = this.element(item);
      const el = entry.el;
      if (el.readyState < 2 || !el.videoWidth || el.seeking) {
        // arama sürerken son kareyi göstermeye devam et (siyah yanıp sönmesin)
        if (entry.holder.tex && entry.holder.w && entry.holder.gen === gl.gen) return { tex: entry.holder.tex, __tex: true, w: entry.holder.w, h: entry.holder.h };
        return null;
      }
      gl.upload(entry.holder, el);
      return { ...entry.holder, tex: entry.holder.tex, __tex: true, w: el.videoWidth, h: el.videoHeight };
    }
    if (item.type === 'image') {
      const url = item.media.url;
      const rec = this.images.get(url);
      if (!rec) { this.ensureImage(url).then(() => this.onFrame?.()); return null; }
      if (!rec.img) return null;
      if (!rec.uploaded || rec.holder.gen !== gl.gen) { gl.upload(rec.holder, rec.img); rec.uploaded = true; }
      return { tex: rec.holder.tex, __tex: true, w: rec.img.naturalWidth, h: rec.img.naturalHeight };
    }
    if (item.type === 'gif') {
      const url = item.media.url;
      const rec = this.gifs.get(url);
      if (!rec) { this.ensureGif(url).then(() => this.onFrame?.()); return null; }
      if (!rec.data) {
        // ImageDecoder yoksa statik görsel
        const img = this.images.get(url);
        if (!img) { this.ensureImage(url).then(() => this.onFrame?.()); return null; }
        if (!img.img) return null;
        if (!img.uploaded || img.holder.gen !== gl.gen) { gl.upload(img.holder, img.img); img.uploaded = true; }
        return { tex: img.holder.tex, __tex: true, w: img.img.naturalWidth, h: img.img.naturalHeight };
      }
      const { frames, total } = rec.data;
      const raw = (t - item.start) * (item.speed || 1) + (item.in || 0);
      // Döngü kapalıysa son karede kalır
      let local = item.loop === false ? Math.min(raw, total - 1e-3) : raw % total;
      if (item.reverse) local = Math.max(0, total - 1e-3 - local);
      let idx = frames.findIndex((f) => local >= f.start && local < f.start + f.dur);
      if (idx < 0) idx = 0;
      if (idx !== rec.index || rec.holder.gen !== gl.gen) { gl.upload(rec.holder, frames[idx].bmp); rec.index = idx; }
      return { tex: rec.holder.tex, __tex: true, w: frames[idx].bmp.width, h: frames[idx].bmp.height };
    }
    if (item.type === 'text' || item.type === 'shape') {
      const scale = Math.max(1, Math.min(4, (item.transform?.scale || 1) * (st?.scale || 1) * (st?.sx || 1)));
      const local = Math.max(0, t - item.start);
      const animated = item.type === 'text' ? textIsAnimated(item.text) : shapeIsAnimated(item.shape);
      // Her karede yeniden çizilen efekt şekillerinde çözünürlük çarpanı sınırlı (hız)
      const k = Math.min(item.type === 'shape' && animated ? 2 : 4, Math.ceil(scale * 2) / 2);
      const key = `${JSON.stringify(item.type === 'text' ? item.text : item.shape)}|${unit.toFixed(4)}|${k}|${animated ? local.toFixed(3) : ''}`;
      let rec = this.rasters.get(item.id);
      if (!rec) { rec = { key: null, holder: {}, size: null }; this.rasters.set(item.id, rec); }
      if (rec.key !== key || rec.holder.gen !== gl.gen) {
        const r = item.type === 'text'
          ? rasterText(item.text, { unit, k, local, duration: item.duration })
          : rasterShape(item.shape, { unit, k, local, duration: item.duration });
        gl.upload(rec.holder, r.canvas, r.nearest);
        rec.key = key;
        rec.size = { width: r.width, height: r.height };
      }
      return { tex: rec.holder.tex, __tex: true, w: rec.size.width, h: rec.size.height, width: rec.size.width, height: rec.size.height };
    }
    return null;
  }

  dispose() {
    for (const e of this.els.values()) this.disposeEntry(e);
    this.els.clear();
    for (const r of this.rasters.values()) this.gl?.deleteTexture(r.holder);
    this.rasters.clear();
    for (const r of this.images.values()) this.gl?.deleteTexture(r.holder);
    for (const r of this.gifs.values()) this.gl?.deleteTexture(r.holder);
    this.images.clear();
    this.gifs.clear();
  }
}
