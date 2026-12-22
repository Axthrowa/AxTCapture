import React, { useEffect, useRef, useState } from 'react';
import { Plus, Trash2, Crosshair, FlaskConical, GraduationCap, X } from 'lucide-react';
import { call, fileUrl } from '../../lib/desktop';
import { Button } from '../../components/ui';
import { EVENT_LABELS } from './RecorderExtras';
import TeachFromClip from './TeachFromClip';

const EVENT_CHOICES = ['kill', 'knock', 'headshot', 'ace', 'clutch', 'death', 'assist', 'goal', 'save', 'demolish'];

/** Tetikleyici ekler. Oyunun açık olay seçimi varsa olay oraya da yazılır; yoksa öğretilen olay sessizce atlanırdı. */
export function addTriggers(opt, added) {
  const gameProfiles = (opt.gameProfiles || []).map((p) => {
    if (!p.events?.length) return p;
    const events = added.filter((t) => t.game?.toLowerCase() === p.game?.toLowerCase()).map((t) => t.event);
    return events.length ? { ...p, events: [...new Set([...p.events, ...events])] } : p;
  });
  return { screenTriggers: [...(opt.screenTriggers || []), ...added], gameProfiles };
}

/** Görüntü ya da video üzerinde sürükleyerek bölge seçimi (kesir olarak [x, y, w, h]); onChange yoksa kilitli. */
export function RegionPicker({ src, region, onChange, children }) {
  const box = useRef(null);
  const start = useRef(null);
  const at = (e) => {
    const r = box.current.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  return (
    <div
      ref={box}
      onPointerDown={(e) => {
        if (!onChange) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = at(e);
        onChange([...start.current, 0, 0]);
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const [x0, y0] = start.current;
        const [x1, y1] = at(e);
        onChange([Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)]);
      }}
      onPointerUp={() => (start.current = null)}
      className={`relative select-none ${onChange ? 'cursor-crosshair' : ''} rounded-lg overflow-hidden ring-1 ring-gray-700`}
    >
      {children || <img src={src} alt="" draggable={false} className="block w-full" />}
      {region && region[2] > 0 && (
        <div
          className="pointer-events-none absolute border-2 border-lime-400 bg-lime-400/15"
          style={{ left: `${region[0] * 100}%`, top: `${region[1] * 100}%`, width: `${region[2] * 100}%`, height: `${region[3] * 100}%` }}
        />
      )}
    </div>
  );
}

