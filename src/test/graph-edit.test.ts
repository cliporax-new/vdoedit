import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  bendGraphCurve, curveYAt, detectDashedCurve, detectGraphCurve, distanceToCurve,
  drawGraphCurve, eraseGraphCurve, findGraphCurve, findGraphCurves, isCurveFamilyPixel, shiftGraphCurve,
  type GraphEditData,
} from "../lib/graph-edit";
import { drawEdits, type Edit } from "../lib/text-edit";
import { ensureAnchoredTrack, saveEditBatch } from "../lib/save-edits";
import { hitGraphBox, inlineBoxes, inlineGraphBoxes } from "../lib/inline-edit";

/** Synthetic retention graph like Emma's screenshot: black bg, white 100/50/0 labels, pink falling curve. */
function graphFrame(w = 360, h = 240) {
  const data = new Uint8ClampedArray(w * h * 4);
  const set = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  };
  for (let i = 0; i < w * h; i++) { data[i * 4 + 3] = 255; } // black
  // Gridlines (grey) at 100/50/0 heights.
  for (const gy of [30, 110, 190]) for (let x = 50; x < w - 10; x++) set(x, gy, 45, 45, 45);
  // White axis labels on the left (small blocks, not curve colour).
  for (const ly of [24, 104, 184]) for (let y = ly; y < ly + 10; y++) for (let x = 8; x < 38; x++) set(x, y, 235, 235, 235);
  // Pink curve: starts near 100%, falls, flattens near the bottom.
  const curveY = (x: number) => {
    const f = (x - 55) / (w - 70);
    return 34 + 150 * (1 - Math.exp(-3.2 * Math.max(0, f)));
  };
  for (let x = 55; x < w - 15; x++) {
    const cy = curveY(x);
    // Dark purple shade + faint halo around the bright core, like the real
    // recording: erasing only bright pixels left this behind as a ghost.
    for (let dy = -8; dy <= 8; dy++) set(x, Math.round(cy + dy), 38, 10, 46);
    for (let dy = -6; dy <= 6; dy++) set(x, Math.round(cy + dy), 72, 12, 88);
    for (let dy = -2; dy <= 2; dy++) set(x, Math.round(cy + dy), 236, 72, 153);
    set(x, Math.round(cy - 3), 140, 40, 95); // glow fringe
    set(x, Math.round(cy + 3), 140, 40, 95);
  }
  // White dotted (dashed) curve above the pink one, like "Your typical reel".
  const dashedY = (x: number) => 88 - 34 * (1 - Math.exp(-2.4 * Math.max(0, (x - 70) / (w - 90))));
  for (let x = 70; x < w - 15; x++) {
    if ((x - 70) % 22 >= 13) continue; // dash 13, gap 9
    const cy = dashedY(x);
    for (let dy = -1; dy <= 1; dy++) set(x, Math.round(cy + dy), 225, 228, 232);
  }
  // Legend at the bottom: pink dot + white text blocks.
  for (let y = h - 22; y < h - 16; y++) for (let x = 55; x < 62; x++) set(x, y, 236, 72, 153);
  for (const lx of [68, 150]) for (let y = h - 24; y < h - 15; y++) for (let x = lx; x < lx + 62; x += 7) for (let dx = 0; dx < 4; dx++) set(x + dx, y, 220, 220, 220);
  return { data, w, h, curveY, dashedY };
}

const graphData = (points = detectGraphCurve(graphFrame().data, 360, 240)!.points): GraphEditData => ({
  points, originalPoints: points.map(p => ({ ...p })),
  color: "#ec4899", thickness: 5 / 240, bg: "#000000",
});

