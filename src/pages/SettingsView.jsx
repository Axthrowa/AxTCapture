import React, { useEffect, useRef, useState } from 'react';
import { Save, Settings as SettingsIcon, Plus, X } from 'lucide-react';
import { call } from '../lib/desktop';
import { GameProfilesPanel, AudioMixPanel, WebcamPanel, StoragePanel } from './settings/RecorderExtras';
import AutoClipPanel from './settings/AutoClipPanel';
import ScreenTriggersPanel from './settings/ScreenTriggers';
import SharePanel from './settings/SharePanel';
import CompetitivePanel from './settings/CompetitivePanel';
import AppearancePanel from './settings/AppearancePanel';
import AboutPanel from './settings/AboutPanel';
import { PerfPanel, MicPanel, StorageLimitRow, CustomGamesRows, BackupRows } from './settings/MedalExtras';

// Kalite hazırları: çözünürlük, FPS, en yüksek bit hızı (Mbps) ve sabit kalite (CQ).
// CQ değerleri Rust tarafındaki `UserSettings::quality_cq` ile aynı olmalı.
const QUALITY_PRESETS = [
  { id: 'low', label: 'Düşük', hint: '360p · 30 FPS · en küçük dosya', resolution: '640x360', fps: 30, mbps: 3, cq: 30 },
  { id: 'standard', label: 'Standart', hint: '720p · 60 FPS · küçük dosya', resolution: '1280x720', fps: 60, mbps: 8, cq: 28 },
  { id: 'balanced', label: 'Dengeli', hint: '1080p · 60 FPS · küçük ve net', resolution: '1920x1080', fps: 60, mbps: 12, cq: 28 },
  { id: 'high', label: 'Yüksek', hint: '1080p · 60 FPS · en net', resolution: '1920x1080', fps: 60, mbps: 20, cq: 26 },
  { id: 'uhd', label: '4K', hint: '2160p · 60 FPS · ana kopya', resolution: '3840x2160', fps: 60, mbps: 50, cq: 23 },
  { id: 'custom', label: 'Özel', hint: '2160p\'ye kadar, 144 FPS, 100 Mbps', resolution: null },
];
const RESOLUTIONS = [
  ['640x360', '360p'], ['1280x720', '720p'], ['1920x1080', '1080p'], ['2560x1440', '1440p'], ['3840x2160', '2160p (4K)'],
];
const CLIP_LENGTHS = [15, 30, 60, 120, 300];
const BUFFER_CHOICES = [30, 45, 60, 90, 120, 180, 300, 600, 900, 1200];
const CLIP_CHOICES = [15, 30, 45, 60, 120, 180, 300, 600];
const spanLabel = (seconds) => (seconds < 60 ? `${seconds} sn` : seconds % 60 === 0 ? `${seconds / 60} dk` : `${Math.floor(seconds / 60)} dk ${seconds % 60} sn`);

const NAV = [
  ['Kayıt', [
    ['hotkeys', 'Kısayollar'],
    ['recorder', 'Kayıt ayarları'],
    ['quality', 'Kalite'],
    ['audio', 'Ses'],
    ['webcam', 'Kamera'],
    ['overlays', 'Video katmanları'],
    ['screen', 'Ekran kaydı'],
    ['custom', 'Oyun Ayarları'],
    ['autoclip', 'Otomatik klip'],
    ['people', 'Kişiler & Etiketleme']
  ]],
  ['Uygulama', [
    ['appearance', 'Görünüm'],
    ['share', 'Paylaşım'],
    ['sounds', 'Bildirim sesleri'],
    ['overlay', 'Oyun içi kaplama'],
    ['notify', 'Bildirimler'],
    ['windows', 'Windows ayarları'],
    ['advanced', 'Gelişmiş'],
    ['about', 'Hakkında']
  ]]
];

const HOTKEYS = [
  'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
  'Alt+F8', 'Alt+F9', 'Alt+F10', 'Alt+F12',
  'Ctrl+F8', 'Ctrl+F9', 'Ctrl+F10',
  'Shift+F8', 'Shift+F9', 'Shift+F10',
  'Alt+C', 'Alt+X', 'Alt+Z', 'Alt+S', 'Alt+B',
];

