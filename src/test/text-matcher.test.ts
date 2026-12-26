import { describe, expect, it } from "vitest";
import { compileTextMatcher, type GrayFrame } from "../lib/text-matcher";

const width = 14, height = 8, stride = 80;
const template = Float32Array.from({ length: width * height }, (_, i) => i % 3 === 0 ? 20 : 240);
function frameAt(y: number | null, noise = 0): GrayFrame {
  const frame = { g: new Float32Array(stride * 240).fill(240), w: stride, h: 240 };
  if (y !== null) for (let i = 0; i < template.length; i++) frame.g[(y + Math.floor(i / width)) * stride + 20 + i % width] = (template[i] ?? 0) + noise;
  return frame;
}

describe("Fast whole-video text matching", () => {
  it("finds the exact row after scrolling far outside the local window", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    const match = matcher.find(frameAt(180), { x: 20, y: 30 }, 20, true, 10);
    expect(match).toEqual({ s: 0, x: 20, y: 180 });
  });
  it("hides missing text and finds it again when the screen returns", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    expect(matcher.find(frameAt(null), { x: 20, y: 30 }, 20, true, 10).s).toBeGreaterThan(10);
    expect(matcher.find(frameAt(100), { x: 20, y: 30 }, 20, false, 10)).toEqual({ s: 0, x: 20, y: 100 });
  });
  it("keeps a stationary row with compression noise at its own position", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    expect(matcher.find(frameAt(30, 1), { x: 20, y: 30 }, 20, true, 10)).toEqual({ s: 1, x: 20, y: 30 });
  });
  it("does not reject a valid average match because the first pixels differ", () => {
    const tpl = new Float32Array(100).fill(100);
    const matcher = compileTextMatcher(tpl, 10, 10, 10);
    const pixels = tpl.slice(); pixels.fill(120, 0, 45);
    expect(matcher.score({ g: pixels, w: 10, h: 10 }, 0, 0, 10)).toBe(9);
  });
  it("keeps replacement visible while the original letters fade during a switch", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    const frame = frameAt(30);
    for (let i = 0; i < template.length; i++) frame.g[(30 + Math.floor(i / width)) * stride + 20 + i % width] = 240 + ((template[i] ?? 0) - 240) * .4;
    const match = matcher.find(frame, { x: 20, y: 30 }, 20, true, 10);
    expect(match.s).toBeLessThanOrEqual(10);
    expect(match.x).toBe(20);
    expect(match.y).toBe(30);
  });
  it("does not paint over a blank row after the country tab disappears", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    expect(matcher.find(frameAt(null), { x: 20, y: 30 }, 20, true, 10).s).toBeGreaterThan(10);
  });
  it("keeps Uk on the India row when scrolling and fading move it more than two pixels", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    const frame = frameAt(47);
    for (let i = 0; i < template.length; i++) frame.g[(47 + Math.floor(i / width)) * stride + 20 + i % width] = 240 + ((template[i] ?? 0) - 240) * .4;
    const match = matcher.find(frame, { x: 20, y: 30 }, 20, true, 10);
    expect(match.s).toBeLessThanOrEqual(10);
    expect(match.y).toBe(47);
  });
  it("recovers Usa after a missed moving frame without filling a blank frame", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    const frame = frameAt(54);
    for (let i = 0; i < template.length; i++) frame.g[(54 + Math.floor(i / width)) * stride + 20 + i % width] = 240 + ((template[i] ?? 0) - 240) * .4;
    expect(matcher.find(frameAt(null), { x: 20, y: 30 }, 20, true, 10).s).toBeGreaterThan(10);
    const match = matcher.find(frame, { x: 20, y: 30 }, 20, false, 10);
    expect(match.s).toBeLessThanOrEqual(10);
    expect(match.y).toBe(54);
  });
  it("recovers faded India after a scroll beyond 60 pixels, keeping Uk visible", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    const frame = frameAt(180);
    for (let i = 0; i < template.length; i++) frame.g[(180 + Math.floor(i / width)) * stride + 20 + i % width] = 240 + ((template[i] ?? 0) - 240) * .4;
    const match = matcher.find(frame, { x: 20, y: 30 }, 20, false, 10);
    expect(match.s).toBeLessThanOrEqual(10);
    expect(match.y).toBe(180);
  });
  it("does not put Uk on unrelated inverted letters after the country screen closes", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    const frame = frameAt(180);
    for (let i = 0; i < template.length; i++) frame.g[(180 + Math.floor(i / width)) * stride + 20 + i % width] = 260 - (template[i] ?? 0);
    expect(matcher.find(frame, { x: 20, y: 30 }, 20, false, 10).s).toBeGreaterThan(10);
  });
  it("does not use faded text-shape recovery for a strict picture area", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    const frame = frameAt(30);
    for (let i = 0; i < template.length; i++) frame.g[(30 + Math.floor(i / width)) * stride + 20 + i % width] = 240 + ((template[i] ?? 0) - 240) * .4;
    expect(matcher.find(frame, { x: 20, y: 30 }, 20, true, 10).s).toBeLessThanOrEqual(10);
    expect(matcher.find(frame, { x: 20, y: 30 }, 20, true, 10, true, false).s).toBeGreaterThan(10);
  });
  it("does not put UK on a faint chart line where the country list is gone", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    const frame = frameAt(null);
    for (let i = 0; i < template.length; i++) frame.g[(180 + Math.floor(i / width)) * stride + 20 + i % width] = 240 + ((template[i] ?? 0) - 240) * .28;
    expect(matcher.find(frame, { x: 20, y: 30 }, 20, false, 10).s).toBeGreaterThan(10);
  });
});

