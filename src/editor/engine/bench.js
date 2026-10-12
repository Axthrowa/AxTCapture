// FAZ N · Önizleme performans testi: 1080p'de 5 video katmanı + 3 efektle compose hattının kare hızını ölçer.
// Video kareleri, her karede yeniden çizilen 1920x1080 tuvallerle taklit edilir (doku yükleme maliyeti dahil);
// video çözme maliyeti dahil değildir (tarayıcının donanım çözücüsü yapar).
import { createGL, composeFrame } from './compose';

export const BENCH_EFFECTS = ['glow', 'rgbSplit', 'vignette'];

/** Ölçülen kare sürelerinden özet (saf işlev). */
export function summarize(times) {
  const sorted = [...times].sort((a, b) => a - b);
  const avg = times.reduce((s, x) => s + x, 0) / Math.max(1, times.length);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || 0;
  return { frames: times.length, avgMs: avg, p95Ms: p95, fps: avg > 0 ? 1000 / avg : 0, fps95: p95 > 0 ? 1000 / p95 : 0 };
}

export function benchProject(layers = 5, effects = BENCH_EFFECTS) {
  const tracks = Array.from({ length: layers }, (_, i) => ({ id: `v${i}`, kind: 'video', name: `Video ${i + 1}` }));
  const items = tracks.map((tk, i) => ({
    id: `b${i}`,
    type: 'video',
    trackId: tk.id,
    start: 0,
    duration: 60,
    in: 0,
    speed: 1,
    media: { url: '', w: 1920, h: 1080 },
    // alt katman tam ekran, üsttekiler küçülüp kayık (resim içinde resim, karışım maliyeti)
    transform: i === 0 ? { x: 0.5, y: 0.5, scale: 1 } : { x: 0.2 + i * 0.15, y: 0.3 + (i % 2) * 0.35, scale: 0.45, rotation: i * 3 },
    effects: i === layers - 1 ? effects.map((type, k) => ({ id: `fx${k}`, type })) : [],
  }));
  return { background: '#000000', tracks, items, width: 1920, height: 1080, fps: 60 };
}

export async function runPreviewBenchmark({ width = 1920, height = 1080, layers = 5, effects = BENCH_EFFECTS, frames = 240, onProgress } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const gl = createGL(canvas);
  gl.resize(width, height);
  const project = benchProject(layers, effects);
  const frameCanvases = project.items.map(() => {
    const c = document.createElement('canvas');
    c.width = 1920;
    c.height = 1080;
    return { c, ctx: c.getContext('2d'), holder: {} };
  });
  const sources = {
    get(item, t) {
      const idx = Number(item.id.slice(1));
      const f = frameCanvases[idx];
      // her karede değişen içerik: gerçek video gibi doku her karede yeniden yüklenir
      f.ctx.fillStyle = `hsl(${(idx * 70 + t * 90) % 360} 60% 35%)`;
      f.ctx.fillRect(0, 0, 1920, 1080);
      f.ctx.fillStyle = '#fff';
      f.ctx.fillRect((t * 600 + idx * 200) % 1800, 400 + idx * 60, 120, 120);
      gl.upload(f.holder, f.c);
      return { ...f.holder, tex: f.holder.tex, __tex: true, w: 1920, h: 1080 };
    },
  };
  const raw = gl.gl;
  const px = new Uint8Array(4);
  const sync = () => raw.readPixels(0, 0, 1, 1, raw.RGBA, raw.UNSIGNED_BYTE, px); // GPU'nun kareyi bitirmesini bekle
  // ısınma (gölgelendirici derleme, doku ayırma)
  for (let i = 0; i < 10; i++) composeFrame(gl, project, i / 60, sources);
  sync();
  const times = [];
  for (let i = 0; i < frames; i++) {
    const t0 = performance.now();
    composeFrame(gl, project, i / 60, sources);
    sync();
    times.push(performance.now() - t0);
    if (i % 30 === 0) {
      onProgress?.(i / frames);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  const info = raw.getExtension('WEBGL_debug_renderer_info');
  const renderer = info ? raw.getParameter(info.UNMASKED_RENDERER_WEBGL) : raw.getParameter(raw.RENDERER);
  try { raw.getExtension('WEBGL_lose_context')?.loseContext(); } catch {}
  return { ...summarize(times), width, height, layers, effects, renderer };
}
