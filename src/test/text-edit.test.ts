import { describe, expect, it, vi } from "vitest";
import { analyzeBox, drawEdits, eraseText, matchFontSize, posAt, type Edit } from "../lib/text-edit";

const edit: Edit = {
  id: "country", original: "India", replacement: "United States of America",
  x: .1, y: .2, w: .1, h: .04, start: 0, end: 30.6, t0: 16,
  bg: "#ffffff", fg: "#000000", bold: false, enabled: true,
};

describe("Whole-video replacement placement", () => {
  it("follows the saved row before and after detection, hiding when absent", () => {
    const tracked = { ...edit, track: [
      { t: 0, x: .1, y: .2, v: true }, { t: 10, x: .1, y: .4, v: true },
      { t: 16, x: .1, y: .5, v: true }, { t: 20, x: .1, y: .5, v: false },
      { t: 25, x: .1, y: .3, v: true }, { t: 30.6, x: .1, y: .3, v: true },
    ] };
    expect(posAt(tracked, 5)?.y).toBeCloseTo(.3);
    expect(posAt(tracked, 20)).toBeNull();
    expect(posAt(tracked, 30.6)).toEqual({ x: .1, y: .3 });
  });

  it("shrinks a long replacement only when it would leave the frame", () => {
    const fillText = vi.fn();
    const ctx = {
      font: "", fillStyle: "", textBaseline: "", fillRect: vi.fn(), fillText,
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * .6, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 };
      },
    };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000, [edit], 16);
    expect(fillText.mock.calls[0]?.[0]).toBe("United States of America");
    expect(ctx.measureText(edit.replacement).width).toBeLessThanOrEqual(898.0001);
    expect(fillText.mock.calls[0]?.[1]).toBe(100);
  });
  it("keeps Usa at the detected letter height and x position when safe row space exists", () => {
    const ctx = {
      font: "", fillStyle: "", textBaseline: "", fillRect: vi.fn(), fillText: vi.fn(),
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * .6, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .6, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 };
      },
    };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000, [{ ...edit, replacement: "Usa", w: .2, h: .02, maxWidth: .3 }], 16);
    expect(ctx.measureText("Usa").actualBoundingBoxAscent).toBeCloseTo(20);
    expect(ctx.fillText.mock.calls[0]?.[1]).toBe(100);
  });
  it("erases only the letters on a blue chip and never adds a white box", () => {
    const w = 30, h = 14, blue = [30, 100, 200];
    const input = new Uint8ClampedArray(w * h * 4);
    for (let k = 0; k < w * h; k++) {
      const x = k % w, y = Math.floor(k / w);
      const corner = x < 2 && y < 2; // white page outside the rounded chip
      const letter = x >= 8 && x <= 22 && y >= 4 && y <= 9 && x % 3 !== 0;
      input.set(corner ? [255, 255, 255, 255] : letter ? [0, 0, 0, 255] : [...blue, 255], k * 4);
    }
    const out = new Uint8ClampedArray(input.length);
    eraseText(input, out, w, h, { x0: 6, y0: 3, x1: 25, y1: 11 }, 1);
    for (let k = 0; k < w * h; k++) {
      const x = k % w, y = Math.floor(k / w);
      if (x < 2 && y < 2) { expect(out[k * 4]).toBe(255); continue; }
      expect(Math.abs((out[k * 4] ?? 0) - 30)).toBeLessThan(3);
      expect(Math.abs((out[k * 4 + 2] ?? 0) - 200)).toBeLessThan(3);
    }
  });
  it("sizes the replacement to the original 20 px letter height, not smaller", () => {
    const measure = (font: string, text: string) => {
      const size = Number.parseFloat(font.split(" ")[1] ?? "0");
      return { width: text.length * size * .7, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .7, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 } as TextMetrics;
    };
    // The recording's font is narrower than the system font: width alone would shrink it.
    const size = matchFontSize(measure, 400, "11.1%", 50, 20);
    expect(size * .7).toBeCloseTo(20);
  });
  it("keeps Uk at the displayed India frame instead of moving it toward a future scrolling frame", () => {
    const tracked = { ...edit, replacement: "Uk", track: [
      { t: 16, x: .1, y: .2, v: true, frame: true },
      { t: 16 + 1 / 30, x: .1, y: .25, v: true, frame: true },
    ] };
    expect(posAt(tracked, 16 + 1 / 60)).toEqual({ x: .1, y: .2 });
    expect(posAt(tracked, 16 + 1 / 30)).toEqual({ x: .1, y: .25 });
  });
  it("pairs the player's frame time with that frame's own position despite clock rounding", () => {
    const tracked = { ...edit, track: [
      { t: 16, x: .1, y: .2, v: true, frame: true },
      { t: 16.0167, x: .1, y: .3, v: true, frame: true },
    ] };
    // Player reports 16.0157 for the frame decoded at 16.0167: must not lag one frame behind.
    expect(posAt(tracked, 16.0157)).toEqual({ x: .1, y: .3 });
  });
  it("does not expose India early because the next decoded frame hides the country tab", () => {
    const tracked = { ...edit, track: [
      { t: 16, x: .1, y: .2, v: true, frame: true },
      { t: 16 + 1 / 30, x: .1, y: .2, v: false, frame: true },
    ] };
    expect(posAt(tracked, 16 + .03)).toEqual({ x: .1, y: .2 });
    expect(posAt(tracked, 16 + 1 / 30)).toBeNull();
  });
});
import { findBar, measureBarEdges, parsePercent } from "@/lib/text-edit";
describe("percentage bars", () => {
  it("separates the original six-pixel core from its blurred fringe", () => {
    const edges = measureBarEdges([0, 10, 30, 70, 100, 100, 100, 100, 70, 30, 10, 0]);
    expect(edges.bottom - edges.top).toBeCloseTo(6);
    expect(edges.softness).toBeGreaterThan(.7);
    expect(measureBarEdges([0, 0, 100, 100, 100, 100, 100, 100, 0, 0]).softness).toBeCloseTo(0);
  });
  it("parses percentages", () => {
    expect(parsePercent("38.9%")).toBe(38.9);
    expect(parsePercent("50 %")).toBe(50);
    expect(parsePercent("150%")).toBe(100);
    expect(parsePercent("India")).toBeNull();
  });
  it("finds track and pink fill left of the % label", () => {
    const W = 200, H = 40, d = new Uint8ClampedArray(W * H * 4).fill(255);
    const set = (x: number, y: number, c: number[]) => { const i = (y * W + x) * 4; d[i] = (c[0] ?? 0); d[i + 1] = (c[1] ?? 0); d[i + 2] = (c[2] ?? 0); };
    for (let y = 18; y < 24; y++) for (let x = 10; x < 150; x++) set(x, y, x < 60 ? [200, 0, 200] : [235, 235, 240]);
    const bar = findBar(d, W, H, W, H, { x: 160 / W, y: 14 / H, w: 30 / W, h: 14 / H });
    expect(bar).toBeDefined();
    expect(Math.round(((bar?.dx1 ?? 0) - (bar?.dx0 ?? 0)) * W)).toBe(140);
    expect(bar?.fill).toBe("#c800c8");
    expect(Math.round((bar?.h ?? 0) * H)).toBe(6);
  });
  it("keeps the original bar colour and only changes its length", () => {
    const bar = { dx0: -0.2, dx1: 0, dy: 0, h: 0.006, fill: "#c800c8", track: "#ebebf0", bg: "#ffffff", round: true };
    const painted: { style: string; w: number }[] = [];
    let width = 0;
    const ctx = {
      font: "", fillStyle: "", textBaseline: "",
      fillRect: vi.fn(), fillText: vi.fn(), beginPath: vi.fn(), rect: vi.fn(),
      roundRect(_x: number, _y: number, w: number) { width = w; },
      fill() { painted.push({ style: this.fillStyle, w: width }); },
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * .6, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .6, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 };
      },
    };
    const withBar: Edit = { ...edit, replacement: "50%", bar, barOn: true };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000, [withBar], 16);
    const fills = painted.filter((p) => p.style === "#c800c8");
    expect(fills).toHaveLength(1);
    expect(Math.round((fills[0]?.w ?? 0))).toBe(100); // half of the 200 px track
    painted.length = 0;
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000, [{ ...withBar, replacement: "10%" }], 16);
    const small = painted.filter((p) => p.style === "#c800c8");
    expect(small).toHaveLength(1);
    expect(Math.round((small[0]?.w ?? 0))).toBe(20); // 10 % of the same track
    expect(painted.some((p) => p.style === "#ebebf0")).toBe(true); // grey track still drawn
  });
  it("keeps the full 100% track across a 3 pixel antialiased gap", () => {
    const W = 200, H = 40, data = new Uint8ClampedArray(W * H * 4).fill(255);
    for (let y = 18; y < 24; y++) for (let x = 10; x < 150; x++) {
      if (x >= 60 && x < 63) continue;
      data.set(x < 60 ? [200, 0, 200, 255] : [240, 240, 240, 255], (y * W + x) * 4);
    }
    const bar = findBar(data, W, H, W, H, { x: .8, y: .35, w: .15, h: .35 });
    expect(bar?.fill).toBe("#c800c8");
    expect(Math.round(((bar?.dx1 ?? 0) - (bar?.dx0 ?? 0)) * W)).toBe(140);
  });
});


