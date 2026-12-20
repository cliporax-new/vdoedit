import { describe, expect, it } from "vitest";
import { barBounds, dragBar, pinchBar, resizeBar } from "../lib/bar-gestures";
import { DEFAULT_BAR_ADJUSTMENTS as defaults } from "../lib/bar-adjustments";
import { type Edit } from "../lib/text-edit";

describe("direct bar gestures", () => {
  it("moves a bar right and down by the finger's source-pixel distance", () => {
    expect(dragBar(defaults, { x: 100, y: 200 }, { x: 120, y: 205 })).toEqual({ ...defaults, x: 20, y: 5 });
  });
  it("spreading two fingers doubles only thickness, preserving brightness and blur", () => {
    expect(pinchBar(defaults, { x: 100, y: 100 }, { x: 120, y: 100 }, { x: 90, y: 100 }, { x: 130, y: 100 })).toEqual({ ...defaults, thickness: 200 });
  });
  it("bringing two fingers together makes the bar half as thick", () => {
    expect(pinchBar(defaults, { x: 90, y: 100 }, { x: 130, y: 100 }, { x: 100, y: 100 }, { x: 120, y: 100 }).thickness).toBe(50);
  });
  it("moving both fingers right moves the bar without moving text", () => {
    const e: Edit = { id: "row", original: "10%", replacement: "50%", x: .8, y: .2, w: .1, h: .02, start: 0, end: 2, t0: 0, bg: "#fff", fg: "#000", bold: false, enabled: true,
      bar: { dx0: -.6, dx1: .1, dy: .03, h: .006, fill: "#f0f", track: "#555", bg: "#fff" } };
    const moved = pinchBar(defaults, { x: 0, y: 0 }, { x: 20, y: 0 }, { x: 10, y: 0 }, { x: 30, y: 0 });
    const before = barBounds(e, 0, 1000, 1000), after = barBounds({ ...e, barAdjustments: moved }, 0, 1000, 1000);
    expect((after?.x ?? 0) - (before?.x ?? 0)).toBe(10);
    expect(e.x).toBe(.8); expect(e.y).toBe(.2);
  });
  it("top/bottom resize keeps the bar centred and does not change position", () => {
    expect(resizeBar(defaults, 10, -5, "top")).toEqual({ ...defaults, thickness: 200 });
    expect(resizeBar(defaults, 10, -2.5, "bottom")).toEqual({ ...defaults, thickness: 50 });
  });
});