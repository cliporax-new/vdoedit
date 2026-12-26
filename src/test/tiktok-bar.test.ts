import { describe, expect, it, vi } from "vitest";
import { analyzeBox, drawBar, drawEdits, findBar, rebuildBarStrip, type Bar, type Edit } from "../lib/text-edit";

const hexOf = (c: number[]) => "#" + c.map(v => v.toString(16).padStart(2, "0")).join("");

/** TikTok analytics row: label left, percentage right, thin bar below spanning the row. */
function tiktokFrame(bg: number[], fill: number[], track: number[], pct: number, text: number[]) {
  const W = 400, H = 120, d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = bg;
    if (y >= 20 && y < 34 && x >= 20 && x < 110 && x % 4 < 2) c = text; // country label
    if (y >= 20 && y < 34 && x >= 320 && x < 372 && x % 4 < 2) c = text; // percentage
    if (y >= 46 && y < 54 && x >= 20 && x < 380) {
      const edge = 20 + 360 * pct / 100;
      const base = x < edge ? fill : track;
      const soft = y === 46 || y === 53 ? 0.55 : 1;
      c = bg.map((v, i) => v + ((base[i] ?? 0) - v) * soft);
    }
    d.set([...c, 255], (y * W + x) * 4);
  }
  return { W, H, d, box: { x: 320 / W, y: 20 / H, w: 52 / W, h: 14 / H } };
}

describe("TikTok bar detection (any fill colour)", () => {
  const cases: [string, number[], number[], number[], number, number[]][] = [
    ["dark white", [0, 0, 0], [255, 255, 255], [47, 47, 47], 69.5, [255, 255, 255]],
    ["dark pink", [0, 0, 0], [254, 44, 85], [47, 47, 47], 69.5, [255, 255, 255]],
    ["dark cyan", [0, 0, 0], [37, 244, 238], [47, 47, 47], 30, [255, 255, 255]],
    ["light black", [255, 255, 255], [22, 24, 35], [232, 232, 232], 69.5, [22, 24, 35]],
    ["light pink", [255, 255, 255], [254, 44, 85], [232, 232, 232], 45, [22, 24, 35]],
    ["light grey", [255, 255, 255], [138, 138, 138], [224, 224, 224], 45, [22, 24, 35]],
    ["dark white tiny", [0, 0, 0], [255, 255, 255], [47, 47, 47], 1.4, [255, 255, 255]],
    ["light black 98", [255, 255, 255], [22, 24, 35], [232, 232, 232], 98, [22, 24, 35]],
    ["dark white 100", [0, 0, 0], [255, 255, 255], [47, 47, 47], 100, [255, 255, 255]],
  ];
  for (const [name, bg, fill, track, pct, text] of cases) {
    it(`finds the ${name} bar at ${pct}% with exact colours`, () => {
      const { W, H, d, box } = tiktokFrame(bg, fill, track, pct, text);
      const bar = findBar(d, W, H, W, H, box, pct);
      expect(bar).toBeDefined();
      expect(Math.round(((bar?.dx0 ?? 0) + box.x) * W)).toBe(20);
      expect(Math.round(((bar?.dx1 ?? 0) + box.x) * W)).toBe(380);
      expect(Math.abs(((bar?.fx ?? 0) + box.x) * W - (20 + 360 * pct / 100))).toBeLessThanOrEqual(1);
      expect(Math.round(((bar?.dy ?? 0) + box.y) * H)).toBe(46);
      expect(Math.round((bar?.h ?? 0) * H)).toBe(8);
      expect(bar?.fill).toBe(hexOf(fill));
      expect(bar?.track).toBe(hexOf(track));
      expect(bar?.round).toBe(false);
    });
  }
  it("finds a 0% track with no fill colour to borrow", () => {
    const { W, H, d, box } = tiktokFrame([0, 0, 0], [255, 255, 255], [47, 47, 47], 0, [255, 255, 255]);
    const bar = findBar(d, W, H, W, H, box, 0);
    expect(bar?.fill).toBe("");
    expect(bar?.track).toBe("#2f2f2f");
    expect(Math.round(((bar?.dx1 ?? 0) - (bar?.dx0 ?? 0)) * W)).toBe(360);
  });
});

