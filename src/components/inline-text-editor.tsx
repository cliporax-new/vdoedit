import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Bold, Check, Hand, ImagePlus, MousePointerClick, RotateCcw, SlidersHorizontal, Trash2, X } from "lucide-react";
import { editImages, type Edit } from "@/lib/text-edit";
import { clampTextScale, hasInlineAdjustments, hitInlineBox, inlineBoxes, nudgeOffset } from "@/lib/inline-edit";
import { BarAdjustmentControls } from "@/components/bar-adjustment-controls";
import { PictureAdjustmentControls } from "@/components/picture-adjustment-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

/**
 * Tap-to-edit boxes over the video. Drawn in source-frame coordinates with
 * preserveAspectRatio, so they sit exactly on the detected text at any
 * displayed size. Boxes hide while the video plays and return on pause, so
 * they never stick to the wrong place during playback.
 */
export function InlineTextOverlay({ videoRef, edits, selectedId, onSelect }: {
  videoRef: RefObject<HTMLVideoElement | null>;
  edits: Edit[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const [frame, setFrame] = useState({ time: 0, width: 0, height: 0, playing: false });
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
  const badgeR = Math.max(9, H * 0.013);
  const tap = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const matrix = e.currentTarget.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    const hit = hitInlineBox(boxes, p.x / W, p.y / H, 14 / Math.max(1, e.currentTarget.clientWidth) * (W / Math.max(1, W)) + 8 / W, 10 / H);
    e.preventDefault();
    videoRef.current?.pause();
    onSelect(hit ? hit.edit.id : null);
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="group" aria-label="Tap a text on the video to edit it"
      data-testid="inline-text-overlay"
      className="absolute inset-0 h-full w-full cursor-pointer touch-manipulation select-none"
      onPointerDown={tap}>
      {boxes.map(({ edit, index, x, y, w, h }) => {
        const selected = edit.id === selectedId;
        const stroke = selected ? "#7C3AED" : edit.enabled ? "#059669" : "#7C3AED";
        return (
          <g key={edit.id} pointerEvents="none">
            <rect x={x * W} y={y * H} width={Math.max(2, w * W)} height={Math.max(2, h * H)} rx={Math.min(6, h * H * 0.25)}
              fill={selected ? "rgba(124,58,237,0.20)" : edit.enabled ? "rgba(5,150,105,0.14)" : "rgba(124,58,237,0.07)"}
              stroke={stroke} strokeOpacity={selected ? 1 : edit.enabled ? 0.9 : 0.55}
              strokeWidth={selected ? 2.5 : 1.5} vectorEffect="non-scaling-stroke" />
            <circle cx={Math.max(badgeR, x * W - badgeR - 2)} cy={y * H + (h * H) / 2} r={badgeR} fill={stroke} stroke="#ffffff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            <text x={Math.max(badgeR, x * W - badgeR - 2)} y={y * H + (h * H) / 2} textAnchor="middle" dominantBaseline="central" fill="#ffffff"
              fontSize={badgeR * 1.05} fontWeight={700} fontFamily="system-ui, sans-serif">{index + 1}</text>
          </g>
        );
      })}
    </svg>
  );
}

type PanelProps = {
  edit: Edit;
  index: number;
  status: string;
  sourceWidth: number;
  sourceHeight: number;
  onPatch: (patch: Partial<Edit>) => void;
  onRemove: () => void;
  onClose: () => void;
  onEditBar: () => void;
  onChangePicture: () => void;
};

/** Edit panel for the text tapped on the video; same state as the side list. */
export function InlineEditPanel({ edit, index, status, sourceWidth, sourceHeight, onPatch, onRemove, onClose, onEditBar, onChangePicture }: PanelProps) {
  const [adjustOpen, setAdjustOpen] = useState(!!edit.bar);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // Desktop: type straight away. Mobile: do not pop the keyboard over the video unasked.
    if (window.matchMedia("(pointer: fine)").matches) { inputRef.current?.focus(); inputRef.current?.select(); }
  }, []);
  const scale = clampTextScale(edit.textScale ?? 1);
  const nudge = (dx: number, dy: number) => onPatch({ ...nudgeOffset(edit, dx, dy, sourceWidth, sourceHeight), enabled: true });
  return (
    <section aria-label={`Edit ${edit.original} on the video`} data-testid="inline-edit-panel"
      className="editor-edit-card mt-3 space-y-3 border-primary/60 p-4 ring-2 ring-primary/25 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-words text-sm font-semibold leading-6">
          <span className="mb-1 flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <span className="grid size-6 place-items-center rounded bg-primary font-bold text-primary-foreground">{String(index + 1).padStart(2, "0")}</span>
            <MousePointerClick className="size-3.5 text-primary" />Editing on video · Original text
          </span>
          {edit.original}
        </p>
        <Button variant="ghost" size="icon" aria-label="Close inline editor" title="Close" onClick={onClose} className="shrink-0"><X className="h-4 w-4" /></Button>
      </div>

      {edit.image ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold">New picture</p>
          <img src={editImages.get(edit.image)?.src} alt="Replacement picture" className="max-h-32 rounded border border-border bg-background object-contain" />
          <Button variant="outline" size="sm" onClick={onChangePicture}><ImagePlus />Change picture</Button>
          <PictureAdjustmentControls {...(edit.picture ? { value: edit.picture } : {})} onChange={picture => onPatch({ picture, enabled: true })} />
          {!edit.picture && <p className="text-xs text-muted-foreground">Zoom and position start from the fitted picture.</p>}
        </div>
      ) : (
        <>
          <label htmlFor={`inline-replacement-${edit.id}`} className="block text-sm font-semibold">Replace with</label>
          <Input id={`inline-replacement-${edit.id}`} ref={inputRef}
            aria-label={`New text for ${edit.original}`}
            value={edit.replacement}
            onChange={(ev) => onPatch({ replacement: ev.target.value, enabled: ev.target.value !== edit.original || edit.enabled })}
            className="editor-replace-input min-h-12 w-full bg-background text-base" />
          {/^inelig/i.test(edit.original.trim()) && <p className="text-xs leading-5 text-muted-foreground">Tip: type <strong className="text-foreground">Eligible</strong> and the red icon becomes a green check automatically.</p>}
          {/^elig/i.test(edit.original.trim()) && !/^inelig/i.test(edit.original.trim()) && <p className="text-xs leading-5 text-muted-foreground">Tip: type <strong className="text-foreground">Ineligible</strong> and the green icon becomes a red cross automatically.</p>}

          <label className="block">
            <span className="flex items-center justify-between gap-2 text-sm font-semibold">
              <span>Text size</span>
              <output className="rounded bg-secondary px-2 py-1 font-mono text-xs text-secondary-foreground">{Math.round(scale * 100)}%</output>
            </span>
            <input aria-label={`Text size for ${edit.original}`} type="range" min={50} max={200} step={5} value={Math.round(scale * 100)}
              onChange={e => onPatch({ textScale: clampTextScale(Number(e.target.value) / 100), enabled: true })}
              className="block h-11 w-full cursor-pointer accent-primary" />
            <span className="flex justify-between gap-2 text-xs text-muted-foreground"><span>Smaller</span><span>100% = original size</span><span>Bigger</span></span>
          </label>
        </>
      )}

      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-y border-border py-2 text-sm">
        <label htmlFor={`inline-enable-${edit.id}`} className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
          <Switch id={`inline-enable-${edit.id}`} checked={edit.enabled} onCheckedChange={checked => onPatch({ enabled: checked })} />Enable edit
        </label>
        <span className={edit.enabled && status.startsWith("Saved") ? "text-success" : "text-muted-foreground"}>{status}</span>
      </div>

      <div>
        <Button variant="ghost" size="sm" aria-expanded={adjustOpen} className="h-11 px-0 font-semibold text-foreground" onClick={() => setAdjustOpen(!adjustOpen)}>
          <SlidersHorizontal className="size-4 text-primary" />Adjust{edit.bar ? " · Bar, blur & position" : " · Position & style"}
        </Button>
        {adjustOpen && (
          <div className="space-y-4 pb-2">
            {edit.bar && !edit.image && (
              <>
                <label htmlFor={`inline-bar-${edit.id}`} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-semibold">
                  Match bar to %
                  <Switch id={`inline-bar-${edit.id}`} checked={edit.barOn !== false} onCheckedChange={checked => onPatch({ barOn: checked })} />
                </label>
                <p className="text-xs leading-5 text-muted-foreground">The fill follows your new percentage; the original bar colour stays the same.</p>
                <Button variant="outline" size="sm" disabled={edit.barOn === false} onClick={onEditBar}><Hand />Edit bar on video</Button>
                <BarAdjustmentControls {...(edit.barAdjustments ? { value: edit.barAdjustments } : {})} disabled={edit.barOn === false}
                  onChange={barAdjustments => onPatch({ barAdjustments, enabled: true })} />
              </>
            )}
            {!edit.image && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">Position</span>
                  {([
                    { label: "Move text left", dx: -2, dy: 0, Icon: ArrowLeft },
                    { label: "Move text right", dx: 2, dy: 0, Icon: ArrowRight },
                    { label: "Move text up", dx: 0, dy: -2, Icon: ArrowUp },
                    { label: "Move text down", dx: 0, dy: 2, Icon: ArrowDown },
                  ] as const).map(({ label, dx, dy, Icon }) => (
                    <Button key={label} type="button" variant="outline" size="icon" className="size-11" title={label} aria-label={label} onClick={() => nudge(dx, dy)}><Icon className="size-4" /></Button>
                  ))}
                  {hasInlineAdjustments(edit) && (
                    <Button type="button" variant="ghost" size="sm" className="h-11" onClick={() => onPatch({ textScale: 1, offsetX: 0, offsetY: 0 })}>
                      <RotateCcw />Reset size & position
                    </Button>
                  )}
                </div>
                <p className="text-xs leading-5 text-muted-foreground">Arrows move the replacement by 2 pixels. The original text underneath stays covered.</p>
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant={edit.bold ? "secondary" : "ghost"} size="icon" aria-pressed={edit.bold} aria-label={`${edit.original} bold`} title="Bold"
                    onClick={() => onPatch({ bold: !edit.bold, weight: edit.bold ? 400 : 700 })}><Bold /></Button>
                  <label className="flex items-center gap-2 text-xs">
                    <input type="color" value={edit.bg} onChange={(ev) => onPatch({ bg: ev.target.value, enabled: true })}
                      className="h-11 w-11 cursor-pointer rounded border border-input bg-background" title="Background color" aria-label={`Background color for ${edit.original}`} />Background
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input type="color" value={edit.fg} onChange={(ev) => onPatch({ fg: ev.target.value, enabled: true })}
                      className="h-11 w-11 cursor-pointer rounded border border-input bg-background" title="Text color" aria-label={`Color of ${edit.original}`} />Text colour
                  </label>
                  {edit.bgAuto && edit.bg !== edit.bgAuto && (
                    <Button variant="ghost" size="sm" onClick={() => { if (edit.bgAuto) onPatch({ bg: edit.bgAuto }); }}><RotateCcw />Restore original background</Button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="default" size="sm" className="h-11" onClick={onClose}><Check />Done</Button>
        <Button variant="ghost" size="sm" className="h-11 text-muted-foreground hover:text-destructive" onClick={onRemove}>
          <Trash2 className="h-4 w-4" />Remove this edit
        </Button>
        <span className="text-xs text-muted-foreground">Tap another text on the video to edit it. Press Save when all edits are ready.</span>
      </div>
    </section>
  );
}
