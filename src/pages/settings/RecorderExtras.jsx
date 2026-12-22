import React, { useEffect, useMemo, useState } from 'react';
import { Plus, X, RefreshCw, FolderOpen, Camera, RotateCcw, Search, Copy } from 'lucide-react';
import { call, fileUrl } from '../../lib/desktop';

// Ayarlar ekranıyla aynı görünümde küçük yapı taşları.
export function Row({ title, text, children }) {
  return (
    <div className="flex items-start justify-between gap-6 border-b border-slate-800 py-4">
      <div className="min-w-0">
        <div className="text-sm font-semibold text-white">{title}</div>
        {text && <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-400">{text}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Toggle({ checked, onChange }) {
  return (
    <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 accent-indigo-500 cursor-pointer" />
  );
}

export function Choice({ value, onChange, options, className = '' }) {
  return (
    <select
      value={String(value ?? '')}
      onChange={(e) => onChange(e.target.value)}
      className={`rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white ${className}`}
    >
      {options.map(([v, label]) => <option key={String(v)} value={String(v)}>{label}</option>)}
    </select>
  );
}

export function Slider({ value, onChange, min = 0, max = 200, suffix = '%', width = 'w-40' }) {
  return (
    <div className="flex items-center gap-3">
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className={`${width} accent-indigo-500`} />
      <span className="w-14 text-right font-mono text-xs text-indigo-300">{value}{suffix}</span>
    </div>
  );
}

export function Button({ onClick, children, tone = 'default' }) {
  const look = tone === 'primary' ? 'bg-indigo-600 hover:bg-indigo-500' : 'bg-slate-800 hover:bg-slate-700';
  return (
    <button onClick={onClick} className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white ${look}`}>
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Oyun başına ayarlar
// ---------------------------------------------------------------------------

export const EVENT_LABELS = {
  kill: 'Öldürme',
  knock: 'Yere yıkma (knock)',
  down: 'Yere düştün (seni yıktılar)',
  win: 'Chicken Dinner / galibiyet',
  objective: 'Hedef (ejder, baron, Herald, kule)',
  headshot: 'Kafadan vuruş',
  death: 'Ölüm',
  assist: 'Asist',
  ace: 'Ace / Penta',
  clutch: 'Clutch',
  goal: 'Gol',
  save: 'Kurtarış',
  demolish: 'Yok etme (demo)',
  highlight: 'Ses vurgusu (bağırma / ani ses)',
};

export function eventsFor(game) {
  const g = String(game || '').toLowerCase();
  if (g.includes('counter-strike')) return ['kill', 'death', 'assist', 'ace', 'clutch', 'highlight'];
  if (g.includes('league of legends')) return ['kill', 'death', 'assist', 'ace', 'objective', 'highlight'];
  if (g.includes('dota')) return ['kill', 'death', 'assist', 'ace', 'highlight'];
  if (g.includes('rocket league')) return ['goal', 'assist', 'save', 'demolish', 'highlight'];
  if (g.includes('pubg') || g.includes('battlegrounds')) return ['kill', 'knock', 'death', 'down', 'win', 'highlight'];
  if (g.includes('battlefield')) return ['kill', 'headshot', 'highlight'];
  return ['kill', 'death', 'ace', 'highlight'];
}

const MODES = [['', 'Varsayılan'], ['clips', 'Anlık tekrar (klip)'], ['session', 'Uzun kayıt (oyun açıkken)'], ['off', 'Bu oyunu kaydetme']];
const LENGTHS = [[0, 'Varsayılan'], [15, '15 sn'], [30, '30 sn'], [60, '1 dk'], [120, '2 dk'], [300, '5 dk'], [600, '10 dk']];
const RESOLUTIONS = [['', 'Varsayılan'], ['640x360', '360p'], ['1280x720', '720p'], ['1920x1080', '1080p'], ['2560x1440', '1440p'], ['3840x2160', '2160p']];
const FPS = [[0, 'Varsayılan'], [24, '24'], [30, '30'], [60, '60'], [120, '120'], [144, '144']];
const GAME_HOTKEYS = ['F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', 'Alt+F8', 'Alt+F9', 'Alt+F10', 'Alt+F12', 'Ctrl+F8', 'Ctrl+F9', 'Ctrl+F10', 'Shift+F8', 'Shift+F9', 'Shift+F10', 'Alt+C', 'Alt+X', 'Alt+Z', 'Alt+S', 'Alt+B'];
// "Tüm oyunlara uygula"da kopyalanan alanlar (oyun adı ve olay seçimleri oyuna özgü kalır).
const SHARED_FIELDS = ['recordingMode', 'clipSeconds', 'resolution', 'fps', 'bitrateMbps', 'audioGame', 'audioDesktop', 'audioDiscord', 'audioMic', 'preRollSeconds', 'postRollSeconds', 'matchMode'];
const TRI = [['', 'Varsayılan'], ['on', 'Açık'], ['off', 'Kapalı']];

const tri = (v) => (v === true ? 'on' : v === false ? 'off' : '');
const fromTri = (v) => (v === 'on' ? true : v === 'off' ? false : null);

export function GameProfilesPanel({ opt, setOpt }) {
  const profiles = Array.isArray(opt.gameProfiles) ? opt.gameProfiles : [];
  const [games, setGames] = useState([]);
  const [selected, setSelected] = useState('');
  const [query, setQuery] = useState('');
  const [custom, setCustom] = useState('');
  const [catalogGames, setCatalogGames] = useState([]);
  useEffect(() => {
    call('auto_clip_catalog').then((c) => setCatalogGames((c?.games || []).map((g) => g.game))).catch(() => {});
  }, []);

  useEffect(() => {
    fetch('/api/games/supported')
      .then((r) => r.json())
      .then((data) => setGames([...new Set((data.games || []).map((g) => g.name))]))
      .catch(() => {});
  }, []);

  const all = useMemo(
    () => [...new Set([...profiles.map((p) => p.game), ...games])].sort((a, b) => a.localeCompare(b, 'tr')),
    [games, profiles]
  );
  const shown = all.filter((g) => g.toLowerCase().includes(query.toLowerCase()));
  const current = selected || shown[0] || '';
  const profile = profiles.find((p) => p.game === current) || { game: current };
  const muted = (opt.mutedGames || []).includes(current);

  const save = (patch) => {
    const next = { ...profile, ...patch, game: current };
    const rest = profiles.filter((p) => p.game !== current);
    setOpt({ gameProfiles: [...rest, next] });
  };
  const [applied, setApplied] = useState('');
  const applyAll = () => {
    const shared = Object.fromEntries(SHARED_FIELDS.map((k) => [k, profile[k] ?? (k.startsWith('audio') ? null : ['recordingMode', 'resolution', 'matchMode'].includes(k) ? '' : 0)]));
    const byGame = new Map(profiles.map((p) => [p.game, p]));
    for (const game of all) byGame.set(game, { ...(byGame.get(game) || { game }), ...shared, game });
    const meaningful = (p) => SHARED_FIELDS.some((k) => p[k] != null && p[k] !== '' && p[k] !== 0) || p.clipHotkey || p.events?.length || p.eventRolls?.length;
    setOpt({ gameProfiles: [...byGame.values()].filter(meaningful) });
    setApplied(`${all.length} oyuna uygulandı (kısayol ve olay seçimleri hariç).`);
    setTimeout(() => setApplied(''), 4000);
  };
  const globalKeys = [opt.clipHotkey, opt.shotHotkey, opt.sessionHotkey, opt.markHotkey, ...(opt.clipHotkeys || []).map((h) => h.hotkey)].filter(Boolean);
  const takenBy = profiles.find((p) => p.game !== current && p.clipHotkey && p.clipHotkey === profile.clipHotkey);
  const reset = () => setOpt({
    gameProfiles: profiles.filter((p) => p.game !== current),
    mutedGames: (opt.mutedGames || []).filter((g) => g !== current),
  });

  const events = eventsFor(current);
  const inCatalog = catalogGames.some((g) => g.toLowerCase() === String(current).toLowerCase());
  const chosen = profile.events?.length ? profile.events : null;
  const isOn = (kind) => (chosen ? chosen.includes(kind) : true);
  const toggleEvent = (kind, on) => {
    const base = chosen || events;
    const next = on ? [...new Set([...base, kind])] : base.filter((k) => k !== kind);
    save({ events: next.length ? next : ['__none__'] });
  };

  return (
    <div className="flex gap-5 py-4">
      <div className="w-56 shrink-0 space-y-2">
        <label className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5">
          <Search className="w-3.5 h-3.5 text-slate-500" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Oyun ara" className="bg-transparent outline-none text-xs text-white w-full" />
        </label>
        <div className="max-h-[420px] overflow-y-auto space-y-0.5 pr-1">
          {shown.map((game) => {
            const has = profiles.some((p) => p.game === game) || (opt.mutedGames || []).includes(game);
            return (
              <button
                key={game}
                onClick={() => setSelected(game)}
                className={`w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs ${current === game ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'}`}
              >
                <span className="truncate">{game}</span>
                {has && <span className="ml-2 rounded bg-white/15 px-1 text-[9px] font-bold">ÖZEL</span>}
              </button>
            );
          })}
        </div>
        <div className="flex gap-1.5">
          <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Başka oyun adı" className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white" />
          <button
            onClick={() => {
              const name = custom.trim();
              if (!name) return;
              if (!profiles.some((p) => p.game === name)) setOpt({ gameProfiles: [...profiles, { game: name }] });
              setSelected(name);
              setCustom('');
            }}
            className="rounded-lg bg-slate-800 px-2 text-white hover:bg-slate-700"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {current && (
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="text-base font-bold text-white">{current}</h2>
            <div className="flex items-center gap-2">
              <Button onClick={applyAll}><Copy className="w-3.5 h-3.5" /> Tüm oyunlara uygula</Button>
              <Button onClick={reset}><RotateCcw className="w-3.5 h-3.5" /> Varsayılana dön</Button>
            </div>
          </div>
          {applied && <p className="pt-2 text-right text-[11px] text-emerald-300">{applied}</p>}
          <Row title="Kayıt modu" text="Uzun kayıt seçilirse bu oyun açıkken oturum kendiliğinden kaydedilir.">
            <Choice value={profile.recordingMode || ''} onChange={(v) => save({ recordingMode: v })} options={MODES} />
          </Row>
          <Row title="Klip kısayolu" text="Bu oyunda ana klip kısayolunun yerine geçer; genel kısayol bu oyun kaydedilirken çalışmaz. Diğer oyunlarda bu tuş hiçbir şey yapmaz.">
            <div className="flex flex-col items-end gap-1">
              <Choice value={profile.clipHotkey || ''} onChange={(v) => save({ clipHotkey: v })} options={[['', `Genel (${opt.clipHotkey || 'F8'})`], ...GAME_HOTKEYS.map((k) => [k, k])]} />
              {profile.clipHotkey && globalKeys.includes(profile.clipHotkey) && profile.clipHotkey !== opt.clipHotkey && <span className="text-[10px] text-amber-400">Bu tuş başka bir genel kısayolda kullanılıyor; o öncelikli.</span>}
              {takenBy && <span className="text-[10px] text-slate-400">{takenBy.game} da aynı tuşu kullanıyor (her biri kendi oyununda çalışır).</span>}
            </div>
          </Row>
          <Row title="Oyun içi pano" text="Bu oyunda Alt+X panosundaki Pano sekmesi. Boş bırakırsan genel ayar geçerli.">
            <Choice value={profile.showDashboard == null ? '' : profile.showDashboard ? 'on' : 'off'} onChange={(v) => save({ showDashboard: v === '' ? null : v === 'on' })} options={[['', 'Varsayılan'], ['on', 'Göster'], ['off', 'Gizle']]} />
          </Row>
          <Row title="Maç yakalama" text="Resmi maç verisi olan oyunlarda: olay anında klip, maç sonunda vurgular ya da maçın tamamı tek video (olaylar işaretli).">
            <Choice value={profile.matchMode || ''} onChange={(v) => save({ matchMode: v })} options={[['', 'Varsayılan'], ['normal', 'Olay anında klip'], ['events', 'Maç sonunda vurgular'], ['full', 'Tüm maç (Full Match)']]} />
          </Row>
          <Row title="Klip süresi" text="Ana klip kısayolu bu oyunda bu uzunlukta kaydeder.">
            <Choice value={profile.clipSeconds || 0} onChange={(v) => save({ clipSeconds: Number(v) })} options={LENGTHS} />
          </Row>
          <Row title="Kalite">
            <div className="flex items-center gap-2">
              <Choice value={profile.resolution || ''} onChange={(v) => save({ resolution: v })} options={RESOLUTIONS} />
              <Choice value={profile.fps || 0} onChange={(v) => save({ fps: Number(v) })} options={FPS} />
              <Choice
                value={profile.bitrateMbps || 0}
                onChange={(v) => save({ bitrateMbps: Number(v) })}
                options={[[0, 'Bit hızı: varsayılan'], ...[6, 10, 15, 20, 30, 50, 80].map((m) => [m, `${m} Mbps`])]}
              />
            </div>
          </Row>
          <Row title="Ses kaynakları">
            <div className="grid grid-cols-2 gap-2 text-xs text-slate-300">
              {[['audioGame', 'Oyun'], ['audioDesktop', 'Masaüstü'], ['audioDiscord', 'Discord'], ['audioMic', 'Mikrofon']].map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-2">
                  {label}
                  <Choice value={tri(profile[key])} onChange={(v) => save({ [key]: fromTri(v) })} options={TRI} />
                </label>
              ))}
            </div>
          </Row>
          <Row title="Otomatik klip" text="Bu oyunda hangi olaylar klip üretsin. Kapalıysa bu oyunda hiç otomatik klip alınmaz.">
            <div className="space-y-1.5">
              <label className="flex items-center justify-end gap-2 text-xs text-slate-300">
                Otomatik klip açık
                <Toggle
                  checked={!muted}
                  onChange={(on) => {
                    const list = opt.mutedGames || [];
                    setOpt({ mutedGames: on ? list.filter((g) => g !== current) : [...list, current] });
                  }}
                />
              </label>
              {!muted && inCatalog && (
                <p className="max-w-[260px] text-right text-[11px] text-slate-400">Bu oyunun olayları (2K, 3K, Headshot…) ve olay başına süreler: <b className="text-slate-300">Otomatik klip</b> sayfasında.</p>
              )}
              {!muted && !inCatalog && events.map((kind) => (
                <label key={kind} className="flex items-center justify-end gap-2 text-xs text-slate-300">
                  {EVENT_LABELS[kind]}
                  <Toggle checked={isOn(kind)} onChange={(on) => toggleEvent(kind, on)} />
                </label>
              ))}
            </div>
          </Row>
          <Row title="Olay öncesi / sonrası" text="Otomatik kliplerde olaydan önce ve sonra kaç saniye alınsın (0 = varsayılan).">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <input type="number" min="0" max="120" value={profile.preRollSeconds || 0} onChange={(e) => save({ preRollSeconds: Number(e.target.value) })} className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
              sn önce
              <input type="number" min="0" max="30" value={profile.postRollSeconds || 0} onChange={(e) => save({ postRollSeconds: Number(e.target.value) })} className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
              sn sonra
            </div>
          </Row>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ses: kaynak/uygulama başına seviye
// ---------------------------------------------------------------------------

export function AudioMixPanel({ opt, setOpt }) {
  const [apps, setApps] = useState([]);
  const [pick, setPick] = useState('');
  const list = Array.isArray(opt.audioApps) ? opt.audioApps : [];
  const refresh = () => call('list_audio_apps').then((a) => setApps(Array.isArray(a) ? a : [])).catch(() => setApps([]));
  useEffect(() => {
    if (opt.audioMode === 'apps') refresh();
  }, [opt.audioMode]);

  const volume = (key) => (opt[key] ?? 100);
  return (
    <>
      <Row title="Ses modu" text="Kaynaklar: oyun, masaüstü, Discord, mikrofon. Belirli uygulamalar: yalnızca seçtiğin uygulamalar, her biri kendi seviyesiyle.">
        <Choice value={opt.audioMode || 'sources'} onChange={(audioMode) => setOpt({ audioMode })} options={[['sources', 'Kaynaklar'], ['apps', 'Belirli uygulamalar']]} />
      </Row>
      {(opt.audioMode || 'sources') === 'sources' ? (
        <>
          {[['gameVolume', 'Oyun sesi seviyesi'], ['desktopVolume', 'Masaüstü sesi seviyesi'], ['discordVolume', 'Discord seviyesi'], ['micVolume', 'Mikrofon seviyesi']].map(([key, label]) => (
            <Row key={key} title={label}>
              <Slider value={volume(key)} onChange={(v) => setOpt({ [key]: v })} />
            </Row>
          ))}
        </>
      ) : (
        <>
          <Row title="Oyun sesi" text="Açıksa oyunun kendi sesi her zaman eklenir.">
            <Slider value={volume('gameVolume')} onChange={(v) => setOpt({ gameVolume: v })} />
          </Row>
          {list.map((app, index) => (
            <Row key={app.exe} title={app.exe} text="Uygulama kayıt başladığında açık olmalı.">
              <div className="flex items-center gap-2">
                <Slider value={app.volume ?? 100} onChange={(v) => setOpt({ audioApps: list.map((a, i) => (i === index ? { ...a, volume: v } : a)) })} />
                <button onClick={() => setOpt({ audioApps: list.filter((_, i) => i !== index) })} className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-800">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </Row>
          ))}
          <Row title="Uygulama ekle" text="Şu an ses çalan uygulamalar listelenir.">
            <div className="flex items-center gap-2">
              <Choice
                value={pick}
                onChange={setPick}
                options={[['', 'Uygulama seç'], ...apps.filter((a) => !list.some((l) => l.exe === a.exe)).map((a) => [a.exe, a.exe])]}
              />
              <Button onClick={refresh}><RefreshCw className="w-3.5 h-3.5" /></Button>
              <Button
                tone="primary"
                onClick={() => {
                  if (!pick) return;
                  setOpt({ audioApps: [...list, { exe: pick, volume: 100 }] });
                  setPick('');
                }}
              >
                <Plus className="w-3.5 h-3.5" /> Ekle
              </Button>
            </div>
          </Row>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Kamera
// ---------------------------------------------------------------------------

export function WebcamPanel({ opt, setOpt }) {
  const [devices, setDevices] = useState([]);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const refresh = () => call('list_webcams').then((d) => setDevices(Array.isArray(d) ? d : [])).catch(() => setDevices([]));
  useEffect(() => {
    refresh();
  }, []);
  const mode = opt.webcamMode || 'off';
  const size = opt.webcamSize ?? 22;
  const x = opt.webcamX ?? 97;
  const y = opt.webcamY ?? 97;
  const radius = opt.webcamRadius ?? 18;

  const takePreview = async () => {
    if (!opt.webcamDevice) return;
    setBusy(true);
    setError('');
    try {
      setPreview(fileUrl(await call('webcam_preview', { device: opt.webcamDevice })));
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
  };

  // Konum önizlemesi: kamera da 16:9 olduğundan kutu genişlik ve yükseklikte aynı yüzdeyi kaplar.
  const boxW = size;
  const boxH = size;
  return (
    <>
      <Row title="Kamera" text="Bindir: kamera görüntüye yerleşir (CPU'da birleştirilir). Ayrı iz: kayıtta ikinci video izi olarak saklanır; editörde bölünmüş ekran için.">
        <Choice value={mode} onChange={(webcamMode) => setOpt({ webcamMode })} options={[['off', 'Kapalı'], ['overlay', 'Görüntüye bindir'], ['track', 'Ayrı iz olarak kaydet'], ['both', 'İkisi birden']]} />
      </Row>
      {(mode === 'overlay' || mode === 'both') && (
        <Row title="Yalnızca görünürken" text="Açıksa kamera oyunun görüntüsüne gömülmez; ayrı video izi olarak kaydedilir. Düzenleyicide istediğin saniyelerde gösterirsin.">
          <Toggle checked={!!opt.webcamOnlyWhenVisible} onChange={(webcamOnlyWhenVisible) => setOpt({ webcamOnlyWhenVisible })} />
        </Row>
      )}
      {mode !== 'off' && (
        <>
          <Row title="Cihaz">
            <div className="flex items-center gap-2">
              <Choice value={opt.webcamDevice || ''} onChange={(webcamDevice) => setOpt({ webcamDevice })} options={[['', 'Kamera seç'], ...devices.map((d) => [d, d])]} />
              <Button onClick={refresh}><RefreshCw className="w-3.5 h-3.5" /></Button>
              <Button onClick={takePreview}><Camera className="w-3.5 h-3.5" /> {busy ? 'Alınıyor…' : 'Önizle'}</Button>
            </div>
          </Row>
          {(preview || error) && (
            <div className="py-3 border-b border-slate-800">
              {error ? <p className="text-xs text-red-400">{error}</p> : <img src={preview} alt="" className="h-36 rounded-lg" />}
            </div>
          )}
          {mode !== 'track' && (
            <>
              <Row title="Konum ve boyut" text="Kutu, kaydedilen görüntünün içindeki konumu gösterir.">
                <div className="flex items-start gap-4">
                  <div className="relative w-48 aspect-video rounded-md bg-slate-800 ring-1 ring-slate-700 overflow-hidden">
                    <div
                      className="absolute bg-indigo-500/80"
                      style={{
                        width: `${boxW}%`,
                        height: `${boxH}%`,
                        left: `${((100 - boxW) * x) / 100}%`,
                        top: `${((100 - boxH) * y) / 100}%`,
                        borderRadius: Math.min(radius / 4, 12),
                      }}
                    />
                  </div>
                  <div className="space-y-2 text-xs text-slate-400">
                    <label className="flex items-center gap-2">Yatay <Slider value={x} onChange={(v) => setOpt({ webcamX: v })} max={100} width="w-28" /></label>
                    <label className="flex items-center gap-2">Dikey <Slider value={y} onChange={(v) => setOpt({ webcamY: v })} max={100} width="w-28" /></label>
                    <label className="flex items-center gap-2">Boyut <Slider value={size} onChange={(v) => setOpt({ webcamSize: v })} min={8} max={60} width="w-28" /></label>
                    <label className="flex items-center gap-2">Köşe <Slider value={radius} onChange={(v) => setOpt({ webcamRadius: v })} max={80} suffix="px" width="w-28" /></label>
                  </div>
                </div>
              </Row>
            </>
          )}
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Depolama: yedek disk ve bağlı klasörler
// ---------------------------------------------------------------------------

export function StoragePanel({ opt, setOpt }) {
  const [scan, setScan] = useState('');
  const linked = Array.isArray(opt.linkedDirs) ? opt.linkedDirs : [];
  const pick = async () => {
    try {
      return await call('pick_folder');
    } catch {
      return null;
    }
  };
  return (
    <>
      <Row title="Yedek klasör (disk dolarsa)" text={`Kayıt diskinde ${opt.minFreeGb ?? 5} GB'tan az yer kalırsa klipler buraya yazılır.`}>
        <div className="flex items-center gap-2">
          <input value={opt.fallbackDir || ''} onChange={(e) => setOpt({ fallbackDir: e.target.value })} placeholder="Ör. D:\\Klipler" className="w-56 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
          <Button onClick={async () => { const f = await pick(); if (f) setOpt({ fallbackDir: f }); }}><FolderOpen className="w-3.5 h-3.5" /></Button>
          <input type="number" min="1" max="500" value={opt.minFreeGb ?? 5} onChange={(e) => setOpt({ minFreeGb: Number(e.target.value) })} className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
          <span className="text-xs text-slate-400">GB</span>
        </div>
      </Row>
      <Row title="FFmpeg klasörü" text="Boş bırakılırsa uygulamayla gelen FFmpeg kullanılır. Kendi derlemeni (ör. x264 içeren GPL sürümü) kullanmak için ffmpeg.exe ve ffprobe.exe'nin bulunduğu klasörü seç.">
        <div className="flex items-center gap-2">
          <input value={opt.ffmpegDir || ''} onChange={(e) => setOpt({ ffmpegDir: e.target.value })} placeholder="Paketli FFmpeg" className="w-56 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
          <Button onClick={async () => { const f = await pick(); if (f) setOpt({ ffmpegDir: f }); }}><FolderOpen className="w-3.5 h-3.5" /></Button>
        </div>
      </Row>
      <Row title="Eski klipleri sıkıştır" text="Bu süreden eski klipler gece (02:00-07:00) ve oyun kapalıyken AV1 ya da HEVC ile yeniden kodlanır; genelde yarı yarıya yer kazandırır. Yeni dosya doğrulanmadan eskisi değiştirilmez. Harici klasörlerdeki videolara dokunulmaz.">
        <select
          value={String(opt.compressAfterDays ?? 0)}
          onChange={(e) => setOpt({ compressAfterDays: Number(e.target.value) })}
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
        >
          <option value="0">Kapalı</option>
          <option value="14">14 günden eski</option>
          <option value="30">30 günden eski</option>
          <option value="60">60 günden eski</option>
          <option value="90">90 günden eski</option>
        </select>
      </Row>
      <Row title="Harici kayıt klasörleri" text="OBS, ShadowPlay gibi kaydedicilerin klasörlerini bağla; videolar kopyalanmadan kütüphanede görünür. Alt klasör adı oyun adı sayılır. Kütüphaneden kaldırmak dosyayı silmez.">
        <div className="flex flex-col items-end gap-2">
          {linked.map((dir) => (
            <div key={dir} className="flex items-center gap-2">
              <span className="max-w-[260px] truncate rounded-lg bg-slate-900 px-2 py-1.5 text-xs text-slate-300" title={dir}>{dir}</span>
              <button onClick={() => setOpt({ linkedDirs: linked.filter((d) => d !== dir) })} className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-800"><X className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          <div className="flex items-center gap-2">
            {scan && <span className="text-[11px] text-slate-400">{scan}</span>}
            <Button
              onClick={async () => {
                setScan('Taranıyor…');
                try {
                  const n = await call('rescan_linked');
                  setScan(`${n} yeni video`);
                } catch (e) {
                  setScan(String(e));
                }
              }}
            >
              <RefreshCw className="w-3.5 h-3.5" /> Şimdi tara
            </Button>
            <Button
              tone="primary"
              onClick={async () => {
                const f = await pick();
                if (f && !linked.includes(f)) setOpt({ linkedDirs: [...linked, f] });
              }}
            >
              <Plus className="w-3.5 h-3.5" /> Klasör bağla
            </Button>
          </div>
        </div>
      </Row>
    </>
  );
}
