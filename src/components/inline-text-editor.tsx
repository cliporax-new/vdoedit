import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Bold, Check, Minus, Plus, RotateCcw, SlidersHorizontal, Trash2, X } from "lucide-react";
import type { Edit } from "@/lib/text-edit";
import { clampTextScale, hasInlineAdjustments, hitInlineOrGraph, inlineBarBoxes, inlineBoxes, inlineGraphBoxes, normalizePercentReplacement, nudgeOffset, percentInputValue, percentReplacement, popupPlacement, popupViewportClamp, type InlineTargetKind } from "@/lib/inline-edit";
import { dragBar, pinchBar, resizeBar, type Point } from "@/lib/bar-gestures";
import { graphSelectionBounds } from "@/lib/graph-edit";
import { resolveBarAdjustments, type BarAdjustments } from "@/lib/bar-adjustments";
import { BarAdjustmentControls } from "@/components/bar-adjustment-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

/**
 * Edit mode on the video itself: every detected text and every progress bar
 * gets only a faint dotted outline — no numbers, no badges, no side list,
 * the video stays clean. Clicking a text opens its editor; clicking a bar
 * opens the bar options for that same edit. There is no separate bar mode:
 * the selected bar can be dragged, pinched, or resized by its top/bottom
 * handles right here. Outlines hide while the video plays, return on pause.
 */
type BarGesture = { id: string; settings: BarAdjustments; points: Point[]; edge: "top" | "bottom" | null; baseHeight: number; moved: boolean };

