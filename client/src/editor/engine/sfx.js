// Dahili ses efektleri: tamamı Web Audio ile sentezlenir (telifsiz, uygulamaya özgü).

function noiseBuffer(ctx, seconds) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < len; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    d[i] = (seed / 0x7fffffff) * 2 - 1;
  }
  return b;
}

function env(ctx, node, t0, a, peak, d, end = 0.0001) {
  node.gain.setValueAtTime(0.0001, t0);
  node.gain.exponentialRampToValueAtTime(peak, t0 + Math.max(0.001, a));
  node.gain.exponentialRampToValueAtTime(end, t0 + a + d);
}

function osc(ctx, type, f0, t0, dur, out, { f1 = null, gain = 0.5, attack = 0.005, ramp = 'exp' } = {}) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  if (f1) {
    if (ramp === 'exp') o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    else o.frequency.linearRampToValueAtTime(f1, t0 + dur);
  }
  const g = ctx.createGain();
  env(ctx, g, t0, attack, gain, dur);
  o.connect(g).connect(out);
  o.start(t0);
  o.stop(t0 + dur + attack + 0.05);
  return o;
}

function noise(ctx, t0, dur, out, { type = 'lowpass', f0 = 1000, f1 = null, q = 1, gain = 0.5, attack = 0.005 } = {}) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, dur + attack + 0.1);
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t0);
  if (f1) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  const g = ctx.createGain();
  env(ctx, g, t0, attack, gain, dur);
  src.connect(f).connect(g).connect(out);
  src.start(t0);
  return { src, f, g };
}

function shaper(ctx, amount = 20) {
  const s = ctx.createWaveShaper();
  const n = 2048;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / n) * 2 - 1;
    curve[i] = ((1 + amount) * x) / (1 + amount * Math.abs(x));
  }
  s.curve = curve;
  return s;
}

