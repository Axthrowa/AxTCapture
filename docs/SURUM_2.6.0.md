# AxT Capture 2.6.0 — Sürüm notları

Bu sürüm, Medal / Outplayed eşitliği planının (docs/PLAN_MEDAL_PARITY.md, Faz A–N) tamamıdır.

## Kayıt
- **Ayrı ses izleri**: oyun, Discord, masaüstü ve mikrofon her klipte ayrı iz; editörde izleri ayır, tek tek sustur, çok izli MKV dışa aktarma. Sonradan açılan Discord kendi izine bağlanır.
- **Klip almayı aç/kapat** (Capture Clips) ana anahtarı; **oyun oturumunun tamamını kaydet** (oyun açılınca başlar, kapanınca biter).
- **Mikrofon cihazı seçimi**, kazanç ve canlı seviye çubuğu (kırpılma uyarısıyla).
- **Kalite**: canlı sistem yükü (işlemci, NVIDIA GPU/NVENC, bellek) ve ayara göre uyarılar; dakika başı dosya boyutu.
- **Oyun ayarları**: oyuna özel klip kısayolu, “Tüm oyunlara uygula”, **maç yakalama biçimi** (olay anında klip / maç sonunda vurgular / **tüm maç**).
- Eklenen oyunlar listesi: kaldır, “kaydetme” işareti.

## Otomatik klip
- Medal'ın oyun ve olay listesi (CS2, Dota 2, LoL, Rocket League, War Thunder, Minecraft, PUBG maç sonu replay, ekran algılamalı oyunlar), olay başına öncesi/sonrası süre, “Otomatik klipler” sekmesi, Test düğmesi.
- **Full Match**: maçın tamamı tek video, olaylar zaman çizgisinde işaret.

## Kütüphane
- **Albümler** sayfası: sıralama, kapak, otomatik albümler (olay/oyun/kişi), klasöre aktar, montaj.
- **Son Silinenler**: silinen klipler 3 gün (ayarlanabilir) bekler; geri yüklenen favori olur.
- **Yer aç** penceresi: depolama analizi, Medal sınır değerleri (Yok, 1–500 GB, Özel), editör önbelleği temizliği.
- Otomatik temizlik favorileri ve albümdekileri korur, MKV'leri sayar, Geri Dönüşüm Kutusu ayarına uyar.
- **Yedekle & geri yükle** (`.axtbackup`), **kayıp dosyaları yeniden bul** (içerik parmak izi).
- **Maçlar**: maç zaman çizelgesi (olaya tıkla → o an), **Supercut** (`Ctrl+M`); uzun kayıtları **maçlara böl**.

## Editör
- Öğeler: chroma key klasörleri ve Pixabay araması, 21 şekil, GIPHY GIF/sticker, vektör rozet/emoji, 10 animasyonlu FX; karışım modları ve yumuşak maske.
- VFX paneli: kategoriler, üzerine gelince önizleme, kombinasyonlar, efekt kapsamı ve yoğunluk zarfı; 9 yeni efekt.
- Geçişler: kategoriler, canlı küçük resimler, klip sonu geçişi, “tümüne uygula”, yumuşatma ve yön.
- Ses: 43 özgün ses efekti, 6 prosedürel müzik döngüsü, Freesound (yalnızca CC0), videoya sığdır, fade tutamaçları.
- Kayıt: mikrofon (çoklu çekim), kamera, ekran kaydı.
- Altyazı: model seçimi, çeviri, satır uzunluğu, liste düzenleyici, 6 stil, videoya gömülü / ayrı iz.
- Sağ menü: ters oynat, perde/denge/mono, pozlama ve ton, 8 bant HSL, eğriler, otomatik renk.
- Eski projeler açılırken güncel biçime getirilir (`upgradeProject`).

## Oyun içi
- Alt+X kaplamasında **Pano**: kayıt durumu, oynama süresi, depolama, kalite ve tıklanabilir kısayollar.
- Yakalanan olay bildirimleri ayrı anahtar; bildirimler kayda girmez.

## Hakkında
- Ayarlar → Hakkında: sürüm, **önizleme performans testi** (1080p, 5 katman + 3 efekt; hedef 60 FPS), **ses yükü testi** (4 iz; hedef < %10 işlemci), lisanslar ve atıflar (indirilen GIPHY/Pixabay/Freesound içerikleri kaynak ve yazarlarıyla).

## Bilinen eksikler
- Zaman çizelgesinde grupla/grubu çöz; kare atlatma ve hayalet iz efektleri; anahtar kareli ses zarfı.
- LUT (.cube) içe aktarma, filtre üzerine gelince önizleme, sessizlik kırpma, LUFS hedefli normalize.
- Albümü tek linkle paylaşma; hazır `packs.json` sunucusu.
- Kamera “yalnızca görünürken kaydet”; olay kaynağı kesilince tüm oturuma düşme; panonun oyun başına ayarı.
- Fortnite replay ayrıştırma, PUBG resmi telemetri, bazı yeni oyunların exe adlarının doğrulanması.
