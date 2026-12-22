// Auto Clipping (Medal düzeni): ana anahtar, otomatik klip süresi, aranabilir oyun listesi ve oyun
// başına olaylar. Her olay ayrı açılır/kapanır, kendi olay öncesi/sonrası süresi olabilir ve test edilebilir.
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search, Play, Plug, ScanEye, Radio, FileText, Sparkles, Gamepad2 } from 'lucide-react';
import { call } from '../../lib/desktop';
import { pollShown } from '../../lib/events';

const SOURCE_BADGE = {
  api: { label: 'Resmi API', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', icon: Radio },
  plugin: { label: 'Eklenti gerekli', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30', icon: Plug },
  log: { label: 'Oyun günlüğü', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30', icon: FileText },
  replay: { label: 'Replay + ekran', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30', icon: FileText },
  screen: { label: 'Ekran algılama', cls: 'bg-orange-500/15 text-orange-300 border-orange-500/30', icon: ScanEye },
  generic: { label: 'Genel algılama', cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30', icon: Sparkles },
};

function Toggle({ on, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={(e) => { e.stopPropagation(); onChange(!on); }}
      className={`relative h-5 w-9 shrink-0 rounded-full transition ${on ? 'bg-lime-400' : 'bg-slate-700'}`}
    >
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${on ? 'left-[18px]' : 'left-0.5'}`} />
    </button>
  );
}

function NumberBox({ value, onChange, placeholder }) {
  return (
    <input
      type="number"
      min="0"
      max="180"
      value={value || ''}
      placeholder={placeholder}
      onChange={(e) => onChange(Math.max(0, Math.min(180, Number(e.target.value) || 0)))}
      className="w-14 rounded-md border border-slate-700 bg-slate-950 px-1.5 py-1 text-center text-[11px] text-white placeholder:text-slate-600"
    />
  );
}

export default function AutoClipPanel({ opt, setOpt, preRoll, postRoll, setRolls, onInstallPlugins, onTeach }) {
  const [catalog, setCatalog] = useState({ games: [], generic: [] });
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState('');
  const [log, setLog] = useState([]);
  const [testing, setTesting] = useState('');

  useEffect(() => {
    call('auto_clip_catalog').then(setCatalog).catch(() => {});
  }, []);
  useEffect(() => {
    let alive = true;
    const tick = () => call('auto_clip_events').then((l) => alive && setLog(Array.isArray(l) ? l : [])).catch(() => {});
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

  const games = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr');
    return (catalog.games || []).filter((g) => !q || g.game.toLocaleLowerCase('tr').includes(q) || g.events.some((e) => e.label.toLocaleLowerCase('tr').includes(q)));
  }, [catalog, query]);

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
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 divide-y divide-slate-800">
        <div className="flex items-center justify-between gap-4 p-4">
          <div>
            <div className="text-sm font-semibold text-white">Olayları otomatik yakala</div>
            <p className="mt-1 text-xs text-slate-400">Desteklenen oyunlarda öldürme, gol, galibiyet gibi anlar kısayola basmadan kaydedilir. Uzun kayıt (oturum) açıkken klip yerine yer imi eklenir.</p>
          </div>
          <Toggle on={master} onChange={(v) => setOpt({ autoCaptureEvents: v })} label="Olayları otomatik yakala" />
        </div>
        <div className="flex items-center justify-between gap-4 p-4">
          <div>
            <div className="text-sm font-semibold text-white">Otomatik klip süresi</div>
            <p className="mt-1 text-xs text-slate-400">Olaydan önce ve sonra kaç saniye kaydedilsin (en fazla 180 sn). Oyun ve olay başına ayrıca değiştirilebilir.</p>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            Önce <NumberBox value={preRoll} onChange={(v) => setRolls({ pre: v || 3 })} />
            Sonra <NumberBox value={postRoll} onChange={(v) => setRolls({ post: v })} />
          </div>
        </div>
      </div>

      {/* Canlı olay göstergesi */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
        <div className="mb-2 text-sm font-semibold text-white">Son algılanan olaylar</div>
        {log.length === 0 ? (
          <p className="text-xs text-slate-500">Henüz olay gelmedi. Bir oyunda öldürme/gol olunca ya da aşağıdaki “Test” düğmesiyle burada görünür.</p>
        ) : (
          <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
            {log.map((e, i) => (
              <div key={i} className="flex items-center gap-2 text-[11px]">
                <span className="w-14 shrink-0 tabular-nums text-slate-500">{e.at}</span>
                <span className="w-40 shrink-0 truncate text-slate-300">{e.game || '—'}</span>
                <span className="w-28 shrink-0 truncate font-semibold text-white">{e.event}</span>
                <span className="truncate text-slate-500">{e.source}</span>
                <span className={`ml-auto shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${e.clipped ? 'bg-lime-400/20 text-lime-300' : 'bg-slate-700/60 text-slate-400'}`}>{e.clipped ? 'klip' : 'atlandı'}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Oyun listesi */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/40">
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 p-4">
          <div>
            <div className="text-sm font-semibold text-white">Otomatik klip oyunları</div>
            <p className="mt-1 text-xs text-slate-400">Oyunu aç/kapat, olayları tek tek seç. Rozet, olayların nereden geldiğini gösterir.</p>
          </div>
          <label className="flex w-56 items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5">
            <Search className="h-3.5 w-3.5 text-slate-500" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Oyun ya da olay ara" className="w-full bg-transparent text-xs text-white outline-none" />
          </label>
        </div>
        <div className={`divide-y divide-slate-800 ${master ? '' : 'pointer-events-none opacity-50'}`}>
          {games.map((g) => {
            const enabled = !off.some((x) => x.toLowerCase() === g.game.toLowerCase());
            const expanded = open === g.game;
            const badge = SOURCE_BADGE[g.source] || SOURCE_BADGE.generic;
            const BadgeIcon = badge.icon;
            const onCount = g.events.filter((e) => isEventOn(g, e)).length;
            return (
              <div key={g.game}>
                <div role="button" tabIndex={0} onClick={() => setOpen(expanded ? '' : g.game)} onKeyDown={(e) => e.key === 'Enter' && setOpen(expanded ? '' : g.game)} className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-slate-800/40">
                  {expanded ? <ChevronDown className="h-4 w-4 text-slate-500" /> : <ChevronRight className="h-4 w-4 text-slate-500" />}
                  <Gamepad2 className="h-4 w-4 text-slate-400" />
                  <span className="text-sm font-semibold text-white">{g.game}</span>
                  <span className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}><BadgeIcon className="h-3 w-3" />{badge.label}</span>
                  <span className="ml-auto text-[11px] text-slate-500">{enabled ? `${onCount}/${g.events.length} olay` : 'kapalı'}</span>
                  <Toggle
                    on={enabled}
                    label={`${g.game} otomatik klip`}
                    onChange={(v) => setOpt({ autoClipOffGames: v ? off.filter((x) => x.toLowerCase() !== g.game.toLowerCase()) : [...off, g.game] })}
                  />
                </div>
                {expanded && (
                  <div className={`space-y-3 bg-slate-950/40 px-4 pb-4 pt-1 ${enabled ? '' : 'opacity-50'}`}>
                    <p className="text-[11px] text-slate-400"><b className="text-slate-300">{g.sourceLabel}.</b> {g.note}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {(g.setup === 'gsi' || g.setup === 'rl_stats') && (
                        <button onClick={onInstallPlugins} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white">{g.setup === 'gsi' ? 'GSI dosyasını kur' : 'Stats API eklentisini kur'}</button>
                      )}
                      {g.setup === 'screen' && (
                        <button onClick={() => onTeach?.({ game: g.game, event: g.events.find((e) => e.kind !== 'highlight')?.id || 'kill' })} className="rounded-lg bg-orange-600/80 px-3 py-1.5 text-[11px] font-bold text-white">Ekran tetikleyicisi öğret</button>
                      )}
                      {g.setup === 'warthunder' && (
                        <label className="flex items-center gap-2 text-[11px] text-slate-400">Oyun içi kullanıcı adın
                          <input value={opt.warThunderName || ''} onChange={(e) => setOpt({ warThunderName: e.target.value })} className="w-40 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white" />
                        </label>
                      )}
                      {g.game === 'Minecraft' && (
                        <label className="flex items-center gap-2 text-[11px] text-slate-400">Kullanıcı adı (boşsa günlükten bulunur)
                          <input value={opt.minecraftName || ''} onChange={(e) => setOpt({ minecraftName: e.target.value })} className="w-40 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white" />
                        </label>
                      )}
                    </div>
                    <div className="overflow-hidden rounded-lg border border-slate-800">
                      <div className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-3 border-b border-slate-800 bg-slate-900/60 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        <span>Olay</span><span className="w-14 text-center">Önce sn</span><span className="w-14 text-center">Sonra sn</span><span className="w-12" />
                      </div>
                      {g.events.map((e) => {
                        const on = isEventOn(g, e);
                        const roll = rollOf(g, e.id);
                        return (
                          <div key={e.id} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-3 border-b border-slate-800/60 px-3 py-1.5 last:border-0">
                            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-200">
                              <input type="checkbox" checked={on} onChange={(ev) => setEvent(g, e, ev.target.checked)} className="h-3.5 w-3.5 accent-lime-400" />
                              {e.label}
                            </label>
                            <NumberBox value={roll.pre} placeholder={String(e.pre || preRoll || '')} onChange={(v) => setRoll(g, e.id, { pre: v })} />
                            <NumberBox value={roll.post} placeholder={String(e.post || postRoll || '')} onChange={(v) => setRoll(g, e.id, { post: v })} />
                            <button title="Bu olay için test klibi al" onClick={() => test(g.game, e.id)} className="flex w-12 items-center justify-center gap-1 rounded-md bg-slate-800 py-1 text-[10px] font-semibold text-slate-300 hover:bg-slate-700">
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
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
        <div className="text-sm font-semibold text-white">Listede olmayan oyunlar</div>
        <p className="mt-1 text-xs text-slate-400">Resmi verisi olmayan her oyunda: öğretilen ekran tetikleyicileri (öldürme/ölüm bildirimi), ses vurguları (bağırma, ani ses) ve sesli komut çalışır. Ekran tetikleyicisini aşağıdan bir kez öğretmen yeterli.</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(catalog.generic || []).map((e) => (
            <span key={e.id} className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] text-slate-300">{e.label}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
