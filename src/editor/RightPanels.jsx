import React, { useState } from 'react';
import {
  PenLine, AudioLines, SlidersHorizontal, Paintbrush, Sparkles, Wand, Type, Shapes, ArrowLeftRight, Settings2,
  FlipHorizontal, FlipVertical, Trash2, ChevronDown, ChevronUp, Eye, EyeOff, RotateCcw, Snowflake, Unlink, Copy,
} from 'lucide-react';
import { PanelHeader, Section, Slider, Toggle, Select, ColorInput, Segmented, Tile, Empty, NumberBox } from './ui';
import { EFFECTS, EFFECT_MAP, defaultParams } from './engine/effects';
import { FILTERS, DEFAULT_COLOR } from './engine/filters';
import { TRANSITIONS } from './engine/transitions';
import { IN_ANIMS, OUT_ANIMS, LOOP_ANIMS } from './engine/animations';
import { FONTS, TEXT_PRESETS, TEXT_ANIM_PRESETS, SHAPES, makeTextStyle } from './engine/text';
import { thumb } from './engine/thumbs';
import { AnimTile } from './LeftPanels';
import { ASPECTS, uid, maxDuration } from './model';
import { patchItem, setSpeed, clampTrim } from './actions';
import {
  KF_PROPS, EASES, evalProp, keyframeAt, setAnimatable, toggleKeyframe, clearKeyframes, setEase, allKeyframeTimes, hasKeyframes, kenBurns,
  fxProp, dropFxKeyframes,
} from './engine/keyframes';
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
        <button disabled={prev == null} onClick={() => ctx.seek(item.start + prev)} className="px-1.5 h-6 rounded bg-white/5 disabled:opacity-30">◀</button>
        <button disabled={next == null} onClick={() => ctx.seek(item.start + next)} className="px-1.5 h-6 rounded bg-white/5 disabled:opacity-30">▶</button>
      </div>
      {outside && <div className="text-[10px] text-amber-300/80">Oynatma kafası bu öğenin dışında; anahtar kare kenara yazılır.</div>}
      <div className="flex items-center gap-1.5">
        <select value={item.keyframeEase || 'ease'} onChange={(e) => commit((p) => patchItem(p, item.id, (it) => setEase(it, e.target.value)))}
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
            <button onClick={() => ctx.detachAudio(item.id)} className="h-8 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[11px] font-semibold flex items-center justify-center gap-1"><Unlink className="w-3 h-3" /> Sesi ayır</button>
            <button onClick={() => ctx.duplicate([item.id])} className="h-8 rounded-md bg-black/30 border border-white/10 hover:border-white/30 text-[11px] font-semibold flex items-center justify-center gap-1"><Copy className="w-3 h-3" /> Çoğalt</button>
          </div>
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
          <div className="text-[10px] text-white/40">Proje yataysa 9:16'ya geçer. Bölünmüşte üst parça kaynağın sol üst köşesidir (kamera); yerini Kırp ayarlarıyla değiştirebilirsin.</div>
          {item.type === 'video' && <ReframeButton item={item} commit={commit} ctx={ctx} />}
        </Section>
      )}
      {item.type !== 'audio' && (
        <Section title="Dönüşüm" right={<button title="Sıfırla" onClick={() => set({ keyframes: {}, transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, flipH: false, flipV: false, fit: tr.fit || 'contain', crop: [0, 0, 1, 1] } })} className="text-white/40 hover:text-white"><RotateCcw className="w-3.5 h-3.5" /></button>}>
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
    </div>
  );
}

// ---------- Ses ----------
function AudioPanel({ item, commit, ctx }) {
  const { set } = useItemOps(item, commit);
  return (
    <div className="space-y-3">
      <Section title="Ses düzeyi">
        <Toggle label="Sessize al" value={!!item.muted} onChange={(v) => set({ muted: v })} />
        <Slider label="Seviye" value={Math.round((item.volume ?? 1) * 100)} min={0} max={200} step={1} def={100} suffix="%" onChange={(v) => set({ volume: v / 100 }, 'vol')} />
      </Section>
      <Section title="Geçişler">
        <Slider label="Yavaşça aç (sn)" value={item.fadeIn || 0} min={0} max={Math.min(10, item.duration)} step={0.05} def={0} onChange={(v) => set({ fadeIn: v }, 'fi')} />
        <Slider label="Yavaşça kapat (sn)" value={item.fadeOut || 0} min={0} max={Math.min(10, item.duration)} step={0.05} def={0} onChange={(v) => set({ fadeOut: v }, 'fo')} />
      </Section>
      {item.type === 'video' && item.media?.hasAudio === false && <div className="text-[11px] text-white/45">Bu videoda ses parçası yok.</div>}
      {!(item.type === 'video' && item.media?.hasAudio === false) && <AudioExtras item={item} commit={commit} ctx={ctx} />}
    </div>
  );
}

