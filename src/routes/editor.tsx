import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Upload, ScanText, Download, Trash2, Loader2, Save, Bold, Hand, Check, RotateCcw, Film, SlidersHorizontal, MonitorPlay, MapPin, HelpCircle, Wallet, ImagePlus, X, MousePointerClick } from "lucide-react";
import { detectText } from "@/lib/detect-text.functions";
import { drawEdits, analyzeBox, detectBar, parsePercent, loadEditImage, editImages, sortEditsReadingOrder, sortReadingOrder, sanitizeBoxes, dedupeBoxes, type Edit } from "@/lib/text-edit";
import { AreaSelector } from "@/components/area-selector";
import { editSignature, saveEditBatch, trackingSignature } from "@/lib/save-edits";
import { Button } from "@/components/ui/button";
import { exportEditedVideo } from "@/lib/export-video";
import { SiteHeader } from "@/components/site-header";
import { APP_NAME } from "@/lib/brand";
import { deliverVideo } from "@/lib/download-file";
import { prepareVideo, type PrepareStage } from "@/lib/prepare-video";
import { VideoPreviewControls } from "@/components/video-preview-controls";
import { BarAdjustmentControls } from "@/components/bar-adjustment-controls";
import { BarDirectEditor } from "@/components/bar-direct-editor";
import { DEFAULT_BAR_ADJUSTMENTS } from "@/lib/bar-adjustments";
import { useSession } from "@/hooks/use-session";
import { chargeVideo, useWallet } from "@/lib/wallet";
import { startTopup } from "@/lib/oxapay.functions";
import { AuthGate } from "@/components/auth-gate";
import { EditorWorkflow } from "@/components/editor-workflow";
import { Link } from "@tanstack/react-router";
import { preparePaidUpload } from "@/lib/paid-upload";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter } from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { EditSearch } from "@/components/edit-search";
import { PictureAdjustmentControls } from "@/components/picture-adjustment-controls";
import { DEFAULT_PICTURE_ADJUSTMENTS } from "@/lib/picture-adjustments";
import { PictureAreaSize } from "@/components/picture-area-size";
import { InlineEditPanel, InlineTextOverlay } from "@/components/inline-text-editor";

