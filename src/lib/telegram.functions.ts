import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { telegramEditSchema } from "./telegram-protocol";

const lease = z.object({ id: z.string().uuid(), leaseId: z.string().uuid() });
const owned = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]);

export const telegramState = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data: role, error } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId).eq("role", "admin").maybeSingle();
  if (error) throw new Error(error.message);
  if (!role) return { allowed: false, jobs: [] };
  const { data, error: jobsError } = await context.supabase.from("telegram_jobs").select("id,state,created_at,error,edits").order("created_at", { ascending: false }).limit(30);
  if (jobsError) throw new Error(jobsError.message);
  return { allowed: true, jobs: data ?? [] };
});

export const claimTelegramJob = owned.inputValidator((input: unknown) => z.object({ leaseId: z.string().uuid() }).parse(input)).handler(async ({ context, data }) => {
  const { requireOperator } = await import("./telegram.server"); await requireOperator(context);
  const { data: jobs, error } = await context.supabase.rpc("claim_telegram_job", { _lease_id: data.leaseId });
  if (error) throw new Error(error.message);
  return jobs?.[0] ?? null;
});

export const renewTelegramJob = owned.inputValidator((input: unknown) => lease.parse(input)).handler(async ({ context, data }) => {
  const { requireOperator } = await import("./telegram.server"); await requireOperator(context);
  const { data: job, error } = await context.supabase.from("telegram_jobs").update({ lease_until: new Date(Date.now() + 90000).toISOString() }).eq("id", data.id).eq("processor_id", context.userId).eq("lease_id", data.leaseId).gte("lease_until", new Date().toISOString()).in("state", ["detecting", "rendering", "sending"]).select("id").maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(job);
});

export const prepareTelegramVideo = owned.inputValidator((input: unknown) => lease.parse(input)).handler(async ({ context, data }) => {
  const { requireOperator, getTelegramFile, BUCKET, browserStorageUrl } = await import("./telegram.server"); await requireOperator(context);
  const { data: job, error } = await context.supabase.from("telegram_jobs").select("*").eq("id", data.id).eq("processor_id", context.userId).eq("lease_id", data.leaseId).gte("lease_until", new Date().toISOString()).in("state", ["detecting", "rendering"]).maybeSingle();
  if (error || !job) throw new Error("This job stopped or moved to another browser.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const path = job.source_path ?? `${job.id}/source.mp4`;
  if (!job.source_path) {
    const bytes = await getTelegramFile(job.file_id, 20 * 1024 * 1024);
    const { error: uploadError } = await supabaseAdmin.storage.from(BUCKET).upload(path, bytes, { contentType: "video/mp4", upsert: true });
    if (uploadError) throw new Error(uploadError.message);
    const { error: updateError } = await context.supabase.from("telegram_jobs").update({ source_path: path }).eq("id", job.id).eq("lease_id", data.leaseId);
    if (updateError) throw new Error(updateError.message);
  }
  const { data: signed, error: signedError } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(path, 3600);
  if (signedError || !signed) throw new Error("The video could not be opened.");
  return { url: browserStorageUrl(signed.signedUrl) };
});

export const completeTelegramDetection = owned.inputValidator((input: unknown) => lease.extend({ edits: z.array(telegramEditSchema).min(1).max(300) }).parse(input)).handler(async ({ context, data }) => {
  const { requireOperator, sendTexts, message } = await import("./telegram.server"); await requireOperator(context);
  const { data: job, error } = await context.supabase.from("telegram_jobs").update({ edits: JSON.parse(JSON.stringify(data.edits)), state: "ready", processor_id: null, lease_id: null, lease_until: null }).eq("id", data.id).eq("lease_id", data.leaseId).eq("processor_id", context.userId).eq("state", "detecting").gte("lease_until", new Date().toISOString()).select("id,chat_id").maybeSingle();
  if (error || !job) throw new Error("This job is no longer with this browser.");
  await sendTexts(job.chat_id, job.id, data.edits);
  await message(job.chat_id, "Copy the full list, change the text inside the quotes and send it back. Do not change the numbers.");
  return { ok: true };
});

export const telegramUploadTarget = owned.inputValidator((input: unknown) => lease.extend({ extension: z.enum(["mp4", "webm"]) }).parse(input)).handler(async ({ context, data }) => {
  const { requireOperator, BUCKET } = await import("./telegram.server"); await requireOperator(context);
  const { data: job } = await context.supabase.from("telegram_jobs").select("id").eq("id", data.id).eq("processor_id", context.userId).eq("lease_id", data.leaseId).eq("state", "rendering").gte("lease_until", new Date().toISOString()).maybeSingle();
  if (!job) throw new Error("The job has stopped.");
  const path = `${job.id}/${data.leaseId}.${data.extension}`;
  const { data: target, error } = await context.supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !target) throw new Error("The edited video could not be stored securely.");
  return { path, token: target.token };
});

export const completeTelegramRender = owned.inputValidator((input: unknown) => lease.extend({ extension: z.enum(["mp4", "webm"]) }).parse(input)).handler(async ({ context, data }) => {
  const { requireOperator, BUCKET, telegramCall } = await import("./telegram.server"); await requireOperator(context);
  const { data: job, error } = await context.supabase.from("telegram_jobs").update({ state: "sending" }).eq("id", data.id).eq("processor_id", context.userId).eq("lease_id", data.leaseId).eq("state", "rendering").gte("lease_until", new Date().toISOString()).select("id,chat_id").maybeSingle();
  if (error || !job) throw new Error("The job has stopped.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const path = `${job.id}/${data.leaseId}.${data.extension}`;
  const { data: blob, error: downloadError } = await supabaseAdmin.storage.from(BUCKET).download(path);
  if (downloadError || !blob || blob.size > 50 * 1024 * 1024) throw new Error("The edited video could not be sent.");
  const form = new FormData(); form.set("chat_id", String(job.chat_id)); form.set("caption", "Your edited video is ready. The original audio is kept; check it before forwarding.");
  const mp4 = data.extension === "mp4"; form.set(mp4 ? "video" : "document", blob, `edited.${data.extension}`);
  if (mp4) form.set("supports_streaming", "true");
  await telegramCall(mp4 ? "sendVideo" : "sendDocument", form);
  const { error: finishError } = await context.supabase.from("telegram_jobs").update({ state: "done", output_path: path, lease_id: null, lease_until: null, processor_id: null }).eq("id", job.id).eq("lease_id", data.leaseId).eq("state", "sending");
  if (finishError) throw new Error(finishError.message);
  return { ok: true };
});

export const failTelegramJob = owned.inputValidator((input: unknown) => lease.extend({ error: z.string().min(1).max(500) }).parse(input)).handler(async ({ context, data }) => {
  const { requireOperator, message } = await import("./telegram.server"); await requireOperator(context);
  const { data: job, error } = await context.supabase.from("telegram_jobs").update({ state: "failed", error: data.error, processor_id: null, lease_id: null, lease_until: null }).eq("id", data.id).eq("processor_id", context.userId).eq("lease_id", data.leaseId).in("state", ["detecting", "rendering", "sending"]).select("chat_id").maybeSingle();
  if (error) throw new Error(error.message);
  if (job) await message(job.chat_id, `${data.error}\nYou can try again by sending a new video.`);
  return { ok: true };
});