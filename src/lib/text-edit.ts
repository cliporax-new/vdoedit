import { openTrackingFrames } from "./tracking-frames";
import { compileTextMatcher } from "./text-matcher";
import { resolveBarAdjustments, type BarAdjustments } from "./bar-adjustments";
import { pictureLayout, type PictureAdjustments } from "./picture-adjustments";
import { drawGraphCurve, eraseGraphCurve, type GraphEditData } from "./graph-edit";

export type { GraphEditData, GraphPoint } from "./graph-edit";

export type Edit = {
  id: string;
  original: string;
  replacement: string;
  x: number; y: number; w: number; h: number;
  start: number; end: number;
  bg: string; fg: string;
  /** Background sampled at detection; a different `bg` means the user chose a flat fill. */
  bgAuto?: string;
  bold: boolean;
  /** Measured font weight (400-700) of the original text; bold is the coarse toggle. */
  weight?: number;
  /** Safe horizontal space up to the next detected label, in source-frame units. */
  maxWidth?: number;
  enabled: boolean;
  track?: TrackPoint[] | undefined;
  /** Geometry/template identity of the last successful scan; text/style changes reuse it. */
  trackKey?: string;
  /** time of the frame the text was detected in (template source) */
  t0?: number;
  /** Telegram occurrence context helps distinguish identical labels in different rows. */
  context?: { x: number; y: number; w: number; h: number } | undefined;
  /** Progress bar beside a percentage; redrawn to the new value when barOn. */
  bar?: Bar | undefined;
  barOn?: boolean;
  barAdjustments?: BarAdjustments;
  /** User size adjustment from the inline editor; 1 (or absent) keeps the original letter height. */
  textScale?: number;
  /** User position nudge in source-frame fractions; absent/0 keeps the detected spot. */
  offsetX?: number;
  offsetY?: number;
  /** Key of an uploaded picture that covers this area instead of text (see editImages). */
  image?: string;
  /** Position and zoom within the selected picture area; never changes its tracking geometry. */
  picture?: PictureAdjustments;
  /** Graph-curve edit covering this box; points are fractions of the box. */
  graph?: GraphEditData;
};

/** Uploaded replacement pictures, keyed by Edit.image. Kept out of Edit so signatures stay small. */
export const editImages = new Map<string, HTMLImageElement>();
export function loadEditImage(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { const key = crypto.randomUUID(); editImages.set(key, img); resolve(key); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("This picture could not be opened. Try a PNG or JPG.")); };
    img.src = url;
  });
}

type Box = { x: number; y: number; w: number; h: number };
const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const hex = (c: readonly number[]) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** Most common (quantized) colour of an RGBA block: the background behind the text. */
export function dominantColor(d: Uint8ClampedArray | number[], w: number, x0 = 0, y0 = 0, x1 = w, y1 = d.length / 4 / w): [number, number, number] {
  const bins = new Map<number, [number, number, number, number]>();
  let best: [number, number, number, number] = [0, 255, 255, 255];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * w + x) * 4;
    const r = d[i] ?? 0, g = d[i + 1] ?? 0, b = d[i + 2] ?? 0;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const bin = bins.get(key) ?? [0, 0, 0, 0];
    bin[0]++; bin[1] += r; bin[2] += g; bin[3] += b;
    bins.set(key, bin);
    if (bin[0] > best[0]) best = bin;
  }
  const n = Math.max(1, best[0]);
  return best[0] ? [best[1] / n, best[2] / n, best[3] / n] : [255, 255, 255];
}

/** Guess the weight by comparing real ink coverage with the same text rendered at each weight. */
export function guessWeight(text: string, coverage: number, bw: number, bh: number) {
  if (typeof document === "undefined" || coverage <= 0 || bw < 4 || bh < 4) return 400;
  const c = document.createElement("canvas");
  c.width = Math.ceil(bw * 2 + 8); c.height = Math.ceil(bh * 3 + 8);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return 400;
  const cover = (weight: number) => {
    ctx.font = `${weight} 100px ${FONT}`;
    const m = ctx.measureText(text);
    const size = (100 * bh) / ((m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) || 70);
    // The system font can be much wider than the recording's condensed font
    // (TikTok digits especially): grow the canvas so ink is never clipped,
    // which would undercount coverage and guess the weight too light.
    const needW = Math.ceil(((m.width || bw) * size) / 100 + 16);
    if (needW > c.width) { c.width = needW; }
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = "#000"; ctx.textBaseline = "middle";
    ctx.fillText(text, 4, c.height / 2);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    // Alpha-weighted coverage, same measure as the recorded ink: a binary
    // threshold undercounts antialiased strokes and guesses too light.
    let n = 0; for (let i = 3; i < d.length; i += 4) n += (d[i] ?? 0) / 255;
    const width = ctx.measureText(text).width || 1;
    return n * (bw / width); // normalise to the real text width
  };
  let best = 400, bestDiff = Infinity;
  for (const weight of [400, 500, 600, 700]) {
    const diff = Math.abs(cover(weight) - coverage);
    if (diff < bestDiff) { bestDiff = diff; best = weight; }
  }
  return best;
}

/** Tighten AI box to the actual text pixels and sample bg/fg colors and weight. */
export function analyzeBox(ctx: CanvasRenderingContext2D, W: number, H: number, b: Box & { text?: string }) {
  // The AI sometimes returns a clipped box (half a word, or only the bar
  // under a label). A box far narrower than its own text should be is the
  // tell: search wider so the ink snap below can recover the whole word
  // instead of erasing half of it and drawing a tiny replacement.
  const bhPx = Math.max(1, b.h * H);
  const expectedW = (b.text?.trim().length ?? 0) * bhPx * 0.52;
  const deficit = Math.max(0, expectedW - b.w * W);
  const expandX = Math.min(W * 0.25, Math.max(bhPx * 0.5, deficit + bhPx));
  // A vertically clipped AI box (half-height) would snap to partial letters
  // and draw a small replacement. Estimate the true letter height from the
  // box width and text length, and search that far up/down for the full ink.
  const estBh = (b.w * W) / Math.max(1, (b.text?.trim().length ?? 0) * 0.64);
  const expandY = Math.max(bhPx, Math.min(estBh, bhPx * 2.2)) * 0.65;
  const x0 = Math.max(0, Math.floor(b.x * W - expandX));
  const y0 = Math.max(0, Math.floor(b.y * H - expandY));
  const x1 = Math.min(W, Math.ceil((b.x + b.w) * W + expandX));
  const y1 = Math.min(H, Math.ceil((b.y + b.h) * H + expandY));
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  const d = ctx.getImageData(x0, y0, w, h).data;
  const bg = dominantColor(d, w);
  let best: readonly number[] = bg, diff = 0;
  const dist = (i: number) => Math.abs((d[i] ?? 0) - bg[0]) + Math.abs((d[i + 1] ?? 0) - bg[1]) + Math.abs((d[i + 2] ?? 0) - bg[2]);
  for (let i = 0; i < d.length; i += 4) { const dd = dist(i); if (dd > diff) { diff = dd; best = [d[i] ?? 0, d[i + 1] ?? 0, d[i + 2] ?? 0]; } }
  // Antialiased edges count as text, so the box keeps the real letter height.
  const edge = Math.min(100, Math.max(30, diff * 0.3));
  // The AI box can include the caption above or below a value. Do not union
  // those separate lines into one tall font: select the target ink band first.
  const coreLeft = Math.max(0, Math.floor(b.x * W) - x0);
  const coreRight = Math.min(w, Math.ceil((b.x + b.w) * W) - x0);
  const coreTop = b.y * H - y0, coreBottom = (b.y + b.h) * H - y0;
  const bands: { top: number; bottom: number; ink: number; maxRow: number }[] = [];
  let band: { top: number; bottom: number; ink: number; maxRow: number } | undefined;
  const gap = Math.min(2, Math.max(1, Math.floor(b.h * H * .06)));
  for (let y = 0; y < h; y++) {
    let count = 0;
    for (let x = coreLeft; x < coreRight; x++) if (dist((y * w + x) * 4) > edge) count++;
    if (!count) continue;
    if (!band || y - band.bottom > gap + 1) {
      band = { top: y, bottom: y, ink: count, maxRow: count }; bands.push(band);
    } else { band.bottom = y; band.ink += count; band.maxRow = Math.max(band.maxRow, count); }
  }
  const score = (candidate: { top: number; bottom: number; ink: number; maxRow: number }) => {
    const height = candidate.bottom - candidate.top + 1;
    const overlap = Math.max(0, Math.min(candidate.bottom + 1, coreBottom) - Math.max(candidate.top, coreTop));
    const distance = Math.abs((candidate.top + candidate.bottom + 1) / 2 - (coreTop + coreBottom) / 2);
    // sqrt(ink): a longer neighbouring line must not outvote the labelled
    // one just for having more letters, and proximity to the AI box centre
    // decides. A long solid thin band is a progress bar, not text.
    const barLike = height <= bhPx * 0.75 && candidate.maxRow > height * 3.2 ? 0.3 : 1;
    return Math.sqrt(candidate.ink) * (overlap > 0 ? overlap / height : 0.35)
      / (1 + distance / Math.max(1, bhPx * 0.6)) * barLike;
  };
  const target = bands.reduce<typeof band>((bestBand, candidate) => !bestBand || score(candidate) > score(bestBand) ? candidate : bestBand, undefined);
  const targetTop = target && score(target) > 0 ? target.top : 0;
  const targetBottom = target && score(target) > 0 ? target.bottom + 1 : h;
  // Scan the expanded region, then keep only the ink run that overlaps the
  // AI box (below). A clipped box recovers its whole word; a neighbouring
  // value, chip or icon is a separate run across a wide gap and is dropped,
  // so the erase patch never wipes the percentage beside the label.
  const scanLeft = 0, scanRight = w;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = targetTop; y < targetBottom; y++) for (let x = scanLeft; x < scanRight; x++) {
    if (dist((y * w + x) * 4) > edge) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  // If the AI box stretched across a row (label + percentage), split the ink
  // into column runs at wide gaps and keep the run that starts at the box's
  // left edge — that is the labelled text, not the value on the right.
  if (maxX >= 0) {
    const colInk = new Uint8Array(w);
    for (let y = targetTop; y < targetBottom; y++) for (let x = scanLeft; x < scanRight; x++)
      if (dist((y * w + x) * 4) > edge) colInk[x] = 1;
    const gapLimit = Math.max(6, Math.round(b.h * H * 0.6));
    const runs: { left: number; right: number }[] = [];
    let runStart = -1, gapRun = 0;
    for (let x = scanLeft; x < scanRight; x++) {
      if (colInk[x]) { if (runStart < 0) runStart = x; gapRun = 0; }
      else if (runStart >= 0 && ++gapRun > gapLimit) { runs.push({ left: runStart, right: x - gapRun }); runStart = -1; gapRun = 0; }
    }
    if (runStart >= 0) runs.push({ left: runStart, right: scanRight - 1 });
    const usable = runs.filter(r => r.right - r.left >= 2);
    if (usable.length > 1) {
      const overlapOf = (r: { left: number; right: number }) =>
        Math.max(0, Math.min(r.right + 1, coreRight) - Math.max(r.left, coreLeft));
      const pick = usable.reduce((bestRun, r) => {
        const ro = overlapOf(r), bo = overlapOf(bestRun);
        if (ro !== bo) return ro > bo ? r : bestRun;
        return Math.abs(r.left - coreLeft) < Math.abs(bestRun.left - coreLeft) ? r : bestRun;
      }, usable[0]!);
      minX = pick.left; maxX = pick.right;
      // Letter height from the picked run only, never a taller neighbour.
      minY = h; maxY = -1;
      for (let y = targetTop; y < targetBottom; y++) for (let x = minX; x <= maxX; x++)
        if (dist((y * w + x) * 4) > edge) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
    }
  }
  // Colour and weight from the picked run only (never the percentage beside
  // it). Colour = median of the STRONGEST ink pixels: a plain median lets
  // antialiased edge pixels drag dark text light and thin-looking.
  let coverage = 0;
  if (maxX >= 0) {
    const inkColors: { c: number[]; dd: number }[] = [];
    let maxDd = 0;
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const i = (y * w + x) * 4, dd = dist(i);
      if (dd > maxDd) maxDd = dd;
      if (dd > edge) inkColors.push({ c: [d[i] ?? 0, d[i + 1] ?? 0, d[i + 2] ?? 0], dd });
    }
    if (inkColors.length >= 3) {
      inkColors.sort((a, z) => z.dd - a.dd);
      const core = inkColors.slice(0, Math.max(3, Math.floor(inkColors.length * 0.3)));
      best = [0, 1, 2].map(c => { const v = core.map(q => q.c[c] ?? 0).sort((a, z) => a - z); return v[Math.floor(v.length / 2)] ?? 0; });
    }
    const span = Math.max(1, maxDd - edge);
    for (const q of inkColors) coverage += Math.min(1, (q.dd - edge) / span);
  }
  // The strong edge threshold shaves the antialiased top/bottom rows, so the
  // snapped height can be a few pixels short and the replacement draws
  // visibly smaller. Re-measure the vertical extent of the picked run with a
  // weaker threshold, capped so a neighbouring line/bar is never swallowed.
  if (maxX >= 0) {
    const weak = Math.max(12, diff * 0.12);
    const cap = Math.max(2, Math.round(bhPx * 0.18));
    let top = minY, bottom = maxY;
    for (let y = Math.max(targetTop, minY - cap); y < minY; y++)
      for (let x = minX; x <= maxX; x++) if (dist((y * w + x) * 4) > weak) { top = Math.min(top, y); break; }
    for (let y = maxY + 1; y < Math.min(targetBottom, maxY + 1 + cap); y++)
      for (let x = minX; x <= maxX; x++) if (dist((y * w + x) * 4) > weak) { bottom = Math.max(bottom, y); break; }
    minY = top; maxY = bottom;
  }
  const box = maxX < 0 ? b : { x: (x0 + minX) / W, y: (y0 + minY) / H, w: (maxX - minX + 1) / W, h: (maxY - minY + 1) / H };
  const weight = b.text ? guessWeight(b.text, coverage, box.w * W, box.h * H) : 400;
  return { x: box.x, y: box.y, w: box.w, h: box.h, bg: hex(bg), bgAuto: hex(bg), fg: hex(best), bold: weight >= 600, weight };
}

