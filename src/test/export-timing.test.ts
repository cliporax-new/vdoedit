import { describe, expect, it } from "vitest";
import { sourceTimeOffset } from "@/lib/export-video";

describe("download frame timing", () => {
  it("maps renumbered frames back to the recording's own times", () => {
    // Picture starts 0.4 s into the file; the converter hands the first frame over as 0.
    const offset = sourceTimeOffset(0.4, 0);
    expect(0 + offset).toBeCloseTo(0.4);
    expect(2 + offset).toBeCloseTo(2.4);
  });
  it("leaves recordings that already start at zero untouched", () => {
    expect(sourceTimeOffset(0, 0)).toBe(0);
    expect(sourceTimeOffset(-0.02, 0)).toBe(0);
  });
});
