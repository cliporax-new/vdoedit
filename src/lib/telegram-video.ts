import { analyzeBox, drawEdits, type Edit } from "./text-edit";
import type { TextBox } from "./detect-text.functions";

export async function loadTelegramVideo(src: string, signal: AbortSignal) {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous"; video.preload = "auto"; video.playsInline = true; video.muted = true;
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve(); video.onerror = () => reject(new Error("This video could not be opened in the browser; send an MP4 H.264 recording."));
    signal.addEventListener("abort", () => { video.removeAttribute("src"); video.load(); reject(new Error("The job was stopped.")); }, { once: true });
    video.src = src;
  });
  if (!Number.isFinite(video.duration) || video.duration > 60 || video.videoWidth * video.videoHeight > 1920 * 1080) throw new Error("Keep videos up to 60 seconds and 1080p.");
  return video;
}

async function seek(video: HTMLVideoElement, time: number) {
  if (Math.abs(video.currentTime - time) < .001 && video.readyState >= 2) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Reading the video is taking too long; try again.")), 15000);
    video.addEventListener("seeked", () => { clearTimeout(timer); resolve(); }, { once: true }); video.currentTime = time;
  });
}

export async function scanTelegramVideo(video: HTMLVideoElement, detect: (image: string) => Promise<{ boxes: TextBox[]; error?: string }>, signal: AbortSignal, progress: (p: number) => void) {
  const canvas = document.createElement("canvas"), small = document.createElement("canvas");
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  small.width = 480; small.height = Math.round(video.videoHeight * 480 / video.videoWidth);
  const sx = small.getContext("2d", { willReadFrequently: true });
  if (!ctx || !sx) throw new Error("The video could not be read.");
  const entries: Edit[] = [], contexts: { id: string; pixels: Uint8ClampedArray; w: number; h: number }[] = [];
  let previous: Uint8ClampedArray | null = null;
  const count = Math.ceil(video.duration);
  for (let i = 0; i <= count; i++) {
    if (signal.aborted) throw new Error("The job was stopped.");
    const t = Math.min(video.duration - .05, i);
    await seek(video, Math.max(0, t)); ctx.drawImage(video, 0, 0); sx.drawImage(video, 0, 0, small.width, small.height);
    const pixels = sx.getImageData(0, 0, small.width, small.height).data;
    let diff = previous ? 0 : 100;
    if (previous) { for (let k = 0; k < pixels.length; k += 16) diff += Math.abs((pixels[k] ?? 0) - (previous[k] ?? 0)); diff /= pixels.length / 16; }
    if (diff >= 2.5) {
      previous = pixels;
      const image = document.createElement("canvas"); image.width = Math.min(1600, canvas.width); image.height = Math.round(canvas.height * image.width / canvas.width);
      const ix = image.getContext("2d"); if (!ix) throw new Error("The video could not be read."); ix.drawImage(canvas, 0, 0, image.width, image.height);
      const result = await detect(image.toDataURL("image/jpeg", .85));
      if (result.error) throw new Error(result.error);
      for (const box of result.boxes) {
        if (!box.text.trim() || box.text.length > 500 || box.w <= 0 || box.h <= 0 || box.x < 0 || box.y < 0 || box.x + box.w > 1.01 || box.y + box.h > 1.01) continue;
        const refined = analyzeBox(ctx, canvas.width, canvas.height, box);
        const context = { x: Math.max(0, box.x - .06), y: Math.max(0, box.y - box.h), w: 0, h: 0 };
        context.w = Math.min(1 - context.x, box.x + box.w + .06 - context.x); context.h = Math.min(1 - context.y, box.y + box.h * 2 - context.y);
        const x = Math.round(context.x * small.width), y = Math.round(context.y * small.height);
        const w = Math.max(1, Math.min(small.width - x, Math.round(context.w * small.width))), h = Math.max(1, Math.min(small.height - y, Math.round(context.h * small.height)));
        const patch = sx.getImageData(x, y, w, h).data;
        const same = contexts.some(c => {
          const e = entries.find(v => v.id === c.id);
          if (!e || e.original !== box.text || Math.abs(e.x - refined.x) > .015 || c.w !== w || c.h !== h) return false;
          let d = 0; for (let k = 0; k < patch.length; k += 4) d += Math.abs((patch[k] ?? 0) - (c.pixels[k] ?? 0));
          return d / (patch.length / 4) < 10;
        });
        if (same) continue;
        if (entries.length >= 300) throw new Error("Too much text found; send the video in smaller parts.");
        const id = `T${String(entries.length + 1).padStart(4, "0")}`;
        entries.push({ id, original: box.text, replacement: box.text, ...refined, context, start: 0, end: video.duration, t0: t, enabled: false });
        contexts.push({ id, pixels: patch, w, h });
      }
    }
    progress((i + 1) / (count + 1));
  }
  return entries;
}

