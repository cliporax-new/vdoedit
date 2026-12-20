/** Decode monotonically sampled frames once, instead of seeking into keyframes repeatedly. */
/** Pass a time list to sample it, or a { start, end } range to decode every real frame in it. */
export async function openTrackingFrames(src: string, times: number[] | { start: number; end: number }, width: number) {
  if (typeof VideoDecoder === "undefined") return null;
  const { Input, BlobSource, ALL_FORMATS, VideoSampleSink } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(await (await fetch(src)).blob()), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !await track.canDecode()) { input.dispose(); return null; }
    const sink = new VideoSampleSink(track);
    // Every decoded frame: fast scrolls with variable frame rates never skip a frame.
    const iterator = Array.isArray(times) ? sink.samplesAtTimestamps(times) : sink.samples(times.start, times.end);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) { input.dispose(); return null; }
    return {
      async next() {
        const item = await iterator.next();
        const sample = item.value;
        if (!sample) return null;
        try {
          const height = Math.round(sample.displayHeight * width / sample.displayWidth);
          if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
          sample.draw(ctx, 0, 0, width, height);
          const pixels = ctx.getImageData(0, 0, width, height).data;
          const g = new Float32Array(width * height);
          for (let i = 0; i < g.length; i++) g[i] = .299 * (pixels[i * 4] ?? 0) + .587 * (pixels[i * 4 + 1] ?? 0) + .114 * (pixels[i * 4 + 2] ?? 0);
          return { g, w: width, h: height, t: sample.timestamp };
        } finally { sample.close(); }
      },
      async close() { try { await iterator.return(); } finally { input.dispose(); } },
    };
  } catch (error) { input.dispose(); throw error; }
}