const patches = new WeakMap<Edit, { w: number; h: number; input: Uint8ClampedArray; image: ImageData }>();
const graphPatches = new Map<string, { w: number; h: number; input: Uint8ClampedArray; image: ImageData }>();

/**
 * Removes only the letters of the original text and rebuilds those pixels from
 * the surrounding background (onion-peel inpainting). Every non-letter pixel —
 * coloured chips, card edges, bars, gradients — stays exactly as recorded, so
 * no white/flat box appears behind the replacement.
 */
export function eraseText(input: Uint8ClampedArray, out: Uint8ClampedArray, w: number, h: number, inner: { x0: number; y0: number; x1: number; y1: number }, grow: number) {
  out.set(input);
  // Estimate the background separately on every scanline. A single dominant
  // colour mistakes a moving shadow/gradient for ink and erases a whole box.
  const rows = Array.from({ length: h }, (_, y) => {
    const samples: number[][] = [];
    for (let x = 0; x < w; x++) {
      if (x >= inner.x0 && x < inner.x1) continue;
      const i = (y * w + x) * 4;
      samples.push([input[i] ?? 0, input[i + 1] ?? 0, input[i + 2] ?? 0]);
    }
    if (!samples.length) return dominantColor(input, w, 0, y, w, y + 1);
    return [0, 1, 2].map(c => {
      const values = samples.map(s => s[c] ?? 0).sort((a, b) => a - b);
      return values[Math.floor(values.length / 2)] ?? 0;
    });
  });
  const bg = rows[Math.floor((inner.y0 + inner.y1) / 2)] ?? [255, 255, 255];
  let fg: number[] = bg, far = 0;
  for (let y = inner.y0; y < inner.y1; y++) for (let x = inner.x0; x < inner.x1; x++) {
    const i = (y * w + x) * 4;
    const row = rows[y] ?? bg;
    const dd = Math.abs((input[i] ?? 0) - (row[0] ?? 0)) + Math.abs((input[i + 1] ?? 0) - (row[1] ?? 0)) + Math.abs((input[i + 2] ?? 0) - (row[2] ?? 0));
    if (dd > far) { far = dd; fg = [input[i] ?? 0, input[i + 1] ?? 0, input[i + 2] ?? 0]; }
  }
  if (far < 24) return; // no visible letters to remove
  const mask = new Uint8Array(w * h);
  for (let y = inner.y0; y < inner.y1; y++) for (let x = inner.x0; x < inner.x1; x++) {
    const i = (y * w + x) * 4;
    const row = rows[y] ?? bg;
    const dx = (fg[0] ?? 0) - (row[0] ?? 0), dy = (fg[1] ?? 0) - (row[1] ?? 0), dz = (fg[2] ?? 0) - (row[2] ?? 0);
    const len = dx * dx + dy * dy + dz * dz || 1;
    const a = (((input[i] ?? 0) - (row[0] ?? 0)) * dx + ((input[i + 1] ?? 0) - (row[1] ?? 0)) * dy + ((input[i + 2] ?? 0) - (row[2] ?? 0)) * dz) / len;
    if (a > 0.08) mask[y * w + x] = 1;
  }
  // Grow the mask over the antialiased halo so no faint outline of the old text remains.
  for (let pass = 0; pass < grow; pass++) {
    const next = mask.slice();
    for (let y = Math.max(0, inner.y0 - grow); y < Math.min(h, inner.y1 + grow); y++) for (let x = Math.max(0, inner.x0 - grow); x < Math.min(w, inner.x1 + grow); x++) {
      const k = y * w + x;
      if (mask[k]) continue;
      if ((x > 0 && mask[k - 1]) || (x < w - 1 && mask[k + 1]) || (y > 0 && mask[k - w]) || (y < h - 1 && mask[k + w])) next[k] = 1;
    }
    mask.set(next);
  }
  // Uniform scanline backgrounds (including vertical shadows) can be restored
  // exactly; only textured rows need diffusion from their surrounding pixels.
  for (let y = 0; y < h; y++) {
    const row = rows[y] ?? bg;
    let flat = true, samples = 0;
    for (let x = 0; x < w; x++) {
      if (x >= inner.x0 && x < inner.x1) continue;
      const i = (y * w + x) * 4; samples++;
      for (let c = 0; c < 3; c++) if (Math.abs((input[i + c] ?? 0) - (row[c] ?? 0)) > 3) flat = false;
    }
    if (!flat || !samples) continue;
    for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (!mask[k]) continue;
      for (let c = 0; c < 3; c++) out[k * 4 + c] = row[c] ?? 0;
      mask[k] = 0;
    }
  }
  let todo: number[] = [];
  for (let k = 0; k < mask.length; k++) if (mask[k]) todo.push(k);
  for (let pass = 0; todo.length && pass < 200; pass++) {
    const left: number[] = [], filled: number[] = [];
    for (const k of todo) {
      const x = k % w, y = (k - x) / w;
      let n = 0, r = 0, g = 0, b = 0;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1], [x - 1, y - 1], [x + 1, y - 1], [x - 1, y + 1], [x + 1, y + 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (mask[q]) continue;
        const o = q * 4; n++; r += out[o] ?? 0; g += out[o + 1] ?? 0; b += out[o + 2] ?? 0;
      }
      if (!n) { left.push(k); continue; }
      const o = k * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
      filled.push(k);
    }
    if (!filled.length) break;
    for (const k of filled) mask[k] = 0;
    todo = left;
  }
  for (const k of todo) { const o = k * 4; const row = rows[Math.floor(k / w)] ?? bg; out[o] = row[0] ?? 0; out[o + 1] = row[1] ?? 0; out[o + 2] = row[2] ?? 0; out[o + 3] = 255; }
}

/** Font size whose real letter height equals the original text's letter height. */
export function matchFontSize(measure: (font: string, text: string) => TextMetrics, weight: number, original: string, boxW: number, boxH: number) {
  const m = measure(`${weight} 100px ${FONT}`, original);
  const ow = (m.actualBoundingBoxLeft + m.actualBoundingBoxRight) || m.width || 1;
  const oh = (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) || 70;
  const byHeight = (100 * boxH) / oh, byWidth = (100 * boxW) / ow;
  // Height is font-independent; width only guards against a badly inflated
  // box. The guard is loose (3x) because recordings often use a condensed
  // font much narrower than the system font: at 2x it capped the size and
  // the replacement came out smaller than the original, digits especially.
  return Math.min(byHeight, byWidth * 3);
}



/**
 * Reading order for detected text: top-to-bottom rows, left-to-right inside a
 * row. Row grouping uses a tolerance based on letter height so items on the
 * same line (label + value) stay together even if their boxes differ by a
 * few pixels, while the next line below always comes after.
 */
export function sortReadingOrder<T extends { x: number; y: number; w: number; h: number }>(items: T[]): T[] {
  const byY = [...items].sort((a, z) => (a.y + a.h / 2) - (z.y + z.h / 2) || a.x - z.x);
  const rows: { cy: number; h: number; items: T[] }[] = [];
  for (const item of byY) {
    const cy = item.y + item.h / 2;
    const row = rows.find(r => Math.abs(cy - r.cy) <= Math.max(0.006, 0.55 * Math.min(item.h, r.h)));
    if (row) { row.items.push(item); }
    else rows.push({ cy, h: item.h, items: [item] });
  }
  return rows.flatMap(r => [...r.items].sort((a, z) => a.x - z.x));
}

/** Whole edit list in serial order: detection batch (frame time) first, then reading order. */
export function sortEditsReadingOrder(edits: Edit[]): Edit[] {
  const batches = new Map<number, Edit[]>();
  for (const e of edits) {
    const key = Math.round((e.t0 ?? e.start) * 10) / 10;
    const batch = batches.get(key) ?? [];
    batch.push(e); batches.set(key, batch);
  }
  return [...batches.entries()].sort((a, z) => a[0] - z[0]).flatMap(([, batch]) => sortReadingOrder(batch));
}

export type DetectedBox = { text: string; x: number; y: number; w: number; h: number };

/** Clamp/drop malformed AI boxes so they never become broken edits. */
export function sanitizeBoxes(boxes: DetectedBox[]): DetectedBox[] {
  const out: DetectedBox[] = [];
  for (const b of boxes) {
    const text = (b.text ?? "").trim();
    if (!text || !Number.isFinite(b.x + b.y + b.w + b.h) || b.w <= 0.002 || b.h <= 0.002) continue;
    const x = Math.min(0.999, Math.max(0, b.x)), y = Math.min(0.999, Math.max(0, b.y));
    out.push({ text, x, y, w: Math.min(1 - x, b.w), h: Math.min(1 - y, b.h) });
  }
  return out;
}

