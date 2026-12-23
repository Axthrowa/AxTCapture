// Gelişmiş düzenleme panelleri: hız rampası, otomatik çerçeveleme, ses efektleri/kısma/ritim,
// takipli bölge bulanıklaştırma.
import React, { useState } from 'react';
import { Crosshair, Music2, Scissors, Wand2, Loader2 } from 'lucide-react';
import { Section, Slider, Toggle, Select } from './ui';
import { RAMP_PRESETS, hasRamp } from './engine/ramp';
import { detectBeats } from './engine/beats';
import { analyzeFocus, trackRegion } from './engine/vision';
import { writeFxTrack } from './engine/keyframes';
import { loadPeaks, WAVE_RATE } from './assets';
import { patchItem, applyRamp, splitAtTimes, trimSilencePatch, cohortIds } from './actions';
import { sourceTime, itemEnd, ASPECTS } from './model';

const btn = 'h-8 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[11px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40';

// ---------- Hız rampası ----------
export function RampSection({ item, commit }) {
  const ramp = hasRamp(item) ? item.ramp : null;
  const setPoint = (i, v) => commit((p) => patchItem(p, item.id, (it) => ({ ramp: it.ramp.map((r, k) => (k === i ? { ...r, v } : r)) })), { key: `ramp-${item.id}-${i}` });
  return (
    <Section title="Hız rampası">
      <div className="grid grid-cols-2 gap-1.5">
        {RAMP_PRESETS.map((preset) => (
          <button key={preset.id} onClick={() => commit((p) => applyRamp(p, item.id, preset.shape))} className={btn}>
            <RampIcon shape={preset.shape} />
            {preset.name}
          </button>
        ))}
        <button disabled={!ramp} onClick={() => commit((p) => applyRamp(p, item.id, null))} className={btn}>Rampayı kaldır</button>
      </div>
      {ramp && (
        <div className="space-y-2 pt-1">
          <div className="text-[10px] text-white/50">Kaynak aralığı korunur; süre eğriye göre değişir. Noktaların hızını ayarla:</div>
          {ramp.map((r, i) => (
            <Slider key={i} label={`${r.t.toFixed(2)} sn`} value={r.v} min={0.1} max={8} step={0.05} onChange={(v) => setPoint(i, v)} suffix="x" />
          ))}
        </div>
      )}
    </Section>
  );
}

function RampIcon({ shape }) {
  const pts = shape.map(([p, v]) => `${2 + p * 20},${12 - Math.min(10, (v / 3) * 10)}`).join(' ');
  return (
    <svg width="24" height="14" viewBox="0 0 24 14" className="shrink-0">
      <polyline points={pts} fill="none" stroke="#c6f432" strokeWidth="1.5" />
    </svg>
  );
}

