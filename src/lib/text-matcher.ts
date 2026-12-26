export type GrayFrame = { g: Float32Array; w: number; h: number };
export type Match = { s: number; x: number; y: number };

function soften(pixels: Float32Array, w: number, h: number) {
  // The same [1, 2, 1] kernel, separated into two passes. Clamp row/column
  // addresses once instead of nine times for every pixel in every edit.
  const horizontal = new Float32Array(pixels.length);
  const out = new Float32Array(pixels.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const row = y * w;
    horizontal[row + x] = ((pixels[row + Math.max(0, x - 1)] ?? 0) + 2 * (pixels[row + x] ?? 0) + (pixels[row + Math.min(w - 1, x + 1)] ?? 0)) / 4;
  }
  for (let y = 0; y < h; y++) {
    const above = Math.max(0, y - 1) * w, row = y * w, below = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) out[row + x] = ((horizontal[above + x] ?? 0) + 2 * (horizontal[row + x] ?? 0) + (horizontal[below + x] ?? 0)) / 4;
  }
  return out;
}

// All edits inspect the same decoded frame: soften it only once, lazily. Weak
// keys release old frames instead of retaining a whole recording in memory.
const softenedFrames = new WeakMap<GrayFrame, GrayFrame>();
function softenedFrame(frame: GrayFrame) {
  let cached = softenedFrames.get(frame);
  if (!cached) {
    cached = { ...frame, g: soften(frame.g, frame.w, frame.h) };
    softenedFrames.set(frame, cached);
  }
  return cached;
}

