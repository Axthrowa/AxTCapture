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
