import { describe, expect, it, vi } from "vitest";
import { compileTextMatcher, type GrayFrame } from "../lib/text-matcher";
import { drawEdits, editImages, posAt, type Edit } from "../lib/text-edit";
import { ensureAnchoredTrack } from "../lib/save-edits";

const w = 24, h = 20;
const tpl = Float32Array.from({ length: w * h }, (_, i) => (i * 73 + Math.floor(i / w) * 41) % 251);
function frameAt(x: number, y: number): GrayFrame {
  const frame = { w: 80, h: 100, g: new Float32Array(8000).fill(18) };
  for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) {
    if (x + tx >= 0 && x + tx < frame.w && y + ty >= 0 && y + ty < frame.h) frame.g[(y + ty) * frame.w + x + tx] = tpl[ty * w + tx] ?? 0;
  }
  return frame;
}
const picture: Edit = { id: "pic", image: "visibility-test", original: "Picture area", replacement: "", x: .1, y: .2, w: .5, h: .25,
  start: 0, end: 10, t0: 2, bg: "#fff", fg: "#000", enabled: true, bold: false };

describe("Picture follows only the original visible area", () => {
  it.each([[-12, 30], [68, 30], [20, -10], [20, 90]])("tracks a partially visible picture at %i, %i", (x, y) => {
    const matcher = compileTextMatcher(tpl, w, h, 80);
    const match = matcher.find(frameAt(x, y), { x: 20, y: 30 }, 20, true, 4, true, false, { pictureArea: true });
    expect(match).toEqual({ s: 0, x, y });
  });
  it("recovers a partially visible area after the source screen returns", () => {
    const match = compileTextMatcher(tpl, w, h, 80).find(frameAt(-12, 70), { x: 20, y: 30 }, 20, false, 4, true, false, { pictureArea: true });
    expect(match).toEqual({ s: 0, x: -12, y: 70 });
  });
  it("hides the picture when no original pixels remain", () => {
    const matcher = compileTextMatcher(tpl, w, h, 80);
    expect(matcher.find(frameAt(-w, 30), { x: -12, y: 30 }, 20, true, 4, true, false, { pictureArea: true }).s).toBeGreaterThan(4);
  });
  it("keeps full picture size and origin when scrolling across the left edge", () => {
    editImages.set("visibility-test", { naturalWidth: 200, naturalHeight: 100 } as HTMLImageElement);
    const ctx = { save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), fillRect: vi.fn(), drawImage: vi.fn(), restore: vi.fn() };
    const e = { ...picture, track: [{ t: 2, x: -.2, y: .2, v: true, frame: true }] };
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 100, 100, [e], 2);
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.anything(), -20, 20, 50, 25);
    expect(ctx.rect).toHaveBeenCalledWith(-20, 20, 50, 25);
    editImages.delete("visibility-test");
  });
  it("ends a missed-detection picture pin at the very next decoded frame", () => {
    const track = ensureAnchoredTrack(picture, [
      { t: 1.98, x: .1, y: .2, v: false, frame: true },
      { t: 2.02, x: .1, y: .2, v: false, frame: true },
      { t: 2.06, x: .1, y: .2, v: false, frame: true },
    ]);
    expect(posAt({ ...picture, track }, 2)).toEqual({ x: .1, y: .2 });
    expect(posAt({ ...picture, track }, 2.03)).toBeNull();
    expect(posAt({ ...picture, track }, 2.4)).toBeNull();
  });
  it("does not invent half a second of picture visibility when decoding fails", () => {
    const track = ensureAnchoredTrack(picture, undefined);
    expect(posAt({ ...picture, track }, 1.9)).toBeNull();
    expect(posAt({ ...picture, track }, 2)).toEqual({ x: .1, y: .2 });
    expect(posAt({ ...picture, track }, 2.03)).toBeNull();
  });
});