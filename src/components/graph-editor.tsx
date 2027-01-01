import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { Check, RotateCcw, Trash2, X } from "lucide-react";
import { posAt, type Edit } from "@/lib/text-edit";
import { bendGraphCurve, curvePath, curveYAt, type GraphPoint } from "@/lib/graph-edit";
import { Button } from "@/components/ui/button";

/**
 * Bend the recorded graph curve itself: grab the existing coloured line
 * anywhere and pull it up or down, exactly like dragging a country bar.
 * There are no visible points to add, remove or tap out, and no new graph
 * is drawn beside the old one — the canvas underneath erases the recorded
 * curve and redraws the same line in its original colour/thickness, so it
 * looks like the one line bending. Done, then Save once — the graph box is
 * tracked through the whole video like a text edit, so the bent curve
 * follows scrolling and export.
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
  const [grab, setGrab] = useState<GraphPoint | null>(null);
  const drag = useRef<{ pointerId: number; grabX: number; startY: number; startPoints: GraphPoint[] } | null>(null);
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
  const framePts = points.map(p => ({ x: pos.x + p.x * edit.w, y: pos.y + p.y * edit.h }));

  const toLocal = (e: PointerEvent<SVGSVGElement>): GraphPoint | null => {
    const matrix = e.currentTarget.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    return { x: (p.x / W - pos.x) / Math.max(1e-6, edit.w), y: (p.y / H - pos.y) / Math.max(1e-6, edit.h) };
  };
  const setPoints = (next: GraphPoint[]) => onPatch({ graph: { ...graph, points: next }, enabled: true });
  const endDrag = () => { drag.current = null; setGrab(null); };

  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="group"
        aria-label="Grab the graph curve and drag it up or down"
        data-testid="graph-bend-overlay"
        className="absolute inset-0 z-10 h-full w-full touch-none select-none"
        onPointerDown={e => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          const local = toLocal(e);
          if (!local) return;
          // Only the line itself can be grabbed (generous pad for fingers);
          // labels and the rest of the video keep their own clicks.
          const curveY = curveYAt(points, Math.min(1, Math.max(0, local.x)));
          if (curveY === null || local.x < -0.03 || local.x > 1.03) return;
          const pad = Math.max(0.16, (30 / Math.max(1, e.currentTarget.clientHeight)) / Math.max(1e-6, edit.h));
          if (Math.abs(local.y - curveY) > pad) return;
          e.preventDefault(); e.stopPropagation();
          videoRef.current?.pause();
          drag.current = {
            pointerId: e.pointerId,
            grabX: Math.min(1, Math.max(0, local.x)),
            startY: local.y,
            startPoints: points.map(p => ({ ...p })),
          };
          setGrab({ x: drag.current.grabX, y: curveY });
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d || e.pointerId !== d.pointerId) return;
          e.preventDefault();
          const local = toLocal(e);
          if (!local) return;
          const next = bendGraphCurve(d.startPoints, d.grabX, local.y - d.startY);
          setPoints(next);
          const y = curveYAt(next, d.grabX);
          if (y !== null) setGrab({ x: d.grabX, y });
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}>
        {/* Invisible fat stroke along the curve: the whole line is the handle. */}
        <path data-testid="graph-bend-hit" d={curvePath(framePts, W, H)} fill="none"
          stroke="transparent" strokeWidth={Math.max(28, H * 0.09)} strokeLinecap="round"
          className="cursor-grab active:cursor-grabbing" />
        {grab && (
          <circle data-testid="graph-bend-handle" pointerEvents="none"
            cx={(pos.x + grab.x * edit.w) * W} cy={(pos.y + grab.y * edit.h) * H}
            r={Math.max(7, Math.max(W, H) * 0.013)}
            fill="rgba(255,255,255,0.9)" stroke="#7C3AED" strokeWidth={2.5}
            vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      <div role="dialog" aria-label="Bend graph curve" data-testid="graph-editor-toolbar"
        className="absolute inset-x-2 bottom-2 z-20 space-y-2 rounded-xl border border-primary/40 bg-background/95 p-3 shadow-2xl backdrop-blur sm:left-auto sm:w-[360px]"
        onPointerDown={e => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold">Bending graph curve</p>
          <span className={edit.enabled && status.startsWith("Saved") ? "text-xs text-success" : "text-xs text-muted-foreground"}>{status}</span>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">Grab the curve and drag it up or down, right where you want it. Edit everything, then Save once — the curve follows the whole video.</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" className="h-10" onClick={onClose}><Check className="size-4" />Done</Button>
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