export async function renderTelegramVideo(video: HTMLVideoElement, edits: Edit[], signal: AbortSignal, audio: AudioContext, progress: (p: number) => void) {
  await seek(video, 0);
  const canvas = document.createElement("canvas"), clean = document.createElement("canvas");
  canvas.width = clean.width = video.videoWidth; canvas.height = clean.height = video.videoHeight;
  const ctx = canvas.getContext("2d"), src = clean.getContext("2d", { willReadFrequently: true });
  if (!ctx || !src) throw new Error("The video could not be created.");
  const stream = canvas.captureStream(30), sound = audio.createMediaElementSource(video), destination = audio.createMediaStreamDestination();
  sound.connect(destination); destination.stream.getAudioTracks().forEach(track => stream.addTrack(track));
  const mime = ["video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find(value => MediaRecorder.isTypeSupported(value));
  if (!mime) throw new Error("Video rendering is not supported in this browser. Open in Chrome.");
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
  const stopped = new Promise<void>(resolve => { recorder.onstop = () => resolve(); });
  let timer = 0;
  // Paint each presented frame with its own media time so edits never lag a frame behind.
  const paint = (time = video.currentTime) => { src.drawImage(video, 0, 0); ctx.drawImage(clean, 0, 0); drawEdits(ctx, src, canvas.width, canvas.height, edits, time); progress(time / video.duration); };
  try {
    await audio.resume(); video.muted = false; paint(); recorder.start(1000);
    await new Promise<void>((resolve, reject) => {
      const abort = () => { video.pause(); reject(new Error("The job was stopped.")); };
      signal.addEventListener("abort", abort, { once: true });
      video.onended = () => { signal.removeEventListener("abort", abort); resolve(); };
      const tick = () => { if (signal.aborted || video.ended) return; paint(); timer = window.setTimeout(tick, 1000 / 30); };
      const onFrame = (_now: number, meta: VideoFrameCallbackMetadata) => { if (signal.aborted || video.ended) return; paint(meta.mediaTime); video.requestVideoFrameCallback(onFrame); };
      if (typeof video.requestVideoFrameCallback === "function") { video.requestVideoFrameCallback(onFrame); void video.play().catch(reject); }
      else void video.play().then(tick).catch(reject);
    });
    recorder.stop(); await stopped;
    const raw = new Blob(chunks, { type: mime });
    const header = new Uint8Array(await raw.slice(0, 12).arrayBuffer());
    const mp4 = String.fromCharCode(...header.slice(4, 8)) === "ftyp";
    const blob = new Blob([raw], { type: mp4 ? "video/mp4" : "video/webm" });
    if (blob.size > 50 * 1024 * 1024) throw new Error("The edited video is over 50 MB; send a smaller video.");
    return { blob, extension: mp4 ? "mp4" as const : "webm" as const };
  } finally {
    clearTimeout(timer); video.pause(); sound.disconnect(); stream.getTracks().forEach(track => track.stop());
    if (recorder.state !== "inactive") recorder.stop();
  }
}