// Auto Clipping (Medal düzeni): ana anahtar, otomatik klip süresi, aranabilir oyun listesi ve oyun
// başına olaylar. Her olay ayrı açılır/kapanır, kendi olay öncesi/sonrası süresi olabilir ve test edilebilir.
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search, Play, Plug, ScanEye, Radio, FileText, Sparkles, Gamepad2 } from 'lucide-react';
import { call } from '../../lib/desktop';
import { pollShown } from '../../lib/events';
import { RESULT, STATE, actionFor } from '../../lib/autoClipStatus';
import { Button, Toggle } from '../../components/ui';
import { TEACH_PRESETS } from './CompetitivePanel';

const SOURCE_BADGE = {
  api: { label: 'Resmi API', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', icon: Radio },
  plugin: { label: 'Eklenti gerekli', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30', icon: Plug },
  log: { label: 'Oyun günlüğü', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30', icon: FileText },
  replay: { label: 'Replay + ekran', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30', icon: FileText },
  screen: { label: 'Ekran algılama', cls: 'bg-orange-500/15 text-orange-300 border-orange-500/30', icon: ScanEye },
  generic: { label: 'Genel algılama', cls: 'bg-gray-500/15 text-gray-300 border-gray-500/30', icon: Sparkles },
};

function Pill({ look, title }) {
  if (!look) return null;
  return (
    <span title={title} className={`flex shrink-0 items-center gap-1.5 text-[11px] font-semibold ${look.cls}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />{look.label}
    </span>
  );
}

function NumberBox({ value, onChange, placeholder, label }) {
  return (
    <input
      type="number"
      aria-label={label}
      min="0"
      max="180"
      value={value || ''}
      placeholder={placeholder}
      onChange={(e) => onChange(Math.max(0, Math.min(180, Number(e.target.value) || 0)))}
      className="w-14 rounded-md border border-gray-700 bg-gray-950 px-1.5 py-1 text-center text-[11px] text-white placeholder:text-gray-400"
    />
  );
}

export default function AutoClipPanel({ opt, setOpt, preRoll, postRoll, setRolls, onTeach }) {
  const [catalog, setCatalog] = useState({ games: [], generic: [] });
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState('');
  const [log, setLog] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [installed, setInstalled] = useState({}); // oyun → son kurulumun sonucu
  const [testing, setTesting] = useState('');

  useEffect(() => {
    call('auto_clip_catalog').then(setCatalog).catch(() => {});
  }, []);
  useEffect(() => {
    let alive = true;
    const read = (command, set) => call(command).then((l) => alive && set(Array.isArray(l) ? l : [])).catch(() => {});
    const tick = () => { read('auto_clip_events', setLog); read('auto_clip_status', setStatuses); };
    tick();
    const stop = pollShown(tick, 2000);
    return () => { alive = false; stop(); };
  }, []);

  const master = opt.autoCaptureEvents !== false;
  const off = Array.isArray(opt.autoClipOffGames) ? opt.autoClipOffGames : [];
  const profiles = Array.isArray(opt.gameProfiles) ? opt.gameProfiles : [];
  const profileOf = (game) => profiles.find((p) => p.game?.toLowerCase() === game.toLowerCase()) || { game };
  const saveProfile = (game, patch) => {
    const current = profileOf(game);
    const rest = profiles.filter((p) => p.game?.toLowerCase() !== game.toLowerCase());
    setOpt({ gameProfiles: [...rest, { ...current, ...patch, game }] });
  };

  const statusOf = (game) => statuses.find((s) => s.game === game);
  // Tek bir genel ayar her oyunu durduruyorsa nedeni her satırda değil bir kez yazılır.
  const blocked = statuses.length > 0 && statuses.every((s) => s.state === 'off' && s.note === statuses[0].note) ? statuses[0].note : '';
  const openGames = statuses.filter((s) => s.open).map((s) => s.game).join('|');
  const others = statuses.filter((s) => !catalog.games?.some((g) => g.game === s.game)
    && (s.open || (opt.screenTriggers || []).some((t) => t.game?.toLowerCase() === s.game.toLowerCase())));

  const install = async (game) => {
    let result = { ok: true, text: 'Kuruldu. Oyun açıksa yeniden başlat.' };
    try { await call('install_game_hook', { game }); } catch (e) { result = { ok: false, text: String(e) }; }
    setInstalled((all) => ({ ...all, [game]: result }));
    call('auto_clip_status').then(setStatuses).catch(() => {});
  };
  const teach = (game, event = 'kill') => onTeach?.({ event, ...TEACH_PRESETS.find((p) => p.game === game), game });
  const teachGame = (g) => teach(g.game, g.events.find((e) => e.kind !== 'highlight')?.id);
  const eventName = (e) => (catalog.games?.find((g) => g.game === e.game)?.events || catalog.generic || []).find((x) => x.id === e.event)?.label || e.event;

  const games = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr');
    const running = openGames.split('|');
    return (catalog.games || [])
      .filter((g) => !q || g.game.toLocaleLowerCase('tr').includes(q) || g.events.some((e) => e.label.toLocaleLowerCase('tr').includes(q)))
      .sort((a, b) => running.includes(b.game) - running.includes(a.game));
  }, [catalog, query, openGames]);

  const isEventOn = (g, e) => {
    const list = profileOf(g.game).events || [];
    // Öğretilen olay açık sayılır (models.rs: taught).
    if (!list.length) return e.defaultOn || (opt.screenTriggers || []).some((t) => t.enabled !== false && t.event === e.id && t.game?.toLowerCase() === g.game.toLowerCase());
    return list.includes(e.id) || (list.includes(e.kind) && !g.events.some((x) => x.id === e.id));
  };
  const setEvent = (g, e, on) => {
    const current = g.events.filter((x) => isEventOn(g, x)).map((x) => x.id);
    const next = on ? [...new Set([...current, e.id])] : current.filter((id) => id !== e.id);
    saveProfile(g.game, { events: next.length ? next : ['__none__'] });
  };
  const rollOf = (g, id) => (profileOf(g.game).eventRolls || []).find((r) => r.id === id) || { id, pre: 0, post: 0 };
  const setRoll = (g, id, patch) => {
    const rolls = (profileOf(g.game).eventRolls || []).filter((r) => r.id !== id);
    const next = { ...rollOf(g, id), ...patch };
    saveProfile(g.game, { eventRolls: next.pre || next.post ? [...rolls, next] : rolls });
  };
  const test = async (game, event) => {
    setTesting(`${game}:${event}`);
    try { await call('auto_clip_test', { game, event }); } catch (e) { /* ayrıntı olay listesinde */ }
    setTimeout(() => setTesting(''), 1500);
  };

  return (
    <div className="space-y-4 py-4">
      {/* Ana ayarlar */}
      <div className="rounded-xl border border-gray-800 bg-gray-900/40 divide-y divide-gray-800">
        <div className="flex items-center justify-between gap-4 p-4">
          <div>
            <div className="text-sm font-semibold text-white">Olayları otomatik yakala</div>
            <p className="mt-1 text-xs text-gray-400">Desteklenen oyunlarda öldürme, gol, galibiyet gibi anlar kısayola basmadan kaydedilir. Uzun kayıt (oturum) açıkken klip yerine yer imi eklenir.</p>
          </div>
          <Toggle checked={master} onChange={(v) => setOpt({ autoCaptureEvents: v })} label="Olayları otomatik yakala" />
        </div>
        <div className="flex items-center justify-between gap-4 p-4">
          <div>
            <div className="text-sm font-semibold text-white">Otomatik klip süresi</div>
            <p className="mt-1 text-xs text-gray-400">Olaydan önce ve sonra kaç saniye kaydedilsin (en fazla 180 sn). Oyun ve olay başına ayrıca değiştirilebilir.</p>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-gray-400">
            Önce <NumberBox label="Olaydan önce (saniye)" value={preRoll} onChange={(v) => setRolls({ pre: v || 3 })} />
            Sonra <NumberBox label="Olaydan sonra (saniye)" value={postRoll} onChange={(v) => setRolls({ post: v })} />
          </div>
        </div>
      </div>

      {/* Canlı olay göstergesi */}
      <div className="rounded-xl border border-gray-800 bg-gray-900/40 p-4">
        <div className="mb-2 text-sm font-semibold text-white">Son algılanan olaylar</div>
        {log.length === 0 ? (
          <p className="text-xs text-gray-400">Henüz olay gelmedi. Bir oyunda öldürme/gol olunca ya da aşağıdaki “Test” düğmesiyle burada görünür.</p>
        ) : (
          <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
            {log.map((e, i) => (
              <div key={i} title={`${e.event} · ${e.source}`} className="flex items-center gap-2 text-[11px]">
                <span className="w-14 shrink-0 tabular-nums text-gray-400">{e.at}</span>
                <span className="w-40 shrink-0 truncate text-gray-300">{e.game || '—'}</span>
                <span className="w-28 shrink-0 truncate font-semibold text-white">{eventName(e)}</span>
                <span className="mr-auto truncate text-gray-400" title={e.note}>{e.note}</span>
                <Pill look={RESULT[e.result]} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Oyun listesi */}
      <div className="rounded-xl border border-gray-800 bg-gray-900/40">
        <div className="flex items-center justify-between gap-3 border-b border-gray-800 p-4">
          <div>
            <div className="text-sm font-semibold text-white">Otomatik klip oyunları</div>
            <p className="mt-1 text-xs text-gray-400">Oyunu aç/kapat, olayları tek tek seç. Sağdaki durum, oyunun klip almaya hazır olup olmadığını gösterir.</p>
            {blocked && <p className="mt-1 text-xs font-semibold text-amber-300">Şu an hiçbir oyunda otomatik klip alınmaz: {blocked}</p>}
          </div>
          <label className="flex w-56 items-center gap-2 rounded-lg border border-gray-700 bg-gray-950 px-2 py-1.5">
            <Search className="h-3.5 w-3.5 text-gray-400" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Oyun ya da olay ara" className="w-full bg-transparent text-xs text-white outline-none" />
          </label>
        </div>
        <div className={`divide-y divide-gray-800 ${master ? '' : 'pointer-events-none opacity-50'}`}>
          {games.map((g) => {
            const enabled = !off.some((x) => x.toLowerCase() === g.game.toLowerCase());
            const expanded = open === g.game;
            const badge = SOURCE_BADGE[g.source] || SOURCE_BADGE.generic;
            const BadgeIcon = badge.icon;
            const onCount = g.events.filter((e) => isEventOn(g, e)).length;
            const status = enabled ? statusOf(g.game) : { state: 'off', note: 'Bu oyunu listeden kapattın.' };
            const action = actionFor(g.setup, status?.state);
            const result = installed[g.game];
            // Oyun açıkken ya da bir şey bozukken neden, satır açılmadan görünür.
            const loud = status && enabled && !blocked && (status.open || ['missing', 'silent'].includes(status.state));
            const toggleOpen = () => setOpen(expanded ? '' : g.game);
            return (
              <div key={g.game}>
                <div role="button" tabIndex={0} aria-expanded={expanded} onClick={toggleOpen} onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && toggleOpen()} className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-gray-800/40">
                  {expanded ? <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" />}
                  <Gamepad2 className="h-4 w-4 shrink-0 text-gray-400" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white">{g.game}</div>
                    {(result || loud) && <p className={`mt-0.5 text-[11px] ${result && !result.ok ? 'text-red-300' : 'text-gray-400'}`}>{result?.text || status.note}</p>}
                  </div>
                  <span className={`flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}><BadgeIcon className="h-3 w-3" />{badge.label}</span>
                  <span className="ml-auto flex shrink-0 items-center gap-3">
                    {action && !blocked && (
                      <Button onClick={(e) => { e.stopPropagation(); if (action === 'install') install(g.game); else if (action === 'teach') teachGame(g); else setOpen(g.game); }}>
                        {{ install: 'Kur', teach: 'Öğret', name: 'Adını yaz' }[action]}
                      </Button>
                    )}
                    <Pill look={STATE[status?.state]} title={status?.note} />
                    {enabled && <span className="w-16 text-right text-[11px] text-gray-400">{onCount}/{g.events.length} olay</span>}
                  </span>
                  <Toggle
                    checked={enabled}
                    label={`${g.game} otomatik klip`}
                    onChange={(v) => setOpt({ autoClipOffGames: v ? off.filter((x) => x.toLowerCase() !== g.game.toLowerCase()) : [...off, g.game] })}
                  />
                </div>
                {expanded && (
                  <div className={`space-y-3 bg-gray-950/40 px-4 pb-4 pt-1 ${enabled ? '' : 'opacity-50'}`}>
                    {status?.note && <p className="text-xs text-white">{status.note}</p>}
                    <p className="text-[11px] text-gray-400"><b className="text-gray-300">{g.sourceLabel}.</b> {g.note}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {(g.setup === 'gsi' || g.setup === 'rl_stats') && (
                        <Button onClick={() => install(g.game)}>{g.setup === 'gsi' ? 'GSI dosyasını kur' : 'Stats API’yi aç'}</Button>
                      )}
                      {g.setup === 'screen' && (
                        <Button onClick={() => teachGame(g)}>Ekran tetikleyicisi öğret</Button>
                      )}
                      {g.setup === 'warthunder' && (
                        <label className="flex items-center gap-2 text-[11px] text-gray-400">Oyun içi kullanıcı adın
                          <input value={opt.warThunderName || ''} onChange={(e) => setOpt({ warThunderName: e.target.value })} className="w-40 rounded-md border border-gray-700 bg-gray-950 px-2 py-1 text-[11px] text-white" />
                        </label>
                      )}
                      {g.game === 'Minecraft' && (
                        <label className="flex items-center gap-2 text-[11px] text-gray-400">Kullanıcı adı (boşsa günlükten bulunur)
                          <input value={opt.minecraftName || ''} onChange={(e) => setOpt({ minecraftName: e.target.value })} className="w-40 rounded-md border border-gray-700 bg-gray-950 px-2 py-1 text-[11px] text-white" />
                        </label>
                      )}
                    </div>
                    <div className="overflow-hidden rounded-lg border border-gray-800">
                      <div className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-3 border-b border-gray-800 bg-gray-900/60 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                        <span>Olay</span><span className="w-14 text-center">Önce sn</span><span className="w-14 text-center">Sonra sn</span><span className="w-12" />
                      </div>
                      {g.events.map((e) => {
                        const on = isEventOn(g, e);
                        const roll = rollOf(g, e.id);
                        return (
                          <div key={e.id} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-3 border-b border-gray-800/60 px-3 py-1.5 last:border-0">
                            <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-200">
                              <input type="checkbox" checked={on} onChange={(ev) => setEvent(g, e, ev.target.checked)} className="h-3.5 w-3.5 accent-lime-400" />
                              {e.label}
                            </label>
                            <NumberBox label="Olaydan önce (saniye)" value={roll.pre} placeholder={String(e.pre || preRoll || '')} onChange={(v) => setRoll(g, e.id, { pre: v })} />
                            <NumberBox label="Olaydan sonra (saniye)" value={roll.post} placeholder={String(e.post || postRoll || '')} onChange={(v) => setRoll(g, e.id, { post: v })} />
                            <button title="Bu olay için test klibi al" onClick={() => test(g.game, e.id)} className="flex w-12 items-center justify-center gap-1 rounded-md bg-gray-800 py-1 text-[10px] font-semibold text-gray-300 hover:bg-gray-700">
                              <Play className="h-3 w-3" />{testing === `${g.game}:${e.id}` ? '…' : 'Test'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Desteklenmeyen oyunlar */}
      <div className="rounded-xl border border-gray-800 bg-gray-900/40 p-4">
        <div className="text-sm font-semibold text-white">Listede olmayan oyunlar</div>
        <p className="mt-1 text-xs text-gray-400">Resmi verisi olmayan her oyunda: öğretilen ekran tetikleyicileri (öldürme/ölüm bildirimi), ses vurguları (bağırma, ani ses) ve sesli komut çalışır. Ekran tetikleyicisini aşağıdan bir kez öğretmen yeterli.</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(catalog.generic || []).map((e) => (
            <span key={e.id} className="rounded-md border border-gray-700 bg-gray-950 px-2 py-0.5 text-[11px] text-gray-300">{e.label}</span>
          ))}
        </div>
        {others.map((s) => (
          <div key={s.game} className="mt-3 flex items-center gap-3">
            <div className="mr-auto min-w-0">
              <div className="text-sm font-semibold text-white">{s.game}</div>
              <p className="mt-0.5 text-[11px] text-gray-400">{s.note}</p>
            </div>
            {s.state === 'untaught' && <Button onClick={() => teach(s.game)}>Öğret</Button>}
            <Pill look={STATE[s.state]} />
          </div>
        ))}
      </div>
    </div>
  );
}
