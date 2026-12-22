import React, { useEffect, useState } from 'react';
import { call } from '../../lib/desktop';
import { Row, Choice } from '../../components/ui';
import { PerfPanel } from './MedalExtras';
import { QUALITY_PRESETS } from '../../lib/quality';
import { PageTitle } from './common';

const RESOLUTIONS = [
  ['640x360', '360p'], ['1280x720', '720p'], ['1920x1080', '1080p'], ['2560x1440', '1440p'], ['3840x2160', '2160p (4K)'],
];

export default function QualityPanel({ opt, setOpt, formData, setVideo, applyPreset }) {
  const [gpus, setGpus] = useState([]);
  useEffect(() => {
    call('list_gpus').then((list) => setGpus(Array.isArray(list) ? list : [])).catch(() => {});
  }, []);
  const mbps = parseInt(String(formData.video.bitrate || formData.session.bitrate || '30'), 10) || 30;

  return (
    <>
      <PageTitle title="Kalite" text="Kayıt çözünürlüğü, kare hızı, bit hızı ve kodlayıcı. Değişiklik kaydedilince anlık tekrar yeni ayarla yeniden başlar." />
      <div className="grid grid-cols-3 gap-3 py-4 border-b border-gray-800">
        {QUALITY_PRESETS.map((preset) => {
          const active = (opt.qualityPreset || 'custom') === preset.id;
          return (
            <button
              key={preset.id}
              onClick={() => applyPreset(preset)}
              className={`rounded-xl border px-3 py-3 text-left transition ${active ? 'border-brand-500 bg-brand-500/10' : 'border-gray-700 bg-gray-950 hover:border-gray-500'}`}
            >
              <div className="text-sm font-bold text-white">{preset.label}</div>
              <div className="mt-1 text-[11px] text-gray-400">{preset.hint}</div>
            </button>
          );
        })}
      </div>
      {(opt.qualityPreset || 'custom') === 'custom' && (
        <>
          <Row title="Çözünürlük" text="Kaynaktan küçükse GPU'da ölçeklenir.">
            <Choice value={formData.video.resolution} onChange={(resolution) => setVideo({ resolution })} options={RESOLUTIONS.map(([value, label]) => ({ value, label }))} />
          </Row>
          <Row title="Kare hızı">
            <Choice value={String(formData.video.fps)} onChange={(value) => setVideo({ fps: Number(value) })} options={[24, 30, 60, 120, 144].map((value) => ({ value, label: `${value} FPS` }))} />
          </Row>
          <Row title="En yüksek bit hızı" text="NVIDIA kodlayıcıda kayıt sabit kalitede yapılır; bu değer yalnızca üst sınırdır. Sakin sahneler çok daha az yer kaplar, hızlı sahnelerde bu sınıra kadar çıkar.">
            <div className="flex items-center gap-3">
              <input type="range" min="3" max="100" value={mbps} onChange={(e) => setVideo({ bitrate: `${e.target.value}M` })} className="w-48 accent-brand-500" />
              <span className="w-16 text-right font-mono text-xs text-brand-300">{mbps} Mbps</span>
            </div>
          </Row>
          <Row title="Kayıt kalitesi (CQ)" text="Dosya boyutunu asıl bu belirler. Düşük değer daha keskin ama daha büyük dosya, yüksek değer daha küçük dosya. Hareketli oyunlarda 23 ve altı çoğu zaman bit hızı sınırına dayanır; o zaman kaliteyi sınır belirler.">
            <Choice value={String(formData.session.cq || 23)} onChange={(value) => setVideo({ cq: Number(value) })} options={[[18, 'en net, çok büyük'], [20, 'çok yüksek'], [23, 'yüksek, büyük'], [26, 'yüksek'], [28, 'dengeli'], [30, 'küçük dosya'], [33, 'çok küçük'], [36, 'en küçük']].map(([value, note]) => ({ value, label: `CQ ${value} · ${note}` }))} />
          </Row>
        </>
      )}
      <Row title="Kodlayıcı" text="GPU kodlayıcılar oyunu yavaşlatmaz; yazılım (CPU) kodlayıcı yalnızca GPU yoksa önerilir.">
        <Choice value={formData.video.encoder} onChange={(encoder) => setVideo({ encoder })} options={[
          { value: '', label: 'Otomatik (önerilen)' },
          { value: 'hevc_nvenc', label: 'GPU · NVIDIA HEVC (NVENC)' },
          { value: 'h264_nvenc', label: 'GPU · NVIDIA H.264 (NVENC)' },
          { value: 'av1_nvenc', label: 'GPU · NVIDIA AV1 (NVENC)' },
          { value: 'av1_amf', label: 'GPU · AMD AV1 (AMF)' },
          { value: 'hevc_amf', label: 'GPU · AMD HEVC (AMF)' },
          { value: 'h264_amf', label: 'GPU · AMD H.264 (AMF)' },
          { value: 'av1_qsv', label: 'GPU · Intel AV1 (QSV)' },
          { value: 'hevc_qsv', label: 'GPU · Intel HEVC (QSV)' },
          { value: 'h264_qsv', label: 'GPU · Intel H.264 (QSV)' },
          { value: 'libx264', label: 'CPU · Yazılım H.264' }
        ]} />
      </Row>
      <Row title="GPU" text={gpus.length > 1 ? 'Birden fazla NVIDIA kartı var; NVENC hangisinde çalışsın.' : gpus.length ? 'Tek NVIDIA kartı bulundu.' : 'NVIDIA kartı bulunamadı; bu seçim kullanılmaz.'}>
        <Choice
          value={String(opt.gpuIndex ?? -1)}
          onChange={(value) => setOpt({ gpuIndex: Number(value) })}
          options={[{ value: -1, label: 'Otomatik' }, ...gpus.map((name, index) => ({ value: index, label: `${index + 1}. ${name}` }))]}
        />
      </Row>
      <PerfPanel resolution={formData.video.resolution} fps={formData.video.fps} mbps={mbps} encoder={formData.video.encoder} />
    </>
  );
}