describe("recorded background preservation", () => {
  it("removes old percentage ink without flattening the shadow behind it", () => {
    const w = 60, h = 30, input = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const bg = 255 - y * 4;
      const ink = y >= 8 && y < 22 && x >= 12 && x < 46 && x % 5 < 2;
      input.set([ink ? 20 : bg, ink ? 20 : bg, ink ? 20 : bg, 255], (y * w + x) * 4);
    }
    const out = new Uint8ClampedArray(input.length);
    eraseText(input, out, w, h, { x0: 8, x1: 50, y0: 5, y1: 25 }, 1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      expect(Math.abs((out[(y * w + x) * 4] ?? 0) - (255 - y * 4))).toBeLessThanOrEqual(2);
    }
  });
  it("finds every thin bar even when its grey track dominates the tight text band", () => {
    const W = 200, H = 80, data = new Uint8ClampedArray(W * H * 4).fill(255);
    for (const top of [14, 44]) for (let y = top; y < top + 8; y++) for (let x = 10; x < 150; x++) {
      data.set(x < 60 ? [200, 0, 200, 255] : [250, 250, 250, 255], (y * W + x) * 4);
    }
    for (const top of [14, 44]) {
      const bar = findBar(data, W, H, W, H, { x: .8, y: (top - 1) / H, w: .15, h: 8 / H });
      expect(bar?.fill).toBe("#c800c8");
      expect(Math.round(((bar?.dx1 ?? 0) - (bar?.dx0 ?? 0)) * W)).toBe(140);
      expect(Math.round((bar?.h ?? 0) * H)).toBe(8);
    }
  });
});

