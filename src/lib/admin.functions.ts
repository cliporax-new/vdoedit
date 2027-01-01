import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { adminCreditSchema, adminAdjustSchema, adminUsersSchema, adminHistorySchema, validateWalletAdjustment, signedAdjustmentCents } from "./admin";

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
/**
 * Owner-only wallet adjustment: add or deduct. The underlying RPC is the same
 * atomic, audited, idempotent (requestId) admin RPC used for manual credits;
 * a deduction passes a negative amount after a server-side balance check so
 * the balance can never go below zero. Normal users are rejected by the RPC's
 * own admin check, exactly like manual credits.
 */
export const adminAdjust = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => adminAdjustSchema.parse(input))
  .handler(async ({ context, data }) => {
    if (data.direction === "deduct") {
      if (!data.email) throw new Error("This account has no email, so its balance cannot be verified for a deduction.");
      const list = await context.supabase.rpc("admin_list_users", { _search: data.email, _page: 0 });
      if (list.error) throw new Error("Admin access required, or the balance could not be verified.");
      const parsed = adminUsersSchema.parse(list.data);
      const target = parsed.users.find(u => u.id === data.userId);
      if (!target) throw new Error("User not found, so no deduction was made.");
      const problem = validateWalletAdjustment(target.balance_cents, data.amountCents, data.direction);
      if (problem) throw new Error(problem);
    } else {
      const problem = validateWalletAdjustment(0, data.amountCents, data.direction);
      if (problem) throw new Error(problem);
    }
    const result = await context.supabase.rpc("admin_add_wallet_funds", {
      _user_id: data.userId,
      _amount_cents: signedAdjustmentCents(data.amountCents, data.direction),
      _note: data.note, _request_id: data.requestId,
    });
    if (result.error) throw new Error(data.direction === "deduct"
      ? "Deduction could not be confirmed. Retry without changing the amount to avoid a duplicate deduction."
      : "Funds could not be confirmed. Retry without changing the amount to avoid a duplicate credit.");
    const balance = z.number().int().parse(result.data);
    if (balance < 0) throw new Error("Balance check failed after adjustment. Please verify this wallet before further changes.");
    return balance;
  });

export const adminPassAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    userId: z.string().uuid(),
    action: z.enum(["grant", "revoke", "set_limit", "remove_device"]),
    plan: z.enum(["monthly", "six_month", "yearly", "lifetime"]).optional(),
    limit: z.number().int().min(1).max(20).optional(),
    deviceRowId: z.string().uuid().optional(),
  }).parse(input))
  .handler(async ({ context, data }) => {
    const rpc = data.action === "grant" ? context.supabase.rpc("admin_grant_pass", { _user_id: data.userId, _plan: data.plan ?? "monthly" })
      : data.action === "revoke" ? context.supabase.rpc("admin_revoke_pass", { _user_id: data.userId })
      : data.action === "set_limit" ? context.supabase.rpc("admin_set_device_limit", { _user_id: data.userId, _limit: data.limit ?? 1 })
      : context.supabase.rpc("admin_remove_device", { _user_id: data.userId, _device_row_id: data.deviceRowId ?? data.userId });
    const result = await rpc;
    if (result.error) throw new Error("Admin pass action failed. Check admin access and try again.");
    return { ok: true };
  });

export const adminUserPass = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ userId: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }) => {
    const result = await context.supabase.rpc("admin_user_pass", { _user_id: data.userId });
    if (result.error) throw new Error("Pass details could not be loaded.");
    const { myPassSchema } = await import("./pass");
    return myPassSchema.parse(result.data);
  });

export const adminTickets = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ status: z.enum(["", "open", "answered", "closed"]) }).parse(input))
  .handler(async ({ context, data }) => {
    const result = await context.supabase.rpc("admin_support_tickets", { _status: data.status });
    if (result.error) throw new Error("Support tickets could not be loaded.");
    const { adminTicketSchema } = await import("./support");
    return z.array(adminTicketSchema).parse(result.data);
  });

export const adminTicketStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    ticketId: z.string().uuid(), status: z.enum(["open", "answered", "closed"]),
  }).parse(input))
  .handler(async ({ context, data }) => {
    const result = await context.supabase.rpc("admin_set_ticket_status", { _ticket_id: data.ticketId, _status: data.status });
    if (result.error) throw new Error("Ticket status could not be changed.");
    return { ok: true };
  });
