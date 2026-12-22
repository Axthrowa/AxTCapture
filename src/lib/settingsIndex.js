// Ayarların dizini: sol menü, arama ve Basit/Gelişmiş ayrımı buradan beslenir.
// Yeni bir ayar satırı eklenince buraya da yazılır (settingsIndex.test.js denetler).

export const NAV = [
  ['', [['basic', 'Sık kullanılanlar']]],
  ['Kayıt', [
    ['hotkeys', 'Kısayollar'],
    ['recorder', 'Kayıt ayarları'],
    ['quality', 'Kalite'],
    ['audio', 'Ses'],
    ['webcam', 'Kamera'],
    ['overlays', 'Video katmanları'],
    ['screen', 'Ekran kaydı'],
    ['custom', 'Oyun Ayarları'],
    ['autoclip', 'Otomatik klip'],
    ['people', 'Kişiler & Etiketleme'],
  ]],
  ['Uygulama', [
    ['storage', 'Depolama ve yedek'],
    ['appearance', 'Görünüm'],
    ['share', 'Paylaşım'],
    ['sounds', 'Bildirim sesleri'],
    ['overlay', 'Oyun içi kaplama'],
    ['notify', 'Bildirimler'],
    ['windows', 'Windows ayarları'],
    ['advanced', 'Gelişmiş'],
    ['about', 'Hakkında'],
  ]],
];
export const SECTION_LABEL = Object.fromEntries(NAV.flatMap(([, items]) => items));

/** Basit görünümde menüde görünmeyen sayfalar; açılınca satırlarının tümü görünür. */
export const ADVANCED_SECTIONS = ['overlays', 'screen', 'people', 'advanced'];