describe("Replacement keeps original text size", () => {
  it("does not turn a 25-pixel balance into a caption-plus-balance font", () => {
    const W = 200, H = 150;
    const frame = new Uint8ClampedArray(W * H * 4).fill(255);
    for (const [top, bottom, right] of [[40, 48, 140], [55, 80, 100], [87, 94, 60]]) {
      if (top === undefined || bottom === undefined || right === undefined) throw new Error("Invalid fixture");
      for (let y = top; y < bottom; y++) for (let x = 20; x < right; x++) if (x % 5 < 3) frame.set([0, 0, 0, 255], (y * W + x) * 4);
    }
    const ctx = { getImageData(x0: number, y0: number, w: number, h: number) {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(frame.subarray(((y+y0)*W+x+x0)*4,((y+y0)*W+x+x0)*4+4),(y*w+x)*4);
      return { data };
    } };
    const result = analyzeBox(ctx as unknown as CanvasRenderingContext2D, W, H, { x: .1, y: 48/H, w: .4, h: 38/H });
    expect(result.y * H).toBeCloseTo(55);
    expect(result.h * H).toBeCloseTo(25);
    expect(result.w * W).toBeCloseTo(78);
  });
  it("does not enlarge replacement capitals or descenders beyond the original ink height", () => {
    const ctx = {
      font: "", fillStyle: "", textBaseline: "", fillRect: vi.fn(), fillText: vi.fn(),
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * .5, actualBoundingBoxAscent: size * (text === "USA" ? .8 : .5), actualBoundingBoxDescent: 0 };
      },
    };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000, [{ ...edit, original: "usa", replacement: "USA", w: .1, h: .02 }], 16);
    expect(ctx.measureText("USA").actualBoundingBoxAscent).toBeCloseTo(20);
    expect(ctx.fillText.mock.calls[0]?.[1]).toBe(100);
    expect(ctx.fillText.mock.calls[0]?.[2]).toBeCloseTo(220);
  });
  it("keeps testing demo the same size as United States despite the g descender", () => {
    const fonts: string[] = [], ys: number[] = [];
    const ctx = {
      font: "", fillStyle: "", textBaseline: "", fillRect: vi.fn(),
      fillText: vi.fn(function (this: { font: string }, _text: string, _x: number, y: number) { fonts.push(this.font); ys.push(y); }),
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * .5, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: /[gpyjq]/.test(text) ? size * .2 : 0 };
      },
    };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000, [{ ...edit, original: "United States", replacement: "testing demo", w: .2, h: .02 }], 16);
    expect(Number.parseFloat(fonts[0]?.split(" ")[1] ?? "0") * .7).toBeCloseTo(20, 1);
    expect(ys[0]).toBeCloseTo(220);
  });
  it("draws Indonesia at the same letter height as India", () => {
    const fonts: string[] = [];
    const ctx = {
      font: "", fillStyle: "", textBaseline: "", fillRect: vi.fn(),
      fillText: vi.fn(function (this: { font: string }) { fonts.push(this.font); }),
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * .6, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .6, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 };
      },
    };
    const india = { ...edit, original: "India", replacement: "Indonesia", x: .1, w: .05, h: .02, maxWidth: .06 };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000, [india], 16);
    const size = Number.parseFloat(fonts[0]?.split(" ")[1] ?? "0");
    expect(size * .7).toBeCloseTo(20, 1);
  });
});

