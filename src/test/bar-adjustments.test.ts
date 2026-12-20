import { describe, expect, it, vi } from "vitest";
import { DEFAULT_BAR_ADJUSTMENTS } from "../lib/bar-adjustments";
import { drawBar, type Bar, type Edit } from "../lib/text-edit";
import { editSignature, saveEditBatch, trackingSignature } from "../lib/save-edits";

const bar: Bar = { dx0: -.2, dx1: 0, dy: 0, h: .006, fill: "#c800c8", track: "#ebebf0", bg: "#ffffff", round: true };
function painter() {
  const ctx = { fillStyle: "", filter: "none", beginPath: vi.fn(), roundRect: vi.fn(), fill: vi.fn(), fillRect: vi.fn(),
    save: vi.fn(), restore: vi.fn() };
  return { ctx, canvas: ctx as unknown as CanvasRenderingContext2D };
}
describe("per-bar adjustments", () => {
  it("keeps the original colour, six-pixel thickness and 50% length by default", () => {
    const { ctx, canvas } = painter();
    drawBar(canvas, null, 1000, 1000, .4, .2, bar, 50);
    expect(ctx.roundRect.mock.calls[1]).toEqual([200, 200, 100, 6, 3]);
    expect(ctx.fillStyle).toBe("#c800c8");
    expect(ctx.save).not.toHaveBeenCalled();
  });
  it("makes the existing structure twice as thick symmetrically without changing length", () => {
    const { ctx, canvas } = painter();
    drawBar(canvas, null, 1000, 1000, .4, .2, bar, 50, { ...DEFAULT_BAR_ADJUSTMENTS, thickness: 200 });
    expect(ctx.roundRect.mock.calls[1]).toEqual([200, 197, 100, 12, 6]);
  });
  it("moves only the bar right and up with source-pixel offsets", () => {
    const { ctx, canvas } = painter();
    drawBar(canvas, null, 1000, 1000, .4, .2, bar, 50, { ...DEFAULT_BAR_ADJUSTMENTS, x: 5, y: -3 });
    expect(ctx.roundRect.mock.calls[1]).toEqual([205, 197, 100, 6, 3]);
  });
  it("applies brightness and extra blur independently and restores them before text", () => {
    const { ctx, canvas } = painter();
    drawBar(canvas, null, 1000, 1000, .4, .2, { ...bar, softness: .001 }, 10, { ...DEFAULT_BAR_ADJUSTMENTS, brightness: 150, blur: 2 });
    expect(ctx.filter).toBe("blur(3px) brightness(150%)");
    expect(ctx.save).toHaveBeenCalledOnce();
    expect(ctx.restore).toHaveBeenCalledOnce();
    expect(ctx.fillStyle).toBe(bar.fill);
    expect(ctx.roundRect.mock.calls[1]?.[2]).toBe(20);
  });
  it("erases the original footprint before drawing at the new position", () => {
    const { ctx, canvas } = painter();
    const source = { getImageData: vi.fn((_: number, __: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })) };
    const putImageData = vi.fn();
    Object.assign(ctx, { putImageData });
    drawBar(canvas, source as unknown as CanvasRenderingContext2D, 1000, 1000, .4, .2, bar, 50, { ...DEFAULT_BAR_ADJUSTMENTS, x: 5 });
    expect(putImageData.mock.calls[0]?.slice(1)).toEqual([199, 199]);
    expect(ctx.roundRect.mock.calls[1]?.[0]).toBe(205);
    expect(putImageData.mock.invocationCallOrder[0]).toBeLessThan(ctx.roundRect.mock.invocationCallOrder[0] ?? 0);
  });
  it("requires Save after a bar adjustment but reuses the existing whole-video track", async () => {
    const e: Edit = { id: "percent", original: "10%", replacement: "50%", x: .4, y: .2, w: .1, h: .02, t0: 0, start: 0, end: 2, bg: bar.bg, fg: "#000000", bold: false, enabled: true, bar };
    const saved: Edit = { ...e, trackKey: trackingSignature(e), track: [{ t: 0, x: .4, y: .2, v: true }] };
    const changed = { ...saved, barAdjustments: { ...DEFAULT_BAR_ADJUSTMENTS, x: 4, blur: 1 } };
    expect(editSignature([changed])).not.toBe(editSignature([saved]));
    const scan = vi.fn();
    const result = await saveEditBatch("video", [changed], vi.fn(), scan);
    expect(scan).not.toHaveBeenCalled();
    expect(result[0]?.barAdjustments).toEqual(changed.barAdjustments);
    expect(result[0]?.track).toBe(saved.track);
  });
});