import React, { useState } from 'react';
import { Row, Toggle } from '../../components/ui';
import AutoClipPanel from './AutoClipPanel';
import CompetitivePanel from './CompetitivePanel';
import ScreenTriggersPanel from './ScreenTriggers';
import { PageTitle } from './common';

export default function AutoClipSection({ opt, setOpt, formData, setFormData }) {
  const [pluginResult, setPluginResult] = useState('');
  const [teach, setTeach] = useState(null);

  return (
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
      {pluginResult && <p className="text-right text-[11px] text-gray-400">{pluginResult}</p>}
      <Row title="Tüm oyunlarda olay türleri" text="Genel anahtarlar: kapatılan tür hiçbir oyunda otomatik klip üretmez (oyun listesindeki seçimlerden önce gelir).">
        <div className="flex flex-wrap justify-end gap-3 text-xs text-gray-300">
          <label className="flex items-center gap-1.5"><Toggle checked={formData.autoCapture?.lol?.kill !== false} onChange={(kill) => setFormData({ ...formData, autoCapture: { ...formData.autoCapture, lol: { ...formData.autoCapture.lol, kill }, cs2: { ...formData.autoCapture.cs2, kill } } })} />Öldürme</label>
          <label className="flex items-center gap-1.5"><Toggle checked={formData.autoCapture?.lol?.death !== false} onChange={(death) => setFormData({ ...formData, autoCapture: { ...formData.autoCapture, lol: { ...formData.autoCapture.lol, death }, cs2: { ...formData.autoCapture.cs2, death } } })} />Ölüm</label>
          <label className="flex items-center gap-1.5"><Toggle checked={opt.autoAssist !== false} onChange={(autoAssist) => setOpt({ autoAssist })} />Asist</label>
          <label className="flex items-center gap-1.5"><Toggle checked={opt.autoAce !== false} onChange={(autoAce) => setOpt({ autoAce })} />Ace</label>
          <label className="flex items-center gap-1.5"><Toggle checked={opt.autoClutch !== false} onChange={(autoClutch) => setOpt({ autoClutch })} />Clutch</label>
        </div>
      </Row>
      <Row title="Otomatik klip sesi" text="Otomatik klip kaydedilince kısa bildirim sesi çalsın mı? Tüm sesler: Uygulama → Bildirim sesleri.">
        <Toggle checked={opt.allowSounds !== false && opt.soundAutoclip !== false} onChange={(on) => setOpt(on ? { soundAutoclip: true, allowSounds: true } : { soundAutoclip: false })} />
      </Row>
      <Row title="Ses vurguları" text="Oyun sesindeki ani yükselmeler ve mikrofonda bağırma, kliplerin zaman çizgisine “olası an” olarak işaretlenir. Mikrofonla otomatik klip için Kısayollar → Sesle tetiklenen klip'i aç.">
        <Toggle checked={opt.autoHighlight !== false} onChange={(autoHighlight) => setOpt({ autoHighlight })} />
      </Row>
      <CompetitivePanel opt={opt} setOpt={setOpt} onTeach={(preset) => setTeach({ ...preset, nonce: Date.now() })} />
      <ScreenTriggersPanel opt={opt} setOpt={setOpt} preset={teach} />
    </>
  );
}
