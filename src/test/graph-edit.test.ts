import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  bendGraphCurve, curveYAt, detectGraphCurve, eraseGraphCurve, findGraphCurve,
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
    for (let dy = -2; dy <= 2; dy++) set(x, Math.round(cy + dy), 236, 72, 153);
    set(x, Math.round(cy - 3), 140, 40, 95); // glow fringe
    set(x, Math.round(cy + 3), 140, 40, 95);
  }
  return { data, w, h, curveY };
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
    const bent = bendGraphCurve(graph.points, midX, -0.3);
    // Grabbed spot follows the finger almost fully...
    expect(curveYAt(bent, midX)!).toBeLessThan(beforeMid - 0.24);
    // ...neighbours follow elastically, far ends stay on the recording.
    expect(Math.abs(curveYAt(bent, graph.points[0]!.x)! - beforeLeft)).toBeLessThan(0.02);
    expect(Math.abs(curveYAt(bent, graph.points[9]!.x)! - beforeRight)).toBeLessThan(0.02);
    // Bending again from another spot keeps the first bend.
    const bent2 = bendGraphCurve(bent, graph.points[8]!.x, -0.2);
    expect(curveYAt(bent2, midX)!).toBeLessThan(beforeMid - 0.2);
    expect(curveYAt(bent2, graph.points[8]!.x)!).toBeLessThan(curveYAt(bent, graph.points[8]!.x)! - 0.12);
    // x never moves, so the curve can never fold back on itself.
    expect(bent.map(p => p.x)).toEqual(graph.points.map(p => p.x));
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
    for (let i = 0; i < w * h; i++) {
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
    graph.points = bendGraphCurve(graph.points, graph.points[5]!.x, -0.35);
    const edit: Edit = {
      id: "graph", original: "Graph curve", replacement: "",
      x: 0.05, y: 0.1, w: 0.9, h: 0.7, start: 0, end: 30, t0: 5,
      bg: "#000000", fg: "#ec4899", bold: false, enabled: true, graph,
    };
    const strokes: string[] = [];
    const ctx = {
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(),
      moveTo: vi.fn(), bezierCurveTo: vi.fn(), fillRect: vi.fn(), putImageData: vi.fn(),
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      stroke() { strokes.push(this.strokeStyle as string); },
      strokeStyle: "", fillStyle: "", lineWidth: 1, lineJoin: "", lineCap: "", shadowColor: "", shadowBlur: 0,
    };
    const { data, w, h } = graphFrame();
    const src = { getImageData: () => ({ data, width: w, height: h }) };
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
