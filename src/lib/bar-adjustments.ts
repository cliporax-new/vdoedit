/** Pixel offsets/blur use the source recording's resolution, not CSS preview size. */
export type BarAdjustments = { brightness: number; blur: number; thickness: number; x: number; y: number };
export const DEFAULT_BAR_ADJUSTMENTS: BarAdjustments = { brightness: 100, blur: 0, thickness: 100, x: 0, y: 0 };
export function resolveBarAdjustments(value?: Partial<BarAdjustments>): BarAdjustments {
  const bounded = (v: number | undefined, fallback: number, min: number, max: number) => Number.isFinite(v) ? Math.max(min, Math.min(max, v ?? fallback)) : fallback;
  return {
    brightness: bounded(value?.brightness, 100, 25, 200),
    blur: bounded(value?.blur, 0, 0, 8),
    thickness: bounded(value?.thickness, 100, 25, 250),
    x: bounded(value?.x, 0, -80, 80), y: bounded(value?.y, 0, -80, 80),
  };
}