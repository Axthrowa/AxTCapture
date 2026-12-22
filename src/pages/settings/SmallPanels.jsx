// Birkaç satırlık ayar sayfaları.
import React, { useEffect, useState } from 'react';
import { Row, Toggle, Choice } from '../../components/ui';
import { StoredSecret } from './SharePanel';
import { HOTKEY_OR_OFF, NotifyRow, PageTitle } from './common';

export function ScreenPanel({ opt, setOpt, formData, setFormData }) {
  const [monitors, setMonitors] = useState([]);
  useEffect(() => {
    fetch('/api/monitors').then((res) => res.json()).then((data) => {
      if (data.monitors) setMonitors(data.monitors);
    }).catch(() => {});
  }, []);
  return (
    <>
      <PageTitle title="Ekran kaydı" text="Kaydedilecek monitör ve açılışta kayıt." />
      <Row title="Monitör seçimi">
        <Choice
          value={formData.capture.monitorId || monitors.find((item) => item.isPrimary)?.id || monitors[0]?.id || ''}
          onChange={(monitorId) => {
            setFormData({ ...formData, capture: { monitorId } });
            fetch('/api/monitors/select', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ monitorId }) });
          }}
          options={monitors.map((item) => ({ value: item.id, label: item.name || `Monitor ${item.index + 1}` }))}
        />
      </Row>
      <Row title="Uygulama açılınca ekran kaydı" text="Kayıt modu “Uzun kayıt” ise uygulama açılınca uzun kayıt başlar. Klip alma açıksa anlık tekrar zaten kendiliğinden başlar.">
        <Toggle checked={opt.recordOnStart} onChange={(recordOnStart) => setOpt({ recordOnStart })} />
      </Row>
    </>
  );
}

export function PeoplePanel({ opt, setOpt }) {
  return (
    <>
      <PageTitle title="Kişiler & Etiketleme" text="Maçtaki oyuncular kliplerde kişi önerisi olarak görünür; Steam arkadaşların otomatik etiketlenebilir." />
      <Row title="Arkadaşları otomatik etiketle" text="Maçta bulunan Steam arkadaşları klibe kendiliğinden eklenir. Elle düzenlediğin kliplere dokunulmaz.">
        <Toggle checked={opt.autoTagFriends !== false} onChange={(autoTagFriends) => setOpt({ autoTagFriends })} />
      </Row>
      <Row title="Steam Web API anahtarı (isteğe bağlı)" text="Lobi/parti üyelerini ve arkadaşın olmayan oyuncuların adlarını bulmak için. steamcommunity.com/dev/apikey adresinden ücretsiz alınır; yalnızca bu bilgisayarda saklanır.">
        <StoredSecret name="steam-api-key" statusKey="steam" placeholder="32 haneli anahtar" />
      </Row>
      <Row title="Kaynaklar" text="CS2: ölüyken izlediğin takım arkadaşları (GSI eklentisi kurulu olmalı) ve Steam'in “birlikte oynananlar” kaydı. League of Legends: canlı oyuncu listesi. Diğer Steam oyunları: birlikte oynananlar." />
    </>
  );
}

export function SoundsPanel({ opt, setOpt }) {
  return (
    <>
      <PageTitle title="Bildirim sesleri" text="Klip, ekran görüntüsü ve kayıt işlemlerinde çalan kısa “bip” sesi." />
      {opt.notifyClips === false && (
        <p className="my-3 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-200">Masaüstü bildirimleri kapalı olduğu için bildirim sesleri de çalmaz (Bildirimler sayfası).</p>
      )}
      <Row title="Tüm bildirim sesleri" text="Kapatırsan uygulama hiçbir durumda ses çalmaz."><Toggle checked={opt.allowSounds !== false} onChange={(allowSounds) => setOpt({ allowSounds })} /></Row>
      <Row title="Otomatik klip kaydedilince" text="Öldürme, ölüm, asist gibi anlarda alınan otomatik kliplerde."><Toggle checked={opt.soundAutoclip !== false} onChange={(soundAutoclip) => setOpt({ soundAutoclip })} /></Row>
      <Row title="Kısayolla klip alınca"><Toggle checked={opt.clipSound !== false} onChange={(clipSound) => setOpt({ clipSound })} /></Row>
      <Row title="Yer imi eklenince"><Toggle checked={opt.soundBookmark !== false} onChange={(soundBookmark) => setOpt({ soundBookmark })} /></Row>
      <Row title="Ekran görüntüsü alınınca"><Toggle checked={opt.soundShot !== false} onChange={(soundShot) => setOpt({ soundShot })} /></Row>
      <Row title="Uzun kayıt başlayıp bitince"><Toggle checked={opt.soundSession !== false} onChange={(soundSession) => setOpt({ soundSession })} /></Row>
    </>
  );
}

export function OverlayPanel({ opt, setOpt }) {
  return (
    <>
      <PageTitle title="Oyun içi kaplama" text="Oyunun üstünde açılan pencere: son klipler ve kayıt panosu. Kayda girmez." />
      <Row title="Oyun içi kaplama" text="Oyundan çıkmadan son kliplerini gör, oynat, sil ve linkini kopyala. Kenarlıksız pencere modunda çalışır; tam ekran (exclusive) modda görünmez.">
        <Choice value={opt.overlayHotkey ?? 'Alt+X'} onChange={(overlayHotkey) => setOpt({ overlayHotkey })} options={HOTKEY_OR_OFF} />
      </Row>
      <Row title="Oyun içi pano" text="Kaplamadaki Pano sekmesi: kayıt, süre, depolama ve kısayollar. Oyun ayarından tek tek kapatılabilir.">
        <Toggle checked={opt.showDashboard !== false} onChange={(showDashboard) => setOpt({ showDashboard })} />
      </Row>
    </>
  );
}

export function NotifyPanel({ opt, setOpt }) {
  return (
    <>
      <PageTitle title="Bildirimler" text="Klipler ve oyun başlangıcı için masaüstü bildirimleri." />
      <NotifyRow opt={opt} setOpt={setOpt} />
      <Row title="Klip hatırlatıcısı" text="Oyun açıldığında klip almayı hatırlatır."><Toggle checked={opt.remindClip} onChange={(remindClip) => setOpt({ remindClip })} /></Row>
      <Row title="Yakalanan olaylar" text="Kill, headshot, ölüm gibi otomatik klip alınan anlarda oyunun üstünde kısa bildirim. Bildirimler hiçbir zaman kayda girmez."><Toggle checked={opt.notifyEvents !== false} onChange={(notifyEvents) => setOpt({ notifyEvents })} /></Row>
      <Row title="Yayıncı modu" text="Klip seslerini ve masaüstü klip bildirimlerini kapatır.">
        <Toggle checked={opt.streamerMode} onChange={(streamerMode) => setOpt({ streamerMode })} />
      </Row>
    </>
  );
}
