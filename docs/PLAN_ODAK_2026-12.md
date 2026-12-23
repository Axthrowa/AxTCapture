# AxT Capture — Odak Planı (Aralık 2026)

> Hazırlanma: 22.12.2026 · Kaynak: `d1-ffmpeg-bundle` @ `068b920` üzerinde kod taraması (kayıt hattı, olay algılama, güvenlik/hata denetimi).
> İlişki: `AXT_CAPTURE_GELISTIRME_PLANI_OPUS55.md` (ürünleşme planı) geçerli kalır. Bu belge onu **beş hedefe göre yeniden sıralar** ve taramada çıkan somut bulguları görev yapar. Eski plandaki görev kimlikleri (S1, G4, C4, M8 …) parantez içinde anılır; çalışma kuralları (§0) aynen geçerlidir.
> Hiçbir şey çalıştırılıp ölçülmedi. "(doğrulanmadı)" yazan maddeler yalnızca kod okumasına dayanır; görev başında bir çalışma testiyle teyit edilir.

## Hedefler

| # | Hedef | Ölçüt |
|---|---|---|
| H1 | Çok az kaynak | Oyun açıkken FPS kaybı ≤ %3 (NVENC), uygulama + ffmpeg işlemci ≤ %3; tepside oyun yokken işlemci < %0,5, bellek < 60 MB, GPU kodlayıcı boşta |
| H2 | Kaliteli ama küçük klip | 1080p60, 30 sn klip ≤ 25 MB ve VMAF ≥ 93 (hedef; Q1 ölçümüyle kesinleşir). AMF/QSV dosyaları aynı kalitede NVENC'in en çok %15 üstünde |
| H3 | Ölüm/asist/öldürme algılama | Resmi kaynağı olan oyunlarda (CS2, Dota 2, LoL, RL, PUBG, War Thunder, Minecraft) fikstür testlerinde %100; ekran tabanlı oyunlarda kullanıcının kendi kliplerinde kesinlik ≥ %95, yakalama ≥ %90 |
| H4 | Güvenlik | §A'daki tüm yüksek ve orta bulgular kapalı; her biri için gerileme testi |
| H5 | Hatasız ve daha iyi arayüz | §B'deki bulgular kapalı; render hatası uygulamayı boşaltmıyor; 5.000 klipli kütüphane 60 fps kayıyor |

Hedef dışı (şimdilik): ses imzasıyla öldürme algılama, gerçek bellek içi tampon, JSON → SQLite göçü (M7), TypeScript geçişi (M9), İngilizce arayüz.

---

## FAZ 0 — Açık PR yığınını birleştir (önce bu)

Sekiz PR açık, hiçbiri `features-2.4.0`'da değil. `s1`, `s2`, `g1`, `g2`, `g3` şu anki dalda **yok**: HEAD'de hâlâ `csp: null`, asset kapsamı `"**"` (`src-tauri/tauri.conf.json:27,35`), düz `fs::write`, milisaniye kimlikleri var. Eski plandaki "✅ tamam" işaretleri yalnızca kendi dalları için doğru.

| Kimlik | İş | Kabul |
|---|---|---|
| P0 | ✅ **Tamam (22.12.2026):** sekiz PR `features-2.4.0`'a birleşti (`7fc2507`). Çakışmalar: `engine/mod.rs` (G1), `Cargo.toml` ve `engine/store.rs` (G3). Ek düzeltme `df43a3e`: S1 yedekleri G3 göçünden sonra düz sırları `settings.json.bak1`'de bırakıyordu; göç sonrası yedekler siliniyor. Yerelde doğrulandı: `npm run build`, `cargo test --lib` (128 geçti), `cargo clippy --all-targets` (hata yok, 72 uyarı), yasaklı çağrı denetimi temiz. **GitHub Actions koşmadı** (hesapta ödeme / harcama sınırı hatası). | `features-2.4.0` üzerinde CI yeşil; `tauri.conf.json`'da CSP tanımlı ve kapsam dar; `fs_atomic.rs` var |
| P1 | `docs/TEST_LISTESI.md` elle turu (G1 kütüphane/bağlı klasör/editör önizleme, G3 gerçek webhook, D1 temiz makine) | Liste işaretli; kalan "elle test bekliyor" notu yok |

Bu faz bitmeden aşağıdaki hiçbir dal açılmaz; yoksa her görev aynı çakışmaları yeniden yaşar.

**Ek (22.12.2026) — PR #9 birleşti (`9bb6d96`):** `cursor/pubg-assists-and-4k-replay` dalı güncel tabana taşındı. Aşağıdaki maddelerin durumu buna göre değişti (yerelde 135 test geçti; gerçek oyunla denenmedi):

