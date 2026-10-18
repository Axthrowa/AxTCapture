import { speedAt } from './ramp';
import { peaksFor } from '../assets';
// Önizleme oynatıcısı: saat, medya eşitleme, ses kazancı ve kare çizimi.
import { createGL, composeFrame } from './compose';
import { Sources } from './media';
import { projectDuration, sourceTime, itemEnd, hasTimedSource } from '../model';
import { liveItem } from './keyframes';

export class Player {
  constructor(canvas, { onTime, onState, onError, onRender } = {}) {
    this.onRender = onRender;
    this.canvas = canvas;
    this.gl = createGL(canvas, { preserve: true });
    // GPU bağlamı geri gelince kareyi yeniden çiz (dokular kendiliğinden yeniden yüklenir)
    this.gl.onRestore = () => { this.lastErr = ''; this.dirty = true; };
    this.onTime = onTime;
    this.onState = onState;
    this.onError = onError;
    this.project = null;
    this.time = 0;
    this.playing = false;
    this.loopEnd = null;
    this.rate = 1; // JKL: oynatma hızı (negatif = geri)
    this.audioCtx = null;
    this.master = null;
    this.masterVolume = 1;
    try {
      this.audioCtx = new AudioContext();
      this.master = this.audioCtx.createGain();
      this.analyser = this.audioCtx.createAnalyser();
      this.master.connect(this.analyser);
      this.analyser.connect(this.audioCtx.destination);
    } catch (e) {
      this.audioCtx = null;
    }
    const audio = this.audioCtx ? { ctx: this.audioCtx, master: this.master } : null;
    this.sources = new Sources({ mode: 'preview', audio, onFrame: () => this.requestRender() });
    this.sources.bind(this.gl);
    this.dirty = true;
    this.raf = 0;
    this.lastErr = '';
    this.tick = this.tick.bind(this);
    this.raf = requestAnimationFrame(this.tick);
  }

  ensureAudio() {
    if (this.audioCtx && this.audioCtx.state === 'suspended') this.audioCtx.resume().catch(() => {});
  }

  setMasterVolume(v) {
    this.masterVolume = v;
    if (this.master) this.master.gain.value = v;
  }

  setProject(project) {
    this.project = project;
    this.sources.prune(project);
    this.dirty = true;
  }

  resize(w, h) {
    this.gl.resize(w, h);
    this.dirty = true;
  }

  requestRender() {
    this.dirty = true;
  }

  duration() {
    return this.project ? projectDuration(this.project) : 0;
  }

  play() {
    if (!this.project) return;
    this.ensureAudio();
    const dur = this.duration();
    if (this.rate > 0 && this.time >= dur - 0.01) this.time = 0;
    this.playing = true;
    this.clockStart = performance.now();
    this.clockBase = this.time;
    this.onState?.(true);
  }

  // JKL mekiği: hız değişince saat tabanı yenilenir
  setRate(rate) {
    this.rate = rate || 1;
    if (this.playing) {
      this.clockStart = performance.now();
      this.clockBase = this.time;
    }
    this.syncMedia(true);
  }