describe("row label box tightening", () => {
  it("does not stretch a country label box across to the percentage", () => {
    const W = 864, H = 400;
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    const ink = (x0: number, x1: number) => { for (let y = 105; y < 128; y++) for (let x = x0; x < x1; x++) { const i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = 20; } };
    ink(82, 282); // label letters
    ink(700, 765); // percentage on the same row
    const ctx = { getImageData: (x: number, y: number, w: number, h: number) => {
      const out = new Uint8ClampedArray(w * h * 4);
      for (let r = 0; r < h; r++) out.set(data.subarray(((y + r) * W + x) * 4, ((y + r) * W + x + w) * 4), r * w * 4);
      return { data: out };
    } };
    const s = analyzeBox(ctx as unknown as CanvasRenderingContext2D, W, H, { text: "United States", x: 75 / W, y: 98 / H, w: 680 / W, h: 36 / H });
    expect(Math.round(s.x * W)).toBe(82);
    expect(Math.round(s.w * W)).toBe(200);
    expect(s.fg).toBe("#141414");
  });
  it("recovers the whole word from a clipped AI box instead of half-erasing it", () => {
    // Light audience screen: Germany label, magenta bar below, percentage right.
    const W = 720, H = 1280;
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    const paint = (x0: number, x1: number, y0: number, y1: number, rgb: number[]) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set([...rgb, 255], (y * W + x) * 4);
    };
    for (let x = 62; x < 197; x++) if (x % 5 < 3) paint(x, x + 1, 586, 614, [35, 35, 35]); // Germany letters
    paint(60, 101, 628, 640, [220, 0, 180]); // bar fill
    paint(101, 660, 628, 640, [238, 238, 242]); // bar track
    for (let x = 602; x < 689; x++) if (x % 5 < 3) paint(x, x + 1, 586, 614, [35, 35, 35]); // 6.8%
    const ctx = { getImageData: (x: number, y: number, w: number, h: number) => {
      const out = new Uint8ClampedArray(w * h * 4);
      for (let r = 0; r < h; r++) out.set(data.subarray(((y + r) * W + x) * 4, ((y + r) * W + x + w) * 4), r * w * 4);
      return { data: out };
    } };
    // Clipped to the left half of the word, as a band-seam duplicate returns.
    const clipped = analyzeBox(ctx as unknown as CanvasRenderingContext2D, W, H,
      { text: "Germany", x: 58 / W, y: 578 / H, w: 70 / W, h: 36 / H });
    expect(Math.round(clipped.x * W)).toBe(62);
    expect(Math.round(clipped.w * W)).toBeGreaterThanOrEqual(130);
    expect(Math.round(clipped.y * H)).toBe(586);
    expect(Math.round(clipped.h * H)).toBe(28);
    // A tall box reaching into the next row still picks the labelled row.
    for (let x = 62; x < 316; x++) if (x % 5 < 3) paint(x, x + 1, 695, 723, [35, 35, 35]); // United Kingdom
    const tall = analyzeBox(ctx as unknown as CanvasRenderingContext2D, W, H,
      { text: "Germany", x: 58 / W, y: 578 / H, w: 220 / W, h: 150 / H });
    expect(Math.round(tall.y * H)).toBe(586);
    expect(Math.round(tall.h * H)).toBe(28);
  });
  it("fits a long replacement into the neighbour space by condensing, keeping letter height", () => {
    const scales: number[] = [];
    const ctx = {
      font: "", fillStyle: "", textBaseline: "", fillRect: () => {}, fillText: () => {},
      save: () => {}, restore: () => {}, translate: () => {},
      scale: (x: number) => { scales.push(x); },
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * .6, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .6, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 };
      },
    };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000, [{ ...edit, replacement: "United States of America", w: .2, h: .02, maxWidth: .3 }], 16);
    // Effective drawn width fits the 300px neighbour space...
    expect(ctx.measureText("United States of America").width * (scales[0] ?? 1)).toBeLessThanOrEqual(300.01);
    // ...by condensing horizontally (0.73x width), with the full original
    // 20px letter height instead of shrinking uniformly to ~14.6px.
    expect(scales[0]).toBeCloseTo(0.73, 2);
    expect(ctx.measureText("United States of America").actualBoundingBoxAscent).toBeCloseTo(20, 1);
  });
});

