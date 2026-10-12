// FAZ C2: yeşil ekran videosunda anahtar rengi otomatik bul.
// İlk karelerin dört köşesinden ve kenar şeritlerinden örnek alınır; en baskın doygun renk
// (yeşil / mavi / macenta…) anahtar olur. Arka plan siyahsa "luma" karışımı önerilir.

const W = 96;
const H = 54;

// rgba: Uint8ClampedArray (W*H*4). Kenar piksellerinden karar verir.
export function classifyKey(rgba, w = W, h = H) {
  const samples = [];
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.12));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= band && x < w - band && y >= band && y < h - band) continue;
      const i = (y * w + x) * 4;
      samples.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
    }
  }
  if (!samples.length) return null;
  // kabaca nicemle, en kalabalık kovayı al
  const buckets = new Map();
  for (const [r, g, b] of samples) {
    const key = `${r >> 5},${g >> 5},${b >> 5}`;
    const e = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
    e.n += 1; e.r += r; e.g += g; e.b += b;
    buckets.set(key, e);
  }
  const top = [...buckets.values()].sort((a, b) => b.n - a.n)[0];
  const r = top.r / top.n;
  const g = top.g / top.n;
  const b = top.b / top.n;
  const share = top.n / samples.length;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const sat = mx > 0 ? (mx - mn) / mx : 0;
  if (mx < 40) return { mode: 'luma', color: '#000000', share };
  if (sat < 0.25 || share < 0.18) return null; // belirgin düz zemin yok
  const hex = `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  return { mode: 'chroma', color: hex, share };
}

export async function detectKeyColor(url) {
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.preload = 'auto';
  video.src = url;
  try {
    await new Promise((resolve, reject) => {
      video.addEventListener('loadeddata', resolve, { once: true });
      video.addEventListener('error', () => reject(new Error('Video açılamadı.')), { once: true });
      setTimeout(() => reject(new Error('zaman aşımı')), 8000);
    });
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const at = Math.min(0.3, (video.duration || 1) * 0.1);
    await new Promise((resolve) => {
      video.addEventListener('seeked', resolve, { once: true });
      video.currentTime = at;
      setTimeout(resolve, 1500);
    });
    ctx.drawImage(video, 0, 0, W, H);
    return classifyKey(ctx.getImageData(0, 0, W, H).data);
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}