describe("rebuilding the bar at a new percentage", () => {
  const width = 400, height = 14;
  function strip(bg: number[], fill: number[], track: number[]) {
    const orig = new Uint8ClampedArray(width * height * 4), base = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      let c = bg;
      if (y >= 3 && y < 11 && x >= 20 && x < 380) {
        const seg = x < 270 ? fill : track;
        const soft = y === 3 || y === 10 ? 0.55 : 1;
        c = bg.map((v, i) => v + ((seg[i] ?? 0) - v) * soft);
      }
      orig.set([...c, 255], (y * width + x) * 4);
      base.set([...bg, 255], (y * width + x) * 4);
    }
    return { orig, base };
  }
  const px = (d: Uint8ClampedArray, x: number, y: number) =>
    Array.from(d.slice((y * width + x) * 4, (y * width + x) * 4 + 3)).map(Math.round);
  const fillColumns = (d: Uint8ClampedArray, fill: number[]) => {
    let n = 0, last = -1;
    for (let x = 0; x < width; x++) if (px(d, x, 7).join() === fill.join()) { n++; last = x; }
    return { n, last };
  };
  const colours: [string, number[], number[], number[]][] = [
    ["white on dark", [0, 0, 0], [255, 255, 255], [47, 47, 47]],
    ["pink on dark", [0, 0, 0], [254, 44, 85], [47, 47, 47]],
    ["cyan on dark", [0, 0, 0], [37, 244, 238], [47, 47, 47]],
    ["black on light", [255, 255, 255], [22, 24, 35], [232, 232, 232]],
  ];
  for (const [name, bg, fill, track] of colours) {
    it(`${name}: width follows the new % exactly, colours exact, no ghost`, () => {
      const { orig, base } = strip(bg, fill, track);
      const g = { x0: 20, x1: 380, fillEnd: 270, cap: 8, fill: hexOf(fill), track: hexOf(track) };
      // Shrink 69.4% -> 30%: fill is 108 of 360 px, old fill fully covered by track.
      const shrunk = rebuildBarStrip(orig, base, width, height, { ...g, newEnd: 20 + 360 * 0.3 });
      expect(Math.abs(fillColumns(shrunk, fill).n - 108)).toBeLessThanOrEqual(1);
      expect(fillColumns(shrunk, fill).last).toBeLessThanOrEqual(128);
      expect(px(shrunk, 60, 7)).toEqual(fill);
      expect(px(shrunk, 200, 7)).toEqual(track);
      expect(px(shrunk, 369, 7)).toEqual(track);
      expect(px(shrunk, 60, 3)).toEqual(px(orig, 60, 3)); // soft top row preserved
      expect(px(shrunk, 60, 1)).toEqual(bg); // never thicker
      expect(px(shrunk, 19, 7)).toEqual(bg); // nothing left of the bar
      expect(px(shrunk, 380, 7)).toEqual(bg); // nothing right of the track
      // Extend -> 85%: fill is 306 px in the same colour.
      const grown = rebuildBarStrip(orig, base, width, height, { ...g, newEnd: 20 + 360 * 0.85 });
      expect(Math.abs(fillColumns(grown, fill).n - 306)).toBeLessThanOrEqual(1);
      expect(px(grown, 320, 7)).toEqual(fill);
      expect(px(grown, 370, 7)).toEqual(track);
      // Tiny -> 2%: a 7 px pill, track immediately after.
      const tiny = rebuildBarStrip(orig, base, width, height, { ...g, newEnd: 20 + 360 * 0.02 });
      expect(Math.abs(fillColumns(tiny, fill).n - 7)).toBeLessThanOrEqual(1);
      expect(px(tiny, 60, 7)).toEqual(track);
    });
  }
});

