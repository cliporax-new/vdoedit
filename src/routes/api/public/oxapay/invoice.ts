import { createFileRoute } from "@tanstack/react-router";
import { topupSchema } from "@/lib/oxapay";

export const Route = createFileRoute("/api/public/oxapay/invoice")({
  server: { handlers: {
    POST: async ({ request }) => {
      const { authenticatedUser, createInvoice, localPaymentsReady, jsonResponse } = await import("@/lib/oxapay.server");
      if (Number(request.headers.get("content-length")) > 1024) return jsonResponse({ error: "Payload too large" }, 413);
      const userId = await authenticatedUser(request.headers.get("authorization"));
      if (!userId) return jsonResponse({ error: "Sign in required" }, 401);
      if (!localPaymentsReady()) return jsonResponse({ error: "Payments are not activated" }, 503);
      const body = await request.text();
      if (body.length > 1024) return jsonResponse({ error: "Payload too large" }, 413);
      let input;
      try { input = topupSchema.parse(JSON.parse(body)); }
      catch { return jsonResponse({ error: "Invalid amount" }, 400); }
      try { return jsonResponse(await createInvoice(userId, input.amountCents)); }
      catch { return jsonResponse({ error: "The payment could not be started" }, 503); }
    },
  } },
});