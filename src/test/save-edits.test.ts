import { describe, expect, it, vi } from "vitest";
import { editSignature, saveEditBatch, trackingSignature, validateSavedTrack } from "../lib/save-edits";
import { posAt, type Edit, type TrackPoint } from "../lib/text-edit";

const country: Edit = { id: "country", original: "India", replacement: "USA", x: 0.1, y: 0.2, w: 0.1, h: 0.04, start: 0, end: 30.6, t0: 16, bg: "#ffffff", fg: "#000000", bold: false, enabled: true };
const percent: Edit = { ...country, id: "percent", original: "34.8%", replacement: "56.8%" };

describe("Save all video edits", () => {
  it("scans USA and 56.8% together once on Save, across the full recording", async () => {
    const point: TrackPoint = { t: 16, x: 0.1, y: 0.2, v: true };
    const scan = vi.fn().mockResolvedValue(new Map([["country", [point]], ["percent", [point]]]));
    const disabled = { ...country, id: "disabled", enabled: false };
    const result = await saveEditBatch("video", [country, percent, disabled], vi.fn(), scan);
    expect(scan).toHaveBeenCalledTimes(1);
    expect(scan.mock.calls[0]?.[1]).toEqual([country, percent]);
    expect(scan.mock.calls[0]?.[2]).toBe(60);
    expect(result[0]?.start).toBe(0);
    expect(result[0]?.end).toBe(30.6);
    expect(result[0]?.replacement).toBe("USA");
    expect(result[1]?.replacement).toBe("56.8%");
    expect(result[0]?.track).toEqual([point]);
    expect(result[2]?.track).toBeUndefined();
  });

  it("marks later text or timing changes unsaved but not scan results", () => {
    const saved = editSignature([country]);
    expect(editSignature([{ ...country, track: [] }])).toBe(saved);
    expect(editSignature([{ ...country, replacement: "UK" }])).not.toBe(saved);
    expect(editSignature([{ ...country, start: 5 }])).not.toBe(saved);
  });

  it("does not report success when a batch result is incomplete", async () => {
    const out = await saveEditBatch("video", [country, percent], vi.fn(), vi.fn().mockResolvedValue(new Map()));
    expect(out.every((e) => !e.enabled || e.track?.some((p) => p.v && p.x === e.x && p.y === e.y))).toBe(true);
  });

  it("reuses the full-video track when USA is changed to UK, but still requires Save", async () => {
    const track = [{ t: 0, x: .1, y: .2, v: true }, { t: 16, x: .1, y: .2, v: true }, { t: 30.6, x: .1, y: .2, v: true }];
    const saved = { ...country, track, trackKey: trackingSignature(country) };
    const changed = { ...saved, replacement: "UK" };
    expect(editSignature([changed])).not.toBe(editSignature([saved]));
    const scan = vi.fn();
    const result = await saveEditBatch("video", [changed], vi.fn(), scan);
    expect(scan).not.toHaveBeenCalled();
    expect(result[0]?.replacement).toBe("UK");
    expect(result[0]?.track).toBe(track);
  });

  it("rescans changed timing while reusing other saved tracks", async () => {
    const point = { t: 16, x: .1, y: .2, v: true };
    const saved = { ...country, track: [point], trackKey: trackingSignature(country) };
    const changed = { ...saved, id: "changed", start: 5 };
    const scan = vi.fn().mockResolvedValue(new Map([["changed", [point]]]));
    await saveEditBatch("video", [saved, changed], vi.fn(), scan);
    expect(scan).toHaveBeenCalledTimes(1);
    expect(scan.mock.calls[0]?.[1]).toEqual([changed]);
  });

  it("pins India at its detected spot when no visible match is found", async () => {
    const scan = vi.fn().mockResolvedValue(new Map([["country", [{ t: 16, x: .1, y: .2, v: false }]]]));
    const [saved] = await saveEditBatch("video", [country], vi.fn(), scan);
    expect(saved?.track?.some((p) => p.v && p.x === country.x && p.y === country.y)).toBe(true);
  });

  it("shows a pinned USA only around its detected time, not across the whole video", async () => {
    const [saved] = await saveEditBatch("video", [country], vi.fn(), vi.fn().mockResolvedValue(new Map()));
    expect(posAt(saved!, 16)).toEqual({ x: .1, y: .2 });
    expect(posAt(saved!, 2)).toBeNull();
    expect(posAt(saved!, 25)).toBeNull();
  });

  it("reuses picture tracking when only position or zoom changes", async () => {
    const picture: Edit = { ...country, image: "pic", picture: { x: 0, y: 0, zoom: 100 } };
    const track = [{ t: 16, x: .1, y: .2, v: true, frame: true }];
    const saved = { ...picture, track, trackKey: trackingSignature(picture) };
    const changed = { ...saved, picture: { x: 12, y: -8, zoom: 150 } };
    expect(trackingSignature(changed)).toBe(trackingSignature(saved));
    expect(editSignature([changed])).not.toBe(editSignature([saved]));
    const scan = vi.fn();
    await saveEditBatch("video", [changed], vi.fn(), scan);
    expect(scan).not.toHaveBeenCalled();
  });

  it("drops unanchored distant picture matches instead of painting another screen", async () => {
    const picture: Edit = { ...country, image: "pic" };
    const distant = [{ t: 4, x: .1, y: .2, v: true, frame: true }, { t: 5, x: .1, y: .2, v: false, frame: true }];
    const [saved] = await saveEditBatch("video", [picture], vi.fn(), vi.fn().mockResolvedValue(new Map([["country", distant]])));
    expect(posAt(saved!, 4)).toBeNull();
    expect(posAt(saved!, 16)).toEqual({ x: .1, y: .2 });
  });

  it("rejects 34.8% matched in the status bar instead of its original row", () => {
    expect(() => validateSavedTrack(percent, [{ t: 16, x: .1, y: .01, v: true }])).toThrow("34.8%");
  });

  it("accepts text detected in the middle of a long still frame", () => {
    // Screen recorders store a still screen as one frame: it started 2 s before Detect.
    const track: TrackPoint[] = [{ t: 10, x: 0, y: 0, v: false, frame: true }, { t: 14, x: .1, y: .2, v: true, frame: true }, { t: 20, x: 0, y: 0, v: false, frame: true }];
    expect(() => validateSavedTrack(country, track)).not.toThrow();
  });

  it("never holds an earlier sighting across other screens when an edit is pinned", async () => {
    // Seen at 2 s, gone at 3 s (other apps on screen), detection frame at 16 s missed by tracking.
    const track: TrackPoint[] = [{ t: 2, x: .1, y: .5, v: true, frame: true }, { t: 3, x: .1, y: .5, v: false, frame: true }, { t: 15.9, x: .1, y: .5, v: false, frame: true }, { t: 18, x: .1, y: .5, v: false, frame: true }];
    const [saved] = await saveEditBatch("video", [country], vi.fn(), vi.fn().mockResolvedValue(new Map([["country", track]])));
    expect(posAt(saved!, 2.5)).toEqual({ x: .1, y: .5 });
    expect(posAt(saved!, 8)).toBeNull();
    expect(posAt(saved!, 15.7)).toBeNull();
    expect(posAt(saved!, 16)).toEqual({ x: .1, y: .2 });
    expect(posAt(saved!, 17.9)).toEqual({ x: .1, y: .2 });
    expect(posAt(saved!, 18.5)).toBeNull();
  });
});