// ---------- Renk ----------
function ColorPanel({ item, commit }) {
  const { setNested, set } = useItemOps(item, commit);
  const c = { ...DEFAULT_COLOR, ...(item.color || {}) };
  const s = (k) => (v) => setNested('color', { [k]: v }, `color-${k}`);
  return (
    <div className="space-y-3">
      <Section title="Kanallar">
        <Slider label="Kırmızı" value={c.r} min={0} max={2} step={0.01} def={1} onChange={s('r')} />
        <Slider label="Yeşil" value={c.g} min={0} max={2} step={0.01} def={1} onChange={s('g')} />
        <Slider label="Mavi" value={c.b} min={0} max={2} step={0.01} def={1} onChange={s('b')} />
        <Slider label="Opaklık" value={c.opacity} min={0} max={1} step={0.01} def={1} onChange={s('opacity')} />
      </Section>
      <Section title="Renk">
        <Slider label="Doygunluk" value={c.saturation} min={0} max={3} step={0.01} def={1} onChange={s('saturation')} />
        <Slider label="Ton" value={c.hue} min={-180} max={180} step={1} def={0} onChange={s('hue')} />
        <Slider label="Canlılık" value={c.vibrance} min={-1} max={1} step={0.01} def={0} onChange={s('vibrance')} />
      </Section>
      <Section title="Işık">
        <Slider label="Parlaklık" value={c.brightness} min={0} max={3} step={0.01} def={1} onChange={s('brightness')} />
        <Slider label="Kontrast" value={c.contrast} min={0} max={3} step={0.01} def={1} onChange={s('contrast')} />
        <Slider label="Gama" value={c.gamma} min={0.1} max={3} step={0.01} def={1} onChange={s('gamma')} />
      </Section>
      <button onClick={() => set({ color: { ...DEFAULT_COLOR } })} className="w-full h-8 rounded-md bg-white/10 hover:bg-white/15 text-[12px] font-semibold">Varsayılana dön</button>
    </div>
  );
}

