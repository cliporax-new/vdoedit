/**
 * Graph-curve editing: grab the recorded bright curve itself and bend it.
 * No visible points, no new graph — the existing coloured line is reshaped
 * where the finger pulls it, erased underneath and redrawn in its original
 * colour/thickness so it still looks like the same line.
 *
 * Internally the curve shape is kept as fractions of the graph box (0..1),
 * so the same edit renders at any video size and the whole box can be
 * tracked through the recording exactly like a text edit — Save follows it,
 * Export draws it. Those shape samples are never shown to the user.
 */

export type GraphPoint = { x: number; y: number };

export type GraphEditData = {
  /** Edited curve control points, fractions of the graph box. */
  points: GraphPoint[];
  /** Curve as recorded; erased from every frame before the new one is drawn. */
  originalPoints: GraphPoint[];
  /** Curve colour sampled from the recording. */
  color: string;
  /** Line thickness as a fraction of the graph box height. */
  thickness: number;
  /** Background colour sampled inside the graph box. */
  bg: string;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const hex = (c: readonly number[]) => "#" + c.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
export const rgbOf = (color: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return [236, 72, 153];
  const n = parseInt(m[1] ?? "ec4899", 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** A pixel belongs to a coloured curve when it is bright and strongly saturated (labels/grid are white/grey). */
export function isCurvePixel(r: number, g: number, b: number): boolean {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  return max >= 110 && max - min >= 55;
}

export type DetectedGraph = {
  points: GraphPoint[];
  color: string;
  thickness: number;
  bg: string;
  coverage: number;
};

/**
 * Find the curve inside an RGBA crop of the graph box. The dominant saturated
 * colour wins (pink/magenta/purple retention curves), each column contributes
 * its median curve row, and the curve shape is sampled along the result.
 * Returns null when no clear curve is there.
 */
export function detectGraphCurve(data: Uint8ClampedArray | number[], w: number, h: number): DetectedGraph | null {
  if (w < 40 || h < 30) return null;
  // Background: most common quantized colour in the crop.
  const bins = new Map<number, [number, number, number, number]>();
  const hueBins = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4] ?? 0, g = data[i * 4 + 1] ?? 0, b = data[i * 4 + 2] ?? 0;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bin = bins.get(key) ?? [0, 0, 0, 0];
    bin[0]++; bin[1] += r; bin[2] += g; bin[3] += b; bins.set(key, bin);
    if (isCurvePixel(r, g, b)) {
      // Hue-ish bucket: which channels dominate, so pink does not mix with blue.
      const hk = (r > 140 ? 4 : 0) | (g > 140 ? 2 : 0) | (b > 140 ? 1 : 0);
      const hb = hueBins.get(hk) ?? [0, 0, 0, 0];
      hb[0]++; hb[1] += r; hb[2] += g; hb[3] += b; hueBins.set(hk, hb);
    }
  }
  const bgBin = [...bins.values()].sort((a, z) => z[0] - a[0])[0];
  const bg: [number, number, number] = bgBin ? [bgBin[1] / bgBin[0], bgBin[2] / bgBin[0], bgBin[3] / bgBin[0]] : [0, 0, 0];
  const hue = [...hueBins.values()].sort((a, z) => z[0] - a[0])[0];
  if (!hue || hue[0] < w * 0.25) return null;
  const color: [number, number, number] = [hue[1] / hue[0], hue[2] / hue[0], hue[3] / hue[0]];

  const nearCurve = (r: number, g: number, b: number) => {
    if (!isCurvePixel(r, g, b)) return false;
    const d = Math.abs(r - color[0]) + Math.abs(g - color[1]) + Math.abs(b - color[2]);
    return d < 190;
  };
  const columnY: (number | null)[] = [];
  const runs: number[] = [];
  for (let x = 0; x < w; x++) {
    const ys: number[] = [];
    let run = 0, bestRun = 0;
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      if (nearCurve(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0)) { ys.push(y); run++; bestRun = Math.max(bestRun, run); }
      else run = 0;
    }
    columnY.push(ys.length ? ys[Math.floor(ys.length / 2)] ?? null : null);
    if (ys.length) runs.push(bestRun);
  }
  const covered = columnY.map((y, x) => (y === null ? -1 : x)).filter(x => x >= 0);
  if (covered.length < w * 0.3) return null;
  const x0 = covered[0] ?? 0, x1 = covered[covered.length - 1] ?? w - 1;
  if (x1 - x0 < w * 0.35) return null;
  // Median-filter column rows so compression noise cannot kink the points.
  const smoothY = (x: number) => {
    const vals: number[] = [];
    for (let k = Math.max(x0, x - 3); k <= Math.min(x1, x + 3); k++) {
      const y = columnY[k];
      if (y !== null && y !== undefined) vals.push(y);
    }
    if (!vals.length) return null;
    vals.sort((a, z) => a - z);
    return vals[Math.floor(vals.length / 2)] ?? null;
  };
  const COUNT = 10;
  const points: GraphPoint[] = [];
  for (let k = 0; k < COUNT; k++) {
    const x = Math.round(x0 + (x1 - x0) * (k / (COUNT - 1)));
    // Widen the search a little when this exact column has a gap.
    let y = smoothY(x);
    for (let d = 1; y === null && d <= 8; d++) y = smoothY(x - d) ?? smoothY(x + d);
    if (y === null) return null;
    points.push({ x: clamp01(x / (w - 1)), y: clamp01(y / (h - 1)) });
  }
  runs.sort((a, z) => a - z);
  const thicknessPx = Math.max(2, runs[Math.floor(runs.length / 2)] ?? 3);
  return {
    points,
    color: hex(color),
    thickness: Math.min(0.08, Math.max(0.004, thicknessPx / h)),
    bg: hex(bg),
    coverage: covered.length / w,
  };
}

