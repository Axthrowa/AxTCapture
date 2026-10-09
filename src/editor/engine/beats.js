// Ritim algılama: dalga formu tepelerinden (saniyede `rate` örnek) vuruş zamanları.
// 1) Enerji artışından başlangıç (onset) zarfı, 2) otokorelasyonla tempo (70–180 BPM),
// 3) zarfa en iyi oturan faz ile vuruş ızgarası; ızgara yerel tepelere hafifçe çekilir.

export function detectBeats(peaks, rate = 50) {
  const n = peaks?.length || 0;
  if (n < rate * 4) return { bpm: 0, beats: [] };
  // Başlangıç zarfı: yükselen enerji (yarım dalga doğrultulmuş fark), yerel ortalamadan arındırılmış
  const env = new Float32Array(n);
  for (let i = 1; i < n; i++) env[i] = Math.max(0, peaks[i] - peaks[i - 1]);
  const win = Math.round(rate * 0.5);
  const flux = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += env[i];
    if (i >= win) sum -= env[i - win];
    const mean = sum / Math.min(i + 1, win);
    flux[i] = Math.max(0, env[i] - mean);
  }
  // Tempo: gecikme aralığında otokorelasyon (önce orta tempolar tercih edilir)
  const minLag = Math.round((60 / 180) * rate);
  const maxLag = Math.round((60 / 70) * rate);
  let bestLag = 0;
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let acc = 0;
    for (let i = lag; i < n; i++) acc += flux[i] * flux[i - lag];
    const bpm = (60 * rate) / lag;
    const prior = Math.exp(-Math.pow(Math.log2(bpm / 120), 2) / 0.5);
    const score = acc * prior;
    if (score > best) {
      best = score;
      bestLag = lag;
    }
  }
  if (!bestLag || best <= 0) return { bpm: 0, beats: [] };
  // Faz: ızgara noktalarındaki toplam zarfı en büyük yapan kayma
  let phase = 0;
  let phaseScore = -1;
  for (let off = 0; off < bestLag; off++) {
    let acc = 0;
    for (let i = off; i < n; i += bestLag) acc += flux[i];
    if (acc > phaseScore) {
      phaseScore = acc;
      phase = off;
    }
  }
  const snap = Math.max(1, Math.round(rate * 0.04));
  const beats = [];
  for (let i = phase; i < n; i += bestLag) {
    let at = i;
    for (let k = Math.max(0, i - snap); k <= Math.min(n - 1, i + snap); k++) if (flux[k] > flux[at]) at = k;
    beats.push(at / rate);
  }
  return { bpm: Math.round((60 * rate) / bestLag), beats };
}

// Kaynak zamanlı vuruşları bir öğenin zaman çizelgesi zamanlarına çevirir.
export function beatsOnTimeline(item, toTimeline) {
  if (!item?.beats?.length) return [];
  return item.beats.map(toTimeline).filter((t) => t >= item.start - 1e-3 && t <= item.start + item.duration + 1e-3);
}
