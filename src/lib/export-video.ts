import { drawEdits, hasVisibleEdits, type Edit } from "./text-edit";

type ExportResult = { blob: Blob; extension: "mp4" | "webm" };
const playbackAudio = new WeakMap<HTMLVideoElement, { audio: AudioContext; source: MediaElementAudioSourceNode }>();

/**
 * The converter renumbers frames so the output starts at zero, while saved tracks use the
 * recording's own frame times. Recordings whose picture starts later than zero would
 * otherwise show every replacement late by that amount (stale text after screen changes).
 */
export function sourceTimeOffset(firstSourceTime: number, firstProcessedTime: number) {
  const offset = Math.max(0, firstSourceTime) - firstProcessedTime;
  return Number.isFinite(offset) ? offset : 0;
}

/** Decode and encode sequential frames without waiting for real-time playback. */
async function fastExport(file: File, edits: Edit[], progress: (p: number) => void, signal?: AbortSignal,
  hardwareAcceleration: "prefer-hardware" | "no-preference" = "prefer-hardware"): Promise<ExportResult> {
  const { Input, BlobSource, ALL_FORMATS, Output, Mp4OutputFormat, BufferTarget, Conversion, Quality } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  try {
    const canvas = document.createElement("canvas");
    const clean = document.createElement("canvas");
    // Only the clean copy is read back (erase patches); keeping the output
    // canvas GPU-backed makes the full-frame copy + encode read much faster.
    const ctx = canvas.getContext("2d");
    const source = clean.getContext("2d", { willReadFrequently: true });
    if (!ctx || !source) throw new Error("The video could not be created.");
    const firstSourceTime = await (await input.getPrimaryVideoTrack())?.getFirstTimestamp() ?? 0;
    let offset: number | undefined;
    const conversion = await Conversion.init({
      input, output,
      video: {
        codec: "avc", forceTranscode: true, hardwareAcceleration,
        // Very-high quality with a sane bitrate cap (~11.6 Mbps at 1080p):
        // quantizer-16 mode can balloon bitrate/encode time on noisy screens
        // without visibly crisper text.
        quality: new Quality({ quality: "very-high", preferBitrate: true }),
        process: (sample) => {
          if (canvas.width !== sample.displayWidth || canvas.height !== sample.displayHeight) {
            canvas.width = sample.displayWidth; canvas.height = sample.displayHeight;
            clean.width = canvas.width; clean.height = canvas.height;
          }
          offset ??= sourceTimeOffset(firstSourceTime, sample.timestamp);
          const t = sample.timestamp + offset;
          if (!hasVisibleEdits(edits, t)) {
            // Nothing to replace on this frame: one draw, no clean copy, no edit work.
            sample.draw(ctx, 0, 0);
            return canvas;
          }
          sample.draw(source, 0, 0); ctx.drawImage(clean, 0, 0);
          drawEdits(ctx, source, canvas.width, canvas.height, edits, t);
          return canvas;
        },
      },
    });
    // Never silently return an audio-only video or discard the recording's sound.
    // Extra secondary tracks may be skipped; the main picture and sound never are.
    if (!conversion.isValid || conversion.discardedTracks.some((d) => d.track.isVideoTrack() || !d.reason.startsWith("max_track_count"))) {
      await output.cancel();
      throw new Error("Fast export is not available in this browser.");
    }
    conversion.onProgress = progress;
    if (signal?.aborted) { await conversion.cancel(); throw new DOMException("Export canceled", "AbortError"); }
    const onAbort = () => { void conversion.cancel(); };
    signal?.addEventListener("abort", onAbort, { once: true });
    try { await conversion.execute(); }
    catch (error) {
      if (signal?.aborted) throw new DOMException("Export canceled", "AbortError");
      throw error;
    } finally { signal?.removeEventListener("abort", onAbort); }
    const buffer = output.target.buffer;
    if (!buffer) throw new Error("The video was not fully rendered.");
    return { blob: new Blob([buffer], { type: "video/mp4" }), extension: "mp4" };
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  } finally { input.dispose(); }
}