/** Catmull-Rom -> cubic bezier segments through the points (smooth curve, no kinks). */
export function curveSegments(points: GraphPoint[]): { p0: GraphPoint; c1: GraphPoint; c2: GraphPoint; p1: GraphPoint }[] {
  if (points.length < 2) return [];
  const at = (i: number) => points[Math.min(points.length - 1, Math.max(0, i))] ?? points[0]!;
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = at(i), p1 = at(i + 1), prev = at(i - 1), next = at(i + 2);
    out.push({
      p0, p1,
      c1: { x: p0.x + (p1.x - prev.x) / 6, y: p0.y + (p1.y - prev.y) / 6 },
      c2: { x: p1.x - (next.x - p0.x) / 6, y: p1.y - (next.y - p0.y) / 6 },
    });
  }
  return out;
}

/** SVG path for the smooth curve in a w x h box (overlay preview + tests). */
export function curvePath(points: GraphPoint[], w: number, h: number): string {
  if (!points.length) return "";
  const first = points[0]!;
  let d = `M ${(first.x * w).toFixed(1)} ${(first.y * h).toFixed(1)}`;
  for (const s of curveSegments(points))
    d += ` C ${(s.c1.x * w).toFixed(1)} ${(s.c1.y * h).toFixed(1)}, ${(s.c2.x * w).toFixed(1)} ${(s.c2.y * h).toFixed(1)}, ${(s.p1.x * w).toFixed(1)} ${(s.p1.y * h).toFixed(1)}`;
  return d;
}

/** Curve height (fraction) at box-fraction x, following the smooth segments. */
export function curveYAt(points: GraphPoint[], x: number): number | null {
  if (!points.length) return null;
  if (x <= (points[0]?.x ?? 0)) return points[0]?.y ?? null;
  const last = points[points.length - 1];
  if (x >= (last?.x ?? 1)) return last?.y ?? null;
  for (const s of curveSegments(points)) {
    if (x < s.p0.x || x > s.p1.x) continue;
    // Sample the bezier until its x matches; segments are x-monotonic for sane points.
    let lo = 0, hi = 1;
    for (let k = 0; k < 24; k++) {
      const t = (lo + hi) / 2, u = 1 - t;
      const bx = u * u * u * s.p0.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t * t * t * s.p1.x;
      if (bx < x) lo = t; else hi = t;
    }
    const t = (lo + hi) / 2, u = 1 - t;
    return u * u * u * s.p0.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t * t * t * s.p1.y;
  }
  return last?.y ?? null;
}