export function InlineTextOverlay({ videoRef, edits, selectedId, selectedKind, onSelect, onBarChange, onCurveClick }: {
  videoRef: RefObject<HTMLVideoElement | null>;
  edits: Edit[];
  selectedId: string | null;
  selectedKind: InlineTargetKind;
  onSelect: (id: string | null, kind: InlineTargetKind) => void;
  onBarChange: (id: string, value: BarAdjustments) => void;
  /** Click landed on no text/bar/graph edit yet — the editor checks whether it hit a graph curve. */
  onCurveClick?: (x: number, y: number) => void;
}) {
  const [frame, setFrame] = useState({ time: 0, width: 0, height: 0, playing: false });
  const [hover, setHover] = useState<{ id: string; kind: InlineTargetKind } | null>(null);
  const points = useRef(new Map<number, Point>());
  const gesture = useRef<BarGesture | null>(null);
  const current = useRef(edits); current.current = edits;
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const sync = () => setFrame({ time: v.currentTime, width: v.videoWidth, height: v.videoHeight, playing: !v.paused && !v.ended });
    sync();
    const events = ["timeupdate", "loadedmetadata", "play", "pause", "seeked", "ended"];
    events.forEach(event => v.addEventListener(event, sync));
    return () => events.forEach(event => v.removeEventListener(event, sync));
  }, [videoRef]);
  if (!frame.width || !frame.height || frame.playing) return null;
  const boxes = inlineBoxes(edits, frame.time);
  const bars = inlineBarBoxes(edits, frame.time, frame.width, frame.height);
  const graphs = inlineGraphBoxes(edits, frame.time);
  const W = frame.width, H = frame.height;
  const toPoint = (e: PointerEvent<SVGSVGElement>): Point | null => {
    const matrix = e.currentTarget.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    return { x: p.x, y: p.y };
  };
  const hitAt = (e: PointerEvent<SVGSVGElement>) => {
    const p = toPoint(e);
    if (!p) return null;
    const displayScale = Math.max(1, e.currentTarget.clientWidth);
    // Exact text/bar first, then the curve: a bar click opens the bar
    // popup (never graph-bend), a curve click bends the curve, and axis
    // labels inside the graph box still open their own text editor.
    return hitInlineOrGraph(boxes, bars, graphs, p.x / W, p.y / H,
      14 / displayScale + 8 / W, 10 / H,
      16 / Math.max(1, e.currentTarget.clientHeight) + 8 / H,
      22 / Math.max(1, e.currentTarget.clientHeight) + 10 / H);
  };
  const rebase = (id: string, edge: BarGesture["edge"], moved: boolean) => {
    const edit = current.current.find(e => e.id === id);
    if (!edit?.bar) return;
    gesture.current = { id, settings: resolveBarAdjustments(edit.barAdjustments),
      points: [...points.current.values()], edge, baseHeight: edit.bar.h * H, moved };
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const p = toPoint(e);
    if (!p) return;
    e.preventDefault();
    videoRef.current?.pause();
    // Second finger on a selected bar starts a pinch, not a new selection.
    if (points.current.size && gesture.current) {
      if (points.current.size >= 2) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      points.current.set(e.pointerId, p);
      rebase(gesture.current.id, null, true);
      return;
    }
    const hit = hitAt(e);
    if (!hit) { if (onCurveClick) onCurveClick(p.x / W, p.y / H); else onSelect(null, "text"); return; }
    onSelect(hit.edit.id, hit.kind);
    if (hit.kind !== "bar") return;
    const target = e.target instanceof Element ? e.target.getAttribute("data-edge") : null;
    const edge = target === "top" || target === "bottom" ? target : null;
    e.currentTarget.setPointerCapture(e.pointerId);
    points.current.set(e.pointerId, p);
    rebase(hit.edit.id, edge, false);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const g = gesture.current;
    if (g && points.current.has(e.pointerId)) {
      e.preventDefault();
      const p = toPoint(e);
      if (!p) return;
      points.current.set(e.pointerId, p);
      const [a, b] = g.points, [nextA, nextB] = [...points.current.values()];
      if (!a || !nextA) return;
      // A plain click must not nudge the bar: drag only past a small threshold.
      if (!g.moved && !b && Math.hypot(nextA.x - a.x, nextA.y - a.y) < Math.max(3, W * 0.004)) return;
      g.moved = true;
      const settings = b && nextB ? pinchBar(g.settings, a, b, nextA, nextB)
        : g.edge ? resizeBar(g.settings, g.baseHeight, nextA.y - a.y, g.edge)
        : dragBar(g.settings, a, nextA);
      onBarChange(g.id, settings);
      return;
    }
    if (e.pointerType !== "mouse") return;
    const hit = hitAt(e);
    const next = hit ? { id: hit.edit.id, kind: hit.kind } : null;
    setHover(prev => (prev?.id === next?.id && prev?.kind === next?.kind ? prev : next));
  };
  const up = (e: PointerEvent<SVGSVGElement>) => {
    points.current.delete(e.pointerId);
    if (points.current.size && gesture.current) rebase(gesture.current.id, null, true);
    else gesture.current = null;
  };
  const selectedBar = selectedKind === "bar" ? bars.find(b => b.edit.id === selectedId) : undefined;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="group"
      aria-label="Click a text, a bar or a graph curve on the video to edit it"
      data-testid="inline-text-overlay"
      className="absolute inset-0 h-full w-full touch-none select-none"
      style={{ cursor: hover ? "pointer" : "default" }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
      onPointerLeave={() => setHover(null)}>
      {graphs.map(({ edit, x, y, w, h }) => {
        const selected = edit.id === selectedId && selectedKind === "graph";
        const hovered = hover?.id === edit.id && hover.kind === "graph";
        // Tight box around the curve itself — never around the axis labels
        // or a neighbouring label+bar row, so it is clear what is selected
        // and the box moves with the curve when it is dragged/shifted.
        const b = edit.graph ? graphSelectionBounds(edit.graph.points, { x, y, w, h }) : { x, y, w, h };
        return (
          <rect key={`graph-${edit.id}`} pointerEvents="none" data-testid="inline-graph-outline"
            x={b.x * W} y={b.y * H} width={Math.max(2, b.w * W)} height={Math.max(2, b.h * H)} rx={6}
            fill={selected ? "rgba(5,150,105,0.06)" : hovered ? "rgba(124,58,237,0.06)" : "rgba(124,58,237,0.02)"}
            stroke={selected || edit.enabled ? "#059669" : "#7C3AED"}
            strokeOpacity={selected ? 1 : hovered ? 0.95 : edit.enabled ? 0.7 : 0.5}
            strokeWidth={selected ? 2 : hovered ? 1.5 : 1}
            strokeDasharray={selected ? undefined : "5 4"}
            vectorEffect="non-scaling-stroke" />
        );
      })}
      {bars.map(({ edit, x, y, w, h }) => {
        const selected = edit.id === selectedId && selectedKind === "bar";
        const hovered = hover?.id === edit.id && hover.kind === "bar";
        const stroke = selected || edit.enabled ? "#059669" : "#7C3AED";
        return (
          <rect key={`bar-${edit.id}`} pointerEvents="none" data-testid="inline-bar-outline"
            x={x * W} y={y * H} width={Math.max(2, w * W)} height={Math.max(2, h * H)} rx={Math.min(5, h * H * 0.5)}
            fill={selected ? "rgba(124,58,237,0.16)" : hovered ? "rgba(124,58,237,0.10)" : "rgba(124,58,237,0.03)"}
            stroke={stroke}
            strokeOpacity={selected ? 1 : hovered ? 0.95 : edit.enabled ? 0.7 : 0.5}
            strokeWidth={selected ? 2 : hovered ? 1.5 : 1}
            strokeDasharray={selected ? undefined : "4 3"}
            vectorEffect="non-scaling-stroke" />
        );
      })}
      {boxes.map(({ edit, x, y, w, h }) => {
        const selected = edit.id === selectedId && selectedKind === "text";
        const linked = edit.id === selectedId && selectedKind === "bar";
        const hovered = hover?.id === edit.id && hover.kind === "text";
        const stroke = selected ? "#7C3AED" : edit.enabled ? "#059669" : "#7C3AED";
        return (
          <rect key={edit.id} pointerEvents="none"
            x={x * W} y={y * H} width={Math.max(2, w * W)} height={Math.max(2, h * H)} rx={Math.min(5, h * H * 0.25)}
            fill={selected ? "rgba(124,58,237,0.18)" : edit.enabled ? "rgba(5,150,105,0.10)" : hovered ? "rgba(124,58,237,0.10)" : "rgba(124,58,237,0.03)"}
            stroke={stroke}
            strokeOpacity={selected ? 1 : linked ? 0.9 : hovered ? 0.95 : edit.enabled ? 0.75 : 0.5}
            strokeWidth={selected ? 2 : hovered || linked ? 1.5 : 1}
            strokeDasharray={selected ? undefined : "4 3"}
            vectorEffect="non-scaling-stroke" />
        );
      })}
      {selectedBar && (["top", "bottom"] as const).map(edge => {
        const bx = selectedBar.x * W, by = selectedBar.y * H, bw = selectedBar.w * W, bh = selectedBar.h * H;
        return (
          <g key={edge}>
            <rect data-edge={edge} x={bx + bw / 2 - W * .045} y={edge === "top" ? by - H * .03 : by + bh + H * .006}
              width={W * .09} height={H * .024} fill="transparent" />
            <rect data-edge={edge} pointerEvents="none" x={bx + bw / 2 - W * .025}
              y={(edge === "top" ? by - H * .018 : by + bh + H * .018) - H * .002}
              width={W * .05} height={Math.max(2, H * .004)} fill="#7C3AED" />
          </g>
        );
      })}
    </svg>
  );
}