// ---------- Otomatik yeniden çerçeveleme ----------
export function ReframeButton({ item, commit, ctx }) {
  const [busy, setBusy] = useState(null);
  const run = async () => {
    if (!item.media?.url) return;
    setBusy(0);
    try {
      const from = sourceTime(item, item.start);
      const to = sourceTime(item, itemEnd(item));
      const focus = await analyzeFocus(item.media.url, from, to, 0.5, (p) => setBusy(p));
      // 9:16 projede "doldur" ile video yatayda taşar; odak noktası ortada kalacak şekilde X anahtar kareleri
      commit((p) => {
        const portrait = p.aspect === 'landscape' || p.aspect === 'cinema' ? { ...p, aspect: 'portrait' } : p;
        const frame = ASPECTS[portrait.aspect] || ASPECTS.portrait;
        const frameAspect = frame.w / frame.h;
        const srcAspect = (item.media.width || 16) / (item.media.height || 9);
        const over = Math.max(1, srcAspect / frameAspect); // video genişliği / kare genişliği
        const limit = (over - 1) / 2;
        const keys = focus.map((f) => {
          const local = Math.max(0, Math.min(item.duration, (f.t - (item.in || 0)) / (item.speed || 1)));
          const x = 0.5 + Math.max(-limit, Math.min(limit, (0.5 - f.x) * over));
          return { t: local, v: x, ease: 'ease' };
        });
        return patchItem(portrait, item.id, (it) => ({
          transform: { ...(it.transform || {}), fit: 'cover', scale: 1, x: 0.5, y: 0.5 },
          keyframes: { ...(it.keyframes || {}), x: keys.length ? keys : [{ t: 0, v: 0.5, ease: 'ease' }] },
        }));
      });
      ctx.notify('Otomatik çerçeveleme uygulandı (X anahtar kareleri)');
    } catch (e) {
      ctx.notify(String(e.message || e));
    }
    setBusy(null);
  };
  return (
    <button onClick={run} disabled={busy !== null || item.type !== 'video'} className={`${btn} w-full`}>
      {busy !== null ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
      {busy !== null ? `Çözümleniyor… %${Math.round(busy * 100)}` : 'Otomatik çerçevele (hareketi takip et)'}
    </button>
  );
}

// ---------- Ses: efektler, kısma, ritim ----------
const VOICES = [['', 'Yok'], ['robot', 'Robot'], ['echo', 'Yankı'], ['hall', 'Salon'], ['radio', 'Telsiz'], ['deep', 'Kalın'], ['chipmunk', 'İnce']];

export function AudioExtras({ item, commit, ctx }) {
  const fx = item.audioFx || {};
  const setFx = (patch, key) => commit((p) => patchItem(p, item.id, (it) => ({ audioFx: { ...(it.audioFx || {}), ...patch } })), { key: key ? `afx-${key}-${item.id}` : undefined });
  const [busy, setBusy] = useState(false);

  const detect = async () => {
    setBusy(true);
    try {
      const peaks = await loadPeaks(item.media.path, item.stream || 0);
      const { bpm, beats } = detectBeats(peaks, WAVE_RATE);
      if (!beats.length) throw new Error('Belirgin ritim bulunamadı.');
      commit((p) => patchItem(p, item.id, { beats, bpm }));
      ctx.notify(`${bpm} BPM · ${beats.length} vuruş işaretlendi (mıknatıs vuruşlara yapışır)`);
    } catch (e) {
      ctx.notify(String(e.message || e));
    }
    setBusy(false);
  };

  // Vuruşlara göre kes: müziğin altındaki/üstündeki videolar vuruş zamanlarında bölünür
  const cutAtBeats = () => {
    const times = (item.beats || [])
      .map((b) => item.start + (b - (item.in || 0)) / (item.speed || 1))
      .filter((t) => t > item.start && t < itemEnd(item));
    const videos = ctx.project.items.filter((i) => i.type === 'video' && i.start < itemEnd(item) && itemEnd(i) > item.start).map((i) => i.id);
    if (!videos.length) {
      ctx.notify('Müziğin olduğu aralıkta video yok.');
      return;
    }
    commit((p) => splitAtTimes(p, videos, times));
    ctx.notify(`${videos.length} video ${times.length} vuruşta bölündü`);
  };

  return (
    <>
      <Section title="Ses efektleri">
        <Toggle label="Gürültü azalt" value={!!fx.denoise} onChange={(v) => setFx({ denoise: v })} />
        <Toggle label="Sesi dengele (normalleştir)" value={!!fx.normalize} onChange={(v) => setFx({ normalize: v })} />
        <Toggle label="LUFS hedefi" value={!!fx.lufs} onChange={(v) => setFx({ lufs: v ? (fx.lufs || -14) : 0 })} />
        {!!fx.lufs && <Slider label="Hedef" value={fx.lufs} min={-24} max={-8} step={1} def={-14} suffix=" LUFS" onChange={(v) => setFx({ lufs: v }, 'lufs')} />}
        <button
          className={`${btn} w-full`}
          disabled={!item.media?.path}
          onClick={async () => {
            try {
              const peaks = await loadPeaks(item.media.path, item.stream || 0);
              const patch = trimSilencePatch(item, peaks, WAVE_RATE);
              if (!patch) { ctx.notify('Kırpılacak sessizlik yok.'); return; }
              commit((p) => {
                const ids = cohortIds(p, [item.id]);
                return ids.reduce((acc, id) => patchItem(acc, id, id === item.id ? patch : { duration: patch.duration }), p);
              });
              ctx.notify('Sessiz baş ve son kırpıldı');
            } catch (e) {
              ctx.notify(String(e.message || e));
            }
          }}
        >
          Sessizliği kırp
        </button>
        <Slider label="Bas" value={fx.bass || 0} min={-15} max={15} step={0.5} def={0} suffix=" dB" onChange={(v) => setFx({ bass: v }, 'b')} />
        <Slider label="Orta" value={fx.mid || 0} min={-15} max={15} step={0.5} def={0} suffix=" dB" onChange={(v) => setFx({ mid: v }, 'm')} />
        <Slider label="Tiz" value={fx.treble || 0} min={-15} max={15} step={0.5} def={0} suffix=" dB" onChange={(v) => setFx({ treble: v }, 't')} />
        <Select label="Ses değiştirici" value={fx.voice || ''} options={VOICES} onChange={(v) => setFx({ voice: v })} />
        <Slider label="Perde (yarım ton)" value={fx.pitch || 0} min={-12} max={12} step={1} def={0} onChange={(v) => setFx({ pitch: v }, 'p')} />
        <Slider label="Denge (sol ↔ sağ)" value={fx.pan || 0} min={-1} max={1} step={0.05} def={0} onChange={(v) => setFx({ pan: v }, 'pan')} />
        <Toggle label="Mono" value={!!fx.mono} onChange={(v) => setFx({ mono: v })} />
        <div className="text-[10px] text-white/50">EQ, telsiz, yankı, denge ve mono önizlemede duyulur; gürültü azaltma, dengeleme, perde ve robot/kalın/ince ses dışa aktarmada uygulanır.</div>
      </Section>
      <Section title="Müzik">
        <Slider label="Konuşmada kıs (ducking)" value={Math.round((item.duck || 0) * 100)} min={0} max={100} step={1} def={0} suffix="%"
          onChange={(v) => commit((p) => patchItem(p, item.id, { duck: v / 100 }), { key: `duck-${item.id}` })} />
        <div className="grid grid-cols-2 gap-1.5">
          <button onClick={detect} disabled={busy || !item.media?.path} className={btn}>
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Music2 className="w-3.5 h-3.5" />} Ritmi bul
          </button>
          <button onClick={cutAtBeats} disabled={!item.beats?.length} className={btn}>
            <Scissors className="w-3.5 h-3.5" /> Vuruşlara göre kes
          </button>
        </div>
        {item.bpm > 0 && <div className="text-[10px] text-white/50">{item.bpm} BPM · {item.beats.length} vuruş</div>}
        <button onClick={() => ctx.fitAudioToVideo(item.id)} disabled={item.type !== 'audio'} className={`${btn} w-full`} title="Kısaysa döngüye alır, uzunsa kırpar; sonda yavaşça kapatır">
          Videonun uzunluğuna sığdır
        </button>
      </Section>
    </>
  );
}

