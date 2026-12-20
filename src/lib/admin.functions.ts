import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { adminCreditSchema, adminUsersSchema, adminHistorySchema } from "./admin";

export const adminAccess = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("is_site_admin");
    if (error) throw new Error("Admin access could not be checked. Please retry.");
    return data === true;
  });

export const adminUsers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ search: z.string().max(200), page: z.number().int().min(0).max(100000) }).parse(input))
  .handler(async ({ context, data }) => {
    const result = await context.supabase.rpc("admin_list_users", { _search: data.search, _page: data.page });
    if (result.error) throw new Error("Admin access required, or user list is temporarily unavailable.");
    return adminUsersSchema.parse(result.data);
  });

export const adminHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ userId: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }) => {
    const result = await context.supabase.rpc("admin_user_history", { _user_id: data.userId });
    if (result.error) throw new Error("Wallet history could not be loaded.");
    return adminHistorySchema.parse(result.data);
  });

export const adminCredit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => adminCreditSchema.parse(input))
  .handler(async ({ context, data }) => {
    const result = await context.supabase.rpc("admin_add_wallet_funds", {
      _user_id: data.userId, _amount_cents: data.amountCents, _note: data.note, _request_id: data.requestId,
    });
    if (result.error) throw new Error("Funds could not be confirmed. Retry without changing the amount to avoid a duplicate credit.");
    return z.number().int().parse(result.data);
  });