import React from 'react';
import { Row, Toggle, Choice } from '../../components/ui';
import { FfmpegRow } from './RecorderExtras';
import { PageTitle } from './common';

export default function AdvancedPanel({ opt, setOpt }) {
  return (
    <>
      <PageTitle title="Gelişmiş" text="Kayıt tamponunun yeri, pencere yakalama, HDR ve FFmpeg." />
      <Row title="Kayıt tamponunun yeri" text="Anlık tekrarın son dakikaları her iki seçenekte de diske yazılır. Geçici klasör genelde Windows diskindedir; kayıt klasörün yavaş bir diskteyse onu seç.">
        <Choice
          value={opt.bufferStorageMode || 'disk'}
          onChange={(bufferStorageMode) => setOpt({ bufferStorageMode })}
          options={[
            { value: 'disk', label: 'Kayıt klasörü (önerilen)' },
            { value: 'ram', label: 'Geçici klasör (%TEMP%)' }
          ]}
        />
      </Row>
      <Row title="Yalnızca oyun penceresini kaydet" text="Tüm monitör yerine seçili oyun penceresi kaydedilir; bildirimler ve diğer pencereler görüntüye girmez.">
        <Toggle checked={opt.forceWindow || opt.advancedWindow} onChange={(on) => setOpt({ forceWindow: on, advancedWindow: on })} />
      </Row>
      <Row title="HDR uyumluluğu" text="Windows'ta HDR açıkken kayıtların soluk ya da patlamış görünmesini önler. Yalnızca HDR açık monitörde devreye girer; ton eşleme işlemcide yapıldığı için biraz CPU kullanır.">
        <Toggle checked={!!opt.hdrTonemap} onChange={(hdrTonemap) => setOpt({ hdrTonemap })} />
      </Row>
      <Row title="Fare imlecini göster" text="Videolarda fare imleci görünsün.">
        <Toggle checked={opt.showCursor} onChange={(showCursor) => setOpt({ showCursor })} />
      </Row>
      <Row title="Video en-boy oranı" text="Kayıt çözünürlüğü ekranla aynı oranda değilse: Sığdır oranı korur, Uzat görüntüyü çözünürlüğe gerer.">
        <Choice value={opt.aspectMode === 'stretch' ? 'stretch' : 'fit'} onChange={(aspectMode) => setOpt({ aspectMode })} options={[{ value: 'fit', label: 'Sığdır' }, { value: 'stretch', label: 'Uzat' }]} />
      </Row>
      <Row title="Yolu otomatik kopyala" text="Klip kaydedilince dosya yolunu panoya kopyalar.">
        <Toggle checked={opt.copyOnSave} onChange={(copyOnSave) => setOpt({ copyOnSave })} />
      </Row>
      <FfmpegRow opt={opt} setOpt={setOpt} />
    </>
  );
}
