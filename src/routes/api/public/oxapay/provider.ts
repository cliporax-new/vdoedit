import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/oxapay/provider")({
  server: { handlers: {
    POST: async ({ request }) => {
      const { handleProviderRelay } = await import("@/lib/oxapay-provider.server");
      return handleProviderRelay(request);
    },
  } },
});