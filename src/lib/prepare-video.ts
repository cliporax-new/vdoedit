/**
 * Makes any recording editable in this browser. Files the browser can already
 * play and decode frame-by-frame are used untouched. Everything else (HEVC on
 * browsers without an HEVC decoder, MKV, AVI, 3GP, FLV, WMV, TS…) is converted
 * once, locally, to MP4 H.264 + AAC — the format every browser and phone can
 * edit, export and play.
 */
export type PrepareStage = "check" | "convert" | "convert-slow";

const FFMPEG_CORE = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm";

/** Does the <video> element decode a real frame of this file? */
export const browserPlays = (url: string, timeout = 8000) =>
  new Promise<boolean>((resolve) => {
    const v = document.createElement("video");
    v.muted = true; v.preload = "auto"; v.playsInline = true;
    const done = (ok: boolean) => { clearTimeout(timer); v.onloadeddata = v.onerror = null; v.removeAttribute("src"); v.load(); resolve(ok); };
    const timer = setTimeout(() => done(false), timeout);
    v.onloadeddata = () => done(v.videoWidth > 0 && v.videoHeight > 0);
    v.onerror = () => done(false);
    v.src = url;
  });

/** Can WebCodecs decode the file's video (and audio, if any) for fast export? */
async function framesDecodable(file: File) {
  if (typeof VideoDecoder === "undefined" || typeof VideoEncoder === "undefined") return null;
  const { Input, BlobSource, ALL_FORMATS } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video || !(await video.canDecode())) return false;
    const audio = await input.getPrimaryAudioTrack();
    return !audio || (await audio.canDecode());
  } catch { return false; } finally { input.dispose(); }
}

export const UNREADABLE_FILE = "Your browser could not read this file, so no charge was made. Choose the video again from your device. If it is in Google Drive or another cloud folder, or was renamed or still recording, download or finish it first.";

/** A picked file can go stale (renamed, moved, cloud-only, still being written): fail early with a clear next step. */
export async function assertReadable(file: Blob) {
  try {
    if (file.size === 0) throw new Error("empty");
    await file.slice(0, Math.min(file.size, 65536)).arrayBuffer();
    await file.slice(Math.max(0, file.size - 65536)).arrayBuffer();
  } catch { throw new Error(UNREADABLE_FILE); }
}

const mp4Name = (name: string) => `${name.replace(/\.[^./]+$/, "") || "video"}.mp4`;

async function convertWithMediabunny(file: File, progress: (p: number) => void) {
  const { Input, BlobSource, ALL_FORMATS, Output, Mp4OutputFormat, BufferTarget, Conversion } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  try {
    const conversion = await Conversion.init({ input, output, video: { codec: "avc", forceTranscode: true }, audio: { codec: "aac" } });
    if (!conversion.isValid || conversion.discardedTracks.some((d) => d.track.isVideoTrack() || !d.reason.startsWith("max_track_count"))) {
      await output.cancel(); throw new Error("unsupported");
    }
    conversion.onProgress = progress;
    await conversion.execute();
    const buffer = output.target.buffer;
    if (!buffer) throw new Error("empty");
    return new File([buffer], mp4Name(file.name), { type: "video/mp4" });
  } finally { input.dispose(); }
}

/** Universal fallback: ffmpeg compiled to WebAssembly, loaded only when needed. */
async function convertWithFfmpeg(file: File, progress: (p: number) => void) {
  const [{ FFmpeg }, { toBlobURL }] = await Promise.all([import("@ffmpeg/ffmpeg"), import("@ffmpeg/util")]);
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await file.arrayBuffer()); }
  catch { throw new Error("This recording is too large to convert in this browser, so no charge was made. Convert it to MP4 (H.264) first or try on a computer with Chrome."); }
  const ffmpeg = new FFmpeg();
  ffmpeg.on("progress", ({ progress: p }) => { if (p >= 0 && p <= 1) progress(p); });
  try {
    await ffmpeg.load({
      coreURL: await toBlobURL(`${FFMPEG_CORE}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(`${FFMPEG_CORE}/ffmpeg-core.wasm`, "application/wasm"),
    });
    await ffmpeg.writeFile("input", bytes);
    const code = await ffmpeg.exec([
      "-i", "input", "-map", "0:v:0", "-map", "0:a:0?",
      "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "17", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "output.mp4",
    ]);
    if (code !== 0) throw new Error("This video format could not be converted.");
    const data = await ffmpeg.readFile("output.mp4");
    if (typeof data === "string" || data.length === 0) throw new Error("This video format could not be converted.");
    return new File([data.slice().buffer as ArrayBuffer], mp4Name(file.name), { type: "video/mp4" });
  } finally { ffmpeg.terminate(); }
}

export async function prepareVideo(file: File, onStage: (stage: PrepareStage, progress: number) => void): Promise<File> {
  onStage("check", 0);
  await assertReadable(file);
  const url = URL.createObjectURL(file);
  let plays = false;
  try { plays = await browserPlays(url); } finally { URL.revokeObjectURL(url); }
  const decodable = await framesDecodable(file);
  // Playable and either frame-decodable or no WebCodecs at all (playback export handles it).
  if (plays && decodable !== false) return file;
  if (decodable) {
    onStage("convert", 0);
    try {
      const converted = await convertWithMediabunny(file, (p) => onStage("convert", p));
      const check = URL.createObjectURL(converted);
      try { if (await browserPlays(check)) return converted; } finally { URL.revokeObjectURL(check); }
    } catch { /* fall through to ffmpeg */ }
  }
  onStage("convert-slow", 0);
  const converted = await convertWithFfmpeg(file, (p) => onStage("convert-slow", p));
  const check = URL.createObjectURL(converted);
  try { if (!(await browserPlays(check, 15000))) throw new Error("This video could not be opened after conversion."); }
  finally { URL.revokeObjectURL(check); }
  return converted;
}
