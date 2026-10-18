import React from 'react';
import { Skull, Crown, Flame, Handshake, Bookmark, HeartCrack, Crosshair, Zap, Flag, Trophy } from 'lucide-react';

// Zaman çizgisindeki olay simgeleri (Outplayed tarzı): her kill bir kuru kafa.
const STYLES = {
  kill: { Icon: Skull, bg: '#f4f4f5', fg: '#18181b', name: 'Kill' },
  headshot: { Icon: Crosshair, bg: '#f4f4f5', fg: '#18181b', name: 'Headshot' },
  ace: { Icon: Crown, bg: '#facc15', fg: '#18181b', name: 'ACE' },
  clutch: { Icon: Flame, bg: '#fb923c', fg: '#18181b', name: 'Clutch' },
  assist: { Icon: Handshake, bg: '#38bdf8', fg: '#0c1a24', name: 'Asist' },
  knock: { Icon: HeartCrack, bg: '#fdba74', fg: '#18181b', name: 'Yere yıkma' },
  death: { Icon: Skull, bg: '#ef4444', fg: '#ffffff', name: 'Ölüm' },
  bookmark: { Icon: Bookmark, bg: '#a3e635', fg: '#18181b', name: 'İşaret' },
  matchend: { Icon: Flag, bg: '#e2e8f0', fg: '#18181b', name: 'Maç sonu' },
  win: { Icon: Trophy, bg: '#facc15', fg: '#18181b', name: 'Galibiyet' },
};
const FALLBACK = { Icon: Zap, bg: '#a78bfa', fg: '#18181b', name: 'Olay' };

export function markerStyle(marker) {
  const label = marker.label || '';
  if (marker.kind === 'kill' && /headshot/i.test(label)) return STYLES.headshot;
  if (STYLES[marker.kind]) return STYLES[marker.kind];
  if (/ölüm|death|wasted|you died/i.test(label)) return STYLES.death;
  if (/asist|assist/i.test(label)) return STYLES.assist;
  return FALLBACK;
}

export function MarkerIcon({ marker, size = 20, dim = false, className = '' }) {
  const { Icon, bg, fg } = markerStyle(marker);
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full shrink-0 ring-2 ring-black/80 transition ${className}`}
      style={{ width: size, height: size, background: bg, color: fg, opacity: dim ? 0.45 : 1 }}
    >
      <Icon style={{ width: size * 0.62, height: size * 0.62 }} strokeWidth={2.4} />
    </span>
  );
}

// Yakın işaretler üst üste binmesin: her birine bir satır (0, 1, 2) verir.
export function laneMarkers(markers, duration, gapPct = 2.4) {
  const lastInLane = [];
  return [...markers]
    .sort((a, b) => a.seconds - b.seconds)
    .map((marker) => {
      const pct = duration ? (marker.seconds / duration) * 100 : 0;
      let lane = lastInLane.findIndex((last) => pct - last >= gapPct);
      if (lane === -1) lane = lastInLane.length < 3 ? lastInLane.length : 0;
      lastInLane[lane] = pct;
      return { marker, pct, lane };
    });
}

// Video öğesinin dosya bağlantısını bırakır. Bırakılmazsa WebView aynı adrese açık
// bağlantı sınırına (6) ulaşır ve sonraki klipler hiç yüklenmez.
export function releaseVideo(el) {
  if (!el) return;
  try {
    el.pause();
    el.removeAttribute('src');
    el.load();
  } catch {
    // öğe zaten kaldırılmış olabilir
  }
}
