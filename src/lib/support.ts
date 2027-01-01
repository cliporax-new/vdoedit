import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

export const SUPPORT_CATEGORIES = [
  { id: "extra_device", label: "Extra device for my pass" },
  { id: "pass", label: "Pass / subscription" },
  { id: "payment", label: "Payment" },
  { id: "other", label: "Other" },
] as const;

export const supportMessageSchema = z.object({
  id: z.string(), is_admin: z.boolean(), body: z.string(), created_at: z.string(),
});
export const supportTicketSchema = z.object({
  id: z.string(), category: z.string(), subject: z.string(), status: z.string(),
  created_at: z.string(), updated_at: z.string(), messages: z.array(supportMessageSchema),
});
export type SupportTicket = z.infer<typeof supportTicketSchema>;
export const adminTicketSchema = supportTicketSchema.extend({
  user_id: z.string(), email: z.string().nullable(),
  pass_plan: z.string().nullable(), pass_expires_at: z.string().nullable(),
  device_limit: z.number(), device_count: z.number(),
});
export type AdminTicket = z.infer<typeof adminTicketSchema>;

export async function createTicket(category: string, subject: string, body: string) {
  const { data, error } = await supabase.rpc("create_support_ticket", {
    _category: category, _subject: subject, _body: body,
  });
  if (error) throw new Error("Your message could not be sent. Please check the text and try again.");
  return data as string;
}
export async function replyTicket(ticketId: string, body: string) {
  const { error } = await supabase.rpc("reply_support_ticket", { _ticket_id: ticketId, _body: body });
  if (error) throw new Error("Your reply could not be sent. Please try again.");
}
export async function myTickets(): Promise<SupportTicket[]> {
  const { data, error } = await supabase.rpc("my_support_tickets");
  if (error) throw error;
  return z.array(supportTicketSchema).parse(data);
}
