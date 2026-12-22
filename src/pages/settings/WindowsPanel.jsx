import React, { useEffect, useState } from 'react';
import { call } from '../../lib/desktop';
import { Row, Toggle } from '../../components/ui';
import { PageTitle, StartupRow } from './common';

// Güncelleme: adres kaydedildikten sonra denetlenir; kurulum imza doğrulamasıyla yapılır.
function UpdateRow({ url, onUrl }) {
  const [state, setState] = useState({ text: '', version: '', busy: false });
  const check = async () => {
    setState({ text: 'Denetleniyor…', version: '', busy: true });
    try {
      const version = await call('check_update');
      setState({ text: version ? `Yeni sürüm hazır: ${version}` : 'En güncel sürümü kullanıyorsun.', version: version || '', busy: false });
    } catch (e) {
      setState({ text: String(e), version: '', busy: false });
    }
  };
  const install = async () => {
    setState((s) => ({ ...s, text: 'İndiriliyor ve kuruluyor… Uygulama yeniden başlayacak.', busy: true }));
    try {
      await call('install_update');
    } catch (e) {
      setState((s) => ({ ...s, text: String(e), busy: false }));
    }
  };
  return (
    <Row
      title="Güncellemeler"
      text="Yeni sürümlerin yayınlandığı latest.json adresi (scripts/release.ps1 üretir). Adresi değiştirdiysen önce ayarları kaydet. Uygulama açılışta da denetler ve yeni sürüm varsa haber verir."
    >
      <div className="flex w-80 flex-col items-end gap-2">
        <input
          value={url || ''}
          onChange={(e) => onUrl(e.target.value.trim())}
          placeholder="https://…/latest.json"
          className="w-full rounded-lg border border-gray-700 bg-gray-950 px-3 py-2 text-xs text-white"
        />
        <div className="flex gap-2">
          <button disabled={state.busy} onClick={check} className="rounded-lg bg-gray-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Denetle</button>
          {state.version && (
            <button disabled={state.busy} onClick={install} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">Kur ve yeniden başlat</button>
          )}
        </div>
        {state.text && <p className="max-w-xs text-right text-[11px] text-gray-400">{state.text}</p>}
      </div>
    </Row>
  );
}

/** Gerçek yetki durumu: süreç yükseltilmiş mi? */
function AdminBadge() {
  const [elevated, setElevated] = useState(null);
  useEffect(() => {
    call('is_elevated').then(setElevated).catch(() => setElevated(null));
  }, []);
  if (elevated === null) return null;
  const tone = elevated
    ? 'bg-emerald-950/80 border-emerald-500/30 text-emerald-400'
    : 'bg-gray-800/80 border-gray-600/40 text-gray-300';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${tone}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${elevated ? 'bg-emerald-400' : 'bg-gray-400'}`} />
      {elevated ? 'Yönetici olarak çalışıyor' : 'Normal yetkiyle çalışıyor'}
    </span>
  );
}

export default function WindowsPanel({ opt, setOpt }) {
  return (
    <>
      <PageTitle title="Windows ayarları" text="Uygulamanın Windows ile nasıl çalışacağı." />
      <StartupRow opt={opt} setOpt={setOpt} />
      <Row title="Küçültülmüş başlat" text="Ana pencereyi açmadan arka planda başlar."><Toggle checked={opt.startMinimized} onChange={(startMinimized) => setOpt({ startMinimized })} /></Row>
      <Row title="Otomatik odaklan" text="Oyundan çıkınca uygulamayı öne getirir."><Toggle checked={opt.focusOnExit} onChange={(focusOnExit) => setOpt({ focusOnExit })} /></Row>
      <Row title="Kapatınca çık" text="Ana pencere kapanınca tepside kalmak yerine uygulamadan çık."><Toggle checked={opt.quitOnClose} onChange={(quitOnClose) => setOpt({ quitOnClose })} /></Row>
      <UpdateRow url={opt.updateUrl} onUrl={(updateUrl) => setOpt({ updateUrl })} />
      <Row title="Windows Oyun Modu'nu kapat" text="Windows Oyun Modu bazı sistemlerde kayıtta takılmaya yol açar. Kaydedince Windows ayarı değişir; kapatınca geri açılır.">
        <Toggle checked={opt.disableGameMode} onChange={(disableGameMode) => setOpt({ disableGameMode })} />
      </Row>
      <Row title="Donanım hızlandırmalı GPU zamanlaması (HAGS)" text="Windows grafik ayarları sayfasını açar.">
        <button onClick={() => fetch('/api/open-gpu-settings', { method: 'POST' })} className="rounded-lg bg-gray-800 px-3 py-2 text-xs text-white">Windows'ta aç</button>
      </Row>
      <Row title="Her zaman yönetici olarak çalıştır" text="Yönetici olarak açılan oyunlarda kısayollar ve pencere yakalama ancak yönetici yetkisiyle çalışır. Açılışta Windows onay ister (UAC); bir sonraki açılışta geçerli olur. Yönetici yetkisiyle yalnızca uygulamayla gelen FFmpeg çalıştırılır; sesli komut ve otomatik altyazı kapalı olur.">
        <div className="flex items-center gap-3">
          <AdminBadge />
          <Toggle checked={!!opt.runAsAdmin} onChange={(runAsAdmin) => setOpt({ runAsAdmin })} />
        </div>
      </Row>
    </>
  );
}
