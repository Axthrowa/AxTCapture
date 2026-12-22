import React, { useRef, useState } from 'react';
import { Row, Toggle, Choice } from '../../components/ui';
import { KeyboardPreview, MousePreview, PadPreview } from './DevicePreviews';
import { PageTitle } from './common';

const POSITIONS = [
  { id: 'Key', title: '⌨️ Klavye Konumu', x: 4, y: 70, spots: [['Sol Alt', 4, 70], ['Sağ Alt', 52, 70], ['Sol Üst', 4, 6]] },
  { id: 'Mouse', title: '🖱️ Fare Konumu', x: 26, y: 66, spots: [['Sol Alt', 26, 66], ['Sağ Alt', 74, 66], ['Sol Üst', 26, 6]] },
  { id: 'Pad', title: '🎮 Gamepad Konumu', x: 74, y: 64, spots: [['Sağ Alt', 74, 64], ['Sol Alt', 20, 70], ['Sağ Üst', 74, 6]] },
];

function OverlayPreview({ opt, setOpt }) {
  const frame = useRef(null);
  const pieces = [
    opt.overlayKeyboard !== false && { id: 'Key', label: 'Klavye', x: opt.overlayKeyX ?? 4, y: opt.overlayKeyY ?? 70, node: <KeyboardPreview /> },
    opt.overlayMouse !== false && { id: 'Mouse', label: 'Fare', x: opt.overlayMouseX ?? 26, y: opt.overlayMouseY ?? 66, node: <MousePreview model={opt.mouseOverlayModel} /> },
    opt.overlayPad !== false && { id: 'Pad', label: 'Gamepad', x: opt.overlayPadX ?? 74, y: opt.overlayPadY ?? 64, node: <PadPreview /> }
  ].filter(Boolean);

  const PRESETS = [
    { name: 'Sol Alt (Varsayılan)', key: [4, 70], mouse: [26, 66], pad: [74, 64] },
    { name: 'Sağ Alt', key: [52, 70], mouse: [74, 66], pad: [20, 70] },
    { name: 'Sol Üst', key: [4, 6], mouse: [26, 6], pad: [74, 6] },
    { name: 'Sağ Üst', key: [52, 6], mouse: [74, 6], pad: [20, 6] },
    { name: 'Ortalanmış', key: [25, 45], mouse: [50, 45], pad: [70, 45] },
  ];

  const startDrag = (id, event) => {
    const piece = event.currentTarget;
    const ox = event.clientX - piece.getBoundingClientRect().left;
    const oy = event.clientY - piece.getBoundingClientRect().top;
    const width = piece.offsetWidth;
    const height = piece.offsetHeight;
    const move = (ev) => {
      if (!frame.current) return;
      const box = frame.current.getBoundingClientRect();
      let left = ev.clientX - box.left - ox;
      let top = ev.clientY - box.top - oy;
      left = Math.max(0, Math.min(box.width - width, left));
      top = Math.max(0, Math.min(box.height - height, top));
      setOpt({
        [`overlay${id}X`]: Math.round((left / box.width) * 100),
        [`overlay${id}Y`]: Math.round((top / box.height) * 100)
      });
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  };

  return (
    <div className="py-4">
      {/* Hızlı Konum Şablonları */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span className="text-xs font-semibold text-gray-400">Hızlı Konum Şablonları:</span>
        {PRESETS.map((p) => (
          <button
            key={p.name}
            type="button"
            onClick={() => setOpt({
              overlayKeyX: p.key[0], overlayKeyY: p.key[1],
              overlayMouseX: p.mouse[0], overlayMouseY: p.mouse[1],
              overlayPadX: p.pad[0], overlayPadY: p.pad[1]
            })}
            className="rounded-lg border border-gray-700 bg-gray-850 hover:bg-brand-600 hover:border-brand-500 px-2.5 py-1 text-[11px] font-medium text-gray-200 transition"
          >
            {p.name}
          </button>
        ))}
      </div>

      {/* Ekran Görünümü ve Sürükle-Bırak */}
      <div ref={frame} className="relative aspect-video overflow-hidden rounded-xl border border-gray-700 bg-[radial-gradient(circle_at_30%_20%,#26262b,#0b0b0d_70%)] shadow-inner">
        <div className="pointer-events-none absolute left-4 top-4 text-[11px] font-semibold uppercase tracking-wider text-gray-500">Oyun / Video Ekranı</div>
        {pieces.map((piece) => (
          <div
            key={piece.id}
            onPointerDown={(event) => startDrag(piece.id, event)}
            style={{ left: `${piece.x}%`, top: `${piece.y}%` }}
            role="button"
            aria-label={`${piece.label} katmanı`}
            className="absolute cursor-grab touch-none active:cursor-grabbing group"
          >
            <div className="absolute -top-5 left-0 rounded bg-black/80 px-1.5 py-0.5 text-[9px] font-mono text-brand-300 pointer-events-none whitespace-nowrap border border-brand-500/30 shadow">
              {piece.label}: %{piece.x}, %{piece.y}
            </div>
            {piece.node}
          </div>
        ))}
      </div>

      <p className="mt-2 text-[11px] text-gray-400">
        Kutuları ekranda doğrudan sürükleyebilir veya aşağıdaki hassas koordinat kaydırıcılarını kullanabilirsiniz. Basılı tuşlar yüksek kontrastlı beyaz renkte yanar.
      </p>

      {/* Hassas Konum Ayarları (Klavye, Fare, Gamepad) */}
      <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3">
        {POSITIONS.map(({ id, title, x: baseX, y: baseY, spots }) => {
          const [kx, ky] = [`overlay${id}X`, `overlay${id}Y`];
          return (
            <div key={id} className="rounded-xl border border-gray-800 bg-gray-950/70 p-3 shadow">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">{title}</span>
                <span className="text-[11px] font-mono text-brand-400">%{opt[kx] ?? baseX}, %{opt[ky] ?? baseY}</span>
              </div>
              <div className="space-y-2 text-xs">
                {[['Yatay (X)', kx, baseX], ['Dikey (Y)', ky, baseY]].map(([label, key, base]) => (
                  <div key={key}>
                    <div className="flex justify-between text-gray-400 text-[10px] mb-1">
                      <span>{label}</span>
                      <span>%{opt[key] ?? base}</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="95"
                      value={opt[key] ?? base}
                      onChange={(e) => setOpt({ [key]: Number(e.target.value) })}
                      className="w-full accent-brand-500 h-1.5 bg-gray-800 rounded-lg"
                    />
                  </div>
                ))}
                <div className="flex gap-1 pt-1">
                  {spots.map(([label, x, y]) => (
                    <button key={label} type="button" onClick={() => setOpt({ [kx]: x, [ky]: y })} className="flex-1 rounded bg-gray-800 py-1 text-[10px] text-gray-300 hover:bg-gray-700">{label}</button>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function OverlaysPanel({ opt, setOpt }) {
  const [liveOverlayActive, setLiveOverlayActive] = useState(false);

  const toggleLiveOverlay = async () => {
    try {
      const nextState = !liveOverlayActive;
      const res = await fetch('/api/overlay/live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: nextState })
      }).then((r) => r.json()).catch(() => null);
      if (res && res.success !== undefined) {
        setLiveOverlayActive(res.active);
      } else {
        setLiveOverlayActive(nextState);
      }
    } catch {
      setLiveOverlayActive(false);
    }
  };

  return (
    <>
      <PageTitle
        title="Video ve canlı katmanlar"
        text="NohBoard klavye katmanı ve Logitech PRO X2 Superstrike fare katmanı. Basılı tuşlar yüksek kontrastlı beyaz renkte yanar."
      />
      <OverlayPreview opt={opt} setOpt={setOpt} />
      <Row title="Video katmanları" text="Klavye, fare ve kontrolcü katmanını video kaydına ekler.">
        <Toggle checked={opt.overlayInputs} onChange={(overlayInputs) => setOpt({ overlayInputs })} />
      </Row>
      <Row title="Canlı katman" text="Oyun oynarken veya masaüstündeyken klavye ve fareyi ekranda şeffaf katmanda canlı gösterir.">
        <button
          type="button"
          onClick={toggleLiveOverlay}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition shadow-lg ${
            liveOverlayActive
              ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-900/30'
              : 'bg-brand-600 hover:bg-brand-500 text-on-brand shadow-brand-900/30'
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${liveOverlayActive ? 'bg-white animate-pulse' : 'bg-emerald-400'}`} />
          {liveOverlayActive ? 'Canlı katmanı kapat' : 'Canlı katmanı başlat'}
        </button>
      </Row>
      <Row title="Fare Tasarımı" text="Espor odaklı farenin katman stili.">
        <Choice
          value={opt.mouseOverlayModel || 'x2_superstrike'}
          onChange={(mouseOverlayModel) => setOpt({ mouseOverlayModel })}
          options={[
            { value: 'x2_superstrike', label: 'Logitech PRO X2 Superstrike (Varsayılan)' },
            { value: 'classic', label: 'Klasik NohBoard Fare' }
          ]}
        />
      </Row>
      <Row title="Klavye" text="NohBoard stili klavye tuşları (1-5, Tab-R, Caps-F, Shift, Ctrl, Space).">
        <div className="flex flex-col gap-2 items-end">
          <Toggle checked={opt.overlayKeyboard !== false} onChange={(overlayKeyboard) => setOpt({ overlayKeyboard })} />
          <div className="flex items-center gap-2 text-[10px] text-gray-400">
            X: <input type="range" min="0" max="100" value={opt.overlayKeyX ?? 4} onChange={(e) => setOpt({ overlayKeyX: Number(e.target.value) })} className="w-16 accent-brand-500 h-1 bg-gray-800" />
            Y: <input type="range" min="0" max="100" value={opt.overlayKeyY ?? 70} onChange={(e) => setOpt({ overlayKeyY: Number(e.target.value) })} className="w-16 accent-brand-500 h-1 bg-gray-800" />
          </div>
        </div>
      </Row>
      <Row title="Fare" text="Logitech PRO X2 Superstrike: Sol, sağ, tekerlek ve yan tuşlar.">
        <div className="flex flex-col gap-2 items-end">
          <Toggle checked={opt.overlayMouse !== false} onChange={(overlayMouse) => setOpt({ overlayMouse })} />
          <div className="flex items-center gap-2 text-[10px] text-gray-400">
            X: <input type="range" min="0" max="100" value={opt.overlayMouseX ?? 26} onChange={(e) => setOpt({ overlayMouseX: Number(e.target.value) })} className="w-16 accent-brand-500 h-1 bg-gray-800" />
            Y: <input type="range" min="0" max="100" value={opt.overlayMouseY ?? 66} onChange={(e) => setOpt({ overlayMouseY: Number(e.target.value) })} className="w-16 accent-brand-500 h-1 bg-gray-800" />
          </div>
        </div>
      </Row>
      <Row title="Kontrolcü" text="İlk kontrolcünün tuşları ve sol çubuğu.">
        <div className="flex flex-col gap-2 items-end">
          <Toggle checked={opt.overlayPad !== false} onChange={(overlayPad) => setOpt({ overlayPad })} />
          <div className="flex items-center gap-2 text-[10px] text-gray-400">
            X: <input type="range" min="0" max="100" value={opt.overlayPadX ?? 74} onChange={(e) => setOpt({ overlayPadX: Number(e.target.value) })} className="w-16 accent-brand-500 h-1 bg-gray-800" />
            Y: <input type="range" min="0" max="100" value={opt.overlayPadY ?? 64} onChange={(e) => setOpt({ overlayPadY: Number(e.target.value) })} className="w-16 accent-brand-500 h-1 bg-gray-800" />
          </div>
        </div>
      </Row>
      <Row title="İmza filigranı" text="Kaydedilen videonun bir köşesine AxT yazar.">
        <Toggle checked={opt.watermark} onChange={(watermark) => setOpt({ watermark })} />
      </Row>
      <Row title="Filigran konumu">
        <Choice value={opt.watermarkPosition} onChange={(watermarkPosition) => setOpt({ watermarkPosition })} options={[{ value: 'top-left', label: 'Sol üst' }, { value: 'top-right', label: 'Sağ üst' }, { value: 'bottom-left', label: 'Sol alt' }, { value: 'bottom-right', label: 'Sağ alt' }]} />
      </Row>
    </>
  );
}
