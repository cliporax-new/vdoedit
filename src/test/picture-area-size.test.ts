import { describe, expect, it } from "vitest";
import { pictureAreaSize } from "@/lib/picture-area-size";

describe("selected picture area size", () => {
  it("uses original video pixels, not the displayed preview size", () => {
    expect(pictureAreaSize({ x: .1, y: .2, w: .5, h: .25 }, 1080, 1920)).toEqual({ width: 540, height: 480 });
  });
  it("rounds both edges exactly as the renderer clips the picture", () => {
    expect(pictureAreaSize({ x: .101, y: .201, w: .202, h: .102 }, 720, 1280)).toEqual({ width: 145, height: 131 });
  });
  it("clips selections at the source frame edge", () => {
    expect(pictureAreaSize({ x: .9, y: .95, w: .2, h: .1 }, 1000, 2000)).toEqual({ width: 100, height: 100 });
  });
});