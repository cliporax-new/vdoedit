import { barBounds } from "./bar-gestures";
import { parsePercent, posAt, type Edit } from "./text-edit";
import { distanceToCurve, isGraphCurveShape } from "./graph-edit";

/**
 * Pure helpers for tap-to-edit on the video itself. The overlay draws in
 * source-frame coordinates (SVG viewBox), so boxes scale with the displayed
 * video and letterboxing is handled by preserveAspectRatio.
 */

export type InlineBox = { edit: Edit; index: number; x: number; y: number; w: number; h: number };

/** Boxes visible at time t, at their tracked/detected spot. Largest first so small boxes stay tappable on top. */
export function inlineBoxes(edits: Edit[], t: number): InlineBox[] {
  return edits
    .filter(edit => !edit.graph && !edit.image)
    .map((edit, index) => {
      const pos = posAt(edit, t);
      return pos ? { edit, index, x: pos.x, y: pos.y, w: edit.w, h: edit.h } : null;
    })
    .filter((b): b is InlineBox => b !== null)
    .sort((a, b) => b.w * b.h - a.w * a.h);
}

/** Smallest box containing the point (fractions), with a forgiving pad for fingers. */
export function hitInlineBox(boxes: InlineBox[], x: number, y: number, padX = 0.015, padY = 0.01): InlineBox | null {
  const hits = boxes.filter(b => x >= b.x - padX && x <= b.x + b.w + padX && y >= b.y - padY && y <= b.y + b.h + padY);
  return hits.sort((a, b) => a.w * a.h - b.w * b.h)[0] ?? null;
}

export type InlineTargetKind = "text" | "bar" | "graph";
export type InlineBarBox = { edit: Edit; index: number; x: number; y: number; w: number; h: number };

/** Progress-bar tracks visible at time t, as frame fractions for the same overlay. */
export function inlineBarBoxes(edits: Edit[], t: number, width: number, height: number): InlineBarBox[] {
  if (!width || !height) return [];
  return edits.flatMap((edit, index) => {
    if (!edit.bar) return [];
    // barBounds hides a bar whose match is off; in edit mode it must stay
    // tappable so clicking it can turn matching back on.
    const bounds = barBounds({ ...edit, barOn: true }, t, width, height);
    return bounds ? [{ edit, index, x: bounds.x / width, y: bounds.y / height, w: bounds.w / width, h: bounds.h / height }] : [];
  });
}

/**
 * One tap target for text and bars: an exact text hit wins (the percentage
 * label opens the text editor), otherwise the bar track — with a generous
 * vertical pad so a thin bar is easy to tap — opens the bar editor.
 */
export function hitInlineTarget(
  boxes: InlineBox[], bars: InlineBarBox[], x: number, y: number,
  padX = 0.015, padY = 0.01, barPadY = 0.025,
): { kind: InlineTargetKind; edit: Edit } | null {
  const text = hitInlineBox(boxes, x, y, Math.min(padX, 0.008), Math.min(padY, 0.006));
  if (text) return { kind: "text", edit: text.edit };
  const barHits = bars.filter(b => x >= b.x - padX && x <= b.x + b.w + padX && y >= b.y - barPadY && y <= b.y + b.h + barPadY);
  const bar = barHits.sort((a, b) =>
    Math.abs(y - (a.y + a.h / 2)) - Math.abs(y - (b.y + b.h / 2)))[0];
  if (bar) return { kind: "bar", edit: bar.edit };
  const paddedText = hitInlineBox(boxes, x, y, padX, padY);
  return paddedText ? { kind: "text", edit: paddedText.edit } : null;
}

export const clampPercent = (value: number) => Math.min(100, Math.max(0, value));

/** The percentage a bar edit currently shows, from its one shared edit state. */
export function barPercentValue(edit: Edit): number {
  const plain = /^\s*-?\d+(?:[.,]\d+)?\s*$/.test(edit.replacement)
    ? parseFloat(edit.replacement.replace(",", ".")) : null;
  return clampPercent(parsePercent(edit.replacement) ?? plain ?? parsePercent(edit.original) ?? 0);
}

/** What the bar popup's percentage field shows (no % sign; the field adds it). */
export function percentInputValue(edit: Edit): string {
  const raw = edit.replacement.replace(/%\s*$/, "").trim();
  return /^-?\d+(?:[.,]\d*)?$/.test(raw) && parsePercent(edit.original) !== null
    ? raw : String(barPercentValue(edit));
}

/**
 * Typing in the bar popup writes the same replacement the percentage text
 * shows, so text, bar length, Save and Export can never disagree.
 * A trailing decimal point is kept while typing ("82." stays editable).
 */
export function percentReplacement(raw: string): string | null {
  const cleaned = raw.replace(/%\s*$/, "").trim().replace(",", ".");
  if (!/^\d+(?:\.\d*)?$/.test(cleaned)) return null;
  return `${cleaned}%`;
}

/** Final form on Done: clamped, no trailing zeros ("82.50" -> "82.5%"). */
export function normalizePercentReplacement(raw: string): string | null {
  const value = parsePercent(raw) ?? (/^\s*-?\d+(?:[.,]\d+)?\s*$/.test(raw)
    ? parseFloat(raw.replace(",", ".")) : null);
  if (value === null || !Number.isFinite(value)) return null;
  return `${Math.round(clampPercent(value) * 10) / 10}%`;
}

export const clampTextScale = (scale: number) => Math.min(2, Math.max(0.5, Math.round(scale * 100) / 100));

