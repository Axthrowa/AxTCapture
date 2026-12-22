import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Save, Search, Settings as SettingsIcon } from 'lucide-react';
import { RowFilter } from '../components/ui';
import { useHold } from '../lib/useHold';
import { ADVANCED_SECTIONS, NAV, SECTION_LABEL, hiddenIn, isAdvanced, searchSettings } from '../lib/settingsIndex';
import BasicPanel from './settings/BasicPanel';
import HotkeysPanel from './settings/HotkeysPanel';
import RecorderPanel from './settings/RecorderPanel';
import QualityPanel from './settings/QualityPanel';
import AudioPanel from './settings/AudioPanel';
import OverlaysPanel from './settings/OverlaysPanel';
import AutoClipSection from './settings/AutoClipSection';
import StoragePage from './settings/StoragePage';
import WindowsPanel from './settings/WindowsPanel';
import AdvancedPanel from './settings/AdvancedPanel';
import { NotifyPanel, OverlayPanel, PeoplePanel, ScreenPanel, SoundsPanel } from './settings/SmallPanels';
import { GameProfilesPanel, WebcamPanel } from './settings/RecorderExtras';
import SharePanel from './settings/SharePanel';
import AppearancePanel from './settings/AppearancePanel';
import AboutPanel from './settings/AboutPanel';
import { PageTitle } from './settings/common';

const titled = (Panel, title, text) => (props) => (
  <>
    <PageTitle title={title} text={text} />
    <Panel {...props} />
  </>
);

const PANELS = {
  basic: BasicPanel,
  hotkeys: HotkeysPanel,
  recorder: RecorderPanel,
  quality: QualityPanel,
  audio: AudioPanel,
  webcam: titled(WebcamPanel, 'Kamera', 'Kamerayı kayda bindir ya da ayrı iz olarak sakla. Kamera açılamazsa kayıt kamerasız devam eder.'),
  overlays: OverlaysPanel,
  screen: ScreenPanel,
  custom: titled(GameProfilesPanel, 'Oyun Ayarları', 'Her oyun için kayıt modu, klip süresi, kalite, ses kaynakları ve otomatik klip olaylarını ayrı ayarla. Boş bırakılanlar genel ayarı kullanır.'),
  autoclip: AutoClipSection,
  people: PeoplePanel,
  storage: StoragePage,
  appearance: titled(AppearancePanel, 'Görünüm', 'Arayüzün boyutu. Her yerde Ctrl + / Ctrl − / Ctrl 0 ile de değiştirebilirsin.'),
  share: titled(SharePanel, 'Paylaşım', 'Panoya kopyalama, Discord ve kendi depolamana yüklenen paylaşım bağlantıları.'),
  sounds: SoundsPanel,
  overlay: OverlayPanel,
  notify: NotifyPanel,
  windows: WindowsPanel,
  advanced: AdvancedPanel,
  about: titled(AboutPanel, 'Hakkında', 'Sürüm, sistem testleri ve lisanslar.'),
};

const VIEW_KEY = 'axt.settingsAdvanced';
const readView = () => { try { return localStorage.getItem(VIEW_KEY) === '1'; } catch { return false; } };

