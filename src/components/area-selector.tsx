import { useRef, useState, type RefObject } from "react";

type Box = { x: number; y: number; w: number; h: number };

/** Drag a rectangle over the video; reports it in source-frame fractions (0..1). */
export function AreaSelector({ videoRef, onSelect }: { videoRef: RefObject<HTMLVideoElement | null>; onSelect: (box: Box) => void }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const toFrame = (clientX: number, clientY: number) => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const r = v.getBoundingClientRect();
    const s = Math.min(r.width / v.videoWidth, r.height / v.videoHeight);
    const dw = v.videoWidth * s, dh = v.videoHeight * s;
    const ox = r.left + (r.width - dw) / 2, oy = r.top + (r.height - dh) / 2;
    return { x: Math.min(1, Math.max(0, (clientX - ox) / dw)), y: Math.min(1, Math.max(0, (clientY - oy) / dh)), r, ox, oy, dw, dh };
  };
  const rectFrom = (a: { x: number; y: number }, b: { x: number; y: number }): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
  const geo = videoRef.current ? toFrame(0, 0) : null;
  return (
    <div data-testid="area-selector" className="absolute inset-0 cursor-crosshair touch-none bg-foreground/10"
      onPointerDown={(ev) => { const p = toFrame(ev.clientX, ev.clientY); if (!p) return; ev.currentTarget.setPointerCapture(ev.pointerId); start.current = p; setBox({ x: p.x, y: p.y, w: 0, h: 0 }); }}
      onPointerMove={(ev) => { const a = start.current; const p = toFrame(ev.clientX, ev.clientY); if (a && p) setBox(rectFrom(a, p)); }}
      onPointerUp={(ev) => { const a = start.current; const p = toFrame(ev.clientX, ev.clientY); start.current = null; if (!a || !p) return; const b = rectFrom(a, p); setBox(null); if (b.w > 0.01 && b.h > 0.01) onSelect(b); }}>
      {box && geo && <div className="pointer-events-none absolute border-2 border-dashed border-primary bg-primary/15"
        style={{ left: geo.ox - geo.r.left + box.x * geo.dw, top: geo.oy - geo.r.top + box.y * geo.dh, width: box.w * geo.dw, height: box.h * geo.dh }} />}
    </div>
  );
}
