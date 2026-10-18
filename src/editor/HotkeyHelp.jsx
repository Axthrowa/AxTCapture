import React from 'react';
import { X, Keyboard } from 'lucide-react';

const GROUPS = [
  ['Oynatma', [
    ['Boşluk', 'Oynat / duraklat'],
    ['← / →', 'Bir kare geri / ileri'],
    ['Shift + ← / →', '1 saniye geri / ileri'],
    ['Home / End', 'Başa / sona git'],
    ['J / K / L', 'Geri oynat / dur / ileri (tekrar bas: 2x, 4x, 8x)'],
    ['↑ / ↓', 'Önceki / sonraki düzenleme noktası'],
    ['I / O', 'Giriş / çıkış noktası (Shift: oraya git)'],
    ['Ctrl + Shift + X', 'Giriş / çıkışı temizle'],
  ]],
  ['Düzenleme', [
    ['S  veya  Ctrl + K', 'Oynatma kafasından böl'],
    ['Q', 'Başı oynatma kafasına kırp'],
    ['W', 'Sonu oynatma kafasına kırp'],
    ['Delete / Backspace', 'Seçili öğeleri sil'],
    ['Shift + Delete', 'Dalgalı sil (boşluğu kapatır)'],
    ['G', 'Boşlukları kapat (seçili izler ya da tümü)'],
    ['Ctrl + C / X / V', 'Kopyala / kes / yapıştır (oynatma kafasına)'],
    ['Ctrl + D', 'Çoğalt'],
    ['Ctrl + G', 'Seçilenleri grupla'],
    ['Ctrl + Shift + G', 'Grubu çöz'],
    ['Ctrl + A', 'Tümünü seç'],
    ['Ctrl + Shift + V', 'Efektleri kopyala / yapıştır (renk, filtre, efekt, animasyon)'],
    ['Ctrl / Shift + tıklama', 'Çoklu seçim'],
    ['M', 'Seçili öğelerin sesini kapat / aç'],
    ['Shift + E', 'Öğeyi etkinleştir / devre dışı bırak'],
    [';', 'Kaldır: giriş-çıkış aralığını hedef izlerden sil'],
    ["'", 'Çıkar: aralığı sil ve boşluğu kapat'],
    ['Boşluğa tıkla + Delete', 'Boşluğu kapat'],
    ['Sağ tık', 'Klip menüsü (hız, etiket rengi, bağlantı…) · iz başlığında iz menüsü'],
    ['Ctrl + Z / Ctrl + Y', 'Geri al / yinele'],
    ['Ctrl + S', 'Projeyi kaydet'],
  ]],
  ['Zaman çizelgesi', [
    ['+ / −', 'Yakınlaştır / uzaklaştır'],
    ['\\', 'Tümünü sığdır'],
    ['İz alt kenarı', 'Sürükle: iz yüksekliği · çift tık ad: yeniden adlandır'],
    ['Ctrl + fare tekerleği', 'Yakınlaştır / uzaklaştır'],
    ['Alt + sürükle', 'Mıknatısı geçici kapat'],
    ['Boş alanda sürükle', 'Kutu ile seç (Ctrl/Shift: ekle)'],
    ['Shift + M', 'Oynatma kafasına işaretçi ekle (sağ tık: kaldır)'],
    [', / .', 'Önceki / sonraki işaretçi ya da oyun olayı'],
  ]],
  ['Araçlar', [
    ['V', 'Seçim'],
    ['A', 'İleri iz seçimi (Shift: yalnız bu iz)'],
    ['B', 'Dalgalı düzenleme (seçimde Ctrl + kenar da olur)'],
    ['N', 'Yuvarlanan düzenleme'],
    ['R', 'Hız esnetme'],
    ['C', 'Jilet (Shift: tüm izler)'],
    ['Y / U', 'Slip / Slide'],
    ['H', 'El (kaydır)'],
  ]],
  ['Önizleme', [
    ['Sürükle', 'Seçili öğeyi taşı (merkez, kenar ve güvenli alana yapışır)'],
    ['Köşe tutamacı', 'Ölçekle'],
    ['Üst tutamaç', 'Döndür (Shift: 15° adım)'],
    ['Alt + sürükle', 'Yapışmadan taşı'],
    ['Çift tıklama (metin)', 'Metni düzenle'],
  ]],
  ['Diğer', [
    ['?', 'Bu pencereyi aç / kapat'],
    ['Esc', 'Seçimi kaldır'],
  ]],
];

export default function HotkeyHelp({ onClose }) {
  return (
    <div className="fixed inset-0 z-[250] bg-black/70 flex items-center justify-center" onPointerDown={onClose}>
      <div className="w-[640px] max-h-[80vh] overflow-y-auto rounded-2xl bg-[#18181b] ring-1 ring-white/10 shadow-2xl p-5" onPointerDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <div className="text-[15px] font-bold flex items-center gap-2"><Keyboard className="w-4 h-4" /> Klavye kısayolları</div>
          <button onClick={onClose} className="text-white/50 hover:text-white"><X className="w-4 h-4" /></button>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-4">
          {GROUPS.map(([title, rows]) => (
            <div key={title}>
              <div className="text-[11px] font-bold text-white/50 uppercase tracking-wide mb-1.5">{title}</div>
              {rows.map(([k, d]) => (
                <div key={k} className="flex items-center justify-between gap-3 py-1 text-[12px]">
                  <span className="text-white/75">{d}</span>
                  <kbd className="shrink-0 px-1.5 h-5 inline-flex items-center rounded bg-white/10 text-[10px] font-semibold text-white/90">{k}</kbd>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