describe("replacement weight, colour and flicker", () => {
  it("samples the dark core colour, not the antialiased edges", () => {
    const W = 400, H = 200;
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    // Letter strokes: dark core columns with light antialiased columns between.
    for (let y = 60; y < 86; y++) for (let x = 50; x < 170; x++) {
      const i = (y * W + x) * 4;
      const v = x % 4 === 0 ? 20 : x % 4 === 1 ? 90 : x % 4 === 2 ? 170 : 220;
      data[i] = data[i + 1] = data[i + 2] = v;
    }
    const ctx = { getImageData: (x: number, y: number, w: number, h: number) => {
      const out = new Uint8ClampedArray(w * h * 4);
      for (let r = 0; r < h; r++) out.set(data.subarray(((y + r) * W + x) * 4, ((y + r) * W + x + w) * 4), r * w * 4);
      return { data: out };
    } };
    const s = analyzeBox(ctx as unknown as CanvasRenderingContext2D, W, H, { text: "India", x: 45 / W, y: 55 / H, w: 140 / W, h: 36 / H });
    expect(s.fg).toBe("#141414");
  });
  it("bridges a one-frame tracking dropout instead of flickering to the original", () => {
    const tracked = { ...edit, track: [
      { t: 16, x: .1, y: .2, v: true, frame: true },
      { t: 16 + 1 / 30, x: .1, y: .2, v: false, frame: true },
      { t: 16 + 2 / 30, x: .1, y: .2, v: true, frame: true },
    ] };
    expect(posAt(tracked, 16 + 1 / 30)).toEqual({ x: .1, y: .2 });
    // A real disappearance (no reappearance nearby) still hides.
    const gone = { ...edit, track: [
      { t: 16, x: .1, y: .2, v: true, frame: true },
      { t: 16 + 1 / 30, x: .1, y: .2, v: false, frame: true },
      { t: 17, x: .1, y: .2, v: true, frame: true },
    ] };
    expect(posAt(gone, 16 + 1 / 30)).toBeNull();
  });
  it("draws with the measured weight, not only regular/bold", () => {
    const fonts: string[] = [];
    const ctx = {
      font: "", fillStyle: "", textBaseline: "", fillRect: () => {},
      fillText: vi.fn(function (this: { font: string }) { fonts.push(this.font); }),
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * .6, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .6, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 };
      },
    };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000, [{ ...edit, replacement: "United states", weight: 600 }], 16);
    expect(fonts[0]).toMatch(/^600 /);
  });
});

import { eligibilityIconKind, findStatusIconSlot } from "../lib/text-edit";
describe("Instagram Branded content Eligible/Ineligible icon", () => {
  it("detects the status pair case-insensitively and ignores other text", () => {
    expect(eligibilityIconKind("Ineligible", " eligible ")).toBe("eligible");
    expect(eligibilityIconKind("Eligible", "Ineligible")).toBe("ineligible");
    expect(eligibilityIconKind("India", "Eligible")).toBeNull();
    expect(eligibilityIconKind("Ineligible", "Yes")).toBeNull();
  });
  it("finds the red icon slot left of the text and rejects a missing icon", () => {
    const w = 200, h = 60, d = new Uint8ClampedArray(w * h * 4);
    for (let k = 0; k < w * h; k++) d.set([10, 10, 14, 255], k * 4);
    // Red ring-ish blob: icon bbox x 70..91, y 19..40 (22px), text at x=106,y=23,bh=14.
    for (let y = 19; y <= 40; y++) for (let x = 70; x <= 91; x++)
      if (x === 70 || x === 91 || y === 19 || y === 40 || Math.abs(x - y - 51) < 2) d.set([248, 99, 123, 255], (y * w + x) * 4);
    const slot = findStatusIconSlot(d, w, h, 0, 0, 106, 23, 14, "eligible");
    expect(slot).not.toBeNull();
    expect(slot?.cx).toBeCloseTo(81, 0);
    expect(slot?.r).toBeCloseTo(11, 0);
    const blank = new Uint8ClampedArray(w * h * 4);
    expect(findStatusIconSlot(blank, w, h, 0, 0, 106, 23, 14, "eligible")).toBeNull();
  });
  it("draws a green circled check for Eligible and red cross for Ineligible", () => {
    const strokes: string[] = [];
    const makeCtx = () => ({
      font: "", fillStyle: "", strokeStyle: "", lineWidth: 0, lineCap: "", lineJoin: "", textBaseline: "",
      fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), restore: vi.fn(),
      beginPath: vi.fn(), arc: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      stroke() { strokes.push(this.strokeStyle); },
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * .55, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .55, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 };
      },
    });
    const base: Edit = { ...edit, x: .3, y: .3, w: .12, h: .02 };
    drawEdits(makeCtx() as unknown as CanvasRenderingContext2D, null, 1000, 1000,
      [{ ...base, original: "Ineligible", replacement: "Eligible" }], 16);
    expect(strokes).toContain("#22c55e");
    strokes.length = 0;
    drawEdits(makeCtx() as unknown as CanvasRenderingContext2D, null, 1000, 1000,
      [{ ...base, original: "Eligible", replacement: "Ineligible" }], 16);
    expect(strokes).toContain("#f8637b");
  });
});

