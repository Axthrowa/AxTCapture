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
| CS2-30fps | hevc_nvenc | 23 | 15.9 | 59.7 | 95.1 | 6.1x |
| CS2-30fps | hevc_nvenc | 26 | 11.9 | 44.8 | 94.0 | 5.9x |
| CS2-30fps | hevc_nvenc | 28 | 9.2 | 34.6 | 92.8 | 6.1x |
| CS2-30fps | hevc_nvenc | 30 | 7.0 | 26.3 | 91.3 | 6.2x |
| CS2-30fps | av1_nvenc | 26 | 9.5 | 35.6 | 94.5 | 6.0x |
| CS2-30fps | av1_nvenc | 28 | 7.2 | 27.0 | 93.4 | 6.7x |
| CS2-30fps | h264_nvenc | 28 | 11.5 | 43.1 | 92.6 | 6.5x |
| PUBG-60fps | hevc_nvenc | 23 | 17.7 | 66.3 | 97.6 | 5.7x |
| PUBG-60fps | hevc_nvenc | 26 | 12.7 | 47.7 | 96.5 | 4.6x |
| PUBG-60fps | hevc_nvenc | 28 | 9.7 | 36.3 | 95.2 | 5.6x |
| PUBG-60fps | hevc_nvenc | 30 | 7.4 | 27.6 | 93.4 | 5.6x |
| PUBG-60fps | av1_nvenc | 26 | 10.8 | 40.7 | 96.5 | 6.0x |
| PUBG-60fps | av1_nvenc | 28 | 8.2 | 30.8 | 95.0 | 6.4x |
| PUBG-60fps | h264_nvenc | 28 | 11.4 | 42.7 | 94.5 | 6.0x |
| PUBG2-60fps | hevc_nvenc | 23 | 15.3 | 57.3 | 95.7 | 5.4x |
| PUBG2-60fps | hevc_nvenc | 26 | 11.0 | 41.2 | 94.0 | 6.0x |
| PUBG2-60fps | hevc_nvenc | 28 | 8.4 | 31.5 | 92.2 | 3.9x |
| PUBG2-60fps | hevc_nvenc | 30 | 6.5 | 24.2 | 90.0 | 5.8x |
| PUBG2-60fps | av1_nvenc | 26 | 9.8 | 36.8 | 94.4 | 6.5x |
| PUBG2-60fps | av1_nvenc | 28 | 7.4 | 27.7 | 92.7 | 6.7x |
| PUBG2-60fps | h264_nvenc | 28 | 9.6 | 36.0 | 92.2 | 6.5x |
| durağan sahne | hevc_nvenc | 23 | 2.0 | 7.6 | 96.0 | 6.3x |
| durağan sahne | hevc_nvenc | 26 | 1.6 | 5.8 | 95.3 | 6.3x |
| durağan sahne | hevc_nvenc | 28 | 1.3 | 4.9 | 94.6 | 6.2x |
| durağan sahne | hevc_nvenc | 30 | 1.1 | 4.1 | 93.9 | 6.3x |
| durağan sahne | av1_nvenc | 26 | 1.8 | 6.6 | 96.1 | 7.3x |
| durağan sahne | av1_nvenc | 28 | 1.4 | 5.1 | 95.6 | 6.0x |
| durağan sahne | h264_nvenc | 28 | 1.8 | 6.8 | 95.0 | 6.4x |

**H2 hedefi (30 sn klip ≤ 25 MB ve VMAF ≥ 93) hareketli sahnede karşılanmıyor.**

| Ayar | 30 sn klip | VMAF |
|---|---|---|
| HEVC, CQ 26 ("Yüksek", varsayılan) | 41–48 MB | 94,0–96,5 |
| AV1, CQ 26 ("Yüksek") | 36–41 MB | 94,4–96,5 |
| HEVC, CQ 28 ("Dengeli") | 32–36 MB | 92,2–95,2 |
| AV1, CQ 28 ("Dengeli") | 27–31 MB | 92,7–95,0 |
| HEVC, CQ 30 ("Düşük") | 24–28 MB | 90,0–93,4 |

AV1 aynı ayarda HEVC'den %12–22 küçük, kalite aynı (en çok ±0,6 VMAF). Kalan farkı kapatabilecek işler Q3'te
(B-kare, ileri bakış, 2 sn'lik anahtar kare). Olmazsa gerçekçi hedef: AV1'de ≤ 32 MB, HEVC'de ≤ 37 MB.

AMD ve Intel (Q2) **ölçülmedi**: bu makinede o donanım yok. Yalnızca argümanların paketli ffmpeg'de geçerli
olduğu denetlendi. "NVENC'in en çok %15 üstünde" ölçütü o kartlarda `olcum::kodlama` benzeri bir koşu ister.
