import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/oxapay/callback")({
  server: { handlers: {
    GET: async () => {
      const { paymentsReady, jsonResponse } = await import("@/lib/oxapay.server");
      return jsonResponse({ service: "OxaPay payment callback", ready: await paymentsReady() });
    },
    POST: async ({ request }) => {
      const { handleCallback } = await import("@/lib/oxapay.server");
      return handleCallback(request);
    },
  } },
});