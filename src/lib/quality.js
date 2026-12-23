// Kalite hazırları: çözünürlük, FPS, en yüksek bit hızı (Mbps) ve sabit kalite (CQ).
// CQ değerleri Rust tarafındaki `UserSettings::quality_cq` ile aynı olmalı.
export const QUALITY_PRESETS = [
  { id: 'low', label: 'Düşük', hint: '360p · 30 FPS · en küçük dosya', resolution: '640x360', fps: 30, mbps: 3, cq: 30 },
  { id: 'standard', label: 'Standart', hint: '720p · 60 FPS · küçük dosya', resolution: '1280x720', fps: 60, mbps: 8, cq: 28 },
  { id: 'balanced', label: 'Dengeli', hint: '1080p · 60 FPS · küçük ve net', resolution: '1920x1080', fps: 60, mbps: 12, cq: 28 },
  { id: 'high', label: 'Yüksek', hint: '1080p · 60 FPS · en net', resolution: '1920x1080', fps: 60, mbps: 20, cq: 26 },
  { id: 'uhd', label: '4K', hint: '2160p · 60 FPS · ana kopya', resolution: '3840x2160', fps: 60, mbps: 50, cq: 23 },
  { id: 'custom', label: 'Özel', hint: '2160p\'ye kadar, 144 FPS, 100 Mbps', resolution: null },
];

export const ENCODERS = [
  ['', 'Otomatik (önerilen)'],
  ['hevc_nvenc', 'GPU · NVIDIA HEVC (NVENC)'],
  ['h264_nvenc', 'GPU · NVIDIA H.264 (NVENC)'],
  ['av1_nvenc', 'GPU · NVIDIA AV1 (NVENC)'],
  ['av1_amf', 'GPU · AMD AV1 (AMF)'],
  ['hevc_amf', 'GPU · AMD HEVC (AMF)'],
  ['h264_amf', 'GPU · AMD H.264 (AMF)'],
  ['av1_qsv', 'GPU · Intel AV1 (QSV)'],
  ['hevc_qsv', 'GPU · Intel HEVC (QSV)'],
  ['h264_qsv', 'GPU · Intel H.264 (QSV)'],
  ['libx264', 'CPU · Yazılım H.264'],
];

const isSoftware = (encoder) => encoder === 'libx264' || encoder === 'h264_mf';

/** Kayıtta kullanılan kodlayıcının ekrandaki adı. */
export const encoderLabel = (encoder) => ENCODERS.find(([id]) => id === (isSoftware(encoder) ? 'libx264' : encoder))?.[1] || encoder;

const BASE = 1920 * 1080 * 60;

// Bit hızı üst sınırı için piksel başına bit: [altında görüntü bloklaşır (VMAF 85), hareketli sahnede yeten].
// Aynı kalite için kodekler farklı bit hızı ister; ölçüm docs/OLCUM.md'de (Q6).
const BITS_PER_PIXEL = { h264: [0.045, 0.065], hevc: [0.027, 0.04], av1: [0.021, 0.035] };

/** Seçili kalite ayarına ve anlık yüke göre uyarılar. `encoder`: kayıtta gerçekten kullanılan kodlayıcı ('' = bilinmiyor). */
export function qualityWarnings({ resolution = '1920x1080', fps = 60, mbps = 30, encoder = '', stats = null }) {
  const [w, h] = String(resolution).split('x').map(Number);
  const rate = (w || 1920) * (h || 1080) * (Number(fps) || 60);
  const out = [];
  const software = isSoftware(encoder);
  if (software && rate > BASE * 1.01) {
    out.push({ level: 'bad', text: 'Yazılım (CPU) kodlayıcı 1080p60 üstünde oyunu yavaşlatır. GPU kodlayıcı seç ya da kaliteyi düşür.' });
  } else if (software) {
    out.push({ level: 'warn', text: 'Yazılım kodlayıcı işlemciyi kullanır; oyunda FPS düşebilir.' });
  }
  if (rate >= 2560 * 1440 * 120) {
    out.push({ level: 'warn', text: 'Bu ayar (1440p 120+ FPS ya da 4K) güçlü bir ekran kartı ister; düşük donanımda kayıtta kare atlaması olabilir.' });
  }
  // Yazılım kodlayıcıda bit hızı sınırı yoktur. Yüksek sınır ise dosyayı büyütmez: boyutu kalite (CQ) belirler.
  const limits = software ? null : BITS_PER_PIXEL[encoder.split('_')[0]];
  if (limits && (Number(mbps) * 1e6) / rate < limits[0]) {
    const need = Math.ceil((rate * limits[1]) / 1e6);
    out.push({ level: 'warn', text: `Bit hızı bu kodlayıcı, çözünürlük ve FPS için düşük; hızlı sahnelerde görüntü bloklaşabilir (öneri: en az ${need} Mbps).` });
  }
  if (stats) {
    if (stats.cpu > 85) out.push({ level: 'bad', text: `İşlemci şu an %${Math.round(stats.cpu)} dolu. Kayıt takılabilir; arka plandaki uygulamaları kapat.` });
    if (stats.gpu > 92) out.push({ level: 'bad', text: `Ekran kartı şu an %${Math.round(stats.gpu)} dolu. Kayıt kare düşürebilir; FPS'i ya da çözünürlüğü düşür.` });
    if (stats.ramTotalMb > 0 && stats.ramUsedMb / stats.ramTotalMb > 0.92) out.push({ level: 'warn', text: 'Bellek neredeyse dolu; oyun ve kayıt takılabilir. Arka plandaki uygulamaları kapat.' });
  }
  return out;
}
