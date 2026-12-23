// Birden çok ayar sayfasında kullanılan sabitler ve satırlar ("Sık kullanılanlar" da bunları gösterir).
import React, { useEffect, useState } from 'react';
import { Row, Toggle, Choice } from '../../components/ui';

export const HOTKEYS = [
  'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
  'Alt+F8', 'Alt+F9', 'Alt+F10', 'Alt+F12',
  'Ctrl+F8', 'Ctrl+F9', 'Ctrl+F10',
  'Shift+F8', 'Shift+F9', 'Shift+F10',
  'Alt+C', 'Alt+X', 'Alt+Z', 'Alt+S', 'Alt+B',
];
export const HOTKEY_OPTIONS = HOTKEYS.map((key) => ({ value: key, label: key }));
export const HOTKEY_OR_OFF = [{ value: '', label: 'Kapalı' }, ...HOTKEY_OPTIONS];

const CLIP_CHOICES = [15, 30, 45, 60, 120, 180, 300, 600];
export const spanLabel = (seconds) => (seconds < 60 ? `${seconds} sn` : seconds % 60 === 0 ? `${seconds / 60} dk` : `${Math.floor(seconds / 60)} dk ${seconds % 60} sn`);

export function PageTitle({ title, text }) {
  return (
    <div className="border-b border-gray-800 py-5">
      <h1 className="text-xl font-bold text-white">{title}</h1>
      <p className="mt-1 text-sm text-gray-400">{text}</p>
    </div>
  );
}

export function ClipHotkeyRow({ opt, setOpt }) {
  return (
    <Row title="Klip kısayolu" text="Son anı kaydeder.">
      <Choice value={opt.clipHotkey} onChange={(clipHotkey) => setOpt({ clipHotkey })} options={HOTKEY_OPTIONS} />
    </Row>
  );
}

export function ClipLengthRow({ opt, setOpt, bufferSeconds }) {
  return (
    <Row title="Klip süresi" text={Number(opt.clipSeconds) > bufferSeconds ? `Bu süre tampondan uzun. Tampon şu an ${spanLabel(bufferSeconds)}; klip en fazla o kadar olur.` : 'Kısayolla alınan klibin uzunluğu. Tampondan uzun olamaz.'}>
      <Choice value={String(opt.clipSeconds)} onChange={(value) => setOpt({ clipSeconds: Number(value) })} options={CLIP_CHOICES.map((value) => ({ value, label: spanLabel(value) }))} />
    </Row>
  );
}

export function MonitorRow() {
  const [monitors, setMonitors] = useState([]);
  const [selected, setSelected] = useState('');
  useEffect(() => {
    fetch('/api/monitors').then((res) => res.json()).then((data) => {
      setMonitors(data.monitors || []);
      setSelected(data.selectedId || '');
    }).catch(() => {});
  }, []);
  return (
    <Row title="Monitör seçimi">
      <Choice
        value={selected}
        onChange={(monitorId) => {
          setSelected(monitorId);
          fetch('/api/monitors/select', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ monitorId }) });
        }}
        options={monitors.map((item) => ({ value: item.id, label: item.name || `Monitör ${item.index + 1}` }))}
      />
    </Row>
  );
}

export function GameAudioRow({ opt, setOpt }) {
  return (
    <Row title="Oyun sesi" text="Yalnızca açık olan oyunun sesi."><Toggle checked={opt.audioGame !== false} onChange={(audioGame) => setOpt({ audioGame })} /></Row>
  );
}

export function MicRow({ opt, setOpt }) {
  return (
    <Row title="Mikrofon" text="Açılınca cihaz seçimi ve giriş seviyesi aşağıda görünür."><Toggle checked={opt.audioMic} onChange={(audioMic) => setOpt({ audioMic })} /></Row>
  );
}

export function NotifyRow({ opt, setOpt }) {
  return (
    <Row title="Masaüstü bildirimleri" text="Klip kaydedilince oyunun üstünde kısa bildirim ve bildirim sesi. Kapatırsan ikisi de olmaz (hata bildirimleri yine görünür)."><Toggle checked={opt.notifyClips !== false} onChange={(notifyClips) => setOpt({ notifyClips })} /></Row>
  );
}

export function StartupRow({ opt, setOpt }) {
  return (
    <Row title="Otomatik başlatma" text="Bilgisayar açılınca başlar."><Toggle checked={opt.launchOnStartup} onChange={(launchOnStartup) => setOpt({ launchOnStartup })} /></Row>
  );
}

export function FolderRow({ opt, setOpt }) {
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

  return (
    <Row title="Kayıt klasörü" text="Kliplerin, uzun kayıtların ve ekran görüntülerinin saklanacağı ana dizin.">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={opt.outputDir || ''}
          onChange={(e) => setOpt({ outputDir: e.target.value })}
          placeholder="Varsayılan klasör (Videolar/AxTCapture)"
          className="w-72 rounded-lg border border-gray-700 bg-gray-950 px-3 py-2 text-xs text-white font-mono"
        />
        <button
          type="button"
          onClick={handlePickFolder}
          className="rounded-lg bg-brand-600 hover:bg-brand-500 px-3 py-2 text-xs font-semibold text-on-brand transition shadow-sm"
        >
          Gözat...
        </button>
        <button
          type="button"
          onClick={handleOpenFolder}
          className="rounded-lg bg-gray-800 hover:bg-gray-700 px-3 py-2 text-xs font-semibold text-gray-200 transition shadow-sm"
        >
          Klasörü Aç
        </button>
      </div>
    </Row>
  );
}