export default function SettingsView({ config, onSaveConfig, onFreeUp }) {
  const [section, setSection] = useState('basic');
  const [advanced, setAdvanced] = useState(readView);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState(null); // aramadan seçilen ayar
  const page = useRef(null);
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
      autoTagFriends: true,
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

  const opt = formData.clipOptions;
  const setOpt = (patch) => setFormData((prev) => ({ ...prev, clipOptions: { ...prev.clipOptions, ...patch } }));

  const setVideo = (patch) => setFormData((prev) => ({
    ...prev,
    video: { ...prev.video, ...patch },
    session: { ...prev.session, ...patch },
  }));
  const applyPreset = (preset) => {
    setOpt({ qualityPreset: preset.id });
    if (preset.resolution) setVideo({ resolution: preset.resolution, fps: preset.fps, bitrate: `${preset.mbps}M`, cq: preset.cq });
  };
  const bufferSeconds = Number(formData.buffer.durationSeconds || 60);

  // Otomatik kaydetme: değişiklikten 0,7 sn sonra sessizce kaydedilir; sayfadan çıkarken bekleyen değişiklik yazılır.
  const [saveState, setSaveState] = useState('saved'); // saved | dirty | saving
  useHold(saveState !== 'saved');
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

  const chooseView = (on) => {
    setAdvanced(on);
    try { localStorage.setItem(VIEW_KEY, on ? '1' : '0'); } catch { /* depolama yok */ }
  };
  const go = (id) => {
    setTarget(null);
    setQuery('');
    setSection(id);
  };
  const openSetting = (setting) => {
    setQuery('');
    setSection(setting.section);
    setTarget(setting);
  };
  const results = useMemo(() => searchSettings(query), [query]);
  const searching = !!query.trim();

  // Basit görünümde gelişmiş satırlar saklanır; aramadan seçilen satır yine de görünür.
  const hide = (title) => !advanced && isAdvanced(section, title) && target?.title !== title;
  const hidden = advanced ? 0 : hiddenIn(section) - (target && isAdvanced(section, target.title) ? 1 : 0);

  // Aramadan seçilen ayara kaydır, kısa süre vurgula.
  useEffect(() => {
    if (!target) return undefined;
    const label = [...page.current.querySelectorAll('div')].find((el) => !el.childElementCount && el.textContent.trim() === target.title);
    if (!label) {
      page.current.scrollIntoView({ block: 'start' });
      return undefined;
    }
    const row = label.closest('[data-row]') || label.parentElement;
    row.scrollIntoView({ block: 'center' });
    row.querySelector('button, input, select')?.focus({ preventScroll: true });
    row.classList.add('bg-brand-500/10');
    const timer = setTimeout(() => row.classList.remove('bg-brand-500/10'), 1600);
    return () => {
      clearTimeout(timer);
      row.classList.remove('bg-brand-500/10');
    };
  }, [target]);

  const Panel = PANELS[section];

  return (
    <div className="mx-auto flex max-w-7xl gap-6 p-8">
      <aside className="w-60 shrink-0">
        <div className="mb-4 flex items-center gap-2 text-white">
          <SettingsIcon className="h-5 w-5 text-brand-400" />
          <span className="text-lg font-bold">Ayarlar</span>
        </div>
        <div className="relative mb-3">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-gray-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQuery('');
              if (e.key === 'Enter' && results[0]) openSetting(results[0]);
            }}
            placeholder="Ayarlarda ara"
            aria-label="Ayarlarda ara"
            className="w-full rounded-lg border border-gray-700 bg-gray-950 py-2 pl-8 pr-3 text-xs text-white outline-none focus:border-brand-400/60"
          />
        </div>
        <div role="group" aria-label="Görünüm" className="mb-4 flex rounded-lg bg-gray-950 p-1 ring-1 ring-gray-800">
          {[[false, 'Basit'], [true, 'Gelişmiş']].map(([on, label]) => (
            <button key={label} aria-pressed={advanced === on} onClick={() => chooseView(on)} className={`flex-1 rounded-md px-2 py-1.5 text-xs font-semibold ${advanced === on ? 'bg-gray-800 text-white' : 'text-gray-400 hover:text-white'}`}>
              {label}
            </button>
          ))}
        </div>
        {NAV.map(([group, items]) => (
          <div key={group} className="mb-4">
            {group && <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-gray-500">{group}</div>}
            {items.filter(([id]) => advanced || id === section || !ADVANCED_SECTIONS.includes(id)).map(([id, label]) => (
              <button
                key={id}
                onClick={() => go(id)}
                className={`mb-1 w-full rounded-lg px-3 py-2 text-left text-xs font-semibold ${section === id && !searching ? 'bg-brand-600 text-on-brand' : 'text-gray-300 hover:bg-gray-800'}`}
              >
                {label}
              </button>
            ))}
          </div>
        ))}
        <button onClick={save} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-3 py-2 text-xs font-bold text-on-brand">
          <Save className="h-4 w-4" />
          {saveState === 'saving' ? 'Kaydediliyor…' : saveState === 'dirty' ? 'Kaydet' : 'Kaydedildi ✓'}
        </button>
      </aside>

      <section ref={page} className="min-w-0 flex-1 rounded-2xl border border-gray-800 bg-gray-900/70 px-6">
        {searching ? (
          <>
            <PageTitle title="Arama sonuçları" text={results.length ? `${results.length} ayar bulundu.` : 'Bu aramayla eşleşen ayar yok.'} />
            {results.map((s) => (
              <button key={`${s.section}/${s.title}`} onClick={() => openSetting(s)} className="flex w-full items-center justify-between gap-6 border-b border-gray-800 px-2 py-3 text-left hover:bg-gray-800/60">
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-white">{s.title}</span>
                  {s.when && <span className="mt-0.5 block text-[11px] text-gray-400">Yalnızca {s.when} görünür.</span>}
                </span>
                <span className="shrink-0 text-xs text-gray-400">{SECTION_LABEL[s.section]}</span>
              </button>
            ))}
          </>
        ) : (
          <RowFilter.Provider value={hide}>
            <Panel
              key={section}
              opt={opt}
              setOpt={setOpt}
              formData={formData}
              setFormData={setFormData}
              setVideo={setVideo}
              applyPreset={applyPreset}
              bufferSeconds={bufferSeconds}
              onFreeUp={onFreeUp}
            />
            {hidden > 0 && (
              <p className="flex items-center justify-between gap-6 py-4 text-xs text-gray-400">
                Bu sayfada {hidden} gelişmiş ayar gizli.
                <button onClick={() => chooseView(true)} className="font-semibold text-brand-300 hover:text-brand-200">Gelişmiş görünüme geç</button>
              </p>
            )}
          </RowFilter.Provider>
        )}
      </section>
    </div>
  );
}
