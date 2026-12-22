// FAZ K · Medal ayarlarının eksik parçaları: sistem yükü + kalite uyarıları, mikrofon cihazı ve canlı seviye,
// depolama sınırı + disk bilgisi, elle eklenen oyunlar listesi.
import React, { useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, Mic, RefreshCw, X, HardDrive, Sparkles } from 'lucide-react';
import { desktop, formatBytes } from '../../lib/desktop';
import { pollShown } from '../../lib/events';
import { Row, Toggle, Choice, Slider, Button } from '../../components/ui';

// ---------------------------------------------------------------------------
// K2 · Kalite uyarıları ve canlı sistem yükü
// ---------------------------------------------------------------------------

const BASE = 1920 * 1080 * 60;

/** Seçili kalite ayarına ve anlık yüke göre uyarılar (saf işlev; test edilebilir). */
export function qualityWarnings({ resolution = '1920x1080', fps = 60, mbps = 30, encoder = '', stats = null }) {
  const [w, h] = String(resolution).split('x').map(Number);
  const rate = (w || 1920) * (h || 1080) * (Number(fps) || 60);
  const out = [];
  if (encoder === 'libx264' && rate > BASE * 1.01) {
    out.push({ level: 'bad', text: 'Yazılım (CPU) kodlayıcı 1080p60 üstünde oyunu yavaşlatır. GPU kodlayıcı seç ya da kaliteyi düşür.' });
  } else if (encoder === 'libx264') {
    out.push({ level: 'warn', text: 'Yazılım kodlayıcı işlemciyi kullanır; oyunda FPS düşebilir.' });
  }
  if (rate >= 2560 * 1440 * 120) {
    out.push({ level: 'warn', text: 'Bu ayar (1440p 120+ FPS ya da 4K) güçlü bir ekran kartı ister; düşük donanımda kayıtta kare atlaması olabilir.' });
  }
  const bpp = (Number(mbps) * 1e6) / rate;
  if (bpp < 0.03) {
    const need = Math.ceil((rate * 0.05) / 1e6);
    out.push({ level: 'warn', text: `Bit hızı bu çözünürlük ve FPS için düşük; hızlı sahnelerde görüntü bloklaşabilir (öneri: en az ${need} Mbps).` });
  } else if (bpp > 0.4) {
    out.push({ level: 'info', text: 'Bit hızı bu çözünürlük için gereğinden yüksek; görüntü iyileşmez, dosyalar büyür.' });
  }
  if (stats) {
    if (stats.cpu > 85) out.push({ level: 'bad', text: `İşlemci şu an %${Math.round(stats.cpu)} dolu. Kayıt takılabilir; arka plandaki uygulamaları kapat.` });
    if (stats.gpu > 92) out.push({ level: 'bad', text: `Ekran kartı şu an %${Math.round(stats.gpu)} dolu. Kayıt kare düşürebilir; FPS'i ya da çözünürlüğü düşür.` });
    if (stats.ramTotalMb > 0 && stats.ramUsedMb / stats.ramTotalMb > 0.92) out.push({ level: 'warn', text: 'Bellek neredeyse dolu; oyun ve kayıt takılabilir. Arka plandaki uygulamaları kapat.' });
  }
  return out;
}

function Bar({ label, value, hint }) {
  const v = value < 0 ? null : Math.min(100, value);
  const tone = v == null ? 'bg-gray-700' : v > 90 ? 'bg-red-500' : v > 70 ? 'bg-amber-400' : 'bg-emerald-400';
  return (
    <div className="w-56">
      <div className="mb-1 flex justify-between text-[11px] text-gray-400">
        <span>{label}</span>
        <span className="font-mono text-gray-200">{v == null ? '—' : `%${Math.round(v)}`}{hint ? <span className="text-gray-500"> · {hint}</span> : null}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-gray-800">
        <div className={`h-full rounded-full transition-all duration-500 ${tone}`} style={{ width: `${v ?? 0}%` }} />
      </div>
    </div>
  );
}

