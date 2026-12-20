export type PictureAdjustments = {
  /** Horizontal centre offset, as a percentage of the selected area's width. */
  x: number;
  /** Vertical centre offset, as a percentage of the selected area's height. */
  y: number;
  /** Percentage of the size that fits the whole picture inside the selected area. */
  zoom: number;
};

export const DEFAULT_PICTURE_ADJUSTMENTS: PictureAdjustments = { x: 0, y: 0, zoom: 100 };

const bounded = (value: number | undefined, fallback: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.max(min, Math.min(max, value ?? fallback)) : fallback;

export function resolvePictureAdjustments(value?: Partial<PictureAdjustments>): PictureAdjustments {
  return {
    x: bounded(value?.x, 0, -50, 50),
    y: bounded(value?.y, 0, -50, 50),
    zoom: bounded(value?.zoom, 100, 25, 300),
  };
}

/** Layout relative to the selected area. The renderer clips this to that area. */
export function pictureLayout(
  areaWidth: number,
  areaHeight: number,
  imageWidth: number,
  imageHeight: number,
  value?: Partial<PictureAdjustments>,
) {
  const settings = resolvePictureAdjustments(value);
  const fit = Math.min(areaWidth / Math.max(1, imageWidth), areaHeight / Math.max(1, imageHeight));
  const scale = fit * settings.zoom / 100;
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return {
    x: areaWidth * (.5 + settings.x / 100) - width / 2,
    y: areaHeight * (.5 + settings.y / 100) - height / 2,
    width,
    height,
  };
}