type PopupProps = {
  edit: Edit;
  /** "bar" when the bar itself was clicked: percentage + bar options, right there. */
  focus: InlineTargetKind;
  status: string;
  sourceWidth: number;
  sourceHeight: number;
  videoRef: RefObject<HTMLVideoElement | null>;
  onPatch: (patch: Partial<Edit>) => void;
  onRemove: () => void;
  onClose: () => void;
  onTiming: (which: "start" | "end") => void;
};

/**
 * The small floating editor that opens right beside the tapped text, inside
 * the video. Type, Done, click the next text, repeat — then Save once.
 * Everything the old side list had lives in here under Adjust.
 */
export function InlineEditPopup({ edit, focus, status, sourceWidth, sourceHeight, videoRef, onPatch, onRemove, onClose, onTiming }: PopupProps) {
  const [adjustOpen, setAdjustOpen] = useState(false);
  const barFocus = focus === "bar" && !!edit.bar && !edit.image;
  const [percentRaw, setPercentRaw] = useState(() => percentInputValue(edit));
  const [box, setBox] = useState({ cw: 0, ch: 0, ph: 230, t: 0, parentTop: 0, viewportH: 0 });
  const popupRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Keep the video paused while editing so the frame never runs away.
  useEffect(() => { videoRef.current?.pause(); }, [videoRef, edit.id]);
  useEffect(() => { inputRef.current?.focus(); inputRef.current?.select(); }, [edit.id]);

  useEffect(() => {
    const el = popupRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const measure = () => setBox(prev => {
      const next = { cw: parent.clientWidth, ch: parent.clientHeight, ph: el.offsetHeight,
        t: videoRef.current?.currentTime ?? prev.t,
        parentTop: parent.getBoundingClientRect().top, viewportH: window.innerHeight };
      return next.cw === prev.cw && next.ch === prev.ch && next.ph === prev.ph && next.t === prev.t
        && Math.abs(next.parentTop - prev.parentTop) < 1 && next.viewportH === prev.viewportH ? prev : next;
    });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(parent); ro.observe(el);
    const v = videoRef.current;
    v?.addEventListener("seeked", measure);
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); v?.removeEventListener("seeked", measure);
      window.removeEventListener("scroll", measure); window.removeEventListener("resize", measure); };
  }, [videoRef, adjustOpen]);

  const textSpot = inlineBoxes([edit], box.t)[0] ?? { x: edit.x, y: edit.y, w: edit.w, h: edit.h };
  const barSpot = edit.bar ? {
    x: textSpot.x + edit.bar.dx0 + (edit.barAdjustments?.x ?? 0) / Math.max(1, sourceWidth),
    y: textSpot.y + edit.bar.dy + (edit.barAdjustments?.y ?? 0) / Math.max(1, sourceHeight),
    w: edit.bar.dx1 - edit.bar.dx0, h: edit.bar.h,
  } : textSpot;
  const spot = barFocus ? barSpot : textSpot;
  const popupW = Math.min(340, Math.max(240, box.cw - 16));
  const placed = box.cw && box.ch
    ? popupPlacement(spot, box.cw, box.ch, sourceWidth || 16, sourceHeight || 9, popupW, Math.min(box.ph, Math.max(160, box.ch - 16)))
    : { left: 8, top: 8 };
  // The viewer can be taller than the screen; clamp into the viewport too
  // so the popup (and its buttons) is never cut off below the fold.
  const pos = { left: placed.left, top: popupViewportClamp(placed.top, box.parentTop, box.ph, box.viewportH) };
  const scale = clampTextScale(edit.textScale ?? 1);
  const setScale = (next: number) => onPatch({ textScale: clampTextScale(next), enabled: true });
  const nudge = (dx: number, dy: number) => onPatch({ ...nudgeOffset(edit, dx, dy, sourceWidth, sourceHeight), enabled: true });
  const done = () => {
    const normalized = edit.bar ? normalizePercentReplacement(barFocus ? percentRaw : edit.replacement) : null;
    if (normalized && normalized !== edit.replacement) onPatch({ replacement: normalized, enabled: true, barOn: true });
    onClose();
  };
  const typePercent = (raw: string) => {
    setPercentRaw(raw);
    const replacement = percentReplacement(raw);
    // Same edit state as the percentage text: typing here moves the text
    // and the bar length together, live in the preview.
    if (replacement) onPatch({ replacement, enabled: true, barOn: true });
  };

  return (
    <div ref={popupRef} role="dialog" aria-label={`Edit ${edit.original}`} data-testid="inline-edit-popup"
      className="absolute z-20 space-y-2.5 overflow-y-auto rounded-xl border border-primary/40 bg-background p-3 shadow-2xl backdrop-blur"
      style={{ left: pos.left, top: pos.top, width: popupW, maxHeight: box.viewportH ? Math.max(180, box.viewportH - 16) : box.ch ? Math.max(180, box.ch - 16) : undefined }}
      onPointerDown={e => e.stopPropagation()}
      onKeyDown={e => { if (e.key === "Escape") onClose(); }}>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-xs font-medium text-muted-foreground" title={edit.original}>
          {barFocus ? "Editing bar" : "Editing"} · <span className="font-semibold text-foreground">{edit.original}</span>
        </p>
        <div className="flex shrink-0 items-center">
          <Button variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-destructive" aria-label={`Remove ${edit.original}`} title="Remove this edit" onClick={onRemove}><Trash2 className="size-4" /></Button>
          <Button variant="ghost" size="icon" className="size-8" aria-label="Close editor" title="Close" onClick={onClose}><X className="size-4" /></Button>
        </div>
      </div>

      {barFocus ? (
        <div className="space-y-2.5" data-testid="inline-bar-popup">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Input ref={inputRef} aria-label={`Percentage for ${edit.original}`} placeholder="Percentage"
                inputMode="decimal" value={percentRaw}
                onChange={ev => typePercent(ev.target.value)}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); done(); } }}
                className="editor-replace-input min-h-11 w-full bg-background pr-9 text-base" />
              <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-semibold text-muted-foreground">%</span>
            </div>
            <Button size="icon" className="size-11 shrink-0" aria-label="Done editing this bar" title="Done" onClick={done}><Check className="size-5" /></Button>
          </div>
          <label htmlFor={`popup-bar-${edit.id}`} className="flex cursor-pointer items-center justify-between gap-3 text-sm font-semibold">
            Match bar to %
            <Switch id={`popup-bar-${edit.id}`} checked={edit.barOn !== false}
              onCheckedChange={checked => onPatch({ barOn: checked, enabled: true })} />
          </label>
          <p className="-mt-1 text-xs leading-5 text-muted-foreground">Bar length follows this percentage exactly.</p>
          <BarAdjustmentControls compact {...(edit.barAdjustments ? { value: edit.barAdjustments } : {})} disabled={edit.barOn === false}
            onChange={barAdjustments => onPatch({ barAdjustments, enabled: true, barOn: true })} />
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <Input ref={inputRef} aria-label={`New text for ${edit.original}`} placeholder="Replace with…"
              value={edit.replacement}
              onChange={ev => onPatch({ replacement: ev.target.value, enabled: ev.target.value !== edit.original || edit.enabled })}
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); done(); } }}
              className="editor-replace-input min-h-11 min-w-0 flex-1 bg-background text-base" />
            <Button size="icon" className="size-11 shrink-0" aria-label="Done editing this text" title="Done" onClick={done}><Check className="size-5" /></Button>
          </div>
          {/^inelig/i.test(edit.original.trim()) && <p className="text-xs leading-5 text-muted-foreground">Tip: type <strong className="text-foreground">Eligible</strong> and the red icon becomes a green check.</p>}
          {/^elig/i.test(edit.original.trim()) && !/^inelig/i.test(edit.original.trim()) && <p className="text-xs leading-5 text-muted-foreground">Tip: type <strong className="text-foreground">Ineligible</strong> and the green icon becomes a red cross.</p>}
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold">Size</span>
            <Button variant="outline" size="icon" className="size-9" aria-label="Make text smaller" title="Smaller" disabled={scale <= 0.5} onClick={() => setScale(scale - 0.1)}><Minus className="size-4" /></Button>
            <output className="min-w-12 text-center font-mono text-xs" aria-label="Text size">{Math.round(scale * 100)}%</output>
            <Button variant="outline" size="icon" className="size-9" aria-label="Make text bigger" title="Bigger" disabled={scale >= 2} onClick={() => setScale(scale + 0.1)}><Plus className="size-4" /></Button>
            <input aria-label={`Text size for ${edit.original}`} type="range" min={50} max={200} step={5} value={Math.round(scale * 100)}
              onChange={e => setScale(Number(e.target.value) / 100)} className="h-9 min-w-0 flex-1 cursor-pointer accent-primary" />
          </div>
        </>
      )}

      <div className="flex items-center justify-between gap-2 text-xs">
        <label htmlFor={`popup-enable-${edit.id}`} className="flex cursor-pointer items-center gap-2 font-semibold">
          <Switch id={`popup-enable-${edit.id}`} checked={edit.enabled} onCheckedChange={checked => onPatch({ enabled: checked })} />Edit on
        </label>
        <span className={edit.enabled && status.startsWith("Saved") ? "text-success" : "text-muted-foreground"}>{status}</span>
        {!barFocus && <Button variant="ghost" size="sm" aria-expanded={adjustOpen} className="h-9 px-2 font-semibold" onClick={() => setAdjustOpen(!adjustOpen)}>
          <SlidersHorizontal className="size-4 text-primary" />Adjust
        </Button>}
      </div>

      {adjustOpen && !barFocus && (
        <div className="space-y-3 border-t border-border pt-2.5">
          {edit.bar && !edit.image && (
            <>
              <label htmlFor={`popup-bar-${edit.id}`} className="flex cursor-pointer items-center justify-between gap-3 text-sm font-semibold">
                Match bar to %
                <Switch id={`popup-bar-${edit.id}`} checked={edit.barOn !== false} onCheckedChange={checked => onPatch({ barOn: checked })} />
              </label>
              <p className="text-xs leading-5 text-muted-foreground">The bar length follows this percentage. Click the bar itself on the video for blur, dark, thickness and left/right options.</p>
            </>
          )}
          {!edit.image && (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold">Position</span>
                {([
                  { label: "Move text left", dx: -2, dy: 0, Icon: ArrowLeft },
                  { label: "Move text right", dx: 2, dy: 0, Icon: ArrowRight },
                  { label: "Move text up", dx: 0, dy: -2, Icon: ArrowUp },
                  { label: "Move text down", dx: 0, dy: 2, Icon: ArrowDown },
                ] as const).map(({ label, dx, dy, Icon }) => (
                  <Button key={label} type="button" variant="outline" size="icon" className="size-9" title={label} aria-label={label} onClick={() => nudge(dx, dy)}><Icon className="size-4" /></Button>
                ))}
                {hasInlineAdjustments(edit) && (
                  <Button type="button" variant="ghost" size="sm" className="h-9 px-2" onClick={() => onPatch({ textScale: 1, offsetX: 0, offsetY: 0 })}>
                    <RotateCcw className="size-4" />Reset
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant={edit.bold ? "secondary" : "ghost"} size="icon" className="size-10" aria-pressed={edit.bold} aria-label={`${edit.original} bold`} title="Bold"
                  onClick={() => onPatch({ bold: !edit.bold, weight: edit.bold ? 400 : 700 })}><Bold className="size-4" /></Button>
                <label className="flex items-center gap-1.5 text-xs">
                  <input type="color" value={edit.bg} onChange={ev => onPatch({ bg: ev.target.value, enabled: true })}
                    className="h-10 w-10 cursor-pointer rounded border border-input bg-background" title="Background color" aria-label={`Background color for ${edit.original}`} />Background
                </label>
                <label className="flex items-center gap-1.5 text-xs">
                  <input type="color" value={edit.fg} onChange={ev => onPatch({ fg: ev.target.value, enabled: true })}
                    className="h-10 w-10 cursor-pointer rounded border border-input bg-background" title="Text color" aria-label={`Color of ${edit.original}`} />Text
                </label>
                {edit.bgAuto && edit.bg !== edit.bgAuto && (
                  <Button variant="ghost" size="sm" className="h-9 px-2" onClick={() => { if (edit.bgAuto) onPatch({ bg: edit.bgAuto }); }}><RotateCcw className="size-4" />Original bg</Button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>Timing:</span>
                <Button variant="link" size="sm" className="h-8 px-1 font-mono" title="Start from the current time" onClick={() => onTiming("start")}>Start {fmt(edit.start)}</Button>
                <Button variant="link" size="sm" className="h-8 px-1 font-mono" title="End at the current time" onClick={() => onTiming("end")}>End {fmt(edit.end)}</Button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