/** Compile addressing once; contrast-first samples reject unrelated rows sooner. */
export function compileTextMatcher(tpl: Float32Array, width: number, height: number, stride: number) {
  let mean = 0;
  for (const value of tpl) mean += value;
  mean /= tpl.length;
  const step = Math.max(1, Math.floor(tpl.length / 1500));
  const indices: number[] = [];
  for (let i = 0; i < tpl.length; i += step) indices.push(i);
  indices.sort((a, b) => Math.abs((tpl[b] ?? 0) - mean) - Math.abs((tpl[a] ?? 0) - mean));
  const offsets = Int32Array.from(indices, (i) => Math.floor(i / width) * stride + i % width);
  const values = Float32Array.from(indices, (i) => tpl[i] ?? 0);
  // Compare softened letter shapes, not antialiasing phase, during moving/fading frames.
  // Interior samples avoid comparing a template's clamped border with neighboring labels.
  const shapeIndices = indices.filter((i) => i % width > 0 && i % width < width - 1 && Math.floor(i / width) > 0 && Math.floor(i / width) < height - 1);
  const shapeOffsets = Int32Array.from(shapeIndices, (i) => Math.floor(i / width) * stride + i % width);
  const softTemplate = soften(tpl, width, height);
  const shapeValues = Float32Array.from(shapeIndices, (i) => softTemplate[i] ?? 0);
  let sampleMean = 0;
  for (const value of shapeValues) sampleMean += value;
  sampleMean /= Math.max(1, shapeValues.length);
  let templateVariance = 0;
  for (const value of shapeValues) templateVariance += (value - sampleMean) ** 2;
  const probes = Array.from({ length: Math.min(16, shapeValues.length) }, (_, i) => Math.floor(i * shapeValues.length / Math.min(16, shapeValues.length)));
  const probeMean = probes.reduce((sum, i) => sum + (shapeValues[i] ?? 0), 0) / Math.max(1, probes.length);
  const probeVariance = probes.reduce((sum, i) => sum + ((shapeValues[i] ?? 0) - probeMean) ** 2, 0);

  // Fading/antialiased text keeps its letter shape even when absolute pixel colors change.
  const shapeScore = (frame: GrayFrame, x: number, y: number, localOffsets: Int32Array) => {
    if (x < 0 || y < 0 || x + width > frame.w || y + height > frame.h || templateVariance === 0) return -1;
    const base = y * frame.w + x;
    // Cheap shape gate keeps blank rows and unrelated letters out of the expensive
    // full correlation. Probes span the sorted contrast range, not just dark pixels.
    let ps = 0, pq = 0, pc = 0;
    for (const i of probes) {
      const value = frame.g[base + (localOffsets[i] ?? 0)] ?? 0;
      ps += value; pq += value * value; pc += value * ((shapeValues[i] ?? 0) - probeMean);
    }
    const pv = Math.max(0, pq - ps * ps / Math.max(1, probes.length));
    if (probeVariance > 0 && (pv < probeVariance * .01 || pc < .45 * Math.sqrt(pv * probeVariance))) return -1;
    let sum = 0, square = 0, cross = 0;
    for (let i = 0; i < shapeValues.length; i++) {
      const value = frame.g[base + (localOffsets[i] ?? 0)] ?? 0;
      sum += value; square += value * value; cross += value * ((shapeValues[i] ?? 0) - sampleMean);
    }
    const variance = Math.max(0, square - sum * sum / Math.max(1, shapeValues.length));
    // Region must carry real letter contrast; blank areas or faint chart lines are not text.
    if (variance <= templateVariance * .1) return -1;
    // Same letters, possibly faded: contrast gain stays positive and plausible.
    // Faint chart lines, blank areas or much stronger unrelated content are rejected.
    const gain = cross / templateVariance;
    if (gain < .3 || gain > 1.6) return -1;
    return variance > templateVariance * .1 ? cross / Math.sqrt(variance * templateVariance) : -1;
  };

  // Only pictures may cross a frame edge. Count the visible samples before
  // scoring so clipping cannot dilute the error or match a plain background.
  let clippedStats: { count: Float64Array; sum: Float64Array; square: Float64Array } | undefined;
  const visibleStats = (x0: number, y0: number, x1: number, y1: number) => {
    const pitch = width + 1;
    if (!clippedStats) {
      const count = new Float64Array(pitch * (height + 1));
      const sum = new Float64Array(count.length), square = new Float64Array(count.length);
      for (const i of indices) {
        const p = (Math.floor(i / width) + 1) * pitch + i % width + 1;
        count[p] = 1; sum[p] = tpl[i] ?? 0; square[p] = (tpl[i] ?? 0) ** 2;
      }
      for (let y = 1; y <= height; y++) for (let x = 1; x <= width; x++) {
        const p = y * pitch + x;
        for (const a of [count, sum, square]) a[p] = (a[p] ?? 0) + (a[p - 1] ?? 0) + (a[p - pitch] ?? 0) - (a[p - pitch - 1] ?? 0);
      }
      clippedStats = { count, sum, square };
    }
    const area = (a: Float64Array) => (a[y1 * pitch + x1] ?? 0) - (a[y0 * pitch + x1] ?? 0) - (a[y1 * pitch + x0] ?? 0) + (a[y0 * pitch + x0] ?? 0);
    const n = area(clippedStats.count), sum = area(clippedStats.sum);
    return { n, variance: n ? area(clippedStats.square) / n - (sum / n) ** 2 : 0 };
  };
  const score = (frame: GrayFrame, x: number, y: number, limit: number, partial = false) => {
    if (partial && (x < 0 || y < 0 || x + width > frame.w || y + height > frame.h)) {
      if (frame.w !== stride) return Infinity;
      const x0 = Math.max(0, -x), y0 = Math.max(0, -y);
      const x1 = Math.min(width, frame.w - x), y1 = Math.min(height, frame.h - y);
      if (x1 - x0 < Math.min(4, width) || y1 - y0 < Math.min(4, height)) return Infinity;
      const stats = visibleStats(x0, y0, x1, y1);
      if (stats.n < 16 || stats.variance < 9) return Infinity;
      let sum = 0;
      for (let i = 0; i < indices.length; i++) {
        const index = indices[i] ?? 0, tx = index % width, ty = Math.floor(index / width);
        if (tx < x0 || tx >= x1 || ty < y0 || ty >= y1) continue;
        sum += Math.abs((frame.g[(y + ty) * stride + x + tx] ?? 0) - (values[i] ?? 0));
        if (sum > limit * stats.n) return Infinity;
      }
      return sum / stats.n;
    }
    if (x < 0 || y < 0 || x + width > frame.w || y + height > frame.h || frame.w !== stride) return Infinity;
    const base = y * stride + x;
    const budget = limit * values.length;
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      sum += Math.abs((frame.g[base + (offsets[i] ?? 0)] ?? 0) - (values[i] ?? 0));
      // Fixed denominator: a bad prefix cannot discard a good overall match.
      if (sum > budget) return Infinity;
    }
    return sum / values.length;
  };

  const search = (frame: GrayFrame, x0: number, x1: number, y0: number, y1: number, initial: Match, threshold: number, partial = false) => {
    let best = initial;
    for (let y = Math.max(partial ? 4 - height : 0, y0); y <= Math.min(frame.h - (partial ? 4 : height), y1); y++) {
      for (let x = Math.max(partial ? 4 - width : 0, x0); x <= Math.min(frame.w - (partial ? 4 : width), x1); x++) {
        const s = score(frame, x, y, Math.min(best.s, threshold), partial);
        if (s < best.s) best = { s, x, y };
        if (s === 0) return best;
      }
    }
    return best;
  };

  // Lists repeat look-alike rows ("India 12%", "Indonesia 8%"). While text is on
  // screen, motion continuity decides between near-equal matches: a candidate pays
  // for its distance from where scrolling predicts the text, so it never jumps to
  // the neighbouring row.
  const searchNear = (frame: GrayFrame, x0: number, x1: number, y0: number, y1: number, center: { x: number; y: number }, threshold: number, initial: Match, partial = false) => {
    const weight = threshold * .5 / Math.max(4, height);
    const cost = (x: number, y: number) => weight * Math.hypot(x - center.x, y - center.y);
    let best = initial;
    let total = initial.s <= threshold ? initial.s + cost(initial.x, initial.y) : Infinity;
    // Test the motion prediction before walking the search window. A good
    // prediction bounds every remaining candidate; a zero-cost match is optimal.
    if (center.x >= Math.max(partial ? 4 - width : 0, x0) && center.x <= Math.min(frame.w - (partial ? 4 : width), x1) && center.y >= Math.max(partial ? 4 - height : 0, y0) && center.y <= Math.min(frame.h - (partial ? 4 : height), y1)) {
      const s = score(frame, center.x, center.y, Math.min(threshold, total), partial);
      if (s <= threshold && s < total) { total = s; best = { s, ...center }; }
      if (total === 0) return best;
    }
    for (let y = Math.max(partial ? 4 - height : 0, y0); y <= Math.min(frame.h - (partial ? 4 : height), y1); y++) {
      for (let x = Math.max(partial ? 4 - width : 0, x0); x <= Math.min(frame.w - (partial ? 4 : width), x1); x++) {
        const c = cost(x, y);
        const limit = Math.min(threshold, total - c);
        if (limit < 0) continue;
        const s = score(frame, x, y, limit, partial);
        if (s <= threshold && s + c < total) { total = s + c; best = { s, x, y }; }
      }
    }
    return best;
  };

  return {
    score,
    /** Sub-pixel offset of a match from a parabola through neighbouring pixel scores. */
    refine(frame: GrayFrame, x: number, y: number, partial = false) {
      const at = (dx: number, dy: number) => score(frame, x + dx, y + dy, Infinity, partial);
      const c = at(0, 0);
      const axis = (a: number, b: number) => {
        const d = a - 2 * c + b;
        return Number.isFinite(d) && d > 1e-6 ? Math.max(-.5, Math.min(.5, (a - b) / (2 * d))) : 0;
      };
      if (!Number.isFinite(c)) return { dx: 0, dy: 0 };
      return { dx: axis(at(-1, 0), at(1, 0)), dy: axis(at(0, -1), at(0, 1)) };
    },
    find(frame: GrayFrame, previous: { x: number; y: number }, originalX: number, seen: boolean, threshold: number, deep = true, shapeRecovery = true,
      opts: { predicted?: { x: number; y: number } | undefined; localOnly?: boolean; pictureArea?: boolean } = {}): Match {
      let best = { s: score(frame, previous.x, previous.y, threshold, opts.pictureArea), ...previous };
      let columnSearched = false;
      // Compression noise on a stationary recording does not need a full column search.
      if (seen && best.s <= Math.min(2, threshold * .15)) {
        return search(frame, previous.x - 1, previous.x + 1, previous.y - 1, previous.y + 1, best, threshold, opts.pictureArea);
      }
      if (seen) {
        // Fast scrolling/sliding: cover both the last spot and where the motion predicts it now.
        const p = opts.predicted ?? previous;
        const horizontal = opts.pictureArea ? 60 : 10;
        best = searchNear(frame, Math.min(previous.x, p.x) - horizontal, Math.max(previous.x, p.x) + horizontal, Math.min(previous.y, p.y) - 60, Math.max(previous.y, p.y) + 60, p, threshold, best, opts.pictureArea);
        if (!opts.pictureArea && best.s > threshold) {
          // A screen slide moves text sideways far faster than a scroll: the
          // first slide frame has no velocity yet and can jump tens of pixels.
          // Widen the sideways window around the prediction before giving up,
          // so the replacement rides the slide instead of vanishing and
          // exposing the original text (and its status icon) mid-transition.
          best = searchNear(frame, Math.min(previous.x, p.x) - 72, Math.max(previous.x, p.x) + 72, Math.min(previous.y, p.y) - 60, Math.max(previous.y, p.y) + 60, p, threshold, best);
        }
        if (!opts.pictureArea && !opts.localOnly && best.s > threshold) {
          // Partly off-screen during the slide: match the visible remainder at
          // the frame edge so the replacement clips naturally with the screen
          // instead of disappearing while a slice of the original still shows.
          best = searchNear(frame, 4 - width, frame.w - 4, Math.min(previous.y, p.y) - 60, Math.max(previous.y, p.y) + 60, p, threshold, best, true);
        }
      } else if (!opts.pictureArea && opts.predicted && best.s > threshold) {
        // Just lost during a slide: keep following the motion prediction for a
        // few frames (wide sideways + edge-partial) instead of only watching
        // the original column while the text slides away from it.
        const p = opts.predicted;
        best = searchNear(frame, Math.min(previous.x, p.x) - 72, Math.max(previous.x, p.x) + 72, Math.min(previous.y, p.y) - 60, Math.max(previous.y, p.y) + 60, p, threshold, best);
        if (best.s > threshold) best = searchNear(frame, 4 - width, frame.w - 4, Math.min(previous.y, p.y) - 60, Math.max(previous.y, p.y) + 60, p, threshold, best, true);
      }
      if (opts.localOnly) return best;
      if (opts.pictureArea) {
        // Pictures can move into another column during horizontal swipes. Keep
        // strict pixel scoring, but recover across the frame rather than the
        // original text column; never use faded-letter shape recovery here.
        if (best.s > threshold) best = search(frame, 0, frame.w - width, previous.y - 60, previous.y + 60, best, threshold);
        if (best.s > threshold) best = search(frame, 0, frame.w - width, 0, frame.h - height, best, threshold);
        // Recover partially visible areas at the edges too, with the same strict
        // threshold and real contrast evidence; never hold a missing picture.
        if (best.s > threshold) best = search(frame, 4 - width, frame.w - 4, 4 - height, -1, best, threshold, true);
        if (best.s > threshold) best = search(frame, 4 - width, frame.w - 4, frame.h - height + 1, frame.h - 4, best, threshold, true);
        if (best.s > threshold) best = search(frame, 4 - width, -1, 0, frame.h - height, best, threshold, true);
        if (best.s > threshold) best = search(frame, frame.w - width + 1, frame.w - 4, 0, frame.h - height, best, threshold, true);
        return best;
      }
      if (best.s > threshold && shapeRecovery) {
        // Scrolling can move letters farther than two pixels while changing their shape.
        // Recover only from actual matching pixels; never bridge an absent/blank frame.
        // Share the softened pixels but keep the original column bounds: a
        // faster scan must not allow another label to steal the replacement.
        const p = opts.predicted ?? previous;
        const ox = Math.max(0, seen ? Math.min(originalX - 11, previous.x - 72, p.x - 72) : originalX - 11);
        const rw = Math.min(frame.w, seen ? Math.max(originalX + 11 + width, previous.x + 72 + width, p.x + 72 + width) : originalX + 11 + width) - ox;
        const rh = frame.h;
        if (rw <= 0 || rh <= 0) return best;
        const softFrame = softenedFrame(frame);
        let shape = { correlation: .84, x: previous.x, y: previous.y };
        let requiredCorrelation = .84;
        const inspect = (x: number, y: number) => {
          if (x < ox || x + width > ox + rw) return;
          const correlation = shapeScore(softFrame, x, y, shapeOffsets);
          if (correlation > shape.correlation) shape = { correlation, x, y };
        };
        for (let y = previous.y - 60; y <= previous.y + 60; y++) for (let x = previous.x - 10; x <= previous.x + 10; x++) inspect(x, y);
        if (seen && shape.correlation <= .84) {
          // Faded + sliding: coarse sideways sweep around the prediction, then
          // the exact position is refined by the pixel score below.
          for (let y = Math.min(previous.y, p.y) - 60; y <= Math.max(previous.y, p.y) + 60; y++)
            for (let x = Math.min(previous.x, p.x) - 72; x <= Math.max(previous.x, p.x) + 72; x += 2) inspect(x, y);
          if (shape.correlation > .7) {
            const cx = shape.x, cy = shape.y;
            for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) inspect(x, y);
          }
        }
        if (shape.correlation <= .84) {
          best = search(frame, originalX - 10, originalX + 10, 0, frame.h, best, threshold);
          columnSearched = true;
          if (best.s <= threshold || !deep) return best;
          shape.correlation = .88;
          requiredCorrelation = .88;
          for (let y = 0; y <= frame.h - height; y++) for (let x = originalX - 10; x <= originalX + 10; x++) inspect(x, y);
        }
        if (shape.correlation > requiredCorrelation) {
          return { s: Math.min(threshold, score(frame, shape.x, shape.y, threshold)), x: shape.x, y: shape.y };
        }
      }
      if (best.s > threshold && !columnSearched) best = search(frame, originalX - 10, originalX + 10, 0, frame.h, best, threshold);
      if (best.s > threshold && deep && !seen) {
        // Sliding back in: catch the text while it is still partly off the
        // left/right edge, with the same strict threshold, instead of waiting
        // until it fully re-enters the original column.
        const minVisible = Math.max(4, Math.ceil(width * .15));
        best = search(frame, minVisible - width, -1, 0, frame.h - height, best, threshold, true);
        if (best.s > threshold) best = search(frame, frame.w - width + 1, frame.w - minVisible, 0, frame.h - height, best, threshold, true);
      }
      return best;
    },
  };
}