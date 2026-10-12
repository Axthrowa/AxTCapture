import { useEffect, useState } from 'react';
import { editorApi, fileUrl, isDesktop } from './api';

const waveCache = new Map();
const stripCache = new Map();

function cached(map, key, load) {
  if (!map.has(key)) map.set(key, load().catch(() => null));
  return map.get(key);
}

// Ses akışı anahtarı: aynı dosyadaki oyun / Discord / mikrofon izleri ayrı önbelleklenir.
export const waveKey = (path, stream) => (stream ? `${path}#a${stream}` : path);
const loadWave = (path, stream) => cached(waveCache, waveKey(path, stream), async () => new Uint8Array(await editorApi.waveform(path, stream || 0)));

export function useWaveform(path, stream = 0) {
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!path || !isDesktop()) return undefined;
    let alive = true;
    setData(null);
    loadWave(path, stream).then((d) => alive && setData(d));
    return () => { alive = false; };
  }, [path, stream]);
  return data;
}

export function useFilmstrip(path) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!path || !isDesktop()) return undefined;
    let alive = true;
    cached(stripCache, path, async () => fileUrl(await editorApi.filmstrip(path))).then((u) => alive && setUrl(u));
    return () => { alive = false; };
  }, [path]);
  return url;
}

export const WAVE_RATE = 50; // saniyedeki tepe sayısı (Rust ile aynı)

const loadedPeaks = new Map();

// Yüklenmiş dalga formu (yoksa yüklemeyi başlatır, null döner) — oynatıcı ve ritim algılama için
export function peaksFor(path, stream = 0) {
  if (!path || !isDesktop()) return null;
  const key = waveKey(path, stream);
  if (loadedPeaks.has(key)) return loadedPeaks.get(key);
  loadedPeaks.set(key, null);
  loadWave(path, stream).then((d) => loadedPeaks.set(key, d));
  return null;
}

export async function loadPeaks(path, stream = 0) {
  const d = await loadWave(path, stream);
  if (d) loadedPeaks.set(waveKey(path, stream), d);
  return d;
}

// ---- Ayrı ses akışlarının önizleme dosyaları ----
const streamFiles = new Map(); // key -> Promise<url|null>
const streamReady = new Map(); // key -> url

// Önizleme için akış dosyasının adresi; hazır değilse null döner ve hazırlamayı başlatır.
export function streamUrlFor(path, stream, onReady) {
  if (!path || !isDesktop()) return null;
  const key = `${path}#a${stream || 0}`;
  if (streamReady.has(key)) return streamReady.get(key);
  if (!streamFiles.has(key)) {
    streamFiles.set(key, editorApi.audioStream(path, stream || 0)
      .then((file) => { const url = fileUrl(file); streamReady.set(key, url); return url; })
      .catch(() => { streamFiles.delete(key); return null; }));
  }
  if (onReady) streamFiles.get(key).then((url) => url && onReady(url));
  return null;
}
export const STRIP_FRAMES = 16;
