import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Bold, Check, Hand, ImagePlus, Minus, Plus, RotateCcw, SlidersHorizontal, Trash2, X } from "lucide-react";
import { editImages, type Edit } from "@/lib/text-edit";
import { clampTextScale, hasInlineAdjustments, hitInlineBox, inlineBoxes, nudgeOffset, popupPlacement } from "@/lib/inline-edit";
import { BarAdjustmentControls } from "@/components/bar-adjustment-controls";
import { PictureAdjustmentControls } from "@/components/picture-adjustment-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

/**
 * Edit mode on the video itself: every detected text gets only a faint dotted
 * outline — no numbers, no badges, the video stays clean. Hover makes the
 * outline clearer, the tapped text is solid, an edit that is on is green.
 * Outlines hide while the video plays and return on pause.
 */
export function InlineTextOverlay({ videoRef, edits, selectedId, onSelect }: {
  videoRef: RefObject<HTMLVideoElement | null>;
  edits: Edit[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const [frame, setFrame] = useState({ time: 0, width: 0, height: 0, playing: false });
  const [hoverId, setHoverId] = useState<string | null>(null);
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
  if (!boxes.length) return null;
  const W = frame.width, H = frame.height;
  const hitAt = (e: PointerEvent<SVGSVGElement>) => {
    const matrix = e.currentTarget.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    return hitInlineBox(boxes, p.x / W, p.y / H, 14 / Math.max(1, e.currentTarget.clientWidth) + 8 / W, 10 / H);
  };
  const tap = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const hit = hitAt(e);
    e.preventDefault();
    videoRef.current?.pause();
    onSelect(hit ? hit.edit.id : null);
  };
  const hover = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType !== "mouse") return;
    const hit = hitAt(e);
    setHoverId(prev => (prev === (hit?.edit.id ?? null) ? prev : hit?.edit.id ?? null));
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="group" aria-label="Click a text on the video to edit it"
      data-testid="inline-text-overlay"
      className="absolute inset-0 h-full w-full touch-manipulation select-none"
      style={{ cursor: hoverId ? "pointer" : "default" }}
      onPointerDown={tap} onPointerMove={hover} onPointerLeave={() => setHoverId(null)}>
      {boxes.map(({ edit, x, y, w, h }) => {
        const selected = edit.id === selectedId;
        const hovered = edit.id === hoverId;
        const stroke = selected ? "#7C3AED" : edit.enabled ? "#059669" : "#7C3AED";
        return (
          <rect key={edit.id} pointerEvents="none"
            x={x * W} y={y * H} width={Math.max(2, w * W)} height={Math.max(2, h * H)} rx={Math.min(5, h * H * 0.25)}
            fill={selected ? "rgba(124,58,237,0.18)" : edit.enabled ? "rgba(5,150,105,0.10)" : hovered ? "rgba(124,58,237,0.10)" : "rgba(124,58,237,0.03)"}
            stroke={stroke}
            strokeOpacity={selected ? 1 : hovered ? 0.95 : edit.enabled ? 0.75 : 0.5}
            strokeWidth={selected ? 2 : hovered ? 1.5 : 1}
            strokeDasharray={selected ? undefined : "4 3"}
            vectorEffect="non-scaling-stroke" />
        );
      })}
    </svg>
  );
}

type PopupProps = {
  edit: Edit;
  status: string;
  sourceWidth: number;
  sourceHeight: number;
  videoRef: RefObject<HTMLVideoElement | null>;
  onPatch: (patch: Partial<Edit>) => void;
  onRemove: () => void;
  onClose: () => void;
  onEditBar: () => void;
  onChangePicture: () => void;
  onTiming: (which: "start" | "end") => void;
};

/**
 * The small floating editor that opens right beside the tapped text, inside
 * the video. Type, Done, click the next text, repeat — then Save once.
 * Everything the old side list had lives in here under Adjust.
 */
