import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { CALLBACK_URL, RETURN_URL } from "./oxapay";

const invoiceBody = z.object({
  amount: z.number().min(1).max(1000).refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 0.001),
  currency: z.literal("USD"), lifetime: z.literal(60),
  under_paid_coverage: z.literal(0), fee_paid_by_payer: z.literal(1), sandbox: z.literal(false),
  callback_url: z.literal(CALLBACK_URL),
  return_url: z.string().refine(url => url.startsWith(`${RETURN_URL}&order=`) && z.string().uuid().safeParse(url.slice(`${RETURN_URL}&order=`.length)).success),
  order_id: z.string().uuid(), description: z.literal("Screen Recorder AI wallet top-up"),
}).strict();
export const providerEnvelope = z.union([
  z.object({ path: z.literal("/payment/invoice"), body: invoiceBody }).strict(),
  z.object({ path: z.string().regex(/^\/payment\/\d{1,40}$/) }).strict(),
]);

// Only the private Cloud service can call this endpoint. It has no wallet or
// privileged database access; it only connects to OxaPay from the dedicated VPS.
export async function handleProviderRelay(request: Request) {
  const key = process.env["OXAPAY_MERCHANT_API_KEY"];
  const authorization = request.headers.get("authorization");
  const supplied = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
  if (!key || !supplied) return new Response("Unauthorized", { status: 401 });
  const a = Buffer.from(key), b = Buffer.from(supplied);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return new Response("Unauthorized", { status: 401 });
  if (process.env["OXAPAY_PROVIDER_ORIGIN"]) return new Response("Relay unavailable", { status: 503 });
  if (Number(request.headers.get("content-length")) > 4096) return new Response("Payload too large", { status: 413 });
  const raw = await request.text();
  if (raw.length > 4096) return new Response("Payload too large", { status: 413 });
  let input;
  try { input = providerEnvelope.parse(JSON.parse(raw)); }
  catch { return new Response("Invalid request", { status: 400 }); }
  try {
    const body = "body" in input ? input.body : undefined;
    const res = await fetch(`https://api.oxapay.com/v1${input.path}`, {
      method: body ? "POST" : "GET", headers: { merchant_api_key: key, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(25000), redirect: "manual",
    });
    if (res.status >= 300 && res.status < 400) return new Response("Provider unavailable", { status: 503 });
    return new Response(await res.text(), { status: res.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch { return new Response("Provider unavailable", { status: 503 }); }
}