/**
 * Remove only true duplicates (same letters found twice, e.g. in the overlap
 * of two detection bands). Distinct neighbouring lines whose tall boxes
 * merely overlap are kept — the old overlap rule silently dropped valid text.
 */
export function dedupeBoxes<T extends DetectedBox>(boxes: T[]): T[] {
  const kept: T[] = [];
  const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");
  // Largest first, and same-text duplicates merge by union: a band-seam copy
  // can be clipped to half a word, and keeping that small box (the old
  // smallest-first rule) drew a tiny replacement over half-erased letters.
  for (const b of [...boxes].sort((a, z) => z.w * z.h - a.w * a.h)) {
    const dupOf = kept.find(k => {
      const ix = Math.max(0, Math.min(k.x + k.w, b.x + b.w) - Math.max(k.x, b.x));
      const iy = Math.max(0, Math.min(k.y + k.h, b.y + b.h) - Math.max(k.y, b.y));
      const inter = ix * iy;
      if (!inter) return false;
      const iou = inter / (k.w * k.h + b.w * b.h - inter);
      const overlapMin = inter / Math.min(k.w * k.h, b.w * b.h);
      const sameText = norm(k.text) === norm(b.text);
      const centreDist = Math.hypot((k.x + k.w / 2) - (b.x + b.w / 2), (k.y + k.h / 2) - (b.y + b.h / 2));
      return iou > 0.45 || (overlapMin > 0.8 && (sameText || centreDist < Math.max(k.h, b.h) * 0.6));
    });
    if (!dupOf) kept.push({ ...b });
    else if (norm(dupOf.text) === norm(b.text)) {
      const x = Math.min(dupOf.x, b.x), y = Math.min(dupOf.y, b.y);
      dupOf.w = Math.max(dupOf.x + dupOf.w, b.x + b.w) - x;
      dupOf.h = Math.max(dupOf.y + dupOf.h, b.y + b.h) - y;
      dupOf.x = x; dupOf.y = y;
    }
  }
  return kept;
}

/** Instagram Branded content status: Ineligible (red circled X) <-> Eligible (green circled check). */
export type EligibilityIconKind = "eligible" | "ineligible";
const normalizeStatus = (s: string) => s.trim().toLowerCase().replace(/[^a-z]/g, "");
export function eligibilityIconKind(original: string, replacement: string): EligibilityIconKind | null {
  const o = normalizeStatus(original), r = normalizeStatus(replacement);
  if (r === "eligible" && o.startsWith("inelig")) return "eligible";
  if (r.startsWith("inelig") && o === "eligible") return "ineligible";
  return null;
}

/**
 * Locate the recorded status icon just left of the status text by its colour
 * (red X when becoming Eligible, green check when becoming Ineligible).
 * Returns null unless a plausible icon-sized blob sits on the text row, so a
 * missing/unclear slot never gets a guessed icon painted over other content.
 * Coordinates are frame pixels; `d` is the scanned region at (originX, originY).
 */
export function findStatusIconSlot(d: Uint8ClampedArray, w: number, h: number, originX: number, originY: number,
  textX: number, textY: number, bh: number, kind: EligibilityIconKind) {
  let minX = w, minY = h, maxX = -1, maxY = -1, count = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, r = d[i] ?? 0, g = d[i + 1] ?? 0, b = d[i + 2] ?? 0;
    const hit = kind === "eligible"
      ? r > 140 && g < 160 && b < 180 && r - g > 50
      : g > 100 && g - r > 40 && g - b > 15;
    if (!hit) continue;
    count++;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  if (maxX < 0 || count < Math.max(6, bh * 0.8)) return null;
  const iw = maxX - minX + 1, ih = maxY - minY + 1;
  const cx = originX + (minX + maxX + 1) / 2, cy = originY + (minY + maxY + 1) / 2;
  if (iw < bh * 0.7 || iw > bh * 2.3 || ih < bh * 0.7 || ih > bh * 2.3) return null;
  if (iw / ih < 0.65 || iw / ih > 1.5) return null;
  if (Math.abs(cy - (textY + bh / 2)) > bh * 0.8) return null;
  if (originX + maxX + 1 > textX + bh * 0.35 || originX + minX < textX - bh * 3.2) return null;
  return { cx, cy, r: Math.max(iw, ih) / 2 };
}

