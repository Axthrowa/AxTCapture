# AxT Capture

Tauri + Rust + React/Vite oyun klip aracı. Kayıt masaüstünü değil, seçilen oyun penceresini alır. Windows, Discord ve Steam pencereleri kadraja girmez. Görüntü Windows Graphics Capture ile alınır ve GPU üzerindeki HEVC kodlayıcıya gider.

## Çalıştırma

```bash
npm install
npm run desktop
```

Kısayollar: F7 ekran görüntüsü, F8 anlık klip, F9 oturum kaydı, F10 yer imi.

Kırpılmış dışa aktarma ve birden fazla tampon parçasını birleştirmek için `ffmpeg` PATH üzerinde olmalıdır. Pencere kapatılınca uygulama tepside kalır.
