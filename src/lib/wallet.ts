import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export { VIDEO_PRICE_CENTS } from "@/lib/paid-upload";

export const formatUsd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export function useWallet(userId: string | undefined) {
  return useQuery({
    queryKey: ["wallet", userId],
    enabled: !!userId,
    staleTime: 30000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("wallets").select("balance_cents").abortSignal(AbortSignal.timeout(15000)).maybeSingle();
      if (error) throw error;
      return data?.balance_cents ?? 0;
    },
  });
}

export function useTransactions(userId: string | undefined) {
  return useQuery({
    queryKey: ["wallet-tx", userId],
    enabled: !!userId,
    staleTime: 30000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("wallet_transactions").select("id,amount_cents,kind,created_at").order("created_at", { ascending: false }).limit(50).abortSignal(AbortSignal.timeout(15000));
      if (error) throw error;
      return data;
    },
  });
}

/** Charges $1 for this upload (or $0 with an active pass on this device);
 * repeated calls with the same ref are free. */
export async function chargeVideo(ref: string, opts?: { deviceId?: string; useWallet?: boolean }) {
  const { getDeviceId } = await import("@/lib/pass");
  const { data, error } = await supabase.rpc("charge_video", {
    _ref: ref, _device_id: opts?.deviceId ?? getDeviceId(), _use_wallet: opts?.useWallet ?? false,
  });
  if (error) throw new Error(error.message.includes("DEVICE_BLOCKED")
    ? "Your pass is active on another device. A pass works on 1 device only — request an extra device from Support, or pay $1 from your wallet on this device."
    : error.message.includes("INSUFFICIENT_BALANCE") ? "Your wallet needs at least $1.00 to upload this video. Add funds in Wallet, or buy a pass for unlimited uploads."
    : "The upload payment could not be confirmed. Retry this same recording; it will not be charged twice.");
  return data as number;
}