/** Crisp vector status icon matching the Instagram reference (ring + check / X). */
export function drawEligibilityIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, kind: EligibilityIconKind) {
  const colour = kind === "eligible" ? "#22c55e" : "#f8637b";
  ctx.save();
  ctx.strokeStyle = colour;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(1.5, r * 0.17);
  ctx.beginPath(); ctx.arc(cx, cy, Math.max(1, r - ctx.lineWidth / 2), 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = Math.max(1.5, r * 0.19);
  ctx.beginPath();
  if (kind === "eligible") {
    ctx.moveTo(cx - r * 0.42, cy + r * 0.03);
    ctx.lineTo(cx - r * 0.14, cy + r * 0.31);
    ctx.lineTo(cx + r * 0.46, cy - r * 0.33);
  } else {
    ctx.moveTo(cx - r * 0.32, cy - r * 0.32); ctx.lineTo(cx + r * 0.32, cy + r * 0.32);
    ctx.moveTo(cx + r * 0.32, cy - r * 0.32); ctx.lineTo(cx - r * 0.32, cy + r * 0.32);
  }
  ctx.stroke();
  ctx.restore();
}

// Slot geometry relative to the text box, cached per edit so the icon moves
// with tracking exactly and never flickers from per-frame scan jitter.
const statusIconSlots = new WeakMap<Edit, { dx: number; dy: number; r: number }>();

// Per-edit layout/icon caches: export redraws the same edits every frame, so
// font measuring and icon background sampling must not repeat per frame.
const layoutCache = new WeakMap<Edit, { sig: string; size: number; oAsc: number; nw: number; inkW: number; leftBearing: number }>();
const iconBgCache = new WeakMap<Edit, { cx: number; cy: number; r: number; bg: string }>();

/** True when any enabled edit is visible at t; export skips all edit work otherwise. */
export function hasVisibleEdits(edits: Edit[], t: number) {
  return edits.some((e) => e.enabled && t >= e.start && t <= e.end && posAt(e, t) !== null);
}

/**
 * Draws replacements. `src` is the clean current frame. Only the original
 * letters are erased; the background around and under them is preserved.
 */
export function drawEdits(ctx: CanvasRenderingContext2D, src: CanvasRenderingContext2D | null, W: number, H: number, edits: Edit[], t: number) {
  // Graph curves first, together: erase every recorded curve (solid and
  // dotted) from the clean frame into one composite patch, then draw every
  // edited curve. Drawing them one edit at a time let the second curve's
  // erase patch paint over the first curve. Same path for preview, Save
  // and Export; posAt() follows each graph box through the video.
  const graphEdits = edits.flatMap(e => {
    if (!e.graph || !e.enabled || t < e.start || t > e.end) return [];
    const pos = posAt(e, t);
    if (!pos) return [];
    const ax = Math.round(pos.x * W), ay = Math.round(pos.y * H);
    const aw = Math.round((pos.x + e.w) * W) - ax, ah = Math.round((pos.y + e.h) * H) - ay;
    return aw > 2 && ah > 2 && ax + aw > 0 && ay + ah > 0 && ax < W && ay < H
      ? [{ e, ax, ay, aw, ah }] : [];
  });
  if (graphEdits.length) {
    const ux = Math.max(0, Math.min(...graphEdits.map(g => g.ax)));
    const uy = Math.max(0, Math.min(...graphEdits.map(g => g.ay)));
    const uw = Math.min(W, Math.max(...graphEdits.map(g => g.ax + g.aw))) - ux;
    const uh = Math.min(H, Math.max(...graphEdits.map(g => g.ay + g.ah))) - uy;
    if (src && uw > 2 && uh > 2) {
      const input = src.getImageData(ux, uy, uw, uh).data;
      const cacheKey = graphEdits.map(g => g.e.id).join("|");
      const cached = graphPatches.get(cacheKey);
      let unchanged = false;
      if (cached?.w === uw && cached.h === uh && cached.input.length === input.length) {
        let delta = 0, samples = 0;
        for (let i = 0; i < input.length; i += 16) { delta += Math.abs((input[i] ?? 0) - (cached.input[i] ?? 0)); samples++; }
        unchanged = samples > 0 && delta / samples < 1.5;
      }
      let patch = cached?.image;
      if (!unchanged || !patch) {
        patch = ctx.createImageData(uw, uh);
        patch.data.set(input);
        for (const g of graphEdits) {
          // Erase in box coordinates even when part of the box is off-frame,
          // then merge only the erased pixels into the composite.
          const full = new Uint8ClampedArray(g.aw * g.ah * 4);
          const fullOut = new Uint8ClampedArray(g.aw * g.ah * 4);
          const vx = Math.max(0, g.ax), vy = Math.max(0, g.ay);
          const vw = Math.min(W, g.ax + g.aw) - vx, vh = Math.min(H, g.ay + g.ah) - vy;
          for (let row = 0; row < vh; row++) {
            const srcOff = ((vy - uy + row) * uw + (vx - ux)) * 4;
            full.set(input.subarray(srcOff, srcOff + vw * 4), ((vy - g.ay + row) * g.aw + (vx - g.ax)) * 4);
          }
          const mask = eraseGraphCurve(full, fullOut, g.aw, g.ah, g.e.graph!);
          for (let row = 0; row < vh; row++) for (let col = 0; col < vw; col++) {
            const bx = vx - g.ax + col, by = vy - g.ay + row;
            if (!mask[by * g.aw + bx]) continue;
            const from = (by * g.aw + bx) * 4;
            const to = ((vy - uy + row) * uw + (vx - ux + col)) * 4;
            patch.data[to] = fullOut[from] ?? 0;
            patch.data[to + 1] = fullOut[from + 1] ?? 0;
            patch.data[to + 2] = fullOut[from + 2] ?? 0;
            patch.data[to + 3] = 255;
          }
        }
        if (graphPatches.size > 8) graphPatches.clear();
        graphPatches.set(cacheKey, { w: uw, h: uh, input: new Uint8ClampedArray(input), image: patch });
      }
      ctx.putImageData(patch, ux, uy);
    } else {
      for (const g of graphEdits) { ctx.fillStyle = g.e.graph!.bg; ctx.fillRect(g.ax, g.ay, g.aw, g.ah); }
    }
    for (const g of graphEdits) drawGraphCurve(ctx, g.e.graph!, g.ax, g.ay, g.aw, g.ah);
  }
  for (let e of edits) {
    const key = e;
    if (!e.enabled || t < e.start || t > e.end) continue;
    const pos = posAt(e, t);
    if (!pos) continue;
    e = { ...e, x: pos.x, y: pos.y };
    const bw = e.w * W, bh = e.h * H;
    if (e.graph) continue; // drawn together above
    if (e.image) {
      const img = editImages.get(e.image);
      if (!img) continue;
      // Lay out at the original full size, even when part has scrolled outside
      // the frame. The canvas clips the overflow; fitting the visible remainder
      // would squeeze the entire uploaded picture into that shrinking strip.
      const ax = Math.round(e.x * W), ay = Math.round(e.y * H);
      const right = Math.round((e.x + e.w) * W), bottom = Math.round((e.y + e.h) * H);
      const aw = right - ax, ah = bottom - ay;
      if (aw <= 0 || ah <= 0 || right <= 0 || bottom <= 0 || ax >= W || ay >= H) continue;
      const layout = pictureLayout(aw, ah, img.naturalWidth, img.naturalHeight, e.picture);
      // The selected recording area is the hard boundary at every zoom/position.
      // Fit the whole picture by default and fill any remaining space with white.
      ctx.save();
      ctx.beginPath(); ctx.rect(ax, ay, aw, ah); ctx.clip();
      ctx.fillStyle = e.bg || "#ffffff"; ctx.fillRect(ax, ay, aw, ah);
      ctx.drawImage(img, ax + layout.x, ay + layout.y, layout.width, layout.height);
      ctx.restore();
      continue;
    }
    const statusKind = eligibilityIconKind(e.original, e.replacement);
    const pad = Math.max(3, Math.round(bh * 0.35));
    // Intersect with the frame instead of clamping the origin: while the
    // screen slides, part of the edit is off-frame and the erase patch must
    // stay aligned with the visible remainder (canvas clips the rest).
    const rawX = Math.round(e.x * W) - pad, rawY = Math.round(e.y * H) - pad;
    const x = Math.max(0, rawX), y = Math.max(0, rawY);
    const w = Math.min(W, rawX + Math.round(bw) + pad * 2) - x, h = Math.min(H, rawY + Math.round(bh) + pad * 2) - y;
    // The text box can slide fully off-frame while the status icon left of it
    // is still on screen: keep drawing (and covering) the icon then, or the
    // recorded red icon flashes for the last slide frames.
    const patchVisible = w >= 2 && h >= 2;
    if (!patchVisible && !statusKind) continue;
    const customBg = e.bgAuto !== undefined && e.bg.toLowerCase() !== e.bgAuto.toLowerCase();
    if (patchVisible && src && !customBg) {
      const input = src.getImageData(x, y, w, h).data;
      const cached = patches.get(key);
      // Reuse the erase patch while the frame barely changes: rebuilding it
      // from compression noise every frame made the patch shimmer (flicker).
      let unchanged = false;
      if (cached?.w === w && cached.h === h && cached.input.length === input.length) {
        let delta = 0, samples = 0;
        for (let i = 0; i < input.length; i += 16) { delta += Math.abs((input[i] ?? 0) - (cached.input[i] ?? 0)); samples++; }
        unchanged = samples > 0 && delta / samples < 1.5;
      }
      let patch = cached?.image;
      if (!unchanged || !patch) {
        patch = ctx.createImageData(w, h);
        const grow = Math.max(2, Math.round(bh * 0.12));
        const ix0 = Math.round(e.x * W) - x, iy0 = Math.round(e.y * H) - y;
        const m = Math.max(2, Math.round(bh * 0.15)); // tolerate a pixel of tracking drift while scrolling
        const inner = { x0: Math.max(0, ix0 - m), y0: Math.max(0, iy0 - m), x1: Math.min(w, ix0 + Math.round(bw) + m), y1: Math.min(h, iy0 + Math.round(bh) + m) };
        eraseText(input, patch.data, w, h, inner, grow);
        patches.set(key, { w, h, input: new Uint8ClampedArray(input), image: patch });
      }
      ctx.putImageData(patch, x, y);
    } else if (patchVisible) {
      ctx.fillStyle = e.bg; ctx.fillRect(Math.round(e.x * W) - 2, Math.round(e.y * H) - 2, Math.round(bw) + 4, Math.round(bh) + 4);
    }
    if (statusKind) {
      const textX = e.x * W, textY = e.y * H;
      const snapHalf = (v: number) => Math.round(v * 2) / 2;
      let slot = statusIconSlots.get(key);
      if (!slot && src) {
        const rx0 = Math.max(0, Math.floor(textX - bh * 3.4)), ry0 = Math.max(0, Math.floor(textY - bh * 1.2));
        const rx1 = Math.min(W, Math.ceil(textX + bh * 0.4)), ry1 = Math.min(H, Math.ceil(textY + bh * 2.2));
        if (rx1 > rx0 && ry1 > ry0) {
          const region = src.getImageData(rx0, ry0, rx1 - rx0, ry1 - ry0);
          const found = findStatusIconSlot(region.data, rx1 - rx0, ry1 - ry0, rx0, ry0, textX, textY, bh, statusKind);
          if (found) {
            slot = { dx: (found.cx - textX) / bh, dy: (found.cy - textY) / bh, r: found.r / bh };
            // Cache only a fully visible icon; a slide-clipped scan would
            // freeze wrong geometry for every later frame.
            if (found.cx - found.r >= 0 && found.cx + found.r <= W && found.cy - found.r >= 0 && found.cy + found.r <= H)
              statusIconSlots.set(key, slot);
            // Cover the recorded icon with the sampled background around it.
            const bg = dominantColor(region.data, rx1 - rx0);
            const padIcon = Math.max(2, found.r * 0.3);
            ctx.fillStyle = hex(bg);
            ctx.fillRect(found.cx - found.r - padIcon, found.cy - found.r - padIcon,
              (found.r + padIcon) * 2, (found.r + padIcon) * 2);
          }
        }
      } else if (!slot && !src && textX > bh * 2.8) {
        // No frame to scan (flat-fill path): reference layout slot, icon just
        // left of the text with a one-letter-height gap, 1.55x text height.
        slot = { dx: -1.78, dy: 0.5, r: 0.78 };
        statusIconSlots.set(key, slot);
        ctx.fillStyle = e.bg;
        ctx.fillRect(textX + (slot.dx - slot.r) * bh - 2, textY + (slot.dy - slot.r) * bh - 2,
          slot.r * bh * 2 + 4, slot.r * bh * 2 + 4);
      } else if (slot && src) {
        const cx = textX + slot.dx * bh, cy = textY + slot.dy * bh, r = slot.r * bh;
        const padIcon = Math.max(2, r * 0.3);
        const cachedBg = iconBgCache.get(key);
        if (cachedBg && cachedBg.cx === Math.round(cx) && cachedBg.cy === Math.round(cy) && cachedBg.r === Math.round(r)) {
          // Icon has not moved: reuse the sampled background, no pixel readback.
          ctx.fillStyle = cachedBg.bg;
          ctx.fillRect(cx - r - padIcon, cy - r - padIcon, (r + padIcon) * 2, (r + padIcon) * 2);
        } else {
          const rx0 = Math.max(0, Math.floor(cx - r * 1.6)), ry0 = Math.max(0, Math.floor(cy - r * 1.6));
          const rx1 = Math.min(W, Math.ceil(cx + r * 1.6)), ry1 = Math.min(H, Math.ceil(cy + r * 1.6));
          if (rx1 > rx0 && ry1 > ry0) {
            const region = src.getImageData(rx0, ry0, rx1 - rx0, ry1 - ry0);
            const bg = hex(dominantColor(region.data, rx1 - rx0));
            iconBgCache.set(key, { cx: Math.round(cx), cy: Math.round(cy), r: Math.round(r), bg });
            ctx.fillStyle = bg;
            ctx.fillRect(cx - r - padIcon, cy - r - padIcon, (r + padIcon) * 2, (r + padIcon) * 2);
          }
        }
      }
      if (slot) drawEligibilityIcon(ctx, snapHalf(textX + slot.dx * bh), snapHalf(textY + slot.dy * bh), snapHalf(slot.r * bh), statusKind);
    }
    // A plain number typed over a percentage ("70" for "69.5%") still drives
    // the bar; otherwise the bar stayed at the old value while the text moved.
    const plainPct = parsePercent(e.original) !== null && /^\s*-?\d+(?:[.,]\d+)?\s*$/.test(e.replacement)
      ? Math.min(100, Math.max(0, parseFloat(e.replacement.replace(",", ".")))) : null;
    const pct = e.bar && e.barOn !== false ? parsePercent(e.replacement) ?? plainPct : null;
    if (e.bar && pct !== null) drawBar(ctx, src, W, H, e.x, e.y, e.bar, pct, e.barAdjustments, key);
    const weight = e.weight ?? (e.bold ? 600 : 400);
    // Font layout depends only on box size + texts + weight, not on the frame:
    // measure once per edit instead of four measureText calls every frame.
    const sig = [W, H, bw, bh, weight, e.original, e.replacement].join("|");
    let layout = layoutCache.get(key);
    if (!layout || layout.sig !== sig) {
      let size = matchFontSize((font, text) => { ctx.font = font; return ctx.measureText(text); }, weight, e.original, bw, bh);
      ctx.font = `${weight} ${size}px ${FONT}`;
      // Size from the original letters, then keep the original baseline. Only the
      // part above the baseline is capped (capitals/symbols cannot grow taller);
      // descenders such as g, p, y may hang below it like in the recording.
      const originalMetrics = ctx.measureText(e.original);
      const oAsc = originalMetrics.actualBoundingBoxAscent || size * 0.7;
      const replacementAscent = ctx.measureText(e.replacement).actualBoundingBoxAscent;
      // A lowercase replacement's t/d ascenders sit a touch above cap height;
      // shrinking for that made words like "united states" look smaller.
      const ascentAllowance = /[A-Z]/.test(e.replacement) ? 1.02 : 1.08;
      if (replacementAscent > oAsc * ascentAllowance && replacementAscent > 0) {
        size *= oAsc / replacementAscent; ctx.font = `${weight} ${size}px ${FONT}`;
      }
      const mt0 = ctx.measureText(e.replacement);
      layout = { sig, size, oAsc, nw: mt0.width,
        inkW: (mt0.actualBoundingBoxLeft || 0) + (mt0.actualBoundingBoxRight || mt0.width),
        leftBearing: mt0.actualBoundingBoxLeft || 0 };
      layoutCache.set(key, layout);
    }
    let size = layout.size;
    const baseline = e.y * H + layout.oAsc;
    const nw = layout.nw;
    // Never let a longer replacement overwrite a neighboring label or value.
    // Values at the right edge of a row (percentages, counts) are right-aligned
    // in apps: grow them leftward so icons such as a trailing chevron stay intact.
    // TikTok rows right-align the value over the bar's right end even when the
    // value itself does not reach the frame's right edge.
    const barRightAligned = !!e.bar && e.bar.dx1 > e.w - .045;
    const rightAligned = barRightAligned || (e.x > .5 && e.x + e.w > .72);
    // Keep the original letter size; only shrink when text would leave the frame.
    // Respect the neighbour space only when it is meaningfully wider than the
    // original box; a tight maxWidth must not shrink the letter height.
    const neighbourW = e.maxWidth && e.maxWidth * W >= bw * 1.5 ? e.maxWidth * W : Infinity;
    const maxW = rightAligned ? Math.max(bw, e.x * W + bw - 2) : Math.max(bw, Math.min(W - e.x * W - 2, neighbourW));
    let inkW = layout.inkW, leftBearing = layout.leftBearing;
    // A longer replacement must fit the neighbour space WITHOUT losing letter
    // height: condense it horizontally first (down to 68% width, like the
    // condensed fonts in recordings), and only then reduce the font size,
    // never below 88% of the original size. Uniform shrinking was why a long
    // word sometimes came out visibly smaller than the original.
    let scaleX = 1;
    if (nw > maxW) {
      const needed = maxW / nw;
      scaleX = Math.max(0.68, needed);
      const sizeFactor = Math.max(0.88, needed / scaleX);
      size *= sizeFactor;
      inkW *= scaleX * sizeFactor; leftBearing *= scaleX * sizeFactor;
    }
    // Inline-editor size/position adjustment, applied after the automatic
    // fit so 100% with no nudge renders exactly as before. The erase patch,
    // bar and status icon stay on the detected spot; only the drawn
    // replacement moves/grows, on the original baseline.
    const textScale = Math.min(2, Math.max(0.5, e.textScale ?? 1));
    if (textScale !== 1) { size *= textScale; inkW *= textScale; leftBearing *= textScale; }
    const drawBaseline = baseline + (e.offsetY ?? 0) * H;
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = e.fg;
    ctx.textBaseline = "alphabetic";
    // Snap the anchor to half pixels: sub-pixel tracking jitter otherwise
    // re-antialiases the letters differently every frame (flicker). For
    // right-aligned values snap the right edge itself, then derive the origin
    // from it — snapping the origin shifted the right edge by up to .25 px
    // (the 880.21 vs 880 px failure) and the value drifted off its column.
    const snap = (v: number) => Math.round(v * 2) / 2;
    const originX = (rightAligned ? snap(e.x * W + bw) - inkW + leftBearing : snap(e.x * W + leftBearing)) + (e.offsetX ?? 0) * W;
    if (scaleX < 0.999 && typeof ctx.save === "function" && typeof ctx.translate === "function") {
      ctx.save();
      ctx.translate(originX, 0);
      ctx.scale(scaleX, 1);
      ctx.fillText(e.replacement, 0, snap(drawBaseline));
      ctx.restore();
    } else {
      ctx.fillText(e.replacement, originX, snap(drawBaseline));
    }
  }
}

export type TrackPoint = { t: number; x: number; y: number; v: boolean; frame?: boolean };

/** Position of an edit at time t, following the motion track if present. */
export function posAt(e: Edit, t: number): { x: number; y: number } | null {
  const tr = e.track;
  // Not searched yet: only show on the detected frame, never in the wrong place.
  if (!tr || tr.length === 0) return e.t0 === undefined || Math.abs(t - e.t0) < 0.3 ? { x: e.x, y: e.y } : null;
  // A decoded frame remains on screen until the next frame. Do not interpolate its
  // position or use a future frame's visibility (both expose the old text at scrolls).
  if (tr[0]?.frame) {
    let lo = 0, hi = tr.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      // Player clocks and decoders round frame times differently: 2 ms tolerance keeps
      // each displayed frame paired with its own tracked position (no one-frame lag).
      if ((tr[mid]?.t ?? Infinity) <= t + .002) lo = mid + 1;
      else hi = mid;
    }
    const point = tr[lo - 1];
    if (point?.v) return { x: point.x, y: point.y };
    // Template matching drops a frame or two on compression noise; showing the
    // original for those frames is the export flicker. Bridge short gaps only
    // when the text reappears almost where it vanished (not a tab change).
    let prev = tr[lo - 2];
    for (let k = lo - 3; prev && !prev.v && k >= lo - 4 && k >= 0; k--) prev = tr[k];
    let next = tr[lo];
    for (let k = lo + 1; next && !next.v && k <= lo + 3 && k < tr.length; k++) next = tr[k];
    if (point && prev?.v && next?.v && next.t - prev.t <= 0.12) {
      if (Math.abs(next.x - prev.x) < 0.01 && Math.abs(next.y - prev.y) < 0.01)
        return { x: prev.x, y: prev.y };
      // Slide dropout: the text reappears a short, continuous move away.
      // Interpolate along that move so the replacement rides the slide
      // instead of exposing the original for a frame or two. A jump farther
      // than this is a screen cut, not a slide, and stays hidden.
      if (Math.abs(next.x - prev.x) <= 0.35 && Math.abs(next.y - prev.y) <= 0.12) {
        const f = (point.t - prev.t) / (next.t - prev.t);
        return { x: prev.x + (next.x - prev.x) * f, y: prev.y + (next.y - prev.y) * f };
      }
    }
    // Slide edge: the template text leaves the frame a few frames before the
    // screen (and the status icon left of the text) is fully gone, so matching
    // stops while the original is still visible at the edge. Follow the slide
    // out (or in) with its measured deceleration for those frames instead of
    // exposing the original. Only a fast, consistent move already at the edge
    // extrapolates; a screen cut or a stationary disappearance stays hidden.
    const extrapolate = (anchor: number, dir: 1 | -1) => {
      const a = tr[anchor], b = tr[anchor - dir], c = tr[anchor - 2 * dir];
      if (!a?.v || !b?.v || !c?.v || !point) return null;
      const dt1 = Math.abs(b.t - a.t), dt2 = Math.abs(c.t - b.t);
      if (dt1 <= 0 || dt1 > 0.05 || dt2 <= 0 || dt2 > 0.05) return null;
      // Travel steps: dir 1 = sliding out (anchor last seen), -1 = sliding in.
      const s1 = dir === 1 ? { x: a.x - b.x, y: a.y - b.y } : { x: b.x - a.x, y: b.y - a.y };
      const s2 = dir === 1 ? { x: b.x - c.x, y: b.y - c.y } : { x: c.x - b.x, y: c.y - b.y };
      if (s1.x * s2.x + s1.y * s2.y <= 0) return null;
      const vx = s1.x / dt1, vy = s1.y / dt1;
      if (Math.hypot(vx, vy) < 0.8) return null;
      const atEdge = dir === 1
        ? (vx > 0.8 && a.x + e.w > 0.8) || (vx < -0.8 && a.x < 0.2) || (vy > 0.8 && a.y + e.h > 0.8) || (vy < -0.8 && a.y < 0.2)
        : (vx > 0.8 && a.x < 0.25) || (vx < -0.8 && a.x + e.w > 0.75) || (vy > 0.8 && a.y < 0.25) || (vy < -0.8 && a.y + e.h > 0.75);
      if (!atEdge) return null;
      const gap = dir === 1 ? point.t - a.t : a.t - point.t;
      if (gap <= 0 || gap > 0.12) return null;
      const steps = Math.max(1, Math.round(gap / dt1));
      if (steps > 8) return null;
      const ratio = Math.hypot(s1.x, s1.y) / Math.max(1e-9, Math.hypot(s2.x, s2.y));
      const decay = Math.max(0.55, Math.min(0.95, dir === 1 ? ratio : 1 / Math.max(ratio, 1e-9)));
      let x = a.x, y = a.y;
      for (let k = 1; k <= steps; k++) {
        const f = dir === 1 ? decay ** k : decay ** -k;
        x += dir * s1.x * f; y += dir * s1.y * f;
      }
      // The icon left of the text outlives the text box at the right edge.
      const allow = 4.5 * e.h;
      if (x + e.w < -allow || x > 1 + allow || y + e.h < -allow || y > 1 + allow) return null;
      return { x, y };
    };
    let lastSeen = lo - 1;
    while (lastSeen >= 0 && !tr[lastSeen]?.v && lo - lastSeen <= 9) lastSeen--;
    if (lastSeen >= 0 && tr[lastSeen]?.v) { const p = extrapolate(lastSeen, 1); if (p) return p; }
    let firstSeen = lo;
    while (firstSeen < tr.length && !tr[firstSeen]?.v && firstSeen - lo <= 9) firstSeen++;
    if (firstSeen < tr.length && tr[firstSeen]?.v) { const p = extrapolate(firstSeen, -1); if (p) return p; }
    return null;
  }
  const first = tr[0], last = tr[tr.length - 1];
  if (!first || !last || t < first.t - 0.1 || t > last.t + 0.1) return null;
  let low = 0, high = tr.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((tr[mid]?.t ?? Infinity) < t) low = mid + 1;
    else high = mid;
  }
  const i = low;
  const b = tr[i], a = tr[Math.max(0, i - 1)];
  if (!a || !b) return null;
  const near = Math.abs(a.t - t) < Math.abs(b.t - t) ? a : b;
  if (!near.v) return null;
  if (!a.v || !b.v || b.t === a.t) return { x: near.x, y: near.y };
  const f = (t - a.t) / (b.t - a.t);
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}

