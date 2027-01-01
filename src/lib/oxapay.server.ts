import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { CALLBACK_URL, RETURN_URL, paymentSchema, paymentMatches, safePaymentUrl } from "./oxapay";

const jsonHeaders = { "content-type": "application/json", "cache-control": "no-store" };
export const jsonResponse = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: jsonHeaders });

export function localPaymentsReady() {
  return Boolean(process.env["OXAPAY_MERCHANT_API_KEY"] && process.env["SUPABASE_SERVICE_ROLE_KEY"]);
}

// The VPS retains Cloud for private wallet storage. Forward to the fixed Cloud
// origin when it has no privileged database credential; never expose that key.
export function backendOrigin() {
  const value = process.env["OXAPAY_BACKEND_ORIGIN"];
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Invalid payment backend configuration.");
  }
  return url.origin;
}

export async function paymentsReady() {
  if (localPaymentsReady()) return true;
  const origin = backendOrigin();
  if (!origin) return false;
  try {
    const res = await fetch(`${origin}/api/public/oxapay/callback`, { signal: AbortSignal.timeout(10000) });
    const result = z.object({ ready: z.boolean() }).safeParse(await res.json());
    return res.ok && result.success && result.data.ready;
  } catch { return false; }
}

export function validSignature(body: string, signature: string | null, key: string) {
  if (!signature || !/^[a-f\d]{128}$/i.test(signature)) return false;
  const expected = createHmac("sha512", key).update(body).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

async function providerRequest(path: string, body?: object) {
  const key = process.env["OXAPAY_MERCHANT_API_KEY"];
  if (!key) throw new Error("OxaPay is not activated yet.");
  const relayOrigin = process.env["OXAPAY_PROVIDER_ORIGIN"];
  if (relayOrigin && relayOrigin !== "https://screenrecordingeditor.site") throw new Error("Invalid provider relay configuration.");
  const response = await fetch(relayOrigin ? `${relayOrigin}/api/public/oxapay/provider` : `https://api.oxapay.com/v1${path}`, {
    method: relayOrigin || body ? "POST" : "GET",
    headers: relayOrigin ? { authorization: `Bearer ${key}`, "content-type": "application/json" } : { merchant_api_key: key, "content-type": "application/json" },
    ...(relayOrigin ? { body: JSON.stringify({ path, ...(body ? { body } : {}) }) } : body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(relayOrigin ? 30000 : 25000), redirect: "manual",
  });
  const result = z.object({ status: z.number(), data: z.unknown().optional(), message: z.string().optional() }).parse(await response.json());
  if (!response.ok || result.status !== 200) {
    // Provider payloads can include payer details; do not log them or credentials.
    console.error("[payment] Provider rejected request", { httpStatus: response.status, providerStatus: result.status });
    throw new Error(`OxaPay could not process this request (${response.status}). Please try again.`);
  }
  return result.data;
}

const PASS_PRICES: Record<string, number> = { monthly: 1500, six_month: 4900, yearly: 9900, lifetime: 49900 };

export async function createPassInvoice(userId: string, planId: string) {
  // Price is decided on the server from the plan id — never from the client.
  const amountCents = PASS_PRICES[planId];
  if (!amountCents) throw new Error("Invalid pass plan.");
  if (!localPaymentsReady()) throw new Error("OxaPay is not activated yet.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: existing } = await supabaseAdmin.from("user_passes").select("plan_id,expires_at").eq("user_id", userId).maybeSingle();
  if (existing?.plan_id === "lifetime" && !existing.expires_at) throw new Error("You already have a Lifetime Pass — no need to buy another pass.");
  return createInvoice(userId, amountCents, { kind: "pass", planId });
}

export async function createInvoice(userId: string, amountCents: number, opts?: { kind?: string; planId?: string }) {
  if (!localPaymentsReady()) throw new Error("OxaPay is not activated yet.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: order, error } = await supabaseAdmin.from("wallet_payments").insert({ user_id: userId, amount_cents: amountCents, kind: opts?.kind ?? "topup", plan_id: opts?.planId ?? null }).select("id").single();
  if (error || !order) {
    console.error("[payment] Order creation failed", { code: error?.code ?? "missing_order" });
    throw new Error("The payment could not be started.");
  }
  let stage = "provider";
  try {
    const invoice = z.object({ track_id: z.string().regex(/^\d{1,40}$/), payment_url: z.string().url() }).parse(await providerRequest("/payment/invoice", {
      amount: amountCents / 100, currency: "USD", lifetime: 60,
      under_paid_coverage: 0, fee_paid_by_payer: 1, sandbox: false,
      callback_url: CALLBACK_URL, return_url: `${RETURN_URL}&order=${order.id}`,
      order_id: order.id, description: opts?.kind === "pass" ? `Screen Recorder AI ${opts.planId} pass` : "Screen Recorder AI wallet top-up",
    }));
    stage = "checkout_url";
    const url = safePaymentUrl(invoice.payment_url);
    stage = "save_reference";
    const { error: updateError } = await supabaseAdmin.from("wallet_payments").update({ track_id: invoice.track_id }).eq("id", order.id);
    if (updateError) throw new Error("The payment reference could not be saved.");
    return { url, orderId: order.id };
  } catch (error) {
    console.error("[payment] Invoice creation failed", { stage, kind: error instanceof Error ? error.name : "unknown" });
    await supabaseAdmin.from("wallet_payments").update({ status: "failed" }).eq("id", order.id);
    throw error;
  }
}

export async function authenticatedUser(authorization: string | null) {
  if (!authorization?.startsWith("Bearer ")) return null;
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) return null;
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      if (key.startsWith("sb_") && headers.get("authorization") === `Bearer ${key}`) headers.delete("authorization");
      headers.set("apikey", key);
      return fetch(input, { ...init, headers });
    } },
  });
  const { data, error } = await client.auth.getUser(authorization.slice(7));
  return error ? null : data.user?.id ?? null;
}