describe("Graph curve detection", () => {
  it("finds the pink curve, ignores white labels and grey gridlines", () => {
    const { data, w, h, curveY } = graphFrame();
    const found = detectGraphCurve(data, w, h);
    expect(found).not.toBeNull();
    expect(found!.points).toHaveLength(10);
    expect(found!.coverage).toBeGreaterThan(0.6);
    // Points sit on the real curve (within a few px), left point high, right point low.
    for (const p of found!.points) {
      const expected = curveY(p.x * (w - 1)) / (h - 1);
      expect(Math.abs(p.y - expected)).toBeLessThan(0.035);
    }
    expect(found!.points[0]!.y).toBeLessThan(0.25);
    expect(found!.points[9]!.y).toBeGreaterThan(0.65);
    expect(found!.color.toLowerCase()).toMatch(/^#[0-9a-f]{6}$/);
    const [r, g, b] = [1, 3, 5].map(i => parseInt(found!.color.slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(180); expect(g).toBeLessThan(120); expect(b).toBeGreaterThan(110);
    expect(found!.thickness * h).toBeGreaterThanOrEqual(3);
    expect(found!.thickness * h).toBeLessThanOrEqual(9);
  });

  it("returns null on a frame with no coloured curve (box fallback then)", () => {
    const { data, w, h } = graphFrame();
    const grey = new Uint8ClampedArray(data);
    for (let i = 0; i < w * h; i++) { const v = grey[i * 4] ?? 0; grey[i * 4 + 1] = v; grey[i * 4 + 2] = v; }
    expect(detectGraphCurve(grey, w, h)).toBeNull();
  });
});

describe("Graph curve bending (grab the existing line, no points)", () => {
  it("pulling the middle up lifts the middle and leaves the far ends in place", () => {
    const graph = graphData();
    const midX = graph.points[5]!.x;
    const beforeMid = curveYAt(graph.points, midX)!;
    const beforeLeft = curveYAt(graph.points, graph.points[0]!.x)!;
    const beforeRight = curveYAt(graph.points, graph.points[9]!.x)!;
    const bent = bendGraphCurve(graph.points, midX, 0, -0.3);
    // Grabbed spot follows the finger almost fully...
    expect(curveYAt(bent, midX)!).toBeLessThan(beforeMid - 0.24);
    // ...neighbours follow elastically, far ends stay on the recording.
    expect(Math.abs(curveYAt(bent, graph.points[0]!.x)! - beforeLeft)).toBeLessThan(0.03);
    expect(Math.abs(curveYAt(bent, graph.points[9]!.x)! - beforeRight)).toBeLessThan(0.03);
    // Bending again from another spot keeps the first bend.
    const bent2 = bendGraphCurve(bent, graph.points[8]!.x, 0, -0.2);
    expect(curveYAt(bent2, midX)!).toBeLessThan(beforeMid - 0.2);
    expect(curveYAt(bent2, graph.points[8]!.x)!).toBeLessThan(curveYAt(bent, graph.points[8]!.x)! - 0.12);
    // Left/right pull moves the grabbed spot sideways with the finger.
    const side = bendGraphCurve(graph.points, midX, 0.18, 0.1);
    expect(side[5]!.x).toBeGreaterThan(graph.points[5]!.x + 0.14);
    expect(side[5]!.y).toBeGreaterThan(graph.points[5]!.y + 0.07);
    // Grabbing near an end moves that end too — nothing is pinned.
    const endBent = bendGraphCurve(graph.points, graph.points[9]!.x, -0.12, -0.25);
    expect(endBent[9]!.y).toBeLessThan(graph.points[9]!.y - 0.2);
    expect(endBent[9]!.x).toBeLessThan(graph.points[9]!.x - 0.09);
    // Whole-graph shift moves every part together.
    const shifted = shiftGraphCurve(graph.points, 0.05, -0.08);
    expect(shifted[0]!.x).toBeCloseTo(graph.points[0]!.x + 0.05, 5);
    expect(shifted[9]!.y).toBeCloseTo(graph.points[9]!.y - 0.08, 5);
  });

  it("finds the graph in a whole frame by itself, labels included in the box", () => {
    const { data, w, h, curveY } = graphFrame();
    const found = findGraphCurve(data, w, h);
    expect(found).not.toBeNull();
    // Box wraps the axis labels on the left and the curve on the right.
    expect(found!.box.x).toBeLessThan(0.12);
    expect(found!.box.x + found!.box.w).toBeGreaterThan(0.9);
    const mid = found!.graph.points[5]!;
    const frameY = found!.box.y + mid.y * found!.box.h;
    expect(Math.abs(frameY - curveY((found!.box.x + mid.x * found!.box.w) * (w - 1)) / (h - 1))).toBeLessThan(0.04);
    // With an axis-label hint the same graph is found too.
    const hinted = findGraphCurve(data, w, h, { x: 0.01, y: 0.05, w: 0.99, h: 0.85 });
    expect(hinted).not.toBeNull();
    expect(hinted!.box.x).toBeCloseTo(0.01, 2);
  });

  it("erases the recorded curve with no pink ghost left behind", () => {
    const { data, w, h } = graphFrame();
    const graph = graphData();
    const out = new Uint8ClampedArray(data.length);
    eraseGraphCurve(data, out, w, h, graph);
    let pinkLeft = 0, labelLeft = 0;
    for (let i = 0; i < w * (h - 30); i++) {
      const r = out[i * 4] ?? 0, g = out[i * 4 + 1] ?? 0, b = out[i * 4 + 2] ?? 0;
      if (r > 150 && g < 120 && b > 100) pinkLeft++;
      const x = i % w;
      if (x >= 8 && x < 38 && r > 200 && g > 200 && b > 200) labelLeft++;
    }
    expect(pinkLeft).toBe(0);
    expect(labelLeft).toBeGreaterThan(500); // axis labels survive
  });

  it("drawEdits draws the edited curve in preview/save/export path", () => {
    const graph = graphData();
    graph.points = bendGraphCurve(graph.points, graph.points[5]!.x, 0.1, -0.35);
    const edit: Edit = {
      id: "graph", original: "Graph curve", replacement: "",
      x: 0.05, y: 0.1, w: 0.9, h: 0.7, start: 0, end: 30, t0: 5,
      bg: "#000000", fg: "#ec4899", bold: false, enabled: true, graph,
    };
    const strokes: string[] = [];
    const ctx = {
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(),
      moveTo: vi.fn(), bezierCurveTo: vi.fn(), fillRect: vi.fn(), putImageData: vi.fn(), setLineDash: vi.fn(),
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      stroke() { strokes.push(this.strokeStyle as string); },
      strokeStyle: "", fillStyle: "", lineWidth: 1, lineJoin: "", lineCap: "", shadowColor: "", shadowBlur: 0,
    };
    const { data, w, h } = graphFrame();
    const src = { getImageData: (x: number, y: number, cw: number, ch: number) => {
      const out = new Uint8ClampedArray(cw * ch * 4);
      for (let row = 0; row < ch; row++) {
        const sy = Math.min(h - 1, Math.round((y + row) * h / 300));
        for (let col = 0; col < cw; col++) {
          const sx = Math.min(w - 1, Math.round((x + col) * w / 400));
          out.set(data.subarray((sy * w + sx) * 4, (sy * w + sx) * 4 + 4), (row * cw + col) * 4);
        }
      }
      return { data: out, width: cw, height: ch };
    } };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, src as unknown as CanvasRenderingContext2D, 400, 300, [edit], 5);
    expect(ctx.putImageData).toHaveBeenCalled(); // recorded curve erased
    expect(strokes).toContain("#ec4899"); // edited curve drawn in original colour
    expect(ctx.bezierCurveTo).toHaveBeenCalled();
  });
});

describe("Graph edits follow the whole video (not one frame like picture)", () => {
  const graphEdit: Edit = {
    id: "graph", original: "Graph curve", replacement: "",
    x: 0.05, y: 0.1, w: 0.9, h: 0.7, start: 0, end: 30, t0: 5,
    bg: "#000000", fg: "#ec4899", bold: false, enabled: true, graph: graphData(),
  };

  it("keeps tracked graph points visible across screens in ensureAnchoredTrack", () => {
    const track = [
      { t: 0, x: 0.05, y: 0.1, v: true, frame: true },
      { t: 5, x: 0.05, y: 0.1, v: true, frame: true },
      { t: 12, x: 0.05, y: -0.4, v: false, frame: true },
      { t: 20, x: 0.05, y: 0.12, v: true, frame: true },
    ];
    // Anchor check fails on purpose (no point at detection spot/time pair is
    // fine here, so also test the repair path with a shifted anchor).
    const kept = ensureAnchoredTrack(graphEdit, track);
    expect(kept.some(p => p.t === 20 && p.v)).toBe(true);
    const shifted = track.map(p => ({ ...p, x: p.x + 0.2 }));
    const repaired = ensureAnchoredTrack(graphEdit, shifted);
    // Unlike picture edits, distant tracked sightings stay visible.
    expect(repaired.some(p => p.t === 20 && p.v)).toBe(true);
    const picture = { ...graphEdit, graph: undefined, image: "pic" };
    const pictureRepaired = ensureAnchoredTrack(picture, shifted);
    expect(pictureRepaired.some(p => p.t === 20 && p.v)).toBe(false);
  });

  it("Save scans graph edits and merges their track", async () => {
    const scan = vi.fn(async () => new Map([["graph", [
      { t: 0, x: 0.05, y: 0.1, v: true, frame: true },
      { t: 5, x: 0.05, y: 0.1, v: true, frame: true },
      { t: 25, x: 0.05, y: 0.15, v: true, frame: true },
    ]]]));
    const saved = await saveEditBatch("blob:x", [graphEdit], () => {}, scan);
    expect(scan).toHaveBeenCalled();
    expect(saved[0]?.track?.some(p => p.t === 25 && p.v)).toBe(true);
  });

  it("graph box is tappable on the curve, not in the side list or text boxes", () => {
    expect(inlineBoxes([graphEdit], 5)).toHaveLength(0);
    const graphs = inlineGraphBoxes([graphEdit], 5);
    expect(graphs).toHaveLength(1);
    const mid = graphEdit.graph!.points[5]!;
    const onCurve = { x: graphEdit.x + mid.x * graphEdit.w, y: graphEdit.y + mid.y * graphEdit.h };
    expect(hitGraphBox(graphs, onCurve.x, onCurve.y)?.edit.id).toBe("graph");
    expect(hitGraphBox(graphs, 0.5, 0.02)).toBeNull();
  });
});

describe("Picture feature removed, graph feature present", () => {
  it("editor has Edit graph and no Replace area with picture UI", () => {
    const editor = readFileSync("src/routes/editor.tsx", "utf8");
    expect(editor).toContain("Edit graph");
    expect(editor).not.toContain("Replace area with picture");
    expect(editor).not.toContain("Choose picture");
    const guide = readFileSync("src/lib/guide-steps.ts", "utf8");
    expect(guide).toContain("graph curve");
    expect(guide).toContain("Grab the curve and drag it up or down");
    expect(guide.toLowerCase()).not.toContain("picture");
    // No visible points system anywhere: no add/remove/manual tap points.
    const graphEditor = readFileSync("src/components/graph-editor.tsx", "utf8");
    for (const src of [editor, guide, graphEditor]) {
      expect(src).not.toContain("Add point");
      expect(src).not.toContain("Remove point");
      expect(src).not.toContain("Tap along");
      expect(src).not.toContain("draggable points");
    }
    expect(graphEditor).toContain("graph-bend-overlay");
    expect(graphEditor).not.toContain("graph-point");
  });
});

describe("Ghost erase, dotted curve, whole-graph move (Emma's screenshot)", () => {
  it("extreme bend leaves no dark-shade ghost of the old pink curve", () => {
    const { data, w, h } = graphFrame();
    const graph = graphData();
    // Bend like Emma did: middle dragged far down, end far up (S shape).
    graph.points = bendGraphCurve(bendGraphCurve(graph.points, 0.45, -0.1, 0.55), 0.9, 0.05, -0.5);
    const out = new Uint8ClampedArray(data.length);
    eraseGraphCurve(data, out, w, h, graph);
    let ghost = 0, dashedLeft = 0, legendLeft = 0;
    for (let y = 0; y < h - 30; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = out[i] ?? 0, g = out[i + 1] ?? 0, b = out[i + 2] ?? 0;
      if (isCurveFamilyPixel(r, g, b, graph)) ghost++;
      if (Math.min(r, g, b) >= 180 && Math.max(r, g, b) - Math.min(r, g, b) <= 32 && x > 60) dashedLeft++;
    }
    for (let y = h - 24; y < h - 14; y++) for (let x = 50; x < 230; x++) {
      const i = (y * w + x) * 4;
      if ((out[i] ?? 0) > 150) legendLeft++;
    }
    expect(ghost).toBe(0); // bright core, dark purple shade and halo all gone
    expect(dashedLeft).toBeGreaterThan(200); // dotted curve untouched by pink erase
    expect(legendLeft).toBeGreaterThan(100); // legend dot/text survive
  });

  it("finds the dotted curve, erases it clean and redraws the dash pattern", () => {
    const { data, w, h, dashedY } = graphFrame();
    const found = detectDashedCurve(data, w, h);
    expect(found).not.toBeNull();
    expect(found!.points).toHaveLength(10);
    for (const p of found!.points) {
      const expected = dashedY(p.x * (w - 1)) / (h - 1);
      expect(Math.abs(p.y - expected)).toBeLessThan(0.05);
    }
    expect(found!.dash * w).toBeGreaterThan(7);
    expect(found!.gap * w).toBeGreaterThan(4);
    const graph: GraphEditData = {
      points: bendGraphCurve(found!.points, 0.5, 0.08, 0.3),
      originalPoints: found!.points.map(p => ({ ...p })),
      color: found!.color, thickness: found!.thickness, bg: found!.bg,
      kind: "dashed", dash: found!.dash, gap: found!.gap,
    };
    const out = new Uint8ClampedArray(data.length);
    eraseGraphCurve(data, out, w, h, graph);
    let dashedLeft = 0, pinkLeft = 0;
    for (let y = 0; y < h - 30; y++) for (let x = 65; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = out[i] ?? 0, g = out[i + 1] ?? 0, b = out[i + 2] ?? 0;
      if (Math.min(r, g, b) >= 150 && Math.max(r, g, b) - Math.min(r, g, b) <= 32) dashedLeft++;
      if (r > 150 && g < 120 && b > 100) pinkLeft++;
    }
    expect(dashedLeft).toBe(0); // old dotted line fully erased
    expect(pinkLeft).toBeGreaterThan(200); // pink curve untouched
  });


  it("faint grey fringe and end dot of the dotted line erase fully (Emma's screenshot)", () => {
    // Like the real recording: bg ~15, faint grid, bright dotted core with a
    // dim grey fringe/halo, and a grey end dot past the last dash. Erasing
    // only bright pixels + inpainting from the fringe repainted a faint
    // copy of the old line, and the end dot stayed behind.
    const w = 360, h = 240;
    const data = new Uint8ClampedArray(w * h * 4);
    const set = (x: number, y: number, r: number, g: number, b: number) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const i = (y * w + x) * 4;
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
    };
    for (let i = 0; i < w * h; i++) { data[i * 4] = 15; data[i * 4 + 1] = 17; data[i * 4 + 2] = 16; data[i * 4 + 3] = 255; }
    for (const gy of [30, 110, 190]) for (let x = 50; x < w - 10; x++) set(x, gy, 32, 32, 32); // grid
    for (const ly of [24, 104, 184]) for (let y = ly; y < ly + 10; y++) for (let x = 8; x < 38; x++) set(x, y, 235, 235, 235); // labels
    const dashedY = (x: number) => 88 - 34 * (1 - Math.exp(-2.4 * Math.max(0, (x - 70) / (w - 90))));
    for (let x = 70; x < 330; x++) {
      if ((x - 70) % 22 >= 13) continue;
      const cy = Math.round(dashedY(x));
      for (let dy = -3; dy <= 3; dy++) set(x, cy + dy, 38, 39, 38); // faint halo
      for (let dy = -2; dy <= 2; dy++) set(x, cy + dy, 62, 64, 63); // grey fringe
      for (let dy = -1; dy <= 1; dy++) set(x, cy + dy, 172, 175, 178); // bright core
    }
    // Grey end dot past the last dash.
    const dotCx = 340, dotCy = Math.round(dashedY(330));
    for (let y = dotCy - 9; y <= dotCy + 9; y++) for (let x = dotCx - 9; x <= dotCx + 9; x++)
      if ((x - dotCx) ** 2 + (y - dotCy) ** 2 <= 81) set(x, y, 60, 63, 62);
    // Pink solid curve below + legend.
    const pinkY = (x: number) => 120 + 60 * (1 - Math.exp(-3 * Math.max(0, (x - 55) / (w - 70))));
    for (let x = 55; x < w - 15; x++) for (let dy = -2; dy <= 2; dy++) set(x, Math.round(pinkY(x) + dy), 236, 72, 153);
    for (let y = h - 22; y < h - 16; y++) for (let x = 55; x < 62; x++) set(x, y, 236, 72, 153);
    for (let y = h - 24; y < h - 15; y++) for (let x = 150; x < 212; x += 7) for (let dx = 0; dx < 4; dx++) set(x + dx, y, 200, 200, 200);

    const found = detectDashedCurve(data, w, h);
    expect(found).not.toBeNull();
    expect(found!.endDot).toBeGreaterThan(0.02); // grey end dot detected
    const graph: GraphEditData = {
      points: bendGraphCurve(found!.points, 0.5, 0.05, 0.35),
      originalPoints: found!.points.map(p => ({ ...p })),
      color: found!.color, thickness: found!.thickness, bg: "#0f1110",
      kind: "dashed", dash: found!.dash, gap: found!.gap, endDot: found!.endDot,
    };
    const out = new Uint8ClampedArray(data.length);
    eraseGraphCurve(data, out, w, h, graph);
    let faintLeft = 0, pinkLeft = 0, labelLeft = 0, gridLeft = 0, legendLeft = 0;
    for (let y = 0; y < h - 30; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = out[i] ?? 0, g = out[i + 1] ?? 0, b = out[i + 2] ?? 0;
      const mn = Math.min(r, g, b), mx = Math.max(r, g, b);
      if (x > 60 && mn >= 36 && mx - mn <= 36) faintLeft++; // faint dashes + end dot
      if (r > 150 && g < 120 && b > 100) pinkLeft++;
      if (x >= 8 && x < 38 && mn > 200) labelLeft++;
      if (y === 30 && x > 60 && mn >= 28 && mn <= 40) gridLeft++;
    }
    for (let y = h - 24; y < h - 14; y++) for (let x = 50; x < 220; x++) {
      const i = (y * w + x) * 4;
      if ((out[i] ?? 0) > 120) legendLeft++;
    }
    expect(faintLeft).toBe(0); // no faint old dotted line, no end dot left
    expect(pinkLeft).toBeGreaterThan(200); // pink curve untouched
    expect(labelLeft).toBeGreaterThan(500); // axis labels survive
    expect(gridLeft).toBeGreaterThan(150); // gridline survives
    expect(legendLeft).toBeGreaterThan(50); // legend survives
    // Both curves edited together: pink erase + dotted erase leave neither
    // ghost, and neither erase damages the other curve's replacement area.
    const pink = detectGraphCurve(data, w, h)!;
    const pinkGraph: GraphEditData = {
      points: pink.points, originalPoints: pink.points.map(p => ({ ...p })),
      color: pink.color, thickness: pink.thickness, bg: "#0f1110", kind: "solid",
    };
    const outPink = new Uint8ClampedArray(data.length);
    eraseGraphCurve(data, outPink, w, h, pinkGraph);
    const outBoth = new Uint8ClampedArray(data.length);
    eraseGraphCurve(outPink, outBoth, w, h, graph);
    let bothLeft = 0;
    for (let y = 0; y < h - 30; y++) for (let x = 61; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = outBoth[i] ?? 0, g = outBoth[i + 1] ?? 0, b = outBoth[i + 2] ?? 0;
      if (Math.min(r, g, b) >= 36 && Math.max(r, g, b) - Math.min(r, g, b) <= 36) bothLeft++;
      if (isCurveFamilyPixel(r, g, b, pinkGraph)) bothLeft++;
    }
    expect(bothLeft).toBe(0);
    // The end dot is redrawn at the edited line's end, not the old spot.
    const arc = vi.fn(), fill = vi.fn();
    const ctx = {
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(),
      moveTo: vi.fn(), bezierCurveTo: vi.fn(), stroke: vi.fn(), setLineDash: vi.fn(),
      arc, fill, strokeStyle: "", fillStyle: "", lineWidth: 1, lineJoin: "", lineCap: "",
      shadowColor: "", shadowBlur: 0, globalAlpha: 1,
    };
    drawGraphCurve(ctx as unknown as CanvasRenderingContext2D, graph, 0, 0, w, h);
    expect(arc).toHaveBeenCalledTimes(1);
    const endPt = graph.points[graph.points.length - 1]!;
    expect(arc.mock.calls[0]![0]).toBeCloseTo(endPt.x * w, 0);
    expect(fill).toHaveBeenCalled();
  });

  it("findGraphCurves returns both curves on one shared box; click picks nearest", () => {
    const { data, w, h } = graphFrame();
    const found = findGraphCurves(data, w, h);
    expect(found.map(f => f.graph.kind)).toEqual(["solid", "dashed"]);
    expect(found[0]!.box).toEqual(found[1]!.box);
    const edits: Edit[] = found.map((f, i) => ({
      id: `g${i}`, original: "Graph curve", replacement: "",
      x: f.box.x, y: f.box.y, w: f.box.w, h: f.box.h, start: 0, end: 30, t0: 5,
      bg: f.graph.bg, fg: f.graph.color, bold: false, enabled: true, graph: f.graph,
    }));
    const graphs = inlineGraphBoxes(edits, 5);
    const onDashed = {
      x: found[1]!.box.x + found[1]!.graph.points[5]!.x * found[1]!.box.w,
      y: found[1]!.box.y + found[1]!.graph.points[5]!.y * found[1]!.box.h,
    };
    expect(hitGraphBox(graphs, onDashed.x, onDashed.y)?.edit.graph?.kind).toBe("dashed");
    const onSolid = {
      x: found[0]!.box.x + found[0]!.graph.points[5]!.x * found[0]!.box.w,
      y: found[0]!.box.y + found[0]!.graph.points[5]!.y * found[0]!.box.h,
    };
    expect(hitGraphBox(graphs, onSolid.x, onSolid.y)?.edit.graph?.kind).toBe("solid");
    // Distance helper: grabbed spot is on the curve.
    expect(distanceToCurve(found[0]!.graph.points, found[0]!.graph.points[5]!).dist).toBeLessThan(0.01);
  });

  it("drawEdits erases and draws both curves together in save/export path", () => {
    const { data, w, h } = graphFrame();
    const found = findGraphCurves(data, w, h);
    const edits: Edit[] = found.map((f, i) => ({
      id: `g${i}`, original: "Graph curve", replacement: "",
      x: f.box.x, y: f.box.y, w: f.box.w, h: f.box.h, start: 0, end: 30, t0: 5,
      bg: f.graph.bg, fg: f.graph.color, bold: false, enabled: true,
      graph: { ...f.graph, points: shiftGraphCurve(f.graph.points, 0.03, i === 0 ? -0.2 : 0.18) },
    }));
    const strokes: string[] = [], dashes: number[][] = [];
    const ctx = {
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(),
      moveTo: vi.fn(), bezierCurveTo: vi.fn(), fillRect: vi.fn(), putImageData: vi.fn(),
      setLineDash: (d: number[]) => dashes.push(d),
      createImageData: (cw: number, ch: number) => ({ data: new Uint8ClampedArray(cw * ch * 4), width: cw, height: ch }),
      stroke() { strokes.push(this.strokeStyle as string); },
      strokeStyle: "", fillStyle: "", lineWidth: 1, lineJoin: "", lineCap: "", shadowColor: "", shadowBlur: 0,
    };
    const src = { getImageData: (x: number, y: number, cw: number, ch: number) => {
      const out = new Uint8ClampedArray(cw * ch * 4);
      for (let row = 0; row < ch; row++)
        out.set(data.subarray(((y + row) * w + x) * 4, ((y + row) * w + x + cw) * 4), row * cw * 4);
      return { data: out, width: cw, height: ch };
    } };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, src as unknown as CanvasRenderingContext2D, w, h, edits, 5);
    expect(ctx.putImageData).toHaveBeenCalledTimes(1); // one composite erase
    expect(strokes).toHaveLength(2); // both curves drawn after the erase
    expect(dashes.length).toBe(1); // dotted curve redrawn with dash pattern
    expect(dashes[0]![0]).toBeGreaterThan(3);
  });
});