export default function ScreenTriggersPanel({ opt, setOpt, preset }) {
  const triggers = Array.isArray(opt.screenTriggers) ? opt.screenTriggers : [];
  const [shots, setShots] = useState([]);
  const [clips, setClips] = useState([]);
  const [lesson, setLesson] = useState(null); // klipten öğretme sihirbazı: { game, region, event, label }
  const [draft, setDraft] = useState(null); // { shot, region, game, event, label, threshold }
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [testing, setTesting] = useState({}); // id -> sonuç metni
  const box = useRef(null);
  const [catalog, setCatalog] = useState({ games: [], generic: [] });
  const games = catalog.games.map((g) => g.game);

  // Auto Clipping kataloğu: seçili oyunun olayları (ör. VALORANT → Ace, bıçak öldürme)
  useEffect(() => {
    call('auto_clip_catalog').then(setCatalog).catch(() => {});
  }, []);
  const choicesFor = (game) => {
    const g = catalog.games.find((x) => x.game.toLowerCase() === String(game || '').toLowerCase());
    // Ses vurgusu ekrandan öğretilmez.
    const own = (g?.events || catalog.generic).filter((e) => e.kind !== 'highlight').map((e) => [e.id, e.label, e.kind]);
    if (g && g.source !== 'generic') return own;
    return [...own, ...EVENT_CHOICES.filter((k) => !own.some(([id]) => id === k)).map((k) => [k, EVENT_LABELS[k] || k, k])];
  };
  const labelFor = (game, id) => choicesFor(game).find(([k]) => k === id)?.[1] || EVENT_LABELS[id] || id;

  useEffect(() => {
    fetch('/api/screenshots').then((r) => r.json()).then((list) => setShots(Array.isArray(list) ? list : [])).catch(() => {});
    fetch('/api/clips').then((r) => r.json()).then((list) => setClips((Array.isArray(list) ? list : []).filter((c) => c.path && c.game && !c.missing && c.kind !== 'screenshot'))).catch(() => {});
  }, []);

  // "Öğret" düğmesi (Rekabetçi oyunlar): oyun ve önerilen bölgeyle taslak aç.
  useEffect(() => {
    if (!preset) return;
    if (clips.some((c) => c.game.toLowerCase() === preset.game.toLowerCase())) {
      setDraft(null);
      setLesson({ ...preset, event: preset.event || 'kill' });
      setMessage('');
      box.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    setDraft({ shot: shots[0] || null, region: preset.region, game: preset.game, event: preset.event || 'kill', label: preset.label || '', threshold: 0.75 });
    setMessage(shots.length ? 'Önerilen bölge işaretlendi; simgeyi tam saracak şekilde sürükleyerek düzelt.' : '');
    box.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset]);

  const update = (id, patch) => setOpt({ screenTriggers: triggers.map((t) => (t.id === id ? { ...t, ...patch } : t)) });

  const save = async () => {
    if (!draft?.shot || !draft.region || draft.region[2] < 0.005 || draft.region[3] < 0.005) {
      setMessage('Ekran görüntüsünde bildirimin çıktığı bölgeyi sürükleyerek seç.');
      return;
    }
    if (!draft.game) {
      setMessage('Oyun seç.');
      return;
    }
    setBusy(true);
    try {
      const template = await call('make_screen_template', { image: draft.shot.path, region: draft.region });
      const trigger = {
        id: `scr${Date.now()}`,
        game: draft.game,
        event: draft.event,
        label: draft.label || `${labelFor(draft.game, draft.event)} (ekran)`,
        region: draft.region,
        template,
        threshold: draft.threshold,
        cooldown: 6,
        enabled: true,
      };
      setOpt(addTriggers(opt, [trigger]));
      setDraft(null);
      setMessage('Algılayıcı eklendi. Ayarları kaydetmeyi unutma.');
    } catch (e) {
      setMessage(String(e));
    }
    setBusy(false);
  };

  const test = async (trigger) => {
    const shot = shots.find((s) => s.id === testing[`${trigger.id}:shot`]) || shots[0];
    if (!shot) return;
    setTesting((t) => ({ ...t, [trigger.id]: 'Deneniyor…' }));
    try {
      const score = await call('test_screen_trigger', { trigger, path: shot.path });
      const ok = score >= trigger.threshold;
      setTesting((t) => ({ ...t, [trigger.id]: `${ok ? 'Eşleşti' : 'Eşleşmedi'} · %${Math.round(score * 100)}` }));
    } catch (e) {
      setTesting((t) => ({ ...t, [trigger.id]: String(e) }));
    }
  };

  return (
    <div ref={box} className="border-b border-gray-800 py-4 space-y-3">
      <div className="flex items-start justify-between gap-6">
        <div>
          <div className="text-sm font-semibold text-white">Ekrandan algılama</div>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-gray-400">
            Battlefield 6, Fortnite, VALORANT gibi resmi verisi olmayan oyunlarda: olayın bildirimini kendi klibinde ya da bir ekran görüntüsünde göster.
            Kayıt sırasında aynı bölge saniyede bir kontrol edilir; benzerlik eşiği geçince otomatik klip alınır. Oyun belleğine dokunulmaz.
          </p>
        </div>
        {!draft && !lesson && (
          <div className="flex shrink-0 gap-2">
            {clips.length > 0 && (
              <Button tone="primary" onClick={() => { setMessage(''); setLesson({ game: clips[0].game }); }}>
                <GraduationCap className="w-3.5 h-3.5" /> Klipten öğret
              </Button>
            )}
            <Button onClick={() => setDraft({ shot: shots[0] || null, region: null, game: games[0] || '', event: 'kill', label: '', threshold: 0.75 })}>
              <Plus className="w-3.5 h-3.5" /> Ekran görüntüsünden
            </Button>
          </div>
        )}
      </div>
      {message && <p className="text-xs text-amber-300">{message}</p>}

      {lesson && (
        <TeachFromClip
          key={`${lesson.game}:${lesson.nonce || ''}`}
          opt={opt}
          setOpt={setOpt}
          preset={lesson}
          clips={clips}
          games={[...new Set(clips.map((c) => c.game))]}
          choicesFor={choicesFor}
          labelFor={labelFor}
          onClose={() => setLesson(null)}
        />
      )}

      {draft && (
        <div className="rounded-xl border border-gray-700 bg-gray-950/60 p-3 space-y-3">
          {shots.length === 0 ? (
            <p className="text-xs text-gray-400">Önce oyunda öldürme bildirimi ekrandayken ekran görüntüsü al (F7), sonra buraya dön.</p>
          ) : (
            <>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {shots.slice(0, 20).map((shot) => (
                  <button key={shot.id} onClick={() => setDraft({ ...draft, shot })} className={`shrink-0 w-28 aspect-video rounded-md overflow-hidden ring-2 ${draft.shot?.id === shot.id ? 'ring-lime-400' : 'ring-transparent'}`}>
                    <img src={shot.thumbnailUrl || fileUrl(shot.path)} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
              {draft.shot && <RegionPicker src={draft.shot.thumbnailUrl || fileUrl(draft.shot.path)} region={draft.region} onChange={(region) => setDraft({ ...draft, region })} />}
              <div className="flex flex-wrap items-center gap-2 text-xs text-gray-300">
                <select value={draft.game} onChange={(e) => setDraft({ ...draft, game: e.target.value })} className="rounded-lg border border-gray-700 bg-gray-950 px-2 py-2 text-white">
                  <option value="">Oyun</option>
                  {games.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
                <select value={draft.event} onChange={(e) => setDraft({ ...draft, event: e.target.value })} className="rounded-lg border border-gray-700 bg-gray-950 px-2 py-2 text-white">
                  {choicesFor(draft.game).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                </select>
                <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="Klip başlığı (ör. Eleme)" className="w-40 rounded-lg border border-gray-700 bg-gray-950 px-2 py-2 text-white" />
                <label className="flex items-center gap-2">
                  Eşik
                  <input type="range" min="50" max="98" value={Math.round(draft.threshold * 100)} onChange={(e) => setDraft({ ...draft, threshold: Number(e.target.value) / 100 })} className="w-24 accent-brand-500" />
                  <span className="font-mono text-brand-300">%{Math.round(draft.threshold * 100)}</span>
                </label>
                <div className="flex-1" />
                <button onClick={() => setDraft(null)} className="rounded-lg bg-gray-800 px-3 py-2 text-white"><X className="w-3.5 h-3.5" /></button>
                <button onClick={save} disabled={busy} className="rounded-lg bg-brand-600 px-3 py-2 font-semibold text-on-brand disabled:opacity-50">
                  {busy ? 'Kaydediliyor…' : 'Algılayıcıyı ekle'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {triggers.map((t) => (
        <div key={t.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-800 bg-gray-950/40 px-3 py-2 text-xs text-gray-300">
          <Crosshair className="w-4 h-4 text-lime-400" />
          <img src={fileUrl(t.template)} alt="" className="h-6 max-w-[120px] rounded object-contain bg-black" />
          <span className="font-semibold text-white">{t.label}</span>
          <span className="text-gray-500">{t.game} · {labelFor(t.game, t.event)}</span>
          <div className="flex-1" />
          <label className="flex items-center gap-1.5">
            Eşik
            <input type="range" min="50" max="98" value={Math.round((t.threshold ?? 0.75) * 100)} onChange={(e) => update(t.id, { threshold: Number(e.target.value) / 100 })} className="w-20 accent-brand-500" />
            <span className="font-mono text-brand-300 w-8">%{Math.round((t.threshold ?? 0.75) * 100)}</span>
          </label>
          <select
            value={testing[`${t.id}:shot`] || shots[0]?.id || ''}
            onChange={(e) => setTesting((x) => ({ ...x, [`${t.id}:shot`]: e.target.value }))}
            className="max-w-[140px] rounded-lg border border-gray-700 bg-gray-950 px-2 py-1.5 text-white"
            title="Denenecek ekran görüntüsü"
          >
            {shots.slice(0, 30).map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
          <button onClick={() => test(t)} className="flex items-center gap-1 rounded-lg bg-gray-800 px-2 py-1.5 text-white hover:bg-gray-700">
            <FlaskConical className="w-3.5 h-3.5" /> Dene
          </button>
          {testing[t.id] && <span className="text-[11px] text-gray-400">{testing[t.id]}</span>}
          <input type="checkbox" checked={t.enabled !== false} onChange={(e) => update(t.id, { enabled: e.target.checked })} className="h-4 w-4 accent-brand-500" title="Açık" />
          <button onClick={() => setOpt({ screenTriggers: triggers.filter((x) => x.id !== t.id) })} className="p-1 text-gray-400 hover:text-red-400">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
