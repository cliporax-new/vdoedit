import { describe, expect, it, vi } from "vitest";
import { preparePaidUpload, VIDEO_PRICE_CENTS } from "@/lib/paid-upload";

describe("Paid video upload", () => {
  const file = new File(["video"], "recording.mp4", { type: "video/mp4" });
  it("charges $1 for a video upload", () => {
    expect(VIDEO_PRICE_CENTS).toBe(100);
  });
  it("prepares the recording before debiting and preserves the retry reference", async () => {
    const order: string[] = [];
    const charge = vi.fn(async () => { order.push("charge"); });
    const result = await preparePaidUpload(file, "video-retry-123", async value => { order.push("prepare"); return value; }, charge);
    expect(result).toBe(file);
    expect(order).toEqual(["prepare", "charge"]);
    expect(charge).toHaveBeenCalledExactlyOnceWith("video-retry-123");
  });
  it("does not charge when the recording cannot be prepared", async () => {
    const charge = vi.fn();
    await expect(preparePaidUpload(file, "video-failed-123", async () => { throw new Error("Unreadable"); }, charge)).rejects.toThrow("Unreadable");
    expect(charge).not.toHaveBeenCalled();
  });
  it("does not admit a recording when the wallet rejects payment", async () => {
    await expect(preparePaidUpload(file, "video-no-funds", async value => value, async () => { throw new Error("INSUFFICIENT_BALANCE"); })).rejects.toThrow("INSUFFICIENT_BALANCE");
  });
});