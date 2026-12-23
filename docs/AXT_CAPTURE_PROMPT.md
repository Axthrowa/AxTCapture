# AxT Capture — Tam Kapsamlı Geliştirme Promptu

> Bu belgeyi bir yapay zekâ kodlama asistanına olduğu gibi ver. Asistan, AxT Capture'ı Medal.tv düzeyinde (ve ötesinde) eksiksiz bir oyun klibi kaydetme + düzenleme uygulaması haline getirmek için gereken her şeyi buradan okur. Belge hem **mevcut durumu** hem **hedefi** hem de **kalan işleri** içerir.

---

## 0. Rolün ve görevin

Sen deneyimli bir masaüstü uygulama geliştiricisisin (Rust, Tauri 2, React 18, WebGL2, ffmpeg, Windows API). Görevin, `axt-capture` deposundaki **AxT Capture** uygulamasını aşağıdaki şartnameye göre geliştirmek, eksikleri tamamlamak ve her adımı test etmek.

Çalışma kuralları:

1. Önce depoyu oku; var olan kodu yeniden yazma, **genişlet**. Mevcut adlandırma, Türkçe arayüz metinleri ve dosya düzenine uy.
2. Her özelliği küçük, test edilebilir adımlarla ekle. Her adımdan sonra `npm run build` ve `cargo check` (src-tauri içinde) çalıştır; hata varsa düzelt.
3. **Telif/lisans kuralı:** Medal'ın (veya başka bir ürünün) kaynak kodunu, kurulum dosyalarındaki içerikleri, ses/GIF/yeşil ekran paketlerini, logolarını **kopyalama**. Özellikleri davranış olarak kendin yaz. Medya içerikleri kullanıcının kendi klasörlerinden gelir ya da uygulama tarafından üretilir (ör. sentezlenmiş ses efektleri).
4. Hile karşıtı (anti-cheat) sistemlerle çakışma: oyun süreçlerine **asla** bellek okuma/yazma, DLL enjeksiyonu, `PROCESS_VM_READ` açma yapma. Yalnızca resmi API'ler (GSI, Live Client Data), pencere başlığı/süreç adı ve ekran yakalama kullan.
5. Arayüz dili Türkçe; kod yorumları Türkçe olabilir, tanımlayıcılar İngilizce.

---

## 1. Teknoloji ve mimari

| Katman | Teknoloji |
|---|---|
| Kabuk | Tauri 2 (`src-tauri/`), tepside çalışma, tek örnek, global kısayollar |
| Arka uç | Rust: yakalama motoru, ses (WASAPI), ffmpeg süreç yönetimi, oyun telemetrisi |
| Ön yüz | React 18 + Vite + Tailwind (`src/`, giriş `src/main.jsx`) |
| Köprü | `src/bridge.js`: Rust verisini arayüz biçimine çevirerek okur ve yazar (çeviriler `src/lib/view.js`); çeviri istemeyen komutlar doğrudan `call` ile çağrılır. Canlı durum `live` olayıyla gelir. |
| Video | ffmpeg 8+ (`gfxcapture` filtresi, NVENC/AMF/QSV, yazılım x264 yedeği) |
| Editör motoru | WebGL2 (önizleme = dışa aktarma), WebCodecs `VideoEncoder` (H.264 Annex B), ses miksi ffmpeg |

Önemli dosyalar:

- `src-tauri/src/engine/` — durum, klip kütüphanesi, tampon/oturum yönetimi
- `src-tauri/src/capture.rs` — ffmpeg yakalama hattı, segmentler, küçük resim/süre
- `src-tauri/src/audio_mix.rs` — süreç bazlı oyun sesi, Discord, masaüstü, mikrofon
- `src-tauri/src/telemetry.rs`, `games.rs` — CS2/Dota 2 GSI, LoL Live Client, pencere tabanlı oyun algılama
- `src-tauri/src/editor.rs`, `editor_core.rs` — editör komutları (probe, ara kopya, dalga formu, film şeridi, render oturumu, ses miksi, projeler, kütüphane, whisper)
- `src/App.jsx`, `src/shell/*` — ana kabuk, kütüphane, klip görüntüleyici
- `src/editor/*` — tam ekran video editörü

