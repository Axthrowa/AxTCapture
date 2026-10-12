// Efekt / filtre / geçiş önizleme küçük resimleri (örnek kare üzerinde gerçek shader ile).
import { createGL } from './compose';
import { EFFECT_MAP, defaultParams } from './effects';
import { gradeUniforms } from './filters';

let shared = null;
const cache = new Map();

function sampleCanvas(seed = 0) {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 180;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 180);
  g.addColorStop(0, seed ? '#3a1c71' : '#5ab3ff');
  g.addColorStop(0.6, seed ? '#d76d77' : '#bfe6ff');
  g.addColorStop(1, seed ? '#ffaf7b' : '#e8d9b5');
  x.fillStyle = g;
  x.fillRect(0, 0, 320, 180);
  x.fillStyle = seed ? '#1b1035' : '#2f5d3a';
  x.beginPath();
  x.moveTo(0, 150); x.lineTo(70, 95); x.lineTo(130, 140); x.lineTo(210, 70); x.lineTo(320, 140); x.lineTo(320, 180); x.lineTo(0, 180);
  x.fill();
  x.fillStyle = seed ? '#ffe066' : '#ffd23f';
  x.beginPath();
  x.arc(250, 48, 22, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = '#ffffff';
  x.font = 'bold 30px "Segoe UI", sans-serif';
  x.fillText(seed ? 'B' : 'AxT', 24, 52);
  return c;
}

function getShared() {
  if (shared) {
    // GPU bağlamı yeniden kurulduysa örnek dokuyu tekrar yükle
    if (shared.b.gen !== shared.gl.gen) { shared.gl.upload(shared.b, sampleCanvas(1)); shared.frameKey = null; cache.clear(); }
    return shared;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 108;
  const gl = createGL(canvas, { preserve: true });
  gl.resize(192, 108);
  shared = { gl, canvas, a: {}, b: {}, frameKey: null };
  gl.upload(shared.b, sampleCanvas(1));
  return shared;
}

// frameSource: canvas / video (önizleme karesi); yoksa örnek görsel
export function setThumbSource(frameSource, key) {
  const s = getShared();
  const k = key || 'sample';
  if (s.frameKey === k) return;
  s.frameKey = k;
  try {
    s.gl.upload(s.a, frameSource || sampleCanvas(0));
  } catch (e) {
    s.gl.upload(s.a, sampleCanvas(0));
  }
  cache.clear();
}

function finish(s, out) {
  s.gl.run('copy', {}, [out], null);
  s.gl.release(out);
  return s.canvas.toDataURL('image/jpeg', 0.8);
}

export function thumb(kind, id) {
  const s = getShared();
  if (!s.frameKey) setThumbSource(null, 'sample');
  const key = `${kind}:${id}:${s.frameKey}`;
  if (cache.has(key)) return cache.get(key);
  const gl = s.gl;
  let url = '';
  try {
    const base = gl.pass('copy', {}, [s.a]);
    if (kind === 'effect') {
      const def = EFFECT_MAP[id];
      const ctx = { scale: 0.18, time: 0.4, local: 0.4, progress: 0.4, duration: 1, width: gl.width, height: gl.height };
      const params = defaultParams(def);
      if (id === 'chromaKey') params.color = '#5ab3ff';
      const out = def.apply(gl, base, params, ctx);
      if (out !== base) gl.release(base);
      // saydam alanlar dama deseni gibi görünsün diye koyu zemine bas
      const bg = gl.acquire();
      gl.clear(bg, 0.09, 0.09, 0.1, 1);
      gl.run('copy', {}, [out], bg, { blend: true });
      gl.release(out);
      url = finish(s, bg);
    } else if (kind === 'filter') {
      const out = gl.pass('grade', gradeUniforms(null, { name: id, intensity: 1 }), [base]);
      gl.release(base);
      url = finish(s, out);
    } else if (kind === 'transition') {
      const out = gl.pass(`tr_${id}`, { uProgress: 0.45, uRatio: 16 / 9, uSeed: 0.3 }, [base, s.b]);
      gl.release(base);
      url = finish(s, out);
    }
  } catch (e) {
    console.warn('[thumb]', kind, id, e);
  }
  cache.set(key, url);
  return url;
}

// FAZ E2: üzerine gelince A→B örnek animasyonu — paylaşılan GL bağlamında çizip hedef 2D tuvale kopyalar
export function drawTransitionFrame(id, progress, target) {
  const s = getShared();
  if (!s.frameKey) setThumbSource(null, 'sample');
  try {
    const gl = s.gl;
    const out = gl.pass(`tr_${id}`, { uProgress: Math.max(0, Math.min(1, progress)), uRatio: 16 / 9, uSeed: 0.3 }, [s.a, s.b]);
    gl.run('copy', {}, [out], null);
    gl.release(out);
    const c = target.getContext('2d');
    c.drawImage(s.canvas, 0, 0, target.width, target.height);
  } catch (e) {
    /* bağlam kaybı: bir sonraki karede tekrar dener */
  }
}
