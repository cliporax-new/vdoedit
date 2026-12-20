import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { barBounds, dragBar, pinchBar, resizeBar, type Point } from "@/lib/bar-gestures";
import { resolveBarAdjustments, type BarAdjustments } from "@/lib/bar-adjustments";
import { type Edit } from "@/lib/text-edit";

type Props = { videoRef: RefObject<HTMLVideoElement | null>; edits: Edit[]; selectedId: string | null;
  onSelect: (id: string | null) => void; onChange: (id: string, value: BarAdjustments) => void };
type Gesture = { id: string; settings: BarAdjustments; points: Point[]; edge: "top" | "bottom" | null; baseHeight: number };

export function BarDirectEditor({ videoRef, edits, selectedId, onSelect, onChange }: Props) {
  const [frame, setFrame] = useState({ time: 0, width: 0, height: 0 });
  const points = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const current = useRef(edits); current.current = edits;
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    const sync = () => setFrame({ time: v.currentTime, width: v.videoWidth, height: v.videoHeight });
    sync();
    v.addEventListener("timeupdate", sync); v.addEventListener("loadedmetadata", sync);
    return () => { v.removeEventListener("timeupdate", sync); v.removeEventListener("loadedmetadata", sync); };
  }, [videoRef]);
  if (!frame.width || !frame.height) return null;
  const toPoint = (e: PointerEvent<SVGSVGElement>): Point => {
    const matrix = e.currentTarget.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    return { x: p.x, y: p.y };
  };
  const visible = edits.flatMap(edit => {
    const bounds = barBounds(edit, frame.time, frame.width, frame.height);
    return bounds ? [{ edit, bounds }] : [];
  });
  const rebase = (id: string, edge: Gesture["edge"]) => {
    const edit = current.current.find(e => e.id === id);
    if (!edit?.bar) return;
    gesture.current = { id, settings: resolveBarAdjustments(edit.barAdjustments), points: [...points.current.values()], edge, baseHeight: edit.bar.h * frame.height };
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault(); videoRef.current?.pause();
    const p = toPoint(e);
    if (points.current.size && gesture.current) {
      if (points.current.size >= 2) return;
      e.currentTarget.setPointerCapture(e.pointerId); points.current.set(e.pointerId, p);
      rebase(gesture.current.id, null); return;
    }
    const matrix = e.currentTarget.getScreenCTM();
    const pad = 22 / Math.max(.01, matrix?.a ?? 1);
    const hit = visible.filter(({ bounds: b }) => p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad)
      .sort((a, b) => Math.abs(p.y - a.bounds.y - a.bounds.h / 2) - Math.abs(p.y - b.bounds.y - b.bounds.h / 2))[0];
    if (!hit) { onSelect(null); return; }
    const target = e.target instanceof Element ? e.target.getAttribute("data-edge") : null;
    const edge = target === "top" || target === "bottom" ? target : null;
    e.currentTarget.setPointerCapture(e.pointerId); points.current.set(e.pointerId, p);
    onSelect(hit.edit.id); rebase(hit.edit.id, edge);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const g = gesture.current;
    if (!g || !points.current.has(e.pointerId)) return;
    e.preventDefault(); points.current.set(e.pointerId, toPoint(e));
    const [a, b] = g.points, [nextA, nextB] = [...points.current.values()];
    if (!a || !nextA) return;
    const settings = b && nextB ? pinchBar(g.settings, a, b, nextA, nextB)
      : g.edge ? resizeBar(g.settings, g.baseHeight, nextA.y - a.y, g.edge) : dragBar(g.settings, a, nextA);
    onChange(g.id, settings);
  };
  const up = (e: PointerEvent<SVGSVGElement>) => {
    points.current.delete(e.pointerId);
    if (points.current.size && gesture.current) rebase(gesture.current.id, null);
    else gesture.current = null;
  };
  return <svg viewBox={`0 0 ${frame.width} ${frame.height}`} preserveAspectRatio="xMidYMid meet"
    className="absolute inset-0 h-full w-full touch-none select-none text-primary" aria-label="Direct bar editing"
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
    {visible.map(({ edit, bounds: b }) => <g key={edit.id}>
      <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke="currentColor" strokeOpacity={selectedId === edit.id ? 1 : .45} strokeDasharray={selectedId === edit.id ? undefined : "4 4"} vectorEffect="non-scaling-stroke" />
      {selectedId === edit.id && (["top", "bottom"] as const).map(edge => <g key={edge}>
        <rect data-edge={edge} x={b.x + b.w / 2 - frame.width * .045} y={edge === "top" ? b.y - frame.height * .03 : b.y + b.h + frame.height * .006} width={frame.width * .09} height={frame.height * .024} fill="transparent" />
        <rect data-edge={edge} x={b.x + b.w / 2 - frame.width * .025} y={(edge === "top" ? b.y - frame.height * .018 : b.y + b.h + frame.height * .018) - frame.height * .002} width={frame.width * .05} height={frame.height * .004} fill="currentColor" />
      </g>)}
    </g>)}
  </svg>;
}