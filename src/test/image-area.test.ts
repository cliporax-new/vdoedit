import { describe, expect, it, vi } from "vitest";
import { drawEdits, editImages, type Edit } from "@/lib/text-edit";

const edit: Edit = { id: "a", original: "Picture area", replacement: "", x: .1, y: .2, w: .5, h: .25, start: 0, end: 10, t0: 2,
  bg: "#fff", fg: "#000", bold: false, enabled: true, image: "pic",
  track: [{ t: 1, x: .1, y: .2, v: false, frame: true }, { t: 2, x: .1, y: .3, v: true, frame: true }, { t: 3, x: .1, y: .3, v: false, frame: true }] };

function context() {
  return {
    save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), restore: vi.fn(),
    fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: "",
  };
}

describe("picture area", () => {
  editImages.set("pic", { naturalWidth: 200, naturalHeight: 100 } as HTMLImageElement);
  it("clips and white-fills exactly the tracked area while it is visible", () => {
    const ctx = context();
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 100, 100, [edit], 2);
    expect(ctx.save).toHaveBeenCalledOnce();
    expect(ctx.rect).toHaveBeenCalledWith(10, 30, 50, 25);
    expect(ctx.clip).toHaveBeenCalledOnce();
    expect(ctx.fillRect).toHaveBeenCalledWith(10, 30, 50, 25);
    expect(ctx.fillStyle).toBe("#fff");
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 10, 30, 50, 25);
    expect(ctx.restore).toHaveBeenCalledOnce();
  });
  it("moves and zooms the picture without changing the clip area", () => {
    const ctx = context();
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 100, 100, [{ ...edit, picture: { x: 10, y: -10, zoom: 50 } }], 2);
    expect(ctx.rect).toHaveBeenCalledWith(10, 30, 50, 25);
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 27.5, 33.75, 25, 12.5);
  });
  it("is not drawn when the area is gone from the recording", () => {
    const ctx = context();
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 100, 100, [edit], 3.5);
    drawEdits(ctx as unknown as CanvasRenderingContext2D, null, 100, 100, [edit], 1);
    expect(ctx.drawImage).not.toHaveBeenCalled();
    expect(ctx.fillRect).not.toHaveBeenCalled();
  });
});
