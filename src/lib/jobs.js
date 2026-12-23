// "İşler" listesinin saf hesapları. İşleri Rust tutar (jobs.rs), değişince `jobs` olayıyla yollar.

export const running = (job) => job.state === 'running';

export function sortJobs(list) {
  return [...list.filter(running), ...list.filter((j) => !running(j)).sort((a, b) => b.id - a.id)];
}

/** Süren işlerin ortalama ilerlemesi (0-1); ne kadar süreceği bilinen iş yoksa null. */
export function overall(list) {
  const known = list.filter((j) => running(j) && j.value != null);
  return known.length ? known.reduce((sum, j) => sum + j.value, 0) / known.length : null;
}

export function stateText(job) {
  if (running(job)) return job.value == null ? 'Sürüyor' : `%${Math.round(job.value * 100)}`;
  return { done: 'Bitti', failed: 'Başarısız', cancelled: 'İptal edildi' }[job.state];
}
