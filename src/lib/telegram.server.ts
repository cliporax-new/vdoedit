import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { formatTelegramTexts, parseTelegramTexts, telegramEditSchema } from "./telegram-protocol";

type Db = SupabaseClient<Database>;
export const BUCKET = "telegram-videos";
const GATEWAY = "https://connector-gateway.lovable.dev/telegram";

function keys() {
  const key = process.env['LOVABLE_API_KEY'], connection = process.env['TELEGRAM_API_KEY'];
  if (!key || !connection) throw new Error("Telegram connection is not available.");
  return { key, connection };
}

export function verifyTelegramWebhook(value: string) {
  const expected = createHash("sha256").update(`telegram-webhook:${keys().connection}`).digest("base64url");
  const a = Buffer.from(value), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function telegramCall<T = unknown>(method: string, body: Record<string, unknown> | FormData): Promise<T> {
  const { key, connection } = keys();
  const multipart = body instanceof FormData;
  const response = await fetch(`${GATEWAY}/${method}`, {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "X-Connection-Api-Key": connection, ...(!multipart ? { "Content-Type": "application/json" } : {}) },
    body: multipart ? body : JSON.stringify(body),
  });
  const text = await response.text();
  let data: { ok?: boolean; result?: T; description?: string };
  try { data = JSON.parse(text); } catch { throw new Error(`Telegram HTTP ${response.status}`); }
  if (!response.ok || !data.ok || data.result === undefined) {
    const safe = text.split(key).join("[redacted]").split(connection).join("[redacted]");
    console.error(`Telegram HTTP ${response.status}: ${safe.slice(0, 1000)}`);
    throw new Error(`Telegram HTTP ${response.status}: ${(data.description ?? "Request failed").split(key).join("[redacted]").split(connection).join("[redacted]")}`);
  }
  return data.result;
}

export async function message(chatId: number, text: string) { await telegramCall("sendMessage", { chat_id: chatId, text }); }

export async function requireOperator(context: { supabase: Db; userId: string }) {
  const { data, error } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId).eq("role", "admin").maybeSingle();
  if (error || !data) throw new Error("This account is not approved to run the bot yet.");
}

export function browserStorageUrl(url: string) {
  const browser = import.meta.env['VITE_SUPABASE_URL'];
  if (!browser) throw new Error("Video storage is not available.");
  const result = new URL(url), base = new URL(browser);
  result.protocol = base.protocol; result.host = base.host;
  return result.toString();
}

export async function getTelegramFile(fileId: string, max: number) {
  const file = z.object({ file_path: z.string().regex(/^[a-zA-Z0-9_./-]+$/), file_size: z.number().optional() }).parse(await telegramCall("getFile", { file_id: fileId }));
  if (file.file_path.includes("..") || file.file_path.startsWith("/") || (file.file_size ?? 0) > max) throw new Error("The Telegram file exceeds the size limit.");
  const { key, connection } = keys();
  const response = await fetch(`${GATEWAY}/file/${file.file_path}`, { headers: { Authorization: `Bearer ${key}`, "X-Connection-Api-Key": connection } });
  if (!response.ok || !response.body) throw new Error(`Telegram file HTTP ${response.status}`);
  const reader = response.body.getReader(), parts: Uint8Array[] = []; let size = 0;
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    size += value.byteLength; if (size > max) { await reader.cancel(); throw new Error("The file is too large."); } parts.push(value);
  }
  const bytes = new Uint8Array(size); let offset = 0; for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes;
}

export async function sendTexts(chatId: number, id: string, edits: unknown) {
  const entries = z.array(telegramEditSchema).max(300).parse(edits);
  const text = formatTelegramTexts(id, entries);
  if (text.length <= 3800) await telegramCall("sendMessage", { chat_id: chatId, text, entities: [{ type: "pre", offset: 0, length: text.length }] });
  else { const form = new FormData(); form.set("chat_id", String(chatId)); form.set("caption", "The full list is in this file; edit it and send the .txt file back."); form.set("document", new Blob([text], { type: "text/plain" }), "texts.txt"); await telegramCall("sendDocument", form); }
}

const media = z.object({ file_id: z.string().min(1).max(300), file_size: z.number().int().nonnegative().optional(), mime_type: z.string().max(100).optional(), duration: z.number().nonnegative().optional() });
export const telegramUpdateSchema = z.object({ update_id: z.number().int().nonnegative().safe(), message: z.object({
  chat: z.object({ id: z.number().int().safe(), type: z.string().max(20) }),
  from: z.object({ id: z.number().int().safe(), is_bot: z.boolean().optional() }),
  text: z.string().max(65536).optional(), video: media.optional(), document: media.optional(),
}).optional() });

