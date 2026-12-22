// FAZ N · Hakkında: sürüm, sistem testleri (önizleme performansı, ses yükü) ve lisanslar / atıflar.
import React, { useEffect, useState } from 'react';
import { Gauge, Volume2, CheckCircle2, AlertTriangle, Loader2, ExternalLink } from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { call, desktop } from '../../lib/desktop';
import { Row, Button } from './RecorderExtras';
import { runPreviewBenchmark, BENCH_EFFECTS } from '../../editor/engine/bench';
import logo from '../../assets/logo.png';

// Uygulamanın kendi içeriği ve kullandığı açık kaynak bileşenler (sabit liste).
const BUILT_IN = [
  ['Ses efektleri (43) ve müzik döngüleri (6)', 'AxT Capture içinde sentezlenir; özgün, telifsiz. Kliplerinde serbestçe kullanabilirsin.'],
  ['Şekiller, sticker ve rozetler, efekt (FX) animasyonları, geçişler, VFX', 'AxT Capture için özgün çizildi / programlandı; başka bir ürünün paketleri kullanılmadı.'],
  ['Emoji', 'Windows sistem yazı tipi (Segoe UI Emoji) ile çizilir; Microsoft yazı tipi lisansı.'],
];
const SERVICES = [
  ['GIPHY', 'GIF ve sticker araması. GIPHY Kullanım Koşulları; arama sonuçlarında “Powered by GIPHY” gösterilir. Kendi API anahtarınla çalışır.', 'https://support.giphy.com/hc/en-us/articles/360020027752-GIPHY-Terms-of-Service'],
  ['Pixabay', 'Yeşil ekran / video araması. Pixabay İçerik Lisansı: ücretsiz kullanım, atıf gerekmez; içeriği olduğu gibi yeniden satmak yasak.', 'https://pixabay.com/service/license-summary/'],
  ['Freesound', 'Ses ve müzik araması yalnızca CC0 (kamu malı) sonuçlarla yapılır.', 'https://freesound.org/help/faq/#licenses'],
];
const OPEN_SOURCE = [
  ['Tauri 2', 'MIT / Apache-2.0'], ['React 18', 'MIT'], ['Vite', 'MIT'], ['Tailwind CSS', 'MIT'], ['lucide-react (simgeler)', 'ISC'],
  ['windows-rs', 'MIT / Apache-2.0'], ['serde, serde_json, chrono, sha2, hex', 'MIT / Apache-2.0'],
  ['FFmpeg 8.1 (LGPL derlemesi, ayrı süreç olarak paketlenir; kaynak: ffmpeg.org, derleme: github.com/FFmpeg-Builds/FFmpeg-Builds)', 'LGPL 2.1+'],
  ['whisper.cpp ve Whisper modelleri (altyazı, sesli komut)', 'MIT'],
];

function Badge({ ok, children }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-200'}`}>
      {ok ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />} {children}
    </span>
  );
}

/** 4 ses izinin aynı anda çalınmasının işlemci yükü (editördeki 4 izli önizlemenin yaklaşığı). */
async function audioLoadTest(seconds = 6) {
  const sample = async (n) => {
    let sum = 0;
    let got = 0;
    for (let i = 0; i < n; i++) {
      const s = await desktop.perfStats().catch(() => null);
      if (s && s.cpu >= 0) { sum += s.cpu; got++; }
    }
    return got ? sum / got : -1;
  };
  const base = await sample(4);
  const ctx = new AudioContext();
  const len = ctx.sampleRate * 4;
  const nodes = [];
  for (let k = 0; k < 4; k++) {
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = Math.sin((i * (220 + k * 110) * 2 * Math.PI) / ctx.sampleRate) * 0.02 + (Math.random() - 0.5) * 0.01;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0.05; // duyulur ama rahatsız etmez
    const pan = ctx.createStereoPanner();
    pan.pan.value = (k - 1.5) / 2;
    src.connect(gain).connect(pan).connect(ctx.destination);
    src.start();
    nodes.push(src);
  }
  const t0 = performance.now();
  const loaded = await sample(Math.max(4, Math.round(seconds / 0.6)));
  nodes.forEach((n) => n.stop());
  await ctx.close();
  return { base, loaded, delta: base >= 0 && loaded >= 0 ? loaded - base : null, ms: performance.now() - t0 };
}