---

## 2. Kayıt motoru (Recorder)

### 2.1 Mevcut olanlar (koru ve iyileştir)

- **Her zaman açık anlık tekrar (replay buffer):** Windows Graphics Capture → GPU ölçekleme → NVENC/AMF; 2 sn'lik mkv segmentleri; klip almak segmentleri yeniden kodlamadan birleştirir.
- **Tam oturum kaydı** (tamponla eşzamanlı), oturum içinde **yer imleri** (bookmark).
- **Ekran görüntüsü**, kısayollar: F7 ekran görüntüsü, F8 klip, F9 oturum, F10 yer imi (birleşik tuşlar desteklenir).
- **Ses:** oyun (süreç bazlı), Discord, masaüstü, mikrofon; ilk iz karışık, isteğe bağlı ayrı izler; gürültü bastırma, bas-konuş, mono mikrofon.
- **Monitör seçimi**, "Force Window Capture" (yalnızca oyun penceresi), imleç yakalama, filigran, HDR ton eşleme, AV1 seçeneği.
- **Giriş kaplaması** (klavye/fare/gamepad) ve canlı kaplama.
- **Otomatik oyun algılama** ve oyun değiştirme, sessize alınan oyunlar, özel oyun ekleme.
- **Depolama temizliği** (GB / gün sınırı, yalnızca uzun kayıtları sil), **Geri Dönüşüm Kutusu'na silme** (ayar: `useRecycleBin`).
- **Sesli klip** (eşik tabanlı), bildirim/sesler, yayıncı modu, başlangıçta açılma, tepsiye küçülme.

### 2.2 Eksikler — eklenecek

1. **Kalite hazırları:** Düşük (360p), Standart (720p), Yüksek (1080p), Özel. Özel modda çözünürlük 2160p'ye kadar; FPS **24 / 30 / 60 / 120 / 144**; bit hızı **3–100 Mbps** kaydırıcı; kodlayıcı seçimi (GPU / CPU) ve **GPU seçici** (çoklu GPU'da otomatik/manuel).
2. **Klip süresi kısayolları:** birden çok kısayol, her biri farklı uzunlukta (15 sn, 30 sn, 1 dk, 2 dk, 5 dk, özel).
3. **Oyun değiştirme kısayolu** (aktif oyun oturumunu elle değiştir).
4. **Oyun başına özel ayarlar:** oyun bazında kayıt modu (klip/oturum), kısayol geçersiz kılma, kalite, ses kaynakları; "varsayılana dön".
5. **Kamera kaplaması (webcam):** cihaz seçimi, önizleme, konum/boyut/kenar yuvarlama; kayıtta ffmpeg `dshow` girişi + `overlay`. Ayrıca kamerayı **ayrı iz** olarak kaydetme seçeneği (editörde bölünmüş ekran için).
6. **Uygulama başına ses seviyesi** ("Belirli uygulamalar" modu): listeden uygulama seç, her birine ayrı ses seviyesi.
7. **Disk dolarken yedek sürücü:** birincil disk dolarsa klipleri ikinci klasöre yaz.
8. **Harici kaydedici eşitleme:** OBS/ShadowPlay klasörlerini kütüphaneye bağlama (mevcut `sync_dir` ayarını çoklu klasöre ve "kütüphaneden kaldır" seçeneğine genişlet).
9. **Kayıt modu "uygulama açılınca ekran kaydı"** ve "oyun açılınca oyun kaydına geç".

### 2.3 Otomatik klip (Auto Clipping)

Mevcut: CS2 ve Dota 2 GSI, League of Legends Live Client (öldürme, ölüm, asist, ace, clutch, ejder/baron), olay öncesi/sonrası süre ayarı, oturum açıkken klip yerine yer imi.