describe("percentage text style and bar sync", () => {
  const bar: Bar = { dx0: -0.75, dx1: 0.08, dy: 0.04, h: 0.008, fill: "#fe2c55", track: "#2f2f2f", bg: "#000000", round: false };
  const pctEdit: Edit = {
    id: "pct", original: "69.5%", replacement: "30.0%", x: 0.8, y: 0.2, w: 0.08, h: 0.02,
    start: 0, end: 10, bg: "#000000", fg: "#ffffff", bold: true, weight: 600, enabled: true, bar, barOn: true,
  };
  function mockCtx() {
    const fonts: string[] = [], styles: string[] = [], rects: { style: string; x: number; w: number }[] = [];
    const ctx = {
      font: "", fillStyle: "", textBaseline: "", filter: "none",
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), roundRect: vi.fn(), rect: vi.fn(), fill: vi.fn(),
      fillRect(x: number, _y: number, w: number) { rects.push({ style: this.fillStyle, x, w }); },
      fillText: vi.fn(function (this: { font: string; fillStyle: string }) { fonts.push(this.font); styles.push(this.fillStyle); }),
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * 0.6, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * 0.6, actualBoundingBoxAscent: size * 0.7, actualBoundingBoxDescent: 0 };
      },
    };
    return { ctx, fonts, styles, rects };
  }
  it("keeps weight, colour and right edge; bar width is 30% of the 830 px track", () => {
    const { ctx, fonts, styles, rects } = mockCtx();
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000, [pctEdit], 1);
    expect(fonts[0]).toMatch(/^600 /);
    expect(styles[0]).toBe("#ffffff");
    const size = Number.parseFloat((fonts[0] ?? "").split(" ")[1] ?? "0");
    const x = (ctx.fillText.mock.calls as unknown as [string, number, number][])[0]?.[1] ?? 0;
    expect(x + "30.0%".length * size * 0.6).toBeCloseTo(880, 3);
    expect(rects.find(r => r.style === "#2f2f2f")?.w).toBe(830);
    expect(rects.find(r => r.style === "#fe2c55")?.w).toBeCloseTo(249, 5);
  });
  it("a plain number replacement still syncs the bar", () => {
    const { ctx, rects } = mockCtx();
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000, [{ ...pctEdit, replacement: "30" }], 1);
    expect(rects.find(r => r.style === "#fe2c55")?.w).toBeCloseTo(249, 5);
  });
  it("changing only the country label leaves the bar at the same percentage", () => {
    const { ctx, fonts, rects } = mockCtx();
    const label: Edit = {
      id: "label", original: "India", replacement: "United States", x: 0.05, y: 0.2, w: 0.2, h: 0.02,
      start: 0, end: 10, bg: "#000000", fg: "#ffffff", bold: true, weight: 600, enabled: true,
    };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000,
      [label, { ...pctEdit, replacement: "69.5%" }], 1);
    expect(fonts.every(f => f.startsWith("600 "))).toBe(true);
    expect(rects.find(r => r.style === "#fe2c55")?.w).toBeCloseTo(830 * 0.695, 5);
  });
  it("samples the percentage ink colour exactly on dark and light rows", () => {
    for (const [bg, text, want] of [[[0, 0, 0], [255, 255, 255], "#ffffff"], [[255, 255, 255], [22, 24, 35], "#161823"]] as const) {
      const { W, H, d, box } = tiktokFrame([...bg], [254, 44, 85], [47, 47, 47], 69.5, [...text]);
      const ctx = { getImageData: (x: number, y: number, w: number, h: number) => {
        const out = new Uint8ClampedArray(w * h * 4);
        for (let r = 0; r < h; r++) out.set(d.subarray(((y + r) * W + x) * 4, ((y + r) * W + x + w) * 4), r * w * 4);
        return { data: out };
      } };
      expect(analyzeBox(ctx as unknown as CanvasRenderingContext2D, W, H, { ...box, text: "69.5%" }).fg).toBe(want);
    }
  });
});

describe("bar strip cache (no flicker)", () => {
  it("reuses the rebuilt strip under compression noise and rebuilds on % change", () => {
    vi.stubGlobal("ImageData", class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
    const { W, H, d } = tiktokFrame([0, 0, 0], [255, 255, 255], [47, 47, 47], 69.5, [255, 255, 255]);
    const srcOf = (noise: number) => ({
      getImageData(x: number, y: number, w: number, h: number) {
        const out = new Uint8ClampedArray(w * h * 4);
        for (let r = 0; r < h; r++) for (let cx = 0; cx < w; cx++) {
          const i = ((y + r) * W + x + cx) * 4, o = (r * w + cx) * 4;
          for (let c = 0; c < 3; c++) out[o + c] = (d[i + c] ?? 0) + noise;
          out[o + 3] = 255;
        }
        return { data: out };
      },
    });
    const put = vi.fn();
    const ctx = { fillStyle: "", filter: "none", fillRect: vi.fn(), putImageData: put, save: vi.fn(), restore: vi.fn() };
    const bar: Bar = {
      dx0: (20 - 320) / W, dx1: (380 - 320) / W, dy: (46 - 20) / H, h: 8 / H,
      fill: "#ffffff", track: "#2f2f2f", bg: "#000000", fx: (270 - 320) / W, round: false,
    };
    const key = { id: "pct" };
    drawBar(ctx as unknown as CanvasRenderingContext2D, srcOf(0) as unknown as CanvasRenderingContext2D, W, H, 320 / W, 20 / H, bar, 30, undefined, key);
    const first = put.mock.calls.at(-1)?.[0] as ImageData;
    drawBar(ctx as unknown as CanvasRenderingContext2D, srcOf(1) as unknown as CanvasRenderingContext2D, W, H, 320 / W, 20 / H, bar, 30, undefined, key);
    const second = put.mock.calls.at(-1)?.[0] as ImageData;
    expect(Array.from(second.data)).toEqual(Array.from(first.data));
    drawBar(ctx as unknown as CanvasRenderingContext2D, srcOf(0) as unknown as CanvasRenderingContext2D, W, H, 320 / W, 20 / H, bar, 85, undefined, key);
    const third = put.mock.calls.at(-1)?.[0] as ImageData;
    const whiteCols = (img: ImageData) => {
      let n = 0;
      for (let x = 0; x < img.width; x++) { const i = (Math.floor(img.height / 2) * img.width + x) * 4; if ((img.data[i] ?? 0) > 250) n++; }
      return n;
    };
    expect(Math.abs(whiteCols(first) - 108)).toBeLessThanOrEqual(1);
    expect(Math.abs(whiteCols(third) - 306)).toBeLessThanOrEqual(1);
  });
});