function Row({ title, text, children }) {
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

// Medal düzeni: tüm aç/kapa ayarları anahtar (switch) görünümünde
function Check({ checked, onChange, disabled }) {
  const on = !!checked;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative inline-block h-5 w-9 shrink-0 rounded-full align-middle transition disabled:opacity-40 ${on ? 'bg-[#c6f432]' : 'bg-white/15 hover:bg-white/20'}`}
    >
      <span className={`absolute top-0.5 h-4 w-4 rounded-full transition-all ${on ? 'left-[18px] bg-[#0b0b0d]' : 'left-0.5 bg-white/75'}`} />
    </button>
  );
}

function Select({ value, onChange, options }) {
  return (
    <select
      value={String(value)}
      onChange={(e) => onChange(e.target.value)}
      className="max-w-[320px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-white outline-none focus:border-[#c6f432]/60"
    >
      {options.map((option) => (
        <option key={option.value} value={String(option.value)}>{option.label}</option>
      ))}
    </select>
  );
}

// Sesli komut: yerel whisper kurulu değilse buradan kurulur (editörün altyazısıyla aynı kurulum).
function VoiceCommandRow({ opt, setOpt }) {
  const [whisper, setWhisper] = useState(null);
  const [busy, setBusy] = useState('');
  const refresh = () => call('editor_whisper_status').then(setWhisper).catch(() => setWhisper({ available: false }));
  useEffect(() => { refresh(); }, []);
  const install = async () => {
    setBusy('Whisper indiriliyor… (bir kez, ~150 MB)');
    try {
      await call('editor_whisper_install', { model: 'base' });
      setBusy('');
      refresh();
    } catch (e) {
      setBusy(String(e));
    }
  };
  return (
    <Row
      title="Sesli komutla klip"
      text="Mikrofona komutu söyle, klip alınsın. Konuşma bilgisayarında whisper.cpp ile çözülür; hiçbir ses dışarı gönderilmez. Konuşma sırasında az miktar işlemci kullanır."
    >
      <div className="flex flex-col items-end gap-2">
        <div className="flex items-center gap-2">
          <input
            value={opt.voicePhrase ?? 'klip al'}
            onChange={(e) => setOpt({ voicePhrase: e.target.value })}
            className="w-32 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
            title="Komut"
          />
          <Check checked={!!opt.voiceCommand} disabled={whisper && !whisper.available} onChange={(voiceCommand) => setOpt({ voiceCommand })} />
        </div>
        {whisper && !whisper.available && (
          <button onClick={install} disabled={!!busy} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">
            Whisper'ı kur
          </button>
        )}
        {busy && <p className="max-w-[240px] text-right text-[11px] text-slate-400">{busy}</p>}
      </div>
    </Row>
  );
}

// Güncelleme: adres kaydedildikten sonra denetlenir; kurulum imza doğrulamasıyla yapılır.
function UpdateRow({ url, onUrl }) {
  const [state, setState] = useState({ text: '', version: '', busy: false });
  const check = async () => {
    setState({ text: 'Denetleniyor…', version: '', busy: true });
    try {
      const version = await call('check_update');
      setState({ text: version ? `Yeni sürüm hazır: ${version}` : 'En güncel sürümü kullanıyorsun.', version: version || '', busy: false });
    } catch (e) {
      setState({ text: String(e), version: '', busy: false });
    }
  };
  const install = async () => {
    setState((s) => ({ ...s, text: 'İndiriliyor ve kuruluyor… Uygulama yeniden başlayacak.', busy: true }));
    try {
      await call('install_update');
    } catch (e) {
      setState((s) => ({ ...s, text: String(e), busy: false }));
    }
  };
  return (
    <Row
      title="Güncellemeler"
      text="Yeni sürümlerin yayınlandığı latest.json adresi (scripts/release.ps1 üretir). Adresi değiştirdiysen önce ayarları kaydet. Uygulama açılışta da denetler ve yeni sürüm varsa haber verir."
    >
      <div className="flex w-80 flex-col items-end gap-2">
        <input
          value={url || ''}
          onChange={(e) => onUrl(e.target.value.trim())}
          placeholder="https://…/latest.json"
          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
        />
        <div className="flex gap-2">
          <button disabled={state.busy} onClick={check} className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Denetle</button>
          {state.version && (
            <button disabled={state.busy} onClick={install} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">Kur ve yeniden başlat</button>
          )}
        </div>
        {state.text && <p className="max-w-xs text-right text-[11px] text-slate-400">{state.text}</p>}
      </div>
    </Row>
  );
}

export default function SettingsView({ config, gpu, onSaveConfig, onFreeUp }) {
  const [section, setSection] = useState('hotkeys');
  const [monitors, setMonitors] = useState([]);
  const [gameProcess, setGameProcess] = useState('');
  const [gameName, setGameName] = useState('');
  const [formData, setFormData] = useState(() => ({
    video: {
      resolution: config?.video?.resolution || '1920x1080',
      fps: config?.video?.fps || 60,
      encoder: config?.video?.encoder ?? '',
      cq: config?.video?.cq || 23,
      bitrate: config?.video?.bitrate || '30M'
    },
    session: {
      resolution: config?.session?.resolution || '1920x1080',
      fps: config?.session?.fps || 60,
      bitrate: config?.session?.bitrate || '30M',
      cq: config?.session?.cq || 23
    },
    buffer: {
      durationSeconds: config?.buffer?.durationSeconds || 60,
      preRollSeconds: config?.buffer?.preRollSeconds || 15,
      postRollSeconds: config?.buffer?.postRollSeconds || 5
    },
    capture: { monitorId: config?.capture?.monitorId || 'primary' },
    autoCapture: config?.autoCapture || {
      cs2: { kill: true, death: true, assist: true, ace: true },
      lol: { kill: true, death: true, dragon: true, baron: true, ace: true }
    },
    clipOptions: {
      clipSeconds: 30,
      showCursor: true,
      forceWindow: false,
      watermark: false,
      watermarkPosition: 'bottom-right',
      launchOnStartup: false,
      clipSound: true,
      outputDir: '',
      storageGb: 15,
      storageDays: 30,
      cleanupEnabled: true,
      onlySessions: false,
      useRecycleBin: false,
      shotHotkey: 'F7',
      clipHotkey: 'F8',
      sessionHotkey: 'F9',
      markHotkey: 'F10',
      notifyClips: true,
      mutedGames: [],
      discordWebhook: '',
      autoTagFriends: true,
      steamApiKey: '',
      youtubeAuto: false,
      autoAssist: true,
      autoAce: true,
      autoClutch: true,
      screenshotsEnabled: true,
      autoGameSwitch: true,
      recordOnStart: false,
      startMinimized: false,
      quitOnClose: false,
      focusOnExit: false,
      allowSounds: true,
      soundBookmark: true,
      soundShot: true,
      soundSession: true,
      soundAutoclip: true,
      remindClip: false,
      streamerMode: false,
      copyOnSave: false,
      aspectMode: 'fit',
      advancedWindow: false,
      recordingMode: 'clips',
      disableGameMode: false,
      audioGame: true,
      audioDesktop: false,
      audioDiscord: false,
      audioMic: false,
      audioSeparate: true,
      noiseSuppression: false,
      pushToTalk: false,
      pttHotkey: 'V',
      monoMic: false,
      overlayInputs: false,
      overlayKeyboard: true,
      overlayMouse: true,
      overlayPad: true,
      overlayKeyX: 4,
      overlayKeyY: 70,
      overlayMouseX: 26,
      overlayMouseY: 66,
      overlayPadX: 74,
      overlayPadY: 64,
      mouseOverlayModel: 'x2_superstrike',
      voiceClipping: false,
      voiceThreshold: 80,
      bufferStorageMode: 'disk',
      hdrTonemap: false,
      runAsAdmin: false,
      overlayScale: 100,
      ...(config?.clipOptions || {})
    }
  }));

  const [liveOverlayActive, setLiveOverlayActive] = useState(false);

  const toggleLiveOverlay = async () => {
    try {
      const nextState = !liveOverlayActive;
      const res = await fetch('/api/overlay/live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: nextState })
      }).then((r) => r.json()).catch(() => null);
      if (res && res.success !== undefined) {
        setLiveOverlayActive(res.active);
      } else {
        setLiveOverlayActive(nextState);
      }
    } catch {
      setLiveOverlayActive(false);
    }
  };

  const handlePickFolder = async () => {
    try {
      const res = await fetch('/api/folder/pick', { method: 'POST' }).then((r) => r.json());
      if (res && res.folder) {
        setOpt({ outputDir: res.folder });
      }
    } catch {}
  };

  const handleOpenFolder = async () => {
    try {
      await fetch('/api/folder/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: opt.outputDir || '' })
      });
    } catch {}
  };

  const opt = formData.clipOptions;
  const setOpt = (patch) => setFormData((prev) => ({ ...prev, clipOptions: { ...prev.clipOptions, ...patch } }));

  const [gpus, setGpus] = useState([]);
  const [pluginResult, setPluginResult] = useState('');
  const [teach, setTeach] = useState(null);

  useEffect(() => {
    fetch('/api/monitors').then((res) => res.json()).then((data) => {
      if (data.monitors) setMonitors(data.monitors);
    }).catch(() => {});
    call('list_gpus').then((list) => setGpus(Array.isArray(list) ? list : [])).catch(() => {});
  }, []);

  const mbps = parseInt(String(formData.video.bitrate || formData.session.bitrate || '30'), 10) || 30;
  const setVideo = (patch) => setFormData((prev) => ({
    ...prev,
    video: { ...prev.video, ...patch },
    session: { ...prev.session, ...patch },
  }));
  const applyPreset = (preset) => {
    setOpt({ qualityPreset: preset.id });
    if (preset.resolution) setVideo({ resolution: preset.resolution, fps: preset.fps, bitrate: `${preset.mbps}M`, cq: preset.cq });
  };
  const clipHotkeys = Array.isArray(opt.clipHotkeys) ? opt.clipHotkeys : [];
  const setClipHotkey = (index, patch) => setOpt({ clipHotkeys: clipHotkeys.map((h, i) => (i === index ? { ...h, ...patch } : h)) });
  const bufferSeconds = Number(formData.buffer.durationSeconds || 60);

  // Otomatik kaydetme: değişiklikten 0,7 sn sonra sessizce kaydedilir; sayfadan çıkarken bekleyen değişiklik yazılır.
  const [saveState, setSaveState] = useState('saved'); // saved | dirty | saving
  const firstRender = useRef(true);
  const pending = useRef(null);
  const saveNow = async (data, silent = true) => {
    pending.current = null;
    setSaveState('saving');
    await onSaveConfig(data, { silent });
    setSaveState('saved');
  };
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return undefined;
    }
    pending.current = formData;
    setSaveState('dirty');
    const t = setTimeout(() => saveNow(formData), 700);
    return () => clearTimeout(t);
  }, [formData]);
  useEffect(() => () => {
    if (pending.current) onSaveConfig(pending.current, { silent: true });
  }, []);
  const save = () => saveNow(formData, false);

  const addGame = async () => {
    if (!gameProcess.trim()) return;
    const process = gameProcess.toLowerCase().endsWith('.exe') ? gameProcess.trim() : `${gameProcess.trim()}.exe`;
    await fetch('/api/games/custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ process, name: gameName.trim() || process })
    });
    // Ayarlar sayfası kaydedilince eski listeyle ezilmesin diye yerel kopyaya da ekle.
    const list = Array.isArray(opt.extraGames) ? opt.extraGames : [];
    if (!list.some((g) => g.process.toLowerCase() === process.toLowerCase())) setOpt({ extraGames: [...list, { process, name: gameName.trim() || process }] });
    setGameProcess('');
    setGameName('');
  };

  return (
    <div className="mx-auto flex max-w-7xl gap-6 p-8">
      <aside className="w-60 shrink-0">
        <div className="mb-4 flex items-center gap-2 text-white">
          <SettingsIcon className="h-5 w-5 text-indigo-400" />
          <span className="text-lg font-bold">Ayarlar</span>
        </div>
        {NAV.map(([group, items]) => (
          <div key={group} className="mb-4">
            <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">{group}</div>
            {items.map(([id, label]) => (
              <button
                key={id}
                onClick={() => setSection(id)}
                className={`mb-1 w-full rounded-lg px-3 py-2 text-left text-xs font-semibold ${section === id ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'}`}
              >
                {label}
              </button>
            ))}
          </div>
        ))}
        <button onClick={save} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white">
          <Save className="h-4 w-4" />
          {saveState === 'saving' ? 'Kaydediliyor…' : saveState === 'dirty' ? 'Kaydet' : 'Kaydedildi ✓'}
        </button>
      </aside>

      <section className="min-w-0 flex-1 rounded-2xl border border-slate-800 bg-slate-900/70 px-6">
        {section === 'hotkeys' && (
          <>
            <PageTitle title="Kısayollar" text="Klip, kayıt, ekran görüntüsü, yer imi ve sesli klip kısayollarını ayarla." />
            <Row title="Klip kısayolu" text="Son anı kaydeder.">
              <Select value={opt.clipHotkey} onChange={(clipHotkey) => setOpt({ clipHotkey })} options={HOTKEYS.map((key) => ({ value: key, label: key }))} />
            </Row>
            <Row title="Ekran görüntüsü kısayolu">
              <Select value={opt.shotHotkey} onChange={(shotHotkey) => setOpt({ shotHotkey })} options={HOTKEYS.map((key) => ({ value: key, label: key }))} />
            </Row>
            <Row title="Uzun kayıt kısayolu" text="Uzun kaydı başlatır ya da durdurur.">
              <Select value={opt.sessionHotkey} onChange={(sessionHotkey) => setOpt({ sessionHotkey })} options={HOTKEYS.map((key) => ({ value: key, label: key }))} />
            </Row>
            <Row title="Yer imi kısayolu">
              <Select value={opt.markHotkey} onChange={(markHotkey) => setOpt({ markHotkey })} options={HOTKEYS.map((key) => ({ value: key, label: key }))} />
            </Row>
            <Row title="Klip süresi kısayolları" text="Her kısayol farklı uzunlukta klip kaydeder (ör. Alt+F8 → 2 dk). Süre tampondan uzunsa tampon süresi kadar kaydedilir.">
              <div className="flex flex-col items-end gap-2">
                {clipHotkeys.map((entry, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <Select value={entry.hotkey} onChange={(hotkey) => setClipHotkey(index, { hotkey })} options={HOTKEYS.map((key) => ({ value: key, label: key }))} />
                    <Select
                      value={CLIP_LENGTHS.includes(Number(entry.seconds)) ? String(entry.seconds) : 'custom'}
                      onChange={(value) => setClipHotkey(index, { seconds: value === 'custom' ? Number(entry.seconds) || 45 : Number(value) })}
                      options={[...CLIP_LENGTHS.map((v) => ({ value: v, label: v < 60 ? `${v} sn` : `${v / 60} dk` })), { value: 'custom', label: 'Özel' }]}
                    />
                    {!CLIP_LENGTHS.includes(Number(entry.seconds)) && (
                      <input type="number" min="5" max="1200" value={entry.seconds} onChange={(e) => setClipHotkey(index, { seconds: Number(e.target.value) })} className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
                    )}
                    {Number(entry.seconds) > bufferSeconds && <span className="text-[10px] text-amber-400">tampon {bufferSeconds} sn</span>}
                    <button onClick={() => setOpt({ clipHotkeys: clipHotkeys.filter((_, i) => i !== index) })} className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-800"><X className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
                <button
                  onClick={() => setOpt({ clipHotkeys: [...clipHotkeys, { hotkey: HOTKEYS.find((k) => ![opt.clipHotkey, opt.shotHotkey, opt.sessionHotkey, opt.markHotkey, ...clipHotkeys.map((h) => h.hotkey)].includes(k)) || 'Alt+F8', seconds: 60 }] })}
                  className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700"
                >
                  <Plus className="w-3.5 h-3.5" /> Kısayol ekle
                </button>
              </div>
            </Row>
            <Row title="Oyun değiştirme kısayolu" text="Birden fazla oyun açıkken kaydedilen oyunu sıradakine geçirir. Elle seçilen oyun, penceresi kapanana kadar otomatik değişmez.">
              <Select value={opt.gameSwitchHotkey || ''} onChange={(gameSwitchHotkey) => setOpt({ gameSwitchHotkey })} options={[{ value: '', label: 'Kapalı' }, ...HOTKEYS.map((key) => ({ value: key, label: key }))]} />
            </Row>
            <Row title="Oyun içi kaplama" text="Oyundan çıkmadan son kliplerini gör, oynat, sil ve linkini kopyala. Kenarlıksız pencere modunda çalışır; tam ekran (exclusive) modda görünmez.">
              <Select value={opt.overlayHotkey ?? 'Alt+X'} onChange={(overlayHotkey) => setOpt({ overlayHotkey })} options={[{ value: '', label: 'Kapalı' }, ...HOTKEYS.map((key) => ({ value: key, label: key }))]} />
            </Row>
            <Row title="Oyun içi pano" text="Kaplamadaki Pano sekmesi: kayıt, süre, depolama ve kısayollar. Oyun ayarından tek tek kapatılabilir.">
              <Check checked={opt.showDashboard !== false} onChange={(showDashboard) => setOpt({ showDashboard })} />
            </Row>
            <Row title="Tek tuşla link" text="Klip alır, buluta yükler ve linki panoya kopyalar. Paylaşım ayarlarında bir yükleme hedefi seçili olmalı.">
              <Select value={opt.linkHotkey ?? 'Ctrl+F8'} onChange={(linkHotkey) => setOpt({ linkHotkey })} options={[{ value: '', label: 'Kapalı' }, ...HOTKEYS.map((key) => ({ value: key, label: key }))]} />
            </Row>
            <VoiceCommandRow opt={opt} setOpt={setOpt} />
            <Row title="Voice Clipping (Sesle Tetiklenen Klip)" text="Mikrofondaki ani yüksek ses ve çığlık anlarında (hype/reaksiyon) otomatik klip kaydeder.">
              <div className="flex items-center gap-3">
                <Check checked={!!opt.voiceClipping} onChange={(voiceClipping) => setOpt({ voiceClipping })} />
                {opt.voiceClipping && (
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <span className="text-[11px] text-slate-400">Eşik:</span>
                    <input
                      type="range"
                      min="50"
                      max="95"
                      value={opt.voiceThreshold || 80}
                      onChange={(e) => setOpt({ voiceThreshold: Number(e.target.value) })}
                      className="w-20 accent-indigo-500 h-1.5 bg-slate-800 rounded-lg"
                    />
                    <span className="font-mono text-[11px] text-indigo-400">%{opt.voiceThreshold || 80}</span>
                  </div>
                )}
              </div>
            </Row>
          </>
        )}

        {section === 'recorder' && (
          <>
            <PageTitle title="Kayıt ayarları" text="Oyununun nasıl kaydedileceğini belirle." />
            <Row title="Klip almayı aç (Capture Clips)" text="Kapalıyken anlık tekrar tamponu tutulmaz, kısayollar ve otomatik klipler çalışmaz. Uzun kayıt ve ekran görüntüsü yine kullanılabilir.">
              <Check checked={opt.autoBuffer !== false} onChange={(autoBuffer) => setOpt({ autoBuffer })} />
            </Row>
            <Row title="Oyun oturumunun tamamını kaydet" text="Oyun açılınca uzun kayıt kendiliğinden başlar, oyun kapanınca biter ve kütüphaneye eklenir. Anlık tekrar ve klipler bu sırada da çalışır. Oyun ayarında “Klipler” seçili oyunlarda devreye girmez.">
              <Check checked={!!opt.autoSession} onChange={(autoSession) => setOpt({ autoSession })} />
            </Row>
            <Row title="Kayıt modu" text="Klipler: anlık tekrar tamponu tutulur. Uzun kayıt: sen durdurana kadar kaydeder.">
              <Select value={opt.recordingMode} onChange={(recordingMode) => setOpt({ recordingMode })} options={[{ value: 'clips', label: 'Klipler (anlık tekrar)' }, { value: 'session', label: 'Uzun kayıt' }]} />
            </Row>
            <Row title="Oyun yokken de kaydet" text="Açıksa uygulama açılınca masaüstü kaydedilir ve oyun açılınca oyuna geçilir. Kapalıysa anlık tekrar yalnızca bir oyun açıkken çalışır.">
              <Check checked={opt.captureWithoutGame !== false} onChange={(captureWithoutGame) => setOpt({ captureWithoutGame })} />
            </Row>
            <Row title="Otomatik oyun değiştirme" text="Öne gelen oyun penceresine kendiliğinden geçer.">
              <Check checked={opt.autoGameSwitch} onChange={(autoGameSwitch) => setOpt({ autoGameSwitch })} />
            </Row>
            <Row title="Ekran görüntüleri" text="Ayarlı kısayolla ekran görüntüsü almayı açar.">
              <Check checked={opt.screenshotsEnabled} onChange={(screenshotsEnabled) => setOpt({ screenshotsEnabled })} />
            </Row>
            <Row title="Anlık tekrar tamponu" text="Klip alınmadan önce geriye dönük saklanan süre. 5–20 dk uzun tekrar; diskte daha çok yer tutar. Kayıt açıkken süre değişince tampon yeni uzunlukla yeniden kurulur.">
              <Select value={String(formData.buffer.durationSeconds)} onChange={(value) => setFormData({ ...formData, buffer: { ...formData.buffer, durationSeconds: Number(value) } })} options={BUFFER_CHOICES.map((value) => ({ value, label: spanLabel(value) }))} />
            </Row>
            <Row title="Klip süresi" text={Number(opt.clipSeconds) > bufferSeconds ? `Bu süre tampondan uzun. Tampon şu an ${spanLabel(bufferSeconds)}; klip en fazla o kadar olur.` : 'Kısayolla alınan klibin uzunluğu. Tampondan uzun olamaz.'}>
              <Select value={String(opt.clipSeconds)} onChange={(value) => setOpt({ clipSeconds: Number(value) })} options={CLIP_CHOICES.map((value) => ({ value, label: spanLabel(value) }))} />
            </Row>
            <Row title="Olay öncesi / sonrası" text="Otomatik olaydan önce ve sonra kaç saniye alınsın.">
              <div className="flex gap-2">
                <input type="number" value={formData.buffer.preRollSeconds} onChange={(e) => setFormData({ ...formData, buffer: { ...formData.buffer, preRollSeconds: Number(e.target.value) } })} className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
                <input type="number" value={formData.buffer.postRollSeconds} onChange={(e) => setFormData({ ...formData, buffer: { ...formData.buffer, postRollSeconds: Number(e.target.value) } })} className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
              </div>
            </Row>
            <Row title="Yeni oyun ekle" text="Algılanmayan bir oyun mu oynuyorsun? .exe adını ekle.">
              <div className="flex gap-2">
                <input value={gameProcess} onChange={(e) => setGameProcess(e.target.value)} placeholder="game.exe" className="w-28 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
                <input value={gameName} onChange={(e) => setGameName(e.target.value)} placeholder="Ad" className="w-28 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
                <button onClick={addGame} className="rounded-lg bg-slate-800 px-3 py-2 text-xs text-white">Ekle</button>
              </div>
            </Row>
            <CustomGamesRows opt={opt} setOpt={setOpt} />
          </>
        )}

        {section === 'quality' && (
          <>
            <PageTitle title="Kalite" text="Kayıt çözünürlüğü, kare hızı, bit hızı ve kodlayıcı. Değişiklik kaydedilince anlık tekrar yeni ayarla yeniden başlar." />
            <div className="grid grid-cols-3 gap-3 py-4 border-b border-slate-800">
              {QUALITY_PRESETS.map((preset) => {
                const active = (opt.qualityPreset || 'custom') === preset.id;
                return (
                  <button
                    key={preset.id}
                    onClick={() => applyPreset(preset)}
                    className={`rounded-xl border px-3 py-3 text-left transition ${active ? 'border-indigo-500 bg-indigo-500/10' : 'border-slate-700 bg-slate-950 hover:border-slate-500'}`}
                  >
                    <div className="text-sm font-bold text-white">{preset.label}</div>
                    <div className="mt-1 text-[11px] text-slate-400">{preset.hint}</div>
                  </button>
                );
              })}
            </div>
            {(opt.qualityPreset || 'custom') === 'custom' && (
              <>
                <Row title="Çözünürlük" text="Kaynaktan küçükse GPU'da ölçeklenir.">
                  <Select value={formData.video.resolution} onChange={(resolution) => setVideo({ resolution })} options={RESOLUTIONS.map(([value, label]) => ({ value, label }))} />
                </Row>
                <Row title="Kare hızı">
                  <Select value={String(formData.video.fps)} onChange={(value) => setVideo({ fps: Number(value) })} options={[24, 30, 60, 120, 144].map((value) => ({ value, label: `${value} FPS` }))} />
                </Row>
                <Row title="En yüksek bit hızı" text="NVIDIA kodlayıcıda kayıt sabit kalitede yapılır; bu değer yalnızca üst sınırdır. Sakin sahneler çok daha az yer kaplar, hızlı sahnelerde bu sınıra kadar çıkar.">
                  <div className="flex items-center gap-3">
                    <input type="range" min="3" max="100" value={mbps} onChange={(e) => setVideo({ bitrate: `${e.target.value}M` })} className="w-48 accent-indigo-500" />
                    <span className="w-16 text-right font-mono text-xs text-indigo-300">{mbps} Mbps</span>
                  </div>
                </Row>
                <Row title="Kayıt kalitesi (CQ)" text="Dosya boyutunu asıl bu belirler. Düşük değer daha keskin ama daha büyük dosya, yüksek değer daha küçük dosya. Hareketli oyunlarda 23 ve altı çoğu zaman bit hızı sınırına dayanır; o zaman kaliteyi sınır belirler.">
                  <Select value={String(formData.session.cq || 23)} onChange={(value) => setVideo({ cq: Number(value) })} options={[[18, 'en net, çok büyük'], [20, 'çok yüksek'], [23, 'yüksek, büyük'], [26, 'yüksek'], [28, 'dengeli'], [30, 'küçük dosya'], [33, 'çok küçük'], [36, 'en küçük']].map(([value, note]) => ({ value, label: `CQ ${value} · ${note}` }))} />
                </Row>
              </>
            )}
            <Row title="Kodlayıcı" text="GPU kodlayıcılar oyunu yavaşlatmaz; yazılım (CPU) kodlayıcı yalnızca GPU yoksa önerilir.">
              <Select value={formData.video.encoder} onChange={(encoder) => setVideo({ encoder })} options={[
                { value: '', label: 'Otomatik (önerilen)' },
                { value: 'hevc_nvenc', label: 'GPU · NVIDIA HEVC (NVENC)' },
                { value: 'h264_nvenc', label: 'GPU · NVIDIA H.264 (NVENC)' },
                { value: 'av1_nvenc', label: 'GPU · NVIDIA AV1 (NVENC)' },
                { value: 'av1_amf', label: 'GPU · AMD AV1 (AMF)' },
                { value: 'hevc_amf', label: 'GPU · AMD HEVC (AMF)' },
                { value: 'h264_amf', label: 'GPU · AMD H.264 (AMF)' },
                { value: 'av1_qsv', label: 'GPU · Intel AV1 (QSV)' },
                { value: 'hevc_qsv', label: 'GPU · Intel HEVC (QSV)' },
                { value: 'h264_qsv', label: 'GPU · Intel H.264 (QSV)' },
                { value: 'libx264', label: 'CPU · Yazılım H.264' }
              ]} />
            </Row>
            <Row title="GPU" text={gpus.length > 1 ? 'Birden fazla ekran kartı var; NVENC hangisinde çalışsın.' : 'Tek ekran kartı bulundu.'}>
              <Select
                value={String(opt.gpuIndex ?? -1)}
                onChange={(value) => setOpt({ gpuIndex: Number(value) })}
                options={[{ value: -1, label: 'Otomatik' }, ...gpus.map((name, index) => ({ value: index, label: `${index + 1}. ${name}` }))]}
              />
            </Row>
            <PerfPanel resolution={formData.video.resolution} fps={formData.video.fps} mbps={mbps} encoder={formData.video.encoder} />
          </>
        )}

        {section === 'audio' && (
          <>
            <PageTitle title="Ses" text="Seçilen kaynaklar ayrı ses izi olarak kayda yazılır. Oyun ve Discord kendi işlemlerinin sesidir. Masaüstü, hoparlördeki diğer sestir." />
            <Row title="Oyun sesi" text="Yalnızca açık olan oyunun sesi."><Check checked={opt.audioGame !== false} onChange={(audioGame) => setOpt({ audioGame })} /></Row>
            <Row title="Masaüstü sesi" text="Oyun işlemi dışında hoparlörden gelen masaüstü sesi."><Check checked={opt.audioDesktop} onChange={(audioDesktop) => setOpt({ audioDesktop })} /></Row>
            <Row title="Discord" text="Discord.exe sesi ayrı iz olarak."><Check checked={opt.audioDiscord} onChange={(audioDiscord) => setOpt({ audioDiscord })} /></Row>
            <Row title="Mikrofon" text="Açılınca cihaz seçimi ve giriş seviyesi aşağıda görünür."><Check checked={opt.audioMic} onChange={(audioMic) => setOpt({ audioMic })} /></Row>
            <Row title="Ayrı ses izleri" text="Her kaynak videoda ayrı ses izi olur. Kapalıysa seçilenler tek izde karışır."><Check checked={opt.audioSeparate !== false} onChange={(audioSeparate) => setOpt({ audioSeparate })} /></Row>
            {opt.audioMic && <MicPanel opt={opt} setOpt={setOpt} />}
            <Row title="Mikrofon testi" text="İki saniye kaydeder ve geri çalar."><button onClick={() => fetch('/api/mic-test', { method: 'POST' })} className="rounded-lg bg-slate-800 px-3 py-2 text-xs text-white">Testi başlat</button></Row>
            <Row title="Gürültü bastırma" text="Mikrofon izindeki hışırtıyı ve konuşma aralarındaki oda gürültüsünü bastırır."><Check checked={opt.noiseSuppression} onChange={(noiseSuppression) => setOpt({ noiseSuppression })} /></Row>
            <Row title="Bas-konuş" text="Mikrofon yalnızca bu tuş basılıyken kayda girer.">
              <div className="flex items-center gap-2">
                <Check checked={opt.pushToTalk} onChange={(pushToTalk) => setOpt({ pushToTalk })} />
                <input value={opt.pttHotkey || 'V'} onChange={(e) => setOpt({ pttHotkey: e.target.value.toUpperCase().slice(0, 6) })} className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
              </div>
            </Row>
            <Row title="Tek kanal (mono) mikrofon" text="Mikrofon sesi tek kulaktan geliyorsa (XLR / ses kartı tek kanal) iki kulağa da verir."><Check checked={opt.monoMic} onChange={(monoMic) => setOpt({ monoMic })} /></Row>
            <AudioMixPanel opt={opt} setOpt={setOpt} />
          </>
        )}

        {section === 'appearance' && (
          <>
            <PageTitle title="Görünüm" text="Arayüzün boyutu. Her yerde Ctrl + / Ctrl − / Ctrl 0 ile de değiştirebilirsin." />
            <AppearancePanel opt={opt} setOpt={setOpt} />
          </>
        )}

        {section === 'share' && (
          <>
            <PageTitle title="Paylaşım" text="Panoya kopyalama, Discord ve kendi depolamana yüklenen paylaşım bağlantıları." />
            <SharePanel opt={opt} setOpt={setOpt} />
          </>
        )}

        {section === 'webcam' && (
          <>
            <PageTitle title="Kamera" text="Kamerayı kayda bindir ya da ayrı iz olarak sakla. Kamera açılamazsa kayıt kamerasız devam eder." />
            <WebcamPanel opt={opt} setOpt={setOpt} />
          </>
        )}

        {section === 'overlays' && (
          <>
            <PageTitle
              title="Video ve canlı katmanlar"
              text="NohBoard klavye katmanı ve Logitech PRO X2 Superstrike fare katmanı. Basılı tuşlar yüksek kontrastlı beyaz renkte yanar."
            />
            <OverlayPreview opt={opt} setOpt={setOpt} />
            <Row title="Video katmanları" text="Klavye, fare ve kontrolcü katmanını video kaydına ekler.">
              <Check checked={opt.overlayInputs} onChange={(overlayInputs) => setOpt({ overlayInputs })} />
            </Row>
            <Row title="Masaüstü Canlı Overlay" text="Oyun oynarken veya masaüstündeyken klavye ve fareyi ekranda şeffaf katmanda canlı gösterir.">
              <button
                type="button"
                onClick={toggleLiveOverlay}
                className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition shadow-lg ${
                  liveOverlayActive
                    ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-900/30'
                    : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-900/30'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${liveOverlayActive ? 'bg-white animate-pulse' : 'bg-emerald-400'}`} />
                {liveOverlayActive ? 'Canlı Overlayı Kapat' : 'Canlı Overlayı Başlat (Masaüstü)'}
              </button>
            </Row>
            <Row title="Fare Tasarımı" text="Espor odaklı farenin katman stili.">
              <Select
                value={opt.mouseOverlayModel || 'x2_superstrike'}
                onChange={(mouseOverlayModel) => setOpt({ mouseOverlayModel })}
                options={[
                  { value: 'x2_superstrike', label: 'Logitech PRO X2 Superstrike (Varsayılan)' },
                  { value: 'classic', label: 'Klasik NohBoard Fare' }
                ]}
              />
            </Row>
            <Row title="Klavye" text="NohBoard stili klavye tuşları (1-5, Tab-R, Caps-F, Shift, Ctrl, Space).">
              <div className="flex flex-col gap-2 items-end">
                <Check checked={opt.overlayKeyboard !== false} onChange={(overlayKeyboard) => setOpt({ overlayKeyboard })} />
                <div className="flex items-center gap-2 text-[10px] text-slate-400">
                  X: <input type="range" min="0" max="100" value={opt.overlayKeyX ?? 4} onChange={(e) => setOpt({ overlayKeyX: Number(e.target.value) })} className="w-16 accent-indigo-500 h-1 bg-slate-800" />
                  Y: <input type="range" min="0" max="100" value={opt.overlayKeyY ?? 70} onChange={(e) => setOpt({ overlayKeyY: Number(e.target.value) })} className="w-16 accent-indigo-500 h-1 bg-slate-800" />
                </div>
              </div>
            </Row>
            <Row title="Fare" text="Logitech PRO X2 Superstrike: Sol, sağ, tekerlek ve yan tuşlar.">
              <div className="flex flex-col gap-2 items-end">
                <Check checked={opt.overlayMouse !== false} onChange={(overlayMouse) => setOpt({ overlayMouse })} />
                <div className="flex items-center gap-2 text-[10px] text-slate-400">
                  X: <input type="range" min="0" max="100" value={opt.overlayMouseX ?? 26} onChange={(e) => setOpt({ overlayMouseX: Number(e.target.value) })} className="w-16 accent-indigo-500 h-1 bg-slate-800" />
                  Y: <input type="range" min="0" max="100" value={opt.overlayMouseY ?? 66} onChange={(e) => setOpt({ overlayMouseY: Number(e.target.value) })} className="w-16 accent-indigo-500 h-1 bg-slate-800" />
                </div>
              </div>
            </Row>
            <Row title="Kontrolcü" text="İlk kontrolcünün tuşları ve sol çubuğu.">
              <div className="flex flex-col gap-2 items-end">
                <Check checked={opt.overlayPad !== false} onChange={(overlayPad) => setOpt({ overlayPad })} />
                <div className="flex items-center gap-2 text-[10px] text-slate-400">
                  X: <input type="range" min="0" max="100" value={opt.overlayPadX ?? 74} onChange={(e) => setOpt({ overlayPadX: Number(e.target.value) })} className="w-16 accent-indigo-500 h-1 bg-slate-800" />
                  Y: <input type="range" min="0" max="100" value={opt.overlayPadY ?? 64} onChange={(e) => setOpt({ overlayPadY: Number(e.target.value) })} className="w-16 accent-indigo-500 h-1 bg-slate-800" />
                </div>
              </div>
            </Row>
            <Row title="İmza filigranı" text="Kaydedilen videonun bir köşesine AxT yazar.">
              <Check checked={opt.watermark} onChange={(watermark) => setOpt({ watermark })} />
            </Row>
            <Row title="Filigran konumu">
              <Select value={opt.watermarkPosition} onChange={(watermarkPosition) => setOpt({ watermarkPosition })} options={[{ value: 'top-left', label: 'Sol üst' }, { value: 'top-right', label: 'Sağ üst' }, { value: 'bottom-left', label: 'Sol alt' }, { value: 'bottom-right', label: 'Sağ alt' }]} />
            </Row>
          </>
        )}

        {section === 'screen' && (
          <>
            <PageTitle title="Ekran kaydı" text="Açılışta masaüstü kaydı ve oyun açılınca oyun kaydına geçiş." />
            <Row title="Monitör seçimi">
              <Select
                value={formData.capture.monitorId || monitors.find((item) => item.isPrimary)?.id || monitors[0]?.id || ''}
                onChange={(monitorId) => {
                  setFormData({ ...formData, capture: { monitorId } });
                  fetch('/api/monitors/select', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ monitorId }) });
                }}
                options={monitors.map((item) => ({ value: item.id, label: item.name || `Monitor ${item.index + 1}` }))}
              />
            </Row>
            <Row title="Uygulama açılınca ekran kaydı">
              <Check checked={opt.recordOnStart} onChange={(recordOnStart) => setOpt({ recordOnStart })} />
            </Row>
            <Row title="Oyun açılınca oyun kaydına geç" text="Oyun algılanınca seçili kayıt modunu başlatır.">
              <Check checked={opt.autoGameSwitch} onChange={(autoGameSwitch) => setOpt({ autoGameSwitch })} />
            </Row>
          </>
        )}

        {section === 'custom' && (
          <>
            <PageTitle title="Oyun Ayarları" text="Her oyun için kayıt modu, klip süresi, kalite, ses kaynakları ve otomatik klip olaylarını ayrı ayarla. Boş bırakılanlar genel ayarı kullanır." />
            <GameProfilesPanel opt={opt} setOpt={setOpt} />
          </>
        )}

        {section === 'autoclip' && (
          <>
            <PageTitle title="Otomatik klip" text="Desteklenen oyunlarda önemli anlar otomatik kaydedilir. Otomatik klipler bu bilgisayarda kalır." />
            <AutoClipPanel
              opt={opt}
              setOpt={setOpt}
              preRoll={Number(formData.buffer.preRollSeconds || 15)}
              postRoll={Number(formData.buffer.postRollSeconds || 5)}
              setRolls={({ pre, post }) => setFormData((prev) => ({ ...prev, buffer: { ...prev.buffer, ...(pre !== undefined ? { preRollSeconds: pre } : {}), ...(post !== undefined ? { postRollSeconds: post } : {}) } }))}
              onInstallPlugins={async () => {
                const res = await fetch('/api/cs2/install-cfg', { method: 'POST' }).then((r) => r.json()).catch(() => null);
                setPluginResult(res?.error || (res?.paths ? `${res.paths.length} dosya yazıldı` : 'Kurulamadı'));
              }}
              onTeach={(preset) => setTeach({ ...preset, nonce: Date.now() })}
            />
            {pluginResult && <p className="text-right text-[11px] text-slate-400">{pluginResult}</p>}
            <Row title="Tüm oyunlarda olay türleri" text="Genel anahtarlar: kapatılan tür hiçbir oyunda otomatik klip üretmez (oyun listesindeki seçimlerden önce gelir).">
              <div className="flex flex-wrap justify-end gap-3 text-xs text-slate-300">
                <label className="flex items-center gap-1.5"><Check checked={formData.autoCapture?.lol?.kill !== false} onChange={(kill) => setFormData({ ...formData, autoCapture: { ...formData.autoCapture, lol: { ...formData.autoCapture.lol, kill }, cs2: { ...formData.autoCapture.cs2, kill } } })} />Öldürme</label>
                <label className="flex items-center gap-1.5"><Check checked={formData.autoCapture?.lol?.death !== false} onChange={(death) => setFormData({ ...formData, autoCapture: { ...formData.autoCapture, lol: { ...formData.autoCapture.lol, death }, cs2: { ...formData.autoCapture.cs2, death } } })} />Ölüm</label>
                <label className="flex items-center gap-1.5"><Check checked={opt.autoAssist !== false} onChange={(autoAssist) => setOpt({ autoAssist })} />Asist</label>
                <label className="flex items-center gap-1.5"><Check checked={opt.autoAce !== false} onChange={(autoAce) => setOpt({ autoAce })} />Ace</label>
                <label className="flex items-center gap-1.5"><Check checked={opt.autoClutch !== false} onChange={(autoClutch) => setOpt({ autoClutch })} />Clutch</label>
              </div>
            </Row>
            <Row title="Otomatik klip sesi" text="Otomatik klip kaydedilince kısa bildirim sesi çalsın mı? Tüm sesler: Uygulama → Bildirim sesleri.">
              <Check checked={opt.allowSounds !== false && opt.soundAutoclip !== false} onChange={(on) => setOpt(on ? { soundAutoclip: true, allowSounds: true } : { soundAutoclip: false })} />
            </Row>
            <Row title="Ses vurguları" text="Oyun sesindeki ani yükselmeler ve mikrofonda bağırma, kliplerin zaman çizgisine “olası an” olarak işaretlenir. Mikrofonla otomatik klip için Kısayollar → Voice Clipping'i aç.">
              <Check checked={opt.autoHighlight !== false} onChange={(autoHighlight) => setOpt({ autoHighlight })} />
            </Row>
            <CompetitivePanel opt={opt} setOpt={setOpt} onTeach={(preset) => setTeach({ ...preset, nonce: Date.now() })} />
            <ScreenTriggersPanel opt={opt} setOpt={setOpt} preset={teach} />
          </>
        )}

        {section === 'people' && (
          <>
            <PageTitle title="Kişiler & Etiketleme" text="Maçtaki oyuncular kliplerde kişi önerisi olarak görünür; Steam arkadaşların otomatik etiketlenebilir." />
            <Row title="Arkadaşları otomatik etiketle" text="Maçta bulunan Steam arkadaşları klibe kendiliğinden eklenir. Elle düzenlediğin kliplere dokunulmaz.">
              <Check checked={opt.autoTagFriends !== false} onChange={(autoTagFriends) => setOpt({ autoTagFriends })} />
            </Row>
            <Row title="Steam Web API anahtarı (isteğe bağlı)" text="Lobi/parti üyelerini ve arkadaşın olmayan oyuncuların adlarını bulmak için. steamcommunity.com/dev/apikey adresinden ücretsiz alınır; yalnızca bu bilgisayarda saklanır.">
              <input
                type="password"
                value={opt.steamApiKey || ''}
                onChange={(e) => setOpt({ steamApiKey: e.target.value.trim() })}
                placeholder="32 haneli anahtar"
                className="w-64 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white"
              />
            </Row>
            <Row title="Kaynaklar" text="CS2: ölüyken izlediğin takım arkadaşları (GSI eklentisi kurulu olmalı) ve Steam'in “birlikte oynananlar” kaydı. League of Legends: canlı oyuncu listesi. Diğer Steam oyunları: birlikte oynananlar." />
          </>
        )}

        {section === 'sounds' && (
          <>
            <PageTitle title="Bildirim sesleri" text="Klip, ekran görüntüsü ve kayıt işlemlerinde çalan kısa “bip” sesi." />
            {opt.notifyClips === false && (
              <p className="my-3 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-200">Masaüstü bildirimleri kapalı olduğu için bildirim sesleri de çalmaz (Bildirimler sayfası).</p>
            )}
            <Row title="Tüm bildirim sesleri" text="Kapatırsan uygulama hiçbir durumda ses çalmaz."><Check checked={opt.allowSounds !== false} onChange={(allowSounds) => setOpt({ allowSounds })} /></Row>
            <Row title="Otomatik klip kaydedilince" text="Öldürme, ölüm, asist gibi anlarda alınan otomatik kliplerde."><Check checked={opt.soundAutoclip !== false} onChange={(soundAutoclip) => setOpt({ soundAutoclip })} /></Row>
            <Row title="Kısayolla klip alınca"><Check checked={opt.clipSound !== false} onChange={(clipSound) => setOpt({ clipSound })} /></Row>
            <Row title="İşaret (bookmark) eklenince"><Check checked={opt.soundBookmark !== false} onChange={(soundBookmark) => setOpt({ soundBookmark })} /></Row>
            <Row title="Ekran görüntüsü alınınca"><Check checked={opt.soundShot !== false} onChange={(soundShot) => setOpt({ soundShot })} /></Row>
            <Row title="Uzun kayıt başlayıp bitince"><Check checked={opt.soundSession !== false} onChange={(soundSession) => setOpt({ soundSession })} /></Row>
          </>
        )}

        {section === 'overlay' && (
          <>
            <PageTitle title="Oyun İçi ve Video Katmanları (HUD)" text="Oyun penceresi ve video üzerinde canlı NohBoard tuş takımı katmanları ve anlık bildirim bannerları." />
            <Row title="Katmanları Etkinleştir (Enable Overlay)" text="Klavye, fare ve gamepad katmanlarını video kaydına ve canlı ekrana dahil eder.">
              <Check checked={!!opt.overlayInputs} onChange={(overlayInputs) => setOpt({ overlayInputs })} />
            </Row>
            <Row title="Katman Bildirimleri & HUD Uyarıları" text="Bir klip alındığında veya an kaydedildiğinde ekranda bildirim uyarısı gösterir.">
              <Check checked={opt.notifyClips !== false} onChange={(notifyClips) => setOpt({ notifyClips })} />
            </Row>
            <Row title="Masaüstü Canlı Şeffaf Katman" text="Oyun oynarken veya masaüstündeyken tuş ve fare hareketlerini şeffaf katmanda canlı izleyin.">
              <button
                type="button"
                onClick={toggleLiveOverlay}
                className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition shadow-lg ${
                  liveOverlayActive
                    ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-900/30'
                    : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-900/30'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${liveOverlayActive ? 'bg-white animate-pulse' : 'bg-emerald-400'}`} />
                {liveOverlayActive ? 'Canlı Katmanı Kapat' : 'Canlı Katmanı Başlat'}
              </button>
            </Row>
          </>
        )}

        {section === 'notify' && (
          <>
            <PageTitle title="Bildirimler" text="Klipler ve oyun başlangıcı için masaüstü bildirimleri." />
            <Row title="Masaüstü bildirimleri" text="Klip kaydedilince oyunun üstünde kısa bildirim ve bildirim sesi. Kapatırsan ikisi de olmaz (hata bildirimleri yine görünür)."><Check checked={opt.notifyClips !== false} onChange={(notifyClips) => setOpt({ notifyClips })} /></Row>
            <Row title="Klip hatırlatıcısı" text="Oyun açıldığında klip almayı hatırlatır."><Check checked={opt.remindClip} onChange={(remindClip) => setOpt({ remindClip })} /></Row>
            <Row title="Yakalanan olaylar" text="Kill, headshot, ölüm gibi otomatik klip alınan anlarda oyunun üstünde kısa bildirim. Bildirimler hiçbir zaman kayda girmez."><Check checked={opt.notifyEvents !== false} onChange={(notifyEvents) => setOpt({ notifyEvents })} /></Row>
          </>
        )}

        {section === 'windows' && (
          <>
            <PageTitle title="Windows ayarları" text="Uygulamanın Windows ile nasıl çalışacağı." />
            <Row title="Otomatik başlatma" text="Bilgisayar açılınca başlar."><Check checked={opt.launchOnStartup} onChange={(launchOnStartup) => setOpt({ launchOnStartup })} /></Row>
            <Row title="Küçültülmüş başlat" text="Ana pencereyi açmadan arka planda başlar."><Check checked={opt.startMinimized} onChange={(startMinimized) => setOpt({ startMinimized })} /></Row>
            <Row title="Otomatik odaklan" text="Oyundan çıkınca uygulamayı öne getirir."><Check checked={opt.focusOnExit} onChange={(focusOnExit) => setOpt({ focusOnExit })} /></Row>
            <Row title="Kapatınca çık" text="Ana pencere kapanınca tepside kalmak yerine uygulamadan çık."><Check checked={opt.quitOnClose} onChange={(quitOnClose) => setOpt({ quitOnClose })} /></Row>
            <UpdateRow url={opt.updateUrl} onUrl={(updateUrl) => setOpt({ updateUrl })} />
            <Row title="Windows Oyun Modu'nu kapat" text="Windows Oyun Modu bazı sistemlerde kayıtta takılmaya yol açar. Kaydedince Windows ayarı değişir; kapatınca geri açılır.">
              <Check checked={opt.disableGameMode} onChange={(disableGameMode) => setOpt({ disableGameMode })} />
            </Row>
            <Row title="Donanım hızlandırmalı GPU zamanlaması (HAGS)" text="Windows grafik ayarları sayfasını açar.">
              <button onClick={() => fetch('/api/open-gpu-settings', { method: 'POST' })} className="rounded-lg bg-slate-800 px-3 py-2 text-xs text-white">Manage GPU Settings</button>
            </Row>
            <Row title="Her zaman yönetici olarak çalıştır" text="Yönetici olarak açılan oyunlarda kısayollar ve pencere yakalama ancak yönetici yetkisiyle çalışır. Açılışta Windows onay ister (UAC); bir sonraki açılışta geçerli olur.">
              <div className="flex items-center gap-3">
                <AdminBadge />
                <Check checked={!!opt.runAsAdmin} onChange={(runAsAdmin) => setOpt({ runAsAdmin })} />
              </div>
            </Row>
          </>
        )}

        {section === 'about' && (
          <>
            <PageTitle title="Hakkında" text="Sürüm, sistem testleri ve lisanslar." />
            <AboutPanel />
          </>
        )}

        {section === 'advanced' && (
          <>
            <PageTitle title="Gelişmiş" text="Kayıt tamponu, imleç, pencere yakalama ve depolama." />
            <StoragePanel opt={opt} setOpt={setOpt} />
            <Row title="Kayıt tamponu depolama türü" text="Tampon kaydın disk önbelleğinde mi (NVMe/SSD) yoksa RAM belleğinde mi tutulacağını belirler.">
              <Select
                value={opt.bufferStorageMode || 'disk'}
                onChange={(bufferStorageMode) => setOpt({ bufferStorageMode })}
                options={[
                  { value: 'disk', label: 'Disk / NVMe SSD (Önerilen - Sıfır RAM Yükü)' },
                  { value: 'ram', label: 'RAM Bellek (Ultra Hızlı - Sıfır Disk Aşınması)' }
                ]}
              />
            </Row>
            <Row title="Gelişmiş pencere yakalama" text="Tüm monitör yerine oyun penceresinin alanını kaydeder.">
              <Check checked={opt.advancedWindow} onChange={(advancedWindow) => setOpt({ advancedWindow })} />
            </Row>
            <Row title="Yalnızca oyun penceresini kaydet" text="Yalnızca seçili oyun penceresi kaydedilir.">
              <Check checked={opt.forceWindow} onChange={(forceWindow) => setOpt({ forceWindow })} />
            </Row>
            <Row title="HDR Uyumluluğu (HDR to SDR Tone Mapping)" text="Windows'ta HDR açıkken kayıtların soluk ya da patlamış görünmesini önler. Yalnızca HDR açık monitörde devreye girer; ton eşleme işlemcide yapıldığı için biraz CPU kullanır.">
              <Check checked={!!opt.hdrTonemap} onChange={(hdrTonemap) => setOpt({ hdrTonemap })} />
            </Row>
            <Row title="Fare imlecini göster" text="Videolarda fare imleci görünsün.">
              <Check checked={opt.showCursor} onChange={(showCursor) => setOpt({ showCursor })} />
            </Row>
            <Row title="Video en-boy oranı">
              <Select value={opt.aspectMode || 'fit'} onChange={(aspectMode) => setOpt({ aspectMode })} options={[{ value: 'fit', label: 'Sığdır' }, { value: 'stretch', label: 'Uzat' }, { value: 'crop', label: 'Kırp' }]} />
            </Row>
            <Row title="Yolu otomatik kopyala" text="Klip kaydedilince dosya yolunu panoya kopyalar.">
              <Check checked={opt.copyOnSave} onChange={(copyOnSave) => setOpt({ copyOnSave })} />
            </Row>
            <Row title="Kayıt Klasörü (Capture Folder)" text="Kliplerin, oturumların ve ekran görüntülerinin saklanacağı ana dizin.">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={opt.outputDir || ''}
                  onChange={(e) => setOpt({ outputDir: e.target.value })}
                  placeholder="Varsayılan klasör (Videolar/AxTCapture)"
                  className="w-72 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white font-mono"
                />
                <button
                  type="button"
                  onClick={handlePickFolder}
                  className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-2 text-xs font-semibold text-white transition shadow-sm"
                >
                  Gözat...
                </button>
                <button
                  type="button"
                  onClick={handleOpenFolder}
                  className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 transition shadow-sm"
                >
                  Klasörü Aç
                </button>
              </div>
            </Row>
            <StorageLimitRow opt={opt} setOpt={setOpt} onFreeUp={onFreeUp} />
            <Row title="Şu kadar gün sonra sil">
              <input type="number" min="1" value={opt.storageDays} onChange={(e) => setOpt({ storageDays: Number(e.target.value) })} className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
            </Row>
            <Row title="Yalnızca uzun kayıtları sil">
              <Check checked={opt.onlySessions} onChange={(onlySessions) => setOpt({ onlySessions })} />
            </Row>
            <Row title="Son Silinenler" text="Elle sildiğin klipler bu kadar gün Kütüphane → Son Silinenler'de bekler; geri yüklenebilir. Depolama sınırına sayılmaz. Süresi dolunca kalıcı silinir (aşağıdaki ayar açıksa Geri Dönüşüm Kutusu'na gider).">
              <Select value={String(opt.trashDays ?? 3)} onChange={(v) => setOpt({ trashDays: Number(v) })} options={[0, 1, 3, 7, 14, 30].map((v) => ({ value: v, label: v ? `${v} gün` : 'Kapalı (hemen sil)' }))} />
            </Row>
            <Row title="Geri Dönüşüm Kutusu'nu kullan" text="Kalıcı silinen klipler Windows Geri Dönüşüm Kutusu'na gider.">
              <Check checked={!!opt.useRecycleBin} onChange={(useRecycleBin) => setOpt({ useRecycleBin })} />
            </Row>
            <BackupRows />
            <Row title="Yayıncı modu" text="Klip seslerini ve masaüstü klip bildirimlerini kapatır.">
              <Check checked={opt.streamerMode} onChange={(streamerMode) => setOpt({ streamerMode })} />
            </Row>
          </>
        )}
      </section>
    </div>
  );
}