const SOUNDS = {
  boom: { name: 'Bas patlama', len: 1.6, make: (c, o) => {
    const d = shaper(c, 8); d.connect(o);
    osc(c, 'sine', 90, 0, 1.4, d, { f1: 32, gain: 0.9 });
    osc(c, 'triangle', 180, 0, 0.25, d, { f1: 60, gain: 0.4 });
    noise(c, 0, 0.08, o, { f0: 3000, gain: 0.25 });
  } },
  bassDrop: { name: 'Bas düşüşü', len: 2, make: (c, o) => {
    const d = shaper(c, 15); d.connect(o);
    osc(c, 'sawtooth', 120, 0, 1.8, d, { f1: 30, gain: 0.5 });
    osc(c, 'sine', 60, 0, 1.8, d, { f1: 28, gain: 0.8 });
  } },
  whoosh: { name: 'Vuuş', len: 0.9, make: (c, o) => {
    const n = noise(c, 0, 0.8, o, { type: 'bandpass', f0: 250, q: 2, gain: 0.8, attack: 0.25 });
    n.f.frequency.exponentialRampToValueAtTime(3500, 0.4);
    n.f.frequency.exponentialRampToValueAtTime(300, 0.8);
  } },
  swooshDown: { name: 'Aşağı süzülme', len: 0.7, make: (c, o) => noise(c, 0, 0.6, o, { type: 'bandpass', f0: 4000, f1: 200, q: 3, gain: 0.8, attack: 0.05 }) },
  riser: { name: 'Yükselen gerilim', len: 2.6, make: (c, o) => {
    noise(c, 0, 2.4, o, { type: 'bandpass', f0: 200, f1: 8000, q: 1.5, gain: 0.5, attack: 2.2 });
    osc(c, 'sawtooth', 110, 0, 2.4, o, { f1: 880, gain: 0.15, attack: 2.2 });
  } },
  impact: { name: 'Darbe', len: 0.8, make: (c, o) => {
    noise(c, 0, 0.25, o, { f0: 6000, f1: 400, gain: 0.7 });
    osc(c, 'sine', 140, 0, 0.6, o, { f1: 45, gain: 0.9 });
  } },
  punch: { name: 'Yumruk', len: 0.4, make: (c, o) => {
    noise(c, 0, 0.12, o, { f0: 2500, f1: 300, gain: 0.8 });
    osc(c, 'sine', 180, 0, 0.25, o, { f1: 60, gain: 0.9 });
  } },
  ding: { name: 'Ding', len: 1.6, make: (c, o) => {
    osc(c, 'sine', 1318, 0, 1.4, o, { gain: 0.5, attack: 0.002 });
    osc(c, 'sine', 2637, 0, 0.8, o, { gain: 0.15, attack: 0.002 });
  } },
  pop: { name: 'Pıt', len: 0.2, make: (c, o) => osc(c, 'sine', 900, 0, 0.09, o, { f1: 180, gain: 0.8, attack: 0.001 }) },
  click: { name: 'Tık', len: 0.08, make: (c, o) => noise(c, 0, 0.03, o, { type: 'highpass', f0: 2000, gain: 0.8, attack: 0.001 }) },
  coin: { name: 'Jeton', len: 0.6, make: (c, o) => {
    osc(c, 'square', 988, 0, 0.08, o, { gain: 0.25, attack: 0.001 });
    osc(c, 'square', 1319, 0.08, 0.4, o, { gain: 0.25, attack: 0.001 });
  } },
  levelUp: { name: 'Seviye atla', len: 1, make: (c, o) => {
    [523, 659, 784, 1047].forEach((f, i) => osc(c, 'square', f, i * 0.1, 0.25, o, { gain: 0.18, attack: 0.002 }));
  } },
  laser: { name: 'Lazer', len: 0.4, make: (c, o) => osc(c, 'sawtooth', 1800, 0, 0.3, o, { f1: 150, gain: 0.35, attack: 0.001 }) },
  glitch: { name: 'Glitch', len: 0.7, make: (c, o) => {
    for (let i = 0; i < 9; i++) {
      const t = i * 0.07;
      if (i % 2) noise(c, t, 0.04, o, { type: 'bandpass', f0: 800 + i * 400, q: 5, gain: 0.6, attack: 0.001 });
      else osc(c, 'square', 200 + ((i * 337) % 900), t, 0.05, o, { gain: 0.25, attack: 0.001 });
    }
  } },
  horn: { name: 'Korna', len: 1.6, make: (c, o) => {
    const g = c.createGain(); g.gain.value = 0.6;
    const trem = c.createOscillator(); trem.frequency.value = 7; const tg = c.createGain(); tg.gain.value = 0.15;
    trem.connect(tg).connect(g.gain); trem.start(0); trem.stop(1.5);
    const d = shaper(c, 4); g.connect(d).connect(o);
    [415, 418, 830].forEach((f) => osc(c, 'sawtooth', f, 0, 1.3, g, { gain: 0.2, attack: 0.02 }));
  } },
  scratch: { name: 'Plak cızırtısı', len: 0.7, make: (c, o) => {
    const n = noise(c, 0, 0.6, o, { type: 'bandpass', f0: 1200, q: 6, gain: 0.8, attack: 0.01 });
    n.f.frequency.setValueAtTime(1200, 0); n.f.frequency.exponentialRampToValueAtTime(3500, 0.15);
    n.f.frequency.exponentialRampToValueAtTime(600, 0.35); n.f.frequency.exponentialRampToValueAtTime(2800, 0.55);
  } },
  rimshot: { name: 'Ba-dum-tıss', len: 1.6, make: (c, o) => {
    osc(c, 'sine', 220, 0, 0.15, o, { f1: 120, gain: 0.8 });
    osc(c, 'sine', 160, 0.2, 0.2, o, { f1: 80, gain: 0.9 });
    noise(c, 0.45, 1.0, o, { type: 'highpass', f0: 7000, gain: 0.5, attack: 0.002 });
  } },
  sadTrombone: { name: 'Hüzünlü trombon', len: 2.6, make: (c, o) => {
    const notes = [[311, 0, 0.45], [293, 0.5, 0.45], [277, 1.0, 0.45], [262, 1.5, 1.0]];
    notes.forEach(([f, t, d]) => {
      const x = c.createOscillator(); x.type = 'sawtooth'; x.frequency.setValueAtTime(f, t);
      const v = c.createOscillator(); v.frequency.value = 5.5; const vg = c.createGain(); vg.gain.value = d > 0.5 ? 6 : 1.5;
      v.connect(vg).connect(x.frequency); v.start(t); v.stop(t + d + 0.1);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
      const g = c.createGain(); env(c, g, t, 0.03, 0.35, d);
      x.connect(lp).connect(g).connect(o); x.start(t); x.stop(t + d + 0.1);
    });
  } },
  heartbeat: { name: 'Kalp atışı', len: 1.4, make: (c, o) => {
    [0, 0.28, 0.9, 1.18].forEach((t, i) => osc(c, 'sine', i % 2 ? 50 : 60, t, 0.18, o, { f1: 35, gain: 0.9, attack: 0.005 }));
  } },
  tick: { name: 'Tik tak', len: 2.1, make: (c, o) => {
    for (let i = 0; i < 4; i++) noise(c, i * 0.5, 0.03, o, { type: 'bandpass', f0: i % 2 ? 2400 : 3200, q: 8, gain: 0.9, attack: 0.001 });
  } },
  notify: { name: 'Bildirim', len: 0.8, make: (c, o) => {
    osc(c, 'sine', 880, 0, 0.18, o, { gain: 0.4, attack: 0.003 });
    osc(c, 'sine', 1320, 0.15, 0.4, o, { gain: 0.4, attack: 0.003 });
  } },
  explosion: { name: 'Patlama', len: 2.6, make: (c, o) => {
    const d = shaper(c, 6); d.connect(o);
    noise(c, 0, 2.4, d, { f0: 3000, f1: 80, gain: 0.9, attack: 0.002 });
    osc(c, 'sine', 70, 0, 1.2, d, { f1: 25, gain: 0.8 });
  } },
  shutter: { name: 'Deklanşör', len: 0.3, make: (c, o) => {
    noise(c, 0, 0.04, o, { type: 'highpass', f0: 3000, gain: 0.9, attack: 0.001 });
    noise(c, 0.09, 0.05, o, { type: 'bandpass', f0: 1800, q: 2, gain: 0.7, attack: 0.001 });
  } },
  error: { name: 'Hata', len: 0.6, make: (c, o) => osc(c, 'square', 140, 0, 0.45, o, { gain: 0.3, attack: 0.002 }) },
  slideWhistle: { name: 'Düdük kayması', len: 1, make: (c, o) => osc(c, 'sine', 400, 0, 0.8, o, { f1: 1700, gain: 0.45, attack: 0.02 }) },
  boing: { name: 'Boing', len: 1, make: (c, o) => {
    const x = c.createOscillator(); x.type = 'sine'; x.frequency.setValueAtTime(220, 0); x.frequency.exponentialRampToValueAtTime(440, 0.8);
    const v = c.createOscillator(); v.frequency.setValueAtTime(18, 0); v.frequency.linearRampToValueAtTime(4, 0.8);
    const vg = c.createGain(); vg.gain.value = 60; v.connect(vg).connect(x.frequency);
    const g = c.createGain(); env(c, g, 0, 0.005, 0.6, 0.85); x.connect(g).connect(o);
    x.start(0); v.start(0); x.stop(0.95); v.stop(0.95);
  } },
  applause: { name: 'Alkış', len: 3.2, make: (c, o) => {
    let s = 7;
    for (let i = 0; i < 90; i++) {
      s = (s * 9301 + 49297) % 233280;
      const t = (s / 233280) * 2.8;
      noise(c, t, 0.05, o, { type: 'bandpass', f0: 1200 + (i % 7) * 250, q: 1.2, gain: 0.25, attack: 0.001 });
    }
  } },
  suspense: { name: 'Gerilim', len: 3, make: (c, o) => {
    osc(c, 'sawtooth', 55, 0, 2.8, o, { gain: 0.25, attack: 0.6 });
    osc(c, 'sawtooth', 58.3, 0, 2.8, o, { gain: 0.25, attack: 0.6 });
    noise(c, 0, 2.8, o, { type: 'bandpass', f0: 400, q: 4, gain: 0.15, attack: 1 });
  } },
  victory: { name: 'Zafer', len: 1.6, make: (c, o) => {
    [[523, 0], [523, 0.12], [523, 0.24], [659, 0.4], [784, 0.6], [1047, 0.8]].forEach(([f, t]) => osc(c, 'square', f, t, t > 0.7 ? 0.6 : 0.1, o, { gain: 0.18, attack: 0.002 }));
  } },
};

