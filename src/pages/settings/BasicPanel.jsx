import React from 'react';
import { Row, Choice } from '../../components/ui';
import { StorageLimitRow } from './MedalExtras';
import { ClipHotkeyRow, ClipLengthRow, FolderRow, MicRow, NotifyRow, PageTitle, StartupRow } from './common';
import { QUALITY_PRESETS } from '../../lib/quality';

/** Ayarların ilk ekranı: en çok değiştirilen sekiz ayar. Her biri kendi sayfasında da durur. */
export default function BasicPanel({ opt, setOpt, bufferSeconds, applyPreset }) {
  return (
    <>
      <PageTitle title="Sık kullanılanlar" text="En çok değiştirilen ayarlar. Gerisi soldaki sayfalarda ya da aramada." />
      <ClipHotkeyRow opt={opt} setOpt={setOpt} />
      <ClipLengthRow opt={opt} setOpt={setOpt} bufferSeconds={bufferSeconds} />
      <Row title="Kalite" text="Kayıt çözünürlüğü, kare hızı ve dosya boyutu.">
        <Choice
          value={opt.qualityPreset || 'custom'}
          onChange={(id) => applyPreset(QUALITY_PRESETS.find((p) => p.id === id))}
          options={QUALITY_PRESETS.map((p) => [p.id, p.resolution ? `${p.label} · ${p.hint}` : 'Özel (Kalite sayfasında ayarlanır)'])}
        />
      </Row>
      <MicRow opt={opt} setOpt={setOpt} />
      <FolderRow opt={opt} setOpt={setOpt} />
      <StorageLimitRow opt={opt} setOpt={setOpt} />
      <NotifyRow opt={opt} setOpt={setOpt} />
      <StartupRow opt={opt} setOpt={setOpt} />
    </>
  );
}