const TW = 480;
function gray(v: HTMLVideoElement, c: HTMLCanvasElement) {
  const s = TW / v.videoWidth;
  const height = Math.round(v.videoHeight * s);
  if (c.width !== TW || c.height !== height) { c.width = TW; c.height = height; }
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("The video could not be read.");
  ctx.drawImage(v, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const g = new Float32Array(c.width * c.height);
  for (let i = 0; i < g.length; i++) g[i] = lum(d[i * 4] ?? 0, d[i * 4 + 1] ?? 0, d[i * 4 + 2] ?? 0);
  return { g, w: c.width, h: c.height };
}
const seek = (v: HTMLVideoElement, t: number) => new Promise<void>((r) => {
  if (v.currentTime === t && v.readyState >= 2) { r(); return; }
  v.addEventListener("seeked", () => r(), { once: true });
  v.currentTime = t;
});

/**
 * Scans the WHOLE recording once and finds every edit's original text in each
 * frame (template matching on downscaled grayscale frames). The template comes
 * from the frame where the text was detected (t0). Wherever the original text
 * is on screen — before or after t0, after scrolling or switching back to a
 * tab — the edit is shown there; elsewhere it is hidden.
 */
export async function trackEdits(src: string, edits: Edit[], fps: number, onProgress: (p: number) => void) {
  const v = document.createElement("video");
  v.muted = true; v.preload = "auto"; v.playsInline = true;
  await new Promise<void>((r, j) => { v.onloadeddata = () => r(); v.onerror = () => j(new Error("Video load fail")); v.src = src; });
  let reader: Awaited<ReturnType<typeof openTrackingFrames>> = null;
  try {
  const c = document.createElement("canvas");
  const t0 = Math.min(...edits.map((e) => e.start)), t1 = Math.max(...edits.map((e) => e.end));
  const total = Math.max(1, Math.ceil((t1 - t0) * fps));
  const times = [...new Set([...Array.from({ length: total + 1 }, (_, k) => Math.min(t1, t0 + k / fps)), ...edits.map((e) => e.t0 ?? e.start).filter((t) => t >= t0 && t <= t1)])].sort((a, b) => a - b);
  // Prefer decoding every real frame of the recording; sampled seeking is only a fallback.
  try { reader = await openTrackingFrames(src, { start: Math.max(0, t0 - 1 / fps), end: t1 + 1 / fps }, TW); } catch { /* Seek fallback for unsupported decoders. */ }
  const templateTimes = [...new Set(edits.map((e) => e.t0 ?? e.start))].sort((x, y) => x - y);
  let templateReader: Awaited<ReturnType<typeof openTrackingFrames>> = null;
  if (reader) { try { templateReader = await openTrackingFrames(src, templateTimes, TW); } catch { templateReader = null; } }
  type T = { e: Edit; matcher: ReturnType<typeof compileTextMatcher>; tx: number; thr: number; px: number; py: number; seen: boolean; pts: TrackPoint[]; vx: number; vy: number; lt: number };
  const items: T[] = [];
  try {
    let templateTime = -1;
    let templateFrame: ReturnType<typeof gray> | undefined;
    for (const e of [...edits].sort((a, b) => (a.t0 ?? a.start) - (b.t0 ?? b.start))) {
      const time = e.t0 ?? e.start;
      if (templateTime !== time) {
        // Templates must come through the same decoder as the scanned frames: the
        // player and WebCodecs convert colours slightly differently, which made
        // exact picture matching fail on every frame.
        let decoded: Awaited<ReturnType<NonNullable<typeof templateReader>["next"]>> = null;
        if (templateReader) { try { decoded = await templateReader.next(); } catch { decoded = null; } }
        if (decoded && reader) templateFrame = decoded;
        else { await seek(v, time); templateFrame = gray(v, c); }
        templateTime = time;
      }
      const f0 = templateFrame;
      if (!f0) throw new Error("The video could not be read.");
      const b = e.context ?? e;
      const tx = Math.round(b.x * f0.w), ty = Math.round(b.y * f0.h);
      const tw = Math.min(f0.w - tx, Math.max(4, Math.round(b.w * f0.w))), th = Math.min(f0.h - ty, Math.max(3, Math.round(b.h * f0.h)));
      const tpl = new Float32Array(tw * th);
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) tpl[y * tw + x] = f0.g[(ty + y) * f0.w + tx + x] ?? 0;
      let mean = 0; for (const q of tpl) mean += q; mean /= tpl.length;
      let dev = 0; for (const q of tpl) dev += Math.abs(q - mean); dev /= tpl.length;
      // Blank regions can match the status bar or any white row; never track them as text.
      // One blank template must not abort the shared scan for every other edit: Save pins it instead.
      if (dev < 3) continue;
      // Pictures require closer pixel agreement than letters: a relaxed text-shape
      // match must never paint an uploaded picture over another screen.
      const thr = e.image ? Math.max(4, dev * 0.16) : Math.max(10, dev * 0.3); // graph boxes track like text, never picture-strict
      items.push({ e, matcher: compileTextMatcher(tpl, tw, th, f0.w), tx, thr, px: tx, py: ty, seen: false, pts: [], vx: 0, vy: 0, lt: -1 });
    }
  } finally { await templateReader?.close().catch(() => {}); }
  if (items.length === 0) return new Map<string, TrackPoint[]>();
  let previous: Float32Array | undefined;
  let previousTime = -Infinity;
  // Background tabs throttle setTimeout to ~1 s; a message-channel yield keeps Save moving.
  const channel = new MessageChannel();
  const yieldNow = () => new Promise<void>((r) => { channel.port1.onmessage = () => r(); channel.port2.postMessage(0); });
  const columnSame = (a: Float32Array, b: Float32Array, w: number, h: number, x0: number, x1: number) => {
    const lo = Math.max(0, x0), hi = Math.min(w, x1);
    for (let y = 0; y < h; y += 1) { const o = y * w; for (let x = lo; x < hi; x += 2) if (Math.abs((a[o + x] ?? 0) - (b[o + x] ?? 0)) > 6) return false; }
    return true;
  };
  const span = Math.max(1e-6, t1 - t0);
  for (let k = 0; ; k++) {
    let frame: (ReturnType<typeof gray> & { t?: number }) | null = null;
    let t: number;
    if (reader) {
      try { frame = await reader.next(); }
      catch { await reader.close().catch(() => {}); reader = null; }
      if (!frame) {
        if (reader) break; // all frames decoded
        // Decoder failed midway: continue with seeking from the last handled time.
        const resume = previousTime;
        k = times.findIndex((v) => v > resume + 1e-6);
        if (k < 0) break;
      }
    }
    if (frame) t = frame.t ?? 0;
    else {
      const next = times[k];
      if (next === undefined) break;
      t = next;
      await seek(v, t); frame = gray(v, c);
    }
    const f = frame;
    const frameTime = f.t ?? t;
    previousTime = frameTime;
    const prior = previous?.length === f.g.length ? previous : undefined;
    let unchanged = !!prior;
    if (prior) { const g = f.g; for (let i = 0; i < g.length; i++) if (g[i] !== prior[i]) { unchanged = false; break; } }
    previous = f.g;
    for (const it of items) {
      if (t < it.e.start - 0.5 / fps || t > it.e.end + 0.5 / fps) continue;
      const last = it.pts.at(-1);
      if (last?.t === frameTime) continue;
      if (unchanged && last) { it.pts.push({ ...last, t: frameTime }); continue; }
      // Text still absent and its whole column unchanged: same answer, skip the costly search.
      const tw = Math.round((it.e.context ?? it.e).w * f.w);
      const sinceSeen = it.lt >= 0 ? frameTime - it.lt : Infinity;
      if (!it.e.image && !it.e.graph && !it.seen && sinceSeen > 0.5 && last && !last.v && prior && columnSame(f.g, prior, f.w, f.h, it.tx - 12, it.tx + tw + 12)) { it.pts.push({ ...last, t: frameTime }); continue; }
      // Predict where scrolling/sliding has carried the text. Keep predicting
      // for half a second after a dropout so a slide can be reacquired along
      // its motion instead of only in the original column.
      const predicted = it.lt >= 0 && sinceSeen <= 0.5
        ? { x: Math.round(it.px + it.vx * Math.min(sinceSeen, .35)), y: Math.round(it.py + it.vy * Math.min(sinceSeen, .35)) }
        : undefined;
      // The full-column shape recovery is the slow part; while text is absent run it every other frame.
      let best = it.matcher.find(f, { x: it.px, y: it.py }, it.tx, it.seen, it.thr, it.seen || k % 2 === 0, !it.e.image && !it.e.graph, { predicted, pictureArea: !!it.e.image || !!it.e.graph });
      // A picture area already on screen may blur while scrolling: accept a looser match,
      // but only right next to where it just was, never somewhere else in the video.
      if (best.s > it.thr && it.e.image && it.seen) {
        const near = it.matcher.find(f, { x: it.px, y: it.py }, it.tx, true, it.thr * 1.8, false, false, { predicted, localOnly: true, pictureArea: true });
        if (near.s <= it.thr * 1.8) best = { ...near, s: it.thr };
      }
      const ok = best.s <= it.thr;
      let sx = best.x, sy = best.y;
      if (ok) {
        // Sub-pixel position so replacements do not jitter up and down by a tracking pixel.
        const th = Math.round((it.e.context ?? it.e).h * f.h);
        const r = it.matcher.refine(f, best.x, best.y, !!it.e.image || !!it.e.graph || best.x < 0 || best.y < 0 || best.x + tw > f.w || best.y + th > f.h);
        sx += r.dx; sy += r.dy;
        if (it.seen && sinceSeen > 0 && sinceSeen <= 0.12) {
          const nvx = (sx - it.px) / sinceSeen, nvy = (sy - it.py) / sinceSeen;
          it.vx = it.vx * .3 + nvx * .7; it.vy = it.vy * .3 + nvy * .7;
        } else if (!it.seen && sinceSeen > 0.5) { it.vx = 0; it.vy = 0; }
        it.px = best.x; it.py = best.y; it.lt = frameTime;
      }
      // On a miss keep velocity + last-seen time: the next frames may still
      // reacquire the text along its slide motion (see predicted above).
      it.seen = ok;
      const b = it.e.context ?? it.e;
      it.pts.push({ t: frameTime, x: sx / f.w + it.e.x - b.x, y: sy / f.h + it.e.y - b.y, v: ok, frame: true });
    }
    onProgress(Math.min(1, Math.max(0, (frameTime - t0) / span)));
    if (k % 4 === 0) await yieldNow();
  }
  const out = new Map<string, TrackPoint[]>();
  for (const it of items) {
    const pts = it.pts;
    // No blind dropout filling: a tab change can occupy even a single frame.
    out.set(it.e.id, pts);
  }
  return out;
  } finally { await reader?.close(); v.removeAttribute("src"); v.load(); }
}