export default function AboutPanel() {
  const [info, setInfo] = useState(null);
  const [lic, setLic] = useState(null);
  const [bench, setBench] = useState(null);
  const [benchBusy, setBenchBusy] = useState(0);
  const [audio, setAudio] = useState(null);
  const [audioBusy, setAudioBusy] = useState(false);
  useEffect(() => {
    call('app_info').then(setInfo).catch(() => setInfo({}));
    call('assets_licenses').then(setLic).catch(() => setLic({ online: [], packs: [] }));
  }, []);

  const runBench = async () => {
    setBench(null);
    setBenchBusy(0.01);
    try {
      setBench(await runPreviewBenchmark({ frames: 300, onProgress: (p) => setBenchBusy(Math.max(0.01, p)) }));
    } catch (e) {
      setBench({ error: String(e.message || e) });
    }
    setBenchBusy(0);
  };
  const runAudio = async () => {
    setAudio(null);
    setAudioBusy(true);
    try {
      setAudio(await audioLoadTest());
    } catch (e) {
      setAudio({ error: String(e.message || e) });
    }
    setAudioBusy(false);
  };

  return (
    <>
      <div className="flex items-center gap-5 border-b border-slate-800 py-5">
        <img src={logo} alt="AxT Capture" className="h-20 w-20 rounded-2xl shadow-[0_0_30px_rgba(16,185,129,0.35)]" />
        <div className="min-w-0">
          <div className="text-xl font-extrabold text-white">AxT Capture <span className="font-mono text-base font-semibold text-slate-400">{info?.version || ''}</span></div>
          <div className="mt-0.5 text-sm font-semibold text-emerald-300">Created by AxthrowA</div>
          <div className="mt-1 text-xs text-slate-400">{info?.ffmpeg ? `FFmpeg: ${info.ffmpeg}${info.ffmpegProbe?.source === 'bundled' ? ' (paketli)' : info.ffmpegProbe?.source === 'custom' ? ' (özel klasör)' : ' (PATH)'}${info.ffmpegProbe && !info.ffmpegProbe.gfxcapture ? ' · gfxcapture yok' : ''}` : 'FFmpeg bulunamadı.'}</div>
        </div>
      </div>

      <Row title="Önizleme performans testi" text={`Editör önizleme hattını 1920×1080'de ${5} video katmanı + ${BENCH_EFFECTS.length} efekt (parlama, RGB ayrışması, vinyet) ile 300 kare çalıştırır. Hedef: en az 60 FPS. Video çözme dahil değildir (donanım çözücü yapar).`}>
        <div className="flex w-64 flex-col items-end gap-2">
          <Button tone="primary" onClick={runBench}>
            {benchBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Gauge className="h-3.5 w-3.5" />}
            {benchBusy ? `Ölçülüyor… %${Math.round(benchBusy * 100)}` : 'Testi çalıştır'}
          </Button>
          {bench?.error && <p className="text-right text-[11px] text-red-300">{bench.error}</p>}
          {bench && !bench.error && (
            <div className="space-y-1 text-right text-[11px] text-slate-300">
              <Badge ok={bench.fps >= 60}>{bench.fps.toFixed(0)} FPS ortalama</Badge>
              <div>kare başı {bench.avgMs.toFixed(1)} ms · en yavaş %5: {bench.fps95.toFixed(0)} FPS</div>
              <div className="truncate text-slate-500" title={bench.renderer}>{bench.renderer}</div>
            </div>
          )}
        </div>
      </Row>

      <Row title="Ses yükü testi" text="Dört ses izini aynı anda (kısık sesle) çalar ve işlemci kullanımındaki artışı ölçer. Hedef: %10'dan az artış. Yaklaşık 8 saniye sürer; arka planda başka iş yapma.">
        <div className="flex w-64 flex-col items-end gap-2">
          <Button onClick={runAudio}>{audioBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Volume2 className="h-3.5 w-3.5" />} {audioBusy ? 'Ölçülüyor…' : 'Testi çalıştır'}</Button>
          {audio?.error && <p className="text-right text-[11px] text-red-300">{audio.error}</p>}
          {audio && !audio.error && (
            audio.delta == null ? <p className="text-[11px] text-slate-400">İşlemci yükü okunamadı.</p> : (
              <div className="space-y-1 text-right text-[11px] text-slate-300">
                <Badge ok={audio.delta < 10}>+%{Math.max(0, audio.delta).toFixed(1)} işlemci</Badge>
                <div>boşta %{audio.base.toFixed(1)} → 4 izle %{audio.loaded.toFixed(1)}</div>
              </div>
            )
          )}
        </div>
      </Row>

      <div className="border-b border-slate-800 py-4">
        <div className="text-sm font-semibold text-white">Lisanslar ve atıflar</div>
        <div className="mt-3 space-y-4 text-xs">
          <section>
            <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Uygulamanın içeriği</div>
            {BUILT_IN.map(([a, b]) => <p key={a} className="py-1 text-slate-300"><b className="text-white">{a}</b> — {b}</p>)}
          </section>
          <section>
            <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">İndirdiğin çevrimiçi içerik</div>
            {!lic ? <p className="text-slate-500">Okunuyor…</p> : lic.online.length === 0 && lic.packs.length === 0 ? (
              <p className="text-slate-500">Henüz çevrimiçi içerik indirmedin.</p>
            ) : (
              <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800">
                {lic.online.map((g) => (
                  <div key={g.source + g.license} className="flex items-start justify-between gap-3 px-3 py-2">
                    <div>
                      <div className="font-semibold text-white">{g.source} · {g.license}</div>
                      {g.authors.length > 0 && <div className="text-[11px] text-slate-400">Yazarlar: {g.authors.slice(0, 12).join(', ')}{g.authors.length > 12 ? ` ve ${g.authors.length - 12} kişi daha` : ''}</div>}
                    </div>
                    <span className="shrink-0 text-slate-400">{g.count} dosya</span>
                  </div>
                ))}
                {lic.packs.map((p) => (
                  <div key={p.name} className="flex items-start justify-between gap-3 px-3 py-2">
                    <div>
                      <div className="font-semibold text-white">Paket: {p.name} · {p.license || 'lisans belirtilmemiş'}</div>
                      <div className="text-[11px] text-slate-400">{p.author}{p.source ? ` · ${p.source}` : ''}</div>
                    </div>
                    <span className="shrink-0 text-slate-400">{p.files} dosya</span>
                  </div>
                ))}
              </div>
            )}
          </section>
          <section>
            <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Çevrimiçi servisler</div>
            {SERVICES.map(([name, text, url]) => (
              <p key={name} className="py-1 text-slate-300">
                <b className="text-white">{name}</b> — {text}{' '}
                <button onClick={() => openUrl(url).catch(() => window.open(url, '_blank'))} className="inline-flex items-center gap-0.5 text-indigo-300 hover:underline">koşullar <ExternalLink className="h-3 w-3" /></button>
              </p>
            ))}
          </section>
          <section>
            <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Açık kaynak bileşenler</div>
            <div className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
              {OPEN_SOURCE.map(([a, b]) => <p key={a} className="flex justify-between gap-3 py-0.5 text-slate-300"><span>{a}</span><span className="text-slate-500">{b}</span></p>)}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
