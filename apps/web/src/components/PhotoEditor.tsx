import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from './ui';

/**
 * Draw on a photo before sending it (like WhatsApp's pencil): pick a colour and a pen size, draw with a finger,
 * Undo or Clear, and turn the photo. "Done" gives back the edited photo as a JPEG file.
 */
const COLORS = ['#ffffff', '#111827', '#ef4444', '#f59e0b', '#facc15', '#22c55e', '#3b82f6', '#a855f7', '#ec4899'];
const SIZES = [
  { label: 'Thin', px: 0.006 },
  { label: 'Medium', px: 0.012 },
  { label: 'Thick', px: 0.024 },
];
/** Longest side of the picture we draw on (it is resized and compressed again before upload). */
const MAX_SIDE = 2048;

interface Stroke {
  color: string;
  /** Width as a share of the picture's longest side, so pens look the same on any photo. */
  width: number;
  points: { x: number; y: number }[];
}

export function PhotoEditor({ src, name, onCancel, onDone }: { src: string; name: string; onCancel: () => void; onDone: (f: File) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const base = useRef<HTMLCanvasElement | null>(null);
  const strokes = useRef<Stroke[]>([]);
  const drawing = useRef<Stroke | null>(null);
  const [color, setColor] = useState(COLORS[2]!);
  const [size, setSize] = useState(1);
  const [count, setCount] = useState(0); // strokes drawn (for Undo / Clear)
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  // The picture is shown as large as fits the space, keeping its shape.
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const [dims, setDims] = useState({ w: 1, h: 1 });
  const fit = Math.min(box.w / dims.w, box.h / dims.h) || 0;

  const redraw = useCallback(() => {
    const c = canvasRef.current;
    const b = base.current;
    if (!c || !b) return;
    if (c.width !== b.width || c.height !== b.height) {
      c.width = b.width;
      c.height = b.height;
      setDims({ w: b.width, h: b.height });
    }
    const ctx = c.getContext('2d')!;
    ctx.drawImage(b, 0, 0);
    const long = Math.max(c.width, c.height);
    for (const s of [...strokes.current, ...(drawing.current ? [drawing.current] : [])]) {
      ctx.strokeStyle = s.color;
      ctx.fillStyle = s.color;
      ctx.lineWidth = Math.max(2, s.width * long);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (s.points.length === 1) {
        ctx.beginPath();
        ctx.arc(s.points[0]!.x, s.points[0]!.y, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      s.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
    }
  }, []);

  // Load the photo into the base layer.
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const b = document.createElement('canvas');
      b.width = Math.max(1, Math.round(img.naturalWidth * scale));
      b.height = Math.max(1, Math.round(img.naturalHeight * scale));
      b.getContext('2d')!.drawImage(img, 0, 0, b.width, b.height);
      base.current = b;
      setReady(true);
      redraw();
    };
    img.src = src;
  }, [src, redraw]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!ready) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = { color, width: SIZES[size]!.px, points: [point(e)] };
    redraw();
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    drawing.current.points.push(point(e));
    redraw();
  };
  const up = () => {
    if (!drawing.current) return;
    strokes.current.push(drawing.current);
    drawing.current = null;
    setCount(strokes.current.length);
    redraw();
  };
  const undo = () => {
    strokes.current.pop();
    setCount(strokes.current.length);
    redraw();
  };
  const clear = () => {
    strokes.current = [];
    setCount(0);
    redraw();
  };
  // Turn a quarter to the right (the drawing so far turns with it).
  const rotate = () => {
    const c = canvasRef.current;
    if (!c || !base.current) return;
    redraw();
    const r = document.createElement('canvas');
    r.width = c.height;
    r.height = c.width;
    const ctx = r.getContext('2d')!;
    ctx.translate(r.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(c, 0, 0);
    base.current = r;
    strokes.current = [];
    setCount(0);
    redraw();
  };
  const done = async () => {
    const c = canvasRef.current;
    if (!c) return;
    setBusy(true);
    redraw();
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92));
    setBusy(false);
    if (blob) onDone(new File([blob], name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }));
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-black">
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <button type="button" onClick={onCancel} className="rounded-full px-3 py-1.5 font-semibold hover:bg-white/10">
          Back
        </button>
        <p className="font-bold">Draw</p>
        <Button small busy={busy} disabled={!ready} onClick={() => void done()}>
          Done
        </Button>
      </div>
      <div ref={boxRef} className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        <canvas
          ref={canvasRef}
          aria-label="Photo — draw on it with your finger"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          className="touch-none select-none"
          style={{ touchAction: 'none', width: Math.floor(dims.w * fit), height: Math.floor(dims.h * fit) }}
        />
      </div>
      <div className="space-y-3 px-4 pb-[calc(16px+env(safe-area-inset-bottom))] pt-3">
        <div role="radiogroup" aria-label="Pen colour" className="flex flex-wrap justify-center gap-2">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color === c}
              aria-label={`Colour ${c}`}
              onClick={() => setColor(c)}
              className={`h-8 w-8 rounded-full ring-2 ${color === c ? 'scale-110 ring-white' : 'ring-white/30'}`}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {SIZES.map((s, i) => (
            <button
              key={s.label}
              type="button"
              aria-pressed={size === i}
              onClick={() => setSize(i)}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold ${size === i ? 'bg-white text-gray-900' : 'bg-white/15 text-white'}`}
            >
              {s.label}
            </button>
          ))}
          <span className="mx-1 h-6 w-px bg-white/20" />
          <button type="button" onClick={undo} disabled={!count} className="rounded-full bg-white/15 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
            ↶ Undo
          </button>
          <button type="button" onClick={clear} disabled={!count} className="rounded-full bg-white/15 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
            Clear
          </button>
          <button type="button" onClick={rotate} disabled={!ready} className="rounded-full bg-white/15 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
            ⟳ Turn
          </button>
        </div>
      </div>
    </div>
  );
}
