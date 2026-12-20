import { useId } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DEFAULT_PICTURE_ADJUSTMENTS, resolvePictureAdjustments, type PictureAdjustments } from "@/lib/picture-adjustments";

export function PictureAdjustmentControls({ value, onChange, disabled }: { value?: Partial<PictureAdjustments>; onChange: (value: PictureAdjustments) => void; disabled?: boolean }) {
  const zoomId = useId();
  const settings = resolvePictureAdjustments(value);
  const set = (key: keyof PictureAdjustments, next: number) => onChange(resolvePictureAdjustments({ ...settings, [key]: next }));
  const directions = [
    { label: "Move picture up", key: "y", delta: -1, Icon: ArrowUp },
    { label: "Move picture left", key: "x", delta: -1, Icon: ArrowLeft },
    { label: "Move picture right", key: "x", delta: 1, Icon: ArrowRight },
    { label: "Move picture down", key: "y", delta: 1, Icon: ArrowDown },
  ] as const;

  return <section aria-label="Picture position and zoom" className="space-y-4 border-t border-border pt-4 text-sm">
    <div>
      <h3 className="font-bold text-foreground">Picture position & zoom</h3>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">Move or resize the picture inside the selected area only. Nothing spills outside it; empty space stays white by default.</p>
    </div>
    <fieldset disabled={disabled} className="min-w-0 space-y-4 disabled:opacity-50">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">Position</span>
        <output aria-live="polite" className="rounded bg-secondary px-2 py-1 font-mono text-xs text-secondary-foreground">X {settings.x}% · Y {settings.y}%</output>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {directions.map(({ label, key, delta, Icon }) => <Button key={label} type="button" variant="outline" size="icon" className="size-11 w-full" title={label} aria-label={label} onClick={() => set(key, settings[key] + delta)}><Icon className="size-4" /></Button>)}
      </div>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={zoomId} className="font-semibold">Picture size</label>
          <output aria-live="polite" className="rounded bg-secondary px-2 py-1 font-mono text-xs text-secondary-foreground">{settings.zoom}%</output>
        </div>
        <div className="mt-2 grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2">
          <Button type="button" variant="outline" size="icon" className="size-11" title="Zoom picture out" aria-label="Zoom picture out" onClick={() => set("zoom", settings.zoom - 1)}><ZoomOut className="size-4" /></Button>
          <input id={zoomId} aria-label="Picture zoom" type="range" min={25} max={300} step={1} value={settings.zoom} onChange={event => set("zoom", Number(event.target.value))} className="block h-11 w-full cursor-pointer accent-primary" />
          <Button type="button" variant="outline" size="icon" className="size-11" title="Zoom picture in" aria-label="Zoom picture in" onClick={() => set("zoom", settings.zoom + 1)}><ZoomIn className="size-4" /></Button>
        </div>
        <div className="flex justify-between gap-2 text-xs text-muted-foreground"><span>Smaller</span><span>Larger</span></div>
      </div>
      <Button type="button" variant="ghost" size="sm" className="h-10 px-0" onClick={() => onChange({ ...DEFAULT_PICTURE_ADJUSTMENTS })}><RotateCcw className="size-4" />Reset picture position & size</Button>
      <p className="text-xs leading-5 text-muted-foreground">Arrows move by 1% of the selected area. Check the preview, then click Save; position and zoom changes reuse the existing video scan.</p>
    </fieldset>
  </section>;
}