/** Compatibility path for browsers without working frame encoders; preserve audio. */
async function playbackExport(file: File, edits: Edit[], progress: (p: number) => void, preview: HTMLVideoElement | undefined, sound: { audio: AudioContext; source: MediaElementAudioSourceNode }, signal?: AbortSignal): Promise<ExportResult> {
  const url = preview ? null : URL.createObjectURL(file);
  const video = preview ?? sound.source.mediaElement;
  if (!(video instanceof HTMLVideoElement)) throw new Error("The recording could not be read.");
  const restoreTime = video.currentTime, restoreMuted = video.muted;
  video.playsInline = true; video.preload = "auto";
  const { audio, source } = sound;
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let frame = 0;
  let decodedCallback: number | undefined;
  try {
    await audio.resume();
    source.disconnect();
    if (video.readyState < 2) await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { cleanup(); reject(new Error("Reading the video is taking too long. Try again.")); }, 15000);
      const cleanup = () => { clearTimeout(timer); video.onloadeddata = video.onerror = null; };
      video.onloadeddata = () => { cleanup(); resolve(); };
      video.onerror = () => { cleanup(); reject(new Error("The video could not be opened. Use an MP4 H.264 recording.")); };
      if (url) { video.muted = true; video.src = url; video.load(); }
    });
    await new Promise<void>((resolve, reject) => {
      if (video.currentTime === 0) { resolve(); return; }
      const timer = setTimeout(() => { video.removeEventListener("seeked", done); reject(new Error("The video could not be rewound. Try again.")); }, 15000);
      const done = () => { clearTimeout(timer); resolve(); };
      video.addEventListener("seeked", done, { once: true }); video.currentTime = 0;
    });
    video.muted = false;
    const canvas = document.createElement("canvas");
    const clean = document.createElement("canvas");
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    clean.width = canvas.width; clean.height = canvas.height;
    const ctx = canvas.getContext("2d");
    const cleanCtx = clean.getContext("2d", { willReadFrequently: true });
    if (!ctx || !cleanCtx) throw new Error("The video could not be created.");
    stream = canvas.captureStream(30);
    const destination = audio.createMediaStreamDestination();
    source.connect(destination);
    destination.stream.getAudioTracks().forEach((track) => stream?.addTrack(track));
    const mime = ["video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((value) => MediaRecorder.isTypeSupported(value));
    if (!mime) throw new Error("Export is not supported in this browser. Open in Chrome.");
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
    const rec = recorder;
    const chunks: Blob[] = [];
    rec.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    const paint = (time = video.currentTime) => {
      if (!hasVisibleEdits(edits, time)) { ctx.drawImage(video, 0, 0); }
      else {
        cleanCtx.drawImage(video, 0, 0); ctx.drawImage(clean, 0, 0);
        drawEdits(ctx, cleanCtx, canvas.width, canvas.height, edits, time);
      }
      progress(time / video.duration);
    };
    paint();
    await new Promise<void>((resolve, reject) => {
      rec.onstop = () => resolve();
      rec.onerror = () => reject(new Error("The video could not be exported. Try again."));
      video.onerror = () => reject(new Error("Video reading stopped. Try again."));
      video.onended = () => { paint(); rec.stop(); };
      const tick = () => { if (video.ended) return; paint(); frame = requestAnimationFrame(tick); };
      const decoded = (_now: number, metadata: VideoFrameCallbackMetadata) => {
        if (video.ended) return;
        paint(metadata.mediaTime);
        decodedCallback = video.requestVideoFrameCallback(decoded);
      };
      const onAbort = () => { video.pause(); if (rec.state !== "inactive") rec.stop(); };
      if (signal?.aborted) { reject(new DOMException("Export canceled", "AbortError")); return; }
      signal?.addEventListener("abort", onAbort, { once: true });
      rec.start(1000);
      if (typeof video.requestVideoFrameCallback === "function") {
        decodedCallback = video.requestVideoFrameCallback(decoded);
        void video.play().catch(reject);
      } else void video.play().then(tick).catch(reject);
    });
    if (signal?.aborted) throw new DOMException("Export canceled", "AbortError");
    const raw = new Blob(chunks, { type: mime });
    if (raw.size === 0) throw new Error("The video was not fully rendered. Try again.");
    const header = new Uint8Array(await raw.slice(0, 12).arrayBuffer());
    const mp4 = String.fromCharCode(...header.slice(4, 8)) === "ftyp";
    return { blob: new Blob([raw], { type: mp4 ? "video/mp4" : "video/webm" }), extension: mp4 ? "mp4" : "webm" };
  } finally {
    cancelAnimationFrame(frame);
    if (decodedCallback !== undefined) video.cancelVideoFrameCallback(decodedCallback);
    video.pause(); video.muted = restoreMuted;
    video.onended = video.onerror = null;
    source.disconnect();
    if (preview) video.currentTime = restoreTime;
    else { video.removeAttribute("src"); video.load(); }
    if (recorder && recorder.state !== "inactive") recorder.stop();
    stream?.getTracks().forEach((track) => track.stop());
    if (preview) { source.connect(audio.destination); await audio.resume(); }
    else await audio.close();
    if (url) URL.revokeObjectURL(url);
  }
}

