# AxT Capture — Medal + Outplayed Eşitlik Planı (Editör, Ses İzleri, Ayarlar, Auto Clipping)

> Hazırlanma: 10.10.2026 · Kaynak: depo taraması (v2.5.0) + Medal / Outplayed resmi destek sayfaları.
> Durum işaretleri: ✅ var · 🟡 kısmi / iyileştirilecek · ❌ yok · 🔍 doğrulanacak (kodda/oyunda test edilmeli)
> Her görev: **Kimlik · Ne yapılacak · Dosyalar · Kabul ölçütü**. Görevler sırayla yapılır; her görevden sonra `npm run build` ve `cargo check` (src-tauri) çalıştırılır.

---

## 0. Değişmez kurallar

1. **Lisans:** Medal'ın kurulum klasöründeki chroma key, GIF, sticker, soundbyte, müzik dosyaları **kopyalanmaz** (Medal'a lisanslı içerik; uygulamaya gömmek telif ihlali olur). Varlıklar yalnızca şuralardan gelir:
   - Kendi ürettiğimiz içerik (sentez ses efektleri, SVG şekil/sticker, shader VFX).
   - Açık lisanslı kaynaklar (CC0 / Apache-2.0 / CC-BY + atıf). Her varlıkta `license`, `author`, `sourceUrl` alanı tutulur; "Atıflar" ekranında listelenir.
   - Resmi API'ler (ör. GIPHY API — "Powered by GIPHY" atfı ve API anahtarı; Freesound API — yalnızca CC0 filtresi; Pixabay API — lisans şartları 🔍).
   - Kullanıcının kendi klasörleri (zaten var ✅).
2. **Anti-cheat:** Oyun sürecine bellek okuma/yazma, DLL enjeksiyonu, `PROCESS_VM_READ` yok. Yalnızca resmi API (GSI, Live Client, Stats API, localhost HUD API), oyunun yazdığı log/replay dosyaları, pencere başlığı/süreç adı, kendi kayıt karelerimiz ve ses.
3. Var olan kod genişletilir, yeniden yazılmaz. Arayüz Türkçe, tanımlayıcılar İngilizce.
4. Proje dosyası şeması değişirse `model.js` içinde `schemaVersion` + göç (migration) fonksiyonu yazılır; eski projeler açılmaya devam eder.

---

## 1. Mevcut durum özeti (taramadan)

| Alan | Durum | Not |
|---|---|---|
| Kayıtta ayrı ses izleri | ✅ | `capture.rs`: 1. iz "Karışık", sonra her kaynak ayrı iz, `title=` metadatası ile |
| Editörde ayrı ses izleri | ❌ | `editor_core.rs::probe` sadece `has_audio` döndürüyor; akışlar (stream) listelenmiyor, editör tek ses görüyor |
| Sol menü (Kütüphane, Metin, Öğeler, Şablonlar, VFX, Geçişler, Ses, Kayıt, Altyazı) | ✅ iskelet | İçerikler kısmi |
| Öğeler → Chroma | 🟡 | Sadece kullanıcı klasörü; hazır paket yok |
| Öğeler → Şekiller | 🟡 | 9 şekil (kare, daire, üçgen, yıldız, ok, kalp, çizgi, halka, balon) |
| Öğeler → GIF / Sticker | 🟡 | Sadece kullanıcı klasörü; arama/çevrimiçi kaynak yok; GIF ve sticker ayrı sekme değil |
| VFX | 🟡 | ~45 efekt, filtreler, animasyonlar, boş VFX katmanı; kategori/arama/önizleme/hazır kombinasyon yok |
| Geçişler | ✅ 44 adet | Kategori, hover önizleme, "tümüne uygula", ses eşlemesi yok |
| Ses → Soundbytes | 🟡 | Dahili sentez efektler + klasör; meme ses kütüphanesi, kategori, favori yok |
| Ses → Müzik | 🟡 | Klasör; telifsiz hazır müzik kütüphanesi yok |
| Kayıt (seslendirme) | ✅ | Mikrofon, seviye ölçer, birlikte çal; kamera, geri sayım, çoklu çekim yok |
| Altyazı | ✅ | whisper.cpp otomatik, elle, SRT/VTT içe/dışa, karaoke; dil/model/iz seçimi kısmi |
| Sağ menü: Genel, Ses, Renk, Filtreler, Efektler, Animasyon | ✅ iskelet | Medal'daki opaklık (Alpha), karışım modu, ters oynatma, LUT, eğriler vb. eksik |
| Albümler | 🟡 | Klipte etiket dizisi + toplu "albüme ekle"; ayrı albüm sayfası/kapak/sıra yok |
| Auto clipping | 🟡 | CS2/Dota2 GSI, LoL Live Client, Rocket League Stats API, PUBG replay + HUD, ekran şablonları; Medal'ın olay listesinin çoğu ayrı ayrı açılıp kapanamıyor, oyun listesi/arama yok |
| Ayarlar | 🟡 | Çoğu Medal ayarı var; "Free-up Space" penceresi, depolama analizi, editör dosyası temizleme yok |
| Outplayed özellikleri | 🟡 | Maç modu/özet var; Full Match/Misc bölme, Supercut, Son Silinenler, Yedekle/Geri yükle, oyun içi pano yok |

---

## FAZ A — Ses kaynaklarının ayrı kaydı ve editörde ayrıştırma (EN ÖNCELİKLİ)

> **Durum (10.10.2026):** A1–A10 ✅. Çok izli MKV dışa aktarma ✅, sonradan açılan Discord'un kendi izine bağlanması ✅. Windows'ta `npm run build` ve `cargo test --lib` (68/68) geçti; uçtan uca ffmpeg testi: `editor_core::live::separate_audio_streams_end_to_end`.

Hedef: Medal ekran görüntüsündeki gibi bir klip editöre atılınca altında **"<klip> - cs2"**, **"- Discord.exe"**, **"- Microphone"**, **"- Masaüstü"** izleri ayrı ayrı gelsin; her biri ayrı ses seviyesi, sessize alma, kesme, efekt alabilsin.

### A1 · Kayıt tarafını sağlamlaştır
- `capture.rs` / `audio_mix.rs`: "Separate Audio Tracks" açıkken her kaynak **her zaman** kendi izine yazılsın (kaynak sessiz olsa bile boş iz yaz → izlerin sırası sabit kalsın).
- İz başlıkları sabit şema: `title=Karışık`, `title=Oyun:<exe>`, `title=Discord`, `title=Mikrofon`, `title=Masaüstü`, `title=Uygulama:<exe>` ("Belirli uygulamalar" modunda). Ayrıca `-metadata:s:a:N handler_name=` aynı değer (bazı oynatıcılar bunu okur).
- Mikrofon işlemleri (gürültü bastırma, bas-konuş, mono) **sadece mikrofon izine** uygulanır, karışık ize de işlenmiş hali girer.
- İzler arası senkron: her WASAPI kaynağına başlangıç zaman damgası; kaymayı `aresample=async=1` ile düzelt.
- Klip birleştirme (segment concat) tüm ses akışlarını korusun: `-map 0` ✅ olduğunu 🔍 doğrula; maç modu kesimlerinde ve sıkıştırmada (`compress.rs`, `av1.rs`) da `-map 0:a` korunsun.
- **Kabul:** 3 kaynaklı (oyun+Discord+mic) 30 sn klipte `ffprobe` 4 ses akışı ve doğru başlıkları gösterir; sıkıştırılmış kopyada da 4 akış kalır.

### A2 · Probe: akış listesini döndür
- `editor_core.rs::probe` → `MediaInfo.audio_streams: Vec<{ index, title, channels, sample_rate, duration }>`.
- Başlık yoksa (OBS/ShadowPlay dosyaları) "Ses 1/2/3" adlandır.
- `src/editor/api.js` ve `engine/media.js` bu alanı taşır.
- **Kabul:** Editör konsolunda medya bilgisinde akış dizisi görünür.

### A3 · Akış başına önbellek ve dalga formu
- `editor_core.rs`: `extract_audio_stream(path, idx)` → önbellekte `<hash>_a<idx>.m4a` (yeniden kodlamadan `-c:a copy`, olmazsa aac).
- `waveform(path, stream?)` parametreli; `assets.js::useWaveform(path, stream)` önbellek anahtarı `path#idx`.
- **Kabul:** Her iz kendi dalga formunu gösterir (mikrofon izi sadece konuşulan yerlerde tepe yapar).