export async function handleTelegramUpdate(db: Db, update: z.infer<typeof telegramUpdateSchema>) {
  const m = update.message;
  if (!m || m.chat.type !== "private" || m.from.is_bot || m.from.id !== m.chat.id) return;
  const chat = m.chat.id;
  const { data: already } = await db.from("telegram_updates").select("handled_at").eq("update_id", update.update_id).maybeSingle();
  if (already?.handled_at) return;
  if (!already) { const { error } = await db.from("telegram_updates").insert({ update_id: update.update_id, payload: JSON.parse(JSON.stringify(update)) }); if (error && error.code !== "23505") throw new Error(error.message); }
  const { data: job, error: readError } = await db.from("telegram_jobs").select("*").eq("chat_id", chat).neq("state", "cancelled").gte("created_at", new Date(Date.now() - 86400000).toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (readError) throw new Error(readError.message);
  let text = m.text ?? "";
  const command = text.trim().split(/\s/)[0]?.split("@")[0];
  const finish = async () => { const { error } = await db.from("telegram_updates").update({ handled_at: new Date().toISOString() }).eq("update_id", update.update_id); if (error) throw new Error(error.message); };
  if (command === "/start" || command === "/help") {
    await message(chat, 'Send a video (up to 20 MB, 60 seconds). This bot is free for users.\nIn the text list, change the text inside the quotes; do not change VIDEO or the T numbers.\nRendering starts as soon as you send the full edited list.\n/start /texts /status /cancel\nVideos render while the website is open; otherwise the work waits.\nThe video is available to the bot operator for processing.'); await finish(); return;
  }
  if (command === "/cancel") { if (job) await db.from("telegram_jobs").update({ state: "cancelled", lease_until: null }).eq("id", job.id).eq("chat_id", chat); await message(chat, "The current job was cancelled. Send a new video."); await finish(); return; }
  if (command === "/status") {
    const states: Record<string, string> = { queued: "Waiting for its turn to be checked", detecting: "Finding text in the video", ready: "Send the full edited list", render_queued: "Waiting for its turn to render", rendering: "Rendering the edited video", sending: "Sending the video", done: "Video sent", failed: "The job could not be completed" };
    await message(chat, job ? `${states[job.state] ?? job.state}${job.error ? `\n${job.error}` : ""}` : "Send a video first."); await finish(); return;
  }
  if (command === "/texts") { if (job && ["ready", "done"].includes(job.state)) await sendTexts(chat, job.id, job.edits); else await message(chat, "The text list is not ready yet; check /status."); await finish(); return; }
  const attachment = m.video ?? m.document;
  if (attachment && (m.video || attachment.mime_type?.startsWith("video/"))) {
    if ((attachment.file_size ?? 0) > 20 * 1024 * 1024 || (attachment.duration ?? 0) > 60) { await message(chat, "Keep videos up to 20 MB and 60 seconds."); await finish(); return; }
    if (job && ["queued", "detecting", "ready", "render_queued", "rendering", "sending"].includes(job.state)) { await message(chat, "Finish the current video first or send /cancel."); await finish(); return; }
    const { error } = await db.from("telegram_jobs").insert({ chat_id: chat, file_id: attachment.file_id });
    if (error) { if (error.code === "23505") await message(chat, "Finish the current video or send /cancel."); else throw new Error(error.message); }
    else await message(chat, "Video received. I will find the text and send the list while the website is open.");
    await finish(); return;
  }
  if (job && ["ready", "done"].includes(job.state)) {
    if (m.document?.mime_type === "text/plain") text = new TextDecoder().decode(await getTelegramFile(m.document.file_id, 65536));
    try {
      const edits = z.array(telegramEditSchema).parse(job.edits), replacements = parseTelegramTexts(text, job.id, edits);
      if (!Object.keys(replacements).length) await message(chat, "No text was changed; write the new text inside the quotes.");
      else {
        const { error } = await db.from("telegram_jobs").update({ replacements, state: "render_queued", lease_id: null, lease_until: null, processor_id: null, error: "" }).eq("id", job.id).eq("chat_id", chat).in("state", ["ready", "done"]);
        if (error) throw new Error(error.message);
        await message(chat, "Edited list received. I will replace the text in place and send the video automatically.");
      }
    } catch (error) { await message(chat, error instanceof Error ? error.message : "Send the full list again."); }
    await finish(); return;
  }
  await message(chat, "Send a video first or check /status."); await finish();
}