export function PerfPanel({ resolution, fps, mbps, encoder }) {
  const [stats, setStats] = useState(null);
  useEffect(() => {
    let alive = true;
    let busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        const s = await desktop.perfStats();
        if (alive) setStats(s);
      } catch {}
      busy = false;
    };
    tick();
    const stop = pollShown(tick, 2000);
    return () => {
      alive = false;
      stop();
    };
  }, []);
  const warnings = qualityWarnings({ resolution, fps, mbps, encoder, stats });
  const perMinute = Math.round((Number(mbps) || 0) * 7.5);
  return (
    <>
      <Row title="Sistem yükü" text={`Canlı ölçüm (2 sn'de bir). Bu ayarla klipler dakikada yaklaşık ${perMinute} MB yer kaplar.`}>
        <div className="space-y-2.5">
          <Bar label="İşlemci" value={stats?.cpu ?? -1} hint={stats ? `${stats.cores} çekirdek` : ''} />
          <Bar label="Ekran kartı" value={stats?.gpu ?? -1} hint={stats?.vramTotalMb ? `${(stats.vramUsedMb / 1024).toFixed(1)}/${(stats.vramTotalMb / 1024).toFixed(0)} GB` : 'yalnızca NVIDIA'} />
          {stats?.encoder >= 0 && <Bar label="Kodlayıcı (NVENC)" value={stats.encoder} />}
          <Bar label="Bellek" value={stats?.ramTotalMb ? (stats.ramUsedMb / stats.ramTotalMb) * 100 : -1} hint={stats?.ramTotalMb ? `${(stats.ramTotalMb / 1024).toFixed(0)} GB` : ''} />
        </div>
      </Row>
      {warnings.length > 0 && (
        <div className="space-y-2 border-b border-gray-800 py-4">
          {warnings.map((w) => (
            <div key={w.text} className={`flex items-start gap-2 rounded-lg px-3 py-2 text-xs ${w.level === 'bad' ? 'bg-red-500/10 text-red-300' : w.level === 'warn' ? 'bg-amber-500/10 text-amber-200' : 'bg-gray-800 text-gray-300'}`}>
              {w.level === 'info' ? <Activity className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
              <span>{w.text}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// K3 · Mikrofon cihazı, kazanç ve canlı seviye çubuğu
// ---------------------------------------------------------------------------

/** WebView cihaz listesinde WASAPI adına en yakın girdi ("Varsayılan - …" önekleri yok sayılır). */
export function matchInput(inputs, name) {
  if (!name) return inputs.find((d) => d.deviceId === 'default') || inputs[0] || null;
  const clean = (s) => String(s || '').toLowerCase().replace(/^(varsayılan|default|iletişim|communications)\s*-\s*/i, '').trim();
  const n = clean(name);
  return inputs.find((d) => clean(d.label) === n) || inputs.find((d) => clean(d.label).includes(n) || n.includes(clean(d.label))) || null;
}

export function MicPanel({ opt, setOpt }) {
  const [mics, setMics] = useState([]);
  const [level, setLevel] = useState(-1);
  const [peak, setPeak] = useState(0);
  const [error, setError] = useState('');
  const stopRef = useRef(null);
  const refresh = () => desktop.listMics().then((m) => setMics(Array.isArray(m) ? m : [])).catch(() => setMics([]));
  useEffect(() => {
    refresh();
    return () => stopRef.current?.();
  }, []);
  const gain = opt.micVolume ?? 100;
  const gainRef = useRef(gain);
  gainRef.current = gain;
  const selected = mics.find((m) => m.id === opt.micDevice);
  const name = selected?.name || mics.find((m) => m.default)?.name || '';

  const stop = () => {
    stopRef.current?.();
    stopRef.current = null;
    setLevel(-1);
  };
  const start = async () => {
    stop();
    setError('');
    try {
      // Önce izin al (etiketler ancak izinden sonra görünür), sonra seçili cihazı aç.
      const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
      probe.getTracks().forEach((t) => t.stop());
      const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
      const hit = matchInput(inputs, opt.micDevice ? name : '');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: hit ? { exact: hit.deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      let raf = 0;
      let hold = 0;
      const loop = () => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        let max = 0;
        for (const v of buf) {
          sum += v * v;
          max = Math.max(max, Math.abs(v));
        }
        const g = gainRef.current / 100;
        const db = 20 * Math.log10(Math.max(1e-6, Math.sqrt(sum / buf.length) * g));
        setLevel(Math.max(0, Math.min(100, ((db + 60) / 60) * 100)));
        hold = Math.max(hold * 0.97, Math.min(1, max * g));
        setPeak(hold);
        raf = requestAnimationFrame(loop);
      };
      loop();
      stopRef.current = () => {
        cancelAnimationFrame(raf);
        stream.getTracks().forEach((t) => t.stop());
        ctx.close();
      };
      if (!hit && opt.micDevice) setError('Seçili cihaz önizlemede bulunamadı; varsayılan mikrofon gösteriliyor.');
    } catch (e) {
      setError(`Mikrofon açılamadı: ${e.message || e}`);
    }
  };

  return (
    <>
      <Row title="Mikrofon cihazı" text="Kayıtta kullanılacak mikrofon. Cihaz çıkarılırsa Windows varsayılanına geçilir.">
        <div className="flex items-center gap-2">
          <Choice
            value={opt.micDevice || ''}
            onChange={(micDevice) => {
              setOpt({ micDevice });
              if (stopRef.current) setTimeout(start, 0);
            }}
            options={[['', `Windows varsayılanı${mics.find((m) => m.default) ? ` (${mics.find((m) => m.default).name})` : ''}`], ...mics.map((m) => [m.id, m.name])]}
            className="max-w-[300px]"
          />
          <Button onClick={refresh}><RefreshCw className="h-3.5 w-3.5" /></Button>
        </div>
      </Row>
      <Row title="Giriş seviyesi" text="Kazanç mikrofon izinin kayıttaki seviyesidir. Konuşurken çubuk yeşil-sarı bölgede kalmalı; kırmızıya vuruyorsa kazancı düşür.">
        <div className="w-72 space-y-2">
          <Slider value={gain} onChange={(micVolume) => setOpt({ micVolume })} width="w-52" />
          <div className="flex items-center gap-2">
            <div className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-gray-800">
              <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-emerald-400 via-amber-300 to-red-500" style={{ width: `${Math.max(0, level)}%`, transition: 'width 60ms linear' }} />
              {level >= 0 && <div className="absolute inset-y-0 w-0.5 bg-white/80" style={{ left: `${Math.min(99.5, peak * 100)}%` }} />}
            </div>
            <button
              onClick={level >= 0 ? stop : start}
              className={`flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold ${level >= 0 ? 'bg-red-600 text-white' : 'bg-gray-800 text-white hover:bg-gray-700'}`}
            >
              <Mic className="h-3 w-3" /> {level >= 0 ? 'Durdur' : 'Ölç'}
            </button>
          </div>
          {peak >= 0.99 && level >= 0 && <p className="text-[11px] text-red-300">Ses kırpılıyor (patlama). Kazancı düşür.</p>}
          {error && <p className="text-[11px] text-amber-300">{error}</p>}
        </div>
      </Row>
    </>
  );
}

// ---------------------------------------------------------------------------
// K8 · Depolama sınırı (Medal değerleri) + disk bilgisi
// ---------------------------------------------------------------------------

export const STORAGE_LIMITS = [1, 5, 10, 25, 50, 100, 250, 500];

export function StorageLimitRow({ opt, setOpt }) {
  const off = opt.cleanupEnabled === false;
  const gb = Number(opt.storageGb) || 15;
  const preset = off ? 'off' : STORAGE_LIMITS.includes(gb) ? String(gb) : 'custom';
  const what = opt.onlySessions ? 'uzun kayıtlar' : 'klipler';
  return (
    <Row title="Yerel depolama sınırı" text={off ? 'Hiçbir klip kendiliğinden silinmez.' : `Sınır aşılınca en eski ${what}, ayrıca ${opt.storageDays || 30} günden eski ${what} silinir (favoriler ve albümdekiler korunur).`}>
      <div className="flex items-center gap-2">
        <Choice
          value={preset}
          onChange={(v) => {
            if (v === 'off') setOpt({ cleanupEnabled: false });
            else if (v === 'custom') setOpt({ cleanupEnabled: true, storageGb: STORAGE_LIMITS.includes(gb) ? 75 : gb });
            else setOpt({ cleanupEnabled: true, storageGb: Number(v) });
          }}
          options={[['off', 'Yok'], ...STORAGE_LIMITS.map((v) => [String(v), `${v} GB`]), ['custom', 'Özel']]}
        />
        {preset === 'custom' && (
          <>
            <input type="number" min="1" max="10000" value={gb} onChange={(e) => setOpt({ storageGb: Math.max(1, Number(e.target.value) || 1) })} className="w-20 rounded-lg border border-gray-700 bg-gray-950 px-2 py-2 text-xs text-white" />
            <span className="text-xs text-gray-400">GB</span>
          </>
        )}
      </div>
    </Row>
  );
}

export function DiskInfoRow({ opt, onFreeUp }) {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    desktop.storageAnalysis().then(setInfo).catch(() => {});
  }, []);
  const limit = opt.cleanupEnabled === false ? 0 : (Number(opt.storageGb) || 15) * 1024 ** 3;
  const used = info?.usedBytes || 0;
  const ratio = limit ? Math.min(1, used / limit) : 0;
  return (
    <Row title="Disk bilgisi" text={info ? `${info.clips.count} kayıt · klipler ${formatBytes(info.clips.total)} · editör ${formatBytes(info.editor.total)} · ek dosyalar ${formatBytes(info.extra.total)}` : 'Hesaplanıyor…'}>
      <div className="w-72 space-y-2">
        <div className="flex justify-between text-[11px] text-gray-400">
          <span><HardDrive className="mr-1 inline h-3 w-3" />Kullanılan <b className="text-gray-200">{formatBytes(used)}</b>{limit ? ` / ${formatBytes(limit)}` : ''}</span>
          <span>Boş <b className="text-gray-200">{info ? formatBytes(info.freeBytes) : '—'}</b>{info?.drive ? ` (${info.drive}\\)` : ''}</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-gray-800">
          <div className={`h-full rounded-full ${ratio > 0.9 ? 'bg-red-500' : 'bg-brand-500'}`} style={{ width: `${limit ? ratio * 100 : 100}%`, opacity: limit ? 1 : 0.35 }} />
        </div>
        {onFreeUp && (
          <div className="flex justify-end">
            <Button onClick={onFreeUp}><Sparkles className="h-3.5 w-3.5" /> Yer aç…</Button>
          </div>
        )}
      </div>
    </Row>
  );
}

// ---------------------------------------------------------------------------
// K1 · Elle eklenen oyunlar: kaldır ve "kaydetme" işareti
// ---------------------------------------------------------------------------

export function CustomGamesRows({ opt, setOpt }) {
  const games = Array.isArray(opt.extraGames) ? opt.extraGames : [];
  if (!games.length) return null;
  const profiles = Array.isArray(opt.gameProfiles) ? opt.gameProfiles : [];
  const isOff = (name) => profiles.some((p) => p.game === name && p.recordingMode === 'off');
  const setRecord = (name, on) => {
    const current = profiles.find((p) => p.game === name) || { game: name };
    const next = { ...current, recordingMode: on ? (current.recordingMode === 'off' ? '' : current.recordingMode || '') : 'off' };
    setOpt({ gameProfiles: [...profiles.filter((p) => p.game !== name), next] });
  };
  return (
    <Row title="Eklediğin oyunlar" text="Kaydet kapalıysa oyun algılanır ama kaydedilmez (ör. başlatıcılar). Kaldırılan oyun bir daha oyun sayılmaz.">
      <div className="flex flex-col items-end gap-1.5">
        {games.map((g) => (
          <div key={g.process} className="flex items-center gap-2 text-xs">
            <span className="max-w-[160px] truncate font-semibold text-white" title={g.name}>{g.name}</span>
            <span className="max-w-[140px] truncate font-mono text-[11px] text-gray-500">{g.process}</span>
            <label className="flex items-center gap-1 text-gray-400">
              Kaydet <Toggle checked={!isOff(g.name)} onChange={(on) => setRecord(g.name, on)} />
            </label>
            <button
              title="Kaldır"
              onClick={() => setOpt({ extraGames: games.filter((x) => x.process !== g.process), gameProfiles: profiles.filter((p) => !(p.game === g.name && p.recordingMode === 'off')) })}
              className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-800 hover:text-red-400"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </Row>
  );
}

// ---------------------------------------------------------------------------
// M9 · Yedekle & geri yükle
// ---------------------------------------------------------------------------

export function BackupRows() {
  const [projects, setProjects] = useState(true);
  const [withSettings, setWithSettings] = useState(true);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (job) => {
    setBusy(true);
    setMsg('');
    try {
      setMsg(await job());
    } catch (e) {
      setMsg(String(e));
    }
    setBusy(false);
  };
  return (
    <>
      <Row title="Yedekle" text="Ayarlar, kütüphane kayıtları (etiketler, kişiler, işaretler), albümler ve maç geçmişi tek bir .axtbackup dosyasına yazılır. Video dosyaları yedeğe girmez.">
        <div className="flex flex-col items-end gap-1.5">
          <label className="flex items-center gap-2 text-xs text-gray-300">Editör projeleri de <Toggle checked={projects} onChange={setProjects} /></label>
          <Button tone="primary" onClick={() => run(async () => {
            const r = await desktop.backupCreate(projects);
            return r ? `Yedeklendi: ${r.clips} kayıt, ${r.projects} proje · ${formatBytes(r.bytes)}` : '';
          })}>{busy ? 'Çalışıyor…' : 'Yedek oluştur…'}</Button>
        </div>
      </Row>
      <Row title="Geri yükle" text="Yedekteki kayıtlar mevcut kütüphaneyle birleştirilir; var olanlar korunur. Kayıt klasörü bu bilgisayardaki gibi kalır. Diski değiştirdiysen ardından “Kayıp dosyaları yeniden bul”u kullan.">
        <div className="flex flex-col items-end gap-1.5">
          <label className="flex items-center gap-2 text-xs text-gray-300">Ayarları da geri yükle <Toggle checked={withSettings} onChange={setWithSettings} /></label>
          <Button onClick={() => run(async () => {
            const r = await desktop.backupRestore(withSettings);
            if (!r) return '';
            setTimeout(() => window.location.reload(), 1800);
            return `Eklendi: ${r.clips} kayıt, ${r.albums} albüm, ${r.matches} maç, ${r.projects} proje${r.settings ? ', ayarlar' : ''}${r.missing ? ` · ${r.missing} dosya bulunamadı` : ''}. Yenileniyor…`;
          })}>Yedekten geri yükle…</Button>
        </div>
      </Row>
      <RelinkRow onDone={setMsg} />
      {msg && <p className="border-b border-gray-800 py-2 text-right text-[11px] text-emerald-300">{msg}</p>}
    </>
  );
}

// ---------------------------------------------------------------------------
// M11 · Taşınan dosyaları yeniden bul
// ---------------------------------------------------------------------------

export async function relinkFlow() {
  const folder = await desktop.pickFolder();
  if (!folder) return '';
  const r = await desktop.relinkMissing(folder);
  return r.found ? `${r.found} klip yeniden bağlandı${r.missing ? `, ${r.missing} hâlâ bulunamadı` : ''}.` : `Bu klasörde eşleşen dosya bulunamadı (${r.missing} kayıp).`;
}

export function RelinkRow({ onDone }) {
  return (
    <Row title="Kayıp dosyaları yeniden bul" text="Klipleri başka bir klasöre ya da diske taşıdıysan klasörü seç; dosyalar parmak izi (boyut + içerik) ve adla eşleştirilip kütüphanedeki yerleri güncellenir.">
      <Button onClick={async () => { try { onDone?.(await relinkFlow()); } catch (e) { onDone?.(String(e)); } }}>Klasör seç…</Button>
    </Row>
  );
}
