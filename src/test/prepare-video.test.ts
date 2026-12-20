import { describe, expect, it } from "vitest";
import { assertReadable, UNREADABLE_FILE } from "../lib/prepare-video";

describe("upload readability check", () => {
  it("accepts a file whose bytes can be read", async () => {
    const readable = { size: 200000, slice: () => ({ arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }) } as unknown as Blob;
    await expect(assertReadable(readable)).resolves.toBeUndefined();
  });
  it("stops a stale or empty file before any conversion or charge", async () => {
    const stale = { size: 5000, slice: () => ({ arrayBuffer: () => Promise.reject(new DOMException("gone", "NotReadableError")) }) } as unknown as Blob;
    await expect(assertReadable(stale)).rejects.toThrow(UNREADABLE_FILE);
    await expect(assertReadable(new Blob([]))).rejects.toThrow(UNREADABLE_FILE);
  });
});