  pause() {
    this.playing = false;
    this.rate = 1;
    this.sources.pauseAll();
    this.onState?.(false);
    this.dirty = true;
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(t) {
    this.time = Math.max(0, t);
    if (this.playing) {
      this.clockStart = performance.now();
      this.clockBase = this.time;
    }
    this.syncMedia(true);
    this.dirty = true;
    this.onTime?.(this.time);
  }

  needed(item, t) {
    if (t >= item.start - 0.6 && t < itemEnd(item) + 0.05) return true;
    // geçiş penceresi: sonraki öğenin geçişi bu öğenin sonunu kullanıyor olabilir
    const next = this.project.items.find((x) => x.trackId === item.trackId && x.transitionIn?.type && Math.abs(x.start - itemEnd(item)) < 0.02);
    if (next) {
      const d = (next.transitionIn.duration || 0.6) / 2;
      if (t >= item.start && t < itemEnd(item) + d) return true;
    }
    return false;
  }

  syncMedia(forceSeek = false) {
    const p = this.project;
    if (!p) return;
    const t = this.time;
    const anySolo = p.tracks.some((tr) => tr.solo && tr.kind === 'audio');
    for (const item of p.items) {
      if (!hasTimedSource(item)) continue;
      const track = p.tracks.find((tr) => tr.id === item.trackId);
      const needed = this.needed(item, t);
      const entry = needed ? this.sources.element(item) : this.sources.els.get(item.id);
      if (!entry) continue;
      const el = entry.el;
      if (!needed) {
        if (!el.paused) el.pause();
        continue;
      }
      const target = this.sources.videoTarget(item, t);
      const inside = t >= item.start && t < itemEnd(item) + (item.type === 'video' ? 0.5 : 0);
      const activeAudio = t >= item.start && t < itemEnd(item);
      // ses kazancı
      const silenced = item.disabled || item.muted || track?.muted || (anySolo && !(track?.solo && track.kind === 'audio'));
      const heard = item.keyframes?.volume?.length ? liveItem(item, t - item.start) : item;
      let vol = silenced ? 0 : (heard.volume ?? 1) * (track?.volume ?? 1);
      if (activeAudio) {
        const local = t - item.start;
        if (item.fadeIn > 0 && local < item.fadeIn) vol *= local / item.fadeIn;
        if (item.fadeOut > 0 && item.duration - local < item.fadeOut) vol *= Math.max(0, (item.duration - local) / item.fadeOut);
      } else vol = 0;
      if (item.freeze) vol = 0;
      // Konuşma/oyun sesi yükselince müzik kısılır (dışa aktarmadaki sidechain'in önizlemesi)
      if (item.duck > 0 && activeAudio) vol *= 1 - item.duck * 0.85 * this.otherLevel(item, t);
      this.sources.setVolume(entry, vol);
      this.sources.setFx?.(entry, item.audioFx);
      el.preservesPitch = item.preservePitch !== false;
      if (this.playing && this.rate > 0 && inside && !item.freeze && t >= item.start) {
        const rate = Math.max(0.0625, Math.min(16, speedAt(item, t - item.start) * this.rate));
        if (Math.abs(el.playbackRate - rate) > 0.001) el.playbackRate = rate;
        if (Math.abs(el.currentTime - target) > 0.25 || forceSeek) { entry.seekTarget = target; el.currentTime = Math.max(0, target); }
        if (el.paused) el.play().catch(() => {});
      } else {
        if (!el.paused) el.pause();
        const tol = this.playing ? 0.3 : 1 / 120;
        const already = entry.seekTarget !== undefined && Math.abs(entry.seekTarget - target) < 1e-4;
        if ((Math.abs(el.currentTime - target) > tol && !already) || (forceSeek && !this.playing)) {
          if (!el.seeking || forceSeek) {
            entry.seekTarget = target;
            el.currentTime = Math.max(0, target);
          }
        }
      }
    }
  }

  // Kısılan öğe dışındaki etkin seslerin o anki düzeyi (0..1), dalga formu önbelleğinden
  otherLevel(self, t) {
    let level = 0;
    for (const other of this.project.items) {
      if (other.id === self.id || other.duck > 0 || other.muted || other.freeze) continue;
      if (other.type !== 'audio' && other.type !== 'video') continue;
      if (t < other.start || t >= itemEnd(other)) continue;
      const peaks = peaksFor(other.media?.path, other.type === 'audio' ? other.stream || 0 : 0);
      if (!peaks) continue;
      const i = Math.floor(sourceTime(other, t) * 50);
      let peak = 0;
      for (let k = Math.max(0, i - 5); k <= i + 5 && k < peaks.length; k++) peak = Math.max(peak, peaks[k]);
      level = Math.max(level, Math.min(1, Math.max(0, (peak / 255 - 0.08) / 0.3)) * (other.volume ?? 1));
    }
    return Math.min(1, level);
  }

  tick(now) {
    this.raf = requestAnimationFrame(this.tick);
    if (!this.project) return;
    if (this.playing) {
      const dur = this.duration();
      this.time = this.clockBase + ((now - this.clockStart) / 1000) * this.rate;
      const end = this.loopEnd ?? dur;
      if (this.time >= end) {
        this.time = end;
        this.pause();
      } else if (this.time <= 0) {
        this.time = 0;
        this.pause();
      }
      this.syncMedia();
      this.onTime?.(this.time);
      this.dirty = true;
    }
    if (!this.dirty) return;
    // Bağlam kayıpken çizme: hata göstermeden geri gelmesini bekle
    if (this.gl.isLost?.()) return;
    this.dirty = false;
    try {
      if (!this.playing) this.syncMedia();
      this.sources.geo.clear();
      composeFrame(this.gl, this.project, this.time, this.sources);
      this.lastErr = '';
      this.onRender?.();
    } catch (e) {
      if (String(e) !== this.lastErr) {
        this.lastErr = String(e);
        console.error(e);
        this.onError?.(String(e.message || e));
      }
    }
  }

  // Ses ölçer (0..1)
  level() {
    if (!this.analyser) return 0;
    const buf = new Uint8Array(this.analyser.fftSize);
    this.analyser.getByteTimeDomainData(buf);
    let peak = 0;
    for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
    return peak / 128;
  }

  snapshotBlob(type = 'image/png') {
    composeFrame(this.gl, this.project, this.time, this.sources);
    return new Promise((resolve) => this.canvas.toBlob(resolve, type, 0.95));
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.sources.dispose();
    this.gl.dispose();
    this.audioCtx?.close();
  }
}

export { sourceTime };
