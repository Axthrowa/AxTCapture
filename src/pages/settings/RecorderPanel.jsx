import React, { useState } from 'react';
import { Row, Toggle, Choice } from '../../components/ui';
import { CustomGamesRows } from './MedalExtras';
import { ClipLengthRow, PageTitle, spanLabel } from './common';

const BUFFER_CHOICES = [30, 45, 60, 90, 120, 180, 300, 600, 900, 1200];

export default function RecorderPanel({ opt, setOpt, formData, setFormData, bufferSeconds }) {
  const [gameProcess, setGameProcess] = useState('');
  const [gameName, setGameName] = useState('');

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
    <>
      <PageTitle title="Kayıt ayarları" text="Oyununun nasıl kaydedileceğini belirle." />
      <Row title="Klip almayı aç" text="Kapalıyken anlık tekrar tamponu tutulmaz, kısayollar ve otomatik klipler çalışmaz. Uzun kayıt ve ekran görüntüsü yine kullanılabilir.">
        <Toggle checked={opt.autoBuffer !== false} onChange={(autoBuffer) => setOpt({ autoBuffer })} />
      </Row>
      <Row title="Oyun oturumunun tamamını kaydet" text="Oyun açılınca uzun kayıt kendiliğinden başlar, oyun kapanınca biter ve kütüphaneye eklenir. Anlık tekrar ve klipler bu sırada da çalışır. Oyun ayarında “Klipler” seçili oyunlarda devreye girmez.">
        <Toggle checked={!!opt.autoSession} onChange={(autoSession) => setOpt({ autoSession })} />
      </Row>
      <Row title="Kayıt modu" text="Klipler: anlık tekrar tamponu tutulur. Uzun kayıt: sen durdurana kadar kaydeder.">
        <Choice value={opt.recordingMode} onChange={(recordingMode) => setOpt({ recordingMode })} options={[{ value: 'clips', label: 'Klipler (anlık tekrar)' }, { value: 'session', label: 'Uzun kayıt' }]} />
      </Row>
      <Row title="Oyun yokken de kaydet" text="Açıksa uygulama açılınca masaüstü kaydedilir ve oyun açılınca oyuna geçilir. Kapalıysa anlık tekrar yalnızca bir oyun açıkken çalışır.">
        <Toggle checked={opt.captureWithoutGame !== false} onChange={(captureWithoutGame) => setOpt({ captureWithoutGame })} />
      </Row>
      <Row title="Otomatik oyun değiştirme" text="Öne gelen oyun penceresine kendiliğinden geçer.">
        <Toggle checked={opt.autoGameSwitch} onChange={(autoGameSwitch) => setOpt({ autoGameSwitch })} />
      </Row>
      <Row title="Ekran görüntüleri" text="Ayarlı kısayolla ekran görüntüsü almayı açar.">
        <Toggle checked={opt.screenshotsEnabled} onChange={(screenshotsEnabled) => setOpt({ screenshotsEnabled })} />
      </Row>
      <Row title="Anlık tekrar tamponu" text="Klip alınmadan önce geriye dönük saklanan süre. 5–20 dk uzun tekrar; diskte daha çok yer tutar. Kayıt açıkken süre değişince tampon yeni uzunlukla yeniden kurulur.">
        <Choice value={String(formData.buffer.durationSeconds)} onChange={(value) => setFormData({ ...formData, buffer: { ...formData.buffer, durationSeconds: Number(value) } })} options={BUFFER_CHOICES.map((value) => ({ value, label: spanLabel(value) }))} />
      </Row>
      <ClipLengthRow opt={opt} setOpt={setOpt} bufferSeconds={bufferSeconds} />
      <Row title="Olay öncesi / sonrası" text="Otomatik olaydan önce ve sonra kaç saniye alınsın.">
        <div className="flex gap-2">
          <input type="number" value={formData.buffer.preRollSeconds} onChange={(e) => setFormData({ ...formData, buffer: { ...formData.buffer, preRollSeconds: Number(e.target.value) } })} className="w-16 rounded-lg border border-gray-700 bg-gray-950 px-2 py-2 text-xs text-white" />
          <input type="number" value={formData.buffer.postRollSeconds} onChange={(e) => setFormData({ ...formData, buffer: { ...formData.buffer, postRollSeconds: Number(e.target.value) } })} className="w-16 rounded-lg border border-gray-700 bg-gray-950 px-2 py-2 text-xs text-white" />
        </div>
      </Row>
      <Row title="Yeni oyun ekle" text="Algılanmayan bir oyun mu oynuyorsun? .exe adını ekle.">
        <div className="flex gap-2">
          <input value={gameProcess} onChange={(e) => setGameProcess(e.target.value)} placeholder="game.exe" className="w-28 rounded-lg border border-gray-700 bg-gray-950 px-2 py-2 text-xs text-white" />
          <input value={gameName} onChange={(e) => setGameName(e.target.value)} placeholder="Ad" className="w-28 rounded-lg border border-gray-700 bg-gray-950 px-2 py-2 text-xs text-white" />
          <button onClick={addGame} className="rounded-lg bg-gray-800 px-3 py-2 text-xs text-white">Ekle</button>
        </div>
      </Row>
      <CustomGamesRows opt={opt} setOpt={setOpt} />
    </>
  );
}