// [ad, aranan başka sözcükler, { advanced: Basit görünümde saklanır, when: hangi durumda görünür }]
const ROWS = {
  hotkeys: [
    ['Klip kısayolu', 'tuş hotkey f8 son anı kaydet'],
    ['Ekran görüntüsü kısayolu', 'tuş hotkey f7 screenshot'],
    ['Uzun kayıt kısayolu', 'tuş hotkey f9 oturum session'],
    ['Yer imi kısayolu', 'tuş hotkey f10 işaret bookmark'],
    ['Klip süresi kısayolları', 'tuş hotkey farklı uzunluk', { advanced: true }],
    ['Oyun değiştirme kısayolu', 'tuş hotkey pencere', { advanced: true }],
    ['Tek tuşla link', 'tuş hotkey bağlantı yükle paylaş'],
    ['Sesli komutla klip', 'whisper konuşma mikrofon', { advanced: true }],
    ['Sesle tetiklenen klip', 'voice clipping bağırma çığlık mikrofon eşik', { advanced: true }],
  ],
  recorder: [
    ['Klip almayı aç', 'capture clips anlık tekrar replay kapat'],
    ['Oyun oturumunun tamamını kaydet', 'uzun kayıt session otomatik'],
    ['Kayıt modu', 'klipler uzun kayıt session'],
    ['Oyun yokken de kaydet', 'masaüstü ekran'],
    ['Otomatik oyun değiştirme', 'pencere öne gelen oyun algıla', { advanced: true }],
    ['Ekran görüntüleri', 'screenshot'],
    ['Anlık tekrar tamponu', 'replay buffer geriye dönük dakika'],
    ['Klip süresi', 'uzunluk saniye dakika'],
    ['Olay öncesi / sonrası', 'pre roll post roll saniye', { advanced: true }],
    ['Yeni oyun ekle', 'exe algılanmayan oyun'],
    ['Eklediğin oyunlar', 'exe kaldır başlatıcı'],
  ],
  quality: [
    ['Kalite', 'düşük standart dengeli yüksek hazır preset netlik'],
    ['Çözünürlük', '720p 1080p 1440p 4k', { when: '“Özel” kalite seçiliyken' }],
    ['Kare hızı', 'fps', { when: '“Özel” kalite seçiliyken' }],
    ['En yüksek bit hızı', 'bitrate mbps', { when: '“Özel” kalite seçiliyken' }],
    ['Kayıt kalitesi (CQ)', 'dosya boyutu netlik', { when: '“Özel” kalite seçiliyken' }],
    ['Kodlayıcı', 'encoder nvenc amf qsv hevc h264 av1', { advanced: true }],
    ['GPU', 'ekran kartı', { advanced: true }],
    ['Sistem yükü', 'işlemci bellek performans cpu ram'],
  ],
  audio: [
    ['Oyun sesi', ''],
    ['Masaüstü sesi', 'hoparlör'],
    ['Discord', 'sesli sohbet'],
    ['Mikrofon', 'ses kaydı mic'],
    ['Ayrı ses izleri', 'track kanal', { advanced: true }],
    ['Mikrofon cihazı', 'giriş', { when: 'mikrofon açıkken' }],
    ['Giriş seviyesi', 'mikrofon kazanç gain', { when: 'mikrofon açıkken' }],
    ['Mikrofon testi', 'dinle'],
    ['Gürültü bastırma', 'noise hışırtı'],
    ['Bas-konuş', 'push to talk ptt'],
    ['Tek kanal (mono) mikrofon', 'tek kulak xlr', { advanced: true }],
    ['Ses modu', 'uygulama seviyesi karışım mix'],
    ['Uygulama ekle', 'ses uygulama', { when: 'ses modu “Belirli uygulamalar” iken' }],
  ],
  webcam: [
    ['Kamera', 'webcam yüz'],
    ['Yalnızca görünürken', 'webcam', { when: 'kamera açıkken' }],
    ['Cihaz', 'webcam kamera', { when: 'kamera açıkken' }],
    ['Konum ve boyut', 'webcam kamera köşe', { when: 'kamera açıkken' }],
  ],
  overlays: [
    ['Video katmanları', 'klavye fare tuş gösterimi overlay nohboard'],
    ['Canlı katman', 'klavye fare masaüstü overlay'],
    ['Fare Tasarımı', 'katman mouse'],
    ['Klavye', 'katman konum tuş'],
    ['Fare', 'katman konum mouse'],
    ['Kontrolcü', 'katman konum gamepad'],
    ['İmza filigranı', 'watermark logo'],
    ['Filigran konumu', 'watermark köşe'],
  ],
  screen: [
    ['Monitör seçimi', 'ekran display'],
    ['Uygulama açılınca ekran kaydı', 'otomatik başlat'],
  ],
  custom: [
    ['Ses kaynakları', 'oyuna özel', { when: 'listeden bir oyun açılınca' }],
    ['Otomatik klip', 'oyuna özel olaylar', { when: 'listeden bir oyun açılınca' }],
    ['Maç yakalama', 'oyuna özel tüm maç full match', { when: 'listeden bir oyun açılınca' }],
  ],
  autoclip: [
    ['Olayları otomatik yakala', 'auto clipping öldürme ölüm asist kill'],
    ['Otomatik klip süresi', 'olay öncesi sonrası saniye'],
    ['Son algılanan olaylar', 'günlük neden klip alınmadı atlandı test'],
    ['Otomatik klip oyunları', 'durum rozeti gsi stats api kur bağlantı config öğret olay gelmiyor'],
    ['Tüm oyunlarda olay türleri', 'öldürme ölüm asist ace clutch kill death assist'],
    ['Otomatik klip sesi', 'bip'],
    ['Ses vurguları', 'highlight ani ses'],
    ['Maç modu', 'full match highlights özet'],
    ['Tetikleyici paketleri', 'öğret içe aktar dışa aktar'],
  ],
  people: [
    ['Arkadaşları otomatik etiketle', 'steam oyuncu'],
    ['Steam Web API anahtarı (isteğe bağlı)', 'arkadaş lobi'],
    ['Kaynaklar', 'oyuncu listesi birlikte oynananlar'],
  ],
  storage: [
    ['Kayıt klasörü', 'dizin disk konum capture folder'],
    ['Yerel depolama sınırı', 'otomatik sil gb disk yer'],
    ['Şu kadar gün sonra sil', 'otomatik sil eski klip'],
    ['Yalnızca uzun kayıtları sil', 'otomatik sil oturum', { advanced: true }],
    ['Disk bilgisi', 'boş yer aç kullanılan'],
    ['Son Silinenler', 'çöp geri al'],
    ["Geri Dönüşüm Kutusu'nu kullan", 'çöp sil'],
    ['Yedek klasör (disk dolarsa)', 'ikinci disk yer', { advanced: true }],
    ['Eski klipleri sıkıştır', 'küçült yer kazan av1 hevc', { advanced: true }],
    ['Harici kayıt klasörleri', 'obs shadowplay bağla', { advanced: true }],
    ['Yedekle', 'backup dışa aktar'],
    ['Geri yükle', 'backup içe aktar'],
    ['Kayıp dosyaları yeniden bul', 'taşınan klip', { advanced: true }],
  ],
  appearance: [['Arayüz boyutu', 'yazı büyüt küçült ölçek zoom']],
  share: [
    ['Paylaşım hedefi', 'bulut yükleme s3 r2 link'],
    ['Uç nokta', 's3 endpoint', { when: 'hedef S3 iken' }],
    ['Bölge ve kova', 's3 bucket region', { when: 'hedef S3 iken' }],
    ['Erişim anahtarı', 's3', { when: 'hedef S3 iken' }],
    ['Gizli anahtar', 's3 secret', { when: 'hedef S3 iken' }],
    ['Herkese açık adres (isteğe bağlı)', 's3 url', { when: 'hedef S3 iken' }],
    ['Yükleme adresi', 'sunucu url', { when: 'hedef kendi sunucun iken' }],
    ['Erişim belirteci (isteğe bağlı)', 'sunucu token', { when: 'hedef kendi sunucun iken' }],
    ['Varsayılan gizlilik', 'link herkese açık özel', { when: 'bir hedef seçiliyken' }],
    ['Bağlantı süresi', 'link gün', { when: 'bir hedef seçiliyken' }],
    ['Otomatik yükleme', 'link bulut', { when: 'bir hedef seçiliyken' }],
    ['Discord webhook', 'kanal gönder'],
    ['Discord durumu (Rich Presence)', 'oynuyor'],
  ],
  sounds: [
    ['Tüm bildirim sesleri', 'bip kapat sessiz'],
    ['Otomatik klip kaydedilince', 'bip ses'],
    ['Kısayolla klip alınca', 'bip ses'],
    ['Yer imi eklenince', 'bip ses işaret bookmark'],
    ['Ekran görüntüsü alınınca', 'bip ses'],
    ['Uzun kayıt başlayıp bitince', 'bip ses'],
  ],
  overlay: [
    ['Oyun içi kaplama', 'kısayol tuş hotkey alt x overlay son klipler'],
    ['Oyun içi pano', 'dashboard overlay'],
  ],
  notify: [
    ['Masaüstü bildirimleri', 'uyarı banner'],
    ['Klip hatırlatıcısı', 'oyun açılınca'],
    ['Yakalanan olaylar', 'kill bildirim'],
    ['Yayıncı modu', 'sessiz streamer obs'],
  ],
  windows: [
    ['Otomatik başlatma', 'bilgisayar açılınca windows startup'],
    ['Küçültülmüş başlat', 'tepsi arka plan'],
    ['Otomatik odaklan', 'oyundan çıkınca'],
    ['Kapatınca çık', 'tepsi'],
    ['Güncellemeler', 'yeni sürüm update'],
    ["Windows Oyun Modu'nu kapat", 'game mode takılma', { advanced: true }],
    ['Donanım hızlandırmalı GPU zamanlaması (HAGS)', 'ekran kartı', { advanced: true }],
    ['Her zaman yönetici olarak çalıştır', 'admin uac yetki', { advanced: true }],
  ],
  advanced: [
    ['Kayıt tamponunun yeri', 'ram disk geçici klasör ssd buffer'],
    ['Yalnızca oyun penceresini kaydet', 'pencere yakalama window capture'],
    ['HDR uyumluluğu', 'soluk renk tone mapping sdr'],
    ['Fare imlecini göster', 'mouse cursor'],
    ['Video en-boy oranı', 'sığdır uzat siyah kenar'],
    ['Yolu otomatik kopyala', 'pano dosya'],
    ['FFmpeg klasörü', 'x264 derleme'],
  ],
  about: [
    ['Önizleme performans testi', 'fps editör'],
    ['Ses yükü testi', 'işlemci'],
  ],
};

