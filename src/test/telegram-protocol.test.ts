import { describe, expect, it } from "vitest";
import { applyTelegramReplacements, formatTelegramTexts, parseTelegramTexts } from "@/lib/telegram-protocol";
import type { Edit } from "@/lib/text-edit";

const edits: Edit[] = ["T0001", "T0002"].map((id, i) => ({ id, original: "India", replacement: "India", x: .2, y: .3 + i * .2, w: .1, h: .02, start: 0, end: 20, t0: 17, bg: "#ffffff", fg: "#000000", enabled: false, bold: false }));
describe("Telegram copy/paste rules", () => {
  it("replaces India with US only in the selected occurrence", () => {
    const parsed = parseTelegramTexts('VIDEO: job-a\nT0001 | "US"\nT0002 | "India"', "job-a", edits);
    const output = applyTelegramReplacements(edits, parsed);
    expect(output[0]?.replacement).toBe("US"); expect(output[0]?.enabled).toBe(true);
    expect(output[1]?.replacement).toBe("India"); expect(output[1]?.enabled).toBe(false);
    expect(output[0]?.y).toBe(.3); expect(output[1]?.y).toBe(.5);
  });
  it("preserves identity even if rows are reordered", () => {
    expect(parseTelegramTexts('VIDEO: job-a\nT0002 | "India"\nT0001 | "US"', "job-a", edits)).toEqual({ T0001: "US" });
  });
  it("rejects another video's list", () => { expect(() => parseTelegramTexts(formatTelegramTexts("job-b", edits), "job-a", edits)).toThrow(); });
  it("rejects missing and repeated IDs instead of guessing positions", () => {
    expect(() => parseTelegramTexts('VIDEO: job-a\nT0001 | "US"', "job-a", edits)).toThrow();
    expect(() => parseTelegramTexts('VIDEO: job-a\nT0001 | "US"\nT0001 | "India"', "job-a", edits)).toThrow();
  });
  it("keeps edits across the whole 20-second video including before detection", () => {
    const output = applyTelegramReplacements(edits, { T0001: "US" }); expect(output[0]?.start).toBe(0); expect(output[0]?.end).toBe(20); expect(output[0]?.t0).toBe(17);
  });
  it("does not change an unmodified list", () => { expect(parseTelegramTexts(formatTelegramTexts("job-a", edits), "job-a", edits)).toEqual({}); });
});