// SRT / VTT ayrıştırma ve yazma.
function parseTime(s) {
  const m = String(s).trim().replace(',', '.').match(/(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return 0;
  return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]);
}

export function parseSrt(text) {
  const out = [];
  const blocks = String(text).replace(/\r/g, '').replace(/^WEBVTT.*\n/, '').split(/\n\s*\n/);
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const idx = lines.findIndex((l) => l.includes('-->'));
    if (idx < 0) continue;
    const [a, b] = lines[idx].split('-->');
    const textLines = lines.slice(idx + 1).map((l) => l.replace(/<[^>]+>/g, ''));
    if (!textLines.length) continue;
    out.push({ start: parseTime(a), end: parseTime(b.split(' ').filter(Boolean)[0]), text: textLines.join('\n') });
  }
  return out;
}

function fmt(t) {
  const ms = Math.round(t * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
}

export function toSrt(entries) {
  return entries.map((e, i) => `${i + 1}\n${fmt(e.start)} --> ${fmt(e.end)}\n${e.text}\n`).join('\n');
}
