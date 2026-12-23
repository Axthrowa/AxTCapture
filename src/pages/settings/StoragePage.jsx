import React from 'react';
import { Row, Toggle, Choice } from '../../components/ui';
import { StoragePanel } from './RecorderExtras';
import { BackupRows, DiskInfoRow, StorageLimitRow } from './MedalExtras';
import { FolderRow, PageTitle } from './common';

export default function StoragePage({ opt, setOpt, onFreeUp }) {
  return (
    <>
      <PageTitle title="Depolama ve yedek" text="Kliplerin nerede durduğu, ne zaman silindiği ve yedeği." />
      <FolderRow opt={opt} setOpt={setOpt} />
      <StorageLimitRow opt={opt} setOpt={setOpt} />
      <Row title="Şu kadar gün sonra sil" text="Bundan eski klipler, depolama sınırı dolmasa da silinir (favoriler ve albümdekiler korunur). Depolama sınırı “Yok” ise hiçbir klip kendiliğinden silinmez.">
        <input aria-label="Gün sınırı" type="number" min="1" value={opt.storageDays} onChange={(e) => setOpt({ storageDays: Number(e.target.value) })} className="w-20 rounded-lg border border-gray-700 bg-gray-950 px-2 py-2 text-xs text-white" />
      </Row>
      <Row title="Yalnızca uzun kayıtları sil" text="Boyut ve gün sınırı yalnızca uzun kayıtlara uygulanır; klipler kalır.">
        <Toggle checked={opt.onlySessions} onChange={(onlySessions) => setOpt({ onlySessions })} />
      </Row>
      <DiskInfoRow opt={opt} onFreeUp={onFreeUp} />
      <Row title="Son Silinenler" text="Elle sildiğin klipler bu kadar gün Kütüphane → Son Silinenler'de bekler; geri yüklenebilir. Depolama sınırına sayılmaz. Süresi dolunca kalıcı silinir (aşağıdaki ayar açıksa Geri Dönüşüm Kutusu'na gider).">
        <Choice value={String(opt.trashDays ?? 3)} onChange={(v) => setOpt({ trashDays: Number(v) })} options={[0, 1, 3, 7, 14, 30].map((v) => ({ value: v, label: v ? `${v} gün` : 'Kapalı (hemen sil)' }))} />
      </Row>
      <Row title="Geri Dönüşüm Kutusu'nu kullan" text="Kalıcı silinen klipler Windows Geri Dönüşüm Kutusu'na gider.">
        <Toggle checked={!!opt.useRecycleBin} onChange={(useRecycleBin) => setOpt({ useRecycleBin })} />
      </Row>
      <StoragePanel opt={opt} setOpt={setOpt} />
      <BackupRows />
    </>
  );
}