/** Horizontal progress bar near a percentage, relative to the text box (normalized units). */
export type Bar = {
  dx0: number; dx1: number; dy: number; h: number; fill: string; track: string; bg: string;
  inset?: number; softness?: number;
  /** Right end of the recorded coloured fill, relative to the text box; equal to dx0 when no fill was visible. */
  fx?: number;
  /** Only rounded recordings get rounded caps in the flat fallback drawing. */
  round?: boolean;
  /** Track colour was guessed (100% row shows no track); a sibling row's real track wins. */
  trackGuessed?: boolean;
};

/** Separate the bar's solid thickness from its recorded antialiased/blurred fringe. */
export function measureBarEdges(profile: number[]) {
  const peak = Math.max(...profile, 1);
  const coverage = profile.map(value => value / peak);
  const crossing = (threshold: number, reverse: boolean) => {
    for (let k = 1; k < coverage.length; k++) {
      const a = reverse ? coverage.length - k : k - 1;
      const b = reverse ? a - 1 : a + 1;
      const va = coverage[a] ?? 0, vb = coverage[b] ?? 0;
      if (va < threshold && vb >= threshold) return a + (b - a) * (threshold - va) / (vb - va);
    }
    return reverse ? coverage.length - 1 : 0;
  };
  const top = crossing(.5, false), bottom = crossing(.5, true);
  const edgeWidth = ((crossing(.9, false) - crossing(.1, false)) + (crossing(.1, true) - crossing(.9, true))) / 2;
  // A sharp pixel edge already gets native canvas antialiasing; don't blur it twice.
  return { top, bottom, softness: Math.max(0, (edgeWidth - .8) / 2.56) };
}

export function parsePercent(s: string): number | null {
  const m = s.match(/(-?\d+(?:[.,]\d+)?)\s*%/);
  if (!m?.[1]) return null;
  const v = parseFloat(m[1].replace(",", "."));
  return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : null;
}

/**
 * Find the track+fill bar belonging to a percentage label: on the same row left
 * of the label (Instagram) or just below the row spanning under it (TikTok).
 * A pixel belongs to a bar only when it differs from the pixels above AND below
 * it, so card margins, page backgrounds and vertical shadows never extend it.
 *
 * Fill/track segmentation is colour-agnostic: TikTok fills are often white on
 * a dark track, black on a light track or plain grey — none of which has any
 * chroma. The old chroma-only search found no bar at all for those rows (or
 * sampled the fill colour as the "track" at 98-100%), so changing the
 * percentage never moved the bar. Segments are split at the strongest colour
 * transition and colours are the median of each segment's solid core, never
 * an antialiased edge or a mean dragged by compression noise.
 */
