import { afterEach, describe, expect, it, vi } from "vitest";
import { handleProviderRelay, providerEnvelope } from "@/lib/oxapay-provider.server";
import { CALLBACK_URL, RETURN_URL } from "@/lib/oxapay";

const key = "unit-test-only-merchant";
const id = "12345678-1234-4234-8234-123456789012";
const body = { amount: 1, currency: "USD", lifetime: 60, under_paid_coverage: 0, fee_paid_by_payer: 1, sandbox: false, callback_url: CALLBACK_URL, return_url: `${RETURN_URL}&order=${id}`, order_id: id, description: "Screen Recorder AI wallet top-up" };
const request = (payload: unknown, credential = key) => new Request("https://screenrecordingeditor.site/api/public/oxapay/provider", { method: "POST", headers: { authorization: `Bearer ${credential}` }, body: JSON.stringify(payload) });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
describe("Dedicated payment provider relay", () => {
  it("rejects unauthenticated calls without contacting OxaPay", async () => {
    vi.stubEnv("OXAPAY_MERCHANT_API_KEY", key);
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    expect((await handleProviderRelay(request({ path: "/payment/invoice", body }, "wrong"))).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("allows the exact $1 invoice but rejects other endpoints, amounts and callback destinations", () => {
    expect(providerEnvelope.safeParse({ path: "/payment/invoice", body }).success).toBe(true);
    expect(providerEnvelope.safeParse({ path: "/payment/invoice", body: { ...body, amount: 0.99 } }).success).toBe(false);
    expect(providerEnvelope.safeParse({ path: "/payment/invoice", body: { ...body, callback_url: "https://evil.example" } }).success).toBe(false);
    expect(providerEnvelope.safeParse({ path: "/payout/send", body }).success).toBe(false);
    expect(providerEnvelope.safeParse({ path: "https://evil.example" }).success).toBe(false);
  });
  it("uses only the fixed OxaPay address and preserves upstream rate-limit failures", async () => {
    vi.stubEnv("OXAPAY_MERCHANT_API_KEY", key); vi.stubEnv("OXAPAY_PROVIDER_ORIGIN", "");
    const fetch = vi.fn().mockResolvedValue(new Response('{"status":429}', { status: 429 })); vi.stubGlobal("fetch", fetch);
    expect((await handleProviderRelay(request({ path: "/payment/invoice", body }))).status).toBe(429);
    expect(fetch).toHaveBeenCalledWith("https://api.oxapay.com/v1/payment/invoice", expect.objectContaining({ method: "POST", redirect: "manual", body: JSON.stringify(body) }));
  });
  it("cannot loop through another relay", async () => {
    vi.stubEnv("OXAPAY_MERCHANT_API_KEY", key); vi.stubEnv("OXAPAY_PROVIDER_ORIGIN", "https://screenrecordingeditor.site");
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    expect((await handleProviderRelay(request({ path: "/payment/12345" }))).status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
  });
});