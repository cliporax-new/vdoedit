import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { pictureAreaSize } from "@/lib/picture-area-size";

export function PictureAreaSize({ box, sourceWidth, sourceHeight }: { box: { x: number; y: number; w: number; h: number }; sourceWidth: number; sourceHeight: number }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const size = pictureAreaSize(box, sourceWidth, sourceHeight);
  if (!size.width || !size.height) return null;
  const dimensions = `${size.width} × ${size.height} px`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${size.width} x ${size.height} px (width x height)`);
      setCopied(dimensions); setError(false);
    } catch { setError(true); }
  };
  return <div className="min-w-0 space-y-1">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><p className="text-xs font-medium text-muted-foreground">Selected area · Width × Height</p><output aria-label="Selected area pixel size" className="font-mono text-base font-semibold text-primary">{dimensions}</output></div>
      <Button type="button" variant="outline" size="sm" onClick={() => { void copy(); }} aria-label="Copy picture dimensions"><span>{copied === dimensions ? <Check className="size-4" /> : <Copy className="size-4" />}</span>{copied === dimensions ? "Copied" : "Copy size"}</Button>
    </div>
    {error && <p role="alert" className="text-xs text-destructive">Could not copy. Select the dimensions above and copy them.</p>}
  </div>;
}