export function findBar(d: Uint8ClampedArray, w: number, h: number, W: number, H: number, box: Box, pct?: number | null): Bar | undefined {
  const tx = Math.round(box.x * W), ty0 = Math.round(box.y * H), ty1 = Math.round((box.y + box.h) * H);
  const bh = ty1 - ty0;
  if (bh < 3 || tx < W * 0.25) return undefined;
  const k = Math.max(3, Math.ceil(bh * 1.7));
  const px = (x: number, y: number) => { const i = (Math.max(0, Math.min(h - 1, y)) * w + x) * 4; return [d[i] ?? 0, d[i + 1] ?? 0, d[i + 2] ?? 0] as const; };
  const dist = (a: readonly number[], b: readonly number[]) => Math.abs((a[0] ?? 0) - (b[0] ?? 0)) + Math.abs((a[1] ?? 0) - (b[1] ?? 0)) + Math.abs((a[2] ?? 0) - (b[2] ?? 0));
  const chroma = (c: readonly number[]) => Math.max(...c) - Math.min(...c);
  const bg = dominantColor(d, w, 0, Math.max(0, ty0 - bh), Math.max(1, tx), Math.min(h, ty1 + bh));
  // The reference row above a TikTok bar is the label row: when the fill
  // colour equals the text colour (white/black), ink columns above the bar
  // made bar pixels "invisible". A pixel far from the card background is bar
  // regardless of what sits above or below it.
  const visible = (x: number, y: number) => {
    const c = px(x, y);
    return (dist(c, px(x, y - k)) > 6 && dist(c, px(x, y + k)) > 6) || dist(c, bg) > 36;
  };
  const medianOf = (values: number[]) => { const v = [...values].sort((a, z) => a - z); return v[Math.floor(v.length / 2)] ?? 0; };
  const medianColour = (cols: readonly (readonly number[])[]) => [0, 1, 2].map(c => medianOf(cols.map(q => q[c] ?? 0)));

  type Run = { y: number; a: number; b: number; zone: number };
  const runs: Run[] = [];
  const collect = (from: number, to: number, zone: number) => {
    for (let y = Math.max(0, from); y < Math.min(h, to); y++) {
      // Rows through the label stop at it; rows below it may run underneath it.
      const limit = y >= ty0 && y < ty1 ? tx : w;
      let a = -1;
      for (let x = 0; x < limit; x++) {
        const on = visible(x, y) || (a >= 0 && [1, 2, 3, 4].some(step => x + step < limit && visible(x + step, y)));
        if (on && a < 0) a = x;
        if ((!on || x === limit - 1) && a >= 0) {
          const b = on ? x : x - 1;
          if (b > tx * .6 && b - a + 1 >= W * .18) runs.push({ y, a, b, zone });
          a = -1;
        }
      }
    }
  };
  collect(ty0 - bh, ty1 + bh, 0);
  collect(ty1 + bh, ty1 + Math.ceil(bh * 2.5), 1);
  // One candidate per bar: rows of the same bar repeat the same run.
  const candidates: Run[] = [];
  for (const run of runs) {
    if (candidates.some(c => Math.abs(c.a - run.a) <= 3 && Math.abs(c.b - run.b) <= 3 && Math.abs(c.y - run.y) <= bh)) continue;
    candidates.push(run);
  }
  // Near rows first, then the longest span; a candidate that fails validation
  // (divider, banner, text row) falls through to the next instead of giving up.
  candidates.sort((p, q) => p.zone - q.zone || (q.b - q.a) - (p.b - p.a));

  for (const best of candidates) {
    const up = (x: number) => px(x, best.y - k), down = (x: number) => px(x, best.y + k);
    const extent = (x: number) => {
      const refUp = up(x), refDown = down(x);
      const on = (y: number) => { const c = px(x, y); return (dist(c, refUp) > 6 && dist(c, refDown) > 6) || dist(c, bg) > 36; };
      let top = best.y, bot = best.y;
      while (top > 0 && on(top - 1) && best.y - top < bh) top--;
      while (bot < h - 1 && on(bot + 1) && bot - best.y < bh) bot++;
      return { top, bot };
    };
    const span = best.b - best.a + 1;
    const sampleXs = [.2, .5, .8].map(f => Math.min(best.b, best.a + Math.floor(span * f)));
    const spans = sampleXs.map(extent);
    const top = Math.min(...spans.map(s => s.top)), bot = Math.max(...spans.map(s => s.bot));
    const thickness = bot - top + 1;
    if (thickness > Math.max(5, bh * 2.4) || thickness < 2) continue;
    const midY = Math.round((top + bot) / 2);
    // Coverage: a real bar is solid across its span; a text row is mostly gaps.
    let covered = 0;
    for (let x = best.a; x <= best.b; x++) if (visible(x, midY)) covered++;
    if (covered < span * .82) continue;
    // Column colour = per-channel median over the bar's rows, so soft top /
    // bottom rows and single-pixel noise never become the sampled colour.
    const colColour = (x: number) => medianColour(Array.from({ length: thickness }, (_, i) => px(x, top + i)));
    const cols: (readonly number[])[] = [];
    for (let x = best.a; x <= best.b; x++) cols.push(colColour(x));
    // Best two-segment split by within-segment variance (prefix sums).
    const pre = [0, 1, 2].map(() => new Float64Array(span + 1));
    const pre2 = [0, 1, 2].map(() => new Float64Array(span + 1));
    for (let i = 0; i < span; i++) for (let c = 0; c < 3; c++) {
      const v = cols[i]?.[c] ?? 0;
      (pre[c] as Float64Array)[i + 1] = (pre[c]?.[i] ?? 0) + v;
      (pre2[c] as Float64Array)[i + 1] = (pre2[c]?.[i] ?? 0) + v * v;
    }
    const segVar = (from: number, to: number) => {
      const n = to - from;
      if (n <= 0) return 0;
      let total = 0;
      for (let c = 0; c < 3; c++) {
        const sum = (pre[c]?.[to] ?? 0) - (pre[c]?.[from] ?? 0);
        total += ((pre2[c]?.[to] ?? 0) - (pre2[c]?.[from] ?? 0)) - (sum * sum) / n;
      }
      return total;
    };
    let split = -1, splitCost = Infinity;
    for (let s = 2; s <= span - 2; s++) {
      const cost = segVar(0, s) + segVar(s, span);
      if (cost < splitCost) { splitCost = cost; split = s; }
    }
    const coreMedian = (from: number, to: number) => {
      // Solid core only: drop cap/transition columns at both segment ends.
      const inset = Math.min(3, Math.floor((to - from) / 4));
      const lo = from + inset, hi = Math.max(lo + 1, to - inset);
      return medianColour(cols.slice(lo, hi));
    };
    const uniformShare = (from: number, to: number, colour: readonly number[]) => {
      if (to <= from) return 1;
      let n = 0;
      for (let i = from; i < to; i++) if (dist(cols[i] ?? [0, 0, 0], colour) <= 30) n++;
      return n / (to - from);
    };
    const expectedFx = pct !== null && pct !== undefined ? best.a + (span * pct) / 100 : null;
    let fillEnd = best.a; // edge coordinate: first track column
    let fillColour: number[] | null = null;
    let trackColour: number[] | null = null;
    let trackGuessed = false;
    const whole = coreMedian(0, span);
    const segmented = split > 0 && (() => {
      const left = coreMedian(0, split), right = coreMedian(split, span);
      return dist(left, right) > 36 && uniformShare(0, split, left) >= .8 && uniformShare(split, span, right) >= .8;
    })();
    if (segmented) {
      fillEnd = best.a + split;
      fillColour = coreMedian(0, split);
      trackColour = coreMedian(split, span);
      // A strong transition nowhere near the labelled percentage belongs to
      // some other element, not this row's bar.
      if (expectedFx !== null && pct !== null && pct !== undefined && pct > 2 && pct < 98
        && Math.abs(fillEnd - expectedFx) > Math.max(14, span * .16)) continue;
    } else {
      // Gradient fills (Instagram) are not two flat segments; fall back to the
      // last strongly coloured column as the fill end.
      let chromaEnd = -1, peak = 0;
      for (let i = 0; i < span; i++) { const c = chroma(cols[i] ?? [0, 0, 0]); if (c > 50) { chromaEnd = i; peak = Math.max(peak, c); } }
      if (chromaEnd >= 1 && chromaEnd < span - 2) {
        fillEnd = best.a + chromaEnd + 1;
        const core = cols.slice(0, chromaEnd + 1).filter(c => chroma(c) >= peak * .8);
        fillColour = medianColour(core.length ? core : cols.slice(0, chromaEnd + 1));
        trackColour = coreMedian(chromaEnd + 1, span);
      } else if (uniformShare(0, span, whole) >= .85) {
        // One flat colour across the whole span: the labelled percentage says
        // whether it is an empty track (0%) or a full fill (100%). Without a
        // label keep the historical reading: an empty grey track.
        if (pct !== null && pct !== undefined && pct >= 98) {
          fillEnd = best.b + 1;
          fillColour = whole;
          trackColour = lum(bg[0] ?? 0, bg[1] ?? 0, bg[2] ?? 0) < 128 ? [47, 47, 47] : [232, 232, 232];
          trackGuessed = true;
        } else if (pct === null || pct === undefined || pct <= 2) {
          fillEnd = best.a;
          trackColour = whole;
        } else continue; // mid percentage but no visible fill/track split: not this bar
      } else continue;
    }
    if (!trackColour) continue;
    const hasFill = fillColour !== null && fillEnd > best.a;
    if (thickness < (hasFill ? 2 : 3)) continue;
    const coreX = hasFill ? Math.round((best.a + fillEnd - 1) / 2) : Math.round((fillEnd + best.b) / 2);
    const profileTop = Math.max(0, top - 2), profileBottom = Math.min(h - 1, bot + 2);
    const coreColour = (hasFill ? fillColour : trackColour) ?? trackColour;
    const refUp = dist(coreColour, bg) > 36 ? bg : up(coreX);
    const profile = Array.from({ length: profileBottom - profileTop + 1 }, (_, i) => dist(px(coreX, profileTop + i), refUp));
    const edges = measureBarEdges(profile);
    // TikTok bars are about as thick as the value's letters (at half coverage;
    // compression halos are wider). Anything taller is a block, not a bar.
    if (edges.bottom - edges.top > Math.max(4, bh * 1.5)) continue;
    if (!hasFill && edges.bottom - edges.top < 3) continue; // divider line, not a 0% track
    const inset = Math.max(0, (thickness - (edges.bottom - edges.top)) / 2);
    // Rounded caps cover visibly less height at their first column than in the
    // body, measured against that column's own segment colour.
    const cover = (x: number) => {
      const target = (hasFill && x < fillEnd ? fillColour : trackColour) ?? trackColour;
      const ref = dist(target, bg) > 36 ? bg : up(x);
      const full = Math.max(1, dist(target, ref));
      let n = 0;
      for (let y = top; y <= bot; y++) n += Math.min(1, dist(px(x, y), ref) / full);
      return n;
    };
    const round = thickness >= 5 && cover(best.a + 1) < cover(Math.min(best.b, best.a + thickness)) * .7;
    return {
      dx0: (best.a - tx) / W, dx1: (best.b + 1 - tx) / W, dy: (top - ty0) / H, h: thickness / H,
      fill: hasFill && fillColour ? hex(fillColour) : "", track: hex(trackColour), bg: hex(bg),
      inset: inset / H, softness: edges.softness / H, fx: (fillEnd - tx) / W, round,
      ...(trackGuessed ? { trackGuessed: true } : {}),
    };
  }
  return undefined;
}