export async function handleCallback(request: Request) {
  if (Number(request.headers.get("content-length")) > 65536) return new Response("Payload too large", { status: 413 });
  const body = await request.text();
  if (new TextEncoder().encode(body).length > 65536) return new Response("Payload too large", { status: 413 });
  const signature = request.headers.get("hmac");
  if (!signature || !/^[a-f\d]{128}$/i.test(signature)) return new Response("Invalid signature", { status: 401 });
  if (!localPaymentsReady()) {
    const origin = backendOrigin();
    if (!origin) return new Response("Payments are not activated", { status: 503 });
    try {
      const result = await fetch(`${origin}/api/public/oxapay/callback`, {
        method: "POST", headers: { "content-type": "application/json", hmac: signature }, body,
        signal: AbortSignal.timeout(30000), redirect: "manual",
      });
      // Preserve non-200 failures so OxaPay retries rather than losing credit.
      return new Response(result.ok ? "ok" : "Payment confirmation unavailable", { status: result.status >= 300 && result.status < 400 ? 503 : result.status });
    } catch { return new Response("Payment confirmation unavailable", { status: 503 }); }
  }
  const key = process.env["OXAPAY_MERCHANT_API_KEY"];
  if (!key || !validSignature(body, signature, key)) return new Response("Invalid signature", { status: 401 });
  let payment;
  try { payment = paymentSchema.parse(JSON.parse(body)); }
  catch { return new Response("Invalid payment", { status: 400 }); }
  // Paying is not Paid; only confirmed provider invoices can add funds.
  if (payment.status !== "paid") return new Response("ok");
  try {
    const verified = paymentSchema.parse(await providerRequest(`/payment/${payment.track_id}`));
    if (verified.status !== "paid") return new Response("Payment not confirmed", { status: 409 });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: order, error } = await supabaseAdmin.from("wallet_payments").select("id,track_id,amount_cents,currency").eq("id", payment.order_id).single();
    if (error || !order) return new Response("Payment reference unavailable", { status: 503 });
    // Payment Information reports invoice USD, while callback currency can be
    // the paid crypto. Match value/currency against the provider's invoice.
    if (!paymentMatches(verified, order) || verified.track_id !== payment.track_id || verified.order_id !== payment.order_id) {
      return new Response("Payment mismatch", { status: 409 });
    }
    const { error: creditError } = await supabaseAdmin.rpc("confirm_oxapay_payment", {
      _order_id: order.id, _track_id: verified.track_id, _amount_cents: order.amount_cents, _currency: verified.currency,
    });
    if (creditError) return new Response("Payment confirmation unavailable", { status: 503 });
    return new Response("ok");
  } catch { return new Response("Payment confirmation unavailable", { status: 503 }); }
}