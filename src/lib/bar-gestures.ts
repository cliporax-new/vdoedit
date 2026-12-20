import { resolveBarAdjustments, type BarAdjustments } from "./bar-adjustments";
import { posAt, type Edit } from "./text-edit";

export type Point = { x: number; y: number };
export function barBounds(edit: Edit, time: number, width: number, height: number) {
  const pos = posAt(edit, time), bar = edit.bar;
  if (!pos || !bar || edit.barOn === false || time < edit.start || time > edit.end) return null;
  const settings = resolveBarAdjustments(edit.barAdjustments);
  const h = bar.h * height * settings.thickness / 100;
  return { x: (pos.x + bar.dx0) * width + settings.x,
    y: (pos.y + bar.dy + bar.h / 2) * height + settings.y - h / 2,
    w: (bar.dx1 - bar.dx0) * width, h };
}

/** Pointer coordinates are source pixels, so letterboxing and phone DPR cannot shift edits. */
export function dragBar(settings: BarAdjustments, start: Point, end: Point) {
  return resolveBarAdjustments({ ...settings, x: settings.x + end.x - start.x, y: settings.y + end.y - start.y });
}
export function pinchBar(settings: BarAdjustments, a: Point, b: Point, nextA: Point, nextB: Point) {
  const distance = Math.hypot(b.x - a.x, b.y - a.y);
  if (distance < 1) return settings;
  return resolveBarAdjustments({ ...settings,
    x: settings.x + (nextA.x + nextB.x - a.x - b.x) / 2,
    y: settings.y + (nextA.y + nextB.y - a.y - b.y) / 2,
    thickness: settings.thickness * Math.hypot(nextB.x - nextA.x, nextB.y - nextA.y) / distance });
}
export function resizeBar(settings: BarAdjustments, baseHeight: number, dy: number, edge: "top" | "bottom") {
  if (baseHeight <= 0) return settings;
  return resolveBarAdjustments({ ...settings, thickness: settings.thickness + (edge === "top" ? -1 : 1) * dy * 200 / baseHeight });
}