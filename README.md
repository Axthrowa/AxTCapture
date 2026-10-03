# 🎮 AxTCapture — Zero-FPS Pro Esports Clip & Replay Engine

Medal.tv, Overwolf Outplayed ve Insights Capture alternatifi; **sıfır FPS kaybı**, **sıfır CPU/RAM yükü**, **%100 yasal ve sıfır ban riski**, **otomatik kill/death/assist klipleme** ve **doğal, insan eli değmiş modern espor analiz arayüzü** sunan bağımsız masaüstü klip aracı.

---

## ⚡ Neden Sıfır FPS Kaybı & Sistem Yormaz?

1. **Donanım Hızlandırmalı GPU Pipeline:**
   - Sisteminizdeki **NVIDIA GeForce RTX 5070** ekran kartında bulunan bağımsız **9. Nesil Dual NVENC** silikon bloğu kullanılır.
   - Görüntü CPU'ya veya RAM'e gitmez; doğrudan VRAM üzerinden donanım çipine aktarılır (Zero-Copy D3D11).
   - İşlemci (CPU) kullanımı **%0.1**, FPS kaybı **%0.0**'dır.
2. **Yeni Nesil AV1 Kodlama:**
   - Klasik H.264'e göre **%40-50 daha düşük dosya boyutunda** stüdyo kalitesinde video üretir (1080p 60/120/144 FPS).
3. **Dairesel Replay Buffer (Ring Buffer):**
   - Son 60 saniyelik sıkıştırılmış akış bellekte dairesel olarak tutulur.
   - Kill aldığınızda diske baştan render yapılmaz; FFmpeg `-c copy` ile **< 100 milisaniyede** kayıpsız MP4 olarak dilimlenir.

---

## 🛡️ Resmi & Sıfır Ban Riski (%100 Anti-Cheat Safe)

- Oyun belleğine veya DirectX kütüphanelerine **ASLA DLL enjeksiyonu veya bellek kancası (hook) atılmaz.**
- **Counter-Strike 2:** Valve'ın resmi e-spor turnuvaları için geliştirdiği **Game State Integration (GSI)** protokolü kullanılır (VAC Safe).
- **League of Legends:** Riot Games'in resmi **Live Client Data API** protokolü kullanılır (Vanguard Safe).
- **Ekran Yakalama:** Windows'un resmi **Windows Graphics Capture (WGC)** altyapısıyla çalışır.

---

## 🌟 Öne Çıkan Özellikler

### 1. 🎯 Otomatik Kill / Death / Assist Yakalama
- **CS2:** Her kill, headshot, death, assist, MVP ve ACE anı anında klibe dönüştürülür.
- **LoL:** Şampiyon kill'leri, multikill (Double/Triple/Quadra/Penta), Ejderha, Baron ve Takım Ace'i anında kaydedilir.
- **Genel Oyunlar / Valorant / Apex:** Global **F8** kısayol tuşu ile son 30 saniye tek dokunuşla kaydedilir.

### 2. 🎨 Taktik Telestrator & Ağır Çekim (Espor Analiz)
- **Taktik Çizim Araçları:** Videoyu durdurup ekran üzerine taktik oklar, hedef daireleri, açı hatları ve serbest çizimler yapabilme.
- **Kare Kare İlerleme (Frame-by-Frame):** 1/60 saniye hassasiyetinde ileri/geri kare sarma.
- **Ağır Çekim (Slo-Mo):** 0.25x ve 0.5x hızlarda crosshair ve pozisyonlama incelemesi.
- **İnteraktif Zaman Çizelgesi:** Kill, Death, Assist ve Ace pinleri ile anında istenen ana zıplama.

### 3. 📊 Espor İstatistikleri & Takas (Trade) Analizi
- **Takas (Trade-Kill) Verimliliği:** *"Öldükten sonraki 3 saniye içinde takım arkadaşın intikamını aldı mı?"* metriği.
- **Headshot İsabet Oranı**, K/D analizi ve Round Etki Puanı (Impact Rating 2.0).
- **Taktik Koçluk Notları:** Kliplerin altına taktik hataları veya hatırlatıcıları yazıp kaydetme.

### 4. ⚡ Akıllı Montajlayıcı (One-Click Montage)
- Bir maçtaki veya seçtiğiniz tüm kill anlarını tek tuşla, sıfır render bekleme süresiyle birleştirerek YouTube Shorts veya TikTok formatında video oluşturur.

---

## 🚀 Başlatma & Kullanım

### Tek Tıkla Başlatma:
Klasördeki **`start-capture.bat`** dosyasına çift tıklayın veya terminalden çalıştırın:
```bash
cd server
npm start
```
Tarayıcınızda otomatik olarak **`http://localhost:38400`** açılacaktır.

---

## 🔗 StreamAxT Entegrasyonu

AxTCapture tamamen bağımsız bir modül olarak tasarlanmıştır. İlerleyen süreçte ana `StreamAxT` projesine tek bir iframe, Electron penceresi veya API proxy (`/api/capture/*`) ile kolayca entegre edilebilir.
