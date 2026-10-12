// Klip görüntüleyicide ayrı kaydedilmiş sesleri (oyun / Discord / mikrofon) tek tek açıp kapatma.
// Tüm izler açıkken video kendi (karışık) sesini çalar. Bir iz kapatılınca video susturulur ve açık
// kalan izler ayrı <audio> öğeleriyle videoya eşitlenerek çalınır.
import { useEffect, useRef, useState } from 'react';
import { call, fileUrl } from '../lib/desktop';
import { splittableStreams } from '../editor/model';

export function useTrackMixer(videoRef, path, { volume = 1, muted = false } = {}) {
  const [tracks, setTracks] = useState([]); // [{ index, kind, label }]
  const [off, setOff] = useState(() => new Set());
  const els = useRef(new Map()); // index -> HTMLAudioElement

  useEffect(() => {
    setTracks([]);
    setOff(new Set());
    if (!path) return undefined;
    let alive = true;
    call('editor_probe', { path }).then((info) => alive && setTracks(splittableStreams(info))).catch(() => {});
    return () => { alive = false; };
  }, [path]);

  const active = tracks.length > 1 && off.size > 0;

  // Açık izlerin ses öğelerini hazırla / kapatılanları bırak
  useEffect(() => {
    const map = els.current;
    const wanted = active ? tracks.filter((t) => !off.has(t.index)).map((t) => t.index) : [];
    for (const [idx, el] of map) {
      if (!wanted.includes(idx)) {
        el.pause();
        el.removeAttribute('src');
        el.load();
        map.delete(idx);
      }
    }
    let alive = true;
    for (const idx of wanted) {
      if (map.has(idx)) continue;
      const el = new Audio();
      el.preload = 'auto';
      map.set(idx, el);
      call('editor_audio_stream', { path, stream: idx }).then((file) => {
        if (!alive || map.get(idx) !== el) return;
        el.src = fileUrl(file);
        const v = videoRef.current;
        if (v) {
          el.currentTime = v.currentTime;
          el.playbackRate = v.playbackRate;
          if (!v.paused) el.play().catch(() => {});
        }
      }).catch(() => map.delete(idx));
    }
    return () => { alive = false; };
  }, [active, tracks, off, path, videoRef]);

  // Videoya eşitle: oynat/duraklat/atla/hız ve kayma düzeltmesi
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !active) {
      if (v && !muted) v.muted = false;
      return undefined;
    }
    v.muted = true;
    const each = (fn) => { for (const el of els.current.values()) if (el.src) fn(el); };
    const onPlay = () => each((el) => { el.currentTime = v.currentTime; el.play().catch(() => {}); });
    const onPause = () => each((el) => el.pause());
    const onSeek = () => each((el) => { el.currentTime = v.currentTime; });
    const onRate = () => each((el) => { el.playbackRate = v.playbackRate; });
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    v.addEventListener('seeked', onSeek);
    v.addEventListener('ratechange', onRate);
    const timer = setInterval(() => each((el) => {
      if (Math.abs(el.currentTime - v.currentTime) > 0.12) el.currentTime = v.currentTime;
      if (!v.paused && el.paused) el.play().catch(() => {});
    }), 400);
    if (!v.paused) onPlay();
    return () => {
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
      v.removeEventListener('seeked', onSeek);
      v.removeEventListener('ratechange', onRate);
      clearInterval(timer);
    };
  }, [active, videoRef, muted, tracks, off]);

  // Ses düzeyi
  useEffect(() => {
    for (const el of els.current.values()) {
      el.volume = Math.max(0, Math.min(1, volume));
      el.muted = muted;
    }
    if (active && videoRef.current) videoRef.current.muted = true;
  }, [volume, muted, active, off, tracks, videoRef]);

  // Kapanışta bırak
  useEffect(() => () => {
    for (const el of els.current.values()) { el.pause(); el.removeAttribute('src'); el.load(); }
    els.current.clear();
  }, [path]);

  const toggle = (index) => setOff((prev) => {
    const next = new Set(prev);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    // Hepsini kapatmak yerine videoyu sessize almak daha anlaşılır: en az bir iz açık kalsın
    if (next.size >= tracks.length) return prev;
    return next;
  });

  return { tracks, off, toggle, active };
}
