import { useEffect, useState } from 'react';
import { editorApi, fileUrl, isDesktop } from './api';

const waveCache = new Map();
const stripCache = new Map();

function cached(map, key, load) {
  if (!map.has(key)) map.set(key, load().catch(() => null));
  return map.get(key);
}

export function useWaveform(path) {
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!path || !isDesktop()) return undefined;
    let alive = true;
    cached(waveCache, path, async () => new Uint8Array(await editorApi.waveform(path))).then((d) => alive && setData(d));
    return () => { alive = false; };
  }, [path]);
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
export function peaksFor(path) {
  if (!path || !isDesktop()) return null;
  if (loadedPeaks.has(path)) return loadedPeaks.get(path);
  loadedPeaks.set(path, null);
  cached(waveCache, path, async () => new Uint8Array(await editorApi.waveform(path))).then((d) => loadedPeaks.set(path, d));
  return null;
}

export async function loadPeaks(path) {
  const d = await cached(waveCache, path, async () => new Uint8Array(await editorApi.waveform(path)));
  if (d) loadedPeaks.set(path, d);
  return d;
}
export const STRIP_FRAMES = 16;