describe("Fast-scroll tracking precision", () => {
  const sidewaysFrame = (x: number, y: number) => {
    const frame = frameAt(null);
    for (let i = 0; i < template.length; i++) frame.g[(y + Math.floor(i / width)) * stride + x + i % width] = template[i] ?? 0;
    return frame;
  };
  it("follows a picture 35 pixels sideways without relaxing its pixel threshold", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    expect(matcher.find(sidewaysFrame(55, 30), { x: 20, y: 30 }, 20, true, 4, true, false, { pictureArea: true })).toEqual({ s: 0, x: 55, y: 30 });
  });
  it("recovers a picture in a different column after it disappears", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    expect(matcher.find(frameAt(null), { x: 20, y: 30 }, 20, true, 4, true, false, { pictureArea: true }).s).toBeGreaterThan(4);
    expect(matcher.find(sidewaysFrame(55, 180), { x: 20, y: 30 }, 20, false, 4, true, false, { pictureArea: true })).toEqual({ s: 0, x: 55, y: 180 });
  });
  it("follows text sideways during a screen slide, but does not steal a shifted column when absent", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    // On screen and sliding: 35 px sideways in one frame must be followed.
    expect(matcher.find(sidewaysFrame(55, 30), { x: 20, y: 30 }, 20, true, 4, true, false)).toEqual({ s: 0, x: 55, y: 30 });
    // Absent, then a look-alike appears in another column: not stolen.
    expect(matcher.find(sidewaysFrame(55, 30), { x: 20, y: 30 }, 20, false, 4, true, false).s).toBeGreaterThan(4);
  });
  it("keeps exact motion-predicted scrolling matches at their own position", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    expect(matcher.find(frameAt(150), { x: 20, y: 110 }, 20, true, 10, true, true, { predicted: { x: 20, y: 150 } })).toEqual({ s: 0, x: 20, y: 150 });
  });
  it("shares recovery pixels without confusing different templates in the same frame", () => {
    const frame = frameAt(54);
    const other = Float32Array.from(template, (v, i) => i % 5 === 0 ? 80 : v);
    for (let i = 0; i < template.length; i++) {
      frame.g[(54 + Math.floor(i / width)) * stride + 20 + i % width] = 240 + ((template[i] ?? 0) - 240) * .4;
      frame.g[(180 + Math.floor(i / width)) * stride + 20 + i % width] = 240 + ((other[i] ?? 0) - 240) * .4;
    }
    const a = compileTextMatcher(template, width, height, stride).find(frame, { x: 20, y: 30 }, 20, false, 10);
    const b = compileTextMatcher(other, width, height, stride).find(frame, { x: 20, y: 160 }, 20, false, 10);
    expect(a.s).toBeLessThanOrEqual(10);
    expect(a.y).toBe(54);
    expect(b.s).toBeLessThanOrEqual(10);
    expect(b.y).toBe(180);
  });
  it("follows a fast scroll using the predicted position without searching elsewhere", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    // Row moved 120 px since the last frame: beyond the normal local window.
    expect(matcher.find(frameAt(150), { x: 20, y: 30 }, 20, true, 10, false, false, { localOnly: true }).s).toBeGreaterThan(10);
    expect(matcher.find(frameAt(150), { x: 20, y: 30 }, 20, true, 10, false, false, { localOnly: true, predicted: { x: 20, y: 145 } })).toEqual({ s: 0, x: 20, y: 150 });
  });
  it("stays on its own row when a look-alike neighbouring row matches slightly better", () => {
    const matcher = compileTextMatcher(template, width, height, stride);
    const frame = frameAt(150);
    // Own row, a bit blurred by scrolling (score 4), right where motion predicts it.
    for (let i = 0; i < template.length; i++) frame.g[(100 + Math.floor(i / width)) * stride + 20 + i % width] = (template[i] ?? 0) + 4;
    expect(matcher.find(frame, { x: 20, y: 110 }, 20, true, 10, false, false, { predicted: { x: 20, y: 100 } })).toEqual({ s: 4, x: 20, y: 100 });
  });
  it("reports a half-pixel scroll offset instead of snapping to a whole pixel", () => {
    const w = 10, h = 10, sw = 40;
    const smooth = (y: number) => 120 + 100 * Math.sin(y / 2);
    const tpl = Float32Array.from({ length: w * h }, (_, i) => smooth(Math.floor(i / w)));
    const frame = { g: new Float32Array(sw * 40), w: sw, h: 40 };
    for (let y = 0; y < 40; y++) for (let x = 0; x < sw; x++) frame.g[y * sw + x] = smooth(y - 10.5);
    const matcher = compileTextMatcher(tpl, w, h, sw);
    const r = matcher.refine(frame, 5, 10);
    expect(r.dy).toBeGreaterThan(.2);
    expect(r.dy).toBeLessThanOrEqual(.5);
    expect(Math.abs(r.dx)).toBeLessThan(.05);
  });
});

