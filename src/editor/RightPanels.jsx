import React, { useState } from 'react';
import {
  PenLine, AudioLines, SlidersHorizontal, Paintbrush, Sparkles, Wand, Type, Shapes, ArrowLeftRight, Settings2,
  FlipHorizontal, FlipVertical, Trash2, ChevronDown, ChevronUp, Eye, EyeOff, RotateCcw, Snowflake, Unlink, Copy, X,
} from 'lucide-react';
import { PanelHeader, Section, Slider, Toggle, Select, ColorInput, Segmented, Tile, Empty, NumberBox } from './ui';
import { EFFECTS, EFFECT_MAP, defaultParams } from './engine/effects';
import { FILTERS, FILTER_CATEGORIES, FILTER_CATEGORY } from './engine/filters';
import { TRANSITIONS, TRANSITION_MAP, TRANSITION_CATEGORIES, TRANSITION_EASES, familyOf } from './engine/transitions';
import { IN_ANIMS, OUT_ANIMS, LOOP_ANIMS, ANIM_TIMINGS, ANIM_COMBOS } from './engine/animations';
import { FONTS, TEXT_PRESETS, TEXT_ANIM_PRESETS, SHAPES, makeTextStyle } from './engine/text';
import { FX_SHAPES, isFxShape, fxDuration } from './engine/shapes';
import { presetFromItem } from './engine/vfxPresets';
import { BLEND_MODES } from './engine/compose';
import { thumb } from './engine/thumbs';
import { AnimTile, TransitionTile } from './LeftPanels';
import { ASPECTS, uid, maxDuration } from './model';
import { patchItem, setSpeed, clampTrim } from './actions';
import {
  KF_PROPS, EASES, evalProp, keyframeAt, setAnimatable, toggleKeyframe, clearKeyframes, setEase, allKeyframeTimes, hasKeyframes, kenBurns,
  fxProp, dropFxKeyframes,
} from './engine/keyframes';
import { ColorPanel } from './ColorTools';
import { hasRamp } from './engine/ramp';
import { RampSection, ReframeButton, AudioExtras, TrackRegionButton } from './ProPanels';

function Diamond({ on, active, onClick, title }) {
  return (
    <button title={title} onClick={onClick} className="w-5 h-5 flex items-center justify-center shrink-0">
      <span className={`w-2.5 h-2.5 rotate-45 ring-1 ${on ? 'bg-amber-300 ring-amber-200' : active ? 'bg-transparent ring-amber-300' : 'bg-transparent ring-white/40 hover:ring-white'}`} />
    </button>
  );
}

// Anahtar kare destekli kaydırıcı
function KfSlider({ item, prop, local, commit, min, max, step, def, label }) {
  const value = evalProp(item, prop, local);
  const animated = hasKeyframes(item, prop);
  const here = !!keyframeAt(item, prop, local);
  const key = `${prop}-${item.id}`;
  return (
    <div className="flex items-end gap-1">
      <div className="flex-1 min-w-0">
        <Slider label={label ?? KF_PROPS[prop].label} value={value} min={min} max={max} step={step} def={animated ? undefined : def}
          onChange={(v) => commit((p) => patchItem(p, item.id, (it) => setAnimatable(it, prop, v, local)), { key })} />
      </div>
      <div className="pb-1.5">
        <Diamond on={here} active={animated} title={here ? 'Anahtar kareyi sil' : 'Oynatma kafasına anahtar kare ekle'}
          onClick={() => commit((p) => patchItem(p, item.id, (it) => toggleKeyframe(it, prop, local)))} />
      </div>
    </div>
  );
}

