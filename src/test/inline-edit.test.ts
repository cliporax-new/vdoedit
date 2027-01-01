import { describe, expect, it, vi } from "vitest";
import { drawEdits, type Edit } from "../lib/text-edit";
import { clampTextScale, displayedVideoRect, hasInlineAdjustments, hitInlineBox, inlineBoxes, nudgeOffset, popupPlacement } from "../lib/inline-edit";
import { readFileSync } from "node:fs";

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

describe("Direct edit popup beside the tapped text (v2)", () => {
  it("places the popup below the text and clamps it inside the video", () => {
    // Portrait video in a wide container: letterbox on the sides.
    const rect = displayedVideoRect(1000, 800, 368, 816);
    expect(rect.h).toBe(800);
    expect(rect.x).toBeGreaterThan(300);
    const below = popupPlacement({ x: .1, y: .2, w: .3, h: .04 }, 1000, 800, 368, 816, 340, 230);
    expect(below.top).toBeGreaterThan(.2 * 800);
    expect(below.left).toBeGreaterThanOrEqual(8);
    expect(below.left + 340).toBeLessThanOrEqual(1000 - 8);
  });

  it("flips above near the bottom edge and clamps at the right edge", () => {
    const bottom = popupPlacement({ x: .6, y: .93, w: .35, h: .04 }, 420, 760, 368, 816, 340, 230);
    expect(bottom.top + 230).toBeLessThanOrEqual(760 - 8);
    expect(bottom.top).toBeLessThan(.93 * 760);
    expect(bottom.left + 340).toBeLessThanOrEqual(420 - 8);
    const tiny = popupPlacement({ x: 0, y: 0, w: .5, h: .05 }, 320, 300, 368, 816, 304, 280);
    expect(tiny.left).toBeGreaterThanOrEqual(8);
    expect(tiny.top).toBeGreaterThanOrEqual(8);
    expect(tiny.top + 280).toBeLessThanOrEqual(300 - 8 + 280); // clamped, scrolls inside
  });

  it("renders no numbering and no side list in the editor", () => {
    const editor = readFileSync("src/routes/editor.tsx", "utf8");
    const overlay = readFileSync("src/components/inline-text-editor.tsx", "utf8");
    expect(editor).not.toContain('aria-label="Text replacements"');
    expect(editor).not.toContain("Search text");
    expect(editor).not.toContain("EditSearch");
    expect(editor).toContain("InlineEditPopup");
    // No number badges on the video: no badge circle, no index label.
    expect(overlay).not.toContain("<circle");
    expect(overlay).not.toContain("index + 1");
    expect(overlay).toContain("strokeDasharray");
  });
});
