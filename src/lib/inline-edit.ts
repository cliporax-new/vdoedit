import { posAt, type Edit } from "./text-edit";

/**
 * Pure helpers for tap-to-edit on the video itself. The overlay draws in
 * source-frame coordinates (SVG viewBox), so boxes scale with the displayed
 * video and letterboxing is handled by preserveAspectRatio.
 */

export type InlineBox = { edit: Edit; index: number; x: number; y: number; w: number; h: number };

/** Boxes visible at time t, at their tracked/detected spot. Largest first so small boxes stay tappable on top. */
export function inlineBoxes(edits: Edit[], t: number): InlineBox[] {
  return edits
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