/**
 * Emma's exact frame (2027-01-01 screenshot): Reel insights, pink retention
 * curve on top (100/50/0 labels, 0:00-0:33), "Top sources of views" with
 * five purple percentage bars below. Whole-frame detection with no hint
 * used to pick the thick Reels-tab bar as the "graph" (green box around
 * label+bar) and open graph-bend on it.
 */
function reelInsightsFrame(withCurve = true, withBars = true) {
  const w = 368, h = 816;
  const data = new Uint8ClampedArray(w * h * 4);
  const set = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  };
  for (let i = 0; i < w * h; i++) data[i * 4 + 3] = 255;
  const textBlock = (x: number, y: number, len: number) => {
    for (let yy = y; yy < y + 9; yy++) for (let xx = x; xx < x + len; xx += 6)
      for (let dx = 0; dx < 4; dx++) set(xx + dx, yy, 225, 225, 225);
  };
  if (withCurve) {
    for (const ly of [492, 522, 552]) textBlock(14, ly, 34); // 100% / 50% / 0%
    for (const gy of [496, 526, 556]) for (let x = 58; x < 352; x++) set(x, gy, 42, 42, 42);
    const curveY = (x: number) => 498 + 52 * (1 - Math.exp(-3.4 * Math.max(0, (x - 62) / 286)));
    for (let x = 62; x < 350; x++) {
      const cy = curveY(x);
      for (let dy = -5; dy <= 5; dy++) set(x, Math.round(cy + dy), 58, 14, 72); // dark shade
      for (let dy = -2; dy <= 2; dy++) set(x, Math.round(cy + dy), 232, 64, 160); // pink core
    }
    textBlock(62, 562, 26); textBlock(322, 562, 26); // 0:00 / 0:33
  }
  const barRows = [
    { label: 606, fill: 0.763 }, { label: 646, fill: 0.174 }, { label: 686, fill: 0.049 },
    { label: 726, fill: 0.006 }, { label: 766, fill: 0.001 },
  ];
  if (withBars) {
    textBlock(14, 584, 130); // Top sources of views
    for (const row of barRows) {
      textBlock(14, row.label, 62); // row label
      textBlock(318, row.label + 14, 38); // percentage text
      const barY = row.label + 18;
      for (let x = 14; x < 306; x++) for (let dy = 0; dy < 5; dy++) set(x, barY + dy, 52, 52, 58); // track
      const fillEnd = 14 + Math.round(292 * row.fill);
      // Thick purple fill — thicker than the curve, like the real recording.
      for (let x = 14; x < fillEnd; x++) for (let dy = -1; dy < 6; dy++) set(x, barY + dy, 168, 62, 230);
    }
  }
  return { data, w, h, barRows };
}

