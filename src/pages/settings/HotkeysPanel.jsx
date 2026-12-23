import React, { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { call } from '../../lib/desktop';
import { Row, Toggle, Choice } from '../../components/ui';
import { ClipHotkeyRow, HOTKEYS, HOTKEY_OPTIONS, HOTKEY_OR_OFF, PageTitle } from './common';

const CLIP_LENGTHS = [15, 30, 60, 120, 300];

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
            className="w-32 rounded-lg border border-gray-700 bg-gray-950 px-2 py-1.5 text-xs text-white"
            title="Komut"
          />
          <Toggle checked={!!opt.voiceCommand} disabled={whisper && !whisper.available} onChange={(voiceCommand) => setOpt({ voiceCommand })} />
        </div>
        {whisper?.blocked && <p className="max-w-[240px] text-right text-[11px] text-gray-400">{whisper.blocked}</p>}
        {whisper && !whisper.available && !whisper.blocked && (
          <button onClick={install} disabled={!!busy} className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-bold text-on-brand disabled:opacity-50">
            Whisper'ı kur
          </button>
        )}
        {busy && <p className="max-w-[240px] text-right text-[11px] text-gray-400">{busy}</p>}
      </div>
    </Row>
  );
}

export default function HotkeysPanel({ opt, setOpt, bufferSeconds }) {
  const clipHotkeys = Array.isArray(opt.clipHotkeys) ? opt.clipHotkeys : [];
  const setClipHotkey = (index, patch) => setOpt({ clipHotkeys: clipHotkeys.map((h, i) => (i === index ? { ...h, ...patch } : h)) });
  return (
    <>
      <PageTitle title="Kısayollar" text="Klip, kayıt, ekran görüntüsü, yer imi ve sesli klip kısayollarını ayarla." />
      <ClipHotkeyRow opt={opt} setOpt={setOpt} />
      <Row title="Ekran görüntüsü kısayolu">
        <Choice value={opt.shotHotkey} onChange={(shotHotkey) => setOpt({ shotHotkey })} options={HOTKEY_OPTIONS} />
      </Row>
      <Row title="Uzun kayıt kısayolu" text="Uzun kaydı başlatır ya da durdurur.">
        <Choice value={opt.sessionHotkey} onChange={(sessionHotkey) => setOpt({ sessionHotkey })} options={HOTKEY_OPTIONS} />
      </Row>
      <Row title="Yer imi kısayolu">
        <Choice value={opt.markHotkey} onChange={(markHotkey) => setOpt({ markHotkey })} options={HOTKEY_OPTIONS} />
      </Row>
      <Row title="Klip süresi kısayolları" text="Her kısayol farklı uzunlukta klip kaydeder (ör. Alt+F8 → 2 dk). Süre tampondan uzunsa tampon süresi kadar kaydedilir.">
        <div className="flex flex-col items-end gap-2">
          {clipHotkeys.map((entry, index) => (
            <div key={index} className="flex items-center gap-2">
              <Choice value={entry.hotkey} onChange={(hotkey) => setClipHotkey(index, { hotkey })} options={HOTKEY_OPTIONS} />
              <Choice
                value={CLIP_LENGTHS.includes(Number(entry.seconds)) ? String(entry.seconds) : 'custom'}
                onChange={(value) => setClipHotkey(index, { seconds: value === 'custom' ? Number(entry.seconds) || 45 : Number(value) })}
                options={[...CLIP_LENGTHS.map((v) => ({ value: v, label: v < 60 ? `${v} sn` : `${v / 60} dk` })), { value: 'custom', label: 'Özel' }]}
              />
              {!CLIP_LENGTHS.includes(Number(entry.seconds)) && (
                <input aria-label="Süre (saniye)" type="number" min="5" max="1200" value={entry.seconds} onChange={(e) => setClipHotkey(index, { seconds: Number(e.target.value) })} className="w-20 rounded-lg border border-gray-700 bg-gray-950 px-2 py-2 text-xs text-white" />
              )}
              {Number(entry.seconds) > bufferSeconds && <span className="text-[10px] text-amber-400">tampon {bufferSeconds} sn</span>}
              <button aria-label="Kısayolu kaldır" onClick={() => setOpt({ clipHotkeys: clipHotkeys.filter((_, i) => i !== index) })} className="p-1.5 rounded-lg text-gray-400 hover:text-red-400 hover:bg-gray-800"><X className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          <button
            onClick={() => setOpt({ clipHotkeys: [...clipHotkeys, { hotkey: HOTKEYS.find((k) => ![opt.clipHotkey, opt.shotHotkey, opt.sessionHotkey, opt.markHotkey, ...clipHotkeys.map((h) => h.hotkey)].includes(k)) || 'Alt+F8', seconds: 60 }] })}
            className="flex items-center gap-1.5 rounded-lg bg-gray-800 px-3 py-2 text-xs font-semibold text-white hover:bg-gray-700"
          >
            <Plus className="w-3.5 h-3.5" /> Kısayol ekle
          </button>
        </div>
      </Row>
      <Row title="Oyun değiştirme kısayolu" text="Birden fazla oyun açıkken kaydedilen oyunu sıradakine geçirir. Elle seçilen oyun, penceresi kapanana kadar otomatik değişmez.">
        <Choice value={opt.gameSwitchHotkey || ''} onChange={(gameSwitchHotkey) => setOpt({ gameSwitchHotkey })} options={HOTKEY_OR_OFF} />
      </Row>
      <Row title="Tek tuşla link" text="Klip alır, buluta yükler ve linki panoya kopyalar. Paylaşım ayarlarında bir yükleme hedefi seçili olmalı.">
        <Choice value={opt.linkHotkey ?? 'Ctrl+F8'} onChange={(linkHotkey) => setOpt({ linkHotkey })} options={HOTKEY_OR_OFF} />
      </Row>
      <VoiceCommandRow opt={opt} setOpt={setOpt} />
      <Row title="Sesle tetiklenen klip" text="Mikrofonda ani yüksek ses ya da bağırma olunca otomatik klip kaydeder.">
        <div className="flex items-center gap-3">
          <Toggle checked={!!opt.voiceClipping} onChange={(voiceClipping) => setOpt({ voiceClipping })} />
          {opt.voiceClipping && (
            <div className="flex items-center gap-2 text-xs text-gray-300">
              <span className="text-[11px] text-gray-400">Eşik:</span>
              <input aria-label="Ses eşiği"
                type="range"
                min="50"
                max="95"
                value={opt.voiceThreshold || 80}
                onChange={(e) => setOpt({ voiceThreshold: Number(e.target.value) })}
                className="w-20 accent-brand-500 h-1.5 bg-gray-800 rounded-lg"
              />
              <span className="font-mono text-[11px] text-brand-400">%{opt.voiceThreshold || 80}</span>
            </div>
          )}
        </div>
      </Row>
    </>
  );
}