/** Nudge step: 2 source pixels, stored as frame fractions so preview/export agree at any size. */
export function nudgeOffset(edit: Edit, dxPx: number, dyPx: number, sourceWidth: number, sourceHeight: number) {
  const clamp = (v: number) => Math.min(0.25, Math.max(-0.25, Math.round(v * 100000) / 100000));
  return {
    offsetX: clamp((edit.offsetX ?? 0) + (sourceWidth > 0 ? dxPx / sourceWidth : 0)),
    offsetY: clamp((edit.offsetY ?? 0) + (sourceHeight > 0 ? dyPx / sourceHeight : 0)),
  };
}

export const hasInlineAdjustments = (edit: Edit) =>
  (edit.textScale !== undefined && edit.textScale !== 1) || !!edit.offsetX || !!edit.offsetY;

/** The rect the video picture actually occupies inside its container (object-contain letterbox). */
export function displayedVideoRect(containerW: number, containerH: number, videoW: number, videoH: number) {
  if (!containerW || !containerH || !videoW || !videoH) return { x: 0, y: 0, w: containerW, h: containerH };
  const scale = Math.min(containerW / videoW, containerH / videoH);
  const w = videoW * scale, h = videoH * scale;
  return { x: (containerW - w) / 2, y: (containerH - h) / 2, w, h };
}

/**
 * Where the small floating editor sits: right beside the tapped text, below it
 * when there is room, above it near the bottom edge, always clamped inside
 * the video container so it never spills out.
 */
export function popupPlacement(
  box: { x: number; y: number; w: number; h: number },
  containerW: number, containerH: number, videoW: number, videoH: number,
  popupW: number, popupH: number,
) {
  const rect = displayedVideoRect(containerW, containerH, videoW, videoH);
  const bx = rect.x + box.x * rect.w;
  const by = rect.y + box.y * rect.h;
  const bh = box.h * rect.h;
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  const left = clamp(bx, 8, containerW - popupW - 8);
  const below = by + bh + 8;
  const above = by - popupH - 8;
  const top = below + popupH <= containerH - 8 ? below
    : above >= 8 ? above
    : clamp(below, 8, containerH - popupH - 8);
  return { left, top };
}

/**
 * Keep a popup fully inside the visible screen, not just inside its video
 * container: on desktop the viewer can be taller than the viewport, so a
 * container-clamped popup at the container bottom is cut off below the fold
 * (Emma's "Bending graph curve" popup). `top` is container-relative;
 * `parentTop` is the container's viewport offset.
 */
export function popupViewportClamp(top: number, parentTop: number, popupH: number, viewportH: number): number {
  if (!viewportH) return top;
  const lo = 8 - parentTop;
  const hi = viewportH - 8 - Math.min(popupH, Math.max(0, viewportH - 16)) - parentTop;
  return Math.min(Math.max(top, lo), Math.max(lo, hi));
}

/** Graph boxes visible at time t, at their tracked/detected spot. */
export function inlineGraphBoxes(edits: Edit[], t: number): InlineBox[] {
  return edits
    .map((edit, index) => {
      // A flat recorded shape is a percentage bar mistaken for a graph
      // (older detection); never show its green box or grab it as a curve.
      if (!edit.graph || !isGraphCurveShape(edit.graph.originalPoints)) return null;
      const pos = posAt(edit, t);
      return pos ? { edit, index, x: pos.x, y: pos.y, w: edit.w, h: edit.h } : null;
    })
    .filter((b): b is InlineBox => b !== null);
}

/**
 * Clicking a curve itself selects that curve — solid or dotted, whichever
 * the tap landed nearest (generous pad for fingers). Axis labels inside
 * the graph box still open their own text editor instead.
 */
export function hitGraphBox(graphs: InlineBox[], x: number, y: number, padY = 0.035): InlineBox | null {
  let best: { box: InlineBox; dist: number } | null = null;
  for (const b of graphs) {
    if (!b.edit.graph) continue;
    const local = { x: (x - b.x) / Math.max(1e-6, b.w), y: (y - b.y) / Math.max(1e-6, b.h) };
    if (local.x < -0.05 || local.x > 1.05 || local.y < -0.1 || local.y > 1.1) continue;
    const near = distanceToCurve(b.edit.graph.points, local, b.w / Math.max(1e-6, b.h));
    const distFrame = near.dist * b.h;
    if (distFrame <= padY && (!best || distFrame < best.dist)) best = { box: b, dist: distFrame };
  }
  return best?.box ?? null;
}

/**
 * One tap, one owner, in this order: exact text, exact bar, graph curve,
 * then padded text/bar. A bar click must open the bar popup even when a
 * graph box overlaps the bar area, and a curve click must bend the curve
 * even though bars sit below it in the same frame (Emma's Reel insights
 * frame has the retention curve above five percentage bars).
 */
export function hitInlineOrGraph(
  boxes: InlineBox[], bars: InlineBarBox[], graphs: InlineBox[],
  x: number, y: number, padX = 0.015, padY = 0.01, barPadY = 0.025, graphPadY = 0.035,
): { kind: InlineTargetKind; edit: Edit } | null {
  const text = hitInlineBox(boxes, x, y, Math.min(padX, 0.008), Math.min(padY, 0.006));
  if (text) return { kind: "text", edit: text.edit };
  const exactBarPadY = Math.min(barPadY * 0.4, 0.012);
  const barHits = bars.filter(b => x >= b.x - padX * 0.6 && x <= b.x + b.w + padX * 0.6
    && y >= b.y - exactBarPadY && y <= b.y + b.h + exactBarPadY);
  const bar = barHits.sort((a, b) =>
    Math.abs(y - (a.y + a.h / 2)) - Math.abs(y - (b.y + b.h / 2)))[0];
  if (bar) return { kind: "bar", edit: bar.edit };
  const graph = hitGraphBox(graphs, x, y, graphPadY);
  if (graph) return { kind: "graph", edit: graph.edit };
  return hitInlineTarget(boxes, bars, x, y, padX, padY, barPadY);
}
