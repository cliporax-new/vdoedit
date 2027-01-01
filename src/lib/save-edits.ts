import { trackEdits, type Edit, type TrackPoint } from "./text-edit";

export function editSignature(edits: Edit[]) {
  return JSON.stringify(edits.filter((e) => e.enabled).map(({ track: _track, trackKey: _key, ...edit }) => edit));
}

export function trackingSignature(e: Edit) {
  // Picture tracks use strict area matching; position/zoom changes deliberately reuse them.
  return JSON.stringify([e.image ? 8 : e.graph ? 9 : 5, e.x, e.y, e.w, e.h, e.start, e.end, e.t0, e.context]);
}

// Graph boxes are large and legitimately slide partly off-frame; partial
// overlap still counts as visible for them (text keeps the strict rule).
const inFrame = (e: Edit, p: TrackPoint) => p.v && Number.isFinite(p.x) && Number.isFinite(p.y)
  && (e.graph
    ? p.x < 1 && p.y < 1 && p.x + e.w > 0 && p.y + e.h > 0
    : p.x >= 0 && p.y >= 0 && p.x + e.w <= 1.01 && p.y + e.h <= 1.01);
const atDetectedSpot = (e: Edit, p: TrackPoint) => Math.abs(p.x - e.x) <= .015 && Math.abs(p.y - e.y) <= .015;

export function validateSavedTrack(e: Edit, track: TrackPoint[] | undefined) {
  const visible = track?.filter((p) => inFrame(e, p)) ?? [];
  const anchor = e.t0 ?? e.start;
  // Screen recorders store a still screen as one long frame: the frame shown at the
  // detection time may have started seconds earlier, so check the frame held then.
  const held = track?.[0]?.frame ? track.filter((p) => p.t <= anchor + .002).at(-1) : undefined;
  const anchored = (!!held && inFrame(e, held) && atDetectedSpot(e, held))
    || visible.some((p) => Math.abs(p.t - anchor) <= .15 && atDetectedSpot(e, p));
  if (!visible.length || !anchored) throw new Error(`Could not find the right spot for “${e.original}”. Go to the time where that text appears, detect text again and Save.`);
}

/** Never fail Save: if tracking missed the detected spot, pin the edit there around its detection time. */
export function ensureAnchoredTrack(e: Edit, track: TrackPoint[] | undefined): TrackPoint[] {
  try { validateSavedTrack(e, track); if (track) return track; } catch { /* repair below */ }
  const anchor = e.t0 ?? e.start;
  const pts = (track ?? []).filter((p) => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
  // The pin starts at the frame that was on screen at detection, never on an earlier
  // picture, and lasts while that picture is held (or half a second when frames follow).
  const held = pts.filter((p) => p.t <= anchor + .002).at(-1)?.t;
  const next = pts.find((p) => p.t > anchor + .002)?.t;
  const decodedPicture = !!e.image && !!pts[0]?.frame;
  const from = e.image ? Math.max(0, decodedPicture ? held ?? anchor : anchor) : Math.max(0, anchor - .5, held ?? 0);
  const to = next !== undefined ? decodedPicture ? next : Math.max(next, anchor + .5) : pts[0]?.frame ? e.end : anchor + (e.image ? 1 / 60 : .5 + 1 / 60);
  // Everything outside the pin keeps its own tracked state. Hidden points must stay:
  // dropping them would hold the last sighting across every other screen.
  // A picture whose own detection frame was not found keeps no distant matches at all —
  // that strictness is exactly why picture edits only showed on one frame.
  // Graph edits deliberately take the text path here: their tracked points stay
  // visible across the whole video, never pinned to the detection frame.
  const kept: TrackPoint[] = pts.filter((p) => p.t < from || p.t >= to).map((p) => ({ ...p, v: !e.image && inFrame(e, p), frame: true }));
  const pin: TrackPoint[] = [{ t: from, x: e.x, y: e.y, v: true, frame: true }];
  if (Number.isFinite(to) && !kept.some((p) => p.t === to)) {
    // Resume the track's own state at the end of the pin; hidden when it has none.
    const resume = pts.filter((p) => p.t <= to).at(-1);
    pin.push(resume && resume.t > anchor + .002 && !e.image && inFrame(e, resume) ? { ...resume, t: to, frame: true } : { t: to, x: e.x, y: e.y, v: false, frame: true });
  }
  return [...kept, ...pin].sort((a, b) => a.t - b.t);
}

/** Commit every enabled edit through one shared video scan, never per keystroke. */
export async function saveEditBatch(
  src: string,
  edits: Edit[],
  onProgress: (p: number) => void,
  scan: (src: string, edits: Edit[], fps: number, onProgress: (p: number) => void) => Promise<Map<string, TrackPoint[]>> = trackEdits,
) {
  const enabled = edits.filter((e) => e.enabled);
  if (enabled.length === 0) return edits;
  const pending = enabled.filter((e) => !e.track?.length || e.trackKey !== trackingSignature(e));
  if (pending.length === 0) { onProgress(1); return edits; }
  let tracks = new Map<string, TrackPoint[]>();
  try { tracks = await scan(src, pending, 60, onProgress); } catch (err) { console.warn("Tracking failed; pinning edits at detected spots", err); }
  onProgress(1);
  const ids = new Set(pending.map((e) => e.id));
  return edits.map((e) => ids.has(e.id) ? { ...e, track: ensureAnchoredTrack(e, tracks.get(e.id)), trackKey: trackingSignature(e) } : e);
}