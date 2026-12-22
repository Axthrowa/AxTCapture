# AxT Capture

Tauri + Rust + React/Vite oyun klip aracı — Medal benzeri, her zaman açık anlık tekrar.

## Nasıl çalışır

- Uygulama açılınca **anlık tekrar** kendiliğinden başlar (üst çubuktaki yeşil `sn` göstergesi). Elle kapatılırsa oyun algılansa da kendiliğinden açılmaz.
- Görüntü **Windows Graphics Capture** ile doğrudan GPU'dan alınır (ffmpeg `gfxcapture`), ölçekleme de GPU'da yapılır ve kare CPU'ya kopyalanmadan **NVENC / AMF** kodlayıcıya gider. Kodlayıcı açılamazsa otomatik olarak yazılım kodlayıcıya geçilir (Windows'un H.264 kodlayıcısı `h264_mf`; kendi FFmpeg'inde libx264 varsa o).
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
- **Otomatik klip**: Rocket League resmi Stats API (gol, asist, kurtarış, demo); resmi verisi olmayan oyunlar için kendi kayıt karelerinde **ekran şablonu eşleme** (Ayarlar → Otomatik klip); ses vurguları (bağırma, ani ses) zaman çizgisine "olası an" işareti.
- **Paylaşım**: dosyayı panoya kopyalama, 10 ya da 50 MB'a sığdırıp kopyalama, Discord webhook, kendi depolamana (S3 uyumlu: AWS/R2/B2/MinIO ya da HTTP sunucun) yükleyip paylaşım bağlantısı; gizlilik, 14 gün/kalıcı süre, otomatik yükleme (hemen / oyun kapanınca).
- **Editör**: efekt parametrelerine anahtar kare, hız rampası, ritim algılama ve vuruşlara göre kesme, otomatik yeniden çerçeveleme (9:16), müzik kısma (ducking), ses efektleri (gürültü azaltma, dengeleme, EQ, robot/yankı/telsiz…), takipli bölge bulanıklaştırma, kelime vurgulu altyazı, emoji ve kutu genişliği, montaj sihirbazı, GIF/WebM/MP3/WAV ve platform hazırları (TikTok, Shorts, Reels, Discord 10/25 MB), büyük kayıtlar için önizleme ara kopyası.
- **Maç modu** (Ayarlar → Otomatik klip): "tüm maçı kaydet, sadece önemli anları sakla" ile maç boyunca kayıt tutulur, maç bitince olayların çevresi kliplere kesilir; maç sonu **özet videosu** ("Maç özetin hazır"); kill anlarına **otomatik ağır çekim / yakınlaştırma**.
- **Maçlar sayfası**: CS2'de round bazlı ADR, KAST, multikill, MVP, skor ve sonuç; izlediğin oyuncunun kill'leri sana sayılmaz.
- **Oyun içi kaplama** (`Alt+X`): oyundan çıkmadan son klipleri izle, kırp, sil, linkini kopyala. Kenarlıksız pencerede çalışır, kayda girmez.
- **Tek tuşla link** (`Ctrl+F8`): klip al, yükle, link panoya; herkese açık S3 linkleri Discord'da video önizlemesiyle açılır.
- **Sesli komut**: mikrofona "klip al" de (yerel whisper.cpp, ses dışarı gitmez).
- **Klip puanı**: olaylar, ses tepeleri ve hareket yoğunluğuna göre; kütüphanede "Günün en iyi 5 klibi".
- **Ek oyunlar**: VALORANT, Apex, Fortnite, Overwatch 2, R6 ve BF6 için bir kez öğretilen öldürme algılayıcıları; tetikleyici paketlerini dışa/içe aktarma.
- **Discord durumu** (Rich Presence), **eski klipleri gece sıkıştırma** (AV1/HEVC), **çökme kurtarma** (yarıda kalan oturum bir sonraki açılışta geri gelir), **otomatik güncelleme**.
- **2.6.0 (Medal / Outplayed eşitliği)**: ayrı oyun/Discord/mikrofon izleri, albümler, Son Silinenler, “Yer aç” penceresi, yedekle & geri yükle, taşınan dosyaları yeniden bulma, Full Match + Supercut + uzun kaydı maçlara bölme, maç zaman çizelgesi, oyun içi pano, editörde öğeler (chroma, şekil, GIF, sticker), VFX paneli, geçiş ve ses kütüphaneleri, kayıt (mikrofon/kamera/ekran), gelişmiş altyazı. Ayrıntılar: [docs/SURUM_2.6.0.md](docs/SURUM_2.6.0.md).
- Varsayılan olarak oyunun bulunduğu monitör kaydedilir. Ayarlar → Gelişmiş → "Yalnızca oyun penceresini kaydet" ile yalnızca oyun penceresi kaydedilir (Discord/Steam bildirimleri kadraja girmez).