/**
 * Erase the recorded curve from an RGBA crop: mask the band around the
 * original curve where pixels actually look like the curve (plus its glow),
 * then inpaint from surrounding pixels so gridlines/labels survive and no
 * ghost of the old curve remains under the new one.
 */
export function eraseGraphCurve(
  input: Uint8ClampedArray, out: Uint8ClampedArray, w: number, h: number,
  graph: GraphEditData,
) {
  out.set(input);
  if (!graph.originalPoints.length) return;
  const [cr, cg, cb] = rgbOf(graph.color);
  const band = Math.max(3, graph.thickness * h * 1.9 + 2);
  const mask = new Uint8Array(w * h);
  const xStart = Math.floor((graph.originalPoints[0]?.x ?? 0) * w - band);
  const xEnd = Math.ceil((graph.originalPoints[graph.originalPoints.length - 1]?.x ?? 1) * w + band);
  for (let x = Math.max(0, xStart); x <= Math.min(w - 1, xEnd); x++) {
    const cy = curveYAt(graph.originalPoints, x / Math.max(1, w - 1));
    if (cy === null) continue;
    const center = cy * (h - 1);
    for (let y = Math.max(0, Math.floor(center - band)); y <= Math.min(h - 1, Math.ceil(center + band)); y++) {
      const i = (y * w + x) * 4;
      const r = input[i] ?? 0, g = input[i + 1] ?? 0, b = input[i + 2] ?? 0;
      const dist = Math.abs(r - cr) + Math.abs(g - cg) + Math.abs(b - cb);
      // Curve core + antialiased/glow fringe: saturated pixels near the line,
      // or anything much closer to the curve colour than to the background.
      if (dist < 260 || (isCurvePixel(r, g, b) && Math.abs(y - center) <= band)) mask[y * w + x] = 1;
    }
  }
  // Grow one pixel over the halo.
  const grown = mask.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x;
    if (mask[k]) continue;
    if ((x > 0 && mask[k - 1]) || (x < w - 1 && mask[k + 1]) || (y > 0 && mask[k - w]) || (y < h - 1 && mask[k + w])) grown[k] = 1;
  }
  mask.set(grown);
  // Onion-peel inpaint from the surrounding background/grid.
  let todo: number[] = [];
  for (let k = 0; k < mask.length; k++) if (mask[k]) todo.push(k);
  for (let pass = 0; todo.length && pass < 120; pass++) {
    const left: number[] = [], filled: number[] = [];
    for (const k of todo) {
      const x = k % w, y = (k - x) / w;
      let n = 0, r = 0, g = 0, b = 0;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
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
  const [br, bgc, bb] = rgbOf(graph.bg);
  for (const k of todo) { const o = k * 4; out[o] = br; out[o + 1] = bgc; out[o + 2] = bb; out[o + 3] = 255; }
}

/** Draw the edited smooth curve into a box at (ox, oy) sized bw x bh. */
export function drawGraphCurve(
  ctx: CanvasRenderingContext2D, graph: GraphEditData,
  ox: number, oy: number, bw: number, bh: number,
) {
  if (graph.points.length < 2) return;
  const px = (p: GraphPoint) => ({ x: ox + p.x * bw, y: oy + p.y * bh });
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, bw, bh);
  ctx.clip();
  ctx.strokeStyle = graph.color;
  ctx.lineWidth = Math.max(1.5, graph.thickness * bh);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  // Soft glow like the recorded retention curve.
  ctx.shadowColor = graph.color;
  ctx.shadowBlur = Math.max(2, graph.thickness * bh * 1.6);
  ctx.beginPath();
  const first = px(graph.points[0]!);
  ctx.moveTo(first.x, first.y);
  for (const s of curveSegments(graph.points)) {
    const c1 = px(s.c1), c2 = px(s.c2), p1 = px(s.p1);
    ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, p1.x, p1.y);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Bend the existing curve: pull it at grabX by dy (box fractions). The pull
 * is strongest where the finger grabbed and falls off elastically, so the
 * middle moves with the finger, the neighbourhood follows naturally and the
 * far ends stay where the recording put them — exactly like grabbing the
 * line itself, never like editing separate points.
 */
export function bendGraphCurve(points: GraphPoint[], grabX: number, dy: number, radius = 0.2): GraphPoint[] {
  const r = Math.max(0.05, radius);
  return points.map(p => {
    const d = (p.x - grabX) / r;
    const weight = Math.exp(-d * d);
    return { x: p.x, y: clamp01(p.y + dy * weight) };
  });
}

export type GraphBox = { x: number; y: number; w: number; h: number };

function cropRgba(data: Uint8ClampedArray | number[], w: number, h: number, box: GraphBox) {
  const x0 = Math.max(0, Math.min(w - 2, Math.round(box.x * w)));
  const y0 = Math.max(0, Math.min(h - 2, Math.round(box.y * h)));
  const cw = Math.max(2, Math.min(w - x0, Math.round(box.w * w)));
  const ch = Math.max(2, Math.min(h - y0, Math.round(box.h * h)));
  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const src = ((y0 + y) * w + x0) * 4;
    out.set((data as Uint8ClampedArray).subarray ? (data as Uint8ClampedArray).subarray(src, src + cw * 4) : Array.prototype.slice.call(data, src, src + cw * 4), y * cw * 4);
  }
  return { data: out, w: cw, h: ch, box: { x: x0 / w, y: y0 / h, w: cw / w, h: ch / h } };
}

