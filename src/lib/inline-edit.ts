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