Eklenecek (yalnızca resmi/okuma-güvenli kaynaklarla):

- Oyun başına **olay seçimi paneli** (hangi olaylar klip üretir), oyun başına klip uzunluğu.
- **Rocket League** (resmi Stats API / yerel soket), **Fortnite / Valorant / PUBG** için ekran tabanlı algılama: yakalanan kareden öldürme bildirimi bölgesinde şablon eşleme ya da OCR (yalnızca kendi kaydımızın kareleri; oyun belleğine dokunma). Yanlış pozitifleri azaltmak için güven eşiği ve bekleme süresi.
- **Ses tabanlı vurgu algılama** (opsiyonel): oyun sesindeki ani yükselmeler + mikrofonda bağırma → "olası an" yer imi.
- Algılanan her olay klibin **zaman çizgisi işaretlerine** (markers) yazılır.

---

## 3. Kütüphane ve klip görüntüleyici

Mevcut: Medal düzeninde ızgara, film şeridi zaman çizgisi, sürükleyerek kırpma, olay işaretleri, ←/→ ile klipler arası geçiş, DEL ile silme, favoriler, kişi etiketleme (Steam arkadaşları, CS2 GSI takım arkadaşları, LoL oyuncu listesi), otomatik başlıklar ("3K - Dust II"), harita/mod etiketleri, albümler, oyun/harita/kişi/etiket filtreleri, ekran görüntüleri, uzun kayıtlar, maç istatistikleri, montaj.

Eklenecek:

- **Izgara / liste görünümü** tercihi (hatırlanır), sıralama (tarih, süre, boyut, oyun), çoklu seçim + toplu işlemler (sil, albüme ekle, dışa aktar, montaja gönder).
- **"Bulunduğum klipler"** görünümü (kişi etiketlerinden).
- Görüntüleyicide **"Dikey kırp"** hızlı düğmesi (editörü 9:16 + bulanık arka plan düzeniyle açar).
- **Taslaklar:** editör projeleri kütüphanede "Taslaklar" sekmesinde; taslak silmek kaynak klibi **asla** silmez.
- **Paylaşım:** Discord webhook (mevcut), YouTube yükleme (mevcut), panoya kopyalama; ek olarak isteğe bağlı kendi sunucuna/S3'e yükleme ile **paylaşım linki**, link süresi (14 gün / kalıcı), gizlilik (herkese açık, liste dışı, özel). Otomatik yükleme modu: Hemen / Oyun kapanınca / Asla.

---

## 4. Video editörü (Medal düzeni)