describe("Graph vs percentage bars in one frame (Emma's Reel insights screenshot)", () => {
  it("Edit graph finds the retention curve, never the Reels-tab bar", () => {
    const { data, w, h } = reelInsightsFrame();
    const found = findGraphCurves(data, w, h); // no axis-label hint
    expect(found.length).toBeGreaterThanOrEqual(1);
    const solid = found.find(f => f.graph.kind === "solid")!;
    expect(solid).toBeTruthy();
    // Box sits on the graph (y ~0.58-0.70 of frame), not on the bars below.
    expect(solid.box.y).toBeGreaterThan(0.5);
    expect(solid.box.y + solid.box.h).toBeLessThan(0.74);
    const frameYs = solid.graph.points.map(p => solid.box.y + p.y * solid.box.h);
    expect(Math.min(...frameYs)).toBeGreaterThan(0.55);
    expect(Math.max(...frameYs)).toBeLessThan(0.72);
    // Curve really travels down; a bar would be flat.
    expect(Math.max(...frameYs) - Math.min(...frameYs)).toBeGreaterThan(0.04);
    // With the axis-label hint the same curve is found.
    const hinted = findGraphCurves(data, w, h, { x: 0.02, y: 0.58, w: 0.98, h: 0.13 });
    expect(hinted.find(f => f.graph.kind === "solid")).toBeTruthy();
  });

  it("a frame with only percentage bars has no graph curve", () => {
    const { data, w, h } = reelInsightsFrame(false, true);
    expect(detectGraphCurve(data, w, h)).toBeNull();
    expect(findGraphCurves(data, w, h)).toEqual([]);
  });

  it("a frame with only the graph still finds the curve", () => {
    const { data, w, h } = reelInsightsFrame(true, false);
    const found = findGraphCurves(data, w, h);
    expect(found.find(f => f.graph.kind === "solid")).toBeTruthy();
  });

  it("bar click opens the bar, curve click bends the curve, text click edits text", async () => {
    const { hitInlineOrGraph, inlineBarBoxes, popupViewportClamp } = await import("../lib/inline-edit");
    const { graphSelectionBounds, shiftGraphCurve: shift } = await import("../lib/graph-edit");
    const { data, w, h } = reelInsightsFrame();
    const found = findGraphCurves(data, w, h);
    const solid = found.find(f => f.graph.kind === "solid")!;
    const graphEdit: Edit = {
      id: "graph", original: "Graph curve", replacement: "",
      x: solid.box.x, y: solid.box.y, w: solid.box.w, h: solid.box.h,
      start: 0, end: 30, t0: 5, bg: solid.graph.bg, fg: solid.graph.color,
      bold: false, enabled: true, graph: solid.graph,
    };
    // Percentage edit whose bar is the Reels-tab row (bar below its label).
    const barEdit: Edit = {
      id: "pct", original: "76.3%", replacement: "76.3%",
      x: 0.86, y: 620 / h, w: 0.11, h: 12 / h, start: 0, end: 30, t0: 5,
      bg: "#000000", fg: "#ffffff", bold: false, enabled: true, barOn: true,
      bar: { dx0: 14 / w - 0.86, dx1: 306 / w - 0.86, dy: 624 / h - 620 / h, h: 5 / h },
    } as Edit;
    const edits = [graphEdit, barEdit];
    const boxes = inlineBoxes(edits, 5);
    const bars = inlineBarBoxes(edits, 5, w, h);
    const graphs = inlineGraphBoxes(edits, 5);
    expect(bars).toHaveLength(1);
    // Click on the purple bar fill -> bar popup, never graph-bend.
    expect(hitInlineOrGraph(boxes, bars, graphs, 120 / w, 626 / h)?.kind).toBe("bar");
    // Click on the retention curve -> graph.
    const mid = solid.graph.points[5]!;
    const onCurve = { x: solid.box.x + mid.x * solid.box.w, y: solid.box.y + mid.y * solid.box.h };
    expect(hitInlineOrGraph(boxes, bars, graphs, onCurve.x, onCurve.y)?.kind).toBe("graph");
    // Click on the percentage text -> text editor.
    expect(hitInlineOrGraph(boxes, bars, graphs, 0.9, 626 / h)?.kind).toBe("text");
    // Green selection box is tight around the curve and moves with shifts
    // in all four directions (separate from labels and bars).
    const sel = graphSelectionBounds(solid.graph.points, solid.box);
    expect(sel.y).toBeGreaterThan(0.55);
    expect(sel.y + sel.h).toBeLessThan(0.72);
    expect(sel.x).toBeGreaterThan(0.1); // axis labels outside the box
    const moved = graphSelectionBounds(shift(solid.graph.points, 0.05, -0.8), solid.box);
    expect(moved.x).toBeGreaterThan(sel.x + 0.03);
    expect(moved.y).toBeLessThan(sel.y - 0.04);
    const moved2 = graphSelectionBounds(shift(solid.graph.points, -0.04, 0.7), solid.box);
    expect(moved2.x).toBeLessThan(sel.x - 0.02);
    expect(moved2.y).toBeGreaterThan(sel.y + 0.03);
    // Popup clamp: container taller than the screen cannot cut the popup.
    // Parent starts 300px above the fold top area, popup 260 tall, screen 800.
    const top = popupViewportClamp(1200, -300, 260, 800);
    expect(-300 + top + 260).toBeLessThanOrEqual(800 - 8 + 0.001);
    expect(-300 + top).toBeGreaterThanOrEqual(8 - 0.001);
    const top2 = popupViewportClamp(-500, 200, 260, 800);
    expect(200 + top2).toBeGreaterThanOrEqual(8 - 0.001);
  });

  it("an old flat bar-as-graph edit shows no green box and cannot be grabbed", () => {
    const flat: Edit = {
      id: "flat", original: "Graph curve", replacement: "",
      x: 0.02, y: 0.74, w: 0.65, h: 0.05, start: 0, end: 30, t0: 5,
      bg: "#000000", fg: "#a83ee6", bold: false, enabled: true,
      graph: {
        points: [{ x: 0.02, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 0.98, y: 0.5 }],
        originalPoints: [{ x: 0.02, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 0.98, y: 0.5 }],
        color: "#a83ee6", thickness: 0.02, bg: "#000000", kind: "solid",
      },
    };
    expect(inlineGraphBoxes([flat], 5)).toHaveLength(0);
    const editor = readFileSync("src/components/graph-editor.tsx", "utf8");
    expect(editor).toContain("graph-selection-box");
    expect(editor).toContain("fixed inset-x-2 bottom-2");
    expect(editor).toContain("max-h-[calc(100dvh-16px)]");
  });
});
