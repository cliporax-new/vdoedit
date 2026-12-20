import { z } from "zod";
import type { Edit } from "./text-edit";

const box = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().positive().max(1), h: z.number().positive().max(1) });
export const telegramEditSchema = box.extend({
  id: z.string().regex(/^T\d{4}$/), original: z.string().max(500), replacement: z.string().max(500),
  start: z.number().min(0).max(60), end: z.number().min(0).max(60), t0: z.number().min(0).max(60),
  bg: z.string().regex(/^#[a-fA-F0-9]{6}$/), fg: z.string().regex(/^#[a-fA-F0-9]{6}$/),
  enabled: z.boolean(), bold: z.boolean(), weight: z.number().min(300).max(800).optional(), context: box.optional(),
});

export function formatTelegramTexts(id: string, edits: Pick<Edit, "id" | "original">[]) {
  return [`VIDEO: ${id}`, ...edits.map(e => `${e.id} | ${JSON.stringify(e.original)}`)].join("\n");
}

export function parseTelegramTexts(text: string, id: string, edits: Pick<Edit, "id" | "original">[]) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.shift()?.trim() !== `VIDEO: ${id}`) throw new Error("Send the full list for this video; do not change the VIDEO line.");
  const originals = new Map(edits.map(e => [e.id, e.original]));
  const seen = new Map<string, string>();
  for (const line of lines) {
    const match = /^(T\d{4})\s*\|\s*(.*)$/.exec(line.trim());
    const row = match?.[1], content = match?.[2];
    if (!row || content === undefined || !originals.has(row) || seen.has(row)) throw new Error("Numbers were changed or duplicated; get the full list with /texts.");
    let value: unknown;
    try { value = JSON.parse(content); } catch { throw new Error('Keep the quotes, like T0001 | "US".'); }
    if (typeof value !== "string" || value.length > 500) throw new Error("Keep each text under 500 characters.");
    seen.set(row, value);
  }
  if (seen.size !== originals.size) throw new Error("Send the full list; do not remove any numbered line.");
  return Object.fromEntries([...seen].filter(([row, value]) => value !== originals.get(row)));
}

export function applyTelegramReplacements(edits: Edit[], replacements: Record<string, string>) {
  return edits.map(e => ({ ...e, replacement: replacements[e.id] ?? e.original, enabled: Object.hasOwn(replacements, e.id) && replacements[e.id] !== e.original }));
}