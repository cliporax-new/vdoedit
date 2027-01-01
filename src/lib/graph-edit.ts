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
  /** Solid coloured curve, or the white/grey dotted (dashed) curve. */
  kind?: "solid" | "dashed";
  /** Dash length / gap as fractions of the graph box width (dashed only). */
  dash?: number;
  gap?: number;
  /** Radius of the grey end dot as a fraction of box height (dashed only). */
  endDot?: number;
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

function hueOf(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/**
 * A pixel belongs to the recorded curve's colour family at ANY brightness:
 * the bright core, its dark purple shade, glow and anti-aliased fringe all
 * share the curve hue. Erasing only bright pixels left the dark shade
 * behind as a ghost of the old curve (Emma's screenshot), so the erase mask
 * uses this family test, never a brightness/distance cut. White/grey labels,
 * gridlines and the dotted curve are neutral, so they never match a
 * coloured curve; a dashed curve's family is bright neutral pixels, which
 * never match the coloured curve either.
 */
export function isCurveFamilyPixel(r: number, g: number, b: number, graph: Pick<GraphEditData, "color" | "kind" | "bg">): boolean {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (graph.kind === "dashed") {
    // The recorded dotted line is bright, but its anti-aliased fringe and
    // grey end dot sit far below that (Emma's screenshot: faint grey dashes
    // ~50-79 over a ~15 background). Masking only bright pixels left the
    // fringe, and inpaint then filled the core FROM that fringe, repainting
    // a faint copy of the old line. The cut is therefore relative to the
    // sampled background, still above faint gridlines.
    const bgMin = Math.min(...rgbOf(graph.bg ?? "#000000"));
    return min >= Math.max(46, bgMin + 28) && max - min <= 36;
  }
  if (max < 28 || max - min < 12) return false;
  const [cr, cg, cb] = rgbOf(graph.color);
  let dh = Math.abs(hueOf(r, g, b) - hueOf(cr, cg, cb));
  if (dh > 180) dh = 360 - dh;
  return dh <= 58;
}

export type DetectedGraph = {
  points: GraphPoint[];
  color: string;
  thickness: number;
  bg: string;
  coverage: number;
};

/** Vertical travel of a curve shape, in box fractions. A progress bar has ~0. */
export function graphCurveYRange(points: GraphPoint[]): number {
  if (!points.length) return 0;
  const ys = points.map(p => p.y);
  return Math.max(...ys) - Math.min(...ys);
}

/**
 * A graph curve goes up or down; a percentage bar is a straight horizontal
 * line. Emma's frame has both in the same pink/purple: the retention curve
 * above and "Top sources" bars below. Anything essentially flat is a bar,
 * never a graph — this is the rule that keeps the two apart.
 */
export function isGraphCurveShape(points: GraphPoint[], minRange = 0.02): boolean {
  return points.length >= 2 && graphCurveYRange(points) >= minRange;
}

/** Tight frame-fraction box around the curve itself (not labels, not the whole graph area). */
export function graphSelectionBounds(
  points: GraphPoint[], box: GraphBox, padX = 0.008, padY = 0.012,
): GraphBox {
  if (!points.length) return { ...box };
  const xs = points.map(p => box.x + p.x * box.w);
  const ys = points.map(p => box.y + p.y * box.h);
  const x0 = Math.min(...xs) - padX, x1 = Math.max(...xs) + padX;
  const y0 = Math.min(...ys) - padY, y1 = Math.max(...ys) + padY;
  return { x: x0, y: y0, w: Math.max(0.01, x1 - x0), h: Math.max(0.01, y1 - y0) };
}

/**
 * Find the curve inside an RGBA crop. Several saturated colour families are
 * tried (bars and curve may differ), and inside each colour every plausible
 * left-to-right chain is followed and scored. A chain only counts as a
 * graph curve when it actually travels up/down: straight horizontal chains
 * are percentage bars and are rejected, however thick or long they are.
 * That matters on a whole frame with no axis-label hint, where the thickest
 * saturated line is a bar (Emma's "Reels tab" bar was picked as the graph).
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
  const colourCands = [...hueBins.values()]
    .filter(hb => hb[0] >= Math.max(40, w * 0.12))
    .sort((a, z) => z[0] - a[0])
    .slice(0, 3)
    .map(hb => [hb[1] / hb[0], hb[2] / hb[0], hb[3] / hb[0]] as [number, number, number]);
  if (!colourCands.length) return null;

  type Chain = {
    columnY: (number | null)[]; columnN: number[]; covered: number[];
    yRange: number; thicknessPx: number; score: number;
    color: [number, number, number];
  };
  let best: Chain | null = null;

  for (const color of colourCands) {
    const nearCurve = (r: number, g: number, b: number) => {
      if (!isCurvePixel(r, g, b)) return false;
      const d = Math.abs(r - color[0]) + Math.abs(g - color[1]) + Math.abs(b - color[2]);
      return d < 190;
    };
    // Per column, group curve-colour pixels into clusters. A column through
    // Emma's frame holds the retention curve AND several bars; each cluster
    // is a separate candidate line and must be followed on its own.
    const clusters: { y: number; n: number }[][] = [];
    for (let x = 0; x < w; x++) {
      const col: { y: number; n: number }[] = [];
      let startY = -1, lastY = -10;
      for (let y = 0; y < h; y++) {
        const i = (y * w + x) * 4;
        if (nearCurve(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0)) {
          if (y - lastY > 6) { if (startY >= 0) col.push({ y: (startY + lastY) / 2, n: lastY - startY + 1 }); startY = y; }
          lastY = y;
        }
      }
      if (startY >= 0) col.push({ y: (startY + lastY) / 2, n: lastY - startY + 1 });
      clusters.push(col);
    }
    const coveredCols = clusters.map((c, x) => (c.length ? x : -1)).filter(x => x >= 0);
    if (coveredCols.length < w * 0.3) continue;

    // Follow one seed cluster left and right, always taking the nearest
    // cluster in the next column. The step limit is tight enough that a
    // chain cannot hop from one percentage-bar row to the next (rows sit
    // far apart), while a real curve moves only a few px per column.
    const maxStep = Math.max(9, h * 0.02);
    const follow = (seedX: number, seed: { y: number; n: number }): Chain | null => {
      const columnY: (number | null)[] = new Array(w).fill(null);
      const columnN: number[] = new Array(w).fill(0);
      columnY[seedX] = seed.y; columnN[seedX] = seed.n;
      for (const dir of [1, -1] as const) {
        let prevY = seed.y, prevX = seedX;
        for (let x = seedX + dir; x >= 0 && x < w; x += dir) {
          const gap = Math.abs(x - prevX) - 1;
          // A long empty stretch ends the line. Without this cap a bar chain
          // eventually "reaches" the curve (or vice versa) across the gap
          // and the two merge into one fake graph.
          if (gap > Math.max(14, w * 0.05)) break;
          const col = clusters[x] ?? [];
          if (!col.length) continue;
          const near = [...col].sort((a, z) => Math.abs(a.y - prevY) - Math.abs(z.y - prevY))[0]!;
          if (Math.abs(near.y - prevY) > Math.min(maxStep * 2, maxStep + gap * 2)) continue;
          columnY[x] = near.y; columnN[x] = near.n; prevY = near.y; prevX = x;
        }
      }
      const covered = columnY.map((y, x) => (y === null ? -1 : x)).filter(x => x >= 0);
      if (covered.length < w * 0.3) return null;
      const x0 = covered[0] ?? 0, x1 = covered[covered.length - 1] ?? w - 1;
      if (x1 - x0 < w * 0.35) return null;
      const ys = covered.map(x => columnY[x]!);
      const yRange = Math.max(...ys) - Math.min(...ys);
      const ns = covered.map(x => columnN[x] ?? 0).filter(n => n > 0).sort((a, z) => a - z);
      const thicknessPx = Math.max(2, ns[Math.floor(ns.length / 2)] ?? 3);
      // The bar rule: essentially no vertical travel = percentage bar.
      if (yRange < Math.max(10, h * 0.035, thicknessPx * 2.5)) return null;
      const score = (x1 - x0) / w + covered.length / w + Math.min(1, yRange / (h * 0.25)) * 0.5;
      return { columnY, columnN, covered, yRange, thicknessPx, score, color };
    };

    const seedXs = [...new Set([0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95]
      .map(f => coveredCols[Math.min(coveredCols.length - 1, Math.floor(coveredCols.length * f))]!))];
    for (const seedX of seedXs) {
      for (const seed of (clusters[seedX] ?? []).slice(0, 8)) {
        const chain = follow(seedX, seed);
        if (chain && (!best || chain.score > best.score)) best = chain;
      }
    }
  }
  if (!best) return null;
  const { columnY, covered } = best;
  const x0 = covered[0] ?? 0, x1 = covered[covered.length - 1] ?? w - 1;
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
    let y = smoothY(x);
    for (let d = 1; y === null && d <= 8; d++) y = smoothY(x - d) ?? smoothY(x + d);
    if (y === null) return null;
    points.push({ x: clamp01(x / (w - 1)), y: clamp01(y / (h - 1)) });
  }
  if (!isGraphCurveShape(points, Math.max(0.02, 8 / Math.max(1, h)))) return null;
  return {
    points,
    color: hex(best.color),
    thickness: Math.min(0.08, Math.max(0.004, best.thicknessPx / h)),
    bg: hex(bg),
    coverage: covered.length / w,
  };
}

export type DetectedDashed = DetectedGraph & { dash: number; gap: number; endDot?: number };

/**
 * Find the white/grey dotted (dashed) curve inside a graph-box crop, e.g.
 * Instagram's "Your typical reel" line. Dashes are short bright-neutral
 * segments chained left-to-right at a slowly changing height, spanning most
 * of the graph. That shape separates them from axis labels and legend text
 * (taller blobs, no long chain) and from gridlines (one very long dim run).
 * Returns null when no clear dotted curve is there.
 */
export function detectDashedCurve(data: Uint8ClampedArray | number[], w: number, h: number): DetectedDashed | null {
  if (w < 60 || h < 30) return null;
  const bright = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    const r = data[i] ?? 0, g = data[i + 1] ?? 0, b = data[i + 2] ?? 0;
    return Math.min(r, g, b) >= 95 && Math.max(r, g, b) - Math.min(r, g, b) <= 32;
  };
  // Row runs of bright neutral pixels, merged vertically into dash blobs.
  type Seg = { x0: number; x1: number; y0: number; y1: number; n: number };
  const segs: Seg[] = [];
  const maxRun = Math.max(34, w * 0.1);
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      if (!bright(x, y)) { x++; continue; }
      const x0 = x;
      while (x < w && bright(x, y)) x++;
      const x1 = x - 1, len = x1 - x0 + 1;
      if (len < 3 || len > maxRun) continue;
      const prev = segs.find(s => s.y1 === y - 1 && x0 <= s.x1 + 2 && x1 >= s.x0 - 2);
      if (prev) { prev.x0 = Math.min(prev.x0, x0); prev.x1 = Math.max(prev.x1, x1); prev.y1 = y; prev.n += len; }
      else segs.push({ x0, x1, y0: y, y1: y, n: len });
    }
  }
  const maxSegH = Math.max(7, h * 0.035);
  // A steep dash is a tall but sparse diagonal blob; labels/legend text are
  // dense blocks. Fill ratio separates them where height alone cannot.
  const cands = segs.filter(s => {
    const sw = s.x1 - s.x0 + 1, sh = s.y1 - s.y0 + 1;
    return sw >= Math.max(7, w * 0.013) && (sh <= maxSegH || (sh <= Math.max(16, h * 0.09) && s.n / (sw * sh) <= 0.45));
  })
    .sort((a, z) => a.x0 - z.x0);
  // Chain segments left-to-right; the best chain spans most of the graph.
  // A stray leading/trailing segment (legend dash sample, label) is trimmed
  // before scoring: its height jump to the real curve is far bigger than
  // dash-to-dash steps and its width differs from the dashes. A real dash
  // before a crossing jump keeps its dash width, so it is never trimmed.
  const centerY = (s: Seg) => (s.y0 + s.y1) / 2;
  const trimChain = (chain: Seg[]): Seg[] => {
    const out = [...chain];
    const widths = out.map(s => s.x1 - s.x0 + 1).sort((a, z) => a - z);
    const medianW = widths[Math.floor(widths.length / 2)] ?? 0;
    const stray = (s: Seg, next: Seg) => Math.abs(centerY(next) - centerY(s)) > Math.max(16, h * 0.1)
      && Math.abs((s.x1 - s.x0 + 1) - medianW) > medianW * 0.22;
    while (out.length > 6 && stray(out[0]!, out[1]!)) out.shift();
    while (out.length > 6 && stray(out[out.length - 1]!, out[out.length - 2]!)) out.pop();
    return out;
  };
  let best: Seg[] = [];
  for (const start of cands) {
    const chain = [start];
    let last = start;
    for (;;) {
      const next = cands
        .filter(s => !chain.includes(s) && s.x0 > last.x0 + 3 && s.x0 - last.x1 <= Math.max(26, w * 0.13)
          // Dy allowance grows with the gap: where the solid curve crosses
          // and hides a dash or two, the chain must jump the crossing.
          && Math.abs(centerY(s) - centerY(last))
            <= Math.max(18, h * 0.14) + Math.max(0, s.x0 - last.x1) * 1.2)
        .sort((a, z) => a.x0 - z.x0)[0];
      if (!next) break;
      chain.push(next); last = next;
    }
    const trimmed = trimChain(chain);
    const span = trimmed.length ? trimmed[trimmed.length - 1]!.x1 - trimmed[0]!.x0 : 0;
    const bestSpan = best.length ? (best[best.length - 1]!.x1 - best[0]!.x0) : 0;
    if (trimmed.length >= 6 && span > bestSpan) best = trimmed;
  }
  if (best.length < 6) return null;
  const x0 = best[0]!.x0, x1 = best[best.length - 1]!.x1;
  if (x1 - x0 < w * 0.42) return null;
  const centers = best.map(s => ({ x: (s.x0 + s.x1) / 2, y: (s.y0 + s.y1) / 2 }));
  const COUNT = 10, points: GraphPoint[] = [];
  for (let k = 0; k < COUNT; k++) {
    const x = x0 + (x1 - x0) * (k / (COUNT - 1));
    let y = centers[centers.length - 1]!.y;
    for (let i = 0; i < centers.length - 1; i++) {
      const a = centers[i]!, b = centers[i + 1]!;
      if (x >= a.x && x <= b.x) { y = a.y + (b.y - a.y) * ((x - a.x) / Math.max(1, b.x - a.x)); break; }
      if (x < a.x) { y = a.y; break; }
    }
    points.push({ x: clamp01(x / (w - 1)), y: clamp01(y / (h - 1)) });
  }
  // A flat dotted line is a separator/bar track, not a graph curve.
  if (graphCurveYRange(points) * (h - 1) < Math.max(8, h * 0.03)) return null;
  const lens = best.map(s => s.x1 - s.x0 + 1).sort((a, z) => a - z);
  const gaps = best.slice(1).map((s, i) => s.x0 - best[i]!.x1 - 1).filter(g => g > 0).sort((a, z) => a - z);
  const heights = best.map(s => s.y1 - s.y0 + 1).sort((a, z) => a - z);
  let sr = 0, sg = 0, sb = 0, n = 0;
  for (const s of best) for (let y = s.y0; y <= s.y1; y++) for (let x = s.x0; x <= s.x1; x++) {
    if (!bright(x, y)) continue;
    const i = (y * w + x) * 4; sr += data[i] ?? 0; sg += data[i + 1] ?? 0; sb += data[i + 2] ?? 0; n++;
  }
  const bins = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4] ?? 0, g = data[i * 4 + 1] ?? 0, b = data[i * 4 + 2] ?? 0;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bin = bins.get(key) ?? [0, 0, 0, 0];
    bin[0]++; bin[1] += r; bin[2] += g; bin[3] += b; bins.set(key, bin);
  }
  const bgBin = [...bins.values()].sort((a, z) => z[0] - a[0])[0];
  // Grey end dot: a neutral blob taller than a dash at the right end of the
  // dotted line (Instagram's "Your typical reel" marker). It is dimmer than
  // the dashes, so scan faint neutral pixels, not just bright ones.
  const medianH = heights[Math.floor(heights.length / 2)] ?? 3;
  const lastCy = centers[centers.length - 1]!.y;
  let dotY0 = Infinity, dotY1 = -Infinity, dotX1 = -Infinity;
  for (let y = Math.max(0, Math.floor(lastCy - h * 0.09)); y <= Math.min(h - 1, Math.ceil(lastCy + h * 0.09)); y++)
    for (let x = Math.max(0, x1 - 4); x <= Math.min(w - 1, Math.ceil(x1 + w * 0.07)); x++) {
      const i = (y * w + x) * 4;
      const r = data[i] ?? 0, g = data[i + 1] ?? 0, b = data[i + 2] ?? 0;
      if (Math.min(r, g, b) >= 46 && Math.max(r, g, b) - Math.min(r, g, b) <= 36) {
        dotY0 = Math.min(dotY0, y); dotY1 = Math.max(dotY1, y); dotX1 = Math.max(dotX1, x);
      }
    }
  const dotH = dotY1 - dotY0 + 1;
  const endDot = dotH >= Math.max(9, medianH * 2.2) && dotX1 > x1 - 6 ? dotH / 2 / h : undefined;
  return {
    points,
    endDot,
    color: n ? hex([sr / n, sg / n, sb / n]) : "#e5e7eb",
    thickness: Math.min(0.08, Math.max(0.004, (heights[Math.floor(heights.length / 2)] ?? 3) / h)),
    bg: bgBin ? hex([bgBin[1] / bgBin[0], bgBin[2] / bgBin[0], bgBin[3] / bgBin[0]]) : "#000000",
    coverage: (x1 - x0) / w,
    dash: (lens[Math.floor(lens.length / 2)] ?? 10) / w,
    gap: (gaps[Math.floor(gaps.length / 2)] ?? 8) / w,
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
): Uint8Array {
  out.set(input);
  const mask = new Uint8Array(w * h);
  if (!graph.originalPoints.length) return mask;
  // Wide band + colour-family mask at any brightness: the dark shade and
  // glow around the bright core are part of the recorded curve and must go
  // too, however far the edited curve has been bent away from them.
  const band = graph.kind === "dashed"
    ? Math.max(6, graph.thickness * h * 3.6 + 5)
    : Math.max(4, graph.thickness * h * 2.8 + 3);
  const xStart = Math.floor((graph.originalPoints[0]?.x ?? 0) * w - band);
  // The dotted line ends in a grey dot past the last dash; reach far enough
  // right to erase the whole dot, not just the dash before it.
  const xEnd = Math.ceil((graph.originalPoints[graph.originalPoints.length - 1]?.x ?? 1) * w
    + (graph.kind === "dashed" ? Math.max(band, w * 0.085, (graph.endDot ?? 0) * h + w * 0.05) : band));
  for (let x = Math.max(0, xStart); x <= Math.min(w - 1, xEnd); x++) {
    const cy = curveYAt(graph.originalPoints, x / Math.max(1, w - 1));
    if (cy === null) continue;
    const center = cy * (h - 1);
    for (let y = Math.max(0, Math.floor(center - band)); y <= Math.min(h - 1, Math.ceil(center + band)); y++) {
      const i = (y * w + x) * 4;
      if (isCurveFamilyPixel(input[i] ?? 0, input[i + 1] ?? 0, input[i + 2] ?? 0, graph)) mask[y * w + x] = 1;
    }
  }
  // Grow two pixels over the halo, but only into family-ish fringe so
  // labels, legend and the other curve keep their edges.
  for (let step = 0; step < (graph.kind === "dashed" ? 3 : 2); step++) {
    const grown = mask.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (mask[k]) continue;
      if (!((x > 0 && mask[k - 1]) || (x < w - 1 && mask[k + 1]) || (y > 0 && mask[k - w]) || (y < h - 1 && mask[k + w]))) continue;
      const i = k * 4;
      const r = input[i] ?? 0, g = input[i + 1] ?? 0, b = input[i + 2] ?? 0;
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      // Faint tinted fringe next to the mask goes; clean background stays.
      if (graph.kind === "dashed"
        ? min >= Math.max(30, Math.min(...rgbOf(graph.bg ?? "#000000")) + 14) && max - min <= 38
        : max >= 20 && max - min >= 7) grown[k] = 1;
    }
    mask.set(grown);
  }
  const erased = mask.slice();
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
        const o = q * 4;
        // Never inpaint FROM curve-family pixels: filling the core from its
        // own dark fringe is what painted the ghost back in.
        if (!erased[q] && isCurveFamilyPixel(input[o] ?? 0, input[o + 1] ?? 0, input[o + 2] ?? 0, graph)) continue;
        // Faint neutral fringe below the family cut must not be a fill
        // source either, or the onion peel repaints it as a ghost line.
        if (!erased[q] && graph.kind === "dashed") {
          const fr = input[o] ?? 0, fg = input[o + 1] ?? 0, fb = input[o + 2] ?? 0;
          const fMin = Math.min(fr, fg, fb);
          if (fMin >= Math.max(30, Math.min(...rgbOf(graph.bg ?? "#000000")) + 14)
            && Math.max(fr, fg, fb) - fMin <= 38) continue;
        }
        n++; r += out[o] ?? 0; g += out[o + 1] ?? 0; b += out[o + 2] ?? 0;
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
  return erased;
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
  // The curve may be bent/shifted past the graph box edges; only clip well
  // outside the box so an extreme bend is never cut off mid-line.
  ctx.rect(ox - bw * 0.4, oy - bh * 0.4, bw * 1.8, bh * 1.8);
  ctx.clip();
  ctx.strokeStyle = graph.color;
  ctx.lineWidth = Math.max(1.5, graph.thickness * bh);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (graph.kind === "dashed") {
    // Same dot-dot pattern as recorded, scaled with the box.
    ctx.setLineDash([Math.max(3, (graph.dash ?? 0.03) * bw), Math.max(3, (graph.gap ?? 0.025) * bw)]);
    ctx.shadowBlur = 0;
  } else {
    // Soft glow like the recorded retention curve.
    ctx.shadowColor = graph.color;
    ctx.shadowBlur = Math.max(2, graph.thickness * bh * 1.6);
  }
  ctx.beginPath();
  const first = px(graph.points[0]!);
  ctx.moveTo(first.x, first.y);
  for (const s of curveSegments(graph.points)) {
    const c1 = px(s.c1), c2 = px(s.c2), p1 = px(s.p1);
    ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, p1.x, p1.y);
  }
  ctx.stroke();
  if (graph.kind === "dashed" && graph.endDot && typeof ctx.arc === "function") {
    // The grey marker dot travels with the edited line's end.
    const end = px(graph.points[graph.points.length - 1]!);
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = graph.color;
    ctx.beginPath();
    ctx.arc(end.x, end.y, Math.max(3, graph.endDot * bh), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

const clampRange = (v: number) => Math.min(1.3, Math.max(-0.3, v));

/**
 * Bend the existing curve: pull it at grabX by (dx, dy) box fractions — up,
 * down, left, right or diagonal, wherever the finger goes. The pull is
 * strongest where the finger grabbed (that spot follows the pointer) and
 * falls off elastically, so the neighbourhood follows naturally. Grabbing
 * near an end moves that end too; nothing is pinned. Exactly like grabbing
 * the line itself, never like editing separate points.
 */
export function bendGraphCurve(points: GraphPoint[], grabX: number, dx: number, dy: number, radius = 0.22): GraphPoint[] {
  const r = Math.max(0.05, radius);
  return points.map(p => {
    const d = (p.x - grabX) / r;
    const weight = Math.exp(-d * d);
    return { x: clampRange(p.x + dx * weight), y: clampRange(p.y + dy * weight) };
  });
}

/** Move the whole curve together (drag inside the graph / arrow buttons). */
export function shiftGraphCurve(points: GraphPoint[], dx: number, dy: number): GraphPoint[] {
  return points.map(p => ({ x: clampRange(p.x + dx), y: clampRange(p.y + dy) }));
}

/**
 * Nearest spot on the smooth curve to a box-fraction point. `aspect` is
 * boxWidth/boxHeight in pixels so distances compare fairly on screen.
 * Used to grab the line and to pick whichever curve a click landed on.
 */
export function distanceToCurve(points: GraphPoint[], p: GraphPoint, aspect = 1): { dist: number; x: number; y: number } {
  let best = { dist: Infinity, x: points[0]?.x ?? 0, y: points[0]?.y ?? 0 };
  for (const s of curveSegments(points)) {
    for (let k = 0; k <= 20; k++) {
      const t = k / 20, u = 1 - t;
      const x = u * u * u * s.p0.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t * t * t * s.p1.x;
      const y = u * u * u * s.p0.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t * t * t * s.p1.y;
      const dist = Math.hypot((x - p.x) * aspect, y - p.y);
      if (dist < best.dist) best = { dist, x, y };
    }
  }
  return best;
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

/**
 * Find every editable curve in the graph: the solid coloured curve and the
 * dotted (dashed) curve when present. Both share one graph box so they
 * track together and each can be bent/shifted without disturbing the other.
 */
export function findGraphCurves(
  data: Uint8ClampedArray | number[], w: number, h: number, hint?: GraphBox,
): { box: GraphBox; graph: GraphEditData }[] {
  const solid = findGraphCurve(data, w, h, hint) ?? (hint ? findGraphCurve(data, w, h) : null);
  const out: { box: GraphBox; graph: GraphEditData }[] = [];
  if (solid) out.push({ box: solid.box, graph: { ...solid.graph, kind: "solid" } });
  // Dashed curve: look inside the solid curve's box (same graph), else the
  // hint region, else the whole frame.
  const region = solid?.box ?? hint ?? { x: 0, y: 0, w: 1, h: 1 };
  const crop = cropRgba(data, w, h, region);
  const dashed = detectDashedCurve(crop.data, crop.w, crop.h);
  if (dashed) {
    let box = crop.box, points = dashed.points;
    if (!solid && !hint) {
      // No solid curve/labels to anchor the box: wrap the dotted curve with
      // room on the left for its axis labels, like the solid finder does.
      const framePts = points.map(p => ({ x: box.x + p.x * box.w, y: box.y + p.y * box.h }));
      const spanX = Math.max(0.05, framePts[framePts.length - 1]!.x - framePts[0]!.x);
      const minY = Math.min(...framePts.map(p => p.y)), maxY = Math.max(...framePts.map(p => p.y));
      const spanY = Math.max(0.03, maxY - minY);
      const tight: GraphBox = {
        x: Math.max(0, framePts[0]!.x - spanX * 0.22),
        y: Math.max(0, minY - Math.max(0.035, spanY * 0.22)), w: 0, h: 0,
      };
      tight.w = Math.min(1, framePts[framePts.length - 1]!.x + spanX * 0.03) - tight.x;
      tight.h = Math.min(1, maxY + Math.max(0.035, spanY * 0.22)) - tight.y;
      points = framePts.map(p => ({ x: clamp01((p.x - tight.x) / tight.w), y: clamp01((p.y - tight.y) / tight.h) }));
      box = tight;
    }
    const endDot = dashed.endDot ? dashed.endDot * crop.box.h / box.h : undefined;
    // If the end dot spills past the shared box's right edge, widen the box
    // (remapping both curves) so erase can reach the whole dot.
    if (endDot && solid) {
      const lastPt = points[points.length - 1]!;
      const dotRight = box.x + (lastPt.x + (endDot * box.h) / Math.max(0.01, box.w) + 0.02) * box.w;
      if (dotRight > box.x + box.w && dotRight < 1) {
        const oldW = box.w;
        box = { ...box, w: dotRight - box.x };
        const kx = oldW / box.w;
        points = points.map(pt => ({ x: pt.x * kx, y: pt.y }));
        const sg = out[0]!.graph;
        out[0] = { box, graph: { ...sg,
          points: sg.points.map(pt => ({ x: pt.x * kx, y: pt.y })),
          originalPoints: sg.originalPoints.map(pt => ({ x: pt.x * kx, y: pt.y })) } };
      }
    }
    out.push({
      box,
      graph: {
        points, originalPoints: points.map(p => ({ ...p })),
        color: dashed.color, thickness: dashed.thickness * crop.box.h / box.h, bg: dashed.bg,
        kind: "dashed", dash: dashed.dash * crop.box.w / box.w, gap: dashed.gap * crop.box.w / box.w,
        endDot,
      },
    });
  }
  return out;
}
