import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

export const PASS_PLANS = [
  { id: "monthly", name: "Monthly Pass", priceCents: 1500, days: 30, validity: "1 month", blurb: "Unlimited uploads for 30 days", popular: false },
  { id: "six_month", name: "6 Months Pass", priceCents: 4900, days: 182, validity: "6 months", blurb: "Unlimited uploads for 6 months", popular: false },
  { id: "yearly", name: "Yearly Pass", priceCents: 9900, days: 365, validity: "1 year", blurb: "Unlimited uploads for a full year", popular: true },
  { id: "lifetime", name: "Lifetime Pass", priceCents: 49900, days: null, validity: "Lifetime", blurb: "Unlimited uploads, forever", popular: false },
] as const;
export type PassPlanId = (typeof PASS_PLANS)[number]["id"];
export const passPlan = (id: string | null | undefined) => PASS_PLANS.find(p => p.id === id) ?? null;
export const passPlanSchema = z.enum(["monthly", "six_month", "yearly", "lifetime"]);

export const deviceSchema = z.object({
  id: z.string(), label: z.string(), created_at: z.string(), last_seen_at: z.string(),
});
export const myPassSchema = z.object({
  active: z.boolean(),
  plan_id: z.string().nullable(),
  starts_at: z.string().optional(),
  expires_at: z.string().nullable(),
  device_limit: z.number(),
  devices: z.array(deviceSchema),
  allowed: z.boolean().optional(),
});
export type MyPass = z.infer<typeof myPassSchema>;

/** Stable per-browser device id for the pass device limit. */
export function getDeviceId(): string {
  const KEY = "sre-device-id";
  try {
    let id = localStorage.getItem(KEY);
    if (!id || id.length < 8) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return "device-unavailable";
  }
}
export function getDeviceLabel(): string {
  try {
    const ua = navigator.userAgent;
    const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome"
      : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
    const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone/iPad"
      : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Device";
    return `${browser} on ${os}`;
  } catch { return "Device"; }
}

export function useMyPass(userId: string | undefined) {
  return useQuery({
    queryKey: ["my-pass", userId],
    enabled: !!userId,
    staleTime: 30000,
    retry: false,
    queryFn: async (): Promise<MyPass> => {
      const { data, error } = await supabase.rpc("get_my_pass");
      if (error) throw error;
      return myPassSchema.parse(data);
    },
  });
}

/** Registers this device for an active pass (first device wins) or reports blocked. */
export async function registerThisDevice(): Promise<MyPass> {
  const { data, error } = await supabase.rpc("register_pass_device", {
    _device_id: getDeviceId(), _label: getDeviceLabel(),
  });
  if (error) throw error;
  return myPassSchema.parse(data);
}

export async function buyPassWithWallet(plan: PassPlanId) {
  const { data, error } = await supabase.rpc("buy_pass_wallet", {
    _plan: plan, _device_id: getDeviceId(), _label: getDeviceLabel(),
  });
  if (error) {
    throw new Error(error.message.includes("INSUFFICIENT_BALANCE")
      ? "Your wallet balance is not enough for this pass. Add funds or pay with OxaPay."
      : error.message.includes("ALREADY_LIFETIME")
        ? "You already have a Lifetime Pass — no need to buy another pass."
        : "The pass could not be activated. Please try again.");
  }
  return data as { plan_id: string; expires_at: string | null; balance_cents: number };
}

export function passExpiryLabel(pass: MyPass | undefined): string {
  if (!pass?.active) return "No active pass";
  if (!pass.expires_at) return "Lifetime — never expires";
  const days = Math.ceil((new Date(pass.expires_at).getTime() - Date.now()) / 86400000);
  return `Valid until ${new Date(pass.expires_at).toLocaleDateString()} (${days} day${days === 1 ? "" : "s"} left)`;
}
