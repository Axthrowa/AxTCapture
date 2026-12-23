// FAZ G: Kayıt paneli — Mikrofon seslendirme (geri sayım, çoklu çekim), Kamera (facecam), Ekran.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Square, Mic, Camera, Monitor, Headphones, Check, Trash2 } from 'lucide-react';
import { Select, Toggle } from './ui';

const fmt = (s) => {
  const v = Math.max(0, Math.floor(s || 0));
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
};
const MAX = { mic: 300, camera: 300, screen: 600 };

function pickMime(kind) {
  const list = kind === 'mic'
    ? ['audio/webm;codecs=opus', 'audio/webm']
    : ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9', 'video/webm'];
  return list.find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || list[list.length - 1];
}

export default function RecordPanel({ ctx }) {
  const [mode, setMode] = useState('mic');
  const [devices, setDevices] = useState({ audio: [], video: [] });
  const [micId, setMicId] = useState('default');
  const [camId, setCamId] = useState('default');
  const [countdown, setCountdown] = useState(true);
  const [count, setCount] = useState(0);
  const [playAlong, setPlayAlong] = useState(true);
  const [denoise, setDenoise] = useState(true);
  const [autoLevel, setAutoLevel] = useState(true);
  const [camAudio, setCamAudio] = useState(false);
  const [circle, setCircle] = useState(true);
  const [rec, setRec] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null); // kamera önizleme akışı
  const raf = useRef(0);
  const videoRef = useRef(null);
  const busy = useRef(false);

  const loadDevices = async () => {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices({ audio: list.filter((d) => d.kind === 'audioinput'), video: list.filter((d) => d.kind === 'videoinput') });
    } catch (e) { /* yok */ }
  };
  useEffect(() => { loadDevices(); }, []);
  useEffect(() => () => { cancelAnimationFrame(raf.current); preview?.getTracks().forEach((t) => t.stop()); }, [preview]);

  // Kamera sekmesinde canlı önizleme
  useEffect(() => {
    let alive = true;
    if (mode !== 'camera' || rec) return undefined;
    navigator.mediaDevices?.getUserMedia({ video: { deviceId: camId === 'default' ? undefined : { exact: camId }, width: { ideal: 1280 }, height: { ideal: 720 } } })
      .then((s) => { if (!alive) { s.getTracks().forEach((t) => t.stop()); return; } setPreview(s); loadDevices(); })
      .catch((e) => setError(`Kamera açılamadı: ${e.message || e}`));
    return () => { alive = false; setPreview((p) => { p?.getTracks().forEach((t) => t.stop()); return null; }); };
  }, [mode, camId, rec]);
  useEffect(() => { if (videoRef.current) videoRef.current.srcObject = rec?.stream && mode !== 'mic' ? rec.stream : preview; }, [preview, rec, mode]);

  // Bu projedeki çekim grupları (aynı yerden tekrar kayıt)
  const takes = useMemo(() => {
    const items = (ctx.project?.items || []).filter((i) => i.takeGroup);
    const groups = new Map();
    for (const i of items) {
      if (!groups.has(i.takeGroup)) groups.set(i.takeGroup, []);
      groups.get(i.takeGroup).push(i);
    }
    return [...groups.entries()].map(([g, list]) => [g, list.sort((a, b) => (a.take || 0) - (b.take || 0))]);
  }, [ctx.project]);

  const openStream = async () => {
    if (mode === 'mic') {
      return navigator.mediaDevices.getUserMedia({ audio: { deviceId: micId === 'default' ? undefined : { exact: micId }, echoCancellation: true, noiseSuppression: denoise, autoGainControl: autoLevel } });
    }
    if (mode === 'camera') {
      return navigator.mediaDevices.getUserMedia({
        video: { deviceId: camId === 'default' ? undefined : { exact: camId }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        audio: camAudio ? { deviceId: micId === 'default' ? undefined : { exact: micId }, echoCancellation: true, noiseSuppression: denoise } : false,
      });
    }
    if (!navigator.mediaDevices.getDisplayMedia) throw new Error('Bu sürümde ekran kaydı desteklenmiyor.');
    return navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: false });
  };

  const start = async () => {
    if (busy.current) return;
    busy.current = true;
    setError('');
    let stream;
    try {
      stream = await openStream();
    } catch (e) {
      busy.current = false;
      setError(`${mode === 'mic' ? 'Mikrofon' : mode === 'camera' ? 'Kamera' : 'Ekran'} açılamadı: ${e.message || e}`);
      return;
    }
    loadDevices();
    preview?.getTracks().forEach((t) => t.stop());
    setPreview(null);
    // 3-2-1 geri sayım
    if (countdown) {
      for (let n = 3; n >= 1; n -= 1) { setCount(n); await new Promise((r) => setTimeout(r, 800)); }
      setCount(0);
    }
    const kind = mode;
    const mime = pickMime(kind);
    const recorder = new MediaRecorder(stream, { mimeType: mime, ...(kind === 'mic' ? { audioBitsPerSecond: 192000 } : { videoBitsPerSecond: kind === 'screen' ? 12e6 : 6e6 }) });
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    // Kayıt oynatma kafasından başlar (punch-in)
    const startAt = ctx.time;
    const group = kind === 'mic' ? `take-${startAt.toFixed(2)}` : null;
    const takeNo = kind === 'mic' ? ((ctx.project?.items || []).filter((i) => i.takeGroup === group).length + 1) : 1;
    const t0 = performance.now();
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      cancelAnimationFrame(raf.current);
      setLevel(0);
      const duration = (performance.now() - t0) / 1000;
      const bytes = new Uint8Array(await new Blob(chunks, { type: mime }).arrayBuffer());
      await ctx.addRecording(bytes, startAt, {
        kind: kind === 'mic' ? 'audio' : kind,
        duration,
        takeGroup: group,
        take: takeNo,
        audioFx: kind === 'mic' ? { denoise, normalize: autoLevel } : undefined,
        circle,
      });
      busy.current = false;
    };
    // ekran paylaşımı kullanıcı tarafından durdurulursa
    stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (recorder.state === 'recording') stopRec(recorder); });
    // seviye ölçer (ses varsa)
    let ac = null;
    if (stream.getAudioTracks().length) {
      ac = new AudioContext();
      const an = ac.createAnalyser();
      ac.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const loop = () => {
        an.getByteTimeDomainData(buf);
        let pk = 0;
        for (const v of buf) pk = Math.max(pk, Math.abs(v - 128));
        setLevel(pk / 128);
        raf.current = requestAnimationFrame(loop);
      };
      loop();
    }
    const tick = setInterval(() => {
      const el = (performance.now() - t0) / 1000;
      setElapsed(el);
      if (el >= MAX[kind] && recorder.state === 'recording') stopRec(recorder);
    }, 200);
    recorder.start(250);
    if (playAlong && kind !== 'screen') ctx.player?.play();
    setRec({ recorder, stream, ac, tick, kind });
  };

  const stopRec = (recorder) => {
    setRec((r) => {
      if (r) { clearInterval(r.tick); r.ac?.close(); }
      return null;
    });
    if (recorder?.state === 'recording') recorder.stop();
    ctx.player?.pause();
  };
  const stop = () => stopRec(rec?.recorder);

  const micOptions = [['default', 'Varsayılan mikrofon'], ...devices.audio.filter((d) => d.deviceId !== 'default').map((d) => [d.deviceId, d.label || 'Mikrofon'])];
  const camOptions = [['default', 'Varsayılan kamera'], ...devices.video.map((d) => [d.deviceId, d.label || 'Kamera'])];
  const tabs = [['mic', 'Mikrofon', Mic], ['camera', 'Kamera', Camera], ['screen', 'Ekran', Monitor]];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
      <div className="grid grid-cols-3 gap-1">
        {tabs.map(([id, label, Icon]) => (
          <button key={id} disabled={!!rec} onClick={() => { setMode(id); setError(''); }}
            className={`h-8 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-40 ${mode === id ? 'bg-white text-black' : 'bg-white/[0.06] text-white/70 hover:text-white'}`}>
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      {mode === 'mic' && <Select value={micId} onChange={setMicId} options={micOptions} />}
      {mode === 'camera' && (
        <>
          <Select value={camId} onChange={setCamId} options={camOptions} />
          <div className={`relative mx-auto bg-black overflow-hidden ${circle ? 'w-36 h-36 rounded-full' : 'w-full aspect-video rounded-md'}`}>
            <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
          </div>
        </>
      )}
      {mode === 'screen' && (
        <div className="text-[11px] text-white/50 leading-relaxed">Kayda başlayınca paylaşılacak ekranı ya da pencereyi seçmen istenir. Eğitim/anlatım için kısa kayıtlar; uzun oyun kayıtları için ana kaydediciyi kullan.</div>
      )}

      <div className="relative">
        <div className="text-center text-[13px] font-mono text-white/80">{fmt(elapsed)} / {fmt(MAX[mode])}</div>
        {count > 0 && <div className="absolute inset-x-0 -top-1 text-center text-[40px] font-black text-brand-400 leading-none drop-shadow">{count}</div>}
      </div>
      {mode !== 'screen' && (mode === 'mic' || camAudio) && (
        <div className="h-6 rounded-md bg-black/40 overflow-hidden relative">
          <div className="absolute inset-y-0 left-0 bg-gradient-to-r from-lime-400 via-yellow-300 to-red-500 transition-[width] duration-75" style={{ width: `${Math.min(100, level * 140)}%` }} />
        </div>
      )}
      <div className="flex flex-col items-center gap-1.5">
        <button aria-label={rec ? 'Kaydı durdur' : 'Kaydı başlat'} onClick={rec ? stop : start} disabled={count > 0} className="w-14 h-14 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center disabled:opacity-60">
          {rec ? <Square className="w-5 h-5 fill-red-500 text-red-500" /> : <span className="w-5 h-5 rounded-full bg-red-500" />}
        </button>
        <div className="text-[12px] text-white/50">{rec ? 'Kaydı durdur' : count > 0 ? 'Hazırlan…' : 'Kaydı başlat'}</div>
      </div>

      <div className="rounded-lg bg-white/[0.035] p-3 space-y-2.5">
        <Toggle label="3-2-1 geri sayım" value={countdown} onChange={setCountdown} />
        {mode !== 'screen' && <Toggle label="Kayıt sırasında videoyu oynat" value={playAlong} onChange={setPlayAlong} />}
        {(mode === 'mic' || (mode === 'camera' && camAudio)) && <Toggle label="Gürültü bastırma" value={denoise} onChange={setDenoise} />}
        {mode === 'mic' && <Toggle label="Otomatik seviye (dengele)" value={autoLevel} onChange={setAutoLevel} />}
        {mode === 'camera' && (
          <>
            <Toggle label="Mikrofon sesini de kaydet" value={camAudio} onChange={setCamAudio} />
            {camAudio && <Select value={micId} onChange={setMicId} options={micOptions} />}
            <Toggle label="Yuvarlak çerçeve (köşede)" value={circle} onChange={setCircle} />
          </>
        )}
        {playAlong && mode !== 'screen' && (
          <div className="flex items-start gap-1.5 text-[10px] text-amber-200/80"><Headphones className="w-3.5 h-3.5 shrink-0 mt-px" /> Kulaklık tak: hoparlörden çalan video sesi mikrofona girer.</div>
        )}
      </div>
      <div className="text-[10px] text-white/50 text-center">
        {mode === 'mic' ? 'Kayıt oynatma kafasının olduğu yerden başlar ve "Seslendirme" izine eklenir. Aynı yerden tekrar kaydedersen yeni çekim olur; öncekiler sessize alınır.'
          : mode === 'camera' ? 'Kamera kaydı en üst ize, sağ alt köşeye resim içinde resim olarak eklenir.' : 'Ekran kaydı oynatma kafasına, en üst ize eklenir.'}
      </div>
      {error && <div className="text-[11px] text-red-400">{error}</div>}

      {takes.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-bold text-white/70">Çekimler</div>
          {takes.map(([g, list]) => (
            <div key={g} className="rounded-lg bg-white/[0.04] p-2 space-y-1">
              <div className="text-[10px] text-white/50">{fmt(list[0].start)} konumundan · {list.length} çekim</div>
              {list.map((it) => (
                <div key={it.id} className="flex items-center gap-2 h-7">
                  <button onClick={() => ctx.pickTake(it.id)} title="Bu çekimi kullan" className={`w-5 h-5 rounded-full flex items-center justify-center ${it.muted ? 'ring-1 ring-white/30' : 'bg-brand-400 text-black'}`}>{!it.muted && <Check className="w-3 h-3" />}</button>
                  <button onClick={() => ctx.select(it.id)} className="flex-1 text-left text-[12px] truncate">Çekim {it.take || 1} · {fmt(it.duration)}</button>
                  <button onClick={() => ctx.removeItem?.(it.id)} title="Çekimi sil" className="text-white/50 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
