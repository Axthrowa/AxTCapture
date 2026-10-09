// Görüntü çözümleme (tarayıcıda, küçük gri karelerle):
// - analyzeFocus: hareketin yoğunlaştığı nokta (otomatik yeniden çerçeveleme için)
// - trackRegion: seçili bölgeyi kareler boyunca izler (takipli bulanıklaştırma maskesi için)

const W = 160;
const H = 90;

function frameGrabber(url) {
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.preload = 'auto';
  video.src = url;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const ready = new Promise((resolve, reject) => {
    video.addEventListener('loadeddata', resolve, { once: true });
    video.addEventListener('error', () => reject(new Error('Video açılamadı.')), { once: true });
  });
  return {
    async gray(t) {
      await ready;
      await new Promise((resolve) => {
        const done = () => resolve();
        video.addEventListener('seeked', done, { once: true });
        video.currentTime = Math.max(0, Math.min(t, (video.duration || t) - 0.01));
        setTimeout(done, 1500);
      });
      ctx.drawImage(video, 0, 0, W, H);
      const rgba = ctx.getImageData(0, 0, W, H).data;
      const g = new Float32Array(W * H);
      for (let i = 0; i < g.length; i++) g[i] = rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114;
      return g;
    },
    dispose() {
      video.removeAttribute('src');
      video.load();
    },
  };
}

function smooth(points, key, radius = 2) {
  return points.map((p, i) => {
    let acc = 0;
    let n = 0;
    for (let k = Math.max(0, i - radius); k <= Math.min(points.length - 1, i + radius); k++) {
      acc += points[k][key];
      n++;
    }
    return { ...p, [key]: acc / n };
  });
}

/**
 * Kaynak [from, to] aralığında her `step` saniyede hareket merkezini bulur.
 * Dönen: [{ t (kaynak sn), x, y (0..1) }]; hareket yoksa merkez (0.5).
 */
export async function analyzeFocus(url, from, to, step = 0.5, onProgress) {
  const grab = frameGrabber(url);
  const out = [];
  try {
    let prev = await grab.gray(from);
    for (let t = from + step; t <= to + 1e-3; t += step) {
      const cur = await grab.gray(t);
      let sx = 0;
      let sy = 0;
      let sw = 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const d = Math.abs(cur[y * W + x] - prev[y * W + x]);
          if (d < 18) continue;
          sx += x * d;
          sy += y * d;
          sw += d;
        }
      }
      const last = out[out.length - 1];
      out.push(sw > W * H * 0.5 ? { t, x: sx / sw / W, y: sy / sw / H } : { t, x: last?.x ?? 0.5, y: last?.y ?? 0.5 });
      prev = cur;
      onProgress?.((t - from) / Math.max(1e-3, to - from));
    }
  } finally {
    grab.dispose();
  }
  return smooth(smooth(out, 'x', 3), 'y', 3);
}

/**
 * rect: [x, y, w, h] (0..1, kaynak karesinde). Her `step` saniyede bölgenin yeni yerini
 * küçük bir arama penceresinde mutlak fark toplamıyla (SAD) bulur.
 * Dönen: [{ t (kaynak sn), x, y }] — bölgenin sol üst köşesi (0..1).
 */
export async function trackRegion(url, from, to, rect, step = 1 / 10, onProgress) {
  const grab = frameGrabber(url);
  const pw = Math.max(4, Math.round(rect[2] * W));
  const ph = Math.max(4, Math.round(rect[3] * H));
  let px = Math.round(rect[0] * W);
  let py = Math.round(rect[1] * H);
  const out = [{ t: from, x: rect[0], y: rect[1] }];
  const range = 8;
  try {
    const first = await grab.gray(from);
    const patch = new Float32Array(pw * ph);
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) patch[y * pw + x] = first[Math.min(H - 1, py + y) * W + Math.min(W - 1, px + x)];
    for (let t = from + step; t <= to + 1e-3; t += step) {
      const frame = await grab.gray(t);
      let best = Infinity;
      let bx = px;
      let by = py;
      for (let dy = -range; dy <= range; dy++) {
        for (let dx = -range; dx <= range; dx++) {
          const ox = px + dx;
          const oy = py + dy;
          if (ox < 0 || oy < 0 || ox + pw > W || oy + ph > H) continue;
          let sad = 0;
          for (let y = 0; y < ph && sad < best; y++) {
            const row = (oy + y) * W + ox;
            for (let x = 0; x < pw; x++) sad += Math.abs(frame[row + x] - patch[y * pw + x]);
          }
          if (sad < best) {
            best = sad;
            bx = ox;
            by = oy;
          }
        }
      }
      px = bx;
      py = by;
      out.push({ t, x: px / W, y: py / H });
      onProgress?.((t - from) / Math.max(1e-3, to - from));
    }
  } finally {
    grab.dispose();
  }
  return smooth(smooth(out, 'x', 1), 'y', 1);
}