describe("Screen slide tracking (Branded content status row)", () => {
  // Dark Instagram-like screen, light status text sliding sideways frame by frame.
  const W = 480, H = 160, tw = 40, th = 10;
  const tpl = Float32Array.from({ length: tw * th }, (_, i) => (((i * 2654435761) >>> 28) % 5 < 2 && Math.floor(i / tw) > 1 && Math.floor(i / tw) < 8) ? 235 : 18);
  const slideFrame = (x: number, y = 60) => {
    const frame = { g: new Float32Array(W * H).fill(18), w: W, h: H };
    for (let i = 0; i < tpl.length; i++) {
      const px = x + i % tw, py = y + Math.floor(i / tw);
      if (px >= 0 && px < W) frame.g[py * W + px] = tpl[i] ?? 0;
    }
    return frame;
  };
  it("rides a fast slide frame by frame, including partly off the right edge", () => {
    const matcher = compileTextMatcher(tpl, tw, th, W);
    let prev = { x: 60, y: 60 }, vx = 0;
    // 45 px/frame slide (no velocity on the first jump), ending half off-screen.
    for (const x of [105, 150, 195, 240, 285, 330, 375, 420, 452, 468]) {
      const predicted = { x: Math.round(prev.x + vx / 30), y: 60 };
      const match = matcher.find(slideFrame(x), prev, 60, true, 10, true, true, { predicted });
      expect(match.s).toBeLessThanOrEqual(10);
      expect(match.x).toBe(x);
      expect(match.y).toBe(60);
      vx = (match.x - prev.x) * 30;
      prev = { x: match.x, y: match.y };
    }
  });
  it("rides a slide out to the left edge without exposing the original", () => {
    const matcher = compileTextMatcher(tpl, tw, th, W);
    let prev = { x: 200, y: 60 };
    for (const x of [155, 110, 65, 20, -12, -28]) {
      const match = matcher.find(slideFrame(x), prev, 200, true, 10, true, true, { predicted: { x: prev.x - 45, y: 60 } });
      expect(match.s).toBeLessThanOrEqual(10);
      expect(match.x).toBe(x);
      prev = { x: match.x, y: match.y };
    }
  });
  it("catches the text sliding back in while still partly off-screen", () => {
    const matcher = compileTextMatcher(tpl, tw, th, W);
    const match = matcher.find(slideFrame(462), { x: 60, y: 60 }, 60, false, 10, true, true);
    expect(match.s).toBeLessThanOrEqual(10);
    expect(match.x).toBe(462);
  });
  it("reacquires along the slide motion after a one-frame dropout", () => {
    const matcher = compileTextMatcher(tpl, tw, th, W);
    // Lost at x=200 moving right; next frame it is at 290, far from the column.
    const match = matcher.find(slideFrame(290), { x: 200, y: 60 }, 60, false, 10, true, true, { predicted: { x: 245, y: 60 } });
    expect(match.s).toBeLessThanOrEqual(10);
    expect(match.x).toBe(290);
  });
});