function KeyframeBar({ item, local, raw, commit, ctx }) {
  const times = allKeyframeTimes(item);
  const any = times.length > 0;
  const prev = [...times].reverse().find((t) => t < local - 1e-3);
  const next = times.find((t) => t > local + 1e-3);
  const outside = raw < -1e-3 || raw > item.duration + 1e-3;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 text-[11px] text-white/60">
        <span className="w-2 h-2 rotate-45 bg-amber-300 inline-block" />
        <span className="flex-1">{any ? `${times.length} anahtar kare` : 'Anahtar kare yok — ◇ ile ekle'}</span>
        <button aria-label="Önceki anahtar kare" disabled={prev == null} onClick={() => ctx.seek(item.start + prev)} className="px-1.5 h-6 rounded bg-white/5 disabled:opacity-30">◀</button>
        <button aria-label="Sonraki anahtar kare" disabled={next == null} onClick={() => ctx.seek(item.start + next)} className="px-1.5 h-6 rounded bg-white/5 disabled:opacity-30">▶</button>
      </div>
      {outside && <div className="text-[10px] text-amber-300/80">Oynatma kafası bu öğenin dışında; anahtar kare kenara yazılır.</div>}
      <div className="flex items-center gap-1.5">
        <select aria-label="Geçiş eğrisi" value={item.keyframeEase || 'ease'} onChange={(e) => commit((p) => patchItem(p, item.id, (it) => setEase(it, e.target.value)))}
          className="flex-1 h-7 rounded-md bg-black/40 border border-white/10 px-2 text-[11px] outline-none">
          {EASES.map(([id, name]) => <option key={id} value={id}>Geçiş eğrisi: {name}</option>)}
        </select>
        {any && (
          <button onClick={() => commit((p) => patchItem(p, item.id, (it) => Object.keys(it.keyframes || {}).reduce((acc, k) => ({ ...acc, ...clearKeyframes({ ...it, ...acc }, k, local) }), {})))}
            className="h-7 px-2 rounded-md bg-white/5 hover:bg-white/10 text-[11px]">Temizle</button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <button onClick={() => commit((p) => patchItem(p, item.id, (it) => kenBurns(it, 1, 1.2)))} className="h-7 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[11px] font-semibold">Yavaş yakınlaş</button>
        <button onClick={() => commit((p) => patchItem(p, item.id, (it) => kenBurns(it, 1.2, 1)))} className="h-7 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[11px] font-semibold">Yavaş uzaklaş</button>
      </div>
    </div>
  );
}

export function rightTabsFor(item, selection) {
  if (selection.type === 'transition') return [{ id: 'transition', label: 'Geçiş', icon: ArrowLeftRight }];
  if (!item) return [{ id: 'project', label: 'Proje', icon: Settings2 }];
  const t = item.type;
  const tabs = [];
  if (t === 'text') tabs.push({ id: 'text', label: 'Metin', icon: Type });
  if (t === 'shape') tabs.push({ id: 'shape', label: 'Şekil', icon: Shapes });
  tabs.push({ id: 'general', label: 'Genel', icon: PenLine });
  if (t === 'video' || t === 'audio') tabs.push({ id: 'audio', label: 'Ses', icon: AudioLines });
  if (t !== 'audio') {
    tabs.push({ id: 'color', label: 'Renk', icon: SlidersHorizontal });
    tabs.push({ id: 'filters', label: 'Filtreler', icon: Paintbrush });
    tabs.push({ id: 'effects', label: 'Efektler', icon: Sparkles, dot: item.effects?.length > 0 });
    tabs.push({ id: 'animation', label: 'Animasyon', icon: Wand, dot: !!(item.anim?.in?.type || item.anim?.out?.type || item.anim?.loop?.type) });
  }
  return tabs;
}

function useItemOps(item, commit) {
  const set = (patch, key) => commit((p) => patchItem(p, item.id, patch), { key: key ? `${key}-${item.id}` : undefined });
  const setNested = (field, patch, key) => commit((p) => patchItem(p, item.id, (it) => ({ [field]: { ...(it[field] || {}), ...patch } })), { key: key ? `${key}-${item.id}` : undefined });
  return { set, setNested };
}

// ---------- Genel ----------
function GeneralPanel({ item, commit, ctx }) {
  const { set, setNested } = useItemOps(item, commit);
  const tr = item.transform || {};
  const timed = item.type === 'video' || item.type === 'audio' || item.type === 'gif';
  const crop = tr.crop || [0, 0, 1, 1];
  const local = Math.max(0, Math.min(item.duration, (ctx.time ?? 0) - item.start));
  return (
    <div className="space-y-3">
      {timed && !item.freeze && (
        <Section title="Hız">
          <Segmented value={item.speed} options={[[0.5, '0.5x'], [1, '1x'], [1.5, '1.5x'], [2, '2x']]} onChange={(v) => commit((p) => setSpeed(p, item.id, v))} />
          <Slider value={item.speed || 1} min={0.1} max={8} step={0.05} onChange={(v) => commit((p) => setSpeed(p, item.id, v), { key: `speed-${item.id}` })} />
          {item.type !== 'gif' && <Toggle label="Perdeyi koru" value={item.preservePitch !== false} onChange={(v) => set({ preservePitch: v })} />}
        </Section>
      )}
      {(item.type === 'video' || item.type === 'audio') && !item.freeze && <RampSection item={item} commit={commit} />}
      {item.type === 'video' && (
        <Section title="Kare dondur">
          <div className="grid grid-cols-4 gap-1.5">
            {[0.5, 1, 3, 5].map((s) => (
              <button key={s} onClick={() => ctx.insertFreeze(item.id, s)} className="h-8 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[12px] font-semibold">{s}sn</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button onClick={() => ctx.detachAudio(item.id)} title={item.linkGroup ? 'Ses izlerinin videoyla bağlantısını kopar' : 'Videonun sesini ayrı ize çıkar'} className="h-8 min-w-0 px-1.5 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[11px] font-semibold flex items-center justify-center gap-1 whitespace-nowrap"><Unlink className="w-3 h-3 shrink-0" /> <span className="truncate">{item.linkGroup ? 'Bağı kopar' : 'Sesi ayır'}</span></button>
            <button onClick={() => ctx.duplicate([item.id])} className="h-8 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[11px] font-semibold flex items-center justify-center gap-1"><Copy className="w-3 h-3" /> Çoğalt</button>
          </div>
        </Section>
      )}
      {item.type === 'video' && !item.freeze && (
        <Section title="Ters oynat">
          <Toggle
            label={ctx.reversing === item.id ? 'Ters çevriliyor…' : 'Klibi tersten oynat (görüntü ve ses)'}
            value={!!item.reversed}
            onChange={() => { if (!ctx.reversing && !hasRamp(item)) ctx.toggleReverse(item.id); }}
          />
          {hasRamp(item) && <div className="text-[10px] text-white/50">Hız rampası varken ters oynatma kapalı.</div>}
        </Section>
      )}
      {item.freeze && <Section><div className="text-[11px] text-white/60 flex items-center gap-1.5"><Snowflake className="w-3.5 h-3.5" /> Dondurulmuş kare</div></Section>}
      <Section title="Süre">
        <div className="flex items-center gap-2">
          <NumberBox value={item.duration} step={0.01} min={0.05} max={Number.isFinite(maxDuration(item)) ? maxDuration(item) : undefined} width="w-20"
            onChange={(v) => commit((p) => patchItem(p, item.id, { duration: clampTrim(p, item, 'right', v) }))} />
          <span className="text-[11px] text-white/50">saniye</span>
        </div>
      </Section>
      {(item.type === 'video' || item.type === 'image' || item.type === 'gif') && item.type !== 'adjustment' && (
        <Section title="Dikey / sosyal medya düzeni">
          <div className="grid grid-cols-3 gap-1.5">
            <button onClick={() => ctx.layout('blur', item.id)} className="h-14 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[10px] font-semibold flex flex-col items-center justify-center gap-1">
              <span className="w-4 h-6 rounded-sm bg-white/20 relative"><span className="absolute inset-x-0 top-2 h-2 bg-white/80" /></span>Bulanık arka
            </button>
            <button onClick={() => ctx.layout('fill', item.id)} className="h-14 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[10px] font-semibold flex flex-col items-center justify-center gap-1">
              <span className="w-4 h-6 rounded-sm bg-white/80" />Doldur
            </button>
            <button disabled={item.type !== 'video'} onClick={() => ctx.layout('split', item.id)} className="h-14 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[10px] font-semibold flex flex-col items-center justify-center gap-1 disabled:opacity-30">
              <span className="w-4 h-6 rounded-sm bg-white/20 flex flex-col gap-px p-px"><span className="h-2 bg-amber-300/90" /><span className="flex-1 bg-white/80" /></span>Bölünmüş
            </button>
          </div>
          <div className="text-[10px] text-white/50">Proje yataysa 9:16'ya geçer. Bölünmüşte üst parça kaynağın sol üst köşesidir (kamera); yerini Kırp ayarlarıyla değiştirebilirsin.</div>
          {item.type === 'video' && <ReframeButton item={item} commit={commit} ctx={ctx} />}
        </Section>
      )}
      {item.type !== 'audio' && (
        <Section title="Dönüşüm" right={<button title="Sıfırla" onClick={() => set({ keyframes: {}, transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, flipH: false, flipV: false, fit: tr.fit || 'contain', crop: [0, 0, 1, 1] } })} className="text-white/50 hover:text-white"><RotateCcw className="w-3.5 h-3.5" /></button>}>
          {(item.type === 'video' || item.type === 'image' || item.type === 'gif') && (
            <Segmented value={tr.fit || 'contain'} options={[['contain', 'Sığdır'], ['cover', 'Doldur'], ['stretch', 'Esnet']]} onChange={(v) => setNested('transform', { fit: v })} />
          )}
          <KeyframeBar item={item} local={local} raw={(ctx.time ?? 0) - item.start} commit={commit} ctx={ctx} />
          <KfSlider item={item} prop="x" local={local} commit={commit} min={-0.5} max={1.5} step={0.001} def={0.5} />
          <KfSlider item={item} prop="y" local={local} commit={commit} min={-0.5} max={1.5} step={0.001} def={0.5} />
          <KfSlider item={item} prop="scale" local={local} commit={commit} min={0.05} max={5} step={0.01} def={1} />
          <KfSlider item={item} prop="rotation" local={local} commit={commit} min={-180} max={180} step={1} def={0} />
          <KfSlider item={item} prop="opacity" local={local} commit={commit} min={0} max={1} step={0.01} def={1} />
          <div className="grid grid-cols-2 gap-1.5">
            <button onClick={() => setNested('transform', { flipH: !tr.flipH })} className={`h-8 rounded-md border text-[11px] font-semibold flex items-center justify-center gap-1 ${tr.flipH ? 'bg-white text-black border-white' : 'bg-black/30 border-white/10'}`}><FlipHorizontal className="w-3.5 h-3.5" /> Yatay çevir</button>
            <button onClick={() => setNested('transform', { flipV: !tr.flipV })} className={`h-8 rounded-md border text-[11px] font-semibold flex items-center justify-center gap-1 ${tr.flipV ? 'bg-white text-black border-white' : 'bg-black/30 border-white/10'}`}><FlipVertical className="w-3.5 h-3.5" /> Dikey çevir</button>
          </div>
          {(item.type === 'video' || item.type === 'image' || item.type === 'gif') && (
            <>
              <div className="text-[11px] font-semibold text-white/60 pt-1">Kırp</div>
              <Slider label="Sol" value={crop[0]} min={0} max={0.95} step={0.005} def={0} onChange={(v) => setNested('transform', { crop: [Math.min(v, crop[2] - 0.02), crop[1], crop[2], crop[3]] }, 'crop')} />
              <Slider label="Üst" value={crop[1]} min={0} max={0.95} step={0.005} def={0} onChange={(v) => setNested('transform', { crop: [crop[0], Math.min(v, crop[3] - 0.02), crop[2], crop[3]] }, 'crop')} />
              <Slider label="Sağ" value={1 - crop[2]} min={0} max={0.95} step={0.005} def={0} onChange={(v) => setNested('transform', { crop: [crop[0], crop[1], Math.max(1 - v, crop[0] + 0.02), crop[3]] }, 'crop')} />
              <Slider label="Alt" value={1 - crop[3]} min={0} max={0.95} step={0.005} def={0} onChange={(v) => setNested('transform', { crop: [crop[0], crop[1], crop[2], Math.max(1 - v, crop[1] + 0.02)] }, 'crop')} />
            </>
          )}
        </Section>
      )}
      {(item.type === 'video' || item.type === 'gif' || item.type === 'image') && <ChromaSection item={item} commit={commit} />}
      {item.type !== 'audio' && item.type !== 'adjustment' && <BlendMaskSection item={item} commit={commit} />}
      {item.type === 'gif' && (
        <Section title="GIF">
          <Toggle label="Döngü (sona gelince baştan)" value={item.loop !== false} onChange={(v) => set({ loop: v })} />
          <Toggle label="Tersten oynat" value={!!item.reverse} onChange={(v) => set({ reverse: v })} />
          <Slider label="Başlangıç karesi (sn)" value={item.in || 0} min={0} max={Math.max(0.1, item.media?.duration || 3)} step={0.01} def={0} onChange={(v) => set({ in: v }, 'gin')} />
        </Section>
      )}
    </div>
  );
}

// ---------- Chroma key (yeşil ekran) kısayolu: Genel sekmesinde doğrudan ayar ----------
function ChromaSection({ item, commit }) {
  const idx = (item.effects || []).findIndex((fx) => fx.type === 'chromaKey');
  const fx = idx >= 0 ? item.effects[idx] : null;
  const def = EFFECT_MAP.chromaKey;
  const params = fx ? { ...defaultParams(def), ...(fx.params || {}) } : null;
  const setParam = (key, v) => commit((p) => patchItem(p, item.id, (it) => ({ effects: it.effects.map((e, i) => (i === idx ? { ...e, params: { ...(e.params || {}), [key]: v } } : e)) })), { key: `ck-${key}-${item.id}` });
  const add = (color) => commit((p) => patchItem(p, item.id, (it) => ({ effects: [{ uid: `ck${Date.now()}`, type: 'chromaKey', enabled: true, params: { ...defaultParams(def), color } }, ...(it.effects || [])] })));
  const remove = () => commit((p) => patchItem(p, item.id, (it) => ({ effects: it.effects.filter((e) => e.type !== 'chromaKey') })));
  return (
    <Section title="Arka planı kaldır (Chroma Key)" right={fx ? <button title="Kaldır" onClick={remove} className="text-white/50 hover:text-red-300"><X className="w-3.5 h-3.5" /></button> : null}>
      {!fx ? (
        <div className="grid grid-cols-3 gap-1.5">
          {[['#00ff00', 'Yeşil'], ['#0047ff', 'Mavi'], ['#ff00ff', 'Pembe']].map(([c, l]) => (
            <button key={c} onClick={() => add(c)} className="h-8 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[11px] font-semibold flex items-center justify-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ background: c }} /> {l}
            </button>
          ))}
        </div>
      ) : (
        <>
          <Toggle label="Açık" value={fx.enabled !== false} onChange={(v) => commit((p) => patchItem(p, item.id, (it) => ({ effects: it.effects.map((e, i) => (i === idx ? { ...e, enabled: v } : e)) })))} />
          <ColorInput label="Anahtar renk" value={params.color} onChange={(v) => setParam('color', v)} />
          <Slider label="Benzerlik" value={params.similarity} min={0} max={1} step={0.005} def={0.4} onChange={(v) => setParam('similarity', v)} />
          <Slider label="Kenar yumuşaklığı" value={params.smoothness} min={0} max={1} step={0.005} def={0.08} onChange={(v) => setParam('smoothness', v)} />
          <Slider label="Renk taşması azaltma" value={params.spill} min={0} max={1} step={0.005} def={0.1} onChange={(v) => setParam('spill', v)} />
        </>
      )}
      <div className="text-[10px] text-white/50">Siyah zeminli efekt videolarında: Karışım modu → “Luma anahtar”.</div>
    </Section>
  );
}

function BlendMaskSection({ item, commit }) {
  const m = item.maskShape || { type: 'none' };
  const setMask = (patch, key) => commit((p) => patchItem(p, item.id, (it) => ({ maskShape: { x: 0.1, y: 0.1, w: 0.8, h: 0.8, feather: 0.15, ...(it.maskShape || {}), ...patch } })), key ? { key: `mk-${key}-${item.id}` } : undefined);
  return (
    <Section title="Karışım ve maske">
      <Select label="Karışım modu" value={item.blend || 'normal'} options={BLEND_MODES} onChange={(v) => commit((p) => patchItem(p, item.id, { blend: v === 'normal' ? undefined : v }))} />
      {item.blend === 'luma' && <div className="text-[10px] text-white/50">Siyah arka planlı efekt videolarında siyah alan silinir.</div>}
      <div className="text-[11px] text-white/60 pt-1">Maske</div>
      <Segmented value={m.type || 'none'} options={[['none', 'Yok'], ['rect', 'Dikdörtgen'], ['ellipse', 'Elips']]} onChange={(v) => setMask({ type: v })} />
      {m.type && m.type !== 'none' && (
        <>
          <Slider label="Konum X" value={m.x ?? 0.1} min={-0.5} max={1} step={0.005} onChange={(v) => setMask({ x: v }, 'x')} />
          <Slider label="Konum Y" value={m.y ?? 0.1} min={-0.5} max={1} step={0.005} onChange={(v) => setMask({ y: v }, 'y')} />
          <Slider label="Genişlik" value={m.w ?? 0.8} min={0.02} max={1.5} step={0.005} onChange={(v) => setMask({ w: v }, 'w')} />
          <Slider label="Yükseklik" value={m.h ?? 0.8} min={0.02} max={1.5} step={0.005} onChange={(v) => setMask({ h: v }, 'h')} />
          <Slider label="Yumuşak kenar" value={m.feather ?? 0.15} min={0} max={1} step={0.01} def={0.15} onChange={(v) => setMask({ feather: v }, 'f')} />
          <Toggle label="Maskeyi ters çevir" value={!!m.invert} onChange={(v) => setMask({ invert: v })} />
        </>
      )}
    </Section>
  );
}

// ---------- Ses ----------
// Videonun ayrı kaydedilmiş ses izleri (oyun / Discord / mikrofon): her biri ayrı seviye ve sessize alma
function LinkedAudioSection({ item, commit, ctx }) {
  const peers = (ctx.project?.items || []).filter((i) => i.type === 'audio' && i.linkGroup && i.linkGroup === item.linkGroup);
  if (!peers.length) return null;
  const patch = (id, v, key) => commit((p) => patchItem(p, id, v), key ? { key: `${key}-${id}` } : undefined);
  return (
    <Section title="Ses izleri">
      {peers.map((a) => (
        <div key={a.id} className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-white/80 truncate">{a.sourceLabel || a.name}</span>
            <button onClick={() => patch(a.id, { muted: !a.muted })} className={`text-[10px] px-1.5 h-5 rounded ${a.muted ? 'bg-red-500/30 text-red-200' : 'bg-white/10 text-white/70'}`}>{a.muted ? 'Sessiz' : 'Açık'}</button>
          </div>
          <Slider value={Math.round((a.volume ?? 1) * 100)} min={0} max={200} step={1} def={100} suffix="%" onChange={(v) => patch(a.id, { volume: v / 100 }, 'lvol')} />
        </div>
      ))}
      <div className="text-[10px] text-white/50">Bu klipte sesler ayrı kaydedildi; her biri kendi izinde. Bağlantıyı kopararak bağımsız taşıyabilirsin (sürüklerken Alt).</div>
    </Section>
  );
}

function AudioPanel({ item, commit, ctx }) {
  const { set } = useItemOps(item, commit);
  const local = Math.max(0, Math.min(item.duration, (ctx?.time ?? 0) - item.start));
  const vol = evalProp(item, 'volume', local);
  if (item.type === 'video' && item.audioSplit) {
    return (
      <div className="space-y-3">
        <LinkedAudioSection item={item} commit={commit} ctx={ctx} />
        {!item.linkGroup && <div className="text-[11px] text-white/50">Ses izleri bu videodan ayrıldı; zaman çizelgesindeki ses öğelerini seç.</div>}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {item.type === 'audio' && item.sourceLabel && (
        <div className="text-[11px] text-white/55">Kaynak: <b className="text-white/85">{item.sourceLabel}</b>{item.linkGroup ? ' · videoya bağlı' : ''}</div>
      )}
      <Section title="Ses düzeyi">
        <Toggle label="Sessize al" value={!!item.muted} onChange={(v) => set({ muted: v })} />
        <div className="flex items-end gap-1">
          <div className="flex-1 min-w-0">
            <Slider label="Seviye" value={Math.round(vol * 100)} min={0} max={200} step={1} def={100} suffix="%"
              onChange={(v) => commit((p) => patchItem(p, item.id, (it) => setAnimatable(it, 'volume', v / 100, local)), { key: `vol-${item.id}` })} />
          </div>
          <div className="pb-1.5">
            <Diamond on={!!keyframeAt(item, 'volume', local)} active={hasKeyframes(item, 'volume')} title="Ses zarfına anahtar kare"
              onClick={() => commit((p) => patchItem(p, item.id, (it) => toggleKeyframe(it, 'volume', local)))} />
          </div>
        </div>
      </Section>
      <Section title="Geçişler">
        <Slider label="Yavaşça aç (sn)" value={item.fadeIn || 0} min={0} max={Math.min(10, item.duration)} step={0.05} def={0} onChange={(v) => set({ fadeIn: v }, 'fi')} />
        <Slider label="Yavaşça kapat (sn)" value={item.fadeOut || 0} min={0} max={Math.min(10, item.duration)} step={0.05} def={0} onChange={(v) => set({ fadeOut: v }, 'fo')} />
      </Section>
      {!item.freeze && !hasRamp(item) && (
        <Section title="Hız">
          <Segmented value={item.speed} options={[[0.5, '0.5x'], [1, '1x'], [1.5, '1.5x'], [2, '2x']]} onChange={(v) => commit((p) => setSpeed(p, item.id, v))} />
          <Toggle label="Perdeyi koru" value={item.preservePitch !== false} onChange={(v) => set({ preservePitch: v })} />
        </Section>
      )}
      {item.type === 'video' && item.media?.hasAudio === false && <div className="text-[11px] text-white/50">Bu videoda ses parçası yok.</div>}
      {!(item.type === 'video' && item.media?.hasAudio === false) && <AudioExtras item={item} commit={commit} ctx={ctx} />}
    </div>
  );
}

// ---------- Filtreler ----------
const FAV_KEY = 'axt.editor.filterFavs';
const readFavs = () => { try { return JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); } catch (e) { return []; } };
function FiltersPanel({ item, commit, ctx }) {
  const { set, setNested } = useItemOps(item, commit);
  const current = item.filter?.name || 'normal';
  const [cat, setCat] = useState('all');
  const [favs, setFavs] = useState(readFavs);
  const toggleFav = (id) => {
    const next = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id];
    setFavs(next);
    try { localStorage.setItem(FAV_KEY, JSON.stringify(next)); } catch (e) { /* tarayıcı depolaması yok */ }
  };
  const cats = favs.length ? [...FILTER_CATEGORIES.slice(0, 1), ['fav', '★ Favoriler'], ...FILTER_CATEGORIES.slice(1)] : FILTER_CATEGORIES;
  const list = FILTERS.filter((f) => f.id === 'normal' || cat === 'all' || (cat === 'fav' ? favs.includes(f.id) : FILTER_CATEGORY[f.id] === cat));
  return (
    <div className="space-y-3">
      {current !== 'normal' && (
        <Section title="Yoğunluk">
          <Slider value={item.filter.intensity ?? 1} min={0} max={1} step={0.01} onChange={(v) => setNested('filter', { intensity: v }, 'fi')} />
        </Section>
      )}
      <div className="flex flex-wrap gap-1">
        {cats.map(([id, label]) => (
          <button key={id} onClick={() => setCat(id)} className={`h-6 px-2 rounded-full text-[11px] font-semibold ${cat === id ? 'bg-white text-black' : 'bg-white/[0.06] text-white/70 hover:text-white'}`}>{label}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {list.map((f) => (
          <div key={f.id} className="relative group/fav" onMouseEnter={() => f.id !== 'normal' && ctx?.setVfxPreview?.({ target: item.id, filter: f.id })} onMouseLeave={() => ctx?.setVfxPreview?.(null)}>
            <Tile label={f.name} image={thumb('filter', f.id)} active={current === f.id} onClick={() => { ctx?.setVfxPreview?.(null); set({ filter: { name: f.id, intensity: item.filter?.intensity ?? 1 } }); }} />
            {f.id !== 'normal' && (
              <button
                title={favs.includes(f.id) ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                onClick={() => toggleFav(f.id)}
                className={`absolute top-1 right-1 w-5 h-5 rounded-full bg-black/60 text-[11px] leading-none flex items-center justify-center ${favs.includes(f.id) ? 'text-brand-400' : 'text-white/70 opacity-0 group-hover/fav:opacity-100'}`}
              >★</button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Efektler ----------
function ParamControl({ def, value, onChange }) {
  if (def.type === 'color') return <ColorInput label={def.label} value={value} onChange={onChange} />;
  if (def.type === 'bool') return <Toggle label={def.label} value={!!value} onChange={onChange} />;
  if (def.type === 'select') return <Select label={def.label} value={String(value)} options={def.options} onChange={onChange} />;
  return <Slider label={def.label} value={Number(value)} min={def.min} max={def.max} step={def.step} def={def.default} onChange={onChange} />;
}

function EffectsPanel({ item, commit, ctx }) {
  const [open, setOpen] = useState(null);
  const local = Math.max(0, Math.min(item.duration, (ctx?.time ?? 0) - item.start));
  const effects = item.effects || [];
  const update = (fxUid, fn, key) => commit((p) => patchItem(p, item.id, (it) => ({ effects: it.effects.map((e) => (e.uid === fxUid ? fn(e) : e)) })), { key });
  const add = (type) => {
    const fx = { uid: uid('fx'), type, params: defaultParams(EFFECT_MAP[type]), enabled: true };
    commit((p) => patchItem(p, item.id, (it) => ({ effects: [...(it.effects || []), fx] })));
    setOpen(fx.uid);
  };
  const remove = (fxUid) => commit((p) => patchItem(p, item.id, (it) => ({ effects: it.effects.filter((e) => e.uid !== fxUid), keyframes: dropFxKeyframes(it.keyframes, fxUid) })));
  const moveFx = (fxUid, d) => commit((p) => patchItem(p, item.id, (it) => {
    const list = [...it.effects];
    const i = list.findIndex((e) => e.uid === fxUid);
    const j = i + d;
    if (i < 0 || j < 0 || j >= list.length) return {};
    [list[i], list[j]] = [list[j], list[i]];
    return { effects: list };
  }));
  // Sürükleyerek sıralama
  const [dragUid, setDragUid] = useState(null);
  const dropOn = (targetUid) => {
    if (!dragUid || dragUid === targetUid) return;
    commit((p) => patchItem(p, item.id, (it) => {
      const list = [...it.effects];
      const from = list.findIndex((e) => e.uid === dragUid);
      const to = list.findIndex((e) => e.uid === targetUid);
      if (from < 0 || to < 0) return {};
      const [m] = list.splice(from, 1);
      list.splice(to, 0, m);
      return { effects: list };
    }));
    setDragUid(null);
  };
  const duplicateFx = (fx) => commit((p) => patchItem(p, item.id, (it) => {
    const i = it.effects.findIndex((e) => e.uid === fx.uid);
    const copy = { ...structuredClone(fx), uid: uid('fx') };
    const list = [...it.effects];
    list.splice(i + 1, 0, copy);
    return { effects: list };
  }));
  const resetFx = (fx) => commit((p) => patchItem(p, item.id, (it) => ({
    effects: it.effects.map((e) => (e.uid === fx.uid ? { ...e, params: defaultParams(EFFECT_MAP[e.type]) } : e)),
    keyframes: dropFxKeyframes(it.keyframes, fx.uid),
  })));
  const isAdj = item.type === 'adjustment';
  return (
    <div className="space-y-3">
      {isAdj && (
        <Section title="VFX katmanı">
          <Select label="Kapsam" value={item.scope || 'all'} options={[['all', 'Altındaki tüm katmanlar'], ['below', 'Yalnızca hemen altındaki iz']]} onChange={(v) => commit((p) => patchItem(p, item.id, { scope: v === 'all' ? undefined : v }))} />
          <Slider label="Yavaşça gel (sn)" value={item.fxFadeIn || 0} min={0} max={Math.min(5, item.duration)} step={0.05} def={0} onChange={(v) => commit((p) => patchItem(p, item.id, { fxFadeIn: v }), { key: `ffi-${item.id}` })} />
          <Slider label="Yavaşça git (sn)" value={item.fxFadeOut || 0} min={0} max={Math.min(5, item.duration)} step={0.05} def={0} onChange={(v) => commit((p) => patchItem(p, item.id, { fxFadeOut: v }), { key: `ffo-${item.id}` })} />
          <button disabled={!effects.length} onClick={() => { ctx.saveVfxPreset(presetFromItem(item, item.name)); ctx.notify('Kombinasyon kaydedildi (VFX → Hazır)'); }}
            className="w-full h-8 rounded-md bg-white/10 hover:bg-white/15 text-[11px] font-semibold disabled:opacity-40">Kombinasyon olarak kaydet</button>
        </Section>
      )}
      <div className="grid grid-cols-2 gap-1.5">
        <button onClick={() => ctx.setLeft('vfx')} className="h-8 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[11px] font-semibold">VFX panelinden ekle</button>
        <button
          disabled={!effects.length}
          onPointerDown={() => ctx.setCompareOff(item.id)}
          onPointerUp={() => ctx.setCompareOff(null)}
          onPointerLeave={() => ctx.setCompareOff(null)}
          title="Basılı tut: efektsiz hâli göster"
          className="h-8 rounded-md bg-black/30 border border-white/10 hover:border-white/30 active:bg-white active:text-black text-[11px] font-semibold disabled:opacity-40"
        >Öncesi / sonrası</button>
      </div>
      {effects.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-white/60">Uygulanan efektler</div>
          {effects.map((fx, i) => {
            const def = EFFECT_MAP[fx.type];
            if (!def) return null;
            const isOpen = open === fx.uid;
            return (
              <div key={fx.uid} className={`rounded-lg bg-white/[0.05] ${dragUid && dragUid !== fx.uid ? 'ring-1 ring-white/10' : ''}`}
                onDragOver={(e) => { if (dragUid) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); dropOn(fx.uid); }}>
                <div className="flex items-center gap-1 h-9 px-2" draggable onDragStart={(e) => { setDragUid(fx.uid); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', fx.uid); }} onDragEnd={() => setDragUid(null)}>
                  <span className="cursor-grab text-white/50 text-[10px] select-none" title="Sürükleyerek sırala">⋮⋮</span>
                  <button onClick={() => setOpen(isOpen ? null : fx.uid)} className="flex-1 text-left text-[12px] font-semibold truncate">{def.name}</button>
                  <button title="Yukarı" disabled={i === 0} onClick={() => moveFx(fx.uid, -1)} className="text-white/50 hover:text-white disabled:opacity-20"><ChevronUp className="w-3.5 h-3.5" /></button>
                  <button title="Aşağı" disabled={i === effects.length - 1} onClick={() => moveFx(fx.uid, 1)} className="text-white/50 hover:text-white disabled:opacity-20"><ChevronDown className="w-3.5 h-3.5" /></button>
                  <button title="Aç/kapat" onClick={() => update(fx.uid, (e) => ({ ...e, enabled: e.enabled === false }))} className="text-white/50 hover:text-white">{fx.enabled === false ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}</button>
                  <button title="Çoğalt" onClick={() => duplicateFx(fx)} className="text-white/50 hover:text-white"><Copy className="w-3.5 h-3.5" /></button>
                  <button title="Varsayılana sıfırla" onClick={() => resetFx(fx)} className="text-white/50 hover:text-white"><RotateCcw className="w-3.5 h-3.5" /></button>
                  <button title="Kaldır" onClick={() => remove(fx.uid)} className="text-white/50 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
                {isOpen && def.params.length > 0 && (
                  <div className="px-2 pb-3 space-y-2.5">
                    {def.params.map((pd) => (pd.type === 'range' ? (
                      // Sayısal parametreler anahtar karelenebilir (◇): ör. bulanıklık gücü zamanla değişir
                      <KfSlider key={pd.key} item={item} prop={fxProp(fx.uid, pd.key)} label={pd.label} local={local} commit={commit}
                        min={pd.min} max={pd.max} step={pd.step} def={pd.default} />
                    ) : (
                      <ParamControl key={pd.key} def={pd} value={fx.params?.[pd.key] ?? pd.default}
                        onChange={(v) => update(fx.uid, (e) => ({ ...e, params: { ...e.params, [pd.key]: v } }), `fx-${fx.uid}-${pd.key}`)} />
                    )))}
                    {fx.type === 'regionBlur' && <TrackRegionButton item={item} fx={fx} commit={commit} ctx={ctx} />}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {EFFECTS.map((e) => (
          <Tile key={e.id} label={e.name} image={thumb('effect', e.id)} badge={e.isNew ? 'YENİ' : null} active={effects.some((x) => x.type === e.id)} onClick={() => add(e.id)} />
        ))}
      </div>
    </div>
  );
}

// ---------- Animasyon ----------
function AnimationPanel({ item, commit }) {
  const [slot, setSlot] = useState('in');
  const anim = item.anim || {};
  const cur = anim[slot] || {};
  const list = slot === 'in' ? IN_ANIMS : slot === 'out' ? OUT_ANIMS : LOOP_ANIMS;
  const setSlotData = (patch, key) => commit((p) => patchItem(p, item.id, (it) => ({ anim: { ...(it.anim || {}), [slot]: { ...(it.anim?.[slot] || {}), ...patch } } })), { key });
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 border-b border-white/10">
        {[['in', 'Giriş'], ['out', 'Çıkış'], ['loop', 'Döngü']].map(([id, l]) => (
          <button key={id} onClick={() => setSlot(id)} className={`h-8 text-[12px] font-semibold border-b-2 ${slot === id ? 'text-white border-white' : 'text-white/50 border-transparent'}`}>
            {l}{anim[id]?.type ? ' •' : ''}
          </button>
        ))}
      </div>
      {cur.type && (
        <Section title={list.find((a) => a.id === cur.type)?.name} right={<button onClick={() => setSlotData({ type: null })} className="text-[10px] text-white/50 hover:text-red-400">Kaldır</button>}>
          {slot !== 'loop' ? (
            <>
              <Slider label="Süre (sn)" value={cur.duration || 0.5} min={0.1} max={Math.max(0.2, Math.min(5, item.duration))} step={0.05} onChange={(v) => setSlotData({ duration: v }, `ad-${item.id}`)} />
              <Select label="Zamanlama" value={cur.ease || ''} options={ANIM_TIMINGS} onChange={(v) => setSlotData({ ease: v || undefined })} />
            </>
          ) : (
            <Slider label="Hız" value={cur.speed || 1} min={0.1} max={5} step={0.05} onChange={(v) => setSlotData({ speed: v }, `as-${item.id}`)} />
          )}
        </Section>
      )}
      {slot !== 'loop' && (
        <Section title="Kombo (giriş + çıkış)">
          <div className="grid grid-cols-2 gap-1.5">
            {ANIM_COMBOS.map((c) => {
              const on = anim.in?.type === c.in && anim.out?.type === c.out;
              return (
                <button
                  key={c.id}
                  onClick={() => commit((p) => patchItem(p, item.id, (it) => ({ anim: { ...(it.anim || {}), in: { ...(it.anim?.in || {}), type: c.in, duration: it.anim?.in?.duration || 0.5 }, out: { ...(it.anim?.out || {}), type: c.out, duration: it.anim?.out?.duration || 0.5 } } })))}
                  className={`h-8 px-1.5 rounded-md border text-[11px] font-semibold truncate ${on ? 'bg-white text-black border-white' : 'bg-black/30 border-white/10 hover:border-white/30'}`}
                  title={c.name}
                >{c.name}</button>
              );
            })}
          </div>
        </Section>
      )}
      <div className="grid grid-cols-2 gap-2">
        {list.map((a) => (
          <AnimTile key={a.id} anim={{ ...a, slot }} slot={slot} active={cur.type === a.id} onClick={() => setSlotData({ type: a.id, duration: cur.duration || 0.5, speed: cur.speed || 1 })} />
        ))}
      </div>
    </div>
  );
}

// ---------- Metin ----------
function TextPanel({ item, commit, focusRef }) {
  const t = item.text;
  const set = (patch, key) => commit((p) => patchItem(p, item.id, (it) => ({ text: { ...it.text, ...patch }, name: patch.content ? patch.content.split('\n')[0].slice(0, 40) : it.name })), { key: key ? `tx-${key}-${item.id}` : undefined });
  const applyPreset = (id) => {
    const anim = TEXT_ANIM_PRESETS.some((p) => p.id === id);
    const style = makeTextStyle(id, anim);
    set({ ...style, content: t.content });
  };
  return (
    <div className="space-y-3">
      <Section title="İçerik">
        <textarea aria-label="Yazı"
          ref={focusRef}
          value={t.content}
          onKeyDown={(e) => e.stopPropagation()}
          onChange={(e) => set({ content: e.target.value }, 'content')}
          rows={3}
          className="w-full rounded-md bg-black/40 border border-white/10 p-2 text-[13px] outline-none focus:border-white/30 resize-y"
        />
        <Select label="Hazır stil" value={t.preset || 'plain'} onChange={applyPreset} options={[...TEXT_PRESETS.map((p) => [p.id, p.name]), ...TEXT_ANIM_PRESETS.map((p) => [p.id, `${p.name} (hareketli)`])]} />
      </Section>
      <Section title="Yazı tipi">
        <Select value={t.font} onChange={(v) => set({ font: v })} options={FONTS.map((f) => [f, f])} />
        <Slider label="Boyut" value={t.size} min={8} max={400} step={1} onChange={(v) => set({ size: v }, 'size')} />
        <Select label="Kalınlık" value={String(t.weight)} onChange={(v) => set({ weight: Number(v) })} options={[[100, 'İnce'], [300, 'Hafif'], [400, 'Normal'], [600, 'Yarı kalın'], [700, 'Kalın'], [800, 'Çok kalın'], [900, 'Siyah']].map(([a, b]) => [String(a), b])} />
        <div className="grid grid-cols-3 gap-1.5">
          {[['left', 'Sol'], ['center', 'Orta'], ['right', 'Sağ']].map(([v, l]) => (
            <button key={v} onClick={() => set({ align: v })} className={`h-7 rounded-md text-[11px] border ${t.align === v ? 'bg-white text-black border-white' : 'bg-black/30 border-white/10'}`}>{l}</button>
          ))}
        </div>
        <Toggle label="İtalik" value={!!t.italic} onChange={(v) => set({ italic: v })} />
        <Toggle label="BÜYÜK HARF" value={!!t.uppercase} onChange={(v) => set({ uppercase: v })} />
        <Slider label="Harf aralığı" value={t.letterSpacing || 0} min={-0.1} max={0.6} step={0.005} def={0} onChange={(v) => set({ letterSpacing: v }, 'ls')} />
        <Slider label="Satır yüksekliği" value={t.lineHeight || 1.15} min={0.7} max={2.5} step={0.01} def={1.15} onChange={(v) => set({ lineHeight: v }, 'lh')} />
        <Slider label="Kutu genişliği (0 = otomatik)" value={t.boxWidth || 0} min={0} max={1800} step={10} def={0} onChange={(v) => set({ boxWidth: v }, 'bw')} />
        <Slider label="Piksel efekti" value={t.pixel || 0} min={0} max={16} step={1} def={0} onChange={(v) => set({ pixel: v }, 'px')} />
      </Section>
      <Section title="Dolgu">
        <Toggle label="Saydam dolgu" value={t.color === 'transparent'} onChange={(v) => set({ color: v ? 'transparent' : '#ffffff' })} />
        {t.color !== 'transparent' && <ColorInput label="Renk" value={t.color} onChange={(v) => set({ color: v }, 'color')} />}
        <Toggle label="Gradyan" value={!!t.gradient} onChange={(v) => set({ gradient: v ? ['#ffd400', '#ff2d55'] : null })} />
        {t.gradient && (
          <>
            <ColorInput label="Üst" value={t.gradient[0]} onChange={(v) => set({ gradient: [v, t.gradient[1]] }, 'g0')} />
            <ColorInput label="Alt" value={t.gradient[1]} onChange={(v) => set({ gradient: [t.gradient[0], v] }, 'g1')} />
          </>
        )}
      </Section>
      <Section title="Kontur">
        <Slider label="Kalınlık" value={t.strokeWidth || 0} min={0} max={0.3} step={0.005} def={0} onChange={(v) => set({ strokeWidth: v }, 'sw')} />
        <ColorInput label="Renk" value={t.stroke || '#000000'} onChange={(v) => set({ stroke: v }, 'sc')} />
      </Section>
      <Section title="Arka plan">
        <Toggle label="Kutu" value={!!t.bg} onChange={(v) => set({ bg: v })} />
        {t.bg && (
          <>
            <ColorInput label="Renk" value={t.bgColor} onChange={(v) => set({ bgColor: v }, 'bgc')} />
            <Slider label="Opaklık" value={t.bgOpacity ?? 0.6} min={0} max={1} step={0.01} onChange={(v) => set({ bgOpacity: v }, 'bgo')} />
            <Slider label="Boşluk" value={t.bgPad ?? 0.25} min={0} max={1} step={0.01} onChange={(v) => set({ bgPad: v }, 'bgp')} />
            <Slider label="Köşe" value={t.bgRadius ?? 0.15} min={0} max={1} step={0.01} onChange={(v) => set({ bgRadius: v }, 'bgr')} />
          </>
        )}
      </Section>
      <Section title="Gölge ve parıltı">
        <Toggle label="Gölge" value={!!t.shadow} onChange={(v) => set({ shadow: v })} />
        {t.shadow && (
          <>
            <ColorInput label="Gölge rengi" value={t.shadowColor} onChange={(v) => set({ shadowColor: v }, 'shc')} />
            <Slider label="Bulanıklık" value={t.shadowBlur} min={0} max={60} step={1} onChange={(v) => set({ shadowBlur: v }, 'shb')} />
            <Slider label="Uzaklık" value={t.shadowOffset} min={-40} max={40} step={1} onChange={(v) => set({ shadowOffset: v }, 'sho')} />
          </>
        )}
        <Slider label="Parıltı" value={t.glow || 0} min={0} max={80} step={1} def={0} onChange={(v) => set({ glow: v }, 'gl')} />
        {t.glow > 0 && <ColorInput label="Parıltı rengi" value={t.glowColor} onChange={(v) => set({ glowColor: v }, 'glc')} />}
      </Section>
      <Section title="Yazı animasyonu">
        <Select value={t.textAnim || ''} onChange={(v) => set({ textAnim: v || null })} options={[['', 'Yok'], ['typewriter', 'Daktilo'], ['letterPop', 'Harf patlaması'], ['barReveal', 'Bar açılış'], ['wave', 'Dalga'], ['glitch', 'Glitch'], ['fadeWords', 'Kelime kelime'], ['bounce', 'Zıplayan harfler'], ['slideLetters', 'Kayan harfler'], ['stamp', 'Damga'], ['karaoke', 'Karaoke'], ['scramble', 'Şifre çözme'], ['rainbow', 'Gökkuşağı']]} />
        {t.textAnim && <Slider label="Hız" value={t.textAnimSpeed || 1} min={0.2} max={4} step={0.05} def={1} onChange={(v) => set({ textAnimSpeed: v }, 'tas')} />}
        {(t.textAnim === 'barReveal' || t.textAnim === 'karaoke') && <ColorInput label="Vurgu rengi" value={t.barColor || '#c8ff00'} onChange={(v) => set({ barColor: v }, 'bar')} />}
      </Section>
    </div>
  );
}

// ---------- Şekil ----------
function ShapePanel({ item, commit }) {
  const s = item.shape;
  const set = (patch, key) => commit((p) => patchItem(p, item.id, (it) => ({ shape: { ...it.shape, ...patch } })), { key: key ? `sh-${key}-${item.id}` : undefined });
  const fx = isFxShape(s.kind);
  const isEmoji = s.kind === 'emoji';
  const isBadge = s.kind === 'badge';
  const plain = !fx && !isEmoji && !isBadge;
  const kinds = SHAPES.map((x) => [x.id, x.name]);
  return (
    <div className="space-y-3">
      <Section title={fx ? 'Efekt' : isEmoji || isBadge ? 'Sticker' : 'Şekil'}>
        {plain && <Select value={s.kind} onChange={(v) => set({ kind: v, ...(v === 'polygon' && !s.sides ? { sides: 7 } : {}) })} options={kinds} />}
        {fx && <Select value={s.kind} onChange={(v) => set({ kind: v })} options={FX_SHAPES} />}
        {(isEmoji || isBadge || s.kind === 'fx_killbanner') && (
          <div className="space-y-1">
            <div className="text-[11px] text-white/60">{isEmoji ? 'Emoji' : 'Yazı'}</div>
            <input aria-label="Yazı" value={s.text || ''} onChange={(e) => set({ text: e.target.value }, 'tx')} onKeyDown={(e) => e.stopPropagation()}
              className="w-full h-8 rounded-md bg-black/40 border border-white/10 px-2 text-[13px] text-white outline-none" />
          </div>
        )}
        <Slider label="Genişlik" value={s.w} min={4} max={3840} step={1} onChange={(v) => set({ w: v }, 'w')} />
        <Slider label="Yükseklik" value={s.h} min={4} max={2160} step={1} onChange={(v) => set({ h: v }, 'h')} />
        {s.kind === 'polygon' && <Slider label="Kenar sayısı" value={s.sides || 7} min={3} max={16} step={1} onChange={(v) => set({ sides: v }, 'sd')} />}
        {['rect', 'roundrect', 'frame'].includes(s.kind) && <Slider label="Köşe yuvarlaklığı" value={s.radius || 0} min={0} max={0.5} step={0.01} onChange={(v) => set({ radius: v }, 'r')} />}
        {fx && <Slider label="Rastgelelik tohumu" value={s.seed || 1} min={1} max={99} step={1} onChange={(v) => set({ seed: v }, 'seed')} />}
      </Section>
      {fx && (
        <Section title="Animasyon">
          <Slider label="Hız" value={s.speed ?? 1} min={0.1} max={4} step={0.05} def={1} onChange={(v) => set({ speed: v }, 'spd')} />
          <Slider label={s.kind === 'fx_hitmarker' || s.kind === 'fx_shockwave' ? 'Kalınlık' : 'Yoğunluk (parçacık sayısı)'} value={s.amount ?? 1} min={0.2} max={4} step={0.05} def={1} onChange={(v) => set({ amount: v }, 'amt')} />
          <Slider label="Parlama" value={s.glow ?? 0} min={0} max={1} step={0.01} def={0} onChange={(v) => set({ glow: v }, 'glw')} />
          <Toggle label="Döngü (öğe boyunca tekrarla)" value={!!s.loop} onChange={(v) => set({ loop: v })} />
          {s.loop && <Slider label="Döngü süresi (sn)" value={s.cycle || fxDuration(s.kind)} min={0.2} max={10} step={0.05} onChange={(v) => set({ cycle: v }, 'cyc')} />}
        </Section>
      )}
      {!isEmoji && (
        <Section title={isBadge ? 'Renkler' : 'Dolgu'}>
          <ColorInput label={plain ? 'Renk' : 'Ana renk'} value={s.fill} onChange={(v) => set({ fill: v }, 'f')} />
          {plain && <Select label="Gradyan" value={s.gradient || ''} options={[['', 'Yok (düz renk)'], ['vertical', 'Dikey'], ['horizontal', 'Yatay'], ['radial', 'Radyal']]} onChange={(v) => set({ gradient: v || undefined, fill2: s.fill2 || '#c6f432' })} />}
          {(isBadge || (plain && s.gradient) || ['fx_burst', 'fx_sparkle', 'fx_confetti', 'fx_glitch', 'fx_killbanner'].includes(s.kind)) && (
            <ColorInput label={s.kind === 'fx_killbanner' ? 'Alt şerit rengi' : 'İkinci renk'} value={s.fill2 || '#c6f432'} onChange={(v) => set({ fill2: v }, 'f2')} />
          )}
          {(s.kind === 'fx_confetti' || s.kind === 'fx_glitch') && (
            <Segmented value={s.palette || 'default'} options={[['default', 'Hazır renkler'], ['custom', 'Kendi renklerim']]} onChange={(v) => set({ palette: v })} />
          )}
          {(isBadge || s.kind === 'fx_killbanner') && <ColorInput label="Yazı rengi" value={s.textColor || '#ffffff'} onChange={(v) => set({ textColor: v }, 'tc')} />}
          <Slider label="Opaklık" value={s.fillOpacity ?? 1} min={0} max={1} step={0.01} onChange={(v) => set({ fillOpacity: v }, 'fo')} />
        </Section>
      )}
      {!fx && (
        <Section title={isEmoji ? 'Parıltı' : 'Kenarlık ve gölge'}>
          <Slider label={isEmoji ? 'Parıltı' : 'Kalınlık'} value={s.strokeWidth || 0} min={0} max={60} step={1} def={0} onChange={(v) => set({ strokeWidth: v }, 'sw')} />
          <ColorInput label="Renk" value={s.stroke} onChange={(v) => set({ stroke: v }, 'sc')} />
          {plain && <Toggle label="Kesikli kenarlık" value={!!s.dash} onChange={(v) => set({ dash: v })} />}
          {!isEmoji && <Slider label="Gölge" value={s.shadow || 0} min={0} max={1} step={0.01} def={0} onChange={(v) => set({ shadow: v }, 'shd')} />}
        </Section>
      )}
    </div>
  );
}

// ---------- Geçiş ----------
function TransitionPanel({ item, commit, clearSelection, edge = 'in', ctx }) {
  const [cat, setCat] = useState('all');
  if (!item) return <Empty>Geçiş bulunamadı.</Empty>;
  const key = edge === 'out' ? 'transitionOut' : 'transitionIn';
  const tr = item[key] || {};
  const set = (patch, k) => commit((p) => patchItem(p, item.id, (it) => ({ [key]: { ...(it[key] || { duration: 0.6 }), ...patch } })), { key: k });
  const fam = familyOf(tr.type);
  const list = TRANSITIONS.filter((t) => cat === 'all' || t.cat === cat);
  return (
    <div className="space-y-3">
      <div className="text-[11px] text-white/50">{edge === 'out' ? 'Klip sonu geçişi' : 'Kesim / klip başı geçişi'} · <b className="text-white/80">{TRANSITION_MAP[tr.type]?.name || '—'}</b></div>
      <Section title="Ayarlar">
        <Slider label="Süre (sn)" value={tr.duration || 0.6} min={0.1} max={Math.max(0.2, Math.min(4, item.duration * 2))} step={0.05} onChange={(v) => set({ duration: v }, `trd-${item.id}`)} />
        <Select label="Yumuşatma" value={tr.ease || 'linear'} options={TRANSITION_EASES} onChange={(v) => set({ ease: v === 'linear' ? undefined : v })} />
        {fam && (
          <div className="space-y-1">
            <div className="text-[11px] text-white/60">Yön</div>
            <Segmented value={tr.type} options={fam.dirs} onChange={(v) => set({ type: v })} />
          </div>
        )}
      </Section>
      <div className="grid grid-cols-2 gap-1.5">
        {edge === 'in' && <button onClick={() => ctx.applyTransitionAll(tr.type)} className="h-8 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[11px] font-semibold">Tüm kesimlere uygula</button>}
        <button onClick={() => { commit((p) => patchItem(p, item.id, { [key]: null })); clearSelection(); }} className={`h-8 rounded-md bg-red-500/15 hover:bg-red-500/25 text-red-300 text-[11px] font-semibold ${edge === 'in' ? '' : 'col-span-2'}`}>Geçişi kaldır</button>
      </div>
      <div className="flex flex-wrap gap-1">
        {TRANSITION_CATEGORIES.map(([id, label]) => (
          <button key={id} onClick={() => setCat(id)} className={`h-6 px-2 rounded-full text-[11px] font-semibold ${cat === id ? 'bg-white text-black' : 'bg-white/[0.06] text-white/70 hover:text-white'}`}>{label}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {list.map((t) => (
          <TransitionTile key={t.id} t={t} active={tr.type === t.id} onClick={() => set({ type: t.id })} />
        ))}
      </div>
    </div>
  );
}

// ---------- Proje ----------
function ProjectPanel({ project, commit, ctx }) {
  return (
    <div className="space-y-3">
      <Section title="Proje">
        <Select label="En-boy oranı" value={project.aspect} onChange={(v) => commit((p) => ({ ...p, aspect: v }))} options={Object.entries(ASPECTS).map(([k, a]) => [k, a.label])} />
        <Segmented value={project.fps} options={[[30, '30 FPS'], [60, '60 FPS']]} onChange={(v) => commit((p) => ({ ...p, fps: v }))} />
        <ColorInput label="Arka plan" value={project.background || '#000000'} onChange={(v) => commit((p) => ({ ...p, background: v }), { key: 'bg' })} />
        <Slider label="Varsayılan geçiş süresi (sn)" value={project.transitionDuration || 0.6} min={0.1} max={3} step={0.05} def={0.6} onChange={(v) => commit((p) => ({ ...p, transitionDuration: v }), { key: 'trd' })} />
      </Section>
      <Section title="Ses izleri">
        <Toggle label="Klip eklerken sesleri ayır (oyun / Discord / mikrofon)" value={project.splitAudio !== false} onChange={(v) => ctx.setSplitAudio(v)} />
      </Section>
      <Section title="Önizleme">
        <Slider label="Ana ses" value={Math.round(ctx.masterVolume * 100)} min={0} max={150} step={1} suffix="%" onChange={(v) => ctx.setMasterVolume(v / 100)} />
      </Section>
      <Section title="Kısayollar">
        <div className="text-[11px] text-white/55 leading-6">
          <div><b>Boşluk</b> oynat / duraklat</div>
          <div><b>S</b> oynatma kafasında böl</div>
          <div><b>Q / W</b> başı / sonu kafaya kırp</div>
          <div><b>Del</b> sil · <b>Ctrl+D</b> çoğalt</div>
          <div><b>Ctrl+Z / Ctrl+Y</b> geri al / yinele</div>
          <div><b>← →</b> kare adımı (Shift: 1 sn)</div>
          <div><b>Ctrl + tekerlek</b> zaman çizelgesini yakınlaştır</div>
          <div><b>Shift+Del</b> dalgalı sil · <b>G</b> boşlukları kapat</div>
          <div><b>Shift+M</b> işaretçi · <b>, / .</b> olaylara atla</div>
          <div><b>?</b> tüm kısayollar</div>
        </div>
      </Section>
    </div>
  );
}

export default function RightPanel({ tab, item, selection, project, commit, ctx, onClose, textFocusRef }) {
  const tabs = rightTabsFor(item, selection);
  const def = tabs.find((t) => t.id === tab) || tabs[0];
  const transitionItem = selection.type === 'transition' ? project.items.find((i) => i.id === selection.itemId) : null;
  return (
    <div className="w-[264px] shrink-0 bg-gray-900 rounded-xl flex flex-col min-h-0 overflow-hidden">
      <PanelHeader title={def.label} onClose={onClose} />
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-4">
        {def.id === 'project' && <ProjectPanel project={project} commit={commit} ctx={ctx} />}
        {def.id === 'transition' && <TransitionPanel item={transitionItem} commit={commit} clearSelection={() => ctx.select(null)} edge={selection.edge || 'in'} ctx={ctx} />}
        {item && def.id === 'general' && <GeneralPanel item={item} commit={commit} ctx={ctx} />}
        {item && def.id === 'audio' && <AudioPanel item={item} commit={commit} ctx={ctx} />}
        {item && def.id === 'color' && <ColorPanel item={item} commit={commit} ctx={ctx} />}
        {item && def.id === 'filters' && <FiltersPanel item={item} commit={commit} ctx={ctx} />}
        {item && def.id === 'effects' && <EffectsPanel item={item} commit={commit} ctx={ctx} />}
        {item && def.id === 'animation' && <AnimationPanel item={item} commit={commit} />}
        {item && def.id === 'text' && <TextPanel item={item} commit={commit} focusRef={textFocusRef} />}
        {item && def.id === 'shape' && <ShapePanel item={item} commit={commit} />}
      </div>
    </div>
  );
}

export function RightRail({ tabs, active, onSelect }) {
  return (
    <div className="w-[68px] shrink-0 flex flex-col items-center gap-1 pt-2">
      {tabs.map((t) => {
        const Icon = t.icon;
        return (
          <button key={t.id} onClick={() => onSelect(t.id)} className={`relative w-16 py-2 rounded-lg flex flex-col items-center gap-1 ${active === t.id ? 'bg-white/10 text-white' : 'text-white/55 hover:text-white'}`}>
            <Icon className="w-4 h-4" />
            <span className="text-[10px] font-semibold">{t.label}</span>
            {t.dot && <span className="absolute top-1.5 right-3 w-1.5 h-1.5 rounded-full bg-brand-400" />}
          </button>
        );
      })}
    </div>
  );
}
