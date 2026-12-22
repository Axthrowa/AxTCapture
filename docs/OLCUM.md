# Ölçümler (2.8.1)

Makine: Ryzen 5 7500F (12 iş parçacığı), RTX 5070, Windows 11, 1080p60. Paketli ffmpeg 8.1.
Hedefler `PLAN_ODAK_2026-12.md` içindeki H1 ve H2'dir.

## Bileşenler

`cargo test --release --lib olcum -- --nocapture`, `AXT_OLCUM=<2 sn'lik segment klasörü>`. İkişer koşu.

| İş | Önce | Sonra | Görev |
|---|---|---|---|
| Ekran algılama, PUBG + 1 şablon (2 sn'lik segment başına) | 320–337 ms | 142–147 ms | R3 |
| Ekran algılama, PUBG + 3 şablon | 679–708 ms | 146–147 ms | R3 |
| Segment başına incelenen kare | 64 | 2 | R3 |
| 30 sn klip kaydı (17 segment) | 529–570 ms | 174–196 ms | R7 |
| 10 dk oturum kaydı (300 segment, 1,3 GB) | 5,9–7,4 sn | 1,7–1,9 sn | R7 |
| Klip/oturum başına ffprobe | segment sayısı + 1 | 1 | R7 |
| Kayıt sırasında gereken ek disk | oturumun 2 katı | 1 katı | R7 |
| Birleşim yerinde görüntü/ses boşluğu (NVENC HEVC, her 2 sn'de bir) | ~40 ms | 0 | R7 |
| İşçi döngüsünde ayar kopyası (100 ms'de bir) | 0,001 ms | değişmedi | R6: sorun değil |
| Pencere listesi (hata ayıklama derlemesi) | 0,5–1,1 ms | değişmedi | R6: sorun değil |

R3 doğrulaması: beş gerçek PUBG klibinde eski ve yeni tarama aynı sonucu verdi. Yalnızca birinde olay
(yere yıkma) var; öldürme anı içeren klip yok.

## Uygulamanın tamamı (H1)

Uygulamayı çalıştırmak gerçek ayarlara, kütüphaneye ve oyun yapılandırmalarına dokunduğu için bu satırları
kullanıcı doldurur. Betik yalnızca okur:

    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\olcum.ps1 -Etiket "tepsi, oyun yok"
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\olcum.ps1 -Etiket "kayıt açık" -Oyun TslGame.exe

FPS sütunu için PresentMon gerekir; kayıt kapalıyken ve açıkken aynı sahnede birer kez ölçülür. Betiğin
PresentMon yolu burada denenmedi (kurulu değil).

| Durum | İşlemci % | Özel bellek MB | GPU 3D % | GPU kodlayıcı % | Oyun FPS |
|---|---|---|---|---|---|
| Yalnız kayıt hattı (ffmpeg, masaüstü 60 FPS, NVENC) | 0,13 | 559 | 0,0 | 15,7 | - |
| Tepsi, oyun yok | ölçülmedi | ölçülmedi | ölçülmedi | ölçülmedi | - |
| Oyunda, kayıt kapalı / açık | ölçülmedi | ölçülmedi | ölçülmedi | ölçülmedi | ölçülmedi |

## Kodlama: boyut ve kalite (Q1, H2)

`AXT_OLCUM_KODLAMA=<video klasörü> AXT_OLCUM_BAS=20 cargo test --lib olcum::kodlama -- --nocapture` (75 sn).
Kayıt hattının kendi argümanları kullanılır, tavan 20 Mbps, 1080p60, her sahneden 6 saniye. VMAF paketli
ffmpeg'den. Kaynaklar ~8-12 Mbps'lik hazır klipler: ham oyun görüntüsünde boyut daha büyük, VMAF daha düşük çıkabilir.

| Sahne | Kodlayıcı | CQ | Mbps | 30 sn klip MB | VMAF | Hız |
|---|---|---|---|---|---|---|
| CS2-30fps | hevc_nvenc | 23 | 14.4 | 54.0 | 95.2 | 1.7x |
| CS2-30fps | hevc_nvenc | 26 | 10.4 | 39.1 | 94.0 | 2.9x |
| CS2-30fps | hevc_nvenc | 28 | 8.1 | 30.5 | 92.8 | 2.9x |
| CS2-30fps | hevc_nvenc | 30 | 6.3 | 23.5 | 91.3 | 2.9x |
| CS2-30fps | av1_nvenc | 26 | 9.5 | 35.6 | 94.5 | 6.0x |
| CS2-30fps | av1_nvenc | 28 | 7.2 | 27.0 | 93.4 | 6.7x |
| CS2-30fps | h264_nvenc | 28 | 11.5 | 43.1 | 92.6 | 6.5x |
| PUBG-60fps | hevc_nvenc | 23 | 16.6 | 62.1 | 97.6 | 2.8x |
| PUBG-60fps | hevc_nvenc | 26 | 11.6 | 43.3 | 96.4 | 2.8x |
| PUBG-60fps | hevc_nvenc | 28 | 8.9 | 33.4 | 95.0 | 2.8x |
| PUBG-60fps | hevc_nvenc | 30 | 6.7 | 25.2 | 92.9 | 2.7x |
| PUBG-60fps | av1_nvenc | 26 | 10.8 | 40.7 | 96.5 | 6.0x |
| PUBG-60fps | av1_nvenc | 28 | 8.2 | 30.8 | 95.0 | 6.4x |
| PUBG-60fps | h264_nvenc | 28 | 11.4 | 42.7 | 94.5 | 6.0x |
| PUBG2-60fps | hevc_nvenc | 23 | 14.8 | 55.5 | 96.0 | 2.6x |
| PUBG2-60fps | hevc_nvenc | 26 | 10.3 | 38.7 | 94.2 | 2.9x |
| PUBG2-60fps | hevc_nvenc | 28 | 7.9 | 29.7 | 92.4 | 2.9x |
| PUBG2-60fps | hevc_nvenc | 30 | 6.1 | 22.7 | 90.1 | 2.9x |
| PUBG2-60fps | av1_nvenc | 26 | 9.8 | 36.8 | 94.4 | 6.5x |
| PUBG2-60fps | av1_nvenc | 28 | 7.4 | 27.7 | 92.7 | 6.7x |
| PUBG2-60fps | h264_nvenc | 28 | 9.6 | 36.0 | 92.2 | 6.5x |
| durağan sahne | hevc_nvenc | 23 | 2.3 | 8.8 | 96.8 | 2.9x |
| durağan sahne | hevc_nvenc | 26 | 1.8 | 6.8 | 96.4 | 2.9x |
| durağan sahne | hevc_nvenc | 28 | 1.5 | 5.7 | 96.0 | 2.9x |
| durağan sahne | hevc_nvenc | 30 | 1.3 | 4.8 | 95.4 | 2.9x |
| durağan sahne | av1_nvenc | 26 | 1.8 | 6.6 | 96.1 | 7.3x |
| durağan sahne | av1_nvenc | 28 | 1.4 | 5.1 | 95.6 | 6.0x |
| durağan sahne | h264_nvenc | 28 | 1.8 | 6.8 | 95.0 | 6.4x |

**H2 hedefi (30 sn klip ≤ 25 MB ve VMAF ≥ 93) hareketli sahnede karşılanmıyor.**

| Ayar | 30 sn klip | VMAF |
|---|---|---|
| HEVC, CQ 26 ("Yüksek", varsayılan) | 39–43 MB | 94,0–96,4 |
| AV1, CQ 26 ("Yüksek") | 36–41 MB | 94,4–96,5 |
| HEVC, CQ 28 ("Dengeli") | 30–33 MB | 92,4–95,0 |
| AV1, CQ 28 ("Dengeli") | 27–31 MB | 92,7–95,0 |
| HEVC, CQ 30 ("Düşük") | 23–25 MB | 90,1–92,9 |

AV1 aynı ayarda HEVC'den %5–11 küçük, VMAF farkı en çok 0,6. Aynı kalite ayarında daha fazla küçülme
beklenmiyor; gerçekçi hedef: "Dengeli"de AV1 ≤ 31 MB, HEVC ≤ 34 MB. HEVC satırları Q3 sonrasıdır.

## NVENC ince ayarı (Q3)

Üç hareketli sahne, iki CQ. Aynı ölçüt değerinde dosya boyutundaki ortalama değişim; eksi iyidir.

| HEVC seçeneği | VMAF'a göre | XPSNR'a göre | Karar |
|---|---|---|---|
| B-kare yok | +%3,5 | - | Hayır |
| 3 B-kare + referans | %0 | - | Zaten böyle (ön ayarın varsayılanı) |
| İleri bakış 20 | -%0,2 | - | Hayır: sahneye göre +%6 ile -%8 |
| Çeyrek çözünürlüklü iki geçiş | -%0,6 | - | Hayır |
| p5 | -%0,4 | - | Hayır |
| p6 | -%4,6 | -%2,7 | Birleşimde |
| Zamansal AQ | -%2,6 | -%1,3 | Birleşimde |
| **p6 + zamansal AQ** | **-%6,9** | **-%4,0** | **Evet, 1080p60 ve altında** |
| Uzamsal AQ kapalı | -%9,4 | +%9,7 | Hayır: ölçütler ters; düz ve karanlık alanlar bozulabilir |
| 2 sn'de bir anahtar kare | -%6,1 | - | Şimdi değil: ekran algılama saniyede bir anahtar kareye dayanıyor |
| uhq | -%5,6 | - | Hayır: aynı CQ'da dosya büyüyor, sahneye göre +%1 ile -%13 |

AV1'de hiçbir seçenek iki ölçütte birden %2'den fazla kazandırmadı; ayarı değişmedi.

p6 aynı CQ'da dosyayı küçültmez, kaliteyi artırır. Bu yüzden CQ bir artırıldı: varsayılan ayarda 30 sn klip
41–48 MB'tan 39–43 MB'a indi (sahneye göre %6–13), VMAF farkı en çok 0,2. Durağan sahnede klip 1 MB büyüdü.

Yük (RTX 5070, 1080p60): kodlayıcı birimi %13'ten %23–32'ye çıktı; oyunun kullandığı 3D birimi ve güç aynı kaldı.
4K'da p6 yalnızca 53 FPS verdi (p4: 146), bu yüzden 1080p60 üstünde p4 kalır. NVIDIA'nın tablosunda en ağır ön
ayar bile listelenen en yavaş kuşakta 1080p'de 171 FPS. Kart zamansal AQ'yu desteklemiyorsa eski argümanlar kullanılır.

## Bit hızı sınırı ve kodek (Q6)

Üç klipten 4 saniye, 1080p60, kayıt argümanları, CQ 28 ("Dengeli"). İki hareketli sahnenin VMAF'ı; durağan
sahne 5 Mbps ve üstünde hep 94'ün üstünde.

| Üst sınır | H.264 | HEVC | AV1 |
|---|---|---|---|
| 3 Mbps | 66–70 | 83–85 | 87–88 |
| 5 Mbps | 82–83 | 91–92 | 93 |
| 8 Mbps | 92–93 | 95–97 | 95–98 |
| 12 Mbps | 95–98 | 95–98 | 95–98 |
| 17 Mbps | 95–98 | 95–98 | 95–98 |

- Aynı kalite için H.264, HEVC'nin yaklaşık 1,6 katı bit hızı ister. Uyarı eşikleri kodeğe göre ayrıldı.
- Sınır yeterliyse yükseltmek dosyayı büyütmez: 12'den 17 Mbps'ye çıkınca HEVC ve AV1 boyutu aynı kaldı.
- Hazır ayarların CQ'su kodeğe göre değiştirilmedi. AV1'in ölçeği zaten çevriliyor; H.264 ve HEVC aynı CQ'da
  en çok 0,6 VMAF ayrılıyor (Q1 tablosu). Hazır ayarların bit hızı sınırı üç kodekte de yetiyor.

## Boyuta sığdırma (Q8)

Üç PUBG klibi, 59–60 saniye, 64–81 MB. "Paylaş → Boyuta sığdır" çıktısı (RTX 5070):

| Hedef | NVENC çıktısı | Süre | Yazılım (h264_mf) çıktısı | Süre |
|---|---|---|---|---|
| 10 MB | 8,2–9,2 MB, 720p30 | 4–5 sn | 9,2–10,0 MB, 720p30 | 3–6 sn |
| 50 MB | 36–45 MB, 1080p | 7–14 sn | ölçülmedi | |

Çözünürlük, piksel başına 0,04 bit kalacak biçimde seçilir. Aynı kliplerden 8 saniyenin VMAF'ı (1080p'ye
büyütülerek; kalın olan seçilen):

| Bit hızı | 1080p | 720p | 540p |
|---|---|---|---|
| 1,2 Mbps, 30 FPS | 46 / 97 / 64 | **65 / 88 / 68** | 65 / 76 / 64 |
| 2,5 Mbps, 60 FPS | 64 / 97 / 74 | **73 / 88 / 73** | |
| 5,2 Mbps, 60 FPS | **84 / 97 / 85** | 87 / 88 / 82 | |

- Hareketli sahnede (ilk klip) düşük bit hızında 1080p'de kalmak 720p'den 19 puan kötü.
- Durağan sahnede (ikinci klip) 1080p daha iyi olurdu; seçim içeriğe bakmaz, yalnızca bit hızına bakar.
- Klipler yaklaşık 30 FPS olduğundan 60 FPS satırları kare hızı seçimini ölçmez.
- `h264_mf` varsayılan kipinde istenen bit hızını %38–74 aştı; `pc_vbr` 2,4 ve 6 Mbps'de tuttu, 1 Mbps'de yine
  aştı. Aşan çıktı daha düşük bit hızıyla ya da çözünürlükle yeniden kodlanır.

## Kareyi işlemciye indiren yollar (R11)

Sentetik kare, 240 tekrar, kodlayıcısız. Kare başına işlemci süresinden kaynağı okuma payı çıkarıldı;
yüzde, 60 FPS'te 12 iş parçacığının payıdır. Son sütun zincirin ulaşabildiği en yüksek hızdır (okuma dahil).

| Yol | 1080p | 1440p | 1440p en yüksek |
|---|---|---|---|
| NVENC/AMF, kare ekran kartında kalır | ~0 | ~0 | - |
| SDR indir + NV12 (QSV, filigran, kamera kaplaması, yazılım) | 8 ms, %4 | 11 ms, %5 | 145 FPS |
| HDR ton eşleme, önce (işlemcide) | 75 ms, %38 | 137 ms, %69 | **41 FPS** |
| HDR ton eşleme, sonra (ekran kartında) | 6 ms, %3 | 8 ms, %4 | 73 FPS |

- **HDR:** eski yol 1440p60'a yetişemiyordu. Ayrıca ffmpeg 16 bit kareyi çevirirken 80 nitin üstünü kırptığından
  SDR beyazı ve parlak bölgeler düz gri (170) çıkıyordu; şimdi SDR beyazı 238, tepe 255. Gerçek HDR ekranda **denenmedi**
  (sentetik kare ve SDR ekranda sahte HDR kipiyle bakıldı).
- **HDR açılışı:** ilk segment 1,5 sn'de yazılıyor (SDR'de 0,3 sn), ilk seferde buna ~1,5 sn'lik deneme eklenir.
  Yoğun derlemenin hemen ardından Vulkan birkaç kez ~10-20 sn'de açıldı; ardışık 162 açılışta tekrarlanmadı,
  nedeni bulunamadı. Hat bu sürede beklenir, kayıt geç başlar.
- **Renk:** işlemciden geçen kareler BT.601 ile, etiketsiz yazılıyordu; Chrome'da yeşil 192 yerine 163, kırmızı
  (255,24,0) görünüyordu. Artık BT.709 ve etiketli.
- **QSV:** sıfır kopya yolu yazılmadı. Yük %4–5; bu makinede Intel ekran kartı olmadığından denenemezdi. Dönüşümü
  ekran kartına taşıyan `scale_d3d11` NVIDIA'da BGRA kareyle açılmıyor (80070057).

AMD ve Intel (Q2) **ölçülmedi**: bu makinede o donanım yok. Yalnızca argümanların paketli ffmpeg'de geçerli
olduğu denetlendi. "NVENC'in en çok %15 üstünde" ölçütü o kartlarda `olcum::kodlama` benzeri bir koşu ister.
