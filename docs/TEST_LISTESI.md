# AxT Capture — Test listesi (Faz N)

## 1. Otomatik testler

| Komut | Ne yapar | Çıktı |
|---|---|---|
| `scripts\kontrol.bat` | `npm run build` + `cargo test --lib` (birim testleri) | `scripts\kontrol.log` |
| `scripts\canli-test.bat` | Gerçek ekran/ses ve gerçek dosyalarla uçtan uca testler (aşağıda) | `scripts\canli.log` |

`canli-test.bat` sırası (oyun kapalıyken çalıştır, ~2 dk; masaüstü ~40 sn kaydedilir):

1. Cihazlar ve sistem yükü (`AXT_PROBE=devices`): kameralar, mikrofonlar, ses çalan uygulamalar, işlemci/GPU yükü, boş alan.
2. Tampon → klip → geçmiş aralık → uzun kayıt + yer imi → ekran görüntüsü (`AXT_LIVE_TEST`).
3. Bağlı klasör, yedek disk, kamera açılamayınca kamerasız devam (`AXT_LIVE_TEST2`).
4. Editör ses miksi (gürültü azaltma, EQ, ses efekti, kısma) ve GIF/WebM/MP3/MP4 dönüştürme (`AXT_EDITOR_TEST`).
5. Faz M: çok izli klipten Supercut (ses izleri korunur), Son Silinenler (sil/geri yükle/kalıcı sil), taşınan dosyayı yeniden bulma, uzun kaydı maçlara bölme, yedekle → başka kütüphaneye geri yükle (`AXT_LIVE_TEST3`).
6. Üretilen tüm videoların `ffprobe` özeti (akışlar, süre).

Örnek klip: `Videolar\AxTCapture\test\test_ses_izleri.mp4` (5 ses izli). Her adımın sonucu `T1_EXIT` … `T5_EXIT` satırlarında (0 = geçti).

## 2. Uygulama içi testler (Ayarlar → Hakkında)

- **Önizleme performans testi**: 1920×1080, 5 video katmanı + 3 efekt, 300 kare. Hedef ≥ 60 FPS (gerçek GPU'da).
- **Ses yükü testi**: 4 ses izi aynı anda; hedef işlemci artışı < %10.

## 3. Elle uçtan uca test (editör)

1. Ayrı ses izleri açıkken (Ayarlar → Ses: oyun + Discord + mikrofon, “Ayrı ses izleri”) 20 sn'lik klip al.
2. Klibi düzenleyicide aç → izler kendiliğinden ayrılır (Oyun / Discord / Mikrofon). Discord izini sustur.
3. Altyazı → Otomatik → kaynak: Mikrofon → oluştur. Bir satırı düzelt, “TikTok” stilini uygula.
4. Öğeler → Chroma: yeşil ekran videosu ekle (anahtar renk otomatik). Sticker ve bir GIF ekle.
5. Klibi ikiye böl, araya “Glitch” geçişi bırak. Ses → Soundbytes'tan bir ses ekle.
6. Videoyu oluştur: 1080p60, altyazı “Videoya göm”.
7. Çıktıyı kontrol et: `ffprobe -v error -show_entries stream=codec_type,codec_name,r_frame_rate:format=duration -of compact <dosya>` → süre doğru, 60 fps, ses izinde Discord duyulmamalı, altyazılar görüntüde.

## 4. Geri uyumluluk

- Eski klip kayıtları ve ayar dosyaları: birim testi `old_clip_and_settings_files_load`.
- Eski editör projeleri: açılırken `upgradeProject` ile güncel biçime getirilir (eksik renk/dönüşüm/animasyon alanları, kayıp izler). Bu sürümde 2.4/2.5'te kaydedilmiş 6 gerçek projeyle çizim testi yapıldı.
- Eski (tek izli) klipler editörde tek ses iziyle açılır; “izleri ayır” seçeneği görünmez.