// ---------- Filtreler ----------
function FiltersPanel({ item, commit }) {
  const { set, setNested } = useItemOps(item, commit);
  const current = item.filter?.name || 'normal';
  return (
    <div className="space-y-3">
      {current !== 'normal' && (
        <Section title="Yoğunluk">
          <Slider value={item.filter.intensity ?? 1} min={0} max={1} step={0.01} onChange={(v) => setNested('filter', { intensity: v }, 'fi')} />
        </Section>
      )}
      <div className="grid grid-cols-2 gap-2">
        {FILTERS.map((f) => (
          <Tile key={f.id} label={f.name} image={thumb('filter', f.id)} active={current === f.id} onClick={() => set({ filter: { name: f.id, intensity: item.filter?.intensity ?? 1 } })} />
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
  return (
    <div className="space-y-3">
      {effects.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-white/60">Uygulanan efektler</div>
          {effects.map((fx, i) => {
            const def = EFFECT_MAP[fx.type];
            if (!def) return null;
            const isOpen = open === fx.uid;
            return (
              <div key={fx.uid} className="rounded-lg bg-white/[0.05]">
                <div className="flex items-center gap-1 h-9 px-2">
                  <button onClick={() => setOpen(isOpen ? null : fx.uid)} className="flex-1 text-left text-[12px] font-semibold truncate">{def.name}</button>
                  <button title="Yukarı" disabled={i === 0} onClick={() => moveFx(fx.uid, -1)} className="text-white/40 hover:text-white disabled:opacity-20"><ChevronUp className="w-3.5 h-3.5" /></button>
                  <button title="Aşağı" disabled={i === effects.length - 1} onClick={() => moveFx(fx.uid, 1)} className="text-white/40 hover:text-white disabled:opacity-20"><ChevronDown className="w-3.5 h-3.5" /></button>
                  <button title="Aç/kapat" onClick={() => update(fx.uid, (e) => ({ ...e, enabled: e.enabled === false }))} className="text-white/50 hover:text-white">{fx.enabled === false ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}</button>
                  <button title="Kaldır" onClick={() => remove(fx.uid)} className="text-white/40 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>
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
            <Slider label="Süre (sn)" value={cur.duration || 0.5} min={0.1} max={Math.max(0.2, Math.min(5, item.duration))} step={0.05} onChange={(v) => setSlotData({ duration: v }, `ad-${item.id}`)} />
          ) : (
            <Slider label="Hız" value={cur.speed || 1} min={0.1} max={5} step={0.05} onChange={(v) => setSlotData({ speed: v }, `as-${item.id}`)} />
          )}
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
        <textarea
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
  return (
    <div className="space-y-3">
      <Section title="Şekil">
        <Select value={s.kind} onChange={(v) => set({ kind: v })} options={SHAPES.map((x) => [x.id, x.name])} />
        <Slider label="Genişlik" value={s.w} min={4} max={3000} step={1} onChange={(v) => set({ w: v }, 'w')} />
        <Slider label="Yükseklik" value={s.h} min={4} max={3000} step={1} onChange={(v) => set({ h: v }, 'h')} />
        {s.kind === 'rect' && <Slider label="Köşe yuvarlaklığı" value={s.radius || 0} min={0} max={0.5} step={0.01} onChange={(v) => set({ radius: v }, 'r')} />}
      </Section>
      <Section title="Dolgu">
        <ColorInput label="Renk" value={s.fill} onChange={(v) => set({ fill: v }, 'f')} />
        <Slider label="Opaklık" value={s.fillOpacity ?? 1} min={0} max={1} step={0.01} onChange={(v) => set({ fillOpacity: v }, 'fo')} />
      </Section>
      <Section title="Kenarlık">
        <Slider label="Kalınlık" value={s.strokeWidth || 0} min={0} max={60} step={1} def={0} onChange={(v) => set({ strokeWidth: v }, 'sw')} />
        <ColorInput label="Renk" value={s.stroke} onChange={(v) => set({ stroke: v }, 'sc')} />
      </Section>
    </div>
  );
}

// ---------- Geçiş ----------
function TransitionPanel({ item, commit, clearSelection }) {
  if (!item) return <Empty>Geçiş bulunamadı.</Empty>;
  const tr = item.transitionIn || {};
  const set = (patch, key) => commit((p) => patchItem(p, item.id, (it) => ({ transitionIn: { ...(it.transitionIn || { duration: 0.6 }), ...patch } })), { key });
  return (
    <div className="space-y-3">
      <Section title="Süre">
        <Slider value={tr.duration || 0.6} min={0.1} max={Math.max(0.2, Math.min(4, item.duration * 2))} step={0.05} onChange={(v) => set({ duration: v }, `trd-${item.id}`)} />
      </Section>
      <button onClick={() => { commit((p) => patchItem(p, item.id, { transitionIn: null })); clearSelection(); }} className="w-full h-8 rounded-md bg-red-500/15 hover:bg-red-500/25 text-red-300 text-[12px] font-semibold">Geçişi kaldır</button>
      <div className="grid grid-cols-2 gap-2">
        {TRANSITIONS.map((t) => (
          <Tile key={t.id} label={t.name} image={thumb('transition', t.id)} active={tr.type === t.id} onClick={() => set({ type: t.id })} />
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
    <div className="w-[264px] shrink-0 bg-[#18181b] rounded-xl flex flex-col min-h-0 overflow-hidden">
      <PanelHeader title={def.label} onClose={onClose} />
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-4">
        {def.id === 'project' && <ProjectPanel project={project} commit={commit} ctx={ctx} />}
        {def.id === 'transition' && <TransitionPanel item={transitionItem} commit={commit} clearSelection={() => ctx.select(null)} />}
        {item && def.id === 'general' && <GeneralPanel item={item} commit={commit} ctx={ctx} />}
        {item && def.id === 'audio' && <AudioPanel item={item} commit={commit} ctx={ctx} />}
        {item && def.id === 'color' && <ColorPanel item={item} commit={commit} />}
        {item && def.id === 'filters' && <FiltersPanel item={item} commit={commit} />}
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
            {t.dot && <span className="absolute top-1.5 right-3 w-1.5 h-1.5 rounded-full bg-[#c6f432]" />}
          </button>
        );
      })}
    </div>
  );
}