export function InlineEditPopup({ edit, status, sourceWidth, sourceHeight, videoRef, onPatch, onRemove, onClose, onEditBar, onChangePicture, onTiming }: PopupProps) {
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [box, setBox] = useState({ cw: 0, ch: 0, ph: 230, t: 0 });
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
      const next = { cw: parent.clientWidth, ch: parent.clientHeight, ph: el.offsetHeight, t: videoRef.current?.currentTime ?? prev.t };
      return next.cw === prev.cw && next.ch === prev.ch && next.ph === prev.ph && next.t === prev.t ? prev : next;
    });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(parent); ro.observe(el);
    const v = videoRef.current;
    v?.addEventListener("seeked", measure);
    return () => { ro.disconnect(); v?.removeEventListener("seeked", measure); };
  }, [videoRef, adjustOpen]);

  const spot = inlineBoxes([edit], box.t)[0] ?? { x: edit.x, y: edit.y, w: edit.w, h: edit.h };
  const popupW = Math.min(340, Math.max(240, box.cw - 16));
  const pos = box.cw && box.ch
    ? popupPlacement(spot, box.cw, box.ch, sourceWidth || 16, sourceHeight || 9, popupW, Math.min(box.ph, Math.max(160, box.ch - 16)))
    : { left: 8, top: 8 };
  const scale = clampTextScale(edit.textScale ?? 1);
  const setScale = (next: number) => onPatch({ textScale: clampTextScale(next), enabled: true });
  const nudge = (dx: number, dy: number) => onPatch({ ...nudgeOffset(edit, dx, dy, sourceWidth, sourceHeight), enabled: true });

  return (
    <div ref={popupRef} role="dialog" aria-label={`Edit ${edit.original}`} data-testid="inline-edit-popup"
      className="absolute z-20 space-y-2.5 overflow-y-auto rounded-xl border border-primary/40 bg-background p-3 shadow-2xl backdrop-blur"
      style={{ left: pos.left, top: pos.top, width: popupW, maxHeight: box.ch ? Math.max(180, box.ch - 16) : undefined }}
      onPointerDown={e => e.stopPropagation()}
      onKeyDown={e => { if (e.key === "Escape") onClose(); }}>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-xs font-medium text-muted-foreground" title={edit.original}>
          Editing · <span className="font-semibold text-foreground">{edit.original}</span>
        </p>
        <div className="flex shrink-0 items-center">
          <Button variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-destructive" aria-label={`Remove ${edit.original}`} title="Remove this edit" onClick={onRemove}><Trash2 className="size-4" /></Button>
          <Button variant="ghost" size="icon" className="size-8" aria-label="Close editor" title="Close" onClick={onClose}><X className="size-4" /></Button>
        </div>
      </div>

      {edit.image ? (
        <div className="space-y-2">
          <img src={editImages.get(edit.image)?.src} alt="Replacement picture" className="max-h-24 rounded border border-border bg-background object-contain" />
          <Button variant="outline" size="sm" className="h-10" onClick={onChangePicture}><ImagePlus />Change picture</Button>
          <PictureAdjustmentControls {...(edit.picture ? { value: edit.picture } : {})} onChange={picture => onPatch({ picture, enabled: true })} />
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <Input ref={inputRef} aria-label={`New text for ${edit.original}`} placeholder="Replace with…"
              value={edit.replacement}
              onChange={ev => onPatch({ replacement: ev.target.value, enabled: ev.target.value !== edit.original || edit.enabled })}
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); onClose(); } }}
              className="editor-replace-input min-h-11 min-w-0 flex-1 bg-background text-base" />
            <Button size="icon" className="size-11 shrink-0" aria-label="Done editing this text" title="Done" onClick={onClose}><Check className="size-5" /></Button>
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
        <Button variant="ghost" size="sm" aria-expanded={adjustOpen} className="h-9 px-2 font-semibold" onClick={() => setAdjustOpen(!adjustOpen)}>
          <SlidersHorizontal className="size-4 text-primary" />Adjust
        </Button>
      </div>

      {adjustOpen && (
        <div className="space-y-3 border-t border-border pt-2.5">
          {edit.bar && !edit.image && (
            <>
              <label htmlFor={`popup-bar-${edit.id}`} className="flex cursor-pointer items-center justify-between gap-3 text-sm font-semibold">
                Match bar to %
                <Switch id={`popup-bar-${edit.id}`} checked={edit.barOn !== false} onCheckedChange={checked => onPatch({ barOn: checked })} />
              </label>
              <Button variant="outline" size="sm" className="h-10" disabled={edit.barOn === false} onClick={onEditBar}><Hand />Edit bar on video</Button>
              <BarAdjustmentControls {...(edit.barAdjustments ? { value: edit.barAdjustments } : {})} disabled={edit.barOn === false}
                onChange={barAdjustments => onPatch({ barAdjustments, enabled: true })} />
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
