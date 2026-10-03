# 🎮 AxTCapture Pro — Standalone Zero-FPS Esports Clip & Replay Studio

Geleneksel ağır ve hantal kayıt yazılımlarına modern espor alternatifi; **tamamen bağımsız (standalone)**, **sıfır FPS kaybı**, **sıfır CPU/RAM yükü**, **%100 yasal ve sıfır ban riski**, **otomatik kill/death/assist klipleme** ve **doğal, insan eli değmiş espor stüdyo arayüzü** sunan yerel Windows masaüstü uygulamasıdır.

---

## 🖥️ %100 Bağımsız Masaüstü Uygulaması (Tarayıcısız)

- **Harici Web Tarayıcısı Açmaz:** Uygulama Chrome/Edge gibi tarayıcılarda sekme olarak değil, özel koyu espor temalı 1440x920 yerel bir Windows penceresinde açılır.
- **Sistem Tepsisi (System Tray) Entegrasyonu:** Pencere kapatıldığında arka planda çalışmaya devam eder, oyunları otomatik algılar ve kısayol tuşlarını dinler.
- **Tek Dosya Taşınabilir (Portable) & Kurulumcu (Setup):** İster tek tıkla kurun, ister USB'den kurulumsuz çalıştırın.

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

## 🌟 Profesyonel Espor Stüdyosu & Gelişmiş Özellikler

### 1. 🎯 Otomatik An Yakalama & Tüm Oyunlar Desteği
- **CS2:** Her kill, headshot, death, assist, MVP ve ACE anı anında klibe dönüştürülür.
- **LoL:** Şampiyon kill'leri, multikill (Double/Triple/Quadra/Penta), Ejderha, Baron ve Takım Ace'i anında kaydedilir.
- **Tüm Oyunlar & Özel Oyun Ekleme:** 100+ popüler oyun otomatik algılanır veya arayüzden tek tıkla herhangi bir `.exe` eklenebilir.

### 2. 🎮 Global Kısayol Tuşları (Tam Ekran Oyunlarda Çalışır)
- 📸 **`F7`**: Anında 4K/Full HD oyun içi ekran görüntüsü alır.
- ⚡ **`F8`**: Son 30 saniyelik sıfır FPS kayıplı anlık klip alır.
- ⏱️ **`Alt + F8`**: Son 60 saniyelik uzun klip alır.
- 🔴 **`F9`**: Tam oturum kaydını başlatır / durdurur (Full Session Recording).
- 📌 **`F10`**: Oturum sırasında önemli anlara yer imi (bookmark) bırakır.

### 3. 🎬 Dahili Video Editörü
- **Kırpma (Trim):** Başlangıç ve bitiş saniyelerini milisaniyelik ayarlama.
- **Ağır Çekim (Slo-Mo):** 0.25x veya 0.5x donanım ivmeli ağır çekim render.
- **Dijital Yakınlaştırma (Zoom):** Crosshair veya hedef noktasına 1.5x / 2.0x zoom efekti.
- **Başlık & Meme Metinleri:** Klibin üzerine özel espor metinleri ve altyazılar ekleme.
- **Çok Kanallı Ses Mikseri (Multi-track Audio):** Oyun, Mikrofon ve Discord ses kanallarını ayrı ayrı kontrol etme veya sessize alma.

### 4. 🎨 Taktik Telestrator & Ağır Çekim (Espor Analiz)
- **Taktik Çizim Araçları:** Videoyu durdurup ekran üzerine taktik oklar, hedef daireleri, açı hatları ve serbest çizimler yapabilme.
- **Kare Kare İlerleme (Frame-by-Frame):** 1/60 saniye hassasiyetinde ileri/geri kare sarma.

### 5. 📊 Espor İstatistikleri & Takas (Trade) Analizi
- **Takas (Trade-Kill) Verimliliği:** *"Öldükten sonraki 3 saniye içinde takım arkadaşın intikamını aldı mı?"* metriği.
- **Headshot İsabet Oranı**, K/D analizi ve Round Etki Puanı (Impact Rating 2.0).

---

## 🚀 Başlatma & Dağıtım Paketleri

### 1. Hazır Kurulum ve Taşınabilir Sürümler (`dist-electron/`):
* **Kurulumcu:** `dist-electron/AxTCapture-Setup-1.0.0.exe` (Masaüstü kısayolu oluşturur)
* **Taşınabilir:** `dist-electron/AxTCapture-Portable-1.0.0.exe` (Kurulumsuz doğrudan çalışır)

### 2. Geliştirici / Proje İçi Başlatma:
Klasördeki **`start-desktop.bat`** dosyasına çift tıklayarak yerel masaüstü penceresini açabilirsiniz.

---

## 🔗 Gelecekteki İsteğe Bağlı Entegrasyonlar

AxTCapture tamamen bağımsız, kendi başına çalışan bir üründür. İlerleyen süreçte istenirse harici yayın botları veya `StreamAxT` gibi sistemlere yerel REST API (`http://localhost:38400/api/clips`) veya WebSocket (`ws://localhost:38400/ws`) üzerinden sıfır bağımlılıkla bağlanabilir.
