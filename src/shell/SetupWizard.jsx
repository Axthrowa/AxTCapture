import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Video } from 'lucide-react';
import { Button, Dialog, Row } from '../components/ui';
import { MicPanel } from '../pages/settings/MedalExtras';
import { ClipHotkeyRow, FolderRow, GameAudioRow, MicRow, MonitorRow, spanLabel } from '../pages/settings/common';
import { call, fileUrl } from '../lib/desktop';
import { encoderLabel, qualityWarnings } from '../lib/quality';
import { useHold } from '../lib/useHold';

/** İlk açılış: kayıt ayarları tek sayfada, ardından gerçek kayıtla alınan 5 saniyelik deneme klibi. */
export default function SetupWizard({ config, onSaveConfig, onClip, onClose }) {
  const [opt, setOptions] = useState(config.clipOptions);
  const setOpt = (patch) => setOptions((prev) => ({ ...prev, ...patch }));
  const [encoder, setEncoder] = useState('');
  const [step, setStep] = useState('setup'); // setup | saving | trial | recording
  const [clip, setClip] = useState(null);
  const [error, setError] = useState('');
  useHold();

  const { video } = config;
  useEffect(() => {
    call('recording_encoder', { encoder: video.encoder }).then(setEncoder, (e) => setError(String(e.message || e)));
  }, []);
  const warning = encoder && qualityWarnings({ resolution: video.resolution, fps: video.fps, mbps: parseInt(video.bitrate, 10), encoder })[0]?.text;

  const next = async () => {
    setStep('saving');
    const saved = await onSaveConfig({ ...config, clipOptions: opt }, { silent: true });
    setStep(saved ? 'trial' : 'setup');
  };
  const record = async () => {
    setStep('recording');
    setClip(null);
    setError('');
    try {
      setClip(await call('trial_clip'));
      onClip();
    } catch (e) {
      setError(String(e.message || e));
    }
    setStep('trial');
  };

  if (step === 'setup' || step === 'saving') {
    return (
      <Dialog title="AxT Capture kurulumu" icon={Video} subtitle="1/2 · Kayıt ayarları. Hepsi sonradan Ayarlar'dan değişir." onClose={onClose} backdropClose={false} className="w-[820px]">
        <div className="mt-3">
          <Row title="Kodlayıcı testi" text={warning || 'Bu bilgisayarda çalışan en iyi kodlayıcı kendiliğinden seçilir.'}>
            <span role="status" className="flex items-center gap-1.5 text-xs font-semibold text-white">
              {encoder ? <CheckCircle2 className="h-4 w-4 text-brand-400" /> : !error && <Loader2 className="h-4 w-4 animate-spin text-brand-400" />}
              {encoder ? encoderLabel(encoder) : error || 'Deneniyor…'}
            </span>
          </Row>
          <MonitorRow />
          <GameAudioRow opt={opt} setOpt={setOpt} />
          <MicRow opt={opt} setOpt={setOpt} />
          {opt.audioMic && <MicPanel opt={opt} setOpt={setOpt} />}
          <FolderRow opt={opt} setOpt={setOpt} />
          <ClipHotkeyRow opt={opt} setOpt={setOpt} />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={onClose}>Atla</Button>
          <Button tone="primary" onClick={next} disabled={step === 'saving'}>Devam</Button>
        </div>
      </Dialog>
    );
  }

  const recording = step === 'recording';
  return (
    <Dialog title="AxT Capture kurulumu" icon={Video} subtitle="2/2 · Deneme klibi" onClose={recording ? undefined : onClose} backdropClose={false} className="w-[820px]">
      <p className="mt-4 text-sm text-gray-300">
        Ekranın 5 saniye kaydedilir ve kütüphaneye eklenir. Oyundayken {opt.clipHotkey} tuşu son {spanLabel(opt.clipSeconds)} için klip alır.
      </p>
      <div role="status" className="mt-4 text-sm">
        {recording && <span className="flex items-center gap-2 text-white"><Loader2 className="h-4 w-4 animate-spin text-brand-400" /> Kaydediliyor…</span>}
        {error && <span className="text-red-300">Deneme klibi alınamadı: {error}</span>}
        {clip && <span className="flex items-center gap-2 text-white"><CheckCircle2 className="h-4 w-4 text-brand-400" /> Kayıt çalışıyor. Klip kütüphanende.</span>}
      </div>
      {clip && <video src={fileUrl(clip.path)} controls className="mt-3 max-h-[52vh] w-full rounded-lg bg-black" />}
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={() => { setError(''); setStep('setup'); }} disabled={recording}>Geri</Button>
        <Button tone={clip ? 'default' : 'primary'} onClick={record} disabled={recording}>{clip || error ? 'Yeniden dene' : 'Deneme klibi al'}</Button>
        <Button tone={clip ? 'primary' : 'default'} onClick={onClose} disabled={recording}>Bitir</Button>
      </div>
    </Dialog>
  );
}