export const Route = createFileRoute("/editor")({
  head: () => ({
    meta: [
      { title: `${APP_NAME} — Screen recording text editor` },
      { name: "description", content: "Upload a screen recording, let AI detect the text, type replacements and download the edited video." },
      { property: "og:title", content: `${APP_NAME} — Screen recording text editor` },
      { property: "og:description", content: "Detect text in a video, replace it in place and download the result." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

/** A video element only has a drawable frame once its size is known and a frame is decoded. */
const waitVideoReady = (v: HTMLVideoElement) =>
  new Promise<void>((resolve, reject) => {
    if (v.videoWidth > 0 && v.readyState >= 2) return resolve();
    const timer = setTimeout(() => { cleanup(); reject(new Error("This video could not be opened. Convert the HEVC/H.265 recording to MP4 (H.264) and try again.")); }, 15000);
    const check = () => { if (v.videoWidth > 0 && v.readyState >= 2) { cleanup(); resolve(); } };
    const fail = () => { cleanup(); reject(new Error("The video could not be read.")); };
    const cleanup = () => {
      clearTimeout(timer);
      v.removeEventListener("loadeddata", check);
      v.removeEventListener("loadedmetadata", check);
      v.removeEventListener("error", fail);
    };
    v.addEventListener("loadeddata", check);
    v.addEventListener("loadedmetadata", check);
    v.addEventListener("error", fail);
  });

const seekTo = (v: HTMLVideoElement, t: number) =>
  new Promise<void>((resolve) => {
    if (Math.abs(v.currentTime - t) < 0.001) return resolve();
    v.addEventListener("seeked", () => resolve(), { once: true });
    v.currentTime = t;
  });

function Index() {
  const detect = useServerFn(detectText);
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const fileRef = useRef<File | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<string | null>(null);
  const [videoInfo, setVideoInfo] = useState("");
  const [exportMode, setExportMode] = useState<"fast" | "compatible">("fast");
  const [edits, setEdits] = useState<Edit[]>([]);
  const [searchSelection, setSearchSelection] = useState<string | null>(null);
  const [directBars, setDirectBars] = useState(false);
  const [tapEdit, setTapEdit] = useState(true);
  const [selectedInline, setSelectedInline] = useState<string | null>(null);
  const [selectedBar, setSelectedBar] = useState<string | null>(null);
  const [areaMode, setAreaMode] = useState(false);
  const [selectedArea, setSelectedArea] = useState<{ box: { x: number; y: number; w: number; h: number }; t: number } | null>(null);
  const [sourceSize, setSourceSize] = useState({ width: 0, height: 0 });
  const imageInputRef = useRef<HTMLInputElement>(null);
  const pendingArea = useRef<{ box?: { x: number; y: number; w: number; h: number }; t?: number; replaceId?: string } | null>(null);
  const previewRef = useRef<HTMLElement>(null);
  const [busy, setBusy] = useState<"" | "detect" | "export" | "track" | "prepare">("");
  const [prepareStage, setPrepareStage] = useState<PrepareStage>("check");
  const [progress, setProgress] = useState(0);
  const [err, setErr] = useState("");
  const { session, loading: sessionLoading } = useSession();
  const wallet = useWallet(session?.user.id);
  const topup = useServerFn(startTopup);
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState("");
  const payOneDollar = async () => {
    if (payBusy) return;
    setPayBusy(true); setPayError("");
    try {
      const { url } = await topup({ data: { amountCents: 100 } });
      window.location.assign(url);
    } catch (e) { setPayError(e instanceof Error ? e.message : "Payment could not be started."); }
    finally { setPayBusy(false); }
  };
  const [pendingUpload, setPendingUpload] = useState<{ file: File; reference: string; key: string } | null>(null);
  const uploadAttempts = useRef(new Map<string, string>());
  const [uploadError, setUploadError] = useState("");
  const [savedSignature, setSavedSignature] = useState(editSignature([]));
  const [rendered, setRendered] = useState<{ blob: Blob; extension: string; signature: string } | null>(null);
  const srcRef = useRef<HTMLCanvasElement | null>(null);
  const editsRef = useRef(edits);
  editsRef.current = edits;
  // Save scans in the background: other screens stay editable while it runs.
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const exportAbortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const progressRef = useRef(-1);
  const reportProgress = (p: number) => {
    const percent = Math.round(p * 100);
    if (percent !== progressRef.current) { progressRef.current = percent; setProgress(p); }
  };

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  useEffect(() => {
    let raf = 0;
    let lastTime = -1;
    let lastEdits: Edit[] | undefined;
    let frameCallback: number | undefined;
    let watched: HTMLVideoElement | null = null;
    // Paint the exact frame the player shows, with that frame's own tracked spot.
    // The whole picture is drawn into the overlay, so the replacement and the video
    // underneath can never be one frame apart while scrolling.
    const paint = (v: HTMLVideoElement, c: HTMLCanvasElement, time: number) => {
      lastTime = time; lastEdits = editsRef.current;
      if (c.width !== v.videoWidth || c.height !== v.videoHeight) { c.width = v.videoWidth; c.height = v.videoHeight; }
      const ctx = c.getContext("2d");
      if (!ctx) return;
      if (!editsRef.current.some((e) => e.enabled)) { ctx.clearRect(0, 0, c.width, c.height); return; }
      const s = (srcRef.current ??= document.createElement("canvas"));
      if (s.width !== c.width || s.height !== c.height) { s.width = c.width; s.height = c.height; }
      const sctx = s.getContext("2d", { willReadFrequently: true });
      if (!sctx) return;
      sctx.drawImage(v, 0, 0);
      ctx.drawImage(s, 0, 0);
      drawEdits(ctx, sctx, c.width, c.height, editsRef.current, time);
    };
    const onFrame = (_now: number, meta: VideoFrameCallbackMetadata) => {
      const v = videoRef.current, c = overlayRef.current;
      if (v && c && v === watched && v.videoWidth && !busyRef.current) paint(v, c, meta.mediaTime);
      if (watched) frameCallback = watched.requestVideoFrameCallback(onFrame);
    };
    const loop = () => {
      const v = videoRef.current, c = overlayRef.current;
      const frameSync = !!v && typeof v.requestVideoFrameCallback === "function";
      if (v !== watched) {
        if (watched && frameCallback !== undefined) watched.cancelVideoFrameCallback(frameCallback);
        watched = frameSync ? v : null; frameCallback = undefined;
        if (watched) frameCallback = watched.requestVideoFrameCallback(onFrame);
      }
      // While playing, frame callbacks paint; this loop covers pauses, seeks and edit changes.
      if (v && c && v.readyState >= 2 && v.videoWidth && !busyRef.current && (!frameSync || v.paused || editsRef.current !== lastEdits)
        && (v.currentTime !== lastTime || editsRef.current !== lastEdits)) paint(v, c, v.currentTime);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      if (watched && frameCallback !== undefined) watched.cancelVideoFrameCallback(frameCallback);
      watched = null;
    };
  }, []);

  const chooseFile = (picked?: File) => {
    if (!picked || busyRef.current || savingRef.current) return;
    const key = JSON.stringify([picked.name, picked.size, picked.lastModified]);
    const reference = uploadAttempts.current.get(key) ?? `video-${crypto.randomUUID()}`;
    uploadAttempts.current.set(key, reference);
    setUploadError("");
    setPendingUpload({ file: picked, reference, key });
  };

  const onFile = async () => {
    if (!pendingUpload || busyRef.current || savingRef.current) return;
    busyRef.current = "prepare";
    setUploadError(""); setErr(""); setBusy("prepare"); progressRef.current = -1; setProgress(0); setPrepareStage("check");
    let f: File;
    try {
      f = await preparePaidUpload(pendingUpload.file, pendingUpload.reference,
        picked => prepareVideo(picked, (stage, p) => { setPrepareStage(stage); reportProgress(p); }), chargeVideo);
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "This video could not be opened.");
      void wallet.refetch();
      busyRef.current = "";
      setBusy(""); return;
    }
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    const url = URL.createObjectURL(f);
    fileRef.current = f; urlRef.current = url; setVideoInfo("");
    uploadAttempts.current.delete(pendingUpload.key);
    setPendingUpload(null);
    void wallet.refetch();
    setSrc(url);
    setEdits([]);
    setSelectedArea(null); setAreaMode(false); setSourceSize({ width: 0, height: 0 });
    setSearchSelection(null);
    setDirectBars(false); setSelectedBar(null);
    setTapEdit(true); setSelectedInline(null);
    setRendered(null);
    setSavedSignature(editSignature([]));
    busyRef.current = ""; setBusy("");
  };

  const runDetect = async () => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    setBusy("detect"); setErr("");
    try {
      await waitVideoReady(v);
      await seekTo(v, v.currentTime || 0.05);
      const c = document.createElement("canvas");
      c.width = v.videoWidth; c.height = v.videoHeight;
      if (!c.width) throw new Error("The video could not be read.");
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("The video could not be read.");
      ctx.drawImage(v, 0, 0);
      // Bind AI coordinates to the frame we sent, not the playback time after the request.
      const t = v.currentTime;
      const duration = v.duration;
      // Three overlapping horizontal bands instead of one full frame: small
      // text is larger in each band image, so far less of it is missed on a
      // dense full screen. The overlaps keep lines on a seam whole in at
      // least one band; duplicates from the overlaps are removed after merging.
      const bands = [{ y0: 0, y1: 0.42 }, { y0: 0.33, y1: 0.75 }, { y0: 0.66, y1: 1 }];
      const bandImage = (band: { y0: number; y1: number }) => {
        const sy = Math.round(c.height * band.y0), sh = Math.round(c.height * (band.y1 - band.y0));
        const scale = Math.min(1.6, 1920 / Math.max(c.width, sh), Math.sqrt(2_200_000 / (c.width * sh)));
        const s = document.createElement("canvas");
        s.width = Math.max(1, Math.round(c.width * scale)); s.height = Math.max(1, Math.round(sh * scale));
        const scaledCtx = s.getContext("2d");
        if (!scaledCtx) throw new Error("The video could not be read.");
        scaledCtx.imageSmoothingEnabled = true;
        scaledCtx.imageSmoothingQuality = "high";
        scaledCtx.drawImage(c, 0, sy, c.width, sh, 0, 0, s.width, s.height);
        return s.toDataURL("image/jpeg", 0.95);
      };
      const askBand = async (band: { y0: number; y1: number }) => {
        const image = bandImage(band);
        // A dropped connection or a busy AI moment should not need a second click.
        let res: Awaited<ReturnType<typeof detect>> | undefined;
        for (let attempt = 0; attempt < 3 && !res?.boxes.length; attempt++) {
          if (attempt) await new Promise(r => setTimeout(r, attempt * 1200));
          try { res = await detect({ data: { image } }); }
          catch (e) { if (attempt) throw new Error("Text detection could not reach the server. Check your connection and click Detect text again."); }
          if (res && !res.retry) break;
        }
        return { error: res?.error, boxes: (res?.boxes ?? []).map(b => ({
          ...b,
          y: band.y0 + b.y * (band.y1 - band.y0),
          h: b.h * (band.y1 - band.y0),
        })) };
      };
      const settled = await Promise.allSettled(bands.map(askBand));
      const found = settled.flatMap(r => r.status === "fulfilled" ? r.value.boxes : []);
      const aiError = settled.find(r => r.status === "fulfilled" && r.value.error)?.status === "fulfilled"
        ? (settled.find(r => r.status === "fulfilled" && r.value.error) as PromiseFulfilledResult<{ error?: string }>).value.error
        : undefined;
      if (!found.length && aiError) throw new Error(aiError);
      if (!found.length && settled.every(r => r.status === "rejected"))
        throw new Error("Text detection could not reach the server. Check your connection and click Detect text again.");
      // Merge bands, drop malformed/duplicate boxes, then put everything in
      // strict reading order (top-to-bottom, left-to-right in a row) so the
      // numbered list always matches the screen layout.
      const res = { boxes: sortReadingOrder(dedupeBoxes(sanitizeBoxes(found))) };
      const next: Edit[] = res.boxes.map((b) => {
        const style = analyzeBox(ctx, c.width, c.height, b);
        const bar = parsePercent(b.text) !== null ? detectBar(ctx, c.width, c.height, style, parsePercent(b.text)) : undefined;
        // Short percentages can resemble another row (9.4%, 5.4%, 8.4%).
        // Follow their nearby row label instead, keeping the percentage offset.
        const label = parsePercent(b.text) !== null ? res.boxes.filter(other => other !== b && parsePercent(other.text) === null && other.x < b.x - .15 && other.x >= (bar ? b.x + bar.dx0 - .03 : 0) && other.y <= b.y + .01 && b.y - other.y < .045).sort((a, z) => z.y - a.y)[0] : undefined;
        const context = label ? analyzeBox(ctx, c.width, c.height, label) : undefined;
        return {
        id: crypto.randomUUID(), original: b.text, replacement: b.text,
        start: 0, end: duration || t + 1, t0: t,
        ...style, bar, barOn: true, ...(context ? { context } : {}),
        maxWidth: Math.max(b.w, Math.min(1, ...res.boxes.filter((other) => other !== b && other.x >= b.x + b.w && other.y < b.y + b.h && other.y + other.h > b.y).map((other) => other.x - .008)) - b.x),
        enabled: false,
      };});
      const dedupedNext = dedupeBoxes(next.map(e => ({ ...e, text: e.original })));
      next.length = 0; next.push(...dedupedNext);
      for (const e of next) {
        const bar = e.bar;
        if (!bar || ((parsePercent(e.original) ?? 0) < 98 && !bar.trackGuessed)) continue;
        const sibling = next.find(other => other !== e && other.bar && !other.bar.trackGuessed && (parsePercent(other.original) ?? 100) < 98 && Math.abs(other.bar.dx0 + other.x - bar.dx0 - e.x) < .02);
        if (sibling?.bar) e.bar = { ...bar, track: sibling.bar.track, trackGuessed: false };
      }
      // A 0% row shows only its grey track; borrow the fill colour of a same-sized
      // bar in the same column.
      for (const e of next) {
        const bar = e.bar;
        if (!bar || bar.fill) continue;
        const sibling = next.find(other => other.bar?.fill && Math.abs(other.bar.h - bar.h) <= bar.h * .35 && Math.abs(other.bar.dx0 + other.x - bar.dx0 - e.x) < .02 && Math.abs(other.bar.dx1 + other.x - bar.dx1 - e.x) < .03);
        // No sibling to borrow from: keep the bar and use the percentage
        // text's own colour (TikTok white/black rows match) instead of
        // dropping the bar so it never follows the new percentage.
        e.bar = { ...bar, fill: sibling?.bar ? sibling.bar.fill : e.fg };
      }
      setEdits((p) => sortEditsReadingOrder([...p, ...next]));
      // Emma's flow: detection lands straight in tap-to-edit mode on the video.
      if (next.length) setTapEdit(true);
      if (next.length === 0) setErr("No text found in the video at this time.");
      // One band failing used to look like a half-detected screen with no
      // explanation. Keep what was found, but say plainly it may be partial.
      else if (aiError || settled.some(r => r.status === "rejected"))
        setErr("Some text may be missing because detection was interrupted. Click Detect text again to fill the rest.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Text detection failed.");
    } finally { setBusy(""); }
  };

  const update = (id: string, patch: Partial<Edit>) =>
    setEdits((p) => p.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  // An unsaved edit has no track yet, so the preview can only draw it on the
  // frame it was detected on. Typing a replacement while the player sits even
  // a second away showed the original text and looked broken, so jump the
  // paused player to the detected frame and the replacement appears live.
  // Save still does the whole-video tracking scan; typing never scans.
  const showEditPreview = (e: Edit) => {
    const v = videoRef.current;
    if (!v || e.track?.length || e.t0 === undefined) return;
    if (Math.abs(v.currentTime - e.t0) < 0.3) return;
    v.pause();
    v.currentTime = e.t0;
  };

  const onPicture = async (file?: File) => {
    const area = pendingArea.current;
    pendingArea.current = null;
    if (!file || !area) return;
    setErr("");
    try {
      const image = await loadEditImage(file);
      if (area.replaceId) { update(area.replaceId, { image, enabled: true }); return; }
      const { box, t = 0 } = area;
      if (!box) return;
      const duration = videoRef.current?.duration;
      setAreaMode(false);
      setSelectedArea(null);
      setEdits((p) => [...p, {
        id: crypto.randomUUID(), original: "Picture area", replacement: "", ...box,
        start: 0, end: duration || t + 1, t0: t, bg: "#ffffff", fg: "#000000", bold: false, enabled: true, image,
        picture: { ...DEFAULT_PICTURE_ADJUSTMENTS },
      }]);
    } catch (e) { setErr(e instanceof Error ? e.message : "This picture could not be opened."); }
  };

  const runSave = async () => {
    if (!src || busy || savingRef.current) return;
    const snapshot = editsRef.current;
    const source = src;
    savingRef.current = true; setSaving(true); progressRef.current = -1; setProgress(0); setErr("");
    try {
      const saved = await saveEditBatch(source, snapshot, reportProgress);
      if (urlRef.current !== source) return;
      // Edits typed or detected while the scan ran are kept; only tracking results are merged in.
      const byId = new Map(saved.map(e => [e.id, e]));
      const merged = editsRef.current.map(e => {
        const done = byId.get(e.id);
        return done?.track && done.trackKey === trackingSignature(e) ? { ...e, track: done.track, trackKey: done.trackKey } : e;
      });
      editsRef.current = merged;
      setEdits(merged);
      setSavedSignature(editSignature(saved));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Changes could not be saved.");
    } finally { savingRef.current = false; setSaving(false); }
  };

  const exportVideo = async () => {
    const file = fileRef.current;
    if (!file || busy || savingRef.current || editSignature(editsRef.current) !== savedSignature) return;
    if (rendered?.signature === savedSignature) {
      try { await deliverVideo(rendered.blob, `edited.${rendered.extension}`); }
      catch { setErr("The download could not be started. Try Download again."); }
      return;
    }
    videoRef.current?.pause();
    setBusy("export"); progressRef.current = -1; setProgress(0); setErr("");
    const abort = new AbortController();
    exportAbortRef.current = abort;
    try {
      const { blob, extension } = await exportEditedVideo(file, editsRef.current, reportProgress, setExportMode, videoRef.current ?? undefined, abort.signal);
      setRendered({ blob, extension, signature: savedSignature });
    } catch (e) {
      if (!abort.signal.aborted) setErr(e instanceof Error ? e.message : "The video could not be exported.");
    } finally { exportAbortRef.current = null; setBusy(""); }
  };

  const active = edits.filter((e) => e.enabled).length;
  const jumpToEdit = (id: string) => {
    if (busyRef.current) return;
    const edit = editsRef.current.find(e => e.id === id);
    if (!edit) return;
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.currentTime = edit.t0 ?? edit.start;
    }
    setSearchSelection(id);
    setSelectedInline(id);
    const input = document.getElementById(`replacement-${id}`);
    document.getElementById(`edit-card-${id}`)?.scrollIntoView({ block: "center", behavior: "instant" });
    if (input instanceof HTMLInputElement) {
      input.focus({ preventScroll: true });
      input.select();
    }
  };
  const selectInline = (id: string | null) => {
    setSelectedInline(id);
    setSearchSelection(id);
    if (!id) return;
    const edit = editsRef.current.find(e => e.id === id);
    const v = videoRef.current;
    if (!edit || !v) return;
    v.pause();
    // Unsaved edits only draw on their detection frame; jump there so the
    // tapped text and its live preview are what the user sees.
    if (!edit.track?.length && edit.t0 !== undefined && Math.abs(v.currentTime - edit.t0) >= 0.3) v.currentTime = edit.t0;
  };
  const inlineEdit = selectedInline ? edits.find(e => e.id === selectedInline) : undefined;
  const dirty = editSignature(edits) !== savedSignature;
  const downloadReady = rendered?.signature === savedSignature && !dirty;

  if (sessionLoading) return <main className="studio-bg grid min-h-screen place-items-center bg-background"><Loader2 className="size-6 animate-spin text-primary" /></main>;
  if (!session) return <AuthGate />;

  return (
    <main className="studio-bg min-h-screen bg-background text-foreground">
      <SiteHeader />

      {!src ? (
        <section className="mx-auto flex max-w-3xl flex-col items-center gap-6 px-4 py-8 text-center sm:px-6 sm:py-12">
          <div className="w-full space-y-2 text-left">
            <p className="text-sm font-medium text-primary">Your studio</p>
            <h1 className="font-display text-3xl font-semibold sm:text-4xl">Upload your video</h1>
            <p className="text-sm leading-6 text-muted-foreground">Choose your recording below. You'll detect the text, type your changes, then save and download.</p>
          </div>
          <EditorWorkflow step={0} hint="Choose a recording, then confirm the $1 upload charge. Editing, export and downloads are included." />
          <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); chooseFile(e.dataTransfer.files[0]); }} className="editor-dropzone w-full px-5 py-10 sm:py-14">
            <div className="flex flex-col items-center gap-5">
              <div className="flex size-16 items-center justify-center rounded-2xl bg-[#EDE9FE]"><Film className="size-8 text-primary" strokeWidth={1.5} /></div>
              <p className="font-display text-xl">Your screen recording</p>
              <Button size="lg" className="editor-tool-btn h-12 w-full max-w-xs" disabled={busy === "prepare"} onClick={() => uploadRef.current?.click()}>{busy === "prepare" ? <Loader2 className="animate-spin" /> : <Upload />}Upload video</Button>
              {busy === "prepare" ? <PrepareStatus stage={prepareStage} progress={progress} /> : <p className="text-xs text-muted-foreground">MP4 · MOV · HEVC · WebM · MKV · AVI · 3GP</p>}
              {err && <p role="alert" className="break-words text-sm text-destructive">{err}</p>}
            </div>
          </div>
          <p className="flex flex-wrap items-center justify-center gap-2 text-sm font-semibold"><Wallet className="size-4 text-primary" />$1 per upload <span className="text-success">· Export & downloads free</span></p>
          <div className="flex flex-wrap justify-center gap-3"><Button asChild variant="outline" className="editor-tool-btn h-11"><Link to="/guide">Read the step-by-step guide</Link></Button><Button asChild variant="ghost" className="editor-tool-btn h-11"><Link to="/wallet">Check wallet & add funds</Link></Button></div>
        </section>
      ) : (
        <div className="mx-auto max-w-[1600px]">
            <div className="editor-toolbar space-y-3 px-4 py-4 sm:px-6">
              <EditorWorkflow step={edits.length === 0 ? 1 : !active ? 2 : dirty ? 3 : 4} hint={saving ? "Saving in the background. Keep this tab open — you can move to another screen, detect and edit more meanwhile." : busy === "export" ? "Rendering your edited video. Keep this tab open; a download button appears when it's ready." : edits.length === 0 ? "Pause the video where the text is clear, then click Detect text." : !active ? "Tap any text directly on the video to edit it there — or find it in Text replacements. Typing turns the edit on." : dirty ? "Preview is live. Edit as many screens as you like, then click Save once so replacements follow the whole video before export." : downloadReady ? "Click Download ready video to save the MP4 to your device. No extra charge." : "Click Export video · Free. When it finishes, click Download ready video."} />
             <div className="editor-actions grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              <Button onClick={runDetect} disabled={!!busy} className="editor-tool-btn h-11" variant="secondary">
                {busy === "detect" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanText className="h-4 w-4" />}
                Detect text
              </Button>
              <Button onClick={() => { videoRef.current?.pause(); setDirectBars(false); setSelectedArea(null); setAreaMode(!areaMode); }} disabled={!!busy} variant={areaMode ? "default" : "secondary"} aria-pressed={areaMode} className="editor-tool-btn h-11">
                {areaMode ? <X className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />}
                {areaMode ? "Cancel area" : "Replace area with picture"}
              </Button>
              <Button onClick={() => uploadRef.current?.click()} disabled={!!busy || saving} variant="ghost" className="editor-tool-btn h-11 sm:order-last sm:ml-auto"><Upload />New video</Button>
              <Button onClick={runSave} disabled={!!busy || saving || !dirty} className="editor-tool-btn h-11">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {saving ? `Saving ${Math.round(progress * 100)}%` : "Save"}
              </Button>
              <Button onClick={exportVideo} disabled={!!busy || saving || active === 0 || dirty} variant="outline" className="editor-tool-btn h-11">
                {busy === "export" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {busy === "export" ? `Export ${Math.round(progress * 100)}%` : downloadReady ? "Download ready video" : "Export video · Free"}
              </Button>
              {busy === "export" && (
                <Button onClick={() => exportAbortRef.current?.abort()} variant="ghost" className="editor-tool-btn h-11">
                  <X className="h-4 w-4" />Cancel export
                </Button>
              )}
             </div>
              {busy === "prepare" && <PrepareStatus stage={prepareStage} progress={progress} />}
              {(saving || busy === "export") && <progress className="block h-1.5 w-full accent-primary" value={progress} max={1} aria-label={saving ? "Whole-video scan" : "Video export"} />}
             <div role="status" className="editor-status flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
               <span>{busy === "detect" ? "Detecting text…" : saving ? "Saving across the whole video · you can keep editing" : busy === "export" ? exportMode === "fast" ? "Rendering video…" : "Rendering video · normal speed" : dirty ? "Changes not saved yet" : active > 0 ? `${active} edits saved across the whole video ✓` : `${edits.length} texts · ${active} edits`}</span>
               <span className="flex items-center gap-1.5 font-semibold text-success"><Check className="size-3.5" />Upload paid · Export free</span>
             </div>
             {err && <p role="alert" className="break-words text-sm text-destructive">{err}</p>}
            </div>
          <div className="grid min-w-0 gap-6 p-4 sm:p-6 min-[900px]:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_420px]">
          <section ref={previewRef} className="min-w-0 min-[900px]:sticky min-[900px]:top-24 min-[900px]:self-start" aria-label="Video preview">
            <p className="mb-3 flex min-w-0 items-center gap-2 text-sm text-muted-foreground" title={fileRef.current?.name}><MonitorPlay className="size-4 shrink-0 text-primary" /><span className="truncate">{fileRef.current?.name}</span></p>
             {edits.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-2">
               <Button variant={tapEdit ? "default" : "outline"} size="sm" disabled={!!busy} aria-pressed={tapEdit} onClick={() => { videoRef.current?.pause(); setDirectBars(false); setAreaMode(false); setTapEdit(!tapEdit); if (tapEdit) setSelectedInline(null); }}><MousePointerClick />Tap to edit: {tapEdit ? "On" : "Off"}</Button>
               <span className="min-w-0 text-xs leading-5 text-muted-foreground">{tapEdit ? "Tap any boxed text on the video to edit it there. Boxes hide while the video plays." : "Boxes hidden — play and seek normally, or turn Tap to edit on."}</span>
             </div>}
             {edits.some(e => e.bar && e.barOn !== false) && <div className="mb-3 flex flex-wrap items-center gap-2">
               <Button variant={directBars ? "default" : "outline"} size="sm" disabled={!!busy} aria-pressed={directBars} onClick={() => { videoRef.current?.pause(); setDirectBars(!directBars); }}><Hand />{directBars ? "Direct mode on" : "Direct bar edit"}</Button>
               {directBars && <>
                 {selectedBar && <Button variant="ghost" size="icon" disabled={!!busy} aria-label="Reset selected bar" title="Reset selected bar" onClick={() => update(selectedBar, { barAdjustments: { ...DEFAULT_BAR_ADJUSTMENTS }, enabled: true })}><RotateCcw /></Button>}
                 <Button variant="outline" size="sm" onClick={() => setDirectBars(false)}><Check />Done</Button>
                 {selectedBar && <span className="min-w-0 break-words text-xs text-muted-foreground">{edits.find(e => e.id === selectedBar)?.original}</span>}
               </>}
             </div>}
             {areaMode && <p className="mb-3 border-l-2 border-primary bg-secondary/50 px-3 py-2 text-sm leading-6">Pause where the part you want to cover is visible, then drag a box over it on the video. Choose a picture next. Use its arrows and zoom to arrange it inside that box, then Save; it appears only while the original area is visible.</p>}
             {areaMode && selectedArea && <div className="mb-3 space-y-3 border-l-2 border-primary bg-secondary/50 px-3 py-3">
               <PictureAreaSize box={selectedArea.box} sourceWidth={sourceSize.width} sourceHeight={sourceSize.height} />
               <Button variant="outline" disabled={!!busy} onClick={() => { pendingArea.current = selectedArea; imageInputRef.current?.click(); }}><ImagePlus />Choose picture</Button>
             </div>}
             {directBars && <p className="mb-3 border-l-2 border-primary bg-secondary/50 px-3 py-2 text-sm leading-6">Tap a bar to select it. Drag to move; pinch with two fingers or drag the top/bottom handles to change thickness. Tap Done, then Save.</p>}
             <div className="panel editor-viewer overflow-hidden">
               <div className="panel-head editor-viewer-head"><span className="flex items-center gap-2"><span className="live-dot" />Viewer</span><span>{videoInfo}</span></div>
               <div className="relative bg-background">
                 <video ref={videoRef} src={src} controls={false} playsInline className="block max-h-[45svh] w-full object-contain lg:max-h-[72vh]" onLoadedMetadata={(ev) => { const v = ev.currentTarget; setSourceSize({ width: v.videoWidth, height: v.videoHeight }); setVideoInfo(`${v.videoWidth} × ${v.videoHeight} · ${fmt(v.duration)}`); }} />
                 <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full object-contain" />
                  {areaMode && !busy && <AreaSelector videoRef={videoRef} onSelect={(box) => { const v = videoRef.current; setSelectedArea({ box, t: v?.currentTime ?? 0 }); }} />}
                  {directBars && !busy && <BarDirectEditor videoRef={videoRef} edits={edits} selectedId={selectedBar} onSelect={setSelectedBar} onChange={(id, barAdjustments) => update(id, { barAdjustments, enabled: true })} />}
                  {tapEdit && !areaMode && !directBars && !busy && edits.length > 0 && <InlineTextOverlay videoRef={videoRef} edits={edits} selectedId={selectedInline} onSelect={selectInline} />}
               </div>
               <VideoPreviewControls videoRef={videoRef} disabled={!!busy} src={src} />
            </div>
            {inlineEdit && <InlineEditPanel key={inlineEdit.id} edit={inlineEdit} index={edits.findIndex(e => e.id === inlineEdit.id)}
              status={!inlineEdit.enabled ? "Original kept" : saving ? "Scanning…" : dirty ? "Preview live · press Save" : "Saved ✓"}
              sourceWidth={sourceSize.width} sourceHeight={sourceSize.height}
              onPatch={(patch) => { update(inlineEdit.id, patch); showEditPreview(inlineEdit); }}
              onRemove={() => { setEdits((p) => p.filter((x) => x.id !== inlineEdit.id)); setSelectedInline(null); setSearchSelection(null); }}
              onClose={() => { setSelectedInline(null); setSearchSelection(null); }}
              onEditBar={() => { videoRef.current?.pause(); setSelectedBar(inlineEdit.id); setDirectBars(true); previewRef.current?.scrollIntoView({ block: "center", behavior: "instant" }); }}
              onChangePicture={() => { pendingArea.current = { replaceId: inlineEdit.id }; imageInputRef.current?.click(); }} />}
            <div className="editor-checklist mt-5 text-sm leading-6">
              <h2 className="flex items-center gap-2 font-bold"><HelpCircle className="size-4 text-primary" />Your editing checklist</h2>
              <ol className="mt-2 list-decimal space-y-2 pl-5 text-muted-foreground"><li>Pause on clear text and click <strong className="text-foreground">Detect text</strong>.</li><li>Tap a boxed text <strong className="text-foreground">on the video</strong> and type in <strong className="text-foreground">Replace with</strong> — or use the list. Leave other text unchanged.</li><li>For a percentage, keep <strong className="text-foreground">Match bar to %</strong> on. Bar adjustments are optional.</li><li>Need changes on another screen? Move the video there and click <strong className="text-foreground">Detect text</strong> again — no need to save first.</li><li>Click <strong className="text-foreground">Save</strong> once for all screens, then play and check the whole recording.</li><li><strong className="text-foreground">Export video · Free</strong>, then download your MP4.</li></ol>
            </div>
          </section>

          <aside className="min-w-0 self-start" aria-label="Text replacements">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3"><h2 className="flex items-center gap-2 font-bold"><SlidersHorizontal className="size-4 text-primary" />Text replacements <span className="text-muted-foreground">{edits.length}</span></h2><span className="text-sm font-semibold text-primary">{active} active</span></div>
            <p className="py-3 text-sm leading-6 text-muted-foreground">Tap a text on the video to edit it there, or choose it below. Both stay in sync. Clear the field to remove text; turn an edit off to keep the original.</p>
            <EditSearch key={src} edits={edits} disabled={!!busy} onSelect={jumpToEdit} />
            <div className="space-y-4">
            {edits.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No text detected yet. Pause on a frame and press Detect text.</p>}
              {edits.map((e, i) => (
                <fieldset id={`edit-card-${e.id}`} disabled={!!busy} key={e.id} className={`editor-edit-card min-w-0 scroll-mt-24 space-y-3 p-4 transition-colors sm:p-5 ${searchSelection === e.id ? "border-primary ring-2 ring-primary/30" : e.enabled ? "border-primary/60" : ""}`}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 break-words text-sm font-semibold leading-6 text-foreground"><span className="mb-1 flex items-center gap-2 text-xs font-medium text-muted-foreground"><span className="grid size-6 place-items-center rounded bg-secondary font-bold text-secondary-foreground">{String(i + 1).padStart(2, "0")}</span>Original text</span>{e.original}</p>
                     <Button variant="ghost" size="icon" aria-label={`Remove ${e.original}`} onClick={() => { setEdits((p) => p.filter((x) => x.id !== e.id)); if (selectedInline === e.id) { setSelectedInline(null); setSearchSelection(null); } }} className="shrink-0 text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></Button>
                  </div>
                  <Button variant="ghost" size="sm" className="h-9 px-0 text-primary" onClick={async () => { const v = videoRef.current; if (!v) return; v.pause(); await seekTo(v, e.t0 ?? e.start); previewRef.current?.scrollIntoView({ block: "start", behavior: "instant" }); }}><MapPin className="size-3.5" />Show in video · {fmt(e.t0 ?? e.start)}</Button>
                  {e.image ? <div className="space-y-2">
                    <p className="text-sm font-semibold">New picture</p>
                    <PictureAreaSize box={e} sourceWidth={sourceSize.width} sourceHeight={sourceSize.height} />
                    <img src={editImages.get(e.image)?.src} alt="Replacement picture" className="max-h-32 rounded border border-border bg-background object-contain" />
                    <Button variant="outline" size="sm" onClick={() => { pendingArea.current = { replaceId: e.id }; imageInputRef.current?.click(); }}><ImagePlus />Change picture</Button>
                    <PictureAdjustmentControls {...(e.picture ? { value: e.picture } : {})} onChange={picture => update(e.id, { picture, enabled: true })} />
                  </div> : <>
                  <label htmlFor={`replacement-${e.id}`} className="block text-sm font-semibold">Replace with</label>
                  <Input id={`replacement-${e.id}`}
                    aria-label={`New text for ${e.original}`}
                    value={e.replacement}
                    onChange={(ev) => { update(e.id, { replacement: ev.target.value, enabled: ev.target.value !== e.original || e.enabled }); if (ev.target.value !== e.original) showEditPreview(e); }}
                    className="editor-replace-input min-h-12 w-full bg-background text-base"
                  />
                  {/^inelig/i.test(e.original.trim()) && <p className="text-xs leading-5 text-muted-foreground">Tip: type <strong className="text-foreground">Eligible</strong> and the red icon becomes a green check automatically.</p>}
                  {/^elig/i.test(e.original.trim()) && !/^inelig/i.test(e.original.trim()) && <p className="text-xs leading-5 text-muted-foreground">Tip: type <strong className="text-foreground">Ineligible</strong> and the green icon becomes a red cross automatically.</p>}
                  </>}
                   <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-y border-border py-2 text-sm">
                     <label htmlFor={`enable-${e.id}`} className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold"><Switch id={`enable-${e.id}`} checked={e.enabled} onCheckedChange={checked => { update(e.id, { enabled: checked }); if (checked) showEditPreview(e); }} />Enable edit</label>
                     <span className={e.enabled && !dirty ? "text-success" : "text-muted-foreground"}>{!e.enabled ? "Original kept" : saving ? "Scanning…" : dirty ? "Preview live · press Save" : "Saved ✓"}</span>
                  </div>
                    {e.bar && !e.image && <>
                      <label htmlFor={`bar-${e.id}`} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-semibold">Match bar to %<Switch id={`bar-${e.id}`} checked={e.barOn !== false} onCheckedChange={checked => update(e.id, { barOn: checked })} /></label>
                      <p className="text-xs leading-5 text-muted-foreground">The fill follows your new percentage; the original bar colour stays the same.</p>
                      <Button variant="outline" size="sm" disabled={e.barOn === false} onClick={() => { videoRef.current?.pause(); setSelectedBar(e.id); setDirectBars(true); previewRef.current?.scrollIntoView({ block: "center", behavior: "instant" }); }}><Hand />Edit bar on video</Button>
                      <BarAdjustmentControls {...(e.barAdjustments ? { value: e.barAdjustments } : {})} disabled={e.barOn === false} onChange={barAdjustments => update(e.id, { barAdjustments, enabled: true })} />
                    </>}
                   <details className="border-t border-border pt-2 text-sm text-muted-foreground">
                     <summary className="min-h-11 cursor-pointer py-3 font-semibold text-foreground">Text style & timing · Optional</summary>
                     <p className="text-xs leading-5">Original size and position are matched automatically. Keep the original background unless you want a solid fill.</p>
                     <div className="mt-2 flex flex-wrap items-center gap-3">
                       <Button variant={e.bold ? "secondary" : "ghost"} size="icon" aria-pressed={e.bold} aria-label={`${e.original} bold`} title="Bold" onClick={() => update(e.id, { bold: !e.bold, weight: e.bold ? 400 : 700 })}><Bold /></Button>
                        <label className="flex items-center gap-2 text-xs"><input type="color" value={e.bg} onChange={(ev) => update(e.id, { bg: ev.target.value, enabled: true })} className="h-11 w-11 cursor-pointer rounded border border-input bg-background" title="Background color" aria-label={`Background color for ${e.original}`} />Background</label>
                       <label className="flex items-center gap-2 text-xs"><input type="color" value={e.fg} onChange={(ev) => update(e.id, { fg: ev.target.value, enabled: true })} className="h-11 w-11 cursor-pointer rounded border border-input bg-background" title="Text color" aria-label={`Color of ${e.original}`} />Text colour</label>
                       {e.bgAuto && e.bg !== e.bgAuto && <Button variant="ghost" size="sm" onClick={() => { if (e.bgAuto) update(e.id, { bg: e.bgAuto }); }}><RotateCcw />Restore original background</Button>}
                       <Button variant="link" size="sm" className="h-9 px-0 font-mono" title="Start from the current time" onClick={() => update(e.id, { start: videoRef.current?.currentTime ?? 0, track: undefined })}>Start {fmt(e.start)}</Button>
                       <Button variant="link" size="sm" className="h-9 px-0 font-mono" title="End at the current time" onClick={() => update(e.id, { end: videoRef.current?.currentTime ?? e.end, track: undefined })}>End {fmt(e.end)}</Button>
                     </div>
                     <p className="mt-2 text-xs leading-5">Start / End use the paused video time. Leave them unchanged to cover the full recording.</p>
                   </details>
                </fieldset>
              ))}
            </div>
          </aside>
          </div>
        </div>
      )}
      <input ref={imageInputRef} type="file" accept="image/*" className="hidden" aria-label="Replacement picture" onChange={(e) => { void onPicture(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={uploadRef} type="file" accept="video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.3gp,.flv,.wmv,.ts,.mts,.hevc" disabled={!!busy} className="hidden" aria-label="Video file" onChange={(e) => { chooseFile(e.target.files?.[0]); e.target.value = ""; }} />
      <AlertDialog open={Boolean(pendingUpload)} onOpenChange={open => { if (!open && !busyRef.current) setPendingUpload(null); }}>
        <AlertDialogContent className="max-h-[90svh] w-[calc(100%-2rem)] overflow-y-auto rounded-[1.1rem] border-[#EAE6F5]">
          <AlertDialogHeader><AlertDialogTitle>Upload this video for $1?</AlertDialogTitle><AlertDialogDescription className="leading-6">$1 is deducted from your wallet after this recording is prepared successfully. Text editing, Save, export and downloads of this upload have no further charge. A new upload costs another $1.</AlertDialogDescription></AlertDialogHeader>
          <p className="break-words text-sm font-semibold">{pendingUpload?.file.name}</p>
          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border py-3 text-sm"><span>Wallet balance</span><strong>{wallet.isPending ? "Loading…" : wallet.isError ? "Unavailable" : `$${((wallet.data ?? 0) / 100).toFixed(2)}`}</strong><Button variant="ghost" size="icon" aria-label="Refresh upload balance" title="Refresh balance" disabled={wallet.isFetching || Boolean(busy)} onClick={() => void wallet.refetch()}><RotateCcw className={wallet.isFetching ? "animate-spin" : ""} /></Button></div>
          {!wallet.isPending && !wallet.isError && (wallet.data ?? 0) < 100 && <p role="alert" className="text-sm text-destructive">Add at least $1 to your wallet before uploading. No charge has been made.</p>}
          {(wallet.data ?? 0) < 100 && <p className="text-xs text-muted-foreground">Add funds in your Wallet with OxaPay, then select your video again. Upload costs $1; export is free.</p>}
          {payError && <p role="alert" className="text-sm text-destructive">{payError}</p>}
          {uploadError && <p role="alert" className="break-words text-sm text-destructive">{uploadError}</p>}
          {uploadError && busy !== "prepare" && <Button variant="secondary" onClick={() => { const input = uploadRef.current; if (input) { input.value = ""; input.click(); } }}><Upload />Choose the video again</Button>}
          {busy === "prepare" && <PrepareStatus stage={prepareStage} progress={progress} />}
          <AlertDialogFooter className="gap-2"><Button variant="outline" disabled={Boolean(busy)} onClick={() => setPendingUpload(null)}>Cancel</Button>{!wallet.isPending && (wallet.isError || (wallet.data ?? 0) < 100) ? <Button asChild><Link to="/wallet" onClick={() => setPendingUpload(null)}><Wallet />View wallet</Link></Button> : <Button disabled={Boolean(busy) || wallet.isPending} onClick={() => void onFile()}>{busy ? <Loader2 className="animate-spin" /> : <Upload />}{busy ? "Preparing upload…" : "Upload & pay $1"}</Button>}</AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}

function PrepareStatus({ stage, progress }: { stage: PrepareStage; progress: number }) {
  const label = stage === "check" ? "Opening video…" : stage === "convert" ? "Converting to MP4 for editing…" : "Converting this format (one time, may take a minute)…";
  return (
    <div role="status" className="w-full max-w-md space-y-2 text-sm text-muted-foreground">
      <p>{label}{stage !== "check" && ` ${Math.round(progress * 100)}%`}</p>
      {stage !== "check" && <progress className="block h-1.5 w-full accent-primary" value={progress} max={1} aria-label="Video conversion" />}
    </div>
  );
}