import { sortReadingOrder, sortEditsReadingOrder, dedupeBoxes, sanitizeBoxes } from "../lib/text-edit";
describe("detection reading order and recall", () => {
  it("orders shuffled detections top-to-bottom, left-to-right in a row", () => {
    const box = (text: string, x: number, y: number) => ({ text, x, y, w: .2, h: .02 });
    const shuffled = [
      box("bottom", .1, .8), box("row2 value", .7, .41), box("title", .1, .05),
      box("row1 value", .7, .205), box("row2 label", .1, .4), box("row1 label", .1, .2),
      box("subtitle", .1, .12),
    ];
    expect(sortReadingOrder(shuffled).map(b => b.text)).toEqual([
      "title", "subtitle", "row1 label", "row1 value", "row2 label", "row2 value", "bottom",
    ]);
  });
  it("keeps detection batches serial, each in reading order", () => {
    const mk = (original: string, y: number, t0: number): Edit =>
      ({ ...edit, id: original, original, replacement: original, x: .1, y, t0 });
    const out = sortEditsReadingOrder([mk("b-low", .8, 5), mk("a-low", .9, 0), mk("b-top", .1, 5), mk("a-top", .1, 0)]);
    expect(out.map(e => e.original)).toEqual(["a-top", "a-low", "b-top", "b-low"]);
  });
  it("dedupes band duplicates but keeps distinct overlapping lines", () => {
    const boxes = [
      { text: "Ineligible", x: .2, y: .25, w: .18, h: .02 },
      { text: "Ineligible", x: .202, y: .251, w: .175, h: .02 },
      { text: "You can use the label", x: .2, y: .262, w: .4, h: .02 },
      { text: "Status", x: .1, y: .2, w: .15, h: .025 },
    ];
    expect(dedupeBoxes(boxes).map(b => b.text).sort()).toEqual(["Ineligible", "Status", "You can use the label"]);
  });
  it("merges a clipped band duplicate into the full box by union", () => {
    const out = dedupeBoxes([
      { text: "Germany", x: .08, y: .45, w: .1, h: .02 },
      { text: "Germany", x: .08, y: .45, w: .19, h: .028 },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]?.w).toBeCloseTo(.19);
    expect(out[0]?.h).toBeCloseTo(.028);
  });
  it("drops malformed boxes and clamps coordinates", () => {
    const out = sanitizeBoxes([
      { text: "  ", x: 0, y: 0, w: .1, h: .02 },
      { text: "Ok", x: .95, y: .98, w: .2, h: .1 },
      { text: "Tiny", x: .1, y: .1, w: .001, h: .02 },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]?.x).toBe(.95);
    expect((out[0]?.x ?? 0) + (out[0]?.w ?? 0)).toBeLessThanOrEqual(1);
  });
});

