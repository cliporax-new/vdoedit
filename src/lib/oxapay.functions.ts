import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { topupSchema } from "./oxapay";
import { passPlanSchema } from "./pass";

export const paymentAvailability = createServerFn({ method: "GET" }).handler(async () => {
  const { paymentsReady } = await import("./oxapay.server");
  return { ready: await paymentsReady() };
});

export const startTopup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => topupSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { localPaymentsReady, backendOrigin, createInvoice } = await import("./oxapay.server");
    if (localPaymentsReady()) return createInvoice(context.userId, data.amountCents);
    const origin = backendOrigin();
    if (!origin) throw new Error("OxaPay is not activated yet.");
    const { getRequest } = await import("@tanstack/react-start/server");
    const authorization = getRequest().headers.get("authorization");
    if (!authorization) throw new Error("Please sign in again.");
    const response = await fetch(`${origin}/api/public/oxapay/invoice`, {
      method: "POST", headers: { authorization, "content-type": "application/json" },
      body: JSON.stringify(data), signal: AbortSignal.timeout(30000), redirect: "manual",
    });
    if (!response.ok) throw new Error("The payment could not be started. Please try again later.");
    const { z } = await import("zod");
    return z.object({ url: z.string().url(), orderId: z.string().uuid() }).parse(await response.json());
  });
export const startPass = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => passPlanSchema.parse((input as { plan?: unknown })?.plan ?? input))
  .handler(async ({ context, data: plan }) => {
    const { createPassInvoice } = await import("./oxapay.server");
    return createPassInvoice(context.userId, plan);
  });
