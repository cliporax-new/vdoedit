import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/hooks/use-session";
import { supabase } from "@/integrations/supabase/client";
import { detectText } from "@/lib/detect-text.functions";
import * as functions from "@/lib/telegram.functions";
import { telegramEditSchema, applyTelegramReplacements } from "@/lib/telegram-protocol";
import { loadTelegramVideo, scanTelegramVideo, renderTelegramVideo } from "@/lib/telegram-video";
import { saveEditBatch } from "@/lib/save-edits";
import { z } from "zod";

type State = Awaited<ReturnType<typeof functions.telegramState>>;
type Controller = { enabled: boolean; busy: boolean; status: string; progress: number; state: State | undefined; error: string; start: () => Promise<void>; stop: () => void };
const Context = createContext<Controller | null>(null);

export function TelegramController({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const [enabled, setEnabled] = useState(false), [busy, setBusy] = useState(false), [status, setStatus] = useState("Stopped"), [progress, setProgress] = useState(0), [error, setError] = useState("");
  const audio = useRef<AudioContext | null>(null), abort = useRef<AbortController | null>(null);
  const getState = useServerFn(functions.telegramState);
  const state = useQuery({ queryKey: ["telegram", session?.user.id], queryFn: () => getState(), enabled: Boolean(session), refetchInterval: enabled ? 5000 : false, retry: false });
  const calls = {
    claim: useServerFn(functions.claimTelegramJob), prepare: useServerFn(functions.prepareTelegramVideo), renew: useServerFn(functions.renewTelegramJob),
    detection: useServerFn(functions.completeTelegramDetection), target: useServerFn(functions.telegramUploadTarget), render: useServerFn(functions.completeTelegramRender), fail: useServerFn(functions.failTelegramJob), detect: useServerFn(detectText),
  };
  const api = useRef(calls); api.current = calls;

  const start = async () => {
    if (!state.data?.allowed) return;
    try { audio.current ??= new AudioContext(); await audio.current.resume(); setError(""); setEnabled(true); } catch { setError("Open the website in Chrome and try again."); }
  };
  const stop = () => { abort.current?.abort(); setEnabled(false); setBusy(false); setStatus("Stopped"); };

  useEffect(() => {
    if (!enabled || !session || !state.data?.allowed) return;
    const controller = new AbortController(); abort.current = controller;
    const leaseId = crypto.randomUUID(); let active: { id: string; leaseId: string } | null = null;
    const sleep = () => new Promise<void>(resolve => { const timer = window.setTimeout(resolve, 3000); controller.signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true }); });
    const run = async () => {
      while (!controller.signal.aborted) {
        let video: HTMLVideoElement | null = null, src = "", heartbeat = 0;
        try {
          const job = await api.current.claim({ data: { leaseId } });
          if (!job) { setStatus("Waiting for a new video"); setBusy(false); await sleep(); continue; }
          active = { id: job.id, leaseId }; setBusy(true); setProgress(0);
          heartbeat = window.setInterval(() => { if (active) void api.current.renew({ data: active }).then(ok => { if (!ok) controller.abort(); }).catch(() => controller.abort()); }, 25000);
          setStatus(job.state === "detecting" ? "Finding text in the video" : "Locating edits across the whole video");
          const input = await api.current.prepare({ data: active });
          const response = await fetch(input.url, { signal: controller.signal }); if (!response.ok) throw new Error("The video could not be fetched.");
          src = URL.createObjectURL(await response.blob()); video = await loadTelegramVideo(src, controller.signal);
          if (job.state === "detecting") {
            const edits = await scanTelegramVideo(video, image => api.current.detect({ data: { image } }), controller.signal, setProgress);
            if (!edits.length) throw new Error("No readable text found; send a clear MP4 recording.");
            await api.current.detection({ data: { ...active, edits } });
          } else {
            const entries = z.array(telegramEditSchema).parse(job.edits);
            const replacements = z.record(z.string(), z.string()).parse(job.replacements);
            const edits = applyTelegramReplacements(entries, replacements);
            const saved = await saveEditBatch(src, edits, setProgress);
            if (controller.signal.aborted) break;
            setStatus("Rendering the edited video"); setProgress(0);
            const context = audio.current; if (!context) throw new Error("Restart the bot.");
            const result = await renderTelegramVideo(video, saved, controller.signal, context, setProgress);
            setStatus("Sending the video to Telegram");
            const target = await api.current.target({ data: { ...active, extension: result.extension } });
            const { error: uploadError } = await supabase.storage.from("telegram-videos").uploadToSignedUrl(target.path, target.token, result.blob, { contentType: result.blob.type });
            if (uploadError) throw new Error("The edited video could not be uploaded; try again.");
            await api.current.render({ data: { ...active, extension: result.extension } });
          }
          setProgress(1); await state.refetch();
        } catch (reason) {
          if (!controller.signal.aborted) {
            const message = reason instanceof Error ? reason.message.slice(0, 500) : "The video job could not be completed.";
            setError(message);
            if (active) { try { await api.current.fail({ data: { ...active, error: message } }); } catch { /* Lease may have moved to another processor. */ } }
          }
        } finally {
          clearInterval(heartbeat); active = null; setBusy(false);
          if (video) { video.pause(); video.removeAttribute("src"); video.load(); }
          if (src) URL.revokeObjectURL(src);
        }
      }
      setEnabled(false); setStatus("Stopped");
    };
    void run();
    return () => { controller.abort(); };
  }, [enabled, session?.user.id, state.data?.allowed]);

  return <Context.Provider value={{ enabled, busy, status, progress, state: state.data, error: error || (state.error instanceof Error ? state.error.message : ""), start, stop }}>{children}</Context.Provider>;
}

export function useTelegramController() {
  const context = useContext(Context); if (!context) throw new Error("Telegram controller missing"); return context;
}