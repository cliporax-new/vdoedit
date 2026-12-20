/** Pixel footprint at the selected source-frame position, matching picture clipping. */
export function pictureAreaSize(box: { x: number; y: number; w: number; h: number }, width: number, height: number) {
  return {
    width: Math.max(0, Math.min(width, Math.round((box.x + box.w) * width)) - Math.max(0, Math.round(box.x * width))),
    height: Math.max(0, Math.min(height, Math.round((box.y + box.h) * height)) - Math.max(0, Math.round(box.y * height))),
  };
}