import { describe, expect, it, vi } from "vitest";
import { drawEdits, type Edit } from "../lib/text-edit";
import { clampTextScale, hasInlineAdjustments, hitInlineBox, inlineBoxes, nudgeOffset } from "../lib/inline-edit";

const edit: Edit = {
  id: "country", original: "India", replacement: "United States",
  x: .1, y: .2, w: .1, h: .04, start: 0, end: 30, t0: 16,
  bg: "#ffffff", fg: "#000000", bold: false, enabled: true,
};

describe("Tap-to-edit boxes on the video", () => {
  it("shows boxes only at their detected/tracked spot, smallest on top", () => {
    const pct: Edit = { ...edit, id: "pct", original: "74.8%", x: .8, w: .08 };
    expect(inlineBoxes([edit, pct], 16)).toHaveLength(2);
    // Unsaved edits must not stick to a different screen while seeking.
    expect(inlineBoxes([edit, pct], 5)).toHaveLength(0);
    const tracked = { ...edit, track: [{ t: 0, x: .1, y: .3, v: true }, { t: 30, x: .1, y: .3, v: true }] };
    expect(inlineBoxes([tracked], 5)[0]?.y).toBeCloseTo(.3);
  });

  it("hit-tests the smallest box with a finger-friendly pad", () => {
    const boxes = inlineBoxes([edit, { ...edit, id: "small", x: .12, w: .03, h: .02 }], 16);
    expect(hitInlineBox(boxes, .13, .21)?.edit.id).toBe("small");
    expect(hitInlineBox(boxes, .205, .24)?.edit.id).toBe("country");
    expect(hitInlineBox(boxes, .6, .6)).toBeNull();
  });

  it("clamps size and nudges by source pixels", () => {
    expect(clampTextScale(3)).toBe(2);
    expect(clampTextScale(0.1)).toBe(0.5);
    expect(clampTextScale(1.234)).toBe(1.23);
    const moved = nudgeOffset(edit, 2, -2, 1000, 1000);
    expect(moved.offsetX).toBeCloseTo(.002);
    expect(moved.offsetY).toBeCloseTo(-.002);
    expect(hasInlineAdjustments(edit)).toBe(false);
    expect(hasInlineAdjustments({ ...edit, textScale: 1.2 })).toBe(true);
  });

  it("draws the replacement bigger and nudged, default unchanged", () => {
    const makeCtx = () => {
      const fonts: string[] = [];
      const calls: [string, number, number][] = [];
      const fillText = vi.fn(function (this: { font: string }, text: string, x: number, y: number) { fonts.push(this.font); calls.push([text, x, y]); });
      return {
        fonts, calls, fillText,
        ctx: {
          font: "", fillStyle: "", textBaseline: "", fillRect: vi.fn(), fillText,
          measureText(text: string) {
            const size = Number.parseFloat(this.font.split(" ")[1] ?? "0");
            return { width: text.length * size * .6, actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * size * .6, actualBoundingBoxAscent: size * .7, actualBoundingBoxDescent: 0 };
          },
        },
      };
    };
    const plain = makeCtx();
    drawEdits(plain.ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000, [edit], 16);
    const plainSize = Number.parseFloat((plain.fonts.at(-1) ?? "").split(" ")[1] ?? "0");

    const adjusted = makeCtx();
    drawEdits(adjusted.ctx as unknown as CanvasRenderingContext2D, null, 1000, 1000,
      [{ ...edit, textScale: 1.5, offsetX: .01, offsetY: -.005 }], 16);
    const adjustedSize = Number.parseFloat((adjusted.fonts.at(-1) ?? "").split(" ")[1] ?? "0");
    expect(adjustedSize).toBeCloseTo(plainSize * 1.5, 1);
    // Nudged 10px right and 5px up from the plain draw.
    expect(adjusted.calls[0]?.[1]).toBeCloseTo((plain.calls[0]?.[1] ?? 0) + 10, 1);
    expect(adjusted.calls[0]?.[2]).toBeCloseTo((plain.calls[0]?.[2] ?? 0) - 5, 1);
  });
});