### A4 · Klibi zaman çizelgesine eklerken izleri aç
- `actions.js::addMedia` / `mediaItem`: video eklenince, ayrı akışlar varsa **"Karışık" hariç** her akış için bir `audio` öğesi oluştur: `{ type:'audio', media, streamIndex, linkGroup: <videoId>, name: '<klip> - <kaynak>' }`; her biri kendi ses izine (`findFreeTrack('audio')`).
- Videonun kendi sesi bu durumda `muted` + `audioFromStreams=true`.
- Tek akışlı dosyalarda eski davranış korunur.
- Ayar (Proje paneli + Ayarlar → Editör): "Klipleri eklerken ses izlerini ayır" (varsayılan açık) ve "Karışık izi kullan".
- **Kabul:** CS2 klibi eklenince 1 video + N ses izi oluşur; iz adları kaynakları gösterir.

### A5 · Bağlı (linked) öğeler
- `linkGroup` aynı olan öğeler birlikte taşınır, kırpılır, bölünür (split), silinir, hızı değişir.
- Sağ tık / Genel paneli: "Bağlantıyı kopar" (mevcut `detachAudio`'yu genelleştir), "Yeniden bağla".
- Bir ses öğesi seçiliyken zaman çizelgesinde bağlı öğeler açık vurguyla gösterilir.
- **Kabul:** Videoyu sürükleyince 3 ses izi birlikte kayar; bağlantı koparılınca bağımsız hareket eder.

### A6 · Oynatıcı (önizleme) çok akışlı ses
- `engine/player.js`: `<video>` yalnızca varsayılan izi çaldığı için her ses öğesi A3 önbellek dosyasını ayrı `AudioBufferSourceNode`/`<audio>` ile çalar; video öğesi sessiz.
- Hız/rampa, ses düzeyi, fade, EQ zinciri her ses öğesine ayrı uygulanır.
- **Kabul:** Discord izini sessize alınca önizlemede Discord duyulmaz, oyun ve mikrofon duyulur; senkron sapması < 1 kare.

### A7 · Dışa aktarma
- `engine/exporter.js` + `editor.rs` ses miksi: her öğe için `-map <input>:a:<streamIndex>`, `atrim`, `atempo`/`rubberband`, `volume`, `afade`, efekt zinciri, sonra `amix`.
- Dışa aktarmada seçenek: "Ses izlerini ayrı tut" (MKV/MOV çok izli çıktı) ve "Sadece seçili izler" (ör. sadece oyun sesi).
- **Kabul:** Mikrofonu kapatıp render alınan videoda mikrofon sesi yok; çok izli MKV'de izler ayrı.

### A8 · İz başlıkları (track header)
- `Timeline.jsx`: iz başına simge (video=ekran, oyun=gamepad/oyun ikonu, Discord=Discord logosu yerine genel "kulaklık" simgesi, mikrofon=mic), ad, **sessiz (M)**, **solo (S)**, **kilit**, **gizle**, iz ses seviyesi kaydırıcısı, iz yüksekliği değiştirme.
- İz rengi kaynağa göre (Medal'daki koyu kırmızı ses izleri gibi; renk paleti token).
- **Kabul:** Solo'ya basılan iz dışında hepsi susar; kilitli ize öğe bırakılamaz.

### A9 · Klip görüntüleyicide iz kontrolü
- `shell/ClipViewer.jsx`: ses ikonuna tıklayınca açılan menü: her akış için aç/kapa + seviye (izlerken Discord'u kapatabilme).
- "Dışa aktar → Sadece oyun sesi / mikrofonsuz" hızlı seçenekleri (ffmpeg `-map`).
- Paylaşım/yükleme (cloud.rs) kullanıcı seçimine göre izleri karıştırarak tek izli MP4 üretir.
- **Kabul:** Görüntüleyicide izler bağımsız açılıp kapanır.

### A10 · Altyazı ile entegrasyon
- Altyazı paneli "Hangi ses izinden?" seçimi (varsayılan: Mikrofon). Discord izi için "Arkadaş konuşması" seçeneği.

---

## FAZ B — Editör kabuğu Medal düzenine

> **Durum (10.10.2026):** B1 otomatik kaydetme göstergesi ("Kaydedildi · 17:53") ✅, kare → ekran görüntüsü ✅ (zaten vardı). B2 dalgalı sil `Shift+Del` ✅, boşlukları kapat `G` ✅, işaretçi `Shift+M` (sağ tık: kaldır) ✅, `,` / `.` işaretçi ve oyun olaylarına (kill/ölüm/asist, klibin markers verisinden) atlama ✅, olaylar cetvelde renkli nokta ✅. B3 kutu seçimi (boş alanda sürükle, Ctrl/Shift ekler) ✅, efekt kopyala/yapıştır `Ctrl+Shift+V` ✅, önizlemede merkez + kenar + %5 güvenli alan yapışma kılavuzları ✅. B4 kısayol penceresi güncellendi ✅. Kalan: grupla/grubu çöz.

### B1 · Üst çubuk
- Sol: logo menüsü (Yeni proje, Aç, Kaydet, Farklı kaydet, Taslaklar, Çık), proje adı (kalem ikonuyla yeniden adlandırma) ✅🔍.
- Orta: en-boy oranı açılır menüsü (Landscape/Portrait/Square/4:5/21:9) ✅, **kamera ikonu = o anki kareyi PNG olarak kaydet** ❌ (ekran görüntüleri kütüphanesine düşsün).
- Sağ: Exit, **Render video** ✅, otomatik kaydetme göstergesi ("Kaydedildi · 12:01") ❌.

### B2 · Zaman çizelgesi araç çubuğu (Medal birebir)
- Sol grup: Böl (makas, `S`/`Ctrl+K`) ✅, Sil ✅, **Solu oynatma kafasına kırp** (`Q`) ❌🔍, **Sağı oynatma kafasına kırp** (`W`) ❌🔍, **Dalga formu göster/gizle** ❌.
- Orta: Durdur (başa dön), Oynat/Duraklat, zaman `00:00.0 / 00:23.1` ✅.
- Sağ: Geri al, Yinele ✅, **Yapışma (snap) aç/kapa** ❌🔍, uzaklaştır, yakınlaştır ✅, "sığdır" ❌.
- Ek: dalgalı kesim (ripple delete) `Shift+Del`, boşlukları kapat, işaretçi (marker) ekle `M`, oynatma kafasını olaylara atla (kill işaretleri) `,` / `.`.

### B3 · Sürükle-bırak ve seçim
- Sol panelden her öğe zaman çizelgesine ve önizleme üzerine sürüklenebilir ✅🔍; önizlemeye bırakılan öğe bırakılan konuma yerleşir.
- Çoklu seçim (Shift/Ctrl, kutu seçimi), grupla/grubu çöz, kopyala/yapıştır öznitelikleri ("Efektleri yapıştır").
- Önizlemede tutamaçlar: taşı, ölçekle, döndür, kırp modu; hizalama kılavuzları (merkez, kenar, güvenli alan).

### B4 · Kısayol yardımı
- `HotkeyHelp.jsx` (ⓘ) tüm yeni kısayollarla güncellenir.

---

## FAZ C — Öğeler (Elements): Chroma key, Şekiller, GIF, Sticker

> **Durum (10.10.2026):** C1 Rust `assets.rs` ✅ (paket manifesti + sha256 doğrulamalı indirme + kaldırma + disk kullanımı, `assets-progress` olayı; GIPHY ve Pixabay araması, seçilen dosya yerele iner, lisans/atıf `.json` yanında). Öğeler paneli 5 sekme: Chroma / Şekil / GIF / Sticker / Paket ✅. C2 kendi CC0 efekt paketimiz (10 animasyonlu, şeffaf: patlama, hitmarker, şok dalgası, konfeti, parıltı, flaş, hız çizgileri, duman, kill bandı, glitch) ✅; Pixabay yeşil ekran araması (Popüler/Meme/Patlama/Tepki/Yazı/Geçiş/Oyun) + üzerine gelince önizleme ✅; anahtar renk ilk kareden otomatik, siyah zeminde luma anahtar ✅. C3 21 şekil (yuvarlak kare, beşgen, altıgen, çokgen, çerçeve, artı, çarpı, onay, nişangah, çift/kavisli ok, ünlem, soru, vurgu halkası, buraya bak, düşünce/bağırma balonu) + gradyan dolgu, kesikli kenarlık, gölge ✅. C4 GIPHY GIF (animasyonlu WebP, alfa korunur), döngü aç/kapa ✅. C5 vektör sticker'lar (12 oyun rozeti, 6 metin rozeti, 24 emoji) + GIPHY sticker ✅. C6 karışım modları (ekran, çarp, ekle, kaplama, aç, koyulaştır, luma) + dikdörtgen/elips yumuşak maske ✅. Kalan: hazır bir `packs.json` sunucusu (adres ayarlanabilir, şu an boş), cam (arka plan bulanık) şekil efekti, favori/son kullanılan öğeler.

### C1 · Varlık paketi altyapısı (asset packs)
- Rust `assets.rs` (yeni): paket manifesti (`packs.json`: id, ad, kategori, sürüm, boyut, lisans, yazar, kaynak URL, dosya listesi + sha256, küçük resim).
- Manifest URL'i ayarlardan değiştirilebilir (güncelleme manifestiyle aynı sunucu, ör. GitHub Releases).
- İndirme yöneticisi: ilerleme olayı, iptal, sha256 doğrulama, `%APPDATA%/AxTCapture/assets/<pack>/` altına açma, kaldırma.
- Ön yüz: "Paket mağazası" iletişim kutusu (Öğeler ve Ses panellerinden açılır), indirilmiş/indirilmemiş rozet, toplam disk kullanımı.
- Arama dizini: ad + etiketler (tr/en), favoriler, son kullanılanlar (yerel JSON).
- **Kabul:** Bir paket indirilip kaldırılabilir; çevrimdışıyken indirilenler çalışır.

### C2 · Chroma key kütüphanesi
- Alt sekmeler: **Popüler, Meme, Patlama/Efekt, Tepki (reaction), Yazı/Banner, Geçiş, Oyun (hitmarker, killfeed vb.)**.
- Kaynak: (a) kendi ürettiğimiz CC0 paket — shader ile render edilmiş patlama, parıltı, hitmarker, "WASTED"-tarzı olmayan özgün banner, konfeti, duman vb. (b) açık lisanslı yeşil ekran videoları (her dosya lisansıyla), (c) kullanıcı klasörü ✅.
- Eklenince otomatik **Chroma Key efekti** + **anahtar renk otomatik algılama** (ilk karenin köşelerinden örnek al; yeşil/mavi/siyah).
- Siyah arka planlı VFX paketleri için "Luma key / Screen karışımı" seçeneği (C6'daki karışım modu).
- Hover'da küçük önizleme oynatma (sessiz, 360p proxy).
- **Kabul:** Bir meme chroma eklenince yeşil alan otomatik silinir, ayar gerektirmez.

### C3 · Şekiller (genişletilmiş)
- Yeni şekiller: yuvarlak dikdörtgen, beşgen, altıgen, çokgen (kenar sayısı), artı, çarpı, onay işareti, nişangah (crosshair), çerçeve (içi boş kare/daire), ok varyantları (kavisli, çift uçlu), konuşma balonu varyantları (düşünce, bağırma), ünlem, soru, el çizimi daire (vurgulama halkası), ok + daire "buraya bak" kombinasyonu.
- Şekil paneli: dolgu (düz/gradyan), kenarlık (kalınlık, kesikli), köşe yuvarlama, gölge, opaklık, bulanık arka plan (cam efekti).
- **Kabul:** Tüm şekiller önizleme ve render'da aynı çıkar.

### C4 · GIF'ler
- Ayrı sekme "GIF'ler": GIPHY API araması (Trending + arama, "Powered by GIPHY" atfı, API anahtarı Ayarlar → Editör), seçilen GIF **yerele indirilir** (proje taşınabilir kalsın).
- Animasyonlu GIF/WebP/APNG çözme: WebCodecs `ImageDecoder` (alfa korunur), render tarafında aynı kare zamanlaması.
- Döngü (loop) aç/kapa, hız, ilk kare/son kare kırpma.
- **Kabul:** Şeffaf arka planlı GIF sticker önizlemede ve dışa aktarmada şeffaf kalır.

### C5 · Sticker'lar
- Ayrı sekme "Sticker'lar": GIPHY Stickers uç noktası (şeffaf) + emoji sticker'ları (Twemoji CC-BY 4.0 veya Noto Emoji Apache-2.0 — SVG, keskin ölçeklenir) + kendi SVG paketimiz (oyun ikonları: kafatası, taç, alev, "GG", "1v5", "ACE", "CLUTCH" rozetleri).
- Kategoriler: Tepki, Oyun, Ok/İşaret, Metin rozeti, Emoji.
- **Kabul:** Emoji sticker 4K'da bile pikselsiz.

### C6 · Ortak görsel öğe yetenekleri
- Opaklık (Medal "Adjustments → Alpha") ✅🔍, **karışım modu** (normal, ekran/screen, çarp/multiply, ekle/add, kaplama/overlay) ❌, maske (dikdörtgen/daire/yumuşak kenar) ❌.

---

## FAZ D — VFX paneli (daha kullanılabilir)

> **Durum (10.10.2026):** D1 öne çıkanlar (Chroma Key, Yakınlaştırma, Sarsıntı, Hareket bulanıklığı, Vuruş flaşı), 8 kategori, arama, ★ favori, son kullanılanlar, Animasyon sekmesinde tam Giriş/Çıkış/Döngü listeleri ✅. D2 üzerine gelince geçici önizleme (projeye yazılmaz; efekt, filtre ve kombinasyonlar) ✅ — animasyonlu küçük resimler yok. D3 "Yeni katman / Seçili öğe" hedef seçimi ✅, VFX katmanı kapsamı (tüm alt katmanlar / yalnızca alttaki iz) ✅, yoğunluk zarfı (yavaşça gel / git) ✅. D4 8 hazır kombinasyon (Kill vuruşu, Ağır çekim an, Glitch geçiş, Retro VHS, Kamera kaydı REC, Sinematik, Darbe, Coşku) + "Kombinasyon olarak kaydet" / Kombinasyonlarım ✅. D5 sürükleyerek sıralama, çoğalt, sıfırla, öncesi/sonrası (basılı tut) ✅. D6 9 yeni efekt: hız çizgileri, ışık sızıntısı, lens parlaması, ısı bozulması, kontrast vuruşu, ritimli RGB titreşimi, odak çekme, ekran kırılması, vuruş flaşı ✅. Ayrıca düzeltildi: `uScale` hiç verilmediği için pikselleştir/halftone/tarama gibi efektler etkisizdi. Kalan: kare atlatma (stutter), hayalet iz (echo) — önceki kareleri tutan bir arabellek gerektiriyor.

### D1 · Yerleşim
- Üstte Medal gibi öne çıkanlar: **Chroma Key**, **Zoom**, **Kamera sarsıntısı**, **Hareket bulanıklığı**, **Flaş**.
- Sekmeler: Efektler · Filtreler · Animasyonlar (In / Out / Loop alt sekmeleri) ✅ → Animasyonlarda **tüm** In/Out/Loop listesi (şu an In'in ilk 12'si gösteriliyor).
- Kategori çipleri: Kamera, Bulanıklık, Işık, Bozulma, Retro, Renk, Stilize, Anahtarlama (key).
- Arama kutusu, favori yıldızı, "son kullanılanlar".

### D2 · Canlı önizleme
- Bir efektin üzerine gelince önizleme penceresinde seçili/oynatma kafasındaki öğeye **geçici** uygulanır (commit edilmez).
- Efekt kutucukları animasyonlu küçük resim (efekti örnek kareye uygulayan küçük WebGL render, önbellekli).

### D3 · Uygulama biçimleri
- Tıkla: oynatma kafasına ayrı VFX katmanı (Medal davranışı) ✅.
- Sürükle: bir öğenin üstüne bırak → sadece o öğeye ✅.
- Yeni: "Seçili öğeye uygula" düğmesi; VFX katmanının kapsamı: **altındaki tüm katmanlar** veya **sadece hemen altındaki iz** seçeneği.
- VFX katmanında **yoğunluk zarfı**: giriş/çıkış rampası (efekt yavaşça gelsin/gitsin) — anahtar kare gerektirmeden.

### D4 · Hazır kombinasyonlar (VFX presets)
- "Kill vuruşu" (zoom punch + flaş + sarsıntı), "Ağır çekim an" (hız 0.3 + hareket bulanıklığı + vinyet), "Glitch geçiş", "Retro VHS", "Kamera kayıt (REC)", "Sinematik" (letterbox + renk).
- Kullanıcı kendi kombinasyonunu kaydedebilir (şablon sisteminin efekt alt kümesi) ✅🔍 `templates.js` ile birleştir.

### D5 · Efekt yığını yönetimi (sağ panel → Efektler)
- Sürükleyerek sıralama, aç/kapa göz ikonu, çoğalt, sıfırla, efekt başına "anahtar kare" ✅, öncesi/sonrası karşılaştırma tuşu.

### D6 · Yeni efektler (eksik olanlar)
- Hız çizgileri (speed lines / anime), hitmarker parlaması, ekran kırılması (cam), ışık sızıntısı (light leak, shader), lens parlaması (flare), ısı bozulması (heat haze), kontrast "punch", RGB titreşim (beat sync'li), keskin odak (focus pull), yüz/HUD bulanıklaştırma ✅ (regionBlur), kare atlatma (stutter/echo), hayalet iz (echo trail), zaman yavaşlama "time remap" görsel.

---

## FAZ E — Geçişler

> **Durum (10.10.2026):** E1 6 kategori (Temel, Kaydırma/Silme, Zoom, Bozulma, Şekil, Stil) ✅. E2 üzerine gelince küçük karede A→B animasyonu ✅. E3 bölünmüş klibin iki parçası arasında çalışır (bitişik kesim aranıyor) ✅. E4 klip başı (önceki klip yoksa geçiş kesimden başlar → siyahtan açılış) ve yeni **klip sonu geçişi** (`transitionOut`, zaman çizelgesinde sağ kenarda ◆) ✅. E5 "Tüm kesimlere uygula", "🎲 Rastgele", varsayılan süre ✅. E6 isteğe bağlı "vuuş" sesi (yeni geçişte otomatik) ✅. E7 yumuşatma eğrisi (5 seçenek) + yön ailesi (silme / kaydırma / papyon tek geçiş + yön) ✅.

- E1 Kategoriler: Temel (fade, siyah/beyaz), Kaydırma/Silme, Zoom, Bozulma (glitch, RGB), Şekil (daire, kalp, elmas), Stil (yanma, rüya).
- E2 Hover önizleme: küçük karede A→B örnek animasyonu.
- E3 İki klip arasındaki kesime sürükle-bırak: kesim noktasında mıknatıs hedefi ✅🔍; **bölünmüş tek klibin iki parçası** arasında da çalışsın (Medal özelliği).
- E4 Klip başı/sonu geçişi (siyahtan/siyaha) — tek kenar.
- E5 "Tüm kesimlere uygula", "Rastgele", varsayılan süre ayarı.
- E6 Geçiş sesi: geçiş eklenince isteğe bağlı "whoosh" soundbyte otomatik eklensin (ses paketi C1/F2'den).
- E7 Geçiş paneli: süre ✅, yumuşatma eğrisi (ease), yön (sol/sağ/yukarı/aşağı olanlar için tek geçiş + yön parametresi).

---

## FAZ F — Ses paneli: Müzik + Soundbytes

> **Durum (10.10.2026):** F1 Soundbytes · Müzik · İçe aktarılan · Klasörler sekmeleri ✅. F2 8 kategori + ★ favoriler, satırda dalga formu, 15 yeni özgün sentez ses (plak durması, hitmarker, headshot ding, kill bip, hava kornası, kalabalık, hızlı geçiş, zil, davul ruloso, gong, hayalet, ani korku, yanlış cevap, çizgi film koşu) — toplam 43; Freesound **yalnızca CC0** araması (Rust `assets.rs`, önizleme MP3 indirilir) ✅. F3 6 prosedürel telifsiz müzik döngüsü (Phonk, Hype ×2, Lo-fi, Sinematik, Komik; BPM etiketli, vuruşlar hazır işaretli) + Freesound CC0 müzik araması (tür çipleri) + "Videonun uzunluğuna sığdır" (döngü/kırp + sonda kapanış) ✅. F4 seçili ses öğesinde köşe tutamaçlarıyla yavaşça aç/kapat ve sürüklenebilir ses seviyesi çizgisi ✅. Kalan: anahtar karelenebilir ses zarfı (şimdilik tek seviye).

### F1 · Sekmeler
- **Soundbytes** · **Müzik** · **İçe aktarılanlar** · **Klasörlerim** (şu an tek liste).

### F2 · Soundbytes (meme ses kütüphanesi)
- Kategoriler: Meme, Tepki (gülme, "bruh" tarzı özgün sesler), Oyun (hitmarker, headshot "ding", kill ses), Geçiş (whoosh, swoosh, riser, impact), Komik, Korku, Kalabalık/alkış, Zil/bildirim.
- Kaynaklar: dahili sentez ✅ (genişletilecek: riser, impact, whoosh, record scratch, vinyl stop, airhorn tarzı özgün sentez), Freesound API CC0 araması (indirilip yerelleştirilir), C1 paketleri.
- Her satır: oynat/durdur, dalga formu, süre, favori, "+" ekle, sürükle ✅.
- **Kabul:** "whoosh" araması sonuç verir, eklenen ses dışa aktarılan videoda çalar.

### F3 · Müzik
- Telifsiz müzik paketi (yalnızca açıkça yeniden dağıtıma izin veren lisanslar; her parçada lisans), tür/ruh hali filtresi (Phonk, Hype, Lo-fi, Sinematik, Komik), BPM etiketi.
- Eklenen müzikte: ritim algılama ✅ (`beats.js`), vuruşa kes ✅, otomatik ducking ✅, uzunluğa sığdır (döngü/kırp + son fade).

### F4 · Ses öğesi araçları
- Dalga formunda kırpma tutamaçları, fade tutamaçları (köşeden sürükle), ses seviyesi çizgisi (anahtar karelenebilir ses zarfı).

---

## FAZ G — Kayıt (Record) paneli

> **Durum (10.10.2026):** G1 3-2-1 geri sayım, oynatma kafasından kayıt (punch-in), "Seslendirme" izine otomatik yerleşim, aynı noktadan tekrar kayıtta **çoklu çekim** (önceki çekimler sessize alınır; Çekimler listesinden seç/sil) ✅; ölçülen süre WebM'de eksik süre bilgisini tamamlar. G2 gürültü bastırma (kayıtta tarayıcı + dışa aktarmada `afftdn`), otomatik seviye (kayıtta AGC + dışa aktarmada dengeleme), "kayıt sırasında oynat", kulaklık uyarısı ✅. G3 kamera (facecam): canlı önizleme, isteğe bağlı mikrofon sesi, en üst izde sağ alt köşe + yuvarlak maske ✅. G4 ekran kaydı: `getDisplayMedia` (Windows paylaşım seçicisi) ile ≤10 dk, en üst ize ✅ — Rust yakalama motoru yerine tarayıcı API'si kullanıldı.

- G1 Mikrofon seslendirme ✅ → ekle: **3-2-1 geri sayım**, oynatma kafasından kayıt (punch-in), kayıt bitince yeni ses izine otomatik yerleşim, **çoklu çekim (take)** listesi.
- G2 Seçenekler: gürültü bastırma (RNNoise/ffmpeg `arnndn`), otomatik seviye (normalize), "kayıt sırasında projeyi çal" ✅, "kulaklık uyarısı".
- G3 **Kamera kaydı (facecam reaksiyon)**: `getUserMedia({video})` → WebM → yeni video izine, varsayılan köşe yerleşimi (resim içinde resim), yuvarlak maske.
- G4 Ekran kaydı (isteğe bağlı): editör içinden kısa ekran kaydı (tutorial için) — Rust tarafındaki mevcut yakalama motorunu kullanır.
- **Kabul:** Kayıt sonrası seslendirme oynatma kafası konumunda, doğru senkronla zaman çizelgesinde.

---

## FAZ H — Altyazı

> **Durum (10.10.2026):** H1 otomatik / elle / SRT-VTT ✅. H2 Türkçe varsayılan + otomatik algılama, model seçimi (tiny/base/small/medium, boyutlarıyla; seçilen model yoksa indirilir — önceden başka model kuruluyken yeni model inmiyordu, düzeltildi), kaynak iz seçimi (mikrofon varsayılan), İngilizceye çeviri (`-tr`), satır başına karakter sınırı (`-ml`) ✅. H3 liste düzenleyici: başlangıç/bitiş saniye kutuları, ikiye böl, sonrakiyle birleştir, sil, tıkla→oynatma kafası, bul-değiştir ✅. H4 6 stil hazırı (Klasik, TikTok, Kelime vurgulu, Kutulu, Oyun HUD, Sarı film) + konum Alt/Orta/Üst, tümüne uygulanır ✅. H5 dışa aktarmada "Videoya göm / Ayrı iz / İkisi": ayrı iz MP4'te `mov_text`, MKV'de `srt` olarak açılıp kapatılabilir altyazı ✅.

- H1 Üç giriş (Medal birebir): **Otomatik oluştur** ✅, **Elle ekle** ✅, **SRT içe aktar** ✅ (+VTT ✅).
- H2 Otomatik oluşturma ayarları: dil (Türkçe varsayılan, otomatik algıla), model (tiny/base/small/medium — indirme yöneticisi, boyut gösterimi), **kaynak iz seçimi** (A10), İngilizceye çeviri seçeneği (whisper `--translate`), kelime başına maksimum satır uzunluğu, satır sayısı.
- H3 Altyazı listesi düzenleyicisi: metin düzenle, başlangıç/bitiş zamanı, böl, birleştir, sil, tıklayınca oynatma kafası oraya gider, bul-değiştir.
- H4 Stil hazırları (TikTok tarzı büyük harf, kelime vurgu ✅, kutulu, oyun HUD tarzı), konum (alt/orta/üst, güvenli alan), tüm altyazılara stil uygula.
- H5 Dışa aktarma: videoya göm ✅ / ayrı `.srt` ✅ / MKV içinde yumuşak altyazı izi ❌.
- **Kabul:** Mikrofon izinden Türkçe altyazı üretilir, Discord konuşmaları karışmaz.

---

## FAZ I — Sağ menü (Medal: General, Audio, Color, Filters, Effects, Animation)

> **Durum (10.10.2026):** I1 ters oynat ✅ (Rust `editor_reverse`: bölüm + tüm ses akışları `reverse/areverse`, bağlı ses izleri de ters dosyaya geçer; ≤120 sn), opaklık Genel'de ✅. I2 Ses panelinde Hız + perdeyi koru ✅, perde kaydırma (yarım ton) ✅, sol-sağ denge ✅, mono ✅ (önizleme: denge/mono; dışa aktarma: hepsi). I3 pozlama, vurgular/gölgeler/beyazlar/siyahlar, sıcaklık/renk tonu ✅, 8 bant HSL ✅, eğriler (ana + R/G/B, 5 nokta) ✅, otomatik renk (gri dünya + %1/%99 seviye) ✅, renk kopyala/yapıştır/sıfırla ✅ — hepsi tek grade shader'da (önizleme = dışa aktarma). I4 filtre kategorileri + favoriler ✅. I6 zamanlama eğrisi + 7 kombo hazırı ✅. I8 varsayılan geçiş süresi ✅. Kalan: LUT (.cube) içe aktarma, filtre hover önizlemesi, In/Out süresi tutamaçları, sessizlik kırpma, LUFS hedefli normalize.

### I1 · Genel (General)
- Hız: hazır düğmeler 0.5x/1x/1.5x/2x ✅, kaydırıcı ✅ (Medal aralığı 0.25x–4x; bizde 0.1–8 ✅), perdeyi koru ✅, hız rampası ✅.
- Kare dondur 0.5/1/3/5 sn ✅.
- Süre ✅, **ters oynat (reverse)** ❌ (ffmpeg `reverse` ile proxy üretimi), **opaklık / Alpha** 🔍 (Medal: Adjustments → Alpha) — Genel'de görünür yap.
- Dönüşüm: konum X/Y sayısal, ölçek, döndürme, yatay/dikey çevir ✅, kırp ✅, sığdır/doldur/uzat ✅, **karışım modu** (C6).
- Dikey düzen (bulanık arka plan, doldur, bölünmüş) ✅, otomatik yeniden çerçeveleme ✅.
- Bağlı ses: "Sesi ayır" ✅ → A5'e göre "Bağlantıyı kopar / bağla".

### I2 · Ses (Audio)
- Medal'daki gibi: Ses düzeyi % ✅, Fade In ✅, Fade Out ✅, **Hız bölümü Ses panelinde de** (0.5/1/1.5/2 + Preserve Pitch) — Medal ekranında var ❌.
- Ek: normalize (LUFS hedefi), gürültü azaltma ✅, EQ ✅, ses değiştirici ✅, perde kaydırma (pitch shift, yarım ton), stereo/mono, sol-sağ denge (pan), sessizlik kırpma.
- Çok akışlı videoda "Hangi ses izi?" seçimi (A4 kapalıysa).

### I3 · Renk (Color)
- Var: kanallar, renk, ışık ✅. Eklenecek: pozlama, sıcaklık, ton (tint), canlılık (vibrance), vurgular/gölgeler/beyazlar/siyahlar ayrı, **HSL renk başına** (8 renk), **eğriler (RGB curves)**, **LUT (.cube) içe aktar**, otomatik renk (auto contrast/white balance), "renk ayarını kopyala/yapıştır", sıfırla.

### I4 · Filtreler (Filters)
- 35 filtre + yoğunluk ✅. Eklenecek: kategori (Sinematik, Retro, S/B, Oyun), hover önizleme, favori, LUT'ları filtre olarak kaydetme.

### I5 · Efektler (Effects)
- D5 ile aynı yığın yönetimi; "VFX panelinden ekle" düğmesi.

### I6 · Animasyon (Animation)
- In / Out / Loop ✅, süre ✅. Eklenecek: yumuşatma eğrisi seçimi, In/Out süresini zaman çizelgesinde tutamaçla gösterme, "Kombo" (in+out birlikte) hazırları, metin için harf/kelime bazlı animasyon ✅ (metin paneli).

### I7 · Metin ve Şekil sekmeleri
- Metin: yazı tipi yükleme (sistem yazı tipleri listesi + .ttf içe aktar), hizalama, satır aralığı, çok satır, kutu genişliği ✅, emoji ✅.
- Şekil: C3.

### I8 · Hiçbir şey seçili değilken
- Proje paneli ✅ + arka plan rengi/bulanık, kare hızı, varsayılan geçiş süresi, ses izlerini ayırma tercihi (A4).

---

## FAZ J — Albümler

- J1 Veri: `albums.json` (Rust `engine/store.rs`): `{ id, name, coverClipId, clipIds[] (sıralı), createdAt, updatedAt, auto?: { game?, event?, person? } }`. Mevcut `clip.albums` etiketlerinden göç.
- J2 Kenar çubuğu: "Albümler" bölümü (liste + yeni albüm), albüm sayfası (ızgara, kapak, sürükle-bırak sıralama, kliptten çıkar).
- J3 Kliplerden: sağ tık / görüntüleyici → "Albüme ekle" (çoklu seçim ✅), albüme sürükle-bırak.
- J4 Otomatik albümler: oyuna göre, olaya göre ("Ace'ler", "Clutch'lar"), kişiye göre, "Auto Clips" (otomatik alınanlar — Medal filtresi), "Bulunduğum klipler" ✅.
- J5 Albüm işlemleri: montaj yap ✅ (albümden), klasöre aktar, paylaş (tüm kliplerin linki tek sayfa — cloud.rs ile HTML dizin sayfası), yeniden adlandır, sil (klipler silinmez).
- J6 Editör Kütüphane panelinde albüm filtresi.
- **Kabul:** Albüm silinince klipler kalır; albüm sırası yeniden açılışta korunur.

> **Durum (11.10.2026):** J1 Rust `engine/albums.rs` ✅ — üyelik geriye uyumlu olarak klibin `albums` etiketinde kalır (göç gerekmez), sıra/kapak/boş albümler `albums.json`'da; ad karşılaştırması büyük-küçük harf duyarsız, yeniden adlandırmada çakışan adlar birleşir. J2 sol menüde **Albümler** sayfası: albüm listesi + yeni albüm, ızgara, ★ kapak seç, sürükle-bırak sıralama, ✕ albümden çıkar, “Klip ekle” seçici ✅. J3 kenar çubuğundaki albüme klip sürükle-bırak ✅ (çoklu seçim ve görüntüleyici zaten vardı; artık aynı komutu kullanıyor). J4 Otomatik: Otomatik klipler, Bulunduğum klipler, olaya / oyuna / kişiye göre; “Albüm olarak kaydet” ✅. J5 montaj, klasöre aktar (`01 - başlık.mp4` sıralı), yeniden adlandır, sil (klipler kalır) ✅. J6 editör Kütüphane'de albüm süzgeci ✅. Kalan: albümü tek link ile paylaşma (bulut dizin sayfası).

---

## FAZ K — Medal ayarlarının tamamı (işlevsel)

Her satır: ayar → durum → yapılacak.

### K1 · Recording / Clip Settings
| Ayar | Durum | Yapılacak |
|---|---|---|
| Capture Clips (klip almayı aç/kapa) | 🔍 | Ana anahtar yoksa ekle; kapalıyken tampon durur |
| Clipping Hotkeys (çoklu, 15 sn–5 dk, özel) | ✅ | 15 sn/30 sn/1/2/5 dk + özel 🔍 |
| Start/Stop Long Recording Hotkey | ✅ | — |
| Bookmarks hotkey | ✅ | — |
| Automatically Record Entire Game Session | 🟡 | Ayrı anahtar: oyun açılınca oturum başlat, kapanınca bitir |
| Screenshots hotkey | ✅ | — |
| Game Switch Hotkey | ✅ | — |
| Voice Clipping | ✅ | — |
| Game Detection (elle oyun ekle) | ✅ | Liste + kaldır + "kaydetme" işareti 🔍 |

### K2 · Quality
| Ayar | Durum |
|---|---|
| Hazırlar Düşük/Standart/Yüksek/Özel | ✅ |
| Çözünürlük 2160p'ye kadar, FPS 24/30/60/120/144, Bitrate 3–100M | ✅ |
| Encoder GPU/CPU, Codec (H.264 varsayılan), GPU seçici | ✅ |
| Performans uyarısı (yüksek ayar düşük PC'de) | ❌ → GPU/CPU yükü göstergesi + uyarı |

### K3 · Audio
| Ayar | Durum | Yapılacak |
|---|---|---|
| Recording Mode: All PC Audio / Specific Apps (iz başına seviye) | ✅ | — |
| Mikrofon seçimi + giriş seviyesi | 🔍 | Cihaz listesi + kazanç kaydırıcısı + canlı seviye çubuğu |
| Mic Test | ✅ | — |
| Noise Suppression, Push To Talk, Mono | ✅ | — |

### K4 · Video Overlays (kamera)
- Toggle, cihaz seçici, önizleme ✅. Outplayed'den: "Her zaman kaydet" / "Sadece görünürken" ❌.

### K5 · Screen Recording
- Monitor seçimi, uygulama açılınca ekran kaydı, oyun açılınca oyuna geç ✅.

### K6 · Custom Game Settings
- Oyun başına mod, kalite, ses ✅; **oyun başına kısayol geçersiz kılma** 🔍; **Varsayılana dön** 🔍; Outplayed'den **"Tüm oyunlara uygula"** ❌.

### K7 · Auto Clipping → FAZ L.

### K8 · Cloud & Storage
| Ayar | Durum | Yapılacak |
|---|---|---|
| Auto Upload: Hemen / Oyun kapanınca / Asla | ✅ | — |
| Link süresi 14 gün / kalıcı | ✅ | — |
| Capture Folder | ✅ | — |
| **Drive Info** (disk kullanımı, boş alan, klip boyutları) | 🟡 | Ayarlarda disk çubuğu |
| Local Storage Limit (Yok, 1–500 GB, Özel) | 🟡 | Açılır menü değerlerini Medal'la eşitle 🔍 |
| Only Delete Full Length Recordings | ✅ | — |
| Use Recycle Bin | ✅ | — |
| Sync External Recorder + Synced listesi + Remove from Library | ✅ | — |

### K9 · "Free-up Space" penceresi (ekran görüntüsü 1, birebir) ❌
- Başlık + `Kullanılan: X GB / limit | Boş: Y GB (C:\)`.
- **Storage Analysis** çubuğu: Klipler · Editör dosyaları (proxy, dalga formu, film şeridi, ara kopya önbelleği) · Ek dosyalar (küçük resimler, geçici, whisper/ses önbelleği); "Kütüphaneye git" bağlantısı.
- **Set a Storage Limit** açılır menüsü (K8 ile aynı ayar).
- **Purge Files**: kaydedilmemiş düzenlemeler + editör önbelleğini sil, "Bu X MB boşaltacak" hesabı; onay iletişim kutusu.
- Kütüphane üst çubuğundan ve depolama uyarısından açılır.
- Rust: `storage_analysis()` ve `purge_editor_files()` komutları (`cleanup.rs`).

> **Durum (11.10.2026):** K1 “Klip almayı aç (Capture Clips)” ana anahtarı (kapatınca tampon durur, açınca başlar) ✅; “Oyun oturumunun tamamını kaydet” (oyun açılınca uzun kayıt başlar, oyun penceresi kapanınca biter; oyun ayarı önce gelir) ✅; özel süreli kısayollar zaten vardı ✅; eklenen oyunlar listesi + kaldır + “Kaydet” anahtarı ✅. K2 canlı sistem yükü (işlemci, NVIDIA GPU + NVENC, bellek) + kalite uyarıları (CPU kodlayıcı, 1440p120+/4K, düşük/yüksek bit hızı, anlık yük) + dakika başına dosya boyutu ✅. K3 mikrofon cihazı seçimi (WASAPI uç noktası; çıkarılırsa varsayılana döner) + kazanç + canlı seviye çubuğu ve kırpılma uyarısı ✅. K6 oyuna özel klip kısayolu (o oyunda ana kısayolun yerine geçer), “Tüm oyunlara uygula” ✅, Varsayılana dön zaten vardı. K8 depolama sınırı Medal değerleri (Yok, 1–500 GB, Özel) + disk bilgisi çubuğu ✅; temizlik artık favorileri ve albümdeki klipleri korur, MKV'leri de sayar, Geri Dönüşüm Kutusu ayarına uyar, küçük resmi de siler. K9 “Yer aç” penceresi: analiz çubuğu (klipler / editör / ek dosyalar), sınır seçimi, önizleme önbelleği + yarım dışa aktarma + geçici dosya temizliği, isteğe bağlı taslaklar; kenar çubuğundaki depolama halkasından, kütüphane araç çubuğundan, depolama uyarısından ve Ayarlar → Gelişmiş'ten açılır ✅ (Rust `engine/cleanup.rs`: `storage_analysis`, `purge_editor_files`). Kalan: K4 kamera “yalnızca görünürken kaydet” (Outplayed).

### K10 · Diğer (mevcut, korunacak)
- Bildirimler, Windows (başlangıç, küçültülmüş başla, odaklan, kapatınca çık, Game Mode, HAGS, yönetici), Gelişmiş (tampon türü, pencere yakalama, HDR, imleç, en-boy, yolu kopyala), Yayıncı modu ✅.

---

## FAZ L — Auto Clipping (Medal birebir, her oyun için)

> **Durum (10.10.2026):** L1 ✅ (ana anahtar, süre, canlı olay listesi, aranabilir oyun listesi, oyun/olay anahtarları, olay başına süre, Test düğmesi, eklenti kurulum düğmeleri), L2 ✅ (`auto_events.rs` kataloğu, `GameEvent.subkind`, ekran kaynaklarında çoklu öldürme sayacı, "Otomatik klipler" sekmesi), L3: CS2 (2K/3K/4K, headshot, bıçak) ✅, Dota 2 (çoklu öldürme, Aegis alındı) ✅, LoL (tüm Medal olayları) ✅, Rocket League (statfeed → katalog) ✅, War Thunder (yerel HUD API) ✅, Minecraft (latest.log) ✅, ekran algılamalı oyunlar katalog + öğretme düğmesi ✅. Kalan: Fortnite replay ayrıştırma (mesafe atışları), PUBG resmi API telemetrisi, Dota "Aegis Snatched", oyunlara hazır ekran şablonları (gerçek oyun ekranı gerekiyor), yeni exe adlarının (Rematch, R.E.P.O., Dragonwilds) doğrulanması.

### L1 · Ayarlar ekranı yeniden düzeni (Medal birebir)
1. **Auto Capture Events** — tüm oyunlar için ana anahtar.
2. **Auto Clipping Length** — olay öncesi / sonrası saniye (genel) + Outplayed gibi olay başına (≤180 sn) ayrı süre seçeneği.
3. **Session davranışı** — Full Session açıkken klip yerine **yer imi** ✅ (açık seçenek olarak göster).
4. **Auto Clipping Games** — arama kutulu oyun listesi; her oyun kartında: oyun simgesi, durum rozeti (**Resmi API** / **Eklenti gerekli** / **Ekran algılama** / **Genel (AI)**), oyun anahtarı, açılınca **olay listesi** (her olay ayrı onay kutusu + olay başına öncesi/sonrası süre + "klip / sadece yer imi").
5. **Eklenti gerekenler** için "Eklentiyi kur / yeniden kur" düğmesi ve durum (CS2/Dota GSI dosyası, Rocket League DefaultStatsAPI.ini) ✅ → kartın içine taşı.
6. **Sorun giderme** kartı: "Olay geldi mi?" canlı göstergesi (son olay, zaman, kaynak), Yayıncı modu uyarısı, oyunun replay ayarı gereksinimi (PUBG/Fortnite).
7. Test düğmesi: "Sahte olay gönder" (seçili oyun için klip hattını uçtan uca dener).

### L2 · Ortak olay hattı
- `telemetry.rs::GameEvent` şeması genişlet: `{ game, kind, subkind, title, detail, at, preSec, postSec, source: 'api'|'log'|'replay'|'screen'|'audio'|'voice', confidence }`.
- **Olay kimlik sözlüğü** (`events.rs` yeni): her oyun için `eventId → { tr ad, en ad, varsayılan açık?, varsayılan öncesi/sonrası, öncelik }`. UI ve motor bu sözlükten beslenir.
- **Birleştirme kuralı:** öncesi/sonrası pencereleri çakışan olaylar tek klipte birleşir; başlık en yüksek öncelikli olaydan ("3K" > "Kill"), zaman çizelgesine tüm olaylar işaret olarak yazılır ✅ (eventMarkers).
- **Çoklu öldürme sayacı:** oyun tarafı vermiyorsa kendi sayacımız (ör. 5 sn pencere / raunt bazlı).
- Klip adı olaydan ✅, kütüphanede **"Auto Clips"** filtresi ❌ (J4).
- Oyun kapalı/algılama düşükse **Outplayed fallback**: olay kaynağı ölüyse oturum moduna geç ve kullanıcıyı uyar.

### L3 · Oyun bazında algılama tablosu (Medal'ın desteklediği tüm oyunlar)

| Oyun | Kaynak (güvenli) | Medal olayları → bizim olay kimlikleri | Durum | Yapılacak |
|---|---|---|---|---|
| Counter-Strike 2 | GSI ✅ | Kill, 2K, 3K, 4K, Ace, Headshot, Death, Assist (+ Clutch ✅, Bomba kur/çöz, Raunt kazan, MVP, Bıçak/Zeus kill ekstra) | 🟡 | 2K/3K/4K ve **Headshot** ayrı olay + ayrı anahtar; `round.kills`/`state.round_killhs` farkından headshot; izleyici modu ayrımı ✅ |
| Dota 2 | GSI ✅ | Kill, Double, Triple, Ultra Kill, Rampage, Death, Assist, Aegis Picked Up, Aegis Snatched | 🟡 | `player.kill_streak`/`kills` farkıyla multi-kill; GSI `events` dizisinden aegis olayları 🔍 |
| League of Legends | Live Client Data API ✅ | Enemy Slain, Double/Triple/Quadra/Penta, Ace, Baron/Herald/Dragon/Voidgrub Steal + Kill, Turret, Inhibitor, Player Slain, Assist | 🟡 | `eventdata` → `Multikill`, `Ace`, `BaronKill`/`HeraldKill`/`DragonKill`/`HordeKill` (+`Stolen`), `TurretKilled`, `InhibKilled`; her biri ayrı anahtar |
| VALORANT | Resmi canlı olay API'si yok → **ekran algılama** (kill banner/kill feed), ses (kill sesi), yerel Riot istemcisi sadece maç durumu için 🔍 | Kill, 2K, 3K, 4K, Ace, Death, Assist, Knife Kill | 🟡 (öğretilen şablon) | Hazır şablonlar: 1080p/1440p/16:10 için kill banner bölgeleri; ölüm ekranı; bıçak kill = kill feed'de bıçak ikonu şablonu; raunt bazlı çoklu sayaç |
| Fortnite | **Ekran** (eleme bildirimi, eleme sayacı OCR, "Victory Royale") + maç sonu **replay dosyası** (`%LOCALAPPDATA%\FortniteGame\Saved\Demos\*.replay`) 🔍 | Eliminated Player, Long Distance Shot, Ludicrous Shot, Double Kill, Multi Kill, Got Eliminated, Victory Royale | 🟡 | Maç modunda replay ayrıştırma (açık kaynak format) → mesafe ile "uzun atış"; canlıda ekran |
| PUBG | Replay dosyaları ✅ + HUD algılama ✅ (+ PUBG resmi API telemetrisi, anahtar gerekli, maç sonu) | Chicken Dinner, Kill, Groggy, Down, Death | 🟡 | Groggy (rakibi düşürme) ve Down (düşürülme) ayrı; Chicken Dinner ekran şablonu ("WINNER WINNER") + replay sonucu |
| Rocket League | Resmi Stats API ✅ (eklenti: DefaultStatsAPI.ini) | Goal, Overtime Goal, Long Goal, Aerial, Bicycle, Backwards, Turtle, Hoops Swish, Own Goal, Pool Shot, Save, Epic Save, High Five, Low Five, Demolish, Assist | 🟡 | `StatfeedEvent` adlarını sözlüğe birebir eşle 🔍, her biri ayrı anahtar |
| EA SPORTS FC (Online / 25 / 26) | **Ekran** ("GOAL" banner, skor tabelası değişimi OCR) | Goal, Goal (Rakip), Own Goal, Own Goal (Rakip), Save, Save (Rakip), Shots, Player Pack Opening, Crafting | ❌ | Skor kutusu bölgesinde rakam değişimi = gol (hangi taraf); paket açma animasyonu şablonu |
| GTA V / FiveM | Sunucu SDK'sı (Medal'a özel) | FiveM sunucu olayları | ❌ (desteklenemez) | Genel algılama (L4) + ölüm ekranı ("WASTED" bölgesi şablonu kullanıcı öğretir) |
| Minecraft | **`logs/latest.log`** okuma (dosya, oyun belleği değil) | Sunucu olayları (Medal) → bizde: ölüm mesajları, oyuncu öldürme, başarım ("has made the advancement"), boss | ❌ | Log takipçisi (`minecraft.rs`), Java + Bedrock yolları 🔍, kendi kullanıcı adınla filtre |
| Roblox | Deneyim SDK'sı (Medal'a özel) | Deneyim olayları | ❌ (desteklenemez) | Genel algılama; `%LOCALAPPDATA%\Roblox\logs` ile sadece oyun giriş/çıkış = oturum bölme 🔍 |
| Rematch | **Ekran** (gol banner) | Goal Scored | ❌ | Şablon |
| R.E.P.O. | Medal BepInEx eklentisi | Death, Item Break | ❌ | Mod kurmak yerine ekran (ölüm ekranı) şablonu; isteğe bağlı topluluk eklentisi **yapılmaz** (lisans/anti-cheat riski yok ama bakım) |
| RuneScape: Dragonwilds | **Ekran** | Player Died | ❌ | Ölüm ekranı şablonu |
| War Thunder | **Yerel HUD API** `http://127.0.0.1:8111/hudmsg` + `/state` (oyunun kendi sunduğu) 🔍 | Plane/Tank/Ship Kill, Crash, Death | ❌ | `warthunder.rs`: damage mesajlarında oyuncu adıyla "shot down / destroyed / crashed" ayrıştırma |
| YAPYAP | **Ekran** | Deaths | ❌ | Şablon |

### L4 · Medal'ın desteklemediği oyunlar (projedeki oyun listesi + genel)

| Oyun | Kaynak | Olaylar | Yapılacak |
|---|---|---|---|
| Overwatch 2, Apex, R6 Siege, Battlefield 6/2042, Marvel Rivals, THE FINALS, Delta Force, CoD, Halo Infinite, Destiny 2, Spectre Divide, FragPunk | Ekran şablonu ✅ (öğretilen) | Kill, multi-kill, Death, Win | Hazır şablon paketleri (çözünürlük başına), çoklu sayaç, "Win/Victory" ekranı |
| Deadlock | GSI desteği 🔍; yoksa ekran | Kill, Death, Assist | Doğrula |
| SMITE 2, HotS, StarCraft II | SC2: yerel istemci API'si `localhost:6119/game` 🔍; diğerleri ekran | Kill/Death (MOBA), maç sonucu | SC2 maç başla/bitir ile maç bölme |
| Tek oyunculu / sandbox (Elden Ring, Cyberpunk, GTA, RDR2, Wukong, MH Wilds…) | Ekran (ölüm ekranı, boss yenildi banner) + ses | Death, Boss Defeated | Öğretilebilir şablon + hazır "YOU DIED" tarzı bölge |
| **Desteklenmeyen tüm oyunlar** | **Genel algılama (AI benzeri, yerel):** ses tepeleri ✅, mikrofonda bağırma ✅, hareket yoğunluğu ✅, kill feed bölgesinde ani değişim, sesli komut ✅, klip puanı ✅ | "Olası an" | Ayar: "Genel otomatik klip" (yer imi mi klip mi), hassasiyet kaydırıcısı, oyun başına aç/kapa |

### L5 · Olay → klip davranışı (tüm oyunlar)
- Olay başına: aç/kapa, öncesi/sonrası (≤180 sn), "klip" / "sadece yer imi" / "maç sonunda kes" (maç modu ✅).
- Otomatik klip sesi ✅, oyun içi bildirim ✅ (Outplayed "Captured Events" bildirimleri ayrı anahtar).
- Otomatik düzenleme şablonu (ağır çekim/zoom) ✅ → olay başına seçilebilir.
- Otomatik klipler otomatik albüme (J4) ve "Auto Clips" filtresine düşer.

### L6 · Testler
- Her kaynak için kayıtlı örnek veriyle birim test (GSI JSON, LoL eventdata JSON, RL statfeed JSON, War Thunder hudmsg JSON, Minecraft log satırları, PUBG replay) — `telemetry.rs` testlerine benzer.
- Ekran şablonları için örnek karelerle `screen_detect.rs` testleri ✅ genişlet.
- **Kabul:** Her oyun kartındaki her olay kutusu kapatılınca o olay klip üretmez (test edilir).

---

## FAZ M — Outplayed'de olup bizde olmayanlar

- M1 **Yakalama modları (oyun başına):** Highlights (olay klipleri) · **Full Match** (maç başından sonuna, olaylar yer imi, maç dışı süre "Misc") · Full Session ✅ · Manuel ✅. Olay kaynağı ölürse Highlights/Full Match → Full Session'a düş.
- M2 **Oturumu maçlara bölme:** olay verisi varsa uzun kayıt maç parçalarına ve "Misc" aralıklarına ayrılır; makas ikonu ile aç/kapa.
- M3 **Supercut** (`Ctrl+M`): maç seç → olay türleri seç → olay başına öncesi/sonrası → "Supercut oluştur"; ayrı öğe olarak oturumlarda görünür. (Mevcut maç özeti ✅ ile birleştir.)
- M4 **Son Silinenler:** elle silinen klipler N gün (varsayılan 3) saklanır, geri yükle / kalıcı sil, kotaya sayılmaz, geri yüklenen favori olur. (Geri Dönüşüm Kutusu ayarıyla birlikte çalışır.)
- M5 **Favoriler** koleksiyonu (yıldız) ve favoriler otomatik temizlikten muaf.
- M6 **Oyun içi pano (game dashboard):** kayıt durumu, oynama süresi, depolama, kalite (mod/çözünürlük/bitrate/FPS), tıklanabilir kısayol eylemleri; göster/gizle kısayolu, oyun başına aç/kapa (mevcut Alt+X kaplamasına sekme olarak) .
- M7 **Bildirimlerin kayda girmemesi** seçeneği ✅🔍; "Captured events" bildirimleri (kill, headshot, death) ayrı anahtar.
- M8 **Kamera: Her zaman / Sadece görünürken** (K4).
- M9 **Yedekle & Geri yükle:** ayarlar + kütüphane veritabanı + albümler → `.axtbackup` (zip); geri yüklemede birleştir; editör projeleri isteğe bağlı.
- M10 **Oyun başına kısayollar + "Tüm oyunlara uygula"** (K6).
- M11 **Uygulama içinde yeniden adlandırma** ✅🔍, dosya diskte taşınırsa kütüphane bağlantısını yeniden bulma (hash ile).
- M12 **Maç görünümü:** zaman çizelgesinde olay işaretleri, olay türüne göre filtre, işarete tıklayınca o ana atla, maç istatistikleri ✅ (CS2) → LoL/Dota/RL için de.

> **Durum (11.10.2026):** M1 maç yakalama biçimi: genel (Ayarlar → Otomatik klip → Maç modu) ve oyun başına (Oyun Ayarları → Maç yakalama): *Olay anında klip* · *Maç sonunda vurgular* · **Tüm maç (Full Match)** — maçın tamamı tek video, olaylar işaret (100 dk'ya kadar tampon) ✅. M2 Uzun kayıtlar sayfasında “Maçlara böl”: kaydın süresine düşen her maç ayrı “Maç” klibi olur, yer imleri taşınır ✅. M3 **Supercut** (`Ctrl+M`, Maçlar sayfası): olay türleri + öncesi/sonrası; tüm maç videosu varsa onun işaretlerinden, yoksa olay kliplerinden; akış kopyasıyla birleştirir, tüm ses izleri korunur ✅. M4 **Son Silinenler** (Kütüphane sekmesi): elle silinen klipler N gün (varsayılan 3, ayarlanabilir/kapatılabilir) `trash/` klasöründe; geri yükle (favori olur) / kalıcı sil; kotaya sayılmaz ✅. M5 favoriler + otomatik temizlikten muaf (K) ✅. M6 **Oyun içi pano** (Alt+X kaplamasında “Pano” sekmesi): kayıt durumu, oyun + oynama süresi, depolama, kalite, tıklanabilir Klip / Ekran görüntüsü / Uzun kayıt / Yer imi ✅. M7 “Yakalanan olaylar” bildirimi ayrı anahtar (bildirim penceresi kayda girmez) ✅. M9 **Yedekle & geri yükle** (`.axtbackup`, birleştirerek; editör projeleri ve ayarlar isteğe bağlı) ✅. M10 (K6) ✅. M11 dosya parmak izi (boyut + baş/son 1 MB SHA-256; eski kayıtlara arka planda eklenir) + “Kayıp dosyaları yeniden bul” (Ayarlar ve kütüphane uyarısı) ✅. M12 Maçlar sayfasında **maç zaman çizelgesi**: olay noktaları, türe göre süzgeç, tıklayınca klip o anda açılır — tüm oyunlar için ✅. Kalan: M1'de olay kaynağı kesilirse Full Session'a düşme, M8/K4 kamera “yalnızca görünürken”, panonun oyun başına aç/kapa ayarı.

---

## FAZ N — Doğrulama ve sürüm

1. Her faz sonunda: `npm run build`, `cargo check`, `cargo test --lib`, canlı test (`AXT_LIVE_TEST`).
2. Elle test listesi: 3 kaynaklı klip → editör → izleri ayır → Discord'u sustur → altyazıyı mikrofondan üret → chroma + sticker + GIF + geçiş + soundbyte ekle → render → çıktıyı ffprobe ile kontrol.
3. Performans: 1080p60 önizleme ≥ 60 FPS (5 katman + 3 efekt), 4 ses izi ile CPU artışı < %10.
4. Eski projeler ve eski (tek izli) kliplerle geri uyumluluk.
5. Atıflar ekranı (Ayarlar → Hakkında → Lisanslar) tüm varlık paketleri için.
6. README ve `AXT_CAPTURE_PROMPT.md` güncelle, sürüm 2.6.0 notları.

> **Durum (11.10.2026):** N1 `scripts/kontrol.bat` (npm build + 101 Rust birim testi) ve yeni `scripts/canli-test.bat` (5 uçtan uca test + ffprobe özeti) ✅ — canlı testler iki gerçek hata buldu ve düzeltildi: Supercut akış kopyası anahtar kareye kaydığı için 4 sn yerine 13 sn çıkıyordu (artık görüntü yeniden kodlanır, 5 ses izi korunur), hedef boyutlu MP4 dönüştürme çağıranın verdiği süreye güveniyordu (2 MB hedef 3,8 MB çıkıyordu; artık gerçek süre ölçülür). N2 elle editör testi adım adım `docs/TEST_LISTESI.md`'de; arka uç kısmı (ses miksi, dönüştürme, çok izli kesme) canlı testlerde otomatik ✅. N3 Ayarlar → Hakkında: önizleme performans testi (1080p, 5 katman + 3 efekt, hedef 60 FPS) ve ses yükü testi (4 iz, hedef < %10) — sonuçlar kullanıcının GPU'sunda alınacak 🔍. N4 eski projeler `upgradeProject` ile güncelleniyor; 2.4/2.5'ten kalma 6 gerçek projeyle çizim testi, eski klip/ayar dosyaları birim testi ✅. N5 Lisanslar ve atıflar (uygulama içeriği, indirilen GIPHY/Pixabay/Freesound dosyaları kaynak + yazar, paketler, servis koşulları, açık kaynak bileşenler) ✅. N6 README, `AXT_CAPTURE_PROMPT.md` (§9), `docs/SURUM_2.6.0.md`, sürüm 2.6.0 (package.json, tauri.conf.json, Cargo.toml) ✅.

---

## Önerilen uygulama sırası

1. **A1–A10** (ses izleri) — kullanıcı için en görünür eksik, diğer işlerin (altyazı, render) temeli.
2. **L1–L6** (auto clipping) — önce L1+L2 (ekran ve olay sözlüğü), sonra L3 resmi API'li oyunlar (CS2, Dota, LoL, RL), sonra log/HUD API'li (War Thunder, Minecraft), sonra ekran şablonlu oyunlar, en son L4 genel.
3. **B1–B4**, **I1–I8** (editör kabuğu ve sağ menü eksikleri).
4. **C1** (paket altyapısı) → **C2–C6**, **F1–F4**, **E1–E7**, **D1–D6**.
5. **G**, **H**, **J**.
6. **K9** (Free-up Space) ve K tablosundaki 🔍 maddeler.
7. **M1–M12**.
8. **N**.

## Kaynaklar
- Medal Auto Clipping: https://medal.tv/auto-clipping
- Medal desteklenen oyunlar ve olaylar: https://support.medal.tv/support/solutions/articles/48001152414
- Medal ayarları: https://support.medal.tv/support/solutions/articles/48001271487
- Medal VFX: https://support.medal.tv/support/solutions/articles/48001201806
- Medal yeni editör: https://medal.tv/blog/posts/the-new-and-improved-medal-video-editor
- Outplayed kullanım: https://support.overwolf.com/support/solutions/articles/9000284659
