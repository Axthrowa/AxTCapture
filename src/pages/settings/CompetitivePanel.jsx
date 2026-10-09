import React, { useEffect, useState } from 'react';
import { CheckCircle2, CircleDashed, FlaskConical, GraduationCap, Wrench } from 'lucide-react';
import { call } from '../../lib/desktop';

const isPubg = (game) => /pubg|battlegrounds/i.test(game || '');

/** Battlefield 6'da öldürme simgesi nişangahın altında çıkar; öğretirken önerilen bölge. */
export const BF6_PRESET = { game: 'Battlefield 6', region: [0.4, 0.5, 0.2, 0.12], label: 'BF6 öldürme', event: 'kill' };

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
  const bf6Taught = (opt.screenTriggers || []).some((t) => /battlefield 6/i.test(t.game) && t.enabled !== false);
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
        <label className="flex items-start gap-2 text-xs text-slate-300">
          <input type="checkbox" className="mt-0.5" checked={!!opt.matchHighlights} onChange={(e) => setOpt({ matchHighlights: e.target.checked })} />
          <span>
            Tüm maçı kaydet, sadece önemli anları sakla (Outplayed yöntemi): maç sırasında klip alınmaz, kayıt maç boyunca tutulur.
            Maç bitince her olayın çevresi (olay öncesi/sonrası sürelerinle) klip olarak kesilir, yakın olaylar tek klipte birleşir, gerisi silinir.
            CS2, Dota 2, LoL ve Rocket League için. Kayıt en fazla 45 dk tutulur ve diskte 12 GB'tan fazla boş yer gerekir.
          </span>
        </label>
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
        <Card title="Counter-Strike 2" method="Resmi GSI" ok={/dinleniyor|cs2/i.test(gsi)} events="Öldürme, kafadan vuruş, 2K/3K/4K, ace, clutch, asist, ölüm">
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
          events="Öldürme (çift/üçlü seri), yere yıkma, yere düştün, ölüm, Chicken Dinner"
        >
          <label className="flex items-start gap-2 text-xs text-slate-300">
            <input type="checkbox" className="mt-0.5" checked={opt.pubgReplay !== false} onChange={(e) => setOpt({ pubgReplay: e.target.checked })} />
            <span>
              Maç sonu replay analizi: maç bitince oyunun kendi replay kaydındaki olaylar okunur ve klipler kesilir (Medal böyle yapar).
              Bunun için PUBG açıkken kayıt maç boyunca (en fazla 45 dk, diskte 12 GB'tan fazla boş yer varsa) tutulur. PUBG'de replay kaydı açık olmalı.
            </span>
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input type="checkbox" checked={opt.hudDetect !== false} onChange={(e) => setOpt({ hudDetect: e.target.checked })} />
            Anlık ekran algılama: öldürme/yere yıkma bildirimini maç sırasında yakala (her dilde çalışır)
          </label>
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

        <Card title="Battlefield 6" method={bf6Taught ? 'Öğretildi' : 'Bir kez öğret'} ok={bf6Taught} events="Öldürme (öğrettiğin bildirim)">
          <p className="text-[11px] text-slate-500">
            BF6'nın resmi verisi yok. Öldürme simgesi ekrandayken F7 ile ekran görüntüsü al, sonra “Öğret”e bas ve simgenin bölgesini düzelt.
          </p>
          <button onClick={() => onTeach?.(BF6_PRESET)} className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white">
            <GraduationCap className="w-3.5 h-3.5" /> Öğret
          </button>
        </Card>
      </div>
    </div>
  );
}
