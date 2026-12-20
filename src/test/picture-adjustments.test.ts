import { describe, expect, it } from "vitest";
import { pictureLayout, resolvePictureAdjustments } from "@/lib/picture-adjustments";

 describe("picture adjustments", () => {
  it("fits the entire picture centrally at 100% instead of cropping it", () => {
    expect(pictureLayout(200, 100, 400, 400)).toEqual({ x: 50, y: 0, width: 100, height: 100 });
  });

  it("zooms out to 50% without stretching the picture", () => {
    expect(pictureLayout(200, 100, 400, 400, { zoom: 50 })).toEqual({ x: 75, y: 25, width: 50, height: 50 });
  });

  it("moves left/right and up/down relative to the selected area", () => {
    expect(pictureLayout(200, 100, 400, 400, { x: 10, y: -10 })).toEqual({ x: 70, y: -10, width: 100, height: 100 });
  });

  it("keeps zoom between 25% and 300%", () => {
    expect(resolvePictureAdjustments({ zoom: 0 }).zoom).toBe(25);
    expect(resolvePictureAdjustments({ zoom: 999 }).zoom).toBe(300);
  });

  it("keeps the picture centre within the selected area", () => {
    expect(resolvePictureAdjustments({ x: -999, y: 999 })).toMatchObject({ x: -50, y: 50 });
  });

  it("falls back to centred 100% for invalid values", () => {
    expect(resolvePictureAdjustments({ x: Number.NaN, y: Number.POSITIVE_INFINITY, zoom: Number.NaN })).toEqual({ x: 0, y: 0, zoom: 100 });
  });
});
