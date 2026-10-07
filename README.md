# AxT Capture

Tauri + Rust + React/Vite oyun klip aracı — Medal benzeri, her zaman açık anlık tekrar.

## Nasıl çalışır

- Uygulama açılınca **anlık tekrar** kendiliğinden başlar (üst çubuktaki yeşil `sn` göstergesi). Elle kapatılırsa oyun algılansa da kendiliğinden açılmaz.
- Görüntü **Windows Graphics Capture** ile doğrudan GPU'dan alınır (ffmpeg `gfxcapture`), ölçekleme de GPU'da yapılır ve kare CPU'ya kopyalanmadan **NVENC / AMF** kodlayıcıya gider. Kodlayıcı açılamazsa otomatik olarak yazılım (x264) kodlayıcıya geçilir.
- Tek bir ffmpeg süreci 2 sn'lik mkv segmentleri yazar; klip almak segmentleri **yeniden kodlamadan** birleştirir (birkaç saniyede hazır).
- Ses **WASAPI** ile alınır ve canlı olarak aynı ffmpeg sürecine aktarılır: oyunun kendi sesi (süreç bazlı), Discord, masaüstü ve mikrofon. İlk ses parçası hep karışıktır; "ayrı parçalar" açıksa her kaynak ayrıca eklenir.
- **Tam oturum kaydı** tamponla birlikte çalışır: oturum sürerken de klip alınabilir, yer imleri oturuma işlenir.
- CS2 / Dota 2 GSI ve LoL canlı istemci verisiyle **otomatik klip** (öldürme, ölüm, asist, ace, clutch) — olay öncesi ve sonrası süreler ayarlardan.
- Klip alındığında oyunun üstünde kısa bir bildirim görünür; bu bildirim kayda girmez.
- **Klip kütüphanesi ve görüntüleyici** (Medal düzeni): film şeridi zaman çizgisi, sürükleyerek kırpma, olay işaretleri (öldürme, ace…), ←/→ ile klipler arası geçiş, DEL ile silme.
- **Kişi etiketleme**: maçtaki oyuncular otomatik önerilir — CS2'de ölüyken izlediğin takım arkadaşları (GSI), LoL canlı oyuncu listesi ve Steam'in "birlikte oynananlar" kaydı. Steam arkadaşların kliplere otomatik etiketlenir (Ayarlar → Kişiler & Etiketleme). İsteğe bağlı Steam Web API anahtarıyla lobi üyeleri ve arkadaş olmayan oyuncuların adları da bulunur.
- Otomatik başlıklar ("3K - Dust II"), harita/mod etiketleri (`#competitive`, `#dustii`), albümler ve oyun/harita/kişi/etiket filtreleri.
- Kütüphanede ızgara/liste görünümü, tarih/süre/boyut/oyuna göre sıralama, çoklu seçim (Ctrl/Shift) ve toplu işlemler: sil, albüme ekle, montaj yap, klasöre aktar. "Bulunduğum klipler" (kendi Steam adının etiketlendiği klipler) ve "Taslaklar" (editör projeleri; taslağı silmek kaynak klibi silmez).
- Görüntüleyicide "Dikey kırp": klibi 9:16 ve bulanık arka planla editörde açar.
- Kalite hazırları (Düşük 360p, Standart 720p, Yüksek 1080p, Özel: 2160p'ye kadar, 24–144 FPS, 3–100 Mbps), kodlayıcı (GPU/CPU) ve çoklu GPU'da NVENC için GPU seçimi.
- Farklı uzunlukta klip kısayolları (ör. Alt+F8 → 2 dk) ve birden fazla oyun açıkken kaydedilen oyunu değiştiren kısayol.
- **Oyun başına ayarlar**: kayıt modu (anlık tekrar / oyun açıkken uzun kayıt / kaydetme), klip süresi, kalite, ses kaynakları, otomatik klip olayları ve olay öncesi/sonrası süreler.
- **Kamera**: görüntüye bindirme (konum, boyut, yuvarlak köşe) ve/veya ayrı video izi; kamera açılamazsa kayıt kamerasız sürer.
- **Ses**: kaynak başına seviye ya da "Belirli uygulamalar" modu (seçilen uygulamalar ayrı izler, her biri kendi seviyesiyle).
- **Depolama**: disk dolarken yedek klasöre yazma; OBS/ShadowPlay klasörlerini kütüphaneye bağlama (dosyalar kopyalanmaz, kaldırmak silmez); "oyun yokken kaydetme" seçeneği.
- **Otomatik klip**: Rocket League resmi Stats API (gol, asist, kurtarış, demo); resmi verisi olmayan oyunlar için kendi kayıt karelerinde **ekran şablonu eşleme** (Ayarlar → Auto Clipping); ses vurguları (bağırma, ani ses) zaman çizgisine "olası an" işareti.
- **Paylaşım**: dosyayı panoya kopyalama, Discord webhook, kendi depolamana (S3 uyumlu: AWS/R2/B2/MinIO ya da HTTP sunucun) yükleyip paylaşım bağlantısı; gizlilik, 14 gün/kalıcı süre, otomatik yükleme (hemen / oyun kapanınca).
- **Editör**: efekt parametrelerine anahtar kare, hız rampası, ritim algılama ve vuruşlara göre kesme, otomatik yeniden çerçeveleme (9:16), müzik kısma (ducking), ses efektleri (gürültü azaltma, dengeleme, EQ, robot/yankı/telsiz…), takipli bölge bulanıklaştırma, kelime vurgulu altyazı, emoji ve kutu genişliği, montaj sihirbazı, GIF/WebM/MP3/WAV ve platform hazırları (TikTok, Shorts, Reels, Discord 10/25 MB), büyük kayıtlar için önizleme ara kopyası.
- Varsayılan olarak oyunun bulunduğu monitör kaydedilir. Ayarlar → Gelişmiş → "Force Window Capture" ile yalnızca oyun penceresi kaydedilir (Discord/Steam bildirimleri kadraja girmez).

## Çalıştırma

```bash
npm install
npm run desktop
```

Yayın derlemesi: `npm run package` (`src-tauri/target/release/bundle/nsis/` altında kurulum dosyası çıkar).

Kısayollar (Ayarlar → Capture Hotkeys, `Alt+F10` gibi birleşimler de olur): F7 ekran görüntüsü, F8 klip, F9 oturum kaydı, F10 yer imi.

`ffmpeg` ve `ffprobe` PATH üzerinde olmalıdır (ffmpeg 8 veya üstü; `gfxcapture` filtresi gerekir). Kayıtlar varsayılan olarak `Videolar\AxTCapture` altına gider. Pencere kapatılınca uygulama tepside kalır.

## Test

```bash
cd src-tauri
AXT_LIVE_TEST=<geçici klasör> cargo test --lib live_tests -- --nocapture
```

Gerçek ekran ve sesle tampon → klip → oturum → ekran görüntüsü akışını uçtan uca dener.