// ---------- Takipli maske (Bölge bulanıklaştır) ----------
export function TrackRegionButton({ item, fx, commit, ctx }) {
  const [busy, setBusy] = useState(null);
  const run = async () => {
    if (item.type !== 'video' || !item.media?.url) {
      ctx.notify('Takip yalnızca videolarda çalışır.');
      return;
    }
    const p = { x: 0.05, y: 0.05, w: 0.25, h: 0.12, ...(fx.params || {}) };
    // Takip oynatma kafasından öğenin sonuna kadar; bölge o anki konumundan başlar
    const startT = Math.max(item.start, Math.min(itemEnd(item) - 0.1, ctx.time));
    setBusy(0);
    try {
      const from = sourceTime(item, startT);
      const to = sourceTime(item, itemEnd(item));
      const path = await trackRegion(item.media.url, from, to, [p.x, p.y, p.w, p.h], 1 / 10, (v) => setBusy(v));
      const points = path.map((pt) => ({
        t: (startT - item.start) + (pt.t - from) / (item.speed || 1),
        values: { x: pt.x, y: pt.y },
      }));
      commit((pr) => patchItem(pr, item.id, (it) => writeFxTrack(it, fx.uid, points)));
      ctx.notify(`Bölge ${points.length} karede takip edildi`);
    } catch (e) {
      ctx.notify(String(e.message || e));
    }
    setBusy(null);
  };
  return (
    <button onClick={run} disabled={busy !== null} className={`${btn} w-full`}>
      {busy !== null ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Crosshair className="w-3.5 h-3.5" />}
      {busy !== null ? `Takip ediliyor… %${Math.round(busy * 100)}` : 'Bölgeyi takip et (oynatma kafasından)'}
    </button>
  );
}
