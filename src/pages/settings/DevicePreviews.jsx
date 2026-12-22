// Klavye, fare ve kontrolcü katmanlarının ayarlardaki ön izlemesi.
import React, { useEffect, useState } from 'react';

function KeyCap({ children, hot, width }) {
  const styleWidth = width || (children === 'Space' ? 74 : children === 'Shift' ? 36 : children === 'Ctrl' ? 30 : children === 'Caps' || children === 'Tab' ? 26 : 22);
  return (
    <div
      className={`flex items-center justify-center text-[9px] font-bold select-none transition-all shadow-sm ${
        hot
          ? 'border border-white bg-white text-zinc-950 font-black shadow-white/40 scale-95'
          : 'border border-zinc-700/80 bg-gray-900 text-zinc-200'
      }`}
      style={{ width: styleWidth, height: 20, borderRadius: 3 }}
    >
      {children}
    </div>
  );
}

export function KeyboardPreview() {
  const [activeKeys, setActiveKeys] = useState(() => new Set(['W', 'Space']));

  useEffect(() => {
    const onDown = (e) => {
      const k = e.key.toUpperCase();
      const code = e.code;
      setActiveKeys((prev) => {
        const next = new Set(prev);
        if (code === 'Space') next.add('Space');
        else if (code.startsWith('Shift')) next.add('Shift');
        else if (code.startsWith('Control')) next.add('Ctrl');
        else if (code === 'Tab') next.add('Tab');
        else if (code === 'CapsLock') next.add('Caps');
        else next.add(k);
        return next;
      });
    };
    const onUp = (e) => {
      const k = e.key.toUpperCase();
      const code = e.code;
      setActiveKeys((prev) => {
        const next = new Set(prev);
        if (code === 'Space') next.delete('Space');
        else if (code.startsWith('Shift')) next.delete('Shift');
        else if (code.startsWith('Control')) next.delete('Ctrl');
        else if (code === 'Tab') next.delete('Tab');
        else if (code === 'CapsLock') next.delete('Caps');
        else next.delete(k);
        return next;
      });
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  const isHot = (k) => activeKeys.has(k);

  return (
    <div className="flex flex-col gap-1 rounded-lg border border-zinc-800/90 bg-black/60 p-1.5 backdrop-blur-sm shadow-xl">
      <div className="flex gap-1 justify-between">
        {['1', '2', '3', '4', '5'].map((key) => (
          <KeyCap key={key} hot={isHot(key)}>{key}</KeyCap>
        ))}
      </div>
      <div className="flex gap-1 justify-between">
        <KeyCap hot={isHot('Tab')}>Tab</KeyCap>
        {['Q', 'W', 'E', 'R'].map((key) => (
          <KeyCap key={key} hot={isHot(key)}>{key}</KeyCap>
        ))}
      </div>
      <div className="flex gap-1 justify-between">
        <KeyCap hot={isHot('Caps')}>Caps</KeyCap>
        {['A', 'S', 'D', 'F'].map((key) => (
          <KeyCap key={key} hot={isHot(key)}>{key}</KeyCap>
        ))}
      </div>
      <div className="flex gap-1 justify-between">
        <KeyCap hot={isHot('Shift')}>Shift</KeyCap>
        <KeyCap hot={isHot('Ctrl')}>Ctrl</KeyCap>
        <KeyCap hot={isHot('Space')}>Space</KeyCap>
      </div>
    </div>
  );
}

export function MousePreview({ model = 'x2_superstrike' }) {
  const [clicked, setClicked] = useState({ left: false, right: false, mid: false, m4: false, m5: false });

  const isLmb = clicked.left;
  const isRmb = clicked.right;
  const isMmb = clicked.mid;
  const isM4 = clicked.m4;
  const isM5 = clicked.m5;

  const handleMouseDown = (e) => {
    e.preventDefault();
    if (e.button === 0) setClicked((p) => ({ ...p, left: true }));
    else if (e.button === 2) setClicked((p) => ({ ...p, right: true }));
    else if (e.button === 1) setClicked((p) => ({ ...p, mid: true }));
  };

  const handleMouseUp = (e) => {
    if (e.button === 0) setClicked((p) => ({ ...p, left: false }));
    else if (e.button === 2) setClicked((p) => ({ ...p, right: false }));
    else if (e.button === 1) setClicked((p) => ({ ...p, mid: false }));
  };

  if (model === 'classic') {
    // Klasik NohBoard faresi: düz gövde, sol/sağ tuş ve tekerlek (kaplamadaki çizimle aynı).
    const key = (on) => ({ fill: on ? '#ffffff' : '#222228', stroke: on ? '#ffffff' : '#383842' });
    return (
      <div
        className="rounded-xl border border-zinc-800/80 bg-black/50 p-1 backdrop-blur-sm shadow-xl select-none"
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onContextMenu={(e) => e.preventDefault()}
      >
        <svg viewBox="0 0 100 172" width="64" height="114" aria-hidden="true">
          <rect x="16" y="8" width="68" height="156" rx="30" fill="#16161a" stroke="#32323c" strokeWidth="1.6" />
          <rect x="20" y="12" width="28" height="58" rx="6" strokeWidth="1.2" {...key(isLmb)} />
          <rect x="52" y="12" width="28" height="58" rx="6" strokeWidth="1.2" {...key(isRmb)} />
          <rect x="44" y="22" width="12" height="26" rx="5" strokeWidth="1.2" {...key(isMmb)} />
          <text x="34" y="44" fill={isLmb ? '#09090b' : '#a1a1aa'} fontSize="9" fontWeight="bold" textAnchor="middle">L</text>
          <text x="66" y="44" fill={isRmb ? '#09090b' : '#a1a1aa'} fontSize="9" fontWeight="bold" textAnchor="middle">R</text>
        </svg>
      </div>
    );
  }

  const shellPath = 'M 50,6 C 66,10 77,19 82,42 C 85,60 81,80 80,95 C 79,112 83,130 81,142 C 77,156 66,164 50,165 C 34,164 23,156 19,142 C 17,130 21,112 20,95 C 19,80 15,60 18,42 C 23,19 34,10 50,6 Z';

  return (
    <div
      className="rounded-xl border border-zinc-800/80 bg-black/50 p-1 backdrop-blur-sm shadow-xl select-none"
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg viewBox="0 0 100 172" width="64" height="114" aria-hidden="true" className="drop-shadow-md">
        {/* Outer Mouse Shell: Logitech PRO X2 Superstrike */}
        <path d={shellPath} fill="#16161a" stroke="#32323c" strokeWidth="1.6" />

        {/* Left Clicker (LMB) */}
        <path
          d="M 47,10 L 25,16 C 22,23 20,38 21,56 L 47,56 Z"
          fill={isLmb ? '#ffffff' : '#222228'}
          stroke={isLmb ? '#ffffff' : '#383842'}
          strokeWidth="1.2"
          className="cursor-pointer transition-colors"
          onClick={() => setClicked((p) => ({ ...p, left: !p.left }))}
        />
        <text
          x="34"
          y="38"
          fill={isLmb ? '#09090b' : '#a1a1aa'}
          fontSize="9"
          fontWeight="bold"
          textAnchor="middle"
          pointerEvents="none"
        >
          L
        </text>

        {/* Right Clicker (RMB) */}
        <path
          d="M 53,10 L 75,16 C 78,23 80,38 79,56 L 53,56 Z"
          fill={isRmb ? '#ffffff' : '#222228'}
          stroke={isRmb ? '#ffffff' : '#383842'}
          strokeWidth="1.2"
          className="cursor-pointer transition-colors"
          onClick={() => setClicked((p) => ({ ...p, right: !p.right }))}
        />
        <text
          x="66"
          y="38"
          fill={isRmb ? '#09090b' : '#a1a1aa'}
          fontSize="9"
          fontWeight="bold"
          textAnchor="middle"
          pointerEvents="none"
        >
          R
        </text>

        {/* Center Scroll Wheel (MMB) */}
        <rect
          x="46"
          y="18"
          width="8"
          height="28"
          rx="4"
          fill={isMmb ? '#ffffff' : '#2e2e38'}
          stroke={isMmb ? '#ffffff' : '#454554'}
          strokeWidth="1.2"
          className="cursor-pointer transition-colors"
          onClick={() => setClicked((p) => ({ ...p, mid: !p.mid }))}
        />
        {!isMmb && (
          <>
            <line x1="47" y1="24" x2="53" y2="24" stroke="#1c1c22" strokeWidth="1" />
            <line x1="47" y1="30" x2="53" y2="30" stroke="#1c1c22" strokeWidth="1" />
            <line x1="47" y1="36" x2="53" y2="36" stroke="#1c1c22" strokeWidth="1" />
          </>
        )}

        {/* Dual Thumb Side Buttons */}
        <rect
          x="12"
          y="64"
          width="6"
          height="18"
          rx="2"
          fill={isM5 ? '#ffffff' : '#26262e'}
          stroke={isM5 ? '#ffffff' : '#3f3f4c'}
          strokeWidth="1"
          className="cursor-pointer transition-colors"
          onClick={() => setClicked((p) => ({ ...p, m5: !p.m5 }))}
        />
        <rect
          x="13"
          y="86"
          width="6"
          height="18"
          rx="2"
          fill={isM4 ? '#ffffff' : '#26262e'}
          stroke={isM4 ? '#ffffff' : '#3f3f4c'}
          strokeWidth="1"
          className="cursor-pointer transition-colors"
          onClick={() => setClicked((p) => ({ ...p, m4: !p.m4 }))}
        />

        {/* Logitech PRO X2 Superstrike Palm Badge */}
        <text
          x="50"
          y="114"
          fill="#a1a1aa"
          fontSize="10"
          fontWeight="900"
          letterSpacing="1"
          textAnchor="middle"
          pointerEvents="none"
        >
          X2
        </text>
        <text
          x="50"
          y="126"
          fill="#52525b"
          fontSize="5.5"
          fontWeight="bold"
          letterSpacing="1"
          textAnchor="middle"
          pointerEvents="none"
        >
          SUPERSTRIKE
        </text>
        <circle cx="50" cy="140" r="2" fill="#2d2d38" pointerEvents="none" />
      </svg>
    </div>
  );
}

export function PadPreview() {
  const [pad, setPad] = useState({
    connected: false,
    id: '',
    a: false,
    b: false,
    x: false,
    y: false,
    lb: false,
    rb: false,
    lt: false,
    rt: false,
    dpadUp: false,
    dpadDown: false,
    dpadLeft: false,
    dpadRight: false,
    ls: false,
    rs: false,
    back: false,
    start: false,
    lx: 0,
    ly: 0,
    rx: 0,
    ry: 0
  });

  const [clicked, setClicked] = useState({});

  useEffect(() => {
    let frameId;
    const poll = () => {
      const gps = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = gps[0] || gps[1] || gps[2] || gps[3];
      if (gp) {
        setPad({
          connected: true,
          id: gp.id,
          a: gp.buttons[0]?.pressed || false,
          b: gp.buttons[1]?.pressed || false,
          x: gp.buttons[2]?.pressed || false,
          y: gp.buttons[3]?.pressed || false,
          lb: gp.buttons[4]?.pressed || false,
          rb: gp.buttons[5]?.pressed || false,
          lt: (gp.buttons[6]?.value || 0) > 0.2,
          rt: (gp.buttons[7]?.value || 0) > 0.2,
          back: gp.buttons[8]?.pressed || false,
          start: gp.buttons[9]?.pressed || false,
          ls: gp.buttons[10]?.pressed || false,
          rs: gp.buttons[11]?.pressed || false,
          dpadUp: gp.buttons[12]?.pressed || false,
          dpadDown: gp.buttons[13]?.pressed || false,
          dpadLeft: gp.buttons[14]?.pressed || false,
          dpadRight: gp.buttons[15]?.pressed || false,
          lx: Math.abs(gp.axes[0] || 0) > 0.15 ? gp.axes[0] : 0,
          ly: Math.abs(gp.axes[1] || 0) > 0.15 ? gp.axes[1] : 0,
          rx: Math.abs(gp.axes[2] || 0) > 0.15 ? gp.axes[2] : 0,
          ry: Math.abs(gp.axes[3] || 0) > 0.15 ? gp.axes[3] : 0
        });
      }
      frameId = requestAnimationFrame(poll);
    };
    frameId = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(frameId);
  }, []);

  const isA = pad.a || clicked.a;
  const isB = pad.b || clicked.b;
  const isX = pad.x || clicked.x;
  const isY = pad.y || clicked.y;
  const isLB = pad.lb || clicked.lb;
  const isRB = pad.rb || clicked.rb;
  const isLT = pad.lt || clicked.lt;
  const isRT = pad.rt || clicked.rt;
  const isUp = pad.dpadUp || clicked.up;
  const isDown = pad.dpadDown || clicked.down;
  const isLeft = pad.dpadLeft || clicked.left;
  const isRight = pad.dpadRight || clicked.right;
  const isLS = pad.ls || clicked.ls;
  const isRS = pad.rs || clicked.rs;

  const toggle = (k) => setClicked((prev) => ({ ...prev, [k]: !prev[k] }));

  // Xbox controller chassis path
  const chassisPath = 'M 32,20 C 50,18 64,24 80,26 C 96,24 110,18 128,20 C 146,22 156,38 156,60 C 156,80 142,102 130,104 C 118,106 110,90 104,80 C 96,77 88,76 80,76 C 72,76 64,77 56,80 C 50,90 42,106 30,104 C 18,102 4,80 4,60 C 4,38 14,22 32,20 Z';

  return (
    <div className="rounded-xl border border-zinc-800/80 bg-black/60 p-1.5 backdrop-blur-sm shadow-xl select-none">
      <div className="relative">
        <svg viewBox="0 0 160 108" width="138" height="94" aria-hidden="true" className="drop-shadow-md">
          {/* Main Controller Chassis */}
          <path d={chassisPath} fill="#141418" stroke="#32323c" strokeWidth="1.8" />

          {/* Triggers LT & RT */}
          <rect
            x="24"
            y="7"
            width="24"
            height="9"
            rx="3"
            fill={isLT ? '#ffffff' : '#27272e'}
            stroke={isLT ? '#ffffff' : '#3f3f4c'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('lt')}
          />
          <text x="36" y="14" fill={isLT ? '#000' : '#888'} fontSize="6" fontWeight="bold" textAnchor="middle" pointerEvents="none">LT</text>

          <rect
            x="112"
            y="7"
            width="24"
            height="9"
            rx="3"
            fill={isRT ? '#ffffff' : '#27272e'}
            stroke={isRT ? '#ffffff' : '#3f3f4c'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('rt')}
          />
          <text x="124" y="14" fill={isRT ? '#000' : '#888'} fontSize="6" fontWeight="bold" textAnchor="middle" pointerEvents="none">RT</text>

          {/* Bumpers LB & RB */}
          <rect
            x="20"
            y="17"
            width="32"
            height="9"
            rx="3"
            fill={isLB ? '#ffffff' : '#222228'}
            stroke={isLB ? '#ffffff' : '#383844'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('lb')}
          />
          <text x="36" y="24" fill={isLB ? '#000' : '#aaa'} fontSize="6.5" fontWeight="bold" textAnchor="middle" pointerEvents="none">LB</text>

          <rect
            x="108"
            y="17"
            width="32"
            height="9"
            rx="3"
            fill={isRB ? '#ffffff' : '#222228'}
            stroke={isRB ? '#ffffff' : '#383844'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('rb')}
          />
          <text x="124" y="24" fill={isRB ? '#000' : '#aaa'} fontSize="6.5" fontWeight="bold" textAnchor="middle" pointerEvents="none">RB</text>

          {/* Left Analog Stick (LS) */}
          <circle cx="38" cy="46" r="14" fill="#1e1e24" stroke="#363640" strokeWidth="1.2" />
          <circle
            cx={38 + pad.lx * 6}
            cy={46 + pad.ly * 6}
            r="8"
            fill={isLS ? '#ffffff' : '#3c3c46'}
            stroke={isLS ? '#ffffff' : '#525260'}
            strokeWidth="1.2"
            className="cursor-pointer transition-transform"
            onClick={() => toggle('ls')}
          />

          {/* Right Analog Stick (RS) */}
          <circle cx="98" cy="68" r="14" fill="#1e1e24" stroke="#363640" strokeWidth="1.2" />
          <circle
            cx={98 + pad.rx * 6}
            cy={68 + pad.ry * 6}
            r="8"
            fill={isRS ? '#ffffff' : '#3c3c46'}
            stroke={isRS ? '#ffffff' : '#525260'}
            strokeWidth="1.2"
            className="cursor-pointer transition-transform"
            onClick={() => toggle('rs')}
          />

          {/* D-Pad Cross */}
          <g className="cursor-pointer">
            <rect x="52" y="62" width="8" height="8" rx="1.5" fill={isUp ? '#ffffff' : '#22222a'} stroke={isUp ? '#ffffff' : '#383844'} strokeWidth="1" onClick={() => toggle('up')} />
            <rect x="52" y="78" width="8" height="8" rx="1.5" fill={isDown ? '#ffffff' : '#22222a'} stroke={isDown ? '#ffffff' : '#383844'} strokeWidth="1" onClick={() => toggle('down')} />
            <rect x="44" y="70" width="8" height="8" rx="1.5" fill={isLeft ? '#ffffff' : '#22222a'} stroke={isLeft ? '#ffffff' : '#383844'} strokeWidth="1" onClick={() => toggle('left')} />
            <rect x="60" y="70" width="8" height="8" rx="1.5" fill={isRight ? '#ffffff' : '#22222a'} stroke={isRight ? '#ffffff' : '#383844'} strokeWidth="1" onClick={() => toggle('right')} />
            <rect x="52" y="70" width="8" height="8" fill="#1e1e24" />
          </g>

          {/* Center Xbox Guide Button */}
          <circle cx="80" cy="38" r="8" fill="#202028" stroke="#42424e" strokeWidth="1.2" />
          <text x="80" y="41" fill="#fff" fontSize="7" fontWeight="bold" textAnchor="middle" pointerEvents="none">X</text>

          {/* View and Menu pills */}
          <rect x="66" y="42" width="6" height="4" rx="1.5" fill="#2a2a34" />
          <rect x="88" y="42" width="6" height="4" rx="1.5" fill="#2a2a34" />

          {/* ABXY Colored Face Buttons */}
          {/* Y (Yellow) */}
          <circle
            cx="126"
            cy="36"
            r="6"
            fill={isY ? '#ffffff' : '#eab308'}
            stroke={isY ? '#ffffff' : '#ca8a04'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('y')}
          />
          <text x="126" y="38.5" fill={isY ? '#000' : '#111'} fontSize="6.5" fontWeight="900" textAnchor="middle" pointerEvents="none">Y</text>

          {/* X (Blue) */}
          <circle
            cx="114"
            cy="48"
            r="6"
            fill={isX ? '#ffffff' : '#3b82f6'}
            stroke={isX ? '#ffffff' : '#2563eb'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('x')}
          />
          <text x="114" y="50.5" fill={isX ? '#000' : '#111'} fontSize="6.5" fontWeight="900" textAnchor="middle" pointerEvents="none">X</text>

          {/* B (Red) */}
          <circle
            cx="138"
            cy="48"
            r="6"
            fill={isB ? '#ffffff' : '#ef4444'}
            stroke={isB ? '#ffffff' : '#dc2626'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('b')}
          />
          <text x="138" y="50.5" fill={isB ? '#000' : '#111'} fontSize="6.5" fontWeight="900" textAnchor="middle" pointerEvents="none">B</text>

          {/* A (Green) */}
          <circle
            cx="126"
            cy="60"
            r="6"
            fill={isA ? '#ffffff' : '#22c55e'}
            stroke={isA ? '#ffffff' : '#16a34a'}
            strokeWidth="1.2"
            className="cursor-pointer transition-colors"
            onClick={() => toggle('a')}
          />
          <text x="126" y="62.5" fill={isA ? '#000' : '#111'} fontSize="6.5" fontWeight="900" textAnchor="middle" pointerEvents="none">A</text>
        </svg>

        {pad.connected && (
          <div className="absolute top-1 right-1 flex items-center gap-1 rounded-full bg-emerald-950/80 border border-emerald-500/40 px-1.5 py-0.5 text-[8px] font-bold text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Gamepad Aktif
          </div>
        )}
      </div>
    </div>
  );
}
