import { useEffect, useRef, useState } from 'react';

/** A part of the photo, in the photo's own pixels. */
export interface PixelArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/**
 * Free crop: the whole photo is shown, with a box on top. Drag a corner or an edge to make the box any size and
 * shape, or drag inside it to move it. `onChange` gets the chosen part in the photo's own pixels.
 */
export function FreeCrop({ src, onChange }: { src: string; onChange: (a: PixelArea) => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [area, setArea] = useState<PixelArea | null>(null);
  const drag = useRef<{ handle: Handle; x: number; y: number; start: PixelArea } | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      const n = { w: img.naturalWidth, h: img.naturalHeight };
      setNat(n);
      // Start with the whole photo (Done straight away keeps it as it is).
      const a = { x: 0, y: 0, width: n.w, height: n.h };
      setArea(a);
      changed.current(a);
    };
    img.src = src;
  }, [src]);

  // Photo shown as large as fits (keeping its shape), with room around it for the handles.
  const pad = 16;
  const scale = nat ? Math.min((box.w - pad * 2) / nat.w, (box.h - pad * 2) / nat.h) : 0;
  const shown = nat && scale > 0 ? { w: nat.w * scale, h: nat.h * scale } : null;

  const down = (handle: Handle) => (e: React.PointerEvent) => {
    if (!area) return;
    e.preventDefault();
    e.stopPropagation();
    boxRef.current?.setPointerCapture(e.pointerId);
    drag.current = { handle, x: e.clientX, y: e.clientY, start: area };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !nat || !scale) return;
    const dx = (e.clientX - d.x) / scale;
    const dy = (e.clientY - d.y) / scale;
    const min = Math.max(24, 40 / scale); // never smaller than ~40 screen pixels
    let { x, y, width: w, height: h } = d.start;
    const right = x + w;
    const bottom = y + h;
    if (d.handle === 'move') {
      x = Math.min(Math.max(0, x + dx), nat.w - w);
      y = Math.min(Math.max(0, y + dy), nat.h - h);
    } else {
      if (d.handle.includes('w')) {
        x = Math.min(Math.max(0, x + dx), right - min);
        w = right - x;
      }
      if (d.handle.includes('e')) w = Math.min(Math.max(min, w + dx), nat.w - x);
      if (d.handle.includes('n')) {
        y = Math.min(Math.max(0, y + dy), bottom - min);
        h = bottom - y;
      }
      if (d.handle.includes('s')) h = Math.min(Math.max(min, h + dy), nat.h - y);
    }
    const a = { x, y, width: w, height: h };
    setArea(a);
    changed.current(a);
  };
  const up = () => {
    drag.current = null;
  };

  // Handles have a dark outline, so they show on light photos too.
  const corner = 'absolute h-7 w-7 border-white [filter:drop-shadow(0_0_1.5px_rgba(0,0,0,0.9))]';
  const edge = 'absolute rounded-full bg-white [filter:drop-shadow(0_0_1.5px_rgba(0,0,0,0.9))]';
  return (
    <div
      ref={boxRef}
      className="absolute inset-0 flex touch-none select-none items-center justify-center overflow-hidden"
      style={{ touchAction: 'none' }}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      {shown && area && (
        <div className="relative" style={{ width: shown.w, height: shown.h }}>
          <img src={src} alt="" draggable={false} className="pointer-events-none block h-full w-full" />
          {/* The crop box: everything outside it is darkened. */}
          <div
            role="group"
            aria-label="Crop area — drag the corners or edges to resize, drag inside to move"
            onPointerDown={down('move')}
            className="absolute cursor-move border-2 border-white"
            style={{
              left: area.x * scale,
              top: area.y * scale,
              width: area.width * scale,
              height: area.height * scale,
              boxShadow: '0 0 0 1px rgba(0,0,0,0.6), 0 0 0 9999px rgba(0,0,0,0.55)',
            }}
          >
            {/* Rule-of-thirds lines */}
            <span className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/40" />
            <span className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/40" />
            <span className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/40" />
            <span className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/40" />
            {/* Corners (big touch targets, drawn as L shapes) */}
            <span aria-hidden onPointerDown={down('nw')} className={`${corner} -left-1.5 -top-1.5 cursor-nwse-resize border-l-4 border-t-4`} />
            <span aria-hidden onPointerDown={down('ne')} className={`${corner} -right-1.5 -top-1.5 cursor-nesw-resize border-r-4 border-t-4`} />
            <span aria-hidden onPointerDown={down('sw')} className={`${corner} -bottom-1.5 -left-1.5 cursor-nesw-resize border-b-4 border-l-4`} />
            <span aria-hidden onPointerDown={down('se')} className={`${corner} -bottom-1.5 -right-1.5 cursor-nwse-resize border-b-4 border-r-4`} />
            {/* Edges: a wide invisible strip to grab, with a small bar in the middle */}
            <span aria-hidden onPointerDown={down('n')} className="absolute -top-3 left-7 right-7 h-6 cursor-ns-resize">
              <span className={`${edge} left-1/2 top-[9px] h-1.5 w-8 -translate-x-1/2`} />
            </span>
            <span aria-hidden onPointerDown={down('s')} className="absolute -bottom-3 left-7 right-7 h-6 cursor-ns-resize">
              <span className={`${edge} left-1/2 top-[9px] h-1.5 w-8 -translate-x-1/2`} />
            </span>
            <span aria-hidden onPointerDown={down('w')} className="absolute -left-3 bottom-7 top-7 w-6 cursor-ew-resize">
              <span className={`${edge} left-[9px] top-1/2 h-8 w-1.5 -translate-y-1/2`} />
            </span>
            <span aria-hidden onPointerDown={down('e')} className="absolute -right-3 bottom-7 top-7 w-6 cursor-ew-resize">
              <span className={`${edge} left-[9px] top-1/2 h-8 w-1.5 -translate-y-1/2`} />
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
