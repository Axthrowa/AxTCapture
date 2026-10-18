import React, { useRef, useState } from 'react';
import { Wand2, Copy, ClipboardPaste, RotateCcw } from 'lucide-react';
import { Section, Slider, Segmented } from './ui';
import { DEFAULT_COLOR, HSL_BANDS, IDENTITY_CURVE } from './engine/filters';
import { parseCube } from './engine/lut';
import { patchItem } from './actions';
import { renderStill } from './engine/exporter';

// Renk ayarı panosu (öğeler arası kopyala / yapıştır)
let colorClipboard = null;

const CURVE_CH = [['m', 'Ana', '#ffffff'], ['r', 'K', '#f87171'], ['g', 'Y', '#4ade80'], ['b', 'M', '#60a5fa']];

function CurveEditor({ curves, channel, onChange }) {
  const ref = useRef(null);
  const W = 300;
  const H = 200;
  const pts = curves?.[channel] || IDENTITY_CURVE;
  const color = CURVE_CH.find((c) => c[0] === channel)?.[2] || '#fff';
  const drag = (i) => (e) => {
    e.preventDefault();
    const rect = ref.current.getBoundingClientRect();
    const move = (ev) => {
      const y = 1 - (ev.clientY - rect.top) / rect.height;
      const next = [...pts];
      next[i] = Math.max(0, Math.min(1, Math.round(y * 1000) / 1000));
      onChange(next, false);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      onChange(null, true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  // Önizleme eğrisi: shader ile aynı Catmull-Rom/Hermite enterpolasyonu
  const sample = (x) => {
    const xx = Math.max(0, Math.min(1, x)) * 4;
    const i = Math.min(3, Math.floor(xx));
    const t = xx - i;
    const a = pts[i];
    const b = pts[i + 1];
    const m0 = i > 0 ? (b - pts[i - 1]) * 0.5 : b - a;
    const m1 = i < 3 ? (pts[i + 2] - a) * 0.5 : b - a;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b + (t3 - t2) * m1;
  };
  const path = Array.from({ length: 49 }, (_, k) => {
    const x = k / 48;
    return `${k ? 'L' : 'M'}${(x * W).toFixed(1)},${((1 - Math.max(0, Math.min(1, sample(x)))) * H).toFixed(1)}`;
  }).join(' ');
  return (
    <div ref={ref} className="relative w-full aspect-[3/2] rounded-md bg-black/40 ring-1 ring-white/10">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
        {[0.25, 0.5, 0.75].map((g) => (
          <g key={g}>
            <line x1={g * W} y1={0} x2={g * W} y2={H} stroke="rgba(255,255,255,0.07)" />
            <line x1={0} y1={g * H} x2={W} y2={g * H} stroke="rgba(255,255,255,0.07)" />
          </g>
        ))}
        <line x1={0} y1={H} x2={W} y2={0} stroke="rgba(255,255,255,0.15)" strokeDasharray="3 3" />
        <path d={path} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      </svg>
      {pts.map((v, i) => (
        <div
          key={i}
          onPointerDown={drag(i)}
          onDoubleClick={() => { const next = [...pts]; next[i] = IDENTITY_CURVE[i]; onChange(next, true); }}
          title="Sürükle; çift tıklama: sıfırla"
          className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full bg-[#18181b] cursor-ns-resize"
          style={{ left: `${i * 25}%`, top: `${(1 - v) * 100}%`, boxShadow: `0 0 0 2px ${color}` }}
        />
      ))}
    </div>
  );
}

// Tek kareden otomatik renk: gri dünya beyaz dengesi + %1/%99 seviye germe (ana eğri)
async function autoColor(project, item, t) {
  const solo = {
    ...project,
    items: [{ ...item, color: { ...DEFAULT_COLOR, opacity: 1 }, filter: { name: 'normal', intensity: 1 }, effects: [], keyframes: {}, anim: undefined }],
  };
  const bytes = await renderStill(solo, Math.max(item.start, Math.min(t, item.start + item.duration - 0.05)), 360);
  const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const cv = document.createElement('canvas');
  cv.width = bmp.width;
  cv.height = bmp.height;
  const c2 = cv.getContext('2d', { willReadFrequently: true });
  c2.drawImage(bmp, 0, 0);
  const { data } = c2.getImageData(0, 0, cv.width, cv.height);
  const hist = new Uint32Array(256);
  let r = 0; let g = 0; let b = 0; let n = 0;
  for (let i = 0; i < data.length; i += 16) {
    if (data[i + 3] < 8) continue;
    r += data[i]; g += data[i + 1]; b += data[i + 2]; n += 1;
    hist[Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])] += 1;
  }
  if (!n) throw new Error('Karede görüntü yok');
  const pct = (q) => { let acc = 0; for (let i = 0; i < 256; i += 1) { acc += hist[i]; if (acc >= q * n) return i / 255; } return 1; };
  const lo = Math.min(0.2, pct(0.01));
  const hi = Math.max(0.8, pct(0.99));
  const mean = (r + g + b) / 3;
  const gain = (v) => Math.max(0.8, Math.min(1.25, mean / Math.max(1, v)));
  const lv = (x) => Math.max(0, Math.min(1, (x - lo) / Math.max(0.05, hi - lo)));
  return {
    r: Math.round(gain(r) * 1000) / 1000,
    g: Math.round(gain(g) * 1000) / 1000,
    b: Math.round(gain(b) * 1000) / 1000,
    curves: { ...(item.color?.curves || {}), m: IDENTITY_CURVE.map((x) => Math.round(lv(x) * 1000) / 1000) },
  };
}

export function ColorPanel({ item, commit, ctx }) {
  const c = { ...DEFAULT_COLOR, ...(item.color || {}) };
  const key = (k) => ({ key: `color-${k}-${item.id}` });
  const setColor = (patch, k) => commit((p) => patchItem(p, item.id, (it) => ({ color: { ...DEFAULT_COLOR, ...(it.color || {}), ...patch } })), k ? key(k) : undefined);
  const s = (k) => (v) => setColor({ [k]: v }, k);
  const [band, setBand] = useState('red');
  const [ch, setCh] = useState('m');
  const [busy, setBusy] = useState(false);
  const curveKey = useRef(`curve-${Date.now()}`);
  const bandVal = c.hsl?.[band] || { h: 0, s: 0, l: 0 };
  const setBandVal = (k) => (v) => setColor({ hsl: { ...(c.hsl || {}), [band]: { ...bandVal, [k]: v } } }, `hsl-${band}-${k}`);
  const runAuto = async () => {
    setBusy(true);
    try {
      const patch = await autoColor(ctx.project, item, ctx.time ?? item.start);
      setColor(patch);
      ctx.notify?.('Otomatik renk uygulandı');
    } catch (e) {
      ctx.notify?.(`Otomatik renk başarısız: ${e.message || e}`);
    } finally { setBusy(false); }
  };
  const btn = 'h-8 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-40';
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1.5">
        <button className={btn} onClick={runAuto} disabled={busy || item.type === 'text' || item.type === 'shape'} title="Bu kareye göre beyaz dengesi ve seviyeleri ayarla"><Wand2 className="w-3 h-3" /> Otomatik</button>
        <button className={btn} onClick={() => { colorClipboard = structuredClone(c); ctx.notify?.('Renk ayarı kopyalandı'); }} title="Renk ayarını kopyala"><Copy className="w-3 h-3" /> Kopyala</button>
        <button className={btn} disabled={!colorClipboard} onClick={() => colorClipboard && setColor({ ...structuredClone(colorClipboard), opacity: c.opacity })} title="Kopyalanan renk ayarını yapıştır"><ClipboardPaste className="w-3 h-3" /> Yapıştır</button>
        <button className={btn} onClick={() => setColor({ ...DEFAULT_COLOR, opacity: c.opacity, hsl: undefined, curves: undefined, lut: null, lutAmount: 1 })} title="Tüm renk ayarlarını sıfırla"><RotateCcw className="w-3 h-3" /> Sıfırla</button>
      </div>
      <Section title="Işık">
        <Slider label="Pozlama" value={c.exposure} min={-2} max={2} step={0.01} def={0} onChange={s('exposure')} />
        <Slider label="Parlaklık" value={c.brightness} min={0} max={3} step={0.01} def={1} onChange={s('brightness')} />
        <Slider label="Kontrast" value={c.contrast} min={0} max={3} step={0.01} def={1} onChange={s('contrast')} />
        <Slider label="Vurgular" value={c.highlights} min={-1} max={1} step={0.01} def={0} onChange={s('highlights')} />
        <Slider label="Gölgeler" value={c.shadows} min={-1} max={1} step={0.01} def={0} onChange={s('shadows')} />
        <Slider label="Beyazlar" value={c.whites} min={-1} max={1} step={0.01} def={0} onChange={s('whites')} />
        <Slider label="Siyahlar" value={c.blacks} min={-1} max={1} step={0.01} def={0} onChange={s('blacks')} />
        <Slider label="Gama" value={c.gamma} min={0.1} max={3} step={0.01} def={1} onChange={s('gamma')} />
      </Section>
      <Section title="Beyaz dengesi">
        <Slider label="Sıcaklık" value={c.temperature} min={-1} max={1} step={0.01} def={0} onChange={s('temperature')} />
        <Slider label="Renk tonu (yeşil ↔ macenta)" value={c.tint} min={-1} max={1} step={0.01} def={0} onChange={s('tint')} />
      </Section>
      <Section title="Renk">
        <Slider label="Doygunluk" value={c.saturation} min={0} max={3} step={0.01} def={1} onChange={s('saturation')} />
        <Slider label="Canlılık" value={c.vibrance} min={-1} max={1} step={0.01} def={0} onChange={s('vibrance')} />
        <Slider label="Ton kaydırma" value={c.hue} min={-180} max={180} step={1} def={0} onChange={s('hue')} />
      </Section>
      <Section title="HSL (renk başına)">
        <div className="flex items-center justify-between gap-1">
          {HSL_BANDS.map(([id, label, , hex]) => {
            const v = c.hsl?.[id];
            const changed = v && (v.h || v.s || v.l);
            return (
              <button
                key={id}
                title={label}
                onClick={() => setBand(id)}
                className={`relative w-6 h-6 rounded-full transition ${band === id ? 'ring-2 ring-white ring-offset-2 ring-offset-[#1b1b1e]' : 'opacity-80 hover:opacity-100'}`}
                style={{ background: hex }}
              >
                {changed ? <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-white ring-1 ring-black/60" /> : null}
              </button>
            );
          })}
        </div>
        <div className="text-[11px] text-white/50">{HSL_BANDS.find((b) => b[0] === band)?.[1]}</div>
        <Slider label="Ton" value={bandVal.h || 0} min={-1} max={1} step={0.01} def={0} onChange={setBandVal('h')} />
        <Slider label="Doygunluk" value={bandVal.s || 0} min={-1} max={1} step={0.01} def={0} onChange={setBandVal('s')} />
        <Slider label="Parlaklık" value={bandVal.l || 0} min={-1} max={1} step={0.01} def={0} onChange={setBandVal('l')} />
      </Section>
      <Section
        title="Eğriler"
        right={<button className="text-white/30 hover:text-white/70 text-[10px]" onClick={() => setColor({ curves: { ...(c.curves || {}), [ch]: [...IDENTITY_CURVE] } })}>sıfırla</button>}
      >
        <Segmented value={ch} options={CURVE_CH.map(([id, l]) => [id, l])} onChange={setCh} />
        <div className="px-1.5 py-1.5">
          <CurveEditor
            curves={c.curves}
            channel={ch}
            onChange={(next, done) => {
              if (done) { curveKey.current = `curve-${Date.now()}`; if (!next) return; }
              commit((p) => patchItem(p, item.id, (it) => ({ color: { ...DEFAULT_COLOR, ...(it.color || {}), curves: { ...(it.color?.curves || {}), [ch]: next } } })), { key: curveKey.current });
            }}
          />
        </div>
      </Section>
      <Section title="LUT (.cube)">
        <div className="flex items-center gap-2">
          <label className="h-8 px-2 rounded-md bg-white/10 hover:bg-white/15 text-[11px] font-semibold flex items-center cursor-pointer">
            İçe aktar
            <input type="file" accept=".cube,text/plain" className="hidden" onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try {
                const lut = parseCube(await file.text());
                commit((p) => patchItem(p, item.id, (it) => ({ color: { ...DEFAULT_COLOR, ...(it.color || {}), lut, lutAmount: it.color?.lutAmount ?? 1 } })));
              } catch (err) {
                ctx?.notify?.(String(err.message || err));
              }
            }} />
          </label>
          {c.lut?.size ? (
            <button className="h-8 px-2 rounded-md bg-white/5 hover:bg-white/10 text-[11px]" onClick={() => setColor({ lut: null })}>Kaldır</button>
          ) : <span className="text-[11px] text-white/40">3D .cube, 0–1 aralık</span>}
        </div>
        {c.lut?.size ? (
          <>
            <div className="text-[11px] text-white/55 truncate">{c.lut.title || 'LUT'} · {c.lut.size}³</div>
            <Slider label="Yoğunluk" value={c.lutAmount ?? 1} min={0} max={1} step={0.01} def={1} onChange={(v) => setColor({ lutAmount: v })} />
          </>
        ) : null}
      </Section>
      <Section title="Kanallar">
        <Slider label="Kırmızı" value={c.r} min={0} max={2} step={0.01} def={1} onChange={s('r')} />
        <Slider label="Yeşil" value={c.g} min={0} max={2} step={0.01} def={1} onChange={s('g')} />
        <Slider label="Mavi" value={c.b} min={0} max={2} step={0.01} def={1} onChange={s('b')} />
      </Section>
    </div>
  );
}