## Çalıştırma

```bash
npm install
npm run desktop
```

Yayın derlemesi: `npm run package` (`src-tauri/target/release/bundle/nsis/` altında kurulum dosyası çıkar).

Sürüm tek komutla değişir; `package.json`, `package-lock.json`, `Cargo.toml`, `Cargo.lock` ve `tauri.conf.json` birlikte güncellenir:

```powershell
node scripts/set-version.mjs 2.8.0
node scripts/set-version.mjs --check
```

Sürüm yayınlama (GitHub Actions): sürümü değiştirip birleştir, sonra `git tag v2.8.0` ve `git push origin v2.8.0`. `release.yml` etiketle dosyalardaki sürümü karşılaştırır, imzalı kurulumu, `.sig`, taşınabilir exe ve `latest.json`'ı üretip GitHub Release'e yükler. Notlar `docs/SURUM_x.y.z.md`, yoksa `docs/SURUM_x.y.0.md`'den gelir. Depoda `TAURI_SIGNING_PRIVATE_KEY` (anahtar dosyasının içeriği) ve `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` gizli değişkenleri tanımlı olmalı.

Yerelde imzalı sürüm ve otomatik güncelleme dosyaları:

```powershell
powershell -File scripts\release.ps1 -BaseUrl "https://<dosyaların yükleneceği adres>" -Notes "Yenilikler"
```

Çıktılar `cikti\<sürüm>\` altına yazılır (kurulum, `.sig`, taşınabilir exe, `latest.json`). Güncelleme imza anahtarı `%USERPROFILE%\.tauri\axtcapture.key` dosyasındadır; yedekle, kaybolursa kurulu sürümler yeni güncellemeleri kabul etmez. Kod imzası sertifikan varsa `-CertThumbprint <parmak izi>` ekle.

Kısayollar (Ayarlar → Kısayollar, `Alt+F10` gibi birleşimler de olur): F7 ekran görüntüsü, F8 klip, F9 oturum kaydı, F10 yer imi, Ctrl+F8 klip + link, Alt+X oyun içi kaplama.

FFmpeg kurulumla gelir: sabit sürüm LGPL derlemesi (8.1, NVENC/AMF/QSV açık, libx264 yok) `<kurulum>\ffmpeg\` altına girer. Paketlemeden önce `scripts\fetch-ffmpeg.ps1` onu SHA-256 denetimiyle `src-tauri\binaries\ffmpeg\` altına indirir (`paketle.bat`, `release.ps1` ve `release.yml` bunu kendisi çağırır; derleme `--config src-tauri\tauri.ffmpeg.json` ile yapılır). Ayarlar → Depolama → "FFmpeg klasörü" ile kendi derlemen kullanılabilir; sıra: bu klasör → paketli → PATH. Geliştirme modunda (`npm run desktop`) PATH'teki ffmpeg 8+ kullanılır. Açılışta ffmpeg ya da `gfxcapture` bulunamazsa uygulama üstte uyarı gösterir. Kayıtlar varsayılan olarak `Videolar\AxTCapture` altına gider. Pencere kapatılınca uygulama tepside kalır.

## Test

Ayrıntılı liste: [docs/TEST_LISTESI.md](docs/TEST_LISTESI.md).

- `scripts\kontrol.bat` — `npm run build` ve tüm Rust birim testleri (`scripts\kontrol.log`).
- `scripts\canli-test.bat` — gerçek ekran/ses ve gerçek dosyalarla uçtan uca testler: tampon → klip → oturum, bağlı klasör/yedek disk, editör ses miksi ve dönüştürme, Supercut / Son Silinenler / yeniden bağlama / maçlara bölme / yedekleme, üretilen videoların ffprobe özeti (`scripts\canli.log`).
- Uygulama içinde: Ayarlar → Hakkında → **Önizleme performans testi** (1080p, 5 katman + 3 efekt, hedef 60 FPS) ve **Ses yükü testi** (4 iz, hedef < %10 işlemci).

Tek tek çalıştırmak için (src-tauri içinde):

```bash
AXT_LIVE_TEST=<geçici klasör> cargo test --lib replay_clip_and_session_end_to_end -- --nocapture
AXT_LIVE_TEST3=<geçici klasör> AXT_SAMPLE_CLIP=<çok izli mp4> cargo test --lib phase_m_features_end_to_end -- --nocapture
```