export const SETTINGS = Object.entries(ROWS).flatMap(([section, rows]) => rows.map(([title, words, extra]) => ({ section, title, words, ...extra })));

const ADVANCED = new Set(SETTINGS.filter((s) => s.advanced).map((s) => `${s.section}/${s.title}`));
export const isAdvanced = (section, title) => ADVANCED.has(`${section}/${title}`);
export const hiddenIn = (section) => SETTINGS.filter((s) => s.section === section && s.advanced).length;

// "KISAYOL", "kısayol" ve "kisayol" aynı aranır.
const fold = (text) => text.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');

/** Sözcüklerin tümü geçen ayarlar; adı aramayla başlayan, sonra adında geçen önde. */
export function searchSettings(query) {
  const q = fold(query).trim();
  if (!q) return [];
  const words = q.split(/\s+/);
  const rank = (s) => {
    const title = fold(s.title);
    if (title === q) return 0;
    if (title.startsWith(q)) return 1;
    if (title.includes(q)) return 2;
    const all = fold(`${s.title} ${s.words} ${SECTION_LABEL[s.section]}`);
    return words.every((w) => all.includes(w)) ? 3 : 4;
  };
  return SETTINGS.map((s) => [rank(s), s]).filter(([r]) => r < 4).sort((a, b) => a[0] - b[0]).map(([, s]) => s);
}