export function detectBar(ctx: CanvasRenderingContext2D, W: number, H: number, box: Box, pct?: number | null): Bar | undefined {
  return findBar(ctx.getImageData(0, 0, W, H).data, W, H, W, H, box, pct);
}
const rgb = (c: string) => { const v = parseInt(c.replace("#", "").padEnd(6, "0").slice(0, 6), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };

/**
 * Rebuilds a bar at a new fill length using only the bar's own recorded
 * columns: its left cap, body, fill end and track end are copied from the
 * frame, so thickness, blur, corner shape and colour stay exactly as recorded.
 * Coordinates are strip-relative pixels. `base` is the strip with the bar removed.
 * Missing parts (no recorded fill or track) are painted with the recorded
 * column's own coverage profile instead of a synthetic rectangle.
 */
export function rebuildBarStrip(orig: Uint8ClampedArray, base: Uint8ClampedArray, width: number, height: number,
  g: { x0: number; x1: number; fillEnd: number; newEnd: number; cap: number; fill: string; track: string }) {
  const out = new Uint8ClampedArray(base);
  const { x0, x1, fillEnd, newEnd, cap } = g;
  const fillW = fillEnd - x0, trackW = x1 - fillEnd, newW = newEnd - x0;
  const hasFillCols = fillW >= 2, hasTrackCols = trackW >= 2;
  const fillRgb = g.fill ? rgb(g.fill) : undefined, trackRgb = rgb(g.track);
  const clampX = (x: number) => Math.max(0, Math.min(width - 1, Math.round(x)));
  const shape = clampX(hasFillCols ? (x0 + fillEnd) / 2 : hasTrackCols ? (fillEnd + x1) / 2 : (x0 + x1) / 2);
  const midRow = Math.floor(height / 2);
  const at = (x: number, y: number) => (y * width + x) * 4;
  const core = [0, 1, 2].map(c => (orig[at(shape, midRow) + c] ?? 0) - (base[at(shape, midRow) + c] ?? 0));
  const coreLen = core.reduce((s, v) => s + v * v, 0) || 1;
  // Vertical coverage profile of the recorded bar (solid core, soft fringe
  // rows, nothing outside): painting with it keeps the exact recorded
  // thickness and blur instead of a synthetic rectangle.
  const alphaAt = (sx: number, y: number) => {
    const s = clampX(sx);
    let a = 0;
    for (let c = 0; c < 3; c++) a += ((orig[at(s, y) + c] ?? 0) - (base[at(s, y) + c] ?? 0)) * (core[c] ?? 0);
    return Math.max(0, Math.min(1, a / coreLen));
  };
  const profile = Array.from({ length: height }, (_, y) => alphaAt(shape, y));
  const copy = (x: number, sx: number) => {
    const s = clampX(sx);
    for (let y = 0; y < height; y++) for (let c = 0; c < 4; c++) out[at(x, y) + c] = orig[at(s, y) + c] ?? 0;
  };
  const blend = (x: number, colour: number[] | undefined, alphas: number[]) => {
    if (!colour) return;
    for (let y = 0; y < height; y++) {
      const a = Math.max(0, Math.min(1, alphas[y] ?? 0));
      if (!a) continue;
      for (let c = 0; c < 3; c++) out[at(x, y) + c] = (out[at(x, y) + c] ?? 0) + ((colour[c] ?? 0) - (out[at(x, y) + c] ?? 0)) * a;
    }
  };
  const paint = (x: number, colour: number[] | undefined, scale = 1) =>
    blend(x, colour, profile.map(a => a * scale));
  // A uniform segment is painted with its exact sampled (median core) colour,
  // so compression noise in any single recorded column cannot shift the new
  // bar's colour. A gradient segment keeps copying its recorded columns.
  const uniform = (from: number, to: number, colour: number[] | undefined) => {
    if (!colour) return false;
    if (to - from < 2) return true;
    for (let x = Math.ceil(from); x < to; x += Math.max(1, Math.floor((to - from) / 24))) {
      const i = at(clampX(x), midRow);
      const dd = Math.abs((orig[i] ?? 0) - (colour[0] ?? 0)) + Math.abs((orig[i + 1] ?? 0) - (colour[1] ?? 0)) + Math.abs((orig[i + 2] ?? 0) - (colour[2] ?? 0));
      if (dd > 40) return false;
    }
    return true;
  };
  const fillUniform = uniform(x0, fillEnd, fillRgb);
  const trackUniform = uniform(fillEnd, x1, trackRgb);
  let fillBodyMax = Math.floor(fillEnd - cap - 1);
  if (fillBodyMax < x0 + 1) fillBodyMax = shape;
  // Stay a cap's width away from the recorded fill end: compression blurs fill colour into the track there.
  const trackBodyMin = Math.ceil(fillEnd + cap), trackBodyMax = Math.max(trackBodyMin, Math.floor(x1 - cap - 1));
  const paintTrack = (x: number, scale: number) => {
    const c = x + .5;
    if (scale >= .99 && hasTrackCols && x1 - c <= cap) copy(x, Math.max(x, Math.min(trackBodyMin, x1 - 1)));
    else if (trackUniform || !hasTrackCols) paint(x, trackRgb, scale);
    else if (scale >= .99) copy(x, Math.max(trackBodyMin, Math.min(x, trackBodyMax)));
    else paint(x, trackRgb, scale);
  };
  for (let x = 0; x < width; x++) {
    // Never paint outside the recorded footprint: the old paint path filled
    // columns left of the bar start, extending it with a ghost edge.
    const overlap = Math.min(x + 1, x1) - Math.max(x, x0);
    if (overlap <= 0) continue;
    const c = x + .5, dEnd = newEnd - c;
    const fillCover = Math.max(0, Math.min(x + 1, newEnd) - Math.max(x, x0));
    if (fillCover <= 0) {
      // Track column. Shrinking the percentage repaints every old fill column
      // with the exact track colour, so no ghost fill survives.
      if (newW < .5 && hasTrackCols && c - x0 < cap && overlap >= .99)
        copy(x, Math.max(trackBodyMin, Math.min(width - 1, x1 - (c - x0) - .5))); // rounded left track cap
      else paintTrack(x, overlap);
      continue;
    }
    if (newW < cap * 1.5 && fillRgb) {
      // Small fill: left and right caps overlap. The pill shape is the lesser
      // of the two recorded cap coverages, over the track.
      paintTrack(x, overlap);
      const endSrc = fillEnd - dEnd - .5;
      const alphas = Array.from({ length: height }, (_, y) => {
        const left = hasFillCols && x < fillEnd ? alphaAt(x, y) : (profile[y] ?? 0);
        const right = hasFillCols && endSrc >= x0 ? alphaAt(endSrc, y) : (profile[y] ?? 0);
        return Math.min(left, right) * fillCover;
      });
      blend(x, fillRgb, alphas);
      continue;
    }
    if (fillCover < overlap) {
      // Column straddling the new fill end: track underneath, fill blended by
      // its exact horizontal coverage so the width lands within a pixel.
      paintTrack(x, overlap);
      const endSrc = fillEnd - dEnd - .5;
      const alphas = Array.from({ length: height }, (_, y) =>
        (hasFillCols && endSrc >= x0 ? alphaAt(endSrc, y) : (profile[y] ?? 0)) * fillCover);
      blend(x, fillRgb, alphas);
      continue;
    }
    // Solid fill column.
    const endSrc = fillEnd - dEnd - .5;
    if (overlap >= .99 && dEnd <= cap && hasFillCols && endSrc >= x0) copy(x, endSrc); // recorded end cap shape
    else if (overlap >= .99 && c - x0 < cap && hasFillCols && fillUniform) copy(x, Math.min(x, shape)); // recorded left cap
    else if (fillUniform || !hasFillCols) paint(x, fillRgb, overlap);
    else if (overlap >= .99) copy(x, Math.min(x, fillBodyMax)); // gradient body
    else paint(x, fillRgb, overlap);
  }
  return out;
}
// Rebuilt bar strips cached per edit: rebuilding from each frame's compressed
// pixels made the bar colour/thickness shimmer (flicker) while preview and
// export disagreed. Reuse the strip while the recorded bar barely changes;
// it still translates with tracking/slide, and any real screen change rebuilds.
const barStripCache = new WeakMap<object, { sig: string; original: Uint8ClampedArray; image: ImageData }>();

/** Filled length of a bar track at a percentage: exactly that share of the whole track. */
export function barFillWidth(trackWidth: number, pct: number) {
  return trackWidth * Math.min(100, Math.max(0, pct)) / 100;
}

export function drawBar(ctx: CanvasRenderingContext2D, src: CanvasRenderingContext2D | null, W: number, H: number, tx: number, ty: number, bar: Bar, pct: number, adjustments?: BarAdjustments, cacheKey?: object) {
  const x0 = (tx + bar.dx0) * W, x1 = (tx + bar.dx1) * W, y = (ty + bar.dy) * H, h = bar.h * H;
  const settings = resolveBarAdjustments(adjustments);
  const adjusted = settings.x !== 0 || settings.y !== 0 || settings.thickness !== 100 || settings.blur !== 0 || settings.brightness !== 100;
  // Restore the old bar using this frame's background, not a detection-time
  // white rectangle. Only its thin footprint (including AA edges) is touched.
  if (src) {
    const left = Math.max(0, Math.floor(x0) - 1), top = Math.max(0, Math.floor(y) - 1);
    const width = Math.min(W - left, Math.ceil(x1) + 1 - left), height = Math.min(H - top, Math.ceil(y + h) + 1 - top);
    if (width > 0 && height > 0) {
      const patch = src.getImageData(left, top, width, height);
      const original = new Uint8ClampedArray(patch.data);
      const above = src.getImageData(left, Math.max(0, top - 2), width, 1).data;
      const below = src.getImageData(left, Math.min(H - 1, top + height + 1), width, 1).data;
      for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
        const f = (py + 3) / (height + 5), i = (py * width + px) * 4;
        for (let c = 0; c < 3; c++) patch.data[i + c] = (above[px * 4 + c] ?? 0) * (1 - f) + (below[px * 4 + c] ?? 0) * f;
      }
      if (bar.fx !== undefined) {
        // Rebuild from the recording's own pixels: no new shape, colour or thickness.
        const sig = [W, H, width, height, pct, bar.dx0, bar.dx1, bar.dy, bar.h, bar.fx, bar.fill, bar.track,
          Math.round((x0 - left) * 4), Math.round((y - top) * 4)].join("|");
        const cached = cacheKey ? barStripCache.get(cacheKey) : undefined;
        let image: ImageData | undefined;
        if (cached?.sig === sig && cached.original.length === original.length) {
          let delta = 0, samples = 0;
          for (let i = 0; i < original.length; i += 16) { delta += Math.abs((original[i] ?? 0) - (cached.original[i] ?? 0)); samples++; }
          if (samples > 0 && delta / samples < 1.5) image = cached.image;
        }
        if (!image) {
          const rebuilt = rebuildBarStrip(original, patch.data, width, height, {
            x0: x0 - left, x1: x1 - left, fillEnd: (tx + bar.fx) * W - left, newEnd: x0 - left + barFillWidth(x1 - x0, pct),
            cap: Math.max(2, Math.round(h)), fill: bar.fill, track: bar.track,
          });
          image = new ImageData(rebuilt, width, height);
          if (cacheKey) barStripCache.set(cacheKey, { sig, original, image });
        }
        if (adjusted) ctx.putImageData(patch, left, top); // restore old footprint before the offset layer
        if (!adjusted || typeof document === "undefined") { ctx.putImageData(image, left, top); return; }
        const layer = document.createElement("canvas");
        layer.width = width; layer.height = height;
        layer.getContext("2d")?.putImageData(image, 0, 0);
        const scaled = height * settings.thickness / 100;
        ctx.save();
        ctx.filter = `blur(${settings.blur}px) brightness(${settings.brightness}%)`;
        ctx.drawImage(layer, left + settings.x, top + height / 2 - scaled / 2 + settings.y, width, scaled);
        ctx.restore();
        return;
      }
      ctx.putImageData(patch, left, top);
    }
  } else { ctx.fillStyle = bar.bg; ctx.fillRect(x0, y, x1 - x0, h); }
  const inset = Math.min(h / 3, (bar.inset ?? 0) * H), thickness = (h - inset * 2) * settings.thickness / 100;
  const softness = (bar.softness ?? 0) * H + settings.blur;
  const filtered = softness > 0 || settings.brightness !== 100;
  if (filtered) { ctx.save(); ctx.filter = `blur(${softness}px) brightness(${settings.brightness}%)`; }
  // Change thickness about the existing centre, never stretch its horizontal span.
  const drawY = y + h / 2 - thickness / 2 + settings.y;
  const shape = (x: number, wd: number) => {
    if (!bar.round) { ctx.fillRect(x + settings.x, drawY, wd, thickness); return; }
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x + settings.x, drawY, wd, thickness, Math.min(thickness / 2, wd / 2)); else ctx.rect(x + settings.x, drawY, wd, thickness); ctx.fill();
  };
  ctx.fillStyle = bar.track; shape(x0, x1 - x0);
  const fw = barFillWidth(x1 - x0, pct);
  // Track always paints (covers the old fill even if the fill colour is
  // unknown); fill paints only with a sampled colour.
  if (fw > 0 && bar.fill) { ctx.fillStyle = bar.fill; shape(x0, fw); }
  if (filtered) ctx.restore(); // brightness/blur never affect the percentage text
}