export const SFX_LIST = Object.entries(SOUNDS).map(([id, s]) => ({ id, name: s.name, duration: s.len }));

function toWav(buffer) {
  const ch = buffer.numberOfChannels;
  const len = buffer.length;
  const rate = buffer.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + len * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, rate, true);
  out.setUint32(28, rate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); w(36, 'data');
  out.setUint32(40, len * ch * 2, true);
  const chans = [];
  for (let c = 0; c < ch; c++) chans.push(buffer.getChannelData(c));
  let peak = 0;
  for (const d of chans) for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
  const norm = peak > 0.98 ? 0.98 / peak : 1;
  let o = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, chans[c][i] * norm));
      out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  }
  return new Uint8Array(out.buffer);
}

const rendered = new Map();
export async function renderSfx(id) {
  if (rendered.has(id)) return rendered.get(id);
  const s = SOUNDS[id];
  const job = (async () => {
    const rate = 48000;
    const ctx = new OfflineAudioContext(2, Math.ceil(rate * s.len), rate);
    const master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
    s.make(ctx, master);
    const buf = await ctx.startRendering();
    return toWav(buf);
  })();
  rendered.set(id, job);
  return job;
}

let previewAudio = null;
export async function previewSfx(id) {
  const bytes = await renderSfx(id);
  return playBytes(bytes);
}

export function playBytes(bytes, type = 'audio/wav') {
  stopPreview();
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  previewAudio = new Audio(url);
  previewAudio.play().catch(() => {});
  previewAudio.onended = () => URL.revokeObjectURL(url);
  return previewAudio;
}

export function playUrl(url) {
  stopPreview();
  previewAudio = new Audio(url);
  previewAudio.crossOrigin = 'anonymous';
  previewAudio.play().catch(() => {});
  return previewAudio;
}

export function stopPreview() {
  if (previewAudio) {
    previewAudio.pause();
    previewAudio = null;
  }
}