/**
 * Find the graph curve in a whole frame without asking the user to draw a
 * box first. `hint` is the axis-label area when Detect text already found
 * the 100%/50%/0% labels; the search then stays on that graph. The returned
 * box wraps the labels and the curve so tracking has the whole graph to
 * follow. Returns null when no clear bright curve is there — only then does
 * the caller fall back to letting the user drag a box around the graph.
 */
export function findGraphCurve(
  data: Uint8ClampedArray | number[], w: number, h: number, hint?: GraphBox,
): { box: GraphBox; graph: GraphEditData } | null {
  const region: GraphBox = hint
    ? { x: clamp01(hint.x), y: clamp01(hint.y), w: Math.min(1 - clamp01(hint.x), Math.max(0.05, hint.w)), h: Math.min(1 - clamp01(hint.y), Math.max(0.05, hint.h)) }
    : { x: 0, y: 0, w: 1, h: 1 };
  const crop = cropRgba(data, w, h, region);
  const found = detectGraphCurve(crop.data, crop.w, crop.h);
  if (!found) return null;
  const framePts = found.points.map(p => ({ x: crop.box.x + p.x * crop.box.w, y: crop.box.y + p.y * crop.box.h }));
  const first = framePts[0]!, last = framePts[framePts.length - 1]!;
  const spanX = Math.max(0.05, last.x - first.x);
  const minY = Math.min(...framePts.map(p => p.y)), maxY = Math.max(...framePts.map(p => p.y));
  const spanY = Math.max(0.03, maxY - minY);
  const box: GraphBox = {
    x: hint ? crop.box.x : Math.max(0, first.x - spanX * 0.22),
    y: hint ? crop.box.y : Math.max(0, minY - Math.max(0.035, spanY * 0.22)),
    w: 0, h: 0,
  };
  box.w = Math.min(1, last.x + spanX * 0.03) - box.x;
  box.h = (hint ? crop.box.y + crop.box.h : Math.min(1, maxY + Math.max(0.035, spanY * 0.22))) - box.y;
  if (box.w < 0.08 || box.h < 0.05) return null;
  // Re-detect inside the tight graph box so the shape samples sit exactly on
  // the recorded curve in box fractions; fall back to remapping if needed.
  const tight = cropRgba(data, w, h, box);
  const again = detectGraphCurve(tight.data, tight.w, tight.h);
  if (again) {
    return { box: tight.box, graph: {
      points: again.points, originalPoints: again.points.map(p => ({ ...p })),
      color: again.color, thickness: again.thickness, bg: again.bg,
    } };
  }
  const local = framePts.map(p => ({
    x: clamp01((p.x - box.x) / box.w), y: clamp01((p.y - box.y) / box.h),
  }));
  return { box, graph: {
    points: local, originalPoints: local.map(p => ({ ...p })),
    color: found.color, thickness: found.thickness * crop.box.h / box.h, bg: found.bg,
  } };
}