export async function exportEditedVideo(
  file: File, edits: Edit[], progress: (p: number) => void,
  mode: (mode: "fast" | "compatible") => void,
  preview?: HTMLVideoElement,
  signal?: AbortSignal,
): Promise<ExportResult> {
  // Resume from the actual click, not after the async codec attempt. Reuse the
  // already decoded preview on mobile instead of opening a second HEVC decoder.
  const video = preview ?? document.createElement("video");
  let sound = playbackAudio.get(video);
  if (!sound || sound.audio.state === "closed") {
    const audio = new AudioContext();
    sound = { audio, source: audio.createMediaElementSource(video) };
    playbackAudio.set(video, sound);
  }
  const resume = sound.audio.resume().catch(() => {});
  if (typeof VideoEncoder !== "undefined" && typeof VideoDecoder !== "undefined") {
    mode("fast");
    // Hardware encode first; if that encoder path fails, retry the fast
    // pipeline without the preference before falling back to real-time playback.
    for (const hardware of ["prefer-hardware", "no-preference"] as const) {
      try {
        const result = await fastExport(file, edits, progress, signal, hardware);
        await resume;
        if (preview) { sound.source.connect(sound.audio.destination); } else await sound.audio.close();
        return result;
      } catch (error) {
        if (signal?.aborted) throw error;
        progress(0);
      }
    }
  }
  mode("compatible");
  await resume;
  const result = await playbackExport(file, edits, progress, preview, sound, signal);
  return result.extension === "mp4" ? result : toMp4(result);
}

/** WebM plays poorly on iPhones and in many gallery/social apps; deliver MP4 whenever possible. */
async function toMp4(result: ExportResult): Promise<ExportResult> {
  if (typeof VideoEncoder === "undefined") return result;
  try {
    const { Input, BlobSource, ALL_FORMATS, Output, Mp4OutputFormat, BufferTarget, Conversion } = await import("mediabunny");
    const input = new Input({ source: new BlobSource(result.blob), formats: ALL_FORMATS });
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
    try {
      const conversion = await Conversion.init({ input, output, video: { codec: "avc" }, audio: { codec: "aac" } });
      if (!conversion.isValid || conversion.discardedTracks.length > 0) { await output.cancel(); return result; }
      await conversion.execute();
      const buffer = output.target.buffer;
      return buffer ? { blob: new Blob([buffer], { type: "video/mp4" }), extension: "mp4" } : result;
    } finally { input.dispose(); }
  } catch { return result; }
}