function OverlayPreview({ opt, setOpt }) {
  const frame = React.useRef(null);
  const pieces = [
    opt.overlayKeyboard !== false && { id: 'Key', label: 'Klavye', x: opt.overlayKeyX ?? 4, y: opt.overlayKeyY ?? 70, node: <KeyboardPreview /> },
    opt.overlayMouse !== false && { id: 'Fare', label: 'Fare', x: opt.overlayMouseX ?? 26, y: opt.overlayMouseY ?? 66, node: <MousePreview model={opt.mouseOverlayModel} /> },
    opt.overlayPad !== false && { id: 'Pad', label: 'Gamepad', x: opt.overlayPadX ?? 74, y: opt.overlayPadY ?? 64, node: <PadPreview /> }
  ].filter(Boolean);

  const PRESETS = [
    { name: 'Sol Alt (Varsayılan)', key: [4, 70], mouse: [26, 66], pad: [74, 64] },
    { name: 'Sağ Alt', key: [52, 70], mouse: [74, 66], pad: [20, 70] },
    { name: 'Sol Üst', key: [4, 6], mouse: [26, 6], pad: [74, 6] },
    { name: 'Sağ Üst', key: [52, 6], mouse: [74, 6], pad: [20, 6] },
    { name: 'Ortalanmış', key: [25, 45], mouse: [50, 45], pad: [70, 45] },
  ];

  const startDrag = (id, event) => {
    const piece = event.currentTarget;
    const ox = event.clientX - piece.getBoundingClientRect().left;
    const oy = event.clientY - piece.getBoundingClientRect().top;
    const width = piece.offsetWidth;
    const height = piece.offsetHeight;
    const move = (ev) => {
      if (!frame.current) return;
      const box = frame.current.getBoundingClientRect();
      let left = ev.clientX - box.left - ox;
      let top = ev.clientY - box.top - oy;
      left = Math.max(0, Math.min(box.width - width, left));
      top = Math.max(0, Math.min(box.height - height, top));
      setOpt({
        [`overlay${id}X`]: Math.round((left / box.width) * 100),
        [`overlay${id}Y`]: Math.round((top / box.height) * 100)
      });
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  };

  return (
    <div className="py-4">
      {/* Hızlı Konum Şablonları */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span className="text-xs font-semibold text-slate-400">Hızlı Konum Şablonları:</span>
        {PRESETS.map((p) => (
          <button
            key={p.name}
            type="button"
            onClick={() => setOpt({
              overlayKeyX: p.key[0], overlayKeyY: p.key[1],
              overlayMouseX: p.mouse[0], overlayMouseY: p.mouse[1],
              overlayPadX: p.pad[0], overlayPadY: p.pad[1]
            })}
            className="rounded-lg border border-slate-700 bg-slate-850 hover:bg-indigo-600 hover:border-indigo-500 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition"
          >
            {p.name}
          </button>
        ))}
      </div>

      {/* Ekran Görünümü ve Sürükle-Bırak */}
      <div ref={frame} className="relative aspect-video overflow-hidden rounded-xl border border-slate-700 bg-[radial-gradient(circle_at_30%_20%,#26262b,#0b0b0d_70%)] shadow-inner">
        <div className="pointer-events-none absolute left-4 top-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Oyun / Video Ekranı</div>
        {pieces.map((piece) => (
          <div
            key={piece.id}
            onPointerDown={(event) => startDrag(piece.id, event)}
            style={{ left: `${piece.x}%`, top: `${piece.y}%` }}
            role="button"
            aria-label={`${piece.label} katmanı`}
            className="absolute cursor-grab touch-none active:cursor-grabbing group"
          >
            <div className="absolute -top-5 left-0 rounded bg-black/80 px-1.5 py-0.5 text-[9px] font-mono text-indigo-300 pointer-events-none whitespace-nowrap border border-indigo-500/30 shadow">
              {piece.label}: %{piece.x}, %{piece.y}
            </div>
            {piece.node}
          </div>
        ))}
      </div>

      <p className="mt-2 text-[11px] text-slate-400">
        Kutuları ekranda doğrudan sürükleyebilir veya aşağıdaki hassas koordinat kaydırıcılarını kullanabilirsiniz. Basılı tuşlar yüksek kontrastlı beyaz renkte yanar.
      </p>

      {/* Hassas Konum Ayarları (Klavye, Fare, Gamepad) */}
      <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Klavye Konumu */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 shadow">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">⌨️ Klavye Konumu</span>
            <span className="text-[11px] font-mono text-indigo-400">%{opt.overlayKeyX ?? 4}, %{opt.overlayKeyY ?? 70}</span>
          </div>
          <div className="space-y-2 text-xs">
            <div>
              <div className="flex justify-between text-slate-400 text-[10px] mb-1">
                <span>Yatay (X)</span>
                <span>%{opt.overlayKeyX ?? 4}</span>
              </div>
              <input
                type="range"
                min="0"
                max="95"
                value={opt.overlayKeyX ?? 4}
                onChange={(e) => setOpt({ overlayKeyX: Number(e.target.value) })}
                className="w-full accent-indigo-500 h-1.5 bg-slate-800 rounded-lg"
              />
            </div>
            <div>
              <div className="flex justify-between text-slate-400 text-[10px] mb-1">
                <span>Dikey (Y)</span>
                <span>%{opt.overlayKeyY ?? 70}</span>
              </div>
              <input
                type="range"
                min="0"
                max="95"
                value={opt.overlayKeyY ?? 70}
                onChange={(e) => setOpt({ overlayKeyY: Number(e.target.value) })}
                className="w-full accent-indigo-500 h-1.5 bg-slate-800 rounded-lg"
              />
            </div>
            <div className="flex gap-1 pt-1">
              <button type="button" onClick={() => setOpt({ overlayKeyX: 4, overlayKeyY: 70 })} className="flex-1 rounded bg-slate-800 py-1 text-[10px] text-slate-300 hover:bg-slate-700">Sol Alt</button>
              <button type="button" onClick={() => setOpt({ overlayKeyX: 52, overlayKeyY: 70 })} className="flex-1 rounded bg-slate-800 py-1 text-[10px] text-slate-300 hover:bg-slate-700">Sağ Alt</button>
              <button type="button" onClick={() => setOpt({ overlayKeyX: 4, overlayKeyY: 6 })} className="flex-1 rounded bg-slate-800 py-1 text-[10px] text-slate-300 hover:bg-slate-700">Sol Üst</button>
            </div>
          </div>
        </div>

        {/* Fare Konumu */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 shadow">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">🖱️ Fare Konumu</span>
            <span className="text-[11px] font-mono text-indigo-400">%{opt.overlayMouseX ?? 26}, %{opt.overlayMouseY ?? 66}</span>
          </div>
          <div className="space-y-2 text-xs">
            <div>
              <div className="flex justify-between text-slate-400 text-[10px] mb-1">
                <span>Yatay (X)</span>
                <span>%{opt.overlayMouseX ?? 26}</span>
              </div>
              <input
                type="range"
                min="0"
                max="95"
                value={opt.overlayMouseX ?? 26}
                onChange={(e) => setOpt({ overlayMouseX: Number(e.target.value) })}
                className="w-full accent-indigo-500 h-1.5 bg-slate-800 rounded-lg"
              />
            </div>
            <div>
              <div className="flex justify-between text-slate-400 text-[10px] mb-1">
                <span>Dikey (Y)</span>
                <span>%{opt.overlayMouseY ?? 66}</span>
              </div>
              <input
                type="range"
                min="0"
                max="95"
                value={opt.overlayMouseY ?? 66}
                onChange={(e) => setOpt({ overlayMouseY: Number(e.target.value) })}
                className="w-full accent-indigo-500 h-1.5 bg-slate-800 rounded-lg"
              />
            </div>
            <div className="flex gap-1 pt-1">
              <button type="button" onClick={() => setOpt({ overlayMouseX: 26, overlayMouseY: 66 })} className="flex-1 rounded bg-slate-800 py-1 text-[10px] text-slate-300 hover:bg-slate-700">Sol Alt</button>
              <button type="button" onClick={() => setOpt({ overlayMouseX: 74, overlayMouseY: 66 })} className="flex-1 rounded bg-slate-800 py-1 text-[10px] text-slate-300 hover:bg-slate-700">Sağ Alt</button>
              <button type="button" onClick={() => setOpt({ overlayMouseX: 26, overlayMouseY: 6 })} className="flex-1 rounded bg-slate-800 py-1 text-[10px] text-slate-300 hover:bg-slate-700">Sol Üst</button>
            </div>
          </div>
        </div>

        {/* Gamepad Konumu */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 shadow">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">🎮 Gamepad Konumu</span>
            <span className="text-[11px] font-mono text-indigo-400">%{opt.overlayPadX ?? 74}, %{opt.overlayPadY ?? 64}</span>
          </div>
          <div className="space-y-2 text-xs">
            <div>
              <div className="flex justify-between text-slate-400 text-[10px] mb-1">
                <span>Yatay (X)</span>
                <span>%{opt.overlayPadX ?? 74}</span>
              </div>
              <input
                type="range"
                min="0"
                max="95"
                value={opt.overlayPadX ?? 74}
                onChange={(e) => setOpt({ overlayPadX: Number(e.target.value) })}
                className="w-full accent-indigo-500 h-1.5 bg-slate-800 rounded-lg"
              />
            </div>
            <div>
              <div className="flex justify-between text-slate-400 text-[10px] mb-1">
                <span>Dikey (Y)</span>
                <span>%{opt.overlayPadY ?? 64}</span>
              </div>
              <input
                type="range"
                min="0"
                max="95"
                value={opt.overlayPadY ?? 64}
                onChange={(e) => setOpt({ overlayPadY: Number(e.target.value) })}
                className="w-full accent-indigo-500 h-1.5 bg-slate-800 rounded-lg"
              />
            </div>
            <div className="flex gap-1 pt-1">
              <button type="button" onClick={() => setOpt({ overlayPadX: 74, overlayPadY: 64 })} className="flex-1 rounded bg-slate-800 py-1 text-[10px] text-slate-300 hover:bg-slate-700">Sağ Alt</button>
              <button type="button" onClick={() => setOpt({ overlayPadX: 20, overlayPadY: 70 })} className="flex-1 rounded bg-slate-800 py-1 text-[10px] text-slate-300 hover:bg-slate-700">Sol Alt</button>
              <button type="button" onClick={() => setOpt({ overlayPadX: 74, overlayPadY: 6 })} className="flex-1 rounded bg-slate-800 py-1 text-[10px] text-slate-300 hover:bg-slate-700">Sağ Üst</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function KeyCap({ children, hot, width }) {
  const styleWidth = width || (children === 'Space' ? 74 : children === 'Shift' ? 36 : children === 'Ctrl' ? 30 : children === 'Caps' || children === 'Tab' ? 26 : 22);
  return (
    <div
      className={`flex items-center justify-center text-[9px] font-bold select-none transition-all shadow-sm ${
        hot
          ? 'border border-white bg-white text-zinc-950 font-black shadow-white/40 scale-95'
          : 'border border-zinc-700/80 bg-[#18181b] text-zinc-200'
      }`}
      style={{ width: styleWidth, height: 20, borderRadius: 3 }}
    >
      {children}
    </div>
  );
}

function KeyboardPreview() {
  const [activeKeys, setActiveKeys] = useState(() => new Set(['W', 'Space']));

  useEffect(() => {
    const onDown = (e) => {
      const k = e.key.toUpperCase();
      const code = e.code;
      setActiveKeys((prev) => {
        const next = new Set(prev);
        if (code === 'Space') next.add('Space');
        else if (code.startsWith('Shift')) next.add('Shift');
        else if (code.startsWith('Control')) next.add('Ctrl');
        else if (code === 'Tab') next.add('Tab');
        else if (code === 'CapsLock') next.add('Caps');
        else next.add(k);
        return next;
      });
    };
    const onUp = (e) => {
      const k = e.key.toUpperCase();
      const code = e.code;
      setActiveKeys((prev) => {
        const next = new Set(prev);
        if (code === 'Space') next.delete('Space');
        else if (code.startsWith('Shift')) next.delete('Shift');
        else if (code.startsWith('Control')) next.delete('Ctrl');
        else if (code === 'Tab') next.delete('Tab');
        else if (code === 'CapsLock') next.delete('Caps');
        else next.delete(k);
        return next;
      });
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  const isHot = (k) => activeKeys.has(k);

  return (
    <div className="flex flex-col gap-1 rounded-lg border border-zinc-800/90 bg-black/60 p-1.5 backdrop-blur-sm shadow-xl">
      <div className="flex gap-1 justify-between">
        {['1', '2', '3', '4', '5'].map((key) => (
          <KeyCap key={key} hot={isHot(key)}>{key}</KeyCap>
        ))}
      </div>
      <div className="flex gap-1 justify-between">
        <KeyCap hot={isHot('Tab')}>Tab</KeyCap>
        {['Q', 'W', 'E', 'R'].map((key) => (
          <KeyCap key={key} hot={isHot(key)}>{key}</KeyCap>
        ))}
      </div>
      <div className="flex gap-1 justify-between">
        <KeyCap hot={isHot('Caps')}>Caps</KeyCap>
        {['A', 'S', 'D', 'F'].map((key) => (
          <KeyCap key={key} hot={isHot(key)}>{key}</KeyCap>
        ))}
      </div>
      <div className="flex gap-1 justify-between">
        <KeyCap hot={isHot('Shift')}>Shift</KeyCap>
        <KeyCap hot={isHot('Ctrl')}>Ctrl</KeyCap>
        <KeyCap hot={isHot('Space')}>Space</KeyCap>
      </div>
    </div>
  );
}

function MousePreview({ model = 'x2_superstrike' }) {
  const [clicked, setClicked] = useState({ left: false, right: false, mid: false, m4: false, m5: false });

  const isLmb = clicked.left;
  const isRmb = clicked.right;
  const isMmb = clicked.mid;
  const isM4 = clicked.m4;
  const isM5 = clicked.m5;

  const handleMouseDown = (e) => {
    e.preventDefault();
    if (e.button === 0) setClicked((p) => ({ ...p, left: true }));
    else if (e.button === 2) setClicked((p) => ({ ...p, right: true }));
    else if (e.button === 1) setClicked((p) => ({ ...p, mid: true }));
  };

  const handleMouseUp = (e) => {
    if (e.button === 0) setClicked((p) => ({ ...p, left: false }));
    else if (e.button === 2) setClicked((p) => ({ ...p, right: false }));
    else if (e.button === 1) setClicked((p) => ({ ...p, mid: false }));
  };

  if (model === 'classic') {
    // Klasik NohBoard faresi: düz gövde, sol/sağ tuş ve tekerlek (kaplamadaki çizimle aynı).
    const key = (on) => ({ fill: on ? '#ffffff' : '#222228', stroke: on ? '#ffffff' : '#383842' });
    return (
      <div
        className="rounded-xl border border-zinc-800/80 bg-black/50 p-1 backdrop-blur-sm shadow-xl select-none"
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onContextMenu={(e) => e.preventDefault()}
      >
        <svg viewBox="0 0 100 172" width="64" height="114" aria-hidden="true">
          <rect x="16" y="8" width="68" height="156" rx="30" fill="#16161a" stroke="#32323c" strokeWidth="1.6" />
          <rect x="20" y="12" width="28" height="58" rx="6" strokeWidth="1.2" {...key(isLmb)} />
          <rect x="52" y="12" width="28" height="58" rx="6" strokeWidth="1.2" {...key(isRmb)} />
          <rect x="44" y="22" width="12" height="26" rx="5" strokeWidth="1.2" {...key(isMmb)} />
          <text x="34" y="44" fill={isLmb ? '#09090b' : '#a1a1aa'} fontSize="9" fontWeight="bold" textAnchor="middle">L</text>
          <text x="66" y="44" fill={isRmb ? '#09090b' : '#a1a1aa'} fontSize="9" fontWeight="bold" textAnchor="middle">R</text>
        </svg>
      </div>
    );
  }

  const shellPath = 'M 50,6 C 66,10 77,19 82,42 C 85,60 81,80 80,95 C 79,112 83,130 81,142 C 77,156 66,164 50,165 C 34,164 23,156 19,142 C 17,130 21,112 20,95 C 19,80 15,60 18,42 C 23,19 34,10 50,6 Z';

  return (
    <div
      className="rounded-xl border border-zinc-800/80 bg-black/50 p-1 backdrop-blur-sm shadow-xl select-none"
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg viewBox="0 0 100 172" width="64" height="114" aria-hidden="true" className="drop-shadow-md">
        {/* Outer Mouse Shell: Logitech PRO X2 Superstrike */}
        <path d={shellPath} fill="#16161a" stroke="#32323c" strokeWidth="1.6" />

        {/* Left Clicker (LMB) */}
        <path
          d="M 47,10 L 25,16 C 22,23 20,38 21,56 L 47,56 Z"
          fill={isLmb ? '#ffffff' : '#222228'}
          stroke={isLmb ? '#ffffff' : '#383842'}
          strokeWidth="1.2"
          className="cursor-pointer transition-colors"
          onClick={() => setClicked((p) => ({ ...p, left: !p.left }))}
        />
        <text
          x="34"
          y="38"
          fill={isLmb ? '#09090b' : '#a1a1aa'}
          fontSize="9"
          fontWeight="bold"
          textAnchor="middle"
          pointerEvents="none"
        >
          L
        </text>

        {/* Right Clicker (RMB) */}
        <path
          d="M 53,10 L 75,16 C 78,23 80,38 79,56 L 53,56 Z"
          fill={isRmb ? '#ffffff' : '#222228'}
          stroke={isRmb ? '#ffffff' : '#383842'}
          strokeWidth="1.2"
          className="cursor-pointer transition-colors"
          onClick={() => setClicked((p) => ({ ...p, right: !p.right }))}
        />
        <text
          x="66"
          y="38"
          fill={isRmb ? '#09090b' : '#a1a1aa'}
          fontSize="9"
          fontWeight="bold"
          textAnchor="middle"
          pointerEvents="none"
        >
          R
        </text>

        {/* Center Scroll Wheel (MMB) */}
        <rect
          x="46"
          y="18"
          width="8"
          height="28"
          rx="4"
          fill={isMmb ? '#ffffff' : '#2e2e38'}
          stroke={isMmb ? '#ffffff' : '#454554'}
          strokeWidth="1.2"
          className="cursor-pointer transition-colors"
          onClick={() => setClicked((p) => ({ ...p, mid: !p.mid }))}
        />
        {!isMmb && (
          <>
            <line x1="47" y1="24" x2="53" y2="24" stroke="#1c1c22" strokeWidth="1" />
            <line x1="47" y1="30" x2="53" y2="30" stroke="#1c1c22" strokeWidth="1" />
            <line x1="47" y1="36" x2="53" y2="36" stroke="#1c1c22" strokeWidth="1" />
          </>
        )}

        {/* Dual Thumb Side Buttons */}
        <rect
          x="12"
          y="64"
          width="6"
          height="18"
          rx="2"
          fill={isM5 ? '#ffffff' : '#26262e'}
          stroke={isM5 ? '#ffffff' : '#3f3f4c'}
          strokeWidth="1"
          className="cursor-pointer transition-colors"
          onClick={() => setClicked((p) => ({ ...p, m5: !p.m5 }))}
        />
        <rect
          x="13"
          y="86"
          width="6"
          height="18"
          rx="2"
          fill={isM4 ? '#ffffff' : '#26262e'}
          stroke={isM4 ? '#ffffff' : '#3f3f4c'}
          strokeWidth="1"
          className="cursor-pointer transition-colors"
          onClick={() => setClicked((p) => ({ ...p, m4: !p.m4 }))}
        />

        {/* Logitech PRO X2 Superstrike Palm Badge */}
        <text
          x="50"
          y="114"
          fill="#a1a1aa"
          fontSize="10"
          fontWeight="900"
          letterSpacing="1"
          textAnchor="middle"
          pointerEvents="none"
        >
          X2
        </text>
        <text
          x="50"
          y="126"
          fill="#52525b"
          fontSize="5.5"
          fontWeight="bold"
          letterSpacing="1"
          textAnchor="middle"
          pointerEvents="none"
        >
          SUPERSTRIKE
        </text>
        <circle cx="50" cy="140" r="2" fill="#2d2d38" pointerEvents="none" />
      </svg>
    </div>
  );
}

function PadPreview() {
  const [pad, setPad] = useState({
    connected: false,
    id: '',
    a: false,
    b: false,
    x: false,
    y: false,
    lb: false,
    rb: false,
    lt: false,
    rt: false,
    dpadUp: false,
    dpadDown: false,
    dpadLeft: false,
    dpadRight: false,
    ls: false,
    rs: false,
    back: false,
    start: false,
    lx: 0,
    ly: 0,
    rx: 0,
    ry: 0
  });

  const [clicked, setClicked] = useState({});

  useEffect(() => {
    let frameId;
    const poll = () => {
      const gps = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = gps[0] || gps[1] || gps[2] || gps[3];
      if (gp) {
        setPad({
          connected: true,
          id: gp.id,
          a: gp.buttons[0]?.pressed || false,
          b: gp.buttons[1]?.pressed || false,
          x: gp.buttons[2]?.pressed || false,
          y: gp.buttons[3]?.pressed || false,
          lb: gp.buttons[4]?.pressed || false,
          rb: gp.buttons[5]?.pressed || false,
          lt: (gp.buttons[6]?.value || 0) > 0.2,
          rt: (gp.buttons[7]?.value || 0) > 0.2,
          back: gp.buttons[8]?.pressed || false,
          start: gp.buttons[9]?.pressed || false,
          ls: gp.buttons[10]?.pressed || false,
          rs: gp.buttons[11]?.pressed || false,
          dpadUp: gp.buttons[12]?.pressed || false,
          dpadDown: gp.buttons[13]?.pressed || false,
          dpadLeft: gp.buttons[14]?.pressed || false,
          dpadRight: gp.buttons[15]?.pressed || false,
          lx: Math.abs(gp.axes[0] || 0) > 0.15 ? gp.axes[0] : 0,
          ly: Math.abs(gp.axes[1] || 0) > 0.15 ? gp.axes[1] : 0,
          rx: Math.abs(gp.axes[2] || 0) > 0.15 ? gp.axes[2] : 0,
          ry: Math.abs(gp.axes[3] || 0) > 0.15 ? gp.axes[3] : 0
        });
      }
      frameId = requestAnimationFrame(poll);
    };
    frameId = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(frameId);
  }, []);

  const isA = pad.a || clicked.a;
  const isB = pad.b || clicked.b;
  const isX = pad.x || clicked.x;
  const isY = pad.y || clicked.y;
  const isLB = pad.lb || clicked.lb;
  const isRB = pad.rb || clicked.rb;
  const isLT = pad.lt || clicked.lt;
  const isRT = pad.rt || clicked.rt;
  const isUp = pad.dpadUp || clicked.up;
  const isDown = pad.dpadDown || clicked.down;
  const isLeft = pad.dpadLeft || clicked.left;
  const isRight = pad.dpadRight || clicked.right;
  const isLS = pad.ls || clicked.ls;
  const isRS = pad.rs || clicked.rs;

  const toggle = (k) => setClicked((prev) => ({ ...prev, [k]: !prev[k] }));

  // Xbox controller chassis path
  const chassisPath = 'M 32,20 C 50,18 64,24 80,26 C 96,24 110,18 128,20 C 146,22 156,38 156,60 C 156,80 142,102 130,104 C 118,106 110,90 104,80 C 96,77 88,76 80,76 C 72,76 64,77 56,80 C 50,90 42,106 30,104 C 18,102 4,80 4,60 C 4,38 14,22 32,20 Z';

  return (
    <div className="rounded-xl border border-zinc-800/80 bg-black/60 p-1.5 backdrop-blur-sm shadow-xl select-none">
      <div className="relative">
        <svg viewBox="0 0 160 108" width="138" height="94" aria-hidden="true" className="drop-shadow-md">
          {/* Main Controller Chassis */}
          <path d={chassisPath} fill="#141418" stroke="#32323c" strokeWidth="1.8" />

          {/* Triggers LT & RT */}
          <rect
            x="24"
            y="7"
            width="24"
            height="9"
            rx="3"
            fill={isLT ? '#ffffff' : '#27272e'}
            stroke={isLT ? '#ffffff' : '#3f3f4c'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('lt')}
          />
          <text x="36" y="14" fill={isLT ? '#000' : '#888'} fontSize="6" fontWeight="bold" textAnchor="middle" pointerEvents="none">LT</text>

          <rect
            x="112"
            y="7"
            width="24"
            height="9"
            rx="3"
            fill={isRT ? '#ffffff' : '#27272e'}
            stroke={isRT ? '#ffffff' : '#3f3f4c'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('rt')}
          />
          <text x="124" y="14" fill={isRT ? '#000' : '#888'} fontSize="6" fontWeight="bold" textAnchor="middle" pointerEvents="none">RT</text>

          {/* Bumpers LB & RB */}
          <rect
            x="20"
            y="17"
            width="32"
            height="9"
            rx="3"
            fill={isLB ? '#ffffff' : '#222228'}
            stroke={isLB ? '#ffffff' : '#383844'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('lb')}
          />
          <text x="36" y="24" fill={isLB ? '#000' : '#aaa'} fontSize="6.5" fontWeight="bold" textAnchor="middle" pointerEvents="none">LB</text>

          <rect
            x="108"
            y="17"
            width="32"
            height="9"
            rx="3"
            fill={isRB ? '#ffffff' : '#222228'}
            stroke={isRB ? '#ffffff' : '#383844'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('rb')}
          />
          <text x="124" y="24" fill={isRB ? '#000' : '#aaa'} fontSize="6.5" fontWeight="bold" textAnchor="middle" pointerEvents="none">RB</text>

          {/* Left Analog Stick (LS) */}
          <circle cx="38" cy="46" r="14" fill="#1e1e24" stroke="#363640" strokeWidth="1.2" />
          <circle
            cx={38 + pad.lx * 6}
            cy={46 + pad.ly * 6}
            r="8"
            fill={isLS ? '#ffffff' : '#3c3c46'}
            stroke={isLS ? '#ffffff' : '#525260'}
            strokeWidth="1.2"
            className="cursor-pointer transition-transform"
            onClick={() => toggle('ls')}
          />

          {/* Right Analog Stick (RS) */}
          <circle cx="98" cy="68" r="14" fill="#1e1e24" stroke="#363640" strokeWidth="1.2" />
          <circle
            cx={98 + pad.rx * 6}
            cy={68 + pad.ry * 6}
            r="8"
            fill={isRS ? '#ffffff' : '#3c3c46'}
            stroke={isRS ? '#ffffff' : '#525260'}
            strokeWidth="1.2"
            className="cursor-pointer transition-transform"
            onClick={() => toggle('rs')}
          />

          {/* D-Pad Cross */}
          <g className="cursor-pointer">
            <rect x="52" y="62" width="8" height="8" rx="1.5" fill={isUp ? '#ffffff' : '#22222a'} stroke={isUp ? '#ffffff' : '#383844'} strokeWidth="1" onClick={() => toggle('up')} />
            <rect x="52" y="78" width="8" height="8" rx="1.5" fill={isDown ? '#ffffff' : '#22222a'} stroke={isDown ? '#ffffff' : '#383844'} strokeWidth="1" onClick={() => toggle('down')} />
            <rect x="44" y="70" width="8" height="8" rx="1.5" fill={isLeft ? '#ffffff' : '#22222a'} stroke={isLeft ? '#ffffff' : '#383844'} strokeWidth="1" onClick={() => toggle('left')} />
            <rect x="60" y="70" width="8" height="8" rx="1.5" fill={isRight ? '#ffffff' : '#22222a'} stroke={isRight ? '#ffffff' : '#383844'} strokeWidth="1" onClick={() => toggle('right')} />
            <rect x="52" y="70" width="8" height="8" fill="#1e1e24" />
          </g>

          {/* Center Xbox Guide Button */}
          <circle cx="80" cy="38" r="8" fill="#202028" stroke="#42424e" strokeWidth="1.2" />
          <text x="80" y="41" fill="#fff" fontSize="7" fontWeight="bold" textAnchor="middle" pointerEvents="none">X</text>

          {/* View and Menu pills */}
          <rect x="66" y="42" width="6" height="4" rx="1.5" fill="#2a2a34" />
          <rect x="88" y="42" width="6" height="4" rx="1.5" fill="#2a2a34" />

          {/* ABXY Colored Face Buttons */}
          {/* Y (Yellow) */}
          <circle
            cx="126"
            cy="36"
            r="6"
            fill={isY ? '#ffffff' : '#eab308'}
            stroke={isY ? '#ffffff' : '#ca8a04'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('y')}
          />
          <text x="126" y="38.5" fill={isY ? '#000' : '#111'} fontSize="6.5" fontWeight="900" textAnchor="middle" pointerEvents="none">Y</text>

          {/* X (Blue) */}
          <circle
            cx="114"
            cy="48"
            r="6"
            fill={isX ? '#ffffff' : '#3b82f6'}
            stroke={isX ? '#ffffff' : '#2563eb'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('x')}
          />
          <text x="114" y="50.5" fill={isX ? '#000' : '#111'} fontSize="6.5" fontWeight="900" textAnchor="middle" pointerEvents="none">X</text>

          {/* B (Red) */}
          <circle
            cx="138"
            cy="48"
            r="6"
            fill={isB ? '#ffffff' : '#ef4444'}
            stroke={isB ? '#ffffff' : '#dc2626'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('b')}
          />
          <text x="138" y="50.5" fill={isB ? '#000' : '#111'} fontSize="6.5" fontWeight="900" textAnchor="middle" pointerEvents="none">B</text>

          {/* A (Green) */}
          <circle
            cx="126"
            cy="60"
            r="6"
            fill={isA ? '#ffffff' : '#22c55e'}
            stroke={isA ? '#ffffff' : '#16a34a'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('a')}
          />
          <text x="126" y="62.5" fill={isA ? '#000' : '#111'} fontSize="6.5" fontWeight="900" textAnchor="middle" pointerEvents="none">A</text>
        </svg>

        {pad.connected && (
          <div className="absolute top-1 right-1 flex items-center gap-1 rounded-full bg-emerald-950/80 border border-emerald-500/40 px-1.5 py-0.5 text-[8px] font-bold text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Gamepad Aktif
          </div>
        )}
      </div>
    </div>
  );
}

/** Gerçek yetki durumu: süreç yükseltilmiş mi? */
function AdminBadge() {
  const [elevated, setElevated] = useState(null);
  useEffect(() => {
    call('is_elevated').then(setElevated).catch(() => setElevated(null));
  }, []);
  if (elevated === null) return null;
  const tone = elevated
    ? 'bg-emerald-950/80 border-emerald-500/30 text-emerald-400'
    : 'bg-slate-800/80 border-slate-600/40 text-slate-300';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${tone}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${elevated ? 'bg-emerald-400' : 'bg-slate-400'}`} />
      {elevated ? 'Yönetici olarak çalışıyor' : 'Normal yetkiyle çalışıyor'}
    </span>
  );
}

function PageTitle({ title, text }) {
  return (
    <div className="border-b border-slate-800 py-5">
      <h1 className="text-xl font-bold text-white">{title}</h1>
      <p className="mt-1 text-sm text-slate-400">{text}</p>
    </div>
  );
}
