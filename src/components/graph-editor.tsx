import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, RotateCcw, Trash2, X } from "lucide-react";
import { posAt, type Edit } from "@/lib/text-edit";
import { bendGraphCurve, curvePath, distanceToCurve, graphSelectionBounds, isGraphCurveShape, shiftGraphCurve, type GraphPoint } from "@/lib/graph-edit";
import { Button } from "@/components/ui/button";

/**
 * Bend the recorded graph curve itself: grab the existing line anywhere and
 * pull it up, down, left or right, exactly like dragging a country bar.
 * There are no visible points to add, remove or tap out, and no new graph
 * is drawn beside the old one — the canvas underneath erases the recorded
 * curve (dark shade included) and redraws the same line in its original
 * colour/thickness, so it looks like the one line bending. The dotted
 * curve can be clicked and bent the same way; dragging inside the graph
 * (or the arrow buttons) moves the whole curve. Done, then Save once —
 * the graph box is tracked through the whole video like a text edit, so
 * the bent curve follows scrolling and export.
 */
export function GraphEditor({ edit, others, videoRef, status, onPatch, onSelect, onRemove, onClose }: {
  edit: Edit;
  /** Other graph curve edits on the same graph (e.g. the dotted curve). */
  others: Edit[];
  videoRef: RefObject<HTMLVideoElement | null>;
  status: string;
  onPatch: (id: string, patch: Partial<Edit>) => void;
  onSelect: (id: string) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [frame, setFrame] = useState({ time: 0, width: 0, height: 0 });
  const [grab, setGrab] = useState<GraphPoint | null>(null);
  const drag = useRef<{
    pointerId: number; editId: string; mode: "bend" | "shift";
    grabX: number; start: GraphPoint; startPoints: GraphPoint[];
    box: { x: number; y: number; w: number; h: number };
  } | null>(null);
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

  // A flat recorded shape is a percentage bar mistaken for a graph by older
  // detection — never open graph-bend on it; the bar popup owns that row.
  if (!graph || !isGraphCurveShape(graph.originalPoints) || !frame.width || !frame.height) return null;
  const W = frame.width, H = frame.height;
  const pos = posAt(edit, frame.time) ?? { x: edit.x, y: edit.y };
  const box = { x: pos.x, y: pos.y, w: edit.w, h: edit.h };
  const points = graph.points;
  const framePts = points.map(p => ({ x: pos.x + p.x * edit.w, y: pos.y + p.y * edit.h }));
  const dashed = graph.kind === "dashed";
  // Tight green selection box around the curve itself. It is computed from
  // the live points, so dragging the box / shifting with arrows moves the
  // box together with the curve, left-right and up-down, as one piece.
  const sel = graphSelectionBounds(points, box);

  const toFrame = (e: PointerEvent<SVGSVGElement>): GraphPoint | null => {
    const matrix = e.currentTarget.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    return { x: p.x / W, y: p.y / H };
  };
  const toLocal = (f: GraphPoint, b: { x: number; y: number; w: number; h: number }): GraphPoint =>
    ({ x: (f.x - b.x) / Math.max(1e-6, b.w), y: (f.y - b.y) / Math.max(1e-6, b.h) });
  const setPoints = (id: string, g: NonNullable<Edit["graph"]>, next: GraphPoint[]) =>
    onPatch(id, { graph: { ...g, points: next }, enabled: true });
  const endDrag = () => { drag.current = null; setGrab(null); };

  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="group"
        aria-label="Grab the graph curve and drag it any way"
        data-testid="graph-bend-overlay"
        className="absolute inset-0 z-10 h-full w-full touch-none select-none"
        onPointerDown={e => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          const f = toFrame(e);
          if (!f) return;
          const padFrame = Math.max(0.03, 26 / Math.max(1, e.currentTarget.clientHeight));
          // Whichever curve the finger landed nearest is the one grabbed —
          // the dotted curve included.
          const candidates = [{ edit, box }, ...others.flatMap(o => {
            const p = posAt(o, frame.time);
            return p && o.graph ? [{ edit: o, box: { x: p.x, y: p.y, w: o.w, h: o.h } }] : [];
          })];
          let nearest: { edit: Edit; box: typeof box; dist: number; nearX: number; nearY: number } | null = null;
          for (const c of candidates) {
            const local = toLocal(f, c.box);
            const near = distanceToCurve(c.edit.graph!.points, local, c.box.w / Math.max(1e-6, c.box.h));
            const dist = near.dist * c.box.h;
            if (!nearest || dist < nearest.dist) nearest = { ...c, dist, nearX: near.x, nearY: near.y };
          }
          const local = toLocal(f, box);
          const insideBox = local.x >= -0.02 && local.x <= 1.02 && local.y >= -0.05 && local.y <= 1.05;
          const insideSel = f.x >= sel.x - 0.01 && f.x <= sel.x + sel.w + 0.01
            && f.y >= sel.y - 0.015 && f.y <= sel.y + sel.h + 0.015;
          if (nearest && nearest.dist <= padFrame) {
            e.preventDefault(); e.stopPropagation();
            videoRef.current?.pause();
            if (nearest.edit.id !== edit.id) onSelect(nearest.edit.id);
            drag.current = {
              pointerId: e.pointerId, editId: nearest.edit.id, mode: "bend",
              grabX: nearest.nearX, start: toLocal(f, nearest.box),
              startPoints: nearest.edit.graph!.points.map(p => ({ ...p })), box: nearest.box,
            };
            setGrab({ x: nearest.box.x + nearest.nearX * nearest.box.w, y: nearest.box.y + nearest.nearY * nearest.box.h });
            e.currentTarget.setPointerCapture(e.pointerId);
          } else if (insideBox || insideSel) {
            // Dragging the green selection box (or inside the graph) moves
            // the whole curve together, box and line as one piece.
            e.preventDefault(); e.stopPropagation();
            videoRef.current?.pause();
            drag.current = {
              pointerId: e.pointerId, editId: edit.id, mode: "shift",
              grabX: local.x, start: local,
              startPoints: points.map(p => ({ ...p })), box,
            };
            e.currentTarget.setPointerCapture(e.pointerId);
          } else {
            // Click outside the selection box deselects/closes, so the next
            // click can open a text or bar editor instead.
            onClose();
          }
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d || e.pointerId !== d.pointerId) return;
          e.preventDefault();
          const f = toFrame(e);
          if (!f) return;
          const local = toLocal(f, d.box);
          const dx = local.x - d.start.x, dy = local.y - d.start.y;
          const target = d.editId === edit.id ? edit : others.find(o => o.id === d.editId);
          if (!target?.graph) return;
          const next = d.mode === "bend"
            ? bendGraphCurve(d.startPoints, d.grabX, dx, dy)
            : shiftGraphCurve(d.startPoints, dx, dy);
          setPoints(d.editId, target.graph, next);
          if (d.mode === "bend") {
            const near = distanceToCurve(next, { x: d.grabX + dx, y: 0 }, 1);
            setGrab({ x: d.box.x + (d.grabX + dx) * d.box.w, y: d.box.y + near.y * d.box.h });
          }
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}>
        {/* Tight green selection box around the curve: drag it to move the
            whole curve left/right/up/down; it never wraps labels or bars. */}
        <rect data-testid="graph-selection-box" pointerEvents="none"
          x={sel.x * W} y={sel.y * H} width={Math.max(2, sel.w * W)} height={Math.max(2, sel.h * H)} rx={6}
          fill="rgba(5,150,105,0.05)" stroke="#059669" strokeWidth={2}
          vectorEffect="non-scaling-stroke" />
        {/* Selected curve highlight, so it is clear which line is grabbed. */}
        <path data-testid="graph-selected-highlight" d={curvePath(framePts, W, H)} fill="none"
          stroke="rgba(124,58,237,0.3)" strokeLinecap="round" pointerEvents="none"
          strokeWidth={Math.max(10, graph.thickness * edit.h * H + 9)}
          strokeDasharray={dashed ? `${Math.max(4, (graph.dash ?? 0.03) * edit.w * W)} ${Math.max(4, (graph.gap ?? 0.025) * edit.w * W)}` : undefined} />
        {/* Invisible fat stroke along the curve: the whole line is the handle. */}
        <path data-testid="graph-bend-hit" d={curvePath(framePts, W, H)} fill="none"
          stroke="transparent" strokeWidth={Math.max(28, H * 0.09)} strokeLinecap="round"
          className="cursor-grab active:cursor-grabbing" />
        {grab && (
          <circle data-testid="graph-bend-handle" pointerEvents="none"
            cx={grab.x * W} cy={grab.y * H}
            r={Math.max(7, Math.max(W, H) * 0.013)}
            fill="rgba(255,255,255,0.9)" stroke="#7C3AED" strokeWidth={2.5}
            vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      <div role="dialog" aria-label="Bend graph curve" data-testid="graph-editor-toolbar"
        className="fixed inset-x-2 bottom-2 z-50 max-h-[calc(100dvh-16px)] space-y-2 overflow-y-auto rounded-xl border border-primary/40 bg-background/95 p-3 shadow-2xl backdrop-blur sm:left-auto sm:right-3 sm:w-[360px]"
        onPointerDown={e => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold">{dashed ? "Bending dotted curve" : "Bending graph curve"}</p>
          <span className={edit.enabled && status.startsWith("Saved") ? "text-xs text-success" : "text-xs text-muted-foreground"}>{status}</span>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">Grab the curve and drag it any way — up, down, left or right. Click the dotted curve to bend that one. Drag the green box, or use the arrows, to move the whole curve. Edit everything, then Save once — the curves follow the whole video.</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" className="h-10" onClick={onClose}><Check className="size-4" />Done</Button>
          <div className="flex items-center gap-0.5" role="group" aria-label="Move whole graph">
            {([
              ["Move graph left", ArrowLeft, -0.02, 0],
              ["Move graph up", ArrowUp, 0, -0.025],
              ["Move graph down", ArrowDown, 0, 0.025],
              ["Move graph right", ArrowRight, 0.02, 0],
            ] as const).map(([label, Icon, dx, dy]) => (
              <Button key={label} variant="ghost" size="icon" className="size-10"
                aria-label={label} title={label}
                onClick={() => setPoints(edit.id, graph, shiftGraphCurve(points, dx, dy))}>
                <Icon className="size-4" />
              </Button>
            ))}
          </div>
          <Button variant="ghost" size="sm" className="h-10" onClick={() => setPoints(edit.id, graph, graph.originalPoints.map(p => ({ ...p })))}>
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
