import { describe, expect, it, vi } from "vitest";
import { drawBar, drawEdits, findBar, rebuildBarStrip, type Bar, type Edit } from "../lib/text-edit";

const BLUE = [20, 110, 230], GREY = [228, 228, 228], WHITE = [255, 255, 255], PAGE = [244, 244, 246];

/** TikTok-style card: grey page, white card, value on the right, square bar on the row below spanning under the value. */
function tiktokFrame(fillTo: number) {
  const W = 300, H = 90, d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const card = x >= 10 && x < 290;
    let c = card ? WHITE : PAGE;
    if (card && y >= 20 && y < 34 && x >= 230 && x < 262 && x % 4 < 2) c = [30, 30, 30]; // "69%"
    if (y >= 44 && y < 52 && x >= 20 && x < 280) c = x < fillTo ? BLUE : GREY;
    d.set([...c, 255], (y * W + x) * 4);
  }
  return { W, H, d, box: { x: 230 / W, y: 20 / H, w: 32 / W, h: 14 / H } };
}

describe("TikTok bars below the value", () => {
  it("finds the full square bar from 20 to 280 px, not the card edge or only the part left of the value", () => {
    const { W, H, d, box } = tiktokFrame(150);
    const bar = findBar(d, W, H, W, H, box);
    expect(Math.round(((bar?.dx0 ?? 0) + box.x) * W)).toBe(20);
    expect(Math.round(((bar?.dx1 ?? 0) + box.x) * W)).toBe(280);
    expect(Math.round(((bar?.fx ?? 0) + box.x) * W)).toBe(150);
    expect(Math.round((bar?.h ?? 0) * H)).toBe(8);
    expect(bar?.round).toBe(false);
  });
  it("detects a 0% row's grey track without a fill colour", () => {
    const { W, H, d, box } = tiktokFrame(0);
    const bar = findBar(d, W, H, W, H, box);
    expect(bar?.fill).toBe("");
    expect(Math.round(((bar?.dx1 ?? 0) - (bar?.dx0 ?? 0)) * W)).toBe(260);
  });
});

describe("rebuilding a bar from its own recorded pixels", () => {
  // Strip 64 x 10, bar rows 2..7 with a soft top/bottom row, fill 4..24, track 24..60.
  const width = 64, height = 10;
  function strip(fillEnd: number) {
    const orig = new Uint8ClampedArray(width * height * 4), base = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const inBar = y >= 2 && y < 8 && x >= 4 && x < 60;
      const soft = y === 2 || y === 7 ? .5 : 1;
      const colour = x < fillEnd ? BLUE : GREY;
      const c = inBar ? WHITE.map((w, i) => w + ((colour[i] ?? 0) - w) * soft) : WHITE;
      orig.set([...c, 255], (y * width + x) * 4); base.set([...WHITE, 255], (y * width + x) * 4);
    }
    return { orig, base };
  }
  const px = (d: Uint8ClampedArray, x: number, y: number) => Array.from(d.slice((y * width + x) * 4, (y * width + x) * 4 + 3)).map(Math.round);

  it("extends the recorded fill to 45 px keeping its colour, soft edge rows and thickness", () => {
    const { orig, base } = strip(24);
    const out = rebuildBarStrip(orig, base, width, height, { x0: 4, x1: 60, fillEnd: 24, newEnd: 45, cap: 6, fill: "#146ee6", track: "#e4e4e4" });
    expect(px(out, 40, 4)).toEqual(BLUE);
    expect(px(out, 40, 2)).toEqual(px(orig, 10, 2)); // same soft edge as the recording
    expect(px(out, 40, 0)).toEqual(WHITE); // never thicker
    expect(px(out, 52, 4)).toEqual(GREY);
    expect(px(out, 62, 4)).toEqual(WHITE); // nothing added after the track end
  });
  it("shortens to 0% leaving only the recorded grey track", () => {
    const { orig, base } = strip(24);
    const out = rebuildBarStrip(orig, base, width, height, { x0: 4, x1: 60, fillEnd: 24, newEnd: 4, cap: 6, fill: "#146ee6", track: "#e4e4e4" });
    for (const x of [5, 15, 30, 58]) expect(px(out, x, 4)).toEqual(GREY);
    expect(px(out, 2, 4)).toEqual(WHITE);
  });
  it("paints a fill on a 0% recording using the track's own thickness", () => {
    const { orig, base } = strip(0);
    const out = rebuildBarStrip(orig, base, width, height, { x0: 4, x1: 60, fillEnd: 4, newEnd: 30, cap: 6, fill: "#146ee6", track: "#e4e4e4" });
    expect(px(out, 15, 4)).toEqual(BLUE);
    expect(px(out, 15, 0)).toEqual(WHITE);
    expect(px(out, 45, 4)).toEqual(GREY);
  });
});

describe("flat fallback bar shape", () => {
  it("draws square ends for square recordings instead of rounded caps", () => {
    const ctx = { fillStyle: "", filter: "none", beginPath: vi.fn(), roundRect: vi.fn(), fill: vi.fn(), fillRect: vi.fn(), save: vi.fn(), restore: vi.fn() };
    const bar: Bar = { dx0: -.2, dx1: 0, dy: 0, h: .006, fill: "#146ee6", track: "#e4e4e4", bg: "#ffffff", round: false };
    drawBar(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000, .4, .2, bar, 50);
    expect(ctx.roundRect).not.toHaveBeenCalled();
    expect(ctx.fillRect).toHaveBeenLastCalledWith(200, 200, 100, 6);
  });
});

describe("right-aligned values", () => {
  it("grows 1.4% → 70.7% leftward so its right edge stays at 880 px", () => {
    const fillText = vi.fn();
    const ctx = {
      font: "", fillStyle: "", textBaseline: "", fillRect: vi.fn(), fillText,
      measureText(text: string) {
        const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
        return { width: text.length * size * .6, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .6, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 };
      },
    };
    const e: Edit = { id: "v", original: "1.4%", replacement: "70.7%", x: .82, y: .5, w: .06, h: .02, start: 0, end: 10, bg: "#ffffff", fg: "#000000", bold: false, enabled: true };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000, [e], 1);
    const size = Number.parseFloat(ctx.font.split(" ")[1] ?? "0");
    const x = fillText.mock.calls[0]?.[1] as number;
    expect(x + "70.7%".length * size * .6).toBeCloseTo(880, 3);
  });
});

describe("tiny recorded fill", () => {
  it("extends a 2 px fill to 40 px with no gap in the middle", () => {
    const width = 64, height = 10;
    const orig = new Uint8ClampedArray(width * height * 4), base = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const c = y >= 2 && y < 8 && x >= 4 && x < 60 ? (x < 6 ? BLUE : GREY) : WHITE;
      orig.set([...c, 255], (y * width + x) * 4); base.set([...WHITE, 255], (y * width + x) * 4);
    }
    const out = rebuildBarStrip(orig, base, width, height, { x0: 4, x1: 60, fillEnd: 6, newEnd: 40, cap: 6, fill: "#146ee6", track: "#e4e4e4" });
    for (let x = 5; x < 38; x++) expect(Array.from(out.slice((4 * width + x) * 4, (4 * width + x) * 4 + 3))).toEqual(BLUE);
    expect(Array.from(out.slice((4 * width + 50) * 4, (4 * width + 50) * 4 + 3))).toEqual(GREY);
  });
});
