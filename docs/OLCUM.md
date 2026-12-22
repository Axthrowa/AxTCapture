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
