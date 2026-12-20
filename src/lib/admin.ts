import { z } from "zod";

export const adminCreditSchema = z.object({
  userId: z.string().uuid(),
  amountCents: z.number().int().min(1).max(100000),
  note: z.string().trim().min(1).max(300),
  requestId: z.string().uuid(),
});
export function manualCreditCents(value: string): number | null {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const [whole = "0", fraction = ""] = value.trim().split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents >= 1 && cents <= 100000 ? cents : null;
}
export const adminUserSchema = z.object({
  id: z.string().uuid(), email: z.string().nullable(), created_at: z.string(),
  last_sign_in_at: z.string().nullable(), balance_cents: z.number().int(),
});
export type AdminUser = z.infer<typeof adminUserSchema>;
export const adminUsersSchema = z.object({ users: z.array(adminUserSchema), total: z.number() });
export const adminHistorySchema = z.array(z.object({
  id: z.string().uuid(), amount_cents: z.number(), kind: z.string(), created_at: z.string(), note: z.string().nullable(),
}));