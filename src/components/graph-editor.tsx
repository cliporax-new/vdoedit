import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { Check, Minus, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { posAt, type Edit } from "@/lib/text-edit";
import { addGraphPoint, curvePath, moveGraphPoint, removeGraphPoint, type GraphPoint } from "@/lib/graph-edit";
import { Button } from "@/components/ui/button";

/**
 * Direct graph editing on the video: the curve's control points sit on the
 * curve itself. Drag a point up or down and the smooth curve follows live
 * (the canvas underneath redraws the edited curve and erases the recorded
 * one). Done, then Save once — the graph box is tracked through the whole
 * video like a text edit, so the edited curve follows scrolling and export.
 */
export function GraphEditor({ edit, videoRef, status, onPatch, onRemove, onClose }: {
  edit: Edit;
  videoRef: RefObject<HTMLVideoElement | null>;
  status: string;
  onPatch: (patch: Partial<Edit>) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [frame, setFrame] = useState({ time: 0, width: 0, height: 0 });
  const [selectedPoint, setSelectedPoint] = useState(0);
  const drag = useRef<number | null>(null);
  const graph = edit.graph;

  useEffect(() => { videoRef.current?.pause(); }, [videoRef, edit.id]);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const sync = () => setFrame({ time: v.currentTime, width: v.videoWidth, height: v.videoHeight });
    sync();
    const events = ["timeupdate", "loadedmetadata", "pause", "seeked", "ended"];
    events.forEach(event => v.addEventListener(event, sync));
    return () => events.forEach(event => v.removeEventListener(event, sync));
  }, [videoRef]);

  if (!graph || !frame.width || !frame.height) return null;
  const W = frame.width, H = frame.height;
  const pos = posAt(edit, frame.time) ?? { x: edit.x, y: edit.y };
  const points = graph.points;
  const pointPx = (p: GraphPoint) => ({ x: (pos.x + p.x * edit.w) * W, y: (pos.y + p.y * edit.h) * H });
  const r = Math.max(W, H) * 0.014;
  const hitR = Math.max(W, H) * 0.035;

  const toLocal = (e: PointerEvent<SVGSVGElement>): GraphPoint | null => {
    const matrix = e.currentTarget.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    return { x: (p.x / W - pos.x) / Math.max(1e-6, edit.w), y: (p.y / H - pos.y) / Math.max(1e-6, edit.h) };
  };
  const setPoints = (next: GraphPoint[]) => onPatch({ graph: { ...graph, points: next }, enabled: true });

  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="group"
        aria-label="Drag the graph points up or down to reshape the curve"
        data-testid="graph-editor-overlay"
        className="absolute inset-0 z-10 h-full w-full touch-none select-none"
        onPointerMove={e => {
          if (drag.current === null) return;
          e.preventDefault();
          const local = toLocal(e);
          if (local) setPoints(moveGraphPoint(points, drag.current, local));
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onLostPointerCapture={() => { drag.current = null; }}>
        <rect pointerEvents="none" x={pos.x * W} y={pos.y * H} width={edit.w * W} height={edit.h * H}
          fill="rgba(124,58,237,0.05)" stroke="#7C3AED" strokeOpacity={0.85} strokeWidth={1.5}
          strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
        <path pointerEvents="none" d={curvePath(points.map(p => ({ x: pos.x + p.x * edit.w, y: pos.y + p.y * edit.h })), W, H)}
          fill="none" stroke="#ffffff" strokeOpacity={0.55} strokeWidth={1.5} strokeDasharray="2 5"
          strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {points.map((p, i) => {
          const c = pointPx(p);
          const selected = i === selectedPoint;
          return (
            <g key={i}>
              <circle cx={c.x} cy={c.y} r={hitR} fill="transparent" className="cursor-grab active:cursor-grabbing"
                data-testid="graph-point"
                onPointerDown={e => {
                  e.preventDefault(); e.stopPropagation();
                  videoRef.current?.pause();
                  setSelectedPoint(i);
                  drag.current = i;
                  (e.currentTarget.ownerSVGElement as SVGSVGElement | null)?.setPointerCapture(e.pointerId);
                }} />
              <circle pointerEvents="none" cx={c.x} cy={c.y} r={selected ? r * 1.25 : r}
                fill={selected ? "#7C3AED" : "#ffffff"} stroke="#7C3AED" strokeWidth={2.5}
                vectorEffect="non-scaling-stroke" />
            </g>
          );
        })}
      </svg>
      <div role="dialog" aria-label="Edit graph curve" data-testid="graph-editor-toolbar"
        className="absolute inset-x-2 bottom-2 z-20 space-y-2 rounded-xl border border-primary/40 bg-background/95 p-3 shadow-2xl backdrop-blur sm:left-auto sm:w-[360px]"
        onPointerDown={e => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold">Editing graph curve</p>
          <span className={edit.enabled && status.startsWith("Saved") ? "text-xs text-success" : "text-xs text-muted-foreground"}>{status}</span>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">Drag any point up or down to reshape the curve. Edit everything, then Save once — the curve follows the whole video.</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" className="h-10" onClick={onClose}><Check className="size-4" />Done</Button>
          <Button variant="outline" size="sm" className="h-10" disabled={points.length >= 24}
            onClick={() => { setPoints(addGraphPoint(points, selectedPoint)); setSelectedPoint(Math.min(points.length, selectedPoint + 1)); }}>
            <Plus className="size-4" />Add point
          </Button>
          <Button variant="outline" size="sm" className="h-10" disabled={points.length <= 3}
            onClick={() => { setPoints(removeGraphPoint(points, selectedPoint)); setSelectedPoint(Math.max(0, selectedPoint - 1)); }}>
            <Minus className="size-4" />Remove point
          </Button>
          <Button variant="ghost" size="sm" className="h-10" onClick={() => setPoints(graph.originalPoints.map(p => ({ ...p })))}>
            <RotateCcw className="size-4" />Reset curve
          </Button>
          <Button variant="ghost" size="icon" className="size-10 text-muted-foreground hover:text-destructive"
            aria-label="Delete graph edit" title="Delete graph edit" onClick={onRemove}>
            <Trash2 className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" className="size-10" aria-label="Close graph editor" title="Close" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </div>
      </div>
    </>
  );
}

/**
 * Manual fallback when no bright curve is auto-detected: tap along the curve
 * from left to right. Those taps become the control points (and the recorded
 * curve that gets erased), so the user is never left empty-handed.
 */
export function GraphTapOverlay({ videoRef, box, points, onTap }: {
  videoRef: RefObject<HTMLVideoElement | null>;
  box: { x: number; y: number; w: number; h: number };
  points: GraphPoint[];
  onTap: (point: GraphPoint) => void;
}) {
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const sync = () => setFrame({ width: v.videoWidth, height: v.videoHeight });
    sync();
    v.addEventListener("loadedmetadata", sync);
    return () => v.removeEventListener("loadedmetadata", sync);
  }, [videoRef]);
  if (!frame.width || !frame.height) return null;
  const W = frame.width, H = frame.height;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="group"
      aria-label="Tap along the graph curve from left to right"
      data-testid="graph-tap-overlay"
      className="absolute inset-0 z-10 h-full w-full cursor-crosshair touch-none select-none"
      onPointerDown={e => {
        e.preventDefault();
        videoRef.current?.pause();
        const matrix = e.currentTarget.getScreenCTM();
        if (!matrix) return;
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
        onTap({ x: p.x / W, y: p.y / H });
      }}>
      <rect pointerEvents="none" x={box.x * W} y={box.y * H} width={box.w * W} height={box.h * H}
        fill="rgba(124,58,237,0.06)" stroke="#7C3AED" strokeWidth={1.5} strokeDasharray="5 4"
        vectorEffect="non-scaling-stroke" />
      {points.length > 1 && (
        <path pointerEvents="none" d={curvePath(points, W, H)} fill="none" stroke="#7C3AED"
          strokeWidth={2} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      )}
      {points.map((p, i) => (
        <circle key={i} pointerEvents="none" cx={p.x * W} cy={p.y * H} r={Math.max(W, H) * 0.014}
          fill="#ffffff" stroke="#7C3AED" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}
