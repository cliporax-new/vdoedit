import { afterEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { CALLBACK_URL, RETURN_URL, paymentMatches, paymentSchema, safePaymentUrl, topupSchema } from "../lib/oxapay";
import { handleCallback, validSignature } from "../lib/oxapay.server";

const orderId = "12345678-1234-4234-8234-123456789012";
const key = "non-secret-unit-test-fixture";
const invoice = { order_id: orderId, track_id: "12345", type: "invoice", status: "Paid", amount: 5, currency: "USD" };
const db = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: db }));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("OxaPay payment security", () => {
  it("uses the owner's HTTPS callback and wallet return URLs", () => {
    expect(CALLBACK_URL).toBe("https://screenrecordingeditor.site/api/public/oxapay/callback");
    expect(RETURN_URL).toBe("https://screenrecordingeditor.site/wallet?payment=returned");
  });
  it("verifies the SHA-512 signature of the untouched raw body", () => {
    const body = JSON.stringify(invoice);
    const signature = createHmac("sha512", key).update(body).digest("hex");
    expect(validSignature(body, signature, key)).toBe(true);
    expect(validSignature(body + " ", signature, key)).toBe(false);
    expect(validSignature(body, signature, "wrong-key")).toBe(false);
    expect(validSignature(body, "fake", key)).toBe(false);
  });
  it("rejects callbacks without a signature before processing", async () => {
    expect((await handleCallback(new Request(CALLBACK_URL, { method: "POST", body: JSON.stringify(invoice) }))).status).toBe(401);
  });
  it("does not acknowledge an unprocessed signed callback before activation", async () => {
    vi.stubEnv("OXAPAY_MERCHANT_API_KEY", ""); vi.stubEnv("OXAPAY_BACKEND_ORIGIN", "");
    const body = JSON.stringify(invoice);
    const res = await handleCallback(new Request(CALLBACK_URL, { method: "POST", body, headers: { hmac: createHmac("sha512", key).update(body).digest("hex") } }));
    expect(res.status).toBe(503);
  });
  it("keeps a redirected callback unconfirmed and uses Worker-compatible redirect handling", async () => {
    vi.stubEnv("OXAPAY_MERCHANT_API_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("OXAPAY_BACKEND_ORIGIN", "https://payments.example.com");
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 302 }));
    vi.stubGlobal("fetch", fetchMock);
    const body = JSON.stringify(invoice);
    const res = await handleCallback(new Request(CALLBACK_URL, { method: "POST", body, headers: { hmac: createHmac("sha512", key).update(body).digest("hex") } }));
    expect(res.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledWith("https://payments.example.com/api/public/oxapay/callback", expect.objectContaining({ redirect: "manual", body }));
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it("Paying does not credit a wallet or call the provider", async () => {
    vi.stubEnv("OXAPAY_MERCHANT_API_KEY", key); vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fixture");
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    const body = JSON.stringify({ ...invoice, status: "Paying" });
    const res = await handleCallback(new Request(CALLBACK_URL, { method: "POST", body, headers: { hmac: createHmac("sha512", key).update(body).digest("hex") } }));
    expect(res.status).toBe(200); expect(await res.text()).toBe("ok"); expect(fetchMock).not.toHaveBeenCalled();
  });
  it("matches exact invoice, owner order, currency and requested amount", () => {
    const parsed = paymentSchema.parse(invoice), order = { id: orderId, track_id: "12345", amount_cents: 500, currency: "USD" };
    expect(paymentMatches(parsed, order)).toBe(true);
    expect(paymentMatches({ ...parsed, amount: 4.99 }, order)).toBe(false);
    expect(paymentMatches({ ...parsed, currency: "USDT" }, order)).toBe(false);
    expect(paymentMatches({ ...parsed, order_id: "another-order" }, order)).toBe(false);
    expect(paymentMatches({ ...parsed, track_id: "54321" }, order)).toBe(false);
  });
  it("only permits HTTPS OxaPay checkout links", () => {
    expect(safePaymentUrl("https://pay.oxapay.com/123/456")).toBe("https://pay.oxapay.com/123/456");
    expect(() => safePaymentUrl("https://pay.oxapay.com.evil.example/checkout")).toThrow();
    expect(() => safePaymentUrl("http://pay.oxapay.com/checkout")).toThrow();
  });
  it("bounds top-ups to $1 through $1000 in whole cents", () => {
    expect(topupSchema.safeParse({ amountCents: 100 }).success).toBe(true);
    expect(topupSchema.safeParse({ amountCents: 99 }).success).toBe(false);
    expect(topupSchema.safeParse({ amountCents: 100000 }).success).toBe(true);
    expect(topupSchema.safeParse({ amountCents: 100001 }).success).toBe(false);
    expect(topupSchema.safeParse({ amountCents: 100.5 }).success).toBe(false);
  });
  it("verified Paid callbacks call the atomic credit with exactly the stored $5", async () => {
    vi.stubEnv("OXAPAY_MERCHANT_API_KEY", key); vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fixture");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 200, data: invoice }))));
    db.from.mockReturnValue({ select: () => ({ eq: () => ({ single: async () => ({
      data: { id: orderId, track_id: "12345", amount_cents: 500, currency: "USD" }, error: null,
    }) }) }) });
    db.rpc.mockResolvedValue({ data: true, error: null });
    const body = JSON.stringify(invoice);
    const res = await handleCallback(new Request(CALLBACK_URL, { method: "POST", body, headers: { hmac: createHmac("sha512", key).update(body).digest("hex") } }));
    expect(res.status).toBe(200); expect(await res.text()).toBe("ok");
    expect(db.rpc).toHaveBeenCalledWith("confirm_oxapay_payment", {
      _order_id: orderId, _track_id: "12345", _amount_cents: 500, _currency: "USD",
    });
  });
  it("a duplicate confirmation acknowledged by the atomic RPC adds no second credit", async () => {
    vi.stubEnv("OXAPAY_MERCHANT_API_KEY", key); vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fixture");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 200, data: invoice }))));
    db.from.mockReturnValue({ select: () => ({ eq: () => ({ single: async () => ({
      data: { id: orderId, track_id: "12345", amount_cents: 500, currency: "USD" }, error: null,
    }) }) }) });
    db.rpc.mockResolvedValue({ data: false, error: null });
    const body = JSON.stringify(invoice);
    const res = await handleCallback(new Request(CALLBACK_URL, { method: "POST", body, headers: { hmac: createHmac("sha512", key).update(body).digest("hex") } }));
    expect(res.status).toBe(200); expect(await res.text()).toBe("ok"); expect(db.rpc).toHaveBeenCalledTimes(1);
  });
  it("a Paid callback cannot credit an invoice with a different provider amount", async () => {
    vi.stubEnv("OXAPAY_MERCHANT_API_KEY", key); vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fixture");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 200, data: { ...invoice, amount: 4 } }))));
    db.from.mockReturnValue({ select: () => ({ eq: () => ({ single: async () => ({
      data: { id: orderId, track_id: "12345", amount_cents: 500, currency: "USD" }, error: null,
    }) }) }) });
    const body = JSON.stringify(invoice);
    const res = await handleCallback(new Request(CALLBACK_URL, { method: "POST", body, headers: { hmac: createHmac("sha512", key).update(body).digest("hex") } }));
    expect(res.status).toBe(409); expect(db.rpc).not.toHaveBeenCalled();
  });
});