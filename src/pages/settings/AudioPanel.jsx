import React from 'react';
import { Row, Toggle } from '../../components/ui';
import { MicPanel } from './MedalExtras';
import { AudioMixPanel } from './RecorderExtras';
import { MicRow, PageTitle } from './common';

export default function AudioPanel({ opt, setOpt }) {
  return (
    <>
      <PageTitle title="Ses" text="Seçilen kaynaklar ayrı ses izi olarak kayda yazılır. Oyun ve Discord kendi işlemlerinin sesidir. Masaüstü, hoparlördeki diğer sestir." />
      <Row title="Oyun sesi" text="Yalnızca açık olan oyunun sesi."><Toggle checked={opt.audioGame !== false} onChange={(audioGame) => setOpt({ audioGame })} /></Row>
      <Row title="Masaüstü sesi" text="Oyun işlemi dışında hoparlörden gelen masaüstü sesi."><Toggle checked={opt.audioDesktop} onChange={(audioDesktop) => setOpt({ audioDesktop })} /></Row>
      <Row title="Discord" text="Discord.exe sesi ayrı iz olarak."><Toggle checked={opt.audioDiscord} onChange={(audioDiscord) => setOpt({ audioDiscord })} /></Row>
      <MicRow opt={opt} setOpt={setOpt} />
      <Row title="Ayrı ses izleri" text="Her kaynak videoda ayrı ses izi olur. Kapalıysa seçilenler tek izde karışır."><Toggle checked={opt.audioSeparate !== false} onChange={(audioSeparate) => setOpt({ audioSeparate })} /></Row>
      {opt.audioMic && <MicPanel opt={opt} setOpt={setOpt} />}
      <Row title="Mikrofon testi" text="İki saniye kaydeder ve geri çalar."><button onClick={() => fetch('/api/mic-test', { method: 'POST' })} className="rounded-lg bg-gray-800 px-3 py-2 text-xs text-white">Testi başlat</button></Row>
      <Row title="Gürültü bastırma" text="Mikrofon izindeki hışırtıyı ve konuşma aralarındaki oda gürültüsünü bastırır."><Toggle checked={opt.noiseSuppression} onChange={(noiseSuppression) => setOpt({ noiseSuppression })} /></Row>
      <Row title="Bas-konuş" text="Mikrofon yalnızca bu tuş basılıyken kayda girer.">
        <div className="flex items-center gap-2">
          <Toggle checked={opt.pushToTalk} onChange={(pushToTalk) => setOpt({ pushToTalk })} />
          <input value={opt.pttHotkey || 'V'} onChange={(e) => setOpt({ pttHotkey: e.target.value.toUpperCase().slice(0, 6) })} className="w-16 rounded-lg border border-gray-700 bg-gray-950 px-2 py-2 text-xs text-white" />
        </div>
      </Row>
      <Row title="Tek kanal (mono) mikrofon" text="Mikrofon sesi tek kulaktan geliyorsa (XLR / ses kartı tek kanal) iki kulağa da verir."><Toggle checked={opt.monoMic} onChange={(monoMic) => setOpt({ monoMic })} /></Row>
      <AudioMixPanel opt={opt} setOpt={setOpt} />
    </>
  );
}
