import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DEFAULT_BAR_ADJUSTMENTS, resolveBarAdjustments, type BarAdjustments } from "@/lib/bar-adjustments";

export function BarAdjustmentControls({ value, onChange, disabled }: { value?: Partial<BarAdjustments>; onChange: (value: BarAdjustments) => void; disabled: boolean }) {
  const settings = resolveBarAdjustments(value);
  const set = (key: keyof BarAdjustments, n: number) => onChange(resolveBarAdjustments({ ...settings, [key]: n }));
  return <section aria-label="Bar adjustments" className="border-t border-border pt-4 text-sm">
    <h3 className="flex items-center gap-2 font-bold text-foreground">Bar adjustments <span className="text-xs font-medium text-primary">Optional</span></h3>
    <p className="mt-1 text-xs leading-5 text-muted-foreground">Keep the original colour. Adjust only the bar, not the percentage text.</p>
    <fieldset disabled={disabled} className="mt-4 min-w-0 space-y-4 disabled:opacity-50">
      {([
        { key: "brightness", label: "Brightness", min: 25, max: 200, step: 1, unit: "%", low: "Darker", high: "Brighter" },
        { key: "blur", label: "Blur", min: 0, max: 8, step: .1, unit: " px", low: "Original softness", high: "More blur" },
        { key: "thickness", label: "Thickness", min: 25, max: 250, step: 1, unit: "%", low: "Thinner", high: "Thicker" },
      ] as const).map(({ key, label, min, max, step, unit, low, high }) => <label key={key} className="block">
        <span className="flex items-center justify-between gap-2 font-semibold"><span>{label}</span><output className="rounded bg-secondary px-2 py-1 font-mono text-xs text-secondary-foreground">{settings[key]}{unit}</output></span>
        <input aria-label={`Bar ${label.toLowerCase()}`} type="range" min={min} max={max} step={step} value={settings[key]} onChange={e => set(key, Number(e.target.value))} className="block h-11 w-full cursor-pointer accent-primary" />
        <span className="flex justify-between gap-2 text-xs text-muted-foreground"><span>{low}</span><span>{high}</span></span>
      </label>)}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>Position</span><output className="font-mono">X {settings.x} · Y {settings.y} px</output>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {([
          { label: "Move bar left", key: "x", delta: -1, Icon: ArrowLeft },
          { label: "Move bar right", key: "x", delta: 1, Icon: ArrowRight },
          { label: "Move bar up", key: "y", delta: -1, Icon: ArrowUp },
          { label: "Move bar down", key: "y", delta: 1, Icon: ArrowDown },
        ] as const).map(({ label, key, delta, Icon }) => <Button key={label} type="button" variant="outline" size="icon" className="size-11" title={label} aria-label={label} onClick={() => set(key, settings[key] + delta)}><Icon className="size-4" /></Button>)}
        <Button type="button" variant="ghost" size="icon" className="ml-auto size-11" title="Reset bar adjustments" aria-label="Reset bar adjustments" onClick={() => onChange({ ...DEFAULT_BAR_ADJUSTMENTS })}><RotateCcw className="size-4" /></Button>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">Arrows move the bar by 1 pixel. Reset restores its original look. Save after adjusting.</p>
    </fieldset>
  </section>;
}