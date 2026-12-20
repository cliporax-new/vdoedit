import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/telegram/webhook")({
  server: { handlers: {
    GET: () => Response.json({ ok: true }),
    POST: async ({ request }) => {
      const { verifyTelegramWebhook, telegramUpdateSchema, handleTelegramUpdate } = await import("@/lib/telegram.server");
      if (!verifyTelegramWebhook(request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "")) return new Response("Unauthorized", { status: 401 });
      const body = await request.text();
      if (body.length > 100000) return new Response("Too large", { status: 413 });
      let input: unknown; try { input = JSON.parse(body); } catch { return new Response("Invalid JSON", { status: 400 }); }
      const result = telegramUpdateSchema.safeParse(input);
      if (!result.success) return new Response("Invalid update", { status: 400 });
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await handleTelegramUpdate(supabaseAdmin, result.data);
      return Response.json({ ok: true });
    },
  } },
});