| Madde | Durum | Kalan |
|---|---|---|
| B2 `games_open()` | ✅ kapandı | — |
| E1 aynı yükte öldürme + asist | 🟡 yarım | Öldürme + **ölüm** aynı yükte hâlâ kayboluyor; yük başına olay listesi yapılmadı |
| E9 PUBG asist | 🟡 yarım | Replay kuralı bitirenin takım arkadaşı mı rakip mi olduğuna bakmıyor; skor tablosuyla doğrulanmalı |
| B4 ana iş parçacığı | 🟡 yarım | `trim_clip`, `delete_clip`, `copy_clip_file`, `test_microphone` |
| A7 GSI dinleyicisi | 🟡 yarım | `Origin` reddi var; belirteç, gövde sınırı, toplam süre sınırı yok |
| R7 dışa aktarma | 🟡 yarım | ffprobe'lar paralel; hâlâ segment başına bir ffprobe ve iki geçiş |
| R8 ağır işler | 🟡 yarım | İşler sıralı; öncelik sınıfı hâlâ NORMAL |
| Q5 AV1 → AV1 | ⛔ açık | Denetim hâlâ yalnızca `settings.encoder`'a bakıyor |

**2.8.0 ilk iki grup (22.12.2026) — `features-2.4.0`'a birleşti (PR #10–#14):** B1 (`b1-rename-collision`), A1 + A6 (`a1-safe-restore`), A3 (`a3-remaining-secrets`), A7 (`a7-gsi-token`), E1–E6 (`e1-missed-deaths-assists`). Yerelde birlikte 149 test geçti. A7 ve E1–E6 gerçek maçta denenmedi. **2.8.0'da kalan:** A2, A4, A5, B3–B7, B11, E7–E10; ayrıca Dota'da tek yükte iki öldürme tek sayılıyor.

**2.8.0 kalan maddeler (22.12.2026) — `features-2.4.0`'a birleşti (PR #15–#17, `3b2d1e6`):** `a2-a4-a5-hardening` → `b3-b7-b11-reliability` → `e7-e10-detection`. Üçü birlikte 171 test, clippy hatasız, arayüz derlemesi temiz. Çalışan uygulamada ve gerçek oyunda denenmedi. Plandan ayrılan kararlar ve bulgular:

- **B3:** Uygulamanın kendisi iş nesnesine alınmadı; alınsaydı uygulamadan açılan tarayıcı da onunla kapanırdı. Yalnızca ffmpeg, ffprobe ve whisper bağlı.
- **B5:** Ek hata bulundu: çöp temizliği sürerken silinen klibin çöp kaydı kayboluyordu. Düzeltildi.
- **B11:** `Timeline.jsx` sızıntısı yok; dinleyiciler bırakma olayında kalkıyor (sayı farkı satır sayımındandı).
- **E7:** CS2 `allplayers` verisini yalnızca izleyiciye yolluyor (Valve wiki); clutch olayı kaldırıldı.
- **E9 PUBG:** Bilgisayardaki bütün Steam hesapları "ben" sayılıyordu. Yerel 20 maçta 48 öldürmenin 10'u takım arkadaşınındı; artık yalnızca maçı kaydeden sayılıyor (38). Dereceli maçta oyun `PUBG.replayinfo` dosyasını boş yazıyor, replay'den olay okunamaz.
- **E9 kalan:** War Thunder ve Minecraft yalnızca İngilizce oyun dilinde çalışır; ayarlarda belirtildi.

---

## FAZ A — Güvenlik (H4)

