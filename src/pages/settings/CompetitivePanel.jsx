import React, { useEffect, useState } from 'react';
import { CheckCircle2, CircleDashed, FlaskConical, GraduationCap, Wrench, Download, Upload } from 'lucide-react';
import { call, fileUrl } from '../../lib/desktop';
import { addTriggers } from './ScreenTriggers';

const isPubg = (game) => /pubg|battlegrounds/i.test(game || '');

/** Battlefield 6'da öldürme simgesi nişangahın altında çıkar; öğretirken önerilen bölge. */
export const BF6_PRESET = { game: 'Battlefield 6', region: [0.4, 0.5, 0.2, 0.12], label: 'BF6 öldürme', event: 'kill' };

// Resmi verisi olmayan oyunlar: kendi öldürme bildiriminin genelde çıktığı bölge (öğretirken düzeltilebilir).
// Oyun adları games.rs'deki algılanan adlarla aynı olmalı.
const TEACH_PRESETS = [
  { ...BF6_PRESET, hint: 'Öldürme simgesi nişangahın altında çıkar.' },
  { game: 'VALORANT', region: [0.42, 0.74, 0.16, 0.1], label: 'VALORANT öldürme', event: 'kill', hint: 'Öldürünce yetenek çubuğunun üstünde kafatası simgeleri belirir.' },
  { game: 'Apex Legends', region: [0.38, 0.6, 0.24, 0.08], label: 'Apex öldürme', event: 'kill', hint: 'Nişangahın altında “ELIMINATED / KNOCKED DOWN” yazısı.' },
  { game: 'Fortnite', region: [0.35, 0.66, 0.3, 0.08], label: 'Fortnite eleme', event: 'kill', hint: 'Ekranın alt ortasında “ELIMINATED” ve oyuncu adı.' },
  { game: 'Overwatch 2', region: [0.38, 0.62, 0.24, 0.07], label: 'Overwatch eleme', event: 'kill', hint: 'Nişangahın altında “ELIMINATED” ve oyuncu adı.' },
  { game: 'Rainbow Six Siege', region: [0.55, 0.42, 0.2, 0.12], label: 'R6 öldürme', event: 'kill', hint: 'Nişangahın sağında “+100 ENEMY KILLED” puan yazısı.' },
];

