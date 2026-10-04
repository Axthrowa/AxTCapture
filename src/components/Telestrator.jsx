import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Circle, Eye, EyeOff, Minus, PenTool, RotateCcw, Trash2 } from "lucide-react";

export default function Telestrator({ videoRef }) {
  const canvasRef = useRef(null);
  const [tool, setTool] = useState("arrow");
  const [color, setColor] = useState("#facc15");
  const [elements, setElements] = useState([]);
  const [current, setCurrent] = useState(null);
  const [visible, setVisible] = useState(true);
  const start = useRef(null);

  const redraw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!visible) return;
    for (const el of [...elements, current].filter(Boolean)) drawItem(ctx, el);
  };

  useEffect(() => {
    const fit = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas) return;
      const rect = video.getBoundingClientRect();
      canvas.width = rect.width;
      canvas.height = rect.height;
      redraw();
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [videoRef, elements, current, visible]);

  const point = (event) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  return (
    <div className="absolute inset-0 z-10">
      <canvas
        ref={canvasRef}
        className={`w-full h-full ${visible ? "cursor-crosshair" : "pointer-events-none"}`}
        onMouseDown={(event) => {
          const p = point(event);
          start.current = p;
          setCurrent(tool === "pen" ? { tool, color, points: [p] } : { tool, color, x1: p.x, y1: p.y, x2: p.x, y2: p.y });
        }}
        onMouseMove={(event) => {
          if (!start.current) return;
          const p = point(event);
          setCurrent((prev) => tool === "pen"
            ? { ...prev, points: [...(prev?.points || []), p] }
            : { ...prev, x2: p.x, y2: p.y });
        }}
        onMouseUp={() => {
          if (current) setElements((prev) => [...prev, current]);
          setCurrent(null);
          start.current = null;
        }}
      />
      <div className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-2xl border border-white/10 bg-slate-950/90 px-2 py-1.5">
        {[
          ["arrow", ArrowUpRight],
          ["circle", Circle],
          ["pen", PenTool],
          ["line", Minus],
        ].map(([id, Icon]) => (
          <button key={id} onClick={() => setTool(id)} className={`p-1.5 rounded-lg ${tool === id ? "bg-indigo-600 text-white" : "text-slate-400"}`}>
            <Icon size={16} />
          </button>
        ))}
        {["#facc15", "#ef4444", "#22d3ee", "#34d399", "#ffffff"].map((hex) => (
          <button key={hex} onClick={() => setColor(hex)} className="w-4 h-4 rounded-full" style={{ background: hex, outline: color === hex ? "2px solid white" : "none" }} />
        ))}
        <button onClick={() => setElements((prev) => prev.slice(0, -1))} className="p-1.5 text-slate-400"><RotateCcw size={16} /></button>
        <button onClick={() => setElements([])} className="p-1.5 text-slate-400"><Trash2 size={16} /></button>
        <button onClick={() => setVisible((v) => !v)} className="p-1.5 text-slate-300">{visible ? <Eye size={16} /> : <EyeOff size={16} />}</button>
      </div>
    </div>
  );
}

function drawItem(ctx, el) {
  ctx.strokeStyle = el.color;
  ctx.fillStyle = el.color;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  if (el.tool === "pen" && el.points?.length > 1) {
    ctx.beginPath();
    ctx.moveTo(el.points[0].x, el.points[0].y);
    el.points.slice(1).forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.stroke();
  } else if (el.tool === "circle") {
    const radius = Math.hypot(el.x2 - el.x1, el.y2 - el.y1);
    ctx.beginPath();
    ctx.arc(el.x1, el.y1, radius, 0, Math.PI * 2);
    ctx.stroke();
  } else if (el.x1 != null) {
    ctx.beginPath();
    ctx.moveTo(el.x1, el.y1);
    ctx.lineTo(el.x2, el.y2);
    ctx.stroke();
    if (el.tool === "arrow") {
      const angle = Math.atan2(el.y2 - el.y1, el.x2 - el.x1);
      ctx.beginPath();
      ctx.moveTo(el.x2, el.y2);
      ctx.lineTo(el.x2 - 16 * Math.cos(angle - Math.PI / 6), el.y2 - 16 * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(el.x2 - 16 * Math.cos(angle + Math.PI / 6), el.y2 - 16 * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    }
  }
}