| Kimlik | Önem | Bulgu | Düzeltme | Kabul |
|---|---|---|---|---|
| A1 | Yüksek | `ffmpeg_dir` ayarı herhangi bir klasörden `ffmpeg.exe` çalıştırır (`ffmpeg.rs:24-30`); `backup_restore(with_settings)` ile hazırlanmış bir `.axtbackup` bunu UNC yola çevirebilir (`engine/backup.rs:151-155`) | Geri yüklemede yol/URL alanlarını alma; UNC reddet; klasör yalnızca yerel seçiciden gelsin; açılışta ikili `-version` denetimi | Hazırlanmış yedek testi: `ffmpeg_dir` değişmez |
| A2 | Yüksek | Whisper ikilisi `releases/latest`'ten, modeller de özet/imza denetimsiz indirilip çalıştırılıyor (`editor.rs:538-568,582-599`) | Sürümü ve SHA-256'yı sabitle; `assets::download_to` yolunu kullan | Yanlış özetli indirme reddedilir (birim testi) |
| A3 | Yüksek | Beş sır düz `settings.json`'da, webview'a dönüyor, yedeğe giriyor. G3 üçünü kapsar; **`obs_password` ve `youtube_client_secret` yeni** (`models.rs:275,283`) | Beşi de keyring; `snapshot()` ve yedekte maskele (G3'ün devamı) | Göç sonrası `settings.json` ve `.axtbackup`'ta beş alan yok |
| A4 | Yüksek | Tüm komutlar tüm pencerelere açık (`capabilities/default.json:4`) | `overlay` için ayrı, en az yetkili capability (G4) | Kaplama penceresi ayar kaydedemez, dosya silemez |
| A5 | Orta | Yol alan komutlarda izinli-kök denetimi yok: `open_folder` rastgele yolu `explorer.exe`'ye verir ve klasör oluşturur (`lib.rs:458-473`), `reveal_file`, `test_hud_detect`, `test_screen_trigger`, `editor_probe` rastgele yol/protokolü ffmpeg'e verir | Tek `ensure_in_roots()` yardımcısı + ffmpeg girdilerinde `-protocol_whitelist file` (G4) | `..\` ve mutlak yol denemeleri hata döner (birim testi) |
| A6 | Orta | Yedek geri yükleme `clip.path` / `thumbnail_path`'e güveniyor; sonraki silme rastgele dosyayı siler (`engine/backup.rs:84-96`) | Yalnızca çıktı/bağlı kökler altındaki yolları kabul et | Kök dışı yollu yedek testi: kayıt atlanır |
| A7 | Orta | GSI dinleyicisi 127.0.0.1'e bağlı ama kimlik doğrulama, gövde sınırı ve toplam süre sınırı yok (`telemetry.rs:158-235`). Yerel herhangi bir süreç ya da web sayfası sahte öldürme/ölüm gönderebilir | Yazılan cfg'nin `auth` bloğuna rastgele belirteç, doğrula; 1 MB sınır; toplam süre sınırı | Belirteçsiz istek 401; 2 MB gövde reddedilir |
| A8 | Orta | PowerShell dizeleri yol/metinden kuruluyor, yalnızca `'` kaçırılıyor (`engine/store.rs:7-10,113`, `cloud.rs:451-454`, `audio_mix.rs:22`) (enjeksiyon doğrulanmadı) | PowerShell'i kaldır: `IFileOperation` (S3), Win32 pano, yerel diyalog. Kalan yerde değer ortam değişkeniyle geçsin | `grep -rn powershell src-tauri/src` yalnızca gerekçeli satırlar |
| A9 | Orta | `run_as_admin` açıkken yükseltilmiş uygulama, kullanıcının yazabildiği yerlerden ikili çalıştırır (`elevate.rs:66-80`) | Yükseltilmişken yalnızca paketli ikililer; özel `ffmpeg_dir` ve app-data whisper yok sayılır | Birim testi: yükseltilmiş modda çözücü "bundled" döner |
| A10 | Orta | Son 20 sesli komutun mikrofon WAV'ı ve dökümü `%TEMP%`'te kalıyor (`voice.rs:178,191-199`) | Varsayılan kapalı; yalnızca hata ayıklama bayrağıyla | Normal kullanımda `%TEMP%`'te WAV yok |
| A11 | Düşük | Paket `sha256`'sı isteğe bağlı (`assets.rs:151`); paylaşım/S3/webhook `http://` kabul ediyor (`cloud.rs:385-405`); otomatik başlatma değeri tırnaksız (`lib.rs:1126`); ffmpeg PATH yedeği ikili yerleştirmeye açık (`ffmpeg.rs:34`); ses TCP köprüsünde ilk bağlanan kazanır (`capture.rs:547`) | Özet zorunlu; yalnızca `https://`; yolu tırnakla; paketli sürümde PATH yedeğini kapat; köprüde tek seferlik belirteç | Her biri için küçük test |
| A12 | — | Hile karşıtı kural temiz (altı yasaklı çağrıdan eşleşme yok). | CI denetimine çevir (G5) | Yasaklı çağrı eklenince CI kırmızı |

Temiz çıkanlar (iş yok): güncelleyici imzayı doğruluyor; `fetch-ffmpeg.ps1` SHA-256 denetliyor; ön yüzde `innerHTML`/`eval` yok; LoL'deki sertifika gevşetmesi yalnızca `127.0.0.1:2999`.

---

## FAZ B — Hatalar (H5)

| Kimlik | Önem | Bulgu | Düzeltme |
|---|---|---|---|
| B1 | Yüksek (veri kaybı) | Klibi var olan bir ada yeniden adlandırmak diğer klibin dosyasını ezer (`engine/library.rs:494-499`; doğrulandı) | `dest.exists()` ise sonek ekle; test |
| B2 | Yüksek | `share::games_open()` oyun değil **herhangi bir pencere** varsa `true` döner (`share.rs:59-61`; doğrulandı). Gece sıkıştırma, toplu sıkıştırma, puanlama, ertelenmiş yükleme ve Discord gönderimi çoğu masaüstünde hiç çalışmaz | `playing()` (`lib.rs:231`) kullan; test |
| B3 | Orta | Yalnızca kayıt ffmpeg'i "kapanınca öldür" işine bağlı; editör, montaj, sıkıştırma, supercut, whisper çocukları çökmede yetim kalır; `.status()` çağrılarında zaman aşımı yok | Açılışta uygulamanın kendi sürecini Job Object'e koy (M3 ile birlikte zaman aşımı) |
| B4 | Orta | Eşzamanlı komutlar ana iş parçacığını kilitler: `export_edit`, `trim_clip`, `pick_folder`, `test_microphone`, `copy_clip_file`, `delete_clip` | `async` + `spawn_blocking` |
| B5 | Orta | Kilit yavaş G/Ç boyunca tutuluyor: `delete_clip` (çapraz birim kopyada), `editor_render_chunk` (ffmpeg stdin) | Kilidi G/Ç'den önce bırak |
| B6 | Orta | Disk dolma koruması yok; oturum segmentleri hiç budanmıyor (`engine/worker.rs:613-625`) | Boş alan eşiğinde kaydı durdur + uyarı |
| B7 | Orta | YouTube/Discord yüklemesi klibin tamamını belleğe okur (`youtube.rs:53`, `share.rs:18`) | Akış olarak gönder |
| B8 | Orta | Kick dinleyicisi async görev içinde `reqwest::blocking` çağırıyor; ilk kullanımda çökebilir (doğrulanmadı). `!klip` için hız sınırı yok | Async reqwest, `spawn_blocking`, bekleme süresi |
| B9 | Orta | OBS devri obs-websocket uç noktasına HTTP POST atıyor; büyük olasılıkla çalışmıyor (doğrulanmadı) | v5 el sıkışmasını yaz ya da özelliği kaldır — karar kullanıcıda |
| B10 | Düşük | `export_edit` `speed`/`zoom` doğrulamıyor (0/NaN süzgece gider); `record.rs:120` monitör yoksa panikler; üretimde 13 `unwrap/expect` | Aralık denetimi; hataya çevir |
| B11 | Orta | Ön yüz: ErrorBoundary yok (render hatası boş ekran); `bridge.js:555-561` üç dinleyiciyi hiç kaldırmıyor; `editor/api.js:58-76` dinleyici yarışı; `Timeline.jsx` 18 ekleme / 14 kaldırma | Kök ErrorBoundary; temizleme düzeltmeleri |
| B12 | Düşük | "RAM tampon" seçeneği aslında `%TEMP%\axt_buffer`'a yazıyor; arayüz "Sıfır Disk Aşınması" diyor (`SettingsView.jsx:891-898`) | Etiketi doğru yaz ("Geçici klasör") |
| B13 | Düşük | Kalıntılar: `src-tauri/test_process.rs`, `scripts/probe.bat` sabit yol, `engine/mod.rs:1214,1222` testleri çözücüyü atlayıp sessizce geçiyor | Sil / çözücüye bağla (D6) |

---

## FAZ E1 — Algılama hataları (H3; ucuz, etkisi büyük — özellik eklemeden önce)

Bugün ölüm ve asist kaçmasının asıl nedeni eksik özellik değil, şu hatalar:

| Kimlik | Bulgu | Düzeltme |
|---|---|---|
| E1 | **GSI yükü başına tek olay.** CS2 (`telemetry.rs:346-385`; doğrulandı) ve Dota (`:571-583`) if/else zinciri kullanıyor; aynı yükte öldürme + asist/ölüm gelirse yalnızca öldürme çıkar, kalanı yutulur | Yük başına olay listesi döndür |
| E2 | CS2 ölümü yalnızca `health==0 && prev>0` ile tetikleniyor; `deaths` sayacı saklanıyor ama karşılaştırılmıyor. GSI doğrudan izlenen oyuncuya geçerse ölüm kaçar | `deaths` artışını da tetikleyici yap |
| E3 | LoL: tek başarısız istek (500 ms) `seen`'i temizliyor, sonraki yoklama maçtaki **tüm eski olayları yeniden** yayınlıyor (`:648-651`); maç ortasında bağlanınca da aynı | `seen`'i maç boyunca koru; ilk yoklamada geçmişi yalnızca kaydet |
| E4 | Öğretilmiş ölüm tetikleyicileri sessizce atlanıyor: katalogdaki `default_on=false` uygulanıyor (`models.rs:699-701`) | Kullanıcının öğrettiği tetikleyici açık sayılır |
| E5 | Asist, `SHOOTER` listesinde yok (`auto_events.rs:50`); Apex, OW2, R6, BF6, Rivals, Finals, CoD, Deadlock, Delta Force ve Fortnite'ta arayüzden seçilemiyor | Kataloğa ekle |
| E6 | PUBG: replay `"win"` yayınlıyor, katalog kimliği `chicken_dinner`; oyun başına olay listesi oluşunca zafer hiç kliplenmiyor | Kimliği eşle |
| E7 | Dota aegis hiç tetiklenemez: cfg `items` istemiyor (`:870-876`). CS2 clutch `allplayers` gerektiriyor; oyuncuya gönderilmiyor olabilir (doğrulanmadı) | cfg'ye `items`; clutch'ı oyuncu verisinden türet ya da kaldır |
| E8 | Kaynak sağlığı: `feed_silent` kalp atışlarını saymıyor (sessiz ama sağlıklı maç "ölü" sayılır); GSI portu bağlanamazsa dinleyici yeniden denemeden çıkar (`:148-153`); normal modda kullanıcıya uyarı yok | Kalp atışını say; yeniden dene; "X dakikadır olay gelmiyor" uyarısı |
| E9 | Rocket League: "ben patlatıldım" (ölüm) yok; `me` kamera hedefinden alınıyor, izleyicide değişebilir. War Thunder ve Minecraft yalnızca İngilizce ifadeler; Minecraft yalnızca `%APPDATA%\.minecraft`; PUBG kimliği yalnızca Steam64 | RL ölüm olayı; dil tabloları; özel başlatıcı klasörü ayarı |
| E10 | Test: LoL ve Dota için hiç test yok; CS2 testlerinde ölüm/asist doğrulaması yok; `src-tauri/tests/fixtures` yok | Fikstürler + "girdi → olay listesi" testleri (C4). E1–E7'nin her biri önce kırmızı testle başlar |

---

## FAZ R — Kaynak kullanımı (H1)

| Kimlik | Bulgu | İş | Kabul |
|---|---|---|---|
| R1 | Ölçüm yok | Ölçüm betiği: PresentMon ile kayıt açık/kapalı FPS, uygulama + ffmpeg işlemci/GPU/bellek, tepside boşta değerler. Sonuç `docs/OLCUM.md`'ye | Taban çizgisi yazılı; sonraki her R/Q görevi öncesi-sonrası sayı verir |
| R2 | **`capture_without_game` varsayılanı `true`** (`models.rs:1002`; doğrulandı): oyun yokken masaüstü kesintisiz yakalanıp kodlanıyor. En büyük boşta maliyet | Yeni kurulumda varsayılan `false`; mevcut kullanıcıda ayar korunur, bir kez bilgi notu | Oyun yokken ffmpeg süreci yok |
| R3 | Algılama: her kapanan segmentte (2 sn) HUD için bir + **tetikleyici başına bir** ffmpeg, yazılım çözümüyle aynı kareleri yeniden çözüyor (`worker.rs:475-543`). Öldürme+ölüm+asist = 3 süreç | Segment başına **tek** çözme; tüm bölgeler tek süreçte kırpılır, eşleştirme Rust'ta. Sonraki adım (deneme): kayıt ffmpeg'inden ikinci, küçük, gri bir çıkış borusu — süreç başlatma tamamen kalkar | Tetikleyici sayısından bağımsız ≤ 1 kısa süreç / segment |
| R4 | Tepsiye kapatma yalnızca `window.hide()` (`lib.rs:1743-1751`); WebView2 ve kaplama webview'ı yüklü kalır | Tepsideyken ana pencereyi yok et, açılınca yeniden oluştur; kaplamayı ilk kullanımda oluştur | Tepside bellek hedefi (H1) |
| R5 | Yoklamalar: durum 1,5 sn'de iki `invoke` (`App.jsx:95`); depolama yoklamaları (`App.jsx:46`, `Chrome.jsx:102`) ve kaplamanın 5 sn'lik tam anlık görüntüsü `document.hidden` denetimsiz; `library-changed` beş istek tetikliyor | Durumu olayla it; yoklamaları gizliyken durdur; tek toplu istek | Pencere gizliyken ön yüzden `invoke` yok |
| R6 | Arka uç döngüleri: işçi her 100 ms'de tüm ayarları kopyalıyor (`worker.rs:270,644`); Minecraft günlüğü 700 ms'de oyun kapalıyken de açılıyor (`minecraft.rs:105`); Discord döngüsü yapılandırılmamışken de tam kopya alıyor; `cleanup.rs:44` `clips.json`'ı 60 sn'de bir yeniden okuyor | `Arc` anlık görüntü; oyuna göre kapıla; bellekteki listeyi kullan | Boşta işlemci hedefi (H1) |
| R7 | Dışa aktarma iki geçiş + **segment başına bir ffprobe** (`capture.rs:1311-1366`); 1 saatlik oturum ≈ 1.800 ardışık ffprobe; kayıt işçisinde eşzamanlı ve normal öncelikte | Tek geçiş (concat + giriş/çıkış noktası); süreleri segment listesinden al; ayrı iş parçacığı, düşük öncelik | 30 sn klip kaydı < 1 sn; ffprobe çağrısı 0 |
| R8 | AV1 dönüştürme, sıkıştırma ve dışa aktarma NORMAL öncelikte | `BELOW_NORMAL` + yalnızca `playing()` yanlışken | Oyun açıkken ağır iş başlamaz |
| R9 | PowerShell süreçleri: geri dönüşüm (dosya başına), pano, GPU listesi, diyaloglar, mikrofon testi; kalite panelinde 2 sn'de bir `nvidia-smi` | Win32 çağrıları (A8/S3 ile aynı iş); `nvidia-smi` aralığını 5 sn yap | PowerShell süreci açılmaz |
| R10 | Ses gönderim kuyruğu sınırsız (`capture.rs:879`); ffmpeg takılırsa bellek büyür | Sınırlı kuyruk, taşınca en eskiyi at + say | 4 saatlik testte bellek sabit |
| R11 | QSV, filigran, kamera kaplaması, HDR ve CPU kodlama kareyi işlemciye indiriyor (`capture.rs:586-623`); HDR ton eşleme kare başına işlemcide float32 | Ölç (R1), sonra karar: QSV için sıfır kopya yolu, HDR'de ton eşlemeyi dışa aktarmaya taşıma | R1 sayılarına göre ayrı görev |

---

## FAZ Q — Kalite / boyut (H2)

| Kimlik | Bulgu | İş | Kabul |
|---|---|---|---|
| Q1 | Kararlar ölçüme dayanmalı (kodda VMAF notları var, düzenek yok) | Betik: sabit örnek oyun görüntüleri × argüman kümeleri → boyut, VMAF, kodlama hızı tablosu. VMAF için ayrı geliştirici ffmpeg'i (paketli LGPL derlemede `libvmaf` olmayabilir) | Tablo `docs/OLCUM.md`'de; aşağıdaki her değişiklik bu tabloyla gerekçelenir |
| Q2 | **AMF ve QSV'de CQ yok sayılıyor** (`capture.rs:155-173`; doğrulandı): durağan sahnede bile hedef bit hızını kovalıyor, dosyalar NVENC'ten büyük | AMF ve QSV'de sabit kalite modu + üst sınır. Bayrak adları paketli ffmpeg 8.1'in `-h encoder=` çıktısından alınır | H2'deki %15 ölçütü |
| Q3 | NVENC'te B-kare, ileri bakış, zamansal AQ ayarlanmamış; 1 sn'de bir zorunlu anahtar kare bit harcıyor ama HUD algılama buna bağlı | A/B ölç ve kazananı al. Anahtar kare aralığını R3'ün ikinci adımından sonra 2 sn yap | Aynı VMAF'ta ölçülen boyut düşüşü tabloda |
| Q4 | Kodlayıcı `-encoders` listesinden seçiliyor, donanım testinden değil; AV1 yalnızca `av1_nvenc` deneniyor | 1 sn'lik gerçek kodlama denemesiyle seç, sonucu önbelleğe al; AV1'i AMF/QSV'de de dene; donanım AV1 geçiyorsa öner | Listede olup donanımda olmayan kodlayıcı seçilmez |
| Q5 | `use_av1` + otomatik kodlayıcıda yakalama zaten AV1 iken klip **yeniden AV1'e** çevriliyor (`lib.rs:271`) | Kaynak kodeğini denetle | Aynı kodek için dönüştürme başlamaz |
| Q6 | Ön ayarlar kodek belirlemiyor; `qualityWarnings` HEVC/AV1'e H.264 eşiklerini uyguluyor (`MedalExtras.jsx:15-40`) | Ön ayarlar kodeğe göre CQ; eşikler kodeğe göre | Uyarılar HEVC'de yanlış alarm vermez |
| Q7 | Gece sıkıştırma B2 yüzünden çalışmıyor; kodlayıcı başarısız olursa yedek yok; LGPL derlemede `libx265` büyük olasılıkla yok (doğrulanmadı) | B2 sonrası: donanım kodlayıcı zinciri, yoksa atla ve bildir | Sıkıştırma gerçekten çalışır; sonuç ≥ %15 küçükse tutulur |
| Q8 | Paylaşımda boyut hedefi yok | "Boyuta sığdır" dışa aktarma (ör. 10 MB / 50 MB): süreden bit hızı hesapla, gerekirse çözünürlük düşür | Çıktı hedefin altında, tek tık |

---

## FAZ E2 — Algılamayı genişlet (H3)

Bugün kutudan çıktığı gibi yalnızca 7 oyun gerçek olay veriyor; 18 katalog oyunu kullanıcı öğretene kadar hiçbir şey algılamıyor; 27 bilinen oyunun katalog kaydı yok.

| Kimlik | İş | Kabul |
|---|---|---|
| E11 | **Ekran algılama güvenilirliği** (`worker.rs:459-545`): yalnızca en yeni segment taranıyor (tarama meşgulken segment atlanır); tarama iş parçacığı panikleyince algılama kalıcı durur; olay 2–4 sn geç damgalanıyor; 6 sn bekleme içindeki öldürmeler kayboluyor (2K/3K bozulur) | Sıralı kuyruk; panik koruması; olay kare zamanıyla damgalanır; aynı tetikleyicide ardışık eşleşmeler sayılır |
| E12 | `GameEvent`'e zaman damgası ve güven alanı (`telemetry.rs:13`) | Klip ön/son süreleri olay anına göre; düşük güvenli olay yalnızca yer imi |
| E13 | **Klipten öğretme sihirbazı:** kullanıcı kendi klibinde anı ve bölgeyi işaretler (öldürme, ölüm, asist ayrı), 3 örnekten şablon çıkar, kütüphanedeki kliplerde denenir ve kesinlik/yakalama gösterilir | Kullanıcı 2 dakikada bir oyun için üç olayı öğretir; rapor H3 ölçütünü gösterir |
| E14 | **Hazır şablon paketleri:** VALORANT, Apex, Fortnite, OW2, R6, CoD, BF6, Rivals, Finals, Deadlock, Delta Force için öldürme + ölüm + asist; çözünürlük ve HUD ölçeğine göre normalleştirilmiş. Gerçek oyun görüntüsü gerekir — kullanıcının klipleri ya da E13 ile üretilen paketlerin paylaşımı (U10/U13) | Paket yüklü oyunda öğretme gerekmeden olay gelir |
| E15 | Resmi kaynaklar: PUBG resmi telemetri API'si (asist dahil, maç sonrası), Fortnite replay ayrıştırma (U12), CS2 `.dem` çözümlemesini (`demo.rs`, kurban ve asist var) maç sonrası **kaçan olayları oturum kaydından kliplemek** için kullan | Canlı kaçan ölüm/asist maç sonunda tamamlanır |
| E16 | Katalogsuz 27 oyun için en azından ölüm/öldürme öğretme girişi; arayüzdeki ayrı kısa oyun listesi (`bridge.js:161`) katalogla tek kaynağa iner | Tek oyun listesi; her bilinen oyunda öğretme açık |

Kural değişmez: bellek okuma, enjeksiyon, kanca yok. Kaynaklar yalnızca resmi API, oyunun yazdığı dosyalar, kendi karelerimiz ve ses.

---

## FAZ UI — Arayüz (H5)

Görsel yön (karar, 22.12.2026): **mevcut koyu + limon yeşili stil korunur ve cilalanır**; baştan tasarım yok. Düzen, gezinme ve ekran yapısı aynı kalır; işler tutarlılık, hız ve okunabilirlik üzerinedir:

| Kimlik | İş | Kabul |
|---|---|---|
| UI1 | Temel: kök ErrorBoundary (B11); anlamsal renk belirteçleri (bugün `slate`/`indigo` adları başka tonlara eşlenmiş ve `index.css`'te beyaz yazıyı zorla koyulaştıran seçiciler var); ortak Düğme / Anahtar / Satır / Diyalog / Bildirim bileşenleri (`pages/settings`'teki `Row`, `Toggle`, `Choice` buraya taşınır) | Renk hilesi seçicileri silinir; yeni ekranlar yalnızca ortak bileşen kullanır |
| UI2 | Kütüphane: sanal liste (`ClipLibrary.jsx:544,550`, `LibraryView.jsx:141`); üzerine gelince önizleme; oyun ve olay türü (öldürme/ölüm/asist) süzgeç çipleri; toplu işlemler | 5.000 klipte 60 fps kaydırma |
| UI3 | İlk çalıştırma sihirbazı (D4): kodlayıcı testi (Q4), monitör, ses, klasör, kısayol, 5 sn deneme klibi | Sihirbaz sonunda deneme klibi kütüphanede |
| UI4 | Ayarlar: `SettingsView.jsx` (1.735 satır) panellere bölünür (M10); ayarlarda arama; Basit / Gelişmiş görünüm; yanıltıcı etiketler düzeltilir (B12) | 800 satırı aşan dosya yok; sık kullanılan 8 ayar ilk ekranda |
| UI5 | Otomatik klip ekranı: oyun başına durum rozeti ("çalışıyor" / "config eksik" / "öğretilmedi" / "olay gelmiyor"), tek tık kurulum, canlı olay günlüğü, E13 sihirbazına giriş | Kullanıcı bir oyunun neden klip almadığını bu ekrandan görür |
| UI6 | Tek "İşler" paneli (M6): dışa aktarma, sıkıştırma, yükleme, montaj; ilerleme ve iptal | Tüm uzun işler tek yerde |
| UI7 | Sahte HTTP katmanını kaldır (`bridge.js`, M8); durum olayla gelir (R5) | `bridge.js` < 100 satır |
| UI8 | Erişilebilirlik: tam klavye gezinme, görünür odak halkası, kontrast, azaltılmış hareket (U18) | Fare olmadan klip bul, aç, kırp, paylaş |

---

## Sıra ve sürümler

| Sürüm | İçerik | Kapı |
|---|---|---|
| 2.8.0 | Faz 0 → A1–A7 → B1–B7, B11 → E1–E10 | CI yeşil; yüksek önemli güvenlik bulgusu yok; fikstür testleri geçiyor |
| 2.8.1 | R1 → R2, R3 (ilk adım), R5–R8 → Q1 → Q2, Q4, Q5, Q7 | H1 ve H2 ölçütleri `docs/OLCUM.md`'de sayıyla karşılanmış |
| 2.8.1 durum (22.12.2026) | `features-2.4.0`'a birleşti (PR #18–#20, `91d5331`). 184 test geçti | Kapı **açık**: H1 kullanıcı ölçümü bekliyor, H2 karşılanmadı |
| Q3 durum (22.12.2026) | 3.0.0'dan öne alındı, PR 21 birleşti. HEVC %6–13 küçüldü | H2 hâlâ karşılanmadı; 2 sn'lik anahtar kare R3'ün ikinci adımını bekliyor |
| 2.9.0 | E11–E13, E16 → UI1, UI2, UI4, UI5 → A8–A12, B8–B10, B12–B13, R4, R9–R10 | Kullanıcı bir oyunu 2 dakikada öğretiyor; kütüphane 5.000 klipte akıcı |
| 2.9.0 durum (22.12.2026) | E11, E12: PR 22 birleşti. **E17** (yeni bulgu): PUBG algılayıcısı kendi yere yıkılmanı ve mağaza ekranını "yere yıkma" sayıyordu, ölümü bildirmiyordu; düzeltildi, PR 23 birleşti. E13: PR 24 birleşti. E16: PR 25 birleşti. UI1: PR 26 birleşti. UI2: PR 27 birleşti. UI4: PR 28 birleşti (ayarlar için; editörde 800 satırı aşan 3 dosya duruyor). UI5: PR 29 birleşti. A9–A11: PR 30 birleşti (`b73536b`). A12: zaten CI denetiminde. A8, R9: PR 31 birleşti (`357a27e`; dosya adından komut çalışması doğrulandı, kapandı). B8, B10, B13: PR 32 birleşti (`0f768c6`; Kick komutu hiç çalışmıyordu: görev çöküyordu ve sohbet anahtarı eskiydi). B12: daha önce düzelmiş. R4, R10: PR 33 birleşti (`e7a5fe3`; tepside WebView2 210 MB → 6 MB). Kalan: B9 (karar bekliyor) | Eldeki 5 klipte doğru; öldürme içeren klip yok, öldürme algılaması gerçek görüntüyle sınanmadı. E13: 6 CS2 klibinde ölüm doğruluk 13/13, yakalama 13/15. E16: 52 bilinen oyunun hepsi tek listede, öğretme açık; gerçek oyunda denenmedi |
| 3.0.0 | E14 (oyun görüntüsü bekliyor), E15 (CS2 demo: PR 34 birleşti (`7872eaa`), gerçek maçla denenmedi; PUBG telemetri API anahtarı ve Fortnite replay örneği bekliyor) → Q3 (bitti), Q6 (PR 35 birleşti, `d45f9c7`), Q8 (PR 36 birleşti, `130f450`), R11 (PR 37 birleşti, `dbbe9b9`) , UI3 (PR 38 birleşti, `208dc19`) → UI6 (PR 39 birleşti, `434e88b`), UI7 (PR 40 birleşti, `b0c18ef`; `bridge.js` 61 satır), UI8 (PR 41 birleşti, `42f89b6`). Kullanıcıyı bekleyen: B9, E14, E15 kalanı, Q4 AV1 varsayılanı, H1 ölçümü, H2 hedefi | H3 ölçütü; ilk klip < 2 dk |

Her görev = bir dal = bir PR; önce kırmızı test, sonra düzeltme. R ve Q görevlerinde PR açıklaması öncesi/sonrası ölçüm içerir.

## Kararlar (kullanıcıda)

1. ~~Arayüz yönü~~ — **karar verildi:** mevcut stil cilalanır. UI1 yalnızca belirteçleri ve ortak bileşenleri toplar; renk paleti, yazı tipi ve yerleşim değişmez.
2. ~~R2~~ — **yapıldı (2.8.1):** yeni kurulumda "oyun yokken kayıt" kapalı; mevcut kullanıcının ayarı korunur.
3. **B9:** OBS devri düzeltilsin mi, kaldırılsın mı? (Öneri: kullanan yoksa kaldır.)
4. **Q4:** donanım destekliyorsa AV1 varsayılan mı, yalnızca öneri mi? (Öneri: yalnızca öneri; paylaşım uyumu HEVC'de daha geniş.)
5. **E14:** hazır şablonlar için oyun görüntüsü kaynağı — hangi oyunları kendin oynuyorsun? Sıra buna göre.

## Doğrulanmayanlar

- H1 (oyunda FPS, tepside boşta yük) ölçülmedi: `scripts/olcum.ps1` kullanıcının çalıştırmasını bekliyor. Q2'nin AMD/Intel etkisi ölçülmedi (donanım yok).
- H2 ölçüldü ve karşılanmıyor (`docs/OLCUM.md`): Q3 sonrası varsayılan ayarda 30 sn klip 39–43 MB, "Dengeli"de 30–33 MB. Hedef değişikliği gerekir.
- A8 (PowerShell enjeksiyonu), B8 (Kick), B9 (OBS), E7 (clutch), Q7 (`libx265` yokluğu) çalışma testi ister.
- Taranmayanlar: `people.rs`, `demo.rs`, `pubg_replay.rs` ayrıştırıcılarının içi, editör/montaj performansı, CI/release iş akışlarının ayrıntısı.
