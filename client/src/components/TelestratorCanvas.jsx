import React, { useRef, useState, useEffect } from 'react';
import { 
  PenTool, 
  ArrowUpRight, 
  Circle, 
  Minus, 
  Square,
  Type,
  SunMedium,
  Hash,
  RotateCcw, 
  Trash2, 
  Eye, 
  EyeOff 
} from 'lucide-react';

export default function TelestratorCanvas({ videoRef, isPaused }) {
  const canvasRef = useRef(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [tool, setTool] = useState('arrow');
  const [label, setLabel] = useState('Buradan');
  const [marker, setMarker] = useState(1);
  const [color, setColor] = useState('#facc15'); // Neon yellow default
  const [lineWidth, setLineWidth] = useState(3);
  const [elements, setElements] = useState([]);
  const [currentStart, setCurrentStart] = useState(null);
  const [currentElement, setCurrentElement] = useState(null);
  const [visible, setVisible] = useState(true);

  // Sync canvas size with video bounding box
  useEffect(() => {
    const handleResize = () => {
      if (videoRef.current && canvasRef.current) {
        const rect = videoRef.current.getBoundingClientRect();
        canvasRef.current.width = rect.width;
        canvasRef.current.height = rect.height;
        redraw();
      }
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [videoRef.current]);

  const redraw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!visible) return;

    // Draw saved elements
    for (const el of elements) {
      drawItem(ctx, el);
    }
    // Draw current active item
    if (currentElement) {
      drawItem(ctx, currentElement);
    }
  };

  useEffect(() => {
    redraw();
  }, [elements, currentElement, visible]);

  const drawItem = (ctx, el) => {
    ctx.strokeStyle = el.color;
    ctx.fillStyle = el.color;
    ctx.lineWidth = el.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (el.tool === 'pen') {
      if (el.points.length < 2) return;
      ctx.beginPath();
      ctx.moveTo(el.points[0].x, el.points[0].y);
      for (let i = 1; i < el.points.length; i++) {
        ctx.lineTo(el.points[i].x, el.points[i].y);
      }
      ctx.stroke();
    } else if (el.tool === 'arrow') {
      drawArrow(ctx, el.x1, el.y1, el.x2, el.y2, el.width);
    } else if (el.tool === 'circle') {
      const radius = Math.sqrt(Math.pow(el.x2 - el.x1, 2) + Math.pow(el.y2 - el.y1, 2));
      ctx.beginPath();
      ctx.arc(el.x1, el.y1, radius, 0, 2 * Math.PI);
      ctx.stroke();
    } else if (el.tool === 'line' || el.tool === 'dashed') {
      ctx.beginPath();
      ctx.setLineDash(el.tool === 'dashed' ? [8, 6] : []);
      ctx.moveTo(el.x1, el.y1);
      ctx.lineTo(el.x2, el.y2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (el.tool === 'rect') {
      ctx.strokeRect(el.x1, el.y1, el.x2 - el.x1, el.y2 - el.y1);
    } else if (el.tool === 'spotlight') {
      const radius = Math.sqrt(Math.pow(el.x2 - el.x1, 2) + Math.pow(el.y2 - el.y1, 2));
      ctx.globalAlpha = 0.28;
      ctx.beginPath();
      ctx.arc(el.x1, el.y1, radius, 0, 2 * Math.PI);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
    } else if (el.tool === 'text') {
      ctx.font = `700 ${16 + el.width * 2}px sans-serif`;
      ctx.fillText(el.text || '', el.x1, el.y1);
    } else if (el.tool === 'number') {
      ctx.beginPath();
      ctx.arc(el.x1, el.y1, 14, 0, 2 * Math.PI);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(el.marker || 1), el.x1, el.y1);
    }
  };

  const drawArrow = (ctx, fromx, fromy, tox, toy, width) => {
    const headlen = 16 + width * 2;
    const angle = Math.atan2(toy - fromy, tox - fromx);

    ctx.beginPath();
    ctx.moveTo(fromx, fromy);
    ctx.lineTo(tox, toy);
    ctx.stroke();

    // Arrowhead
    ctx.beginPath();
    ctx.moveTo(tox, toy);
    ctx.lineTo(tox - headlen * Math.cos(angle - Math.PI / 6), toy - headlen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(tox - headlen * Math.cos(angle + Math.PI / 6), toy - headlen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
  };

  const getCanvasCoords = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  };

  const handleMouseDown = (e) => {
    const { x, y } = getCanvasCoords(e);
    setIsDrawing(true);
    setCurrentStart({ x, y });

    if (tool === 'pen') {
      setCurrentElement({ tool: 'pen', points: [{ x, y }], color, width: lineWidth });
    } else if (tool === 'text') {
      setElements(prev => [...prev, { tool: 'text', x1: x, y1: y, text: label || 'Not', color, width: lineWidth }]);
      setIsDrawing(false);
    } else if (tool === 'number') {
      setElements(prev => [...prev, { tool: 'number', x1: x, y1: y, marker, color, width: lineWidth }]);
      setMarker((value) => (value % 9) + 1);
      setIsDrawing(false);
    }
  };

  const handleMouseMove = (e) => {
    if (!isDrawing || tool === 'text' || tool === 'number') return;
    const { x, y } = getCanvasCoords(e);

    if (tool === 'pen') {
      setCurrentElement(prev => ({
        ...prev,
        points: [...(prev?.points || []), { x, y }]
      }));
    } else {
      setCurrentElement({
        tool,
        x1: currentStart.x,
        y1: currentStart.y,
        x2: x,
        y2: y,
        color,
        width: lineWidth
      });
    }
  };

  const handleMouseUp = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    if (currentElement) {
      setElements(prev => [...prev, currentElement]);
      setCurrentElement(null);
    }
  };

  const handleUndo = () => {
    setElements(prev => prev.slice(0, -1));
  };

  const handleClear = () => {
    setElements([]);
  };

  return (
    <div className="absolute inset-0 pointer-events-none z-20">
      {/* Interactive Drawing Canvas */}
      <canvas
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        className={`w-full h-full ${visible ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'}`}
      />

      {/* Floating Tactical Drawing Toolbar */}
      <div className="absolute top-4 left-1/2 -translate-x-1/2 pointer-events-auto flex items-center space-x-2 bg-slate-900/90 backdrop-blur-md border border-slate-700/80 px-3.5 py-2 rounded-2xl shadow-2xl z-30">
        {/* Tool Buttons */}
        <div className="flex items-center space-x-1 border-r border-slate-700/80 pr-2.5">
          <button
            onClick={() => setTool('arrow')}
            className={`p-1.5 rounded-lg transition-colors ${tool === 'arrow' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
            title="Taktik Ok (Rotasyon & Açı)"
          >
            <ArrowUpRight className="w-4 h-4" />
          </button>
          <button
            onClick={() => setTool('circle')}
            className={`p-1.5 rounded-lg transition-colors ${tool === 'circle' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
            title="Hedef Daire (Crosshair / Pozisyon)"
          >
            <Circle className="w-4 h-4" />
          </button>
          <button
            onClick={() => setTool('pen')}
            className={`p-1.5 rounded-lg transition-colors ${tool === 'pen' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
            title="Serbest Kalem"
          >
            <PenTool className="w-4 h-4" />
          </button>
          <button
            onClick={() => setTool('line')}
            className={`p-1.5 rounded-lg transition-colors ${tool === 'line' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
            title="Görüş hattı"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            onClick={() => setTool('dashed')}
            className={`p-1.5 rounded-lg transition-colors ${tool === 'dashed' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
            title="Kesik görüş hattı"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            onClick={() => setTool('rect')}
            className={`p-1.5 rounded-lg transition-colors ${tool === 'rect' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
            title="Alan"
          >
            <Square className="w-4 h-4" />
          </button>
          <button
            onClick={() => setTool('spotlight')}
            className={`p-1.5 rounded-lg transition-colors ${tool === 'spotlight' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
            title="Vurgu"
          >
            <SunMedium className="w-4 h-4" />
          </button>
          <button
            onClick={() => setTool('text')}
            className={`p-1.5 rounded-lg transition-colors ${tool === 'text' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
            title="Yazı"
          >
            <Type className="w-4 h-4" />
          </button>
          <button
            onClick={() => setTool('number')}
            className={`p-1.5 rounded-lg transition-colors ${tool === 'number' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
            title="Numara"
          >
            <Hash className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center space-x-1.5 border-r border-slate-700/80 pr-2.5">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="w-24 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-white"
            placeholder="Yazı"
          />
          <input
            type="range"
            min="2"
            max="8"
            value={lineWidth}
            onChange={(e) => setLineWidth(Number(e.target.value))}
            title="Kalınlık"
          />
        </div>

        {/* Color Palette */}
        <div className="flex items-center space-x-1.5 border-r border-slate-700/80 pr-2.5">
          {[
            { hex: '#facc15', label: 'Neon Sarı' },
            { hex: '#ef4444', label: 'Tehlike Kırmızı' },
            { hex: '#06b6d4', label: 'Siber Cyan' },
            { hex: '#10b981', label: 'Zümrüt Yeşil' },
            { hex: '#ffffff', label: 'Beyaz' }
          ].map(c => (
            <button
              key={c.hex}
              onClick={() => setColor(c.hex)}
              className={`w-4 h-4 rounded-full transition-transform ${color === c.hex ? 'scale-125 ring-2 ring-white ring-offset-1 ring-offset-slate-900' : 'hover:scale-110'}`}
              style={{ backgroundColor: c.hex }}
              title={c.label}
            />
          ))}
        </div>

        {/* Actions (Undo, Clear, Toggle) */}
        <div className="flex items-center space-x-1">
          <button
            onClick={handleUndo}
            disabled={elements.length === 0}
            className="p-1.5 text-slate-400 hover:text-white disabled:opacity-30 rounded-lg hover:bg-slate-800"
            title="Geri Al"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            onClick={handleClear}
            disabled={elements.length === 0}
            className="p-1.5 text-slate-400 hover:text-red-400 disabled:opacity-30 rounded-lg hover:bg-slate-800"
            title="Tümünü Temizle"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => setVisible(!visible)}
            className={`p-1.5 rounded-lg transition-colors ${visible ? 'text-indigo-400' : 'text-slate-500'}`}
            title={visible ? 'Çizimleri Gizle' : 'Çizimleri Göster'}
          >
            {visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