describe("slide transition replacement", () => {
  it("bridges a slide dropout along the motion, but not a screen cut", () => {
    const sliding = { ...edit, track: [
      { t: 16, x: .6, y: .2, v: true, frame: true },
      { t: 16 + 1 / 30, x: .6, y: .2, v: false, frame: true },
      { t: 16 + 2 / 30, x: .8, y: .2, v: true, frame: true },
    ] };
    expect(posAt(sliding, 16 + 1 / 30)?.x).toBeCloseTo(.7);
    const cut = { ...edit, track: [
      { t: 16, x: .1, y: .2, v: true, frame: true },
      { t: 16 + 1 / 30, x: .1, y: .2, v: false, frame: true },
      { t: 16 + 2 / 30, x: .8, y: .2, v: true, frame: true },
    ] };
    expect(posAt(cut, 16 + 1 / 30)).toBeNull();
  });
  it("keeps the erase patch aligned when the edit is partly off the left edge", () => {
    const getImageData = vi.fn((x: number, y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(20) }));
    const putImageData = vi.fn();
    const ctx = {
      font: "", fillStyle: "", textBaseline: "", fillRect: vi.fn(), fillText: vi.fn(), putImageData,
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * .55, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .55, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 };
      },
    };
    const src = { getImageData };
    // x=-20px, box 100px wide, pad 7: visible patch is x 0..87, not a shifted 114px patch.
    drawEdits(ctx as unknown as CanvasRenderingContext2D, src as unknown as CanvasRenderingContext2D,
      1000, 1000, [{ ...edit, x: -.02, y: .2, w: .1, h: .02, original: "India", replacement: "Uk" }], 16);
    expect(getImageData.mock.calls[0]?.[0]).toBe(0);
    expect(getImageData.mock.calls[0]?.[2]).toBe(87);
    expect(putImageData.mock.calls[0]?.[1]).toBe(0);
    expect(ctx.fillText).toHaveBeenCalled();
  });
  it("still draws Eligible + green check while sliding off the right edge", () => {
    const strokes: string[] = [];
    const ctx = {
      font: "", fillStyle: "", strokeStyle: "", lineWidth: 0, lineCap: "", lineJoin: "", textBaseline: "",
      fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), restore: vi.fn(),
      beginPath: vi.fn(), arc: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      stroke() { strokes.push(this.strokeStyle); },
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * .55, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .55, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 };
      },
    };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000,
      [{ ...edit, x: .97, y: .3, w: .12, h: .02, original: "Ineligible", replacement: "Eligible" }], 16);
    expect(strokes).toContain("#22c55e");
    expect(ctx.fillText.mock.calls[0]?.[1]).toBeGreaterThan(940);
  });
});

describe("slide-out edge extrapolation (exported-video red-icon flash)", () => {
  // Measured from Emma's exported video: the Branded content panel slides
  // right at 60fps, text x .116 -> .934 in 7 frames, then the template is
  // off-frame while the status icon is still visible for 4 more frames.
  const xs = [.116, .197, .352, .513, .647, .765, .863, .934];
  const track = [
    ...xs.map((x, i) => ({ t: 45 + i / 60, x, y: .21, v: true, frame: true })),
    ...[8, 9, 10, 11, 12].map((i) => ({ t: 45 + i / 60, x: .934, y: .21, v: false, frame: true })),
  ];
  const status = { ...edit, original: "Ineligible", replacement: "Eligible", x: .116, y: .21, w: .18, h: .017, track };
  it("follows the decelerating slide past the last matched frame", () => {
    // Actual text positions in the export: .987, 1.023, 1.050 (icon still on
    // screen); a linear extrapolation would overshoot to 1.005/1.076/1.147.
    expect(posAt(status, 45 + 8 / 60)?.x).toBeCloseTo(.987, 2);
    expect(posAt(status, 45 + 9 / 60)?.x).toBeCloseTo(1.023, 2);
    expect(posAt(status, 45 + 10 / 60)?.x).toBeCloseTo(1.050, 2);
  });
  it("stops once the icon has left the frame too", () => {
    expect(posAt(status, 45 + 12 / 60)).toBeNull();
  });
  it("does not extrapolate a stationary disappearance or a mid-screen cut", () => {
    const still = { ...status, track: [
      { t: 45, x: .116, y: .21, v: true, frame: true },
      { t: 45 + 1 / 60, x: .116, y: .21, v: false, frame: true },
      { t: 45 + 2 / 60, x: .116, y: .21, v: false, frame: true },
    ] };
    expect(posAt(still, 45 + 1 / 60)).toBeNull();
    const cut = { ...status, track: [
      { t: 45, x: .3, y: .21, v: true, frame: true },
      { t: 45 + 1 / 60, x: .45, y: .21, v: true, frame: true },
      { t: 45 + 2 / 60, x: .55, y: .21, v: true, frame: true },
      { t: 45 + 3 / 60, x: .55, y: .21, v: false, frame: true },
    ] };
    expect(posAt(cut, 45 + 3 / 60)).toBeNull();
  });
  it("draws and covers the status icon when the text box is fully off-frame", () => {
    const strokes: string[] = [];
    const ctx = {
      font: "", fillStyle: "", strokeStyle: "", lineWidth: 0, lineCap: "", lineJoin: "", textBaseline: "",
      fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), restore: vi.fn(),
      beginPath: vi.fn(), arc: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      stroke() { strokes.push(this.strokeStyle); },
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * .55, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .55, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 };
      },
    };
    // x=1.02: erase patch has no visible pixels, but the icon at ~.95 must
    // still be covered and redrawn green instead of flashing the recorded red.
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1206, 2622,
      [{ ...status, track: undefined, t0: 16, x: 1.02 }], 16);
    expect(strokes).toContain("#22c55e");
    expect(ctx.fillRect).toHaveBeenCalled();
  });
});