Editör tam ekran açılır (kütüphane → "Düzenleyicide aç" ya da Rail'deki Editör sekmesi). Düzen:

```
┌ Üst çubuk: [AxT ▾ proje menüsü] [✎ Proje adı]   [En-boy ▾] [📷]          [Çıkış] [Videoyu oluştur] ┐
├ Sol ray │ Sol panel │            Önizleme (WebGL + gizmo)             │ Sağ panel │ Sağ ray ┤
├ Araç çubuğu: ✂ 🗑 |◀ ▶| ⧉ ❄ | dalga mıknatıs |  ■ ▶ 00:00.0/00:10.3  | ↶ ↷ | ⓘ ⤢ − + ┤
└ Zaman çizelgesi: cetvel, çok kanallı video/ses izleri, dalga formları, film şeritleri ┘
```

### 4.1 Üst çubuk

- Proje menüsü: yeni proje, kaydet, son projeler (aç/sil). Otomatik kayıt (1,2 sn gecikmeli), `Ctrl+S`.
- Proje adı yerinde düzenlenir.
- En-boy: Yatay 16:9, Dikey 9:16, Kare 1:1, Dikey 4:5, Sinema 21:9.
- 📷: o anki kareyi tam çözünürlükte PNG olarak ekran görüntülerine kaydeder.
- "Videoyu oluştur" → dışa aktarma penceresi.

### 4.2 Sol paneller (hepsi mevcut)

1. **Kütüphane:** "Kliplerim" (uygulamanın klipleri) ve "Medya" (içe aktarılanlar), arama, dosya seç (çoklu), klasör ekle, işletim sisteminden sürükle-bırak.
2. **Metin:** 15 standart stil — Düz, Kalın, Klipli, Fosforlu, Hacker, Sezgi, Meme, Kontur, Piksel, İmza, Neon, Gradyan, Retro, Altyazı, Kutulu. 12 hareketli başlık — Daktilo, Harf patlaması, Bar açılış, Dalga, Glitch yazı, Kelime kelime, Zıplayan harfler, Kayan harfler, Damga, Karaoke, Şifre çözme, Gökkuşağı.
3. **Öğeler:** Yeşil ekran klasörleri (eklenen videoya Chroma Key otomatik), şekiller (Kare, Daire, Üçgen, Yıldız, Ok, Kalp, Çizgi, Halka, Konuşma balonu), GIF/çıkartma klasörleri (GIF kareleri `ImageDecoder` ile çözülür), "Meme sesi mi arıyorsun?" → Ses paneli.
4. **Şablonlar:** tek tıkla efekt + ses + metin + hız kombinasyonları (bkz. 4.7) ve kullanıcının kaydettiği şablonlar.
5. **VFX:** "Boş VFX katmanı" (ayar katmanı: altındaki her şeye uygulanır) + Efektler / Filtreler / Animasyonlar sekmeleri; sürükle-bırak ile klibe ya da boş alana (yeni VFX katmanı) uygulanır.
6. **Geçişler:** 44 geçiş, kesme noktasına/klibe bırakılır.
7. **Ses:** dahili efektler (29 sentezlenmiş ses), kullanıcı ses klasörleri (**alt klasörler kategori olur**), içe aktarılan sesler, arama, önizleme dinleme.
8. **Kayıt:** mikrofon seçimi, 5 dk sınır, kayıt sırasında videoyu oynatma (seslendirme), kayıt yeni ses izine eklenir.
9. **Altyazı:** otomatik (yerel whisper.cpp; ilk kullanımda indirme, dil seçimi), elle ekleme, SRT/VTT içe ve dışa aktarma, tüm altyazılar için ortak stil.

### 4.3 Sağ paneller (seçili öğeye göre)

- **Metin** (metin öğesi): içerik, hazır stil, yazı tipi (24 Windows yazı tipi), boyut, kalınlık, italik, hizalama, renk/gradyan, kontur, gölge, parıltı, arka plan kutusu, harf/satır aralığı, büyük harf, hareketli metin türü.
- **Şekil:** tür, dolgu, kontur, köşe yuvarlama, boyut.
- **Genel:**
  - Hız: 0.5x / 1x / 1.5x / 2x + 0.1–8x kaydırıcı, perdeyi koru.
  - Kare dondur: 0.5 / 1 / 3 / 5 sn. Sesi ayır, çoğalt, süre.
  - **Dikey / sosyal medya düzeni:** Bulanık arka plan, Doldur, Bölünmüş ekran (üstte kamera bölgesi, altta oyun). Proje yataysa 9:16'ya geçer.
  - **Dönüşüm:** Sığdır / Doldur / Esnet. **Anahtar kareli** Konum X, Konum Y, Ölçek, Döndürme, Opaklık (her satırda ◇ ile oynatma kafasına anahtar kare). Anahtar kareler arasında gezinme, geçiş eğrisi (Doğrusal, Yumuşak, Hızlanan, Yavaşlayan, Basamak), temizle, "Yavaş yakınlaş / uzaklaş" (Ken Burns). Yatay/dikey çevir, kırpma (sol/üst/sağ/alt).
- **Ses:** seviye (0–200%), sessiz, yumuşak giriş/çıkış.
- **Renk:** Kırmızı/Yeşil/Mavi kanalları, opaklık, doygunluk, ton, canlılık, parlaklık, kontrast, gamma, varsayılana dön.
- **Filtreler** (35, yoğunluk kaydırıcısı): Normal, Gri tonlama, Negatif, Sepya, Solarize, Dramatik, Parlak, Soğuk, Sıcak, Canlı, Vintage, Mavi saat, Sert güç, Büyülü, Doğal, Yemyeşil, Turuncu-Turkuaz, Gölge, Kahve, Kimyasal, Kil, Kobalt, Pembe, Western, Noir, Soluk, Siberpunk, Gün batımı, Matrix, Polaroid, Retro film, Tekno renk, Lomo, Ay ışığı, Afiş.
- **Efektler** (47, her biri parametreli, sıralanabilir, açılıp kapatılabilir, küçük resimleri gerçek shader ile o anki kareden üretilir):
  Yakınlaştırma (miktar, merkez, giriş/çıkış süresi), Kamera sarsıntısı, Gelişmiş parlama, ASCII, Kabartma kenar, Parlama, Bulanıklık, Şişir/Sıkıştır, Chroma Key (anahtar renk, benzerlik, yumuşaklık, taşma azaltma), Renk katmanı, Renk değiştir, Tarama, CRT ekran, Nokta (halftone), Gölge, Kabartma, Işıltı, Işık huzmesi, HSL ayarı, Hareket bulanıklığı, Gürültü, Eski film, Dış çizgi, Pikselleştir, Dairesel bulanıklık, Yansıma, RGB ayrışma, Şok dalgası, Minyatür (tilt-shift), Burgu, Yakınlaşma bulanıklığı, Glitch, Vinyet, Keskinleştir, Posterize, Kaleydoskop, Ayna, Termal kamera, Gece görüşü, Neon kenar, Dalga, Lens renk kayması, Balık gözü, Çift ton, Tarama çizgileri, Sinema şeritleri, Flaş/Strobe.
- **Animasyon:** Giriş (32) / Çıkış (32) / Döngü (14), süre ve hız ayarı.
  Giriş/çıkış: Belirme, Büyüyerek 1-2, Küçülerek, Yukarı/Aşağı/Sola/Sağa kay 1-2, Yukarı/Aşağı/Sola/Sağa açıl 1-2, Ortadan açıl, Girdap ileri/geri, Fırla, Düş & zıpla, Bulanıktan net, Yatay/Dikey çevir, Esneyerek, Dönerek, Glitch, Zoom bulanık.
  Döngü: Nabız, Nefes, Titreme, Kıpırdama, Süzülme, Dönme, Sallanma, Kalp atışı, Yanıp sönme, Zıplama, Jöle, Gökkuşağı, Yörünge, Ritim zoom.
- **Geçiş** (geçiş seçiliyken): tür, süre, kaldır.
- **Proje** (seçim yokken): FPS, arka plan rengi, ana ses seviyesi, kısayol özeti.

### 4.4 Geçişler (44)

Çapraz geçiş, Siyaha geçiş, Beyaza geçiş, Flaş, Papyon yatay/dikey, Yönlü, Glitch anılar, Sayfa kıvrımı, Doğrusal bulanık, Puantiye, Basit zoom, Stereo görüntü, Su damlası, Pencere dilimi, Sarma, Dönüşüm, Sola/Sağa/Yukarı/Aşağı sil, Daire kırp, Daire aç, Mozaik, Saat yönü, Dalga, Sola/Sağa/Yukarı/Aşağı kaydır, Hızlı kaydırma, Zoom bulanık, Elmas, Kalp, Dönerek, Girdap, Rüya, Yanma, Çözülme, Kapı, Sıkıştır, RGB flaş, Pikselleş, Halka dalga. Geçiş kesme noktasında ortalanır: A klibi sonundan sonra kaynak karelerle uzar, B klibi başından önce ilk kareyi tutar.

### 4.5 Zaman çizelgesi

- Çok kanallı video ve ses izleri; üstteki iz önde çizilir. Boş alana bırakınca yeni iz açılır.
- Sürükleyerek taşıma (izler arası), kenarlardan kırpma (kaynak sınırına kadar), **mıknatıs** (oynatma kafası, kenarlar, 0; `Alt` ile geçici kapalı), çoklu seçim (`Ctrl`), yakınlaştırma (`Ctrl+tekerlek`, `+/−`, sığdır).
- Video izinde film şeridi, ses dalgası (aç/kapat), hız rozeti, efekt simgesi, dondurma, sessiz, fade gölgeleri, **anahtar kare işaretleri**, geçiş elmasları.
- Araçlar: böl (S / Ctrl+K), başı/sonu oynatma kafasına kırp (Q/W), sil, çoğalt, 1 sn dondur, kopyala/kes/yapıştır (oynatma kafasına, göreli zamanlarla), tümünü seç, M ile sessize al, geri al/yinele (150 adım, sürükleme adımları birleşik), `?` ile kısayol penceresi.

### 4.6 Önizleme

- WebGL2 kompozitörü: izler alttan üste; her öğe kendi katmanında dönüşüm → renk/filtre → efektler → animasyon bulanıklığı → premultiplied alfa ile birleştirme. VFX katmanları o ana kadarki görüntüye uygulanır.
- Gizmo: taşı (ortaya yapışma), köşe ile ölçekle, üst tutamaçla döndür (Shift 15°). Anahtar kareli özelliklerde sürükleme oynatma kafasına anahtar kare yazar.
- Oynatma: tek saat; video/ses öğeleri `playbackRate` + `preservesPitch` ile eşitlenir; sapma > 0,25 sn olunca konum düzeltilir; ses Web Audio kazanç düğümleriyle (0–200%, fade).
- Duraklatınca arama sırasında son kare gösterilir (siyah yanıp sönme yok).

### 4.7 Şablonlar

Hazır: **Bum! zoom**, **Ağır çekim vuruş** (aralığı 0,35x yapar), **Dondur + şaşkınlık**, **Glitch vuruşu**, **Öldürme vurgusu**, **Hüzünlü son**, **Zafer anı**, **Gerilim**, **Retro VHS**, **Flaş kesme**, **Bas düşüşü**, **Sinematik**. Şablon oynatma kafasına uygulanır; video gereken şablonlar oynatma kafasının altındaki ya da seçili klibi kullanır.
Kullanıcı şablonu: seçili öğeler göreli zamanlarıyla `editor/library.json` içine kaydedilir; tekrar uygulanabilir/silinebilir.

### 4.8 Ses ve medya kütüphanesi

- Dahili ses efektleri (2.6.0'da 43; Web Audio ile sentezlenir, WAV olarak `editor/assets` altına yazılır): Bas patlama, Bas düşüşü, Vuuş, Aşağı süzülme, Yükselen gerilim, Darbe, Yumruk, Ding, Pıt, Tık, Jeton, Seviye atla, Lazer, Glitch, Korna, Plak cızırtısı, Ba-dum-tıss, Hüzünlü trombon, Kalp atışı, Tik tak, Bildirim, Patlama, Deklanşör, Hata, Düdük kayması, Boing, Alkış, Gerilim, Zafer.
- Kullanıcı klasörleri: `Ses`, `Chromakey`, `GIF` kategorileri; klasör 3 seviye taranır, **alt klasör adları kategori** olur, süreler paralel ölçülür (en fazla 4000 dosya).

### 4.9 Dışa aktarma

- Çözünürlük: 720p, 1080p, 1440p, 4K, **Özel (genişlik × yükseklik)**; FPS **24/30/60/120/144**; kalite Orta/Yüksek/En yüksek; **aralık**: tüm proje, seçili öğeler, özel (başlangıç–bitiş).
- Akış: her video için tüm kareleri anahtar kare olan ara kopya (libx264 `-g 1`, önbellekli) → kare kare WebGL çizim → WebCodecs H.264 (donanım tercihli) Annex B parçaları 4 MB'lık paketlerle Rust'a → Rust ffmpeg ile ses miksi (atempo/asetrate, ses seviyesi, fade, gecikme, amix, limiter) ve MP4 (faststart). WebCodecs yoksa JPEG kare akışı → ffmpeg (NVENC/AMF/QSV/x264).
- İlerleme, kalan süre, iptal. Bitince klip kütüphaneye "Düzenleme" olarak eklenir; "Klasörde göster".

### 4.10 Editör veri modeli

```js
Project { id, name, aspect, fps, background, tracks: [{ id, kind: 'video'|'audio', name, muted?, hidden? }], items: [Item], media: [MediaInfo] }
Item {
  id, trackId, type: 'video'|'image'|'gif'|'audio'|'text'|'shape'|'adjustment', name,
  start, duration,                     // zaman çizelgesi saniyesi
  media?: { path, url, kind, duration, width, height, hasAudio },
  in, speed, preservePitch, freeze, volume, muted, fadeIn, fadeOut,
  transform: { x, y, scale, rotation, flipH, flipV, fit: 'contain'|'cover'|'stretch', crop: [x0,y0,x1,y1] },
  keyframes?: { x|y|scale|rotation|opacity: [{ t, v, ease }] }, keyframeEase?,
  color: { r, g, b, opacity, saturation, hue, vibrance, brightness, contrast, gamma },
  filter: { name, intensity }, effects: [{ uid, type, params, enabled }],
  anim: { in: { type, duration }, out: { type, duration }, loop: { type, speed } },
  transitionIn?: { type, duration }, text?, shape?, subtitle?
}
```

### 4.11 Rust editör komutları

`editor_probe`, `editor_paths`, `editor_pick_files`, `editor_import_bytes` (ham gövde + `x-name`), `editor_waveform` (50 tepe/sn), `editor_filmstrip` (16 kare), `editor_proxy`, `editor_scan_folder` (alt klasör = `group`), `editor_render_begin/chunk/finish/cancel`, `editor_save_snapshot`, `editor_projects_list/project_save/project_load/project_delete`, `editor_library_get/save`, `editor_whisper_status/install`, `editor_transcribe`. Ağır işler `spawn_blocking` içinde; süreçler pencere açmadan (`CREATE_NO_WINDOW`).

---

## 5. Editörde kalan geliştirmeler (öncelik sırasıyla)

1. **Efekt parametrelerine anahtar kare** (ör. bulanıklık gücü, zoom miktarı zamanla değişsin) — mevcut `keyframes` yapısını `effects[i].params.<ad>` yollarıyla genişlet.
2. **Hız rampası (speed ramp):** tek klipte hız eğrisi; ses için parçalı `atempo`.
3. **Ritim algılama:** müzik izinde vuruşları bul, zaman çizelgesinde işaret göster, mıknatısa ekle; "vuruşlara göre kes" aracı.
4. **Otomatik yeniden çerçeveleme (auto-reframe):** 9:16'da nişangâh/hareket merkezini takip eden anahtar kareler üret.
5. **Müzik kütüphanesi:** kullanıcının klasöründen müzik, ses seviyesini konuşmaya göre otomatik kısma (ducking).
6. **Ses efektleri:** gürültü azaltma, ses yükseltme/normalizasyon, EQ, robot/yankı gibi ses filtreleri (dışa aktarmada ffmpeg filtreleri, önizlemede Web Audio).
7. **Maske ve bulanıklaştırma:** dikdörtgen/elips maske ile bölgesel bulanıklık (isim/sohbet gizleme), takipli maske.
8. **Metin**: kelime kelime vurgulu otomatik altyazı stili (karaoke), emoji desteği, çok satırlı kutular.
9. **Montaj sihirbazı:** seçili kliplerden otomatik montaj (olay işaretlerinin çevresini kes, geçiş + müzik ekle).
10. **GIF / WebM / yalnızca ses** dışa aktarma; platform hazırları (TikTok, Shorts, Reels, Discord 25 MB / 10 MB sınırına göre bit hızı).
11. **Proxy düzenleme:** büyük/uzun kayıtlarda önizlemede düşük çözünürlüklü ara kopya kullanımı.

---

## 6. Performans hedefleri

- Oyun sırasında ek CPU < %3, RAM 100–400 MB, GPU kodlama.
- Klip kaydetme (kodlamadan birleştirme) < 3 sn.
- Editör önizlemesi 1080p'de 60 fps (5 katman + 3 efekt), yazılımda değil GPU'da.
- Dışa aktarma: 1080p60, 30 sn proje, donanım kodlayıcıyla gerçek zamanın en fazla 2 katı.

---

## 7. Kabul kriterleri ve testler

- `npm run build` ve `cargo check` hatasız.
- Başsız Chromium (Playwright) testi: tüm shader'lar derlenir (97 program), her efekt/filtre/geçiş bir kez çizilir, hata yok.
- Arayüz testi: tüm sol/sağ paneller açılır; metin, efekt, filtre, animasyon, şablon uygulanır; böl, kopyala/yapıştır, geri al çalışır; dışa aktarma Rust'a doğru ses girdilerini yollar.
- Rust birim testleri: `parse_srt`, `audio_graph` filtre metni, `tempo_chain` (0,25x ve 4x), `kind_from_name`.
- Uçtan uca (gerçek Windows'ta): `AXT_LIVE_TEST=<klasör> cargo test --lib live_tests -- --nocapture`; editörde 10 sn klibe 2 efekt + 1 geçiş + 1 ses ekleyip 1080p60 dışa aktar, ffprobe ile süre/fps/ses izini doğrula.

---

## 8. Teslim biçimi

Her iş paketinde: değişen dosyaların listesi, neyin neden değiştiği (kısa), çalıştırılan test komutları ve çıktı özeti, bilinen sınırlamalar. Kullanıcıya ait medya ya da başka ürünlerden kopyalanmış içerik ekleme.

---

## 9. Sürüm 2.6.0 durumu (Medal / Outplayed eşitliği)

`docs/PLAN_MEDAL_PARITY.md` içindeki Faz A–N tamamlandı; her fazın “Durum” bloğu ne yapıldığını ve kalanları yazar. Özet: ayrı ses izleri (A), editör kabuğu (B), öğeler: chroma/şekil/GIF/sticker + karışım modları (C), VFX paneli (D), geçişler (E), soundbytes + müzik (F), kayıt: mikrofon/kamera/ekran (G), altyazı (H), sağ menü: ters oynat, HSL, eğriler (I), albümler (J), Medal ayarlarının tamamı + “Yer aç” (K), otomatik klip oyun/olay kataloğu (L), Outplayed özellikleri: Full Match, Supercut, Son Silinenler, oyun içi pano, yedekleme, yeniden bağlama (M), doğrulama ve sürüm (N).

Yeni Rust modülleri: `engine/albums.rs`, `engine/cleanup.rs` (depolama analizi), `engine/trash.rs`, `engine/backup.rs`, `engine/relink.rs`, `supercut.rs`, `assets.rs` (paketler, GIPHY/Pixabay/Freesound, lisanslar). Yeni ön yüz: `shell/AlbumsView.jsx`, `shell/FreeUpSpace.jsx`, `shell/TrashGrid.jsx`, `pages/MatchExtras.jsx`, `pages/settings/MedalExtras.jsx`, `pages/settings/AboutPanel.jsx`, `editor/engine/bench.js`, editör panelleri (`ElementsPanel`, `VfxPanel`, `AudioPanel`, `RecordPanel`, `SubtitlesPanel`).

Testler: `scripts/kontrol.bat` (birim), `scripts/canli-test.bat` (uçtan uca, gerçek dosyalar), Ayarlar → Hakkında (performans). Bkz. `docs/TEST_LISTESI.md`.

Kalan işler `docs/SURUM_2.6.0.md` → “Bilinen eksikler” bölümünde.
