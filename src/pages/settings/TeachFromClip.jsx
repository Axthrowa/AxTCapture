import React, { useEffect, useRef, useState } from 'react';
import { Check, Eye, GraduationCap, Plus, Trash2, X } from 'lucide-react';
import { call, formatClock } from '../../lib/desktop';
import { useHold } from '../../lib/useHold';
import { releaseVideo } from '../../shell/eventMarkers';
import { RegionPicker, addTriggers } from './ScreenTriggers';
import { Button } from '../../components/ui';

/** Denenecek klip sayısı ve uzunluğu: her klip baştan sona çözülür. */
const TRY_CLIPS = 12;
const TRY_SECONDS = 180;
const MAX_SAMPLES = 6;
/** Algılayıcının güvenilir sayıldığı sınırlar (doğruluk, yakalama). */
const GOAL = { precision: 0.95, recall: 0.9 };

const near = (a, b) => a.clip === b.clip && Math.abs(a.second - b.second) <= 1;
const percent = (part, whole) => (whole ? `%${Math.round((part / whole) * 100)}` : '—');

/** Klipten öğretme: an ve bölge işaretlenir, şablon çıkarılır, oyunun kliplerinde denenir. */
export default function TeachFromClip({ opt, setOpt, preset, clips, games, choicesFor, labelFor, onClose }) {
  const [game, setGame] = useState(preset?.game || games[0] || '');
  const [event, setEvent] = useState(preset?.event || 'kill');
  const [label, setLabel] = useState(preset?.label || '');
  const [clipId, setClipId] = useState('');
  useHold();
  const [second, setSecond] = useState(0);
  const [length, setLength] = useState(0);
  const [region, setRegion] = useState(preset?.region || null);
  const [samples, setSamples] = useState([]); // { clip, second }; bölge ilk örneğin karesinde seçilidir
  const [trial, setTrial] = useState(null); // { trigger, clips: [{ id, scores }], report }
  const [verdicts, setVerdicts] = useState([]); // { clip, second, right }
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const video = useRef(null);
  const run = useRef(0);
  const seekTo = useRef(0);

  const own = clips.filter((c) => c.game?.toLowerCase() === game.toLowerCase());
  const clip = own.find((c) => c.id === clipId) || own[0];
  const byId = (id) => clips.find((c) => c.id === id);

  useEffect(() => () => { run.current += 1; }, []);
  useEffect(() => {
    const el = video.current;
    if (!el) return undefined;
    if (!el.getAttribute('src') && clip?.videoUrl) el.src = clip.videoUrl;
    return () => releaseVideo(el);
  }, [clip?.id]);

  const reset = () => {
    run.current += 1;
    setBusy('');
    setSamples([]);
    setTrial(null);
    setVerdicts([]);
  };
  const seek = (to) => {
    const at = Math.min(Math.max(0, to), Math.max(0, (video.current?.duration || length) - 0.05));
    setSecond(at);
    if (video.current) video.current.currentTime = at;
  };
  const show = (id, at) => {
    video.current?.scrollIntoView({ block: 'nearest' });
    if (clip?.id === id) return seek(at);
    seekTo.current = at;
    setClipId(id);
    setSecond(at);
    return undefined;
  };

  const addSample = () => {
    if (!samples.length && (!region || region[2] < 0.005 || region[3] < 0.005)) {
      setMessage('Önce videonun üzerinde bildirimi sürükleyerek seç.');
      return;
    }
    setMessage('');
    setTrial(null);
    setSamples([...samples, { clip: clip.id, second }]);
  };
  const removeSample = (index) => {
    if (!index) return reset();
    setTrial(null);
    return setSamples(samples.filter((_, i) => i !== index));
  };

  // Örnekler ve "Doğru" denen bulgular olayın gerçekten olduğu anlardır.
  const report = (trigger, scanned, given, expected = null) => {
    const real = [...samples, ...given.filter((v) => v.right)];
    return call('screen_trigger_report', {
      trigger,
      expected,
      clips: scanned.map(({ id, scores }) => ({ scores, marks: real.filter((r) => r.clip === id).map((r) => r.second) })),
    });
  };

  const learn = async () => {
    const mine = (run.current += 1);
    const stale = () => run.current !== mine;
    setMessage('');
    setBusy('Öğreniliyor…');
    try {
      const [template, { expected, search }] = await call('teach_screen_trigger', {
        samples: samples.map((s) => ({ path: byId(s.clip).path, second: s.second })),
        region,
      });
      if (stale()) return;
      const kind = choicesFor(game).find(([id]) => id === event)?.[2] || event;
      const trigger = {
        id: `scr${Date.now()}`,
        game,
        event,
        label: label || `${labelFor(game, event)} (ekran)`,
        region,
        search,
        template,
        threshold: 0.75,
        // Yeniden doğuşlu modlarda iki ölüm arası 4-5 saniyeye iner.
        cooldown: kind === 'death' ? 3 : 6,
        enabled: true,
      };
      const taught = own.filter((c) => samples.some((s) => s.clip === c.id));
      const others = own.filter((c) => !taught.includes(c) && c.duration <= TRY_SECONDS).slice(0, TRY_CLIPS);
      const queue = [...taught, ...others];
      const scanned = [];
      let failed = 0;
      for (const [i, c] of queue.entries()) {
        setBusy(`Kliplerde deneniyor ${i + 1}/${queue.length}…`);
        try {
          scanned.push({ id: c.id, scores: await call('scan_screen_trigger', { trigger, path: c.path }) });
        } catch {
          failed += 1;
        }
        if (stale()) return;
      }
      const result = await report(trigger, scanned, verdicts, expected);
      if (stale()) return;
      setTrial({ trigger: { ...trigger, threshold: result.threshold }, clips: scanned, report: result });
      if (failed) setMessage(`${failed} klip okunamadı, denemeye katılmadı.`);
      else if (!result.distinct) setMessage('Bu bölge olay yokken de benzer görünüyor. Bildirimin yalnızca yazısını ya da simgesini saracak şekilde yeniden seç.');
    } catch (e) {
      if (!stale()) setMessage(String(e));
    }
    if (!stale()) setBusy('');
  };

  const judge = async (threshold, given) => {
    const mine = (run.current += 1);
    const trigger = { ...trial.trigger, threshold };
    setVerdicts(given);
    setTrial((t) => ({ ...t, trigger }));
    try {
      const result = await report(trigger, trial.clips, given);
      if (run.current === mine) setTrial((t) => ({ ...t, report: result }));
    } catch (e) {
      setMessage(String(e));
    }
  };

  const save = () => {
    setOpt(addTriggers(opt, [trial.trigger]));
    const ids = choicesFor(game).map(([id]) => id);
    const next = ids[ids.indexOf(event) + 1] || event;
    reset();
    setRegion(null);
    setLabel('');
    setEvent(next);
    setMessage(`${labelFor(game, trial.trigger.event)} eklendi. ${next === event ? '' : `Sıradaki: ${labelFor(game, next)}. `}Bitince ayarları kaydetmeyi unutma.`);
  };

  const found = trial ? trial.report.found.flatMap((list, i) => list.map((f) => ({ ...f, clip: trial.clips[i].id }))) : [];
  const missed = trial ? trial.report.missed.flatMap((list, i) => list.map((at) => ({ second: at, clip: trial.clips[i].id }))) : [];
  const extra = found.filter((f) => !f.marked);
  const wrong = extra.filter((f) => verdicts.some((v) => !v.right && near(v, f)));
  const waiting = extra.filter((f) => !wrong.includes(f));
  const right = found.length - extra.length;
  const real = samples.length + verdicts.filter((v) => v.right).length;
  const good = trial && right / Math.max(1, right + wrong.length) >= GOAL.precision && (real - missed.length) / Math.max(1, real) >= GOAL.recall;
  const field = 'rounded-lg border border-gray-700 bg-gray-950 px-2 py-2 text-white';

  return (
    <div className="rounded-xl border border-gray-700 bg-gray-950/60 p-3 space-y-3 text-xs text-gray-300">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Oyun" value={game} onChange={(e) => { reset(); setRegion(null); setGame(e.target.value); }} className={field}>
          {games.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <select aria-label="Olay" value={event} onChange={(e) => { reset(); setRegion(null); setEvent(e.target.value); }} className={field}>
          {choicesFor(game).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Klip başlığı (ör. Eleme)" className={`w-40 ${field}`} />
        <div className="flex-1" />
        <button onClick={onClose} aria-label="Sihirbazı kapat" className="rounded-lg bg-gray-800 px-3 py-2 text-white"><X className="w-3.5 h-3.5" /></button>
      </div>
      <p className="max-w-2xl leading-relaxed text-gray-400">
        Klipte olayın bildirimi ekrandayken dur, bildirimin hep aynı kalan yazısını ya da simgesini sürükleyerek seç ve anı ekle.
        Ölüm listesinde kendi adını seç. Üç farklı an yeterlidir; sonraki anlarda bölge seçmene gerek yok, yeri biraz değişse de bulunur.
      </p>

      {!clip ? (
        <p className="text-gray-400">Bu oyundan klip yok.</p>
      ) : (
        <>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {own.slice(0, 40).map((c) => (
              <button key={c.id} title={c.title} onClick={() => show(c.id, 0)} className={`shrink-0 w-28 aspect-video rounded-md overflow-hidden bg-black ring-2 ${clip.id === c.id ? 'ring-lime-400' : 'ring-transparent'}`}>
                {c.thumbnailUrl && <img src={c.thumbnailUrl} alt={c.title} className="w-full h-full object-cover" />}
              </button>
            ))}
          </div>
          {/* Öteki örneklerde bildirimin yeri değişebilir; çerçeve yalnızca seçildiği karede doğrudur. */}
          <RegionPicker region={!samples.length || near(samples[0], { clip: clip.id, second }) ? region : null} onChange={samples.length ? null : setRegion}>
            <video
              key={clip.id}
              ref={video}
              src={clip.videoUrl}
              muted
              preload="auto"
              className="block w-full"
              onLoadedMetadata={(e) => {
                setLength(e.currentTarget.duration || 0);
                e.currentTarget.currentTime = seekTo.current;
                seekTo.current = 0;
              }}
              onError={() => setMessage('Bu klip burada oynatılamıyor; başka bir klip seç.')}
            />
          </RegionPicker>
          <div className="flex flex-wrap items-center gap-2">
            {[[-1, '−1 sn'], [-0.1, '−0,1'], [0.1, '+0,1'], [1, '+1 sn']].map(([by, name]) => (
              <button key={name} onClick={() => seek(second + by)} className="rounded-lg bg-gray-800 px-2 py-1.5 text-white hover:bg-gray-700">{name}</button>
            ))}
            <input aria-label="Klipteki an" type="range" min="0" max={length || 1} step="0.05" value={second} onChange={(e) => seek(Number(e.target.value))} className="min-w-40 flex-1 accent-brand-500" />
            <span className="font-mono text-brand-300">{formatClock(second)}</span>
            {!busy && samples.length < MAX_SAMPLES && <Button onClick={addSample}><Plus className="w-3.5 h-3.5" /> Bu anı ekle</Button>}
          </div>
        </>
      )}

      {samples.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {samples.map((s, i) => (
            <span key={i} className="flex items-center gap-1.5 rounded-lg border border-gray-700 bg-gray-950 px-2 py-1.5">
              <button onClick={() => show(s.clip, s.second)} className="text-white hover:text-lime-300">{i + 1}. an · {formatClock(s.second)}</button>
              <button onClick={() => removeSample(i)} aria-label={`${i + 1}. anı sil`} title={i ? 'Sil' : 'Bölge bu anda seçildi; silinirse baştan başlanır'} disabled={!!busy} className="text-gray-400 hover:text-red-400 disabled:opacity-40"><Trash2 className="w-3 h-3" /></button>
            </span>
          ))}
          <div className="flex-1" />
          {busy ? (
            <>
              <span role="status">{busy}</span>
              <Button onClick={() => { run.current += 1; setBusy(''); }}>Durdur</Button>
            </>
          ) : (
            <Button tone="primary" onClick={learn}><GraduationCap className="w-3.5 h-3.5" /> Öğren ve kliplerde dene</Button>
          )}
        </div>
      )}
      {samples.length > 0 && samples.length < 3 && <p className="text-gray-500">{3 - samples.length} an daha eklersen algılama daha güvenilir olur.</p>}
      {message && <p className="text-amber-300">{message}</p>}

      {trial && (
        <div className="space-y-2 border-t border-gray-800 pt-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span>Yakalama: <b className="text-white">{percent(real - missed.length, real)}</b> (bilinen {real - missed.length}/{real} an)</span>
            <span>Doğruluk: <b className="text-white">{percent(right, right + wrong.length)}</b> ({right + wrong.length} bulgu{waiting.length ? `, ${waiting.length} tanesi kontrol bekliyor` : ''})</span>
            <span className={good && !waiting.length ? 'text-lime-400' : 'text-gray-500'}>
              Hedef: doğruluk %{GOAL.precision * 100}, yakalama %{GOAL.recall * 100}{good && !waiting.length ? ' · ulaşıldı' : ''}
            </span>
            <label className="flex items-center gap-2">
              Eşik
              <input type="range" min="50" max="98" value={Math.round(trial.trigger.threshold * 100)} onChange={(e) => judge(Number(e.target.value) / 100, verdicts)} className="w-24 accent-brand-500" />
              <span className="font-mono text-brand-300">%{Math.round(trial.trigger.threshold * 100)}</span>
            </label>
            <span className="text-gray-500">{trial.clips.length} klip denendi</span>
          </div>
          {[...waiting, ...wrong].map((f) => {
            const bad = wrong.includes(f);
            const say = (right) => judge(trial.trigger.threshold, [...verdicts.filter((v) => !near(v, f)), { clip: f.clip, second: f.second, right }]);
            return (
              <div key={`${f.clip}:${f.second}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-800 bg-gray-950/40 px-3 py-1.5">
                <button onClick={() => show(f.clip, f.second + 0.5)} className="flex items-center gap-1.5 text-white hover:text-lime-300">
                  <Eye className="w-3.5 h-3.5" /> {byId(f.clip)?.title} · {formatClock(f.second)}
                </button>
                <div className="flex-1" />
                {bad && <span className="text-red-300">Yanlış bulgu</span>}
                <button onClick={() => say(true)} className="flex items-center gap-1 rounded-lg bg-gray-800 px-2 py-1 text-white hover:bg-gray-700"><Check className="w-3 h-3" /> Doğru</button>
                {!bad && <button onClick={() => say(false)} className="flex items-center gap-1 rounded-lg bg-gray-800 px-2 py-1 text-white hover:bg-gray-700"><X className="w-3 h-3" /> Yanlış</button>}
              </div>
            );
          })}
          {missed.map((m) => (
            <button key={`${m.clip}:${m.second}`} onClick={() => show(m.clip, m.second)} className="flex items-center gap-1.5 text-amber-300 hover:text-amber-200">
              <Eye className="w-3.5 h-3.5" /> Kaçan an: {byId(m.clip)?.title} · {formatClock(m.second)}
            </button>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <Button tone="primary" onClick={save}>Algılayıcıyı ekle</Button>
            <span className="text-gray-500">Klipte olup burada görünmeyen bir an varsa onu da örnek olarak ekleyip yeniden öğret.</span>
          </div>
        </div>
      )}
    </div>
  );
}