describe("unsaved replacement preview", () => {
  it("draws Germany -> united states on the detected frame the editor seeks to", () => {
    const germany: Edit = {
      id: "germany", original: "Germany", replacement: "united states",
      x: .08, y: .62, w: .12, h: .018, start: 0, end: 26.8, t0: 12.9,
      bg: "#000000", fg: "#ffffff", bold: false, enabled: true,
    };
    // Player sat at 12.0s while detection was at 12.9s: unsaved edit is
    // hidden there, which is why typing now seeks to t0 for a live preview.
    expect(posAt(germany, 12.0)).toBeNull();
    expect(posAt(germany, 12.9)).toEqual({ x: .08, y: .62 });
    const fillText = vi.fn();
    const ctx = {
      font: "", fillStyle: "", textBaseline: "", fillRect: vi.fn(), fillText,
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * .55, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .55, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 };
      },
    };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 586, 1280, [germany], 12.9);
    expect(fillText.mock.calls[0]?.[0]).toBe("united states");
  });
});

describe("replacement word size matching", () => {
  it("does not cap the size for condensed recording digits in a narrow box", () => {
    const measure = (font: string, text: string) => {
      const size = Number.parseFloat(font.split(" ")[1] ?? "0");
      return { width: text.length * size * .7, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .7, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 } as TextMetrics;
    };
    // 40px-wide box, 20px letters: the old 2x width guard shrank this to ~16px.
    const size = matchFontSize(measure, 400, "11.1%", 40, 20);
    expect(size * .7).toBeCloseTo(20);
  });
  it("keeps a lowercase replacement at full size despite t/d ascenders", () => {
    const fonts: string[] = [];
    const ctx = {
      font: "", fillStyle: "", textBaseline: "", fillRect: () => {},
      fillText: vi.fn(function (this: { font: string }) { fonts.push(this.font); }),
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        const asc = text === "united states" ? size * .74 : size * .7;
        return { width: text.length * size * .55, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .55, actualBoundingBoxAscent: asc, actualBoundingBoxDescent: 0 };
      },
    };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000,
      [{ ...edit, original: "India", replacement: "united states", w: .2, h: .02 }], 16);
    const size = Number.parseFloat(fonts[0]?.split(" ")[1] ?? "0");
    expect(size * .7).toBeCloseTo(20, 1);
  });
  it("snaps the full letter height including antialiased top/bottom rows", () => {
    const W = 720, H = 1280;
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    const paint = (y0: number, y1: number, v: number) => {
      for (let y = y0; y < y1; y++) for (let x = 62; x < 197; x++) if (x % 5 < 3)
        data.set([v, v, v, 255], (y * W + x) * 4);
    };
    paint(586, 588, 215); // faint antialiased top rows
    paint(588, 612, 35);  // dark core
    paint(612, 614, 215); // faint antialiased bottom rows
    const ctx = { getImageData: (x: number, y: number, w: number, h: number) => {
      const out = new Uint8ClampedArray(w * h * 4);
      for (let r = 0; r < h; r++) out.set(data.subarray(((y + r) * W + x) * 4, ((y + r) * W + x + w) * 4), r * w * 4);
      return { data: out };
    } };
    const s = analyzeBox(ctx as unknown as CanvasRenderingContext2D, W, H,
      { text: "Germany", x: 58 / W, y: 578 / H, w: 150 / W, h: 44 / H });
    expect(Math.round(s.y * H)).toBe(586);
    expect(Math.round(s.h * H)).toBe(28);
  });
  it("recovers full height from a vertically clipped AI box", () => {
    const W = 720, H = 1280;
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    for (let y = 586; y < 614; y++) for (let x = 62; x < 197; x++) if (x % 5 < 3)
      data.set([35, 35, 35, 255], (y * W + x) * 4);
    const ctx = { getImageData: (x: number, y: number, w: number, h: number) => {
      const out = new Uint8ClampedArray(w * h * 4);
      for (let r = 0; r < h; r++) out.set(data.subarray(((y + r) * W + x) * 4, ((y + r) * W + x + w) * 4), r * w * 4);
      return { data: out };
    } };
    // AI box covers only the middle 14px of the 28px letters.
    const s = analyzeBox(ctx as unknown as CanvasRenderingContext2D, W, H,
      { text: "Germany", x: 58 / W, y: 593 / H, w: 150 / W, h: 14 / H });
    expect(Math.round(s.y * H)).toBe(586);
    expect(Math.round(s.h * H)).toBe(28);
  });
});
