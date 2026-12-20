import { z } from "zod";

export const PAYMENT_ORIGIN = "https://screenrecordingeditor.site";
export const CALLBACK_URL = `${PAYMENT_ORIGIN}/api/public/oxapay/callback`;
export const RETURN_URL = `${PAYMENT_ORIGIN}/wallet?payment=returned`;
export const topupSchema = z.object({ amountCents: z.number().int().min(100).max(100000) });
export const paymentSchema = z.object({
  track_id: z.string().regex(/^\d{1,40}$/),
  order_id: z.string().uuid(),
  status: z.string().min(1).max(40).transform(s => s.toLowerCase()),
  type: z.literal("invoice"),
  amount: z.number().positive().max(10000),
  currency: z.string().min(1).max(12),
});

export function paymentMatches(payment: z.infer<typeof paymentSchema>, order: {
  id: string; track_id: string | null; amount_cents: number; currency: string;
}) {
  return payment.order_id === order.id && payment.track_id === order.track_id &&
    payment.currency === order.currency && Math.abs(payment.amount * 100 - order.amount_cents) < 0.001;
}

export function safePaymentUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.hostname !== "pay.oxapay.com" || url.username || url.password || url.port) {
    throw new Error("OxaPay returned an invalid checkout address.");
  }
  return url.href;
}