// Paylaşılabilir tetikleyici paketi: ayarlar + şablon görüntüleri tek bir JSON dosyasında.
async function exportPack(triggers) {
  const items = [];
  for (const t of triggers) {
    const blob = await fetch(fileUrl(t.template)).then((r) => r.blob());
    const data = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.readAsDataURL(blob);
    });
    const { id, template, ...rest } = t;
    items.push({ ...rest, templatePng: data });
  }
  const pack = { kind: 'axt-trigger-pack', version: 1, triggers: items };
  const url = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `axt-tetikleyiciler-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function importPack(file) {
  const pack = JSON.parse(await file.text());
  if (pack?.kind !== 'axt-trigger-pack' || !Array.isArray(pack.triggers)) throw new Error('Bu bir AxT tetikleyici paketi değil.');
  const added = [];
  for (const t of pack.triggers) {
    const bytes = Array.from(Uint8Array.from(atob(t.templatePng || ''), (c) => c.charCodeAt(0)));
    if (!bytes.length) continue;
    const template = await call('save_screen_template', { bytes });
    const { templatePng, ...rest } = t;
    added.push({ ...rest, id: `t${Date.now()}${added.length}`, template, enabled: rest.enabled !== false });
  }
  return added;
}

function Card({ title, method, ok, events, children }) {
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-bold text-white">{title}</div>
        <span className={`flex items-center gap-1 text-[11px] font-semibold ${ok ? 'text-lime-400' : 'text-amber-300'}`}>
          {ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <CircleDashed className="w-3.5 h-3.5" />}
          {method}
        </span>
      </div>
      <p className="text-[11px] text-slate-400">{events}</p>
      {children}
    </div>
  );
}

/** Rekabetçi oyunlarda otomatik klip: CS2/LoL resmi veriyle, PUBG yerleşik ekran algılamayla, BF6 öğretilen şablonla. */
export default function CompetitivePanel({ opt, setOpt, onTeach }) {
  const [snap, setSnap] = useState(null);
  const [hooks, setHooks] = useState('');
  const [clipId, setClipId] = useState('');
  const [result, setResult] = useState('');

  useEffect(() => {
    call('snapshot').then(setSnap).catch(() => {});
  }, []);

  const pubgClips = (snap?.clips || []).filter((c) => c.kind !== 'screenshot' && isPubg(c.game)).slice(0, 40);
  const taught = (game) => (opt.screenTriggers || []).some((t) => t.game.toLowerCase() === game.toLowerCase() && t.enabled !== false);
  const [packNote, setPackNote] = useState('');
  const gsi = snap?.gsi || '';

  const tryClip = async () => {
    const clip = pubgClips.find((c) => c.id === clipId) || pubgClips[0];
    if (!clip) return;
    setResult('Taranıyor…');
    try {
      const events = await call('test_hud_detect', { game: 'PUBG: BATTLEGROUNDS', path: clip.path });
      setResult(events.length
        ? events.map((e) => `${e.second}. sn: ${e.title}`).join(' · ')
        : 'Bu klipte öldürme/yere yıkma bildirimi bulunmadı.');
    } catch (e) {
      setResult(String(e));
    }
  };

  return (
    <div className="border-b border-slate-800 py-4 space-y-3">
      <div>
        <div className="text-sm font-semibold text-white">Rekabetçi oyunlar</div>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">
          Medal gibi: oyunda bir şey olunca klip kendiliğinden kaydedilir, art arda gelen öldürmeler tek klipte birleşir.
          Yalnızca oyunların resmi verisi ve kendi ekran kaydın kullanılır; oyun belleğine dokunulmaz (hile korumasıyla sorun çıkmaz).
        </p>
      </div>
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-2">
        <div className="text-xs font-bold text-white">Maç modu</div>
        <div className="grid gap-1.5">
          {[
            ['normal', 'Olay anında klip (Highlights)', 'Her olayda hemen klip alınır.'],
            ['events', 'Maç sonunda vurgular', 'Maç sırasında klip alınmaz, kayıt maç boyunca tutulur. Maç bitince her olayın çevresi (olay öncesi/sonrası sürelerinle) klip olarak kesilir, yakın olaylar tek klipte birleşir, gerisi silinir. Kayıt en fazla 45 dk tutulur.'],
            ['full', 'Tüm maç (Full Match)', 'Maçın başından sonuna tek video kaydedilir; kill, ölüm, ace gibi olaylar zaman çizgisinde işaret olur. Maç sayfasından Supercut yapılabilir. 100 dk\'ya kadar.'],
          ].map(([id, label, text]) => {
            const current = opt.matchFull ? 'full' : opt.matchHighlights ? 'events' : 'normal';
            return (
              <label key={id} className={`flex items-start gap-2 rounded-lg p-2 text-xs cursor-pointer ${current === id ? 'bg-indigo-500/10 ring-1 ring-indigo-500/40 text-white' : 'text-slate-300 hover:bg-slate-800/60'}`}>
                <input type="radio" name="matchCapture" className="mt-0.5" checked={current === id} onChange={() => setOpt({ matchFull: id === 'full', matchHighlights: id === 'events' })} />
                <span><b>{label}</b> · {text}</span>
              </label>
            );
          })}
          <p className="text-[11px] text-slate-500">CS2, Dota 2, LoL ve Rocket League gibi resmi maç verisi olan oyunlarda geçerli; diskte 12 GB'tan fazla boş yer gerekir. Oyun başına değiştirmek için: Oyun Ayarları → Maç yakalama.</p>
          <label className="flex items-start gap-2 text-xs text-slate-300">
            <input type="checkbox" className="mt-0.5" checked={opt.eventFallbackSession !== false} onChange={(e) => setOpt({ eventFallbackSession: e.target.checked })} />
            <span>Olay kaynağı 3 dakika susarsa (maç vurgusu veya tüm maç) uzun kayda geç ve haber ver. Pencere algısı kaynak sayılmaz.</span>
          </label>
        </div>
        <label className="flex items-start gap-2 text-xs text-slate-300">
          <input type="checkbox" className="mt-0.5" checked={opt.matchSummary !== false} onChange={(e) => setOpt({ matchSummary: e.target.checked })} />
          <span>Maç sonu özet videosu: maçın kliplerini tek videoda birleştir ve “Maç özetin hazır” bildirimi göster.</span>
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <span>Otomatik düzenleme:</span>
          <select
            value={opt.autoEdit || ''}
            onChange={(e) => setOpt({ autoEdit: e.target.value })}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
          >
            <option value="">Kapalı</option>
            <option value="slowmo">Kill anında ağır çekim</option>
            <option value="zoom">Kill anında yakınlaştırma</option>
            <option value="slowmo_zoom">Ağır çekim + yakınlaştırma</option>
          </select>
          <span className="text-slate-500">Otomatik kliplerin düzenlenmiş kopyası ayrıca kaydedilir; asıl klip olduğu gibi kalır.</span>
        </label>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <Card title="Counter-Strike 2" method="Resmi GSI" ok={/dinleniyor|cs2/i.test(gsi)} events="Öldürme, kafadan vuruş, 2K/3K/4K, ace, asist, ölüm">
          <p className="text-[11px] text-slate-500">{gsi || 'Durum bilinmiyor'}</p>
          <button
            onClick={async () => {
              try {
                const paths = await call('install_game_hooks');
                setHooks(`${paths.length} dosya yazıldı. CS2 açıksa yeniden başlat.`);
              } catch (e) {
                setHooks(String(e));
              }
            }}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
          >
            <Wrench className="w-3.5 h-3.5" /> GSI dosyasını kur
          </button>
          {hooks && <p className="text-[11px] text-slate-400">{hooks}</p>}
        </Card>

        <Card title="League of Legends" method="Resmi Live Client API" ok events="Öldürme, double/triple/quadra/penta, ace, ejder/baron/Herald/Voidgrub (çalma dahil), kule/inhibitör, asist, ölüm">
          <p className="text-[11px] text-slate-500">Kurulum gerekmez; maç başlayınca 127.0.0.1:2999 adresinden okunur.</p>
        </Card>

        <Card
          title="PUBG: BATTLEGROUNDS"
          method={opt.pubgReplay !== false ? 'Maç sonu replay (Medal yöntemi)' : opt.hudDetect !== false ? 'Ekran algılama' : 'Kapalı'}
          ok={opt.pubgReplay !== false || opt.hudDetect !== false}
          events="Öldürme, yere yıkma, asist (replay), yere düştün, ölüm, Chicken Dinner"
        >
          <label className="flex items-start gap-2 text-xs text-slate-300">
            <input type="checkbox" className="mt-0.5" checked={opt.pubgReplay !== false} onChange={(e) => setOpt({ pubgReplay: e.target.checked })} />
            <span>
              Maç sonu replay: yalnızca senin Steam kimliğin. Lobide ve takım arkadaşını izlerken klip açmaz.
              PUBG’de replay kaydı açık olmalı; kayıt maç boyunca tutulur (en fazla 45 dk, diskte 12 GB’tan fazla boş yer varsa).
            </span>
          </label>
          <div className="space-y-1.5 rounded-lg bg-slate-900/80 p-2">
            <div className="text-[11px] font-semibold text-slate-200">Canlı ekran</div>
            {[
              [false, false, 'Kapalı', 'Lobide ve izlerken klip yok. Öldürme ve asistlerin maç bitince, yalnızca senin replay kaydından kesilir.'],
              [true, false, 'Öldürme ve yere yıkma', 'Maç sırasında yakalanır. İzlediğin kişinin aynı bildirimi de klip olabilir. Asist yalnızca replay’den gelir.'],
              [true, true, 'Asist de ekrandan', 'Mavi asist yazısı da anında klip olur. Lobi arayüzü ve izlediğin kişi yanlış asist açabilir.'],
            ].map(([hud, assist, label, text]) => {
              const selected = (opt.hudDetect !== false) === hud && (opt.pubgHudAssist === true) === assist;
              return (
                <label key={label} className={`flex items-start gap-2 rounded-md p-1.5 text-[11px] cursor-pointer ${selected ? 'bg-indigo-500/10 text-white' : 'text-slate-300'}`}>
                  <input
                    type="radio"
                    name="pubgLive"
                    className="mt-0.5"
                    checked={selected}
                    onChange={() => setOpt({ hudDetect: hud, pubgHudAssist: assist })}
                  />
                  <span><b>{label}</b> · {text}</span>
                </label>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <select value={clipId} onChange={(e) => setClipId(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white">
              {pubgClips.length === 0 && <option value="">PUBG klibin yok</option>}
              {pubgClips.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
            <button disabled={!pubgClips.length} onClick={tryClip} className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">
              <FlaskConical className="w-3.5 h-3.5" /> Klibimde dene
            </button>
          </div>
          {result && <p className="text-[11px] text-slate-300">{result}</p>}
        </Card>

        {TEACH_PRESETS.map(({ hint, ...preset }) => (
          <Card key={preset.game} title={preset.game} method={taught(preset.game) ? 'Öğretildi' : 'Bir kez öğret'} ok={taught(preset.game)} events="Öldürme (öğrettiğin bildirim)">
            <p className="text-[11px] text-slate-500">
              Resmi verisi yok. {hint} “Öğret”e bas, bildirimi bu oyundan bir klibinde göster. Klibin yoksa bildirim ekrandayken F7 ile ekran görüntüsü al.
            </p>
            <button onClick={() => onTeach?.(preset)} className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white">
              <GraduationCap className="w-3.5 h-3.5" /> Öğret
            </button>
          </Card>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
        <div className="mr-auto">
          <div className="text-xs font-bold text-white">Tetikleyici paketleri</div>
          <p className="text-[11px] text-slate-400">Öğrettiğin tetikleyicileri arkadaşlarınla paylaş ya da onlarınkini içe aktar (şablon görüntüleri dahil).</p>
        </div>
        <button
          disabled={!(opt.screenTriggers || []).length}
          onClick={() => exportPack(opt.screenTriggers || []).then(() => setPackNote('Paket indirildi')).catch((e) => setPackNote(String(e)))}
          className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
        >
          <Download className="w-3.5 h-3.5" /> Dışa aktar
        </button>
        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white">
          <Upload className="w-3.5 h-3.5" /> İçe aktar
          <input
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try {
                const added = await importPack(file);
                setOpt(addTriggers(opt, added));
                setPackNote(`${added.length} tetikleyici eklendi.`);
              } catch (err) {
                setPackNote(String(err.message || err));
              }
            }}
          />
        </label>
        {packNote && <p className="w-full text-right text-[11px] text-slate-400">{packNote}</p>}
      </div>
    </div>
  );
}
