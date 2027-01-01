import { createFileRoute, Link } from "@tanstack/react-router";
import { Wallet, Plus, ArrowDownLeft, ArrowUpRight, Film, ShieldCheck, Loader2, RefreshCw, ArrowRight, Clock3, CheckCircle2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SiteHeader } from "@/components/site-header";
import { AuthGate } from "@/components/auth-gate";
import { useSession } from "@/hooks/use-session";
import { useWallet, useTransactions, formatUsd, VIDEO_PRICE_CENTS } from "@/lib/wallet";
import { APP_NAME } from "@/lib/brand";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { paymentAvailability, startTopup } from "@/lib/oxapay.functions";
import { topupAmountCents } from "@/lib/topup-amount";

export const Route = createFileRoute("/wallet")({
  validateSearch: (input: Record<string, unknown>) => {
    const payment = z.enum(["returned", "failed"]).safeParse(input["payment"]);
    const order = z.string().uuid().safeParse(input["order"]);
    return { ...(payment.success ? { payment: payment.data } : {}), ...(order.success ? { order: order.data } : {}) };
  },
  head: () => ({ meta: [
    { title: `Wallet — ${APP_NAME}` },
    { name: "description", content: "Your balance and video payment history. Each upload costs $1; export is free." },
    { property: "og:title", content: `Wallet — ${APP_NAME}` },
    { property: "og:description", content: "Balance, top-ups and $1-per-video charges." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: WalletPage,
});

const LABEL: Record<string, string> = { bonus: "Welcome bonus", video: "Video charge", topup: "Top-up", admin_credit: "Manual credit" };

function WalletPage() {
  const { session, loading } = useSession();
  const wallet = useWallet(session?.user.id), tx = useTransactions(session?.user.id);
  const search = Route.useSearch();
  const queryClient = useQueryClient();
  const availability = useServerFn(paymentAvailability), topup = useServerFn(startTopup);
  const [amount, setAmount] = useState("5"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const config = useQuery({ queryKey: ["payment-availability"], queryFn: () => availability(), enabled: Boolean(session), staleTime: 30000 });
  const amountCents = topupAmountCents(amount);
  const [amountTouched, setAmountTouched] = useState(false);
  const amountError = amountTouched && amountCents === null;
  const payment = useQuery({
    queryKey: ["wallet-payment", session?.user.id, search.order],
    enabled: Boolean(session && search.order),
    queryFn: async () => {
      if (!search.order) return null;
      const result = await supabase.from("wallet_payments").select("id,status,amount_cents").eq("id", search.order).maybeSingle();
      if (result.error) throw result.error;
      return result.data;
    },
    refetchInterval: query => query.state.data?.status === "paid" || query.state.data?.status === "expired" || query.state.data?.status === "failed" ? false : 5000,
  });
  useEffect(() => {
    if (payment.data?.status !== "paid") return;
    void queryClient.invalidateQueries({ queryKey: ["wallet"] });
    void queryClient.invalidateQueries({ queryKey: ["wallet-tx"] });
  }, [payment.data?.status, queryClient]);
  async function addFunds() {
    if (busy) return;
    setError(""); setAmountTouched(true);
    if (amountCents === null) {
      setError("Enter an amount from $1.00 to $1,000.00, with at most two decimal places."); return;
    }
    setBusy(true);
    try {
      const result = await topup({ data: { amountCents } });
      window.location.assign(result.url);
    } catch (error) { setError(error instanceof Error ? error.message : "The payment could not be started."); setBusy(false); }
  }
  if (loading) return <main className="grid min-h-screen place-items-center bg-background"><Loader2 className="size-6 animate-spin text-primary" /></main>;
  if (!session) return <AuthGate />;
  const bal = wallet.data ?? 0;
  return <main className="studio-bg min-h-screen bg-background text-foreground">
    <SiteHeader />
    <div className="mx-auto max-w-5xl px-4 pb-12 pt-8 sm:px-6">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-sm font-bold text-primary">Your account</p><h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Wallet</h1><p className="mt-2 break-all text-sm text-muted-foreground">{session.user.email}</p><p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">Add funds once, then each upload costs $1. Tap-edit text, bars and graph curves, Save, and export free as often as you like.</p></div>
        <Button asChild variant="outline" className="h-11"><Link to="/editor"><Film className="size-4" />Upload video</Link></Button>
      </div>
      {search.payment && <div role="status" className="mb-6 flex flex-wrap items-start gap-3 rounded-lg border border-border bg-panel p-4">
        {payment.data?.status === "paid" ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-primary" /> : <Clock3 className="mt-0.5 size-5 shrink-0 text-muted-foreground" />}
        <p className="min-w-0 flex-1 text-sm leading-6">
          {search.payment === "failed" ? "Payment was cancelled or failed. Your wallet has not been credited." :
            payment.data?.status === "paid" ? `Payment confirmed. ${formatUsd(payment.data.amount_cents)} was added to your wallet.` :
            payment.data?.status === "failed" || payment.data?.status === "expired" ? "This payment was not completed. Start a new top-up below." :
            !search.order ? "Check your balance and history below. Funds appear only after OxaPay confirms payment." :
            payment.isError ? "Payment status is temporarily unavailable. Your payment has not been marked as failed." :
            "Awaiting payment confirmation from OxaPay."}
        </p>
        {search.order && payment.data?.status !== "paid" && <Button variant="outline" size="sm" disabled={payment.isFetching} onClick={() => void payment.refetch()}><RefreshCw className={payment.isFetching ? "size-4 animate-spin" : "size-4"} />Check status</Button>}
      </div>}
      <div className="grid gap-8 lg:grid-cols-[1fr_1.1fr]">
        <section className="min-w-0" aria-labelledby="balance-title">
          <div className="rounded-[1.1rem] border border-[#EAE6F5] bg-white px-6 py-6 shadow-[0_18px_40px_-30px_rgb(76_29_149/0.45)]">
            <h2 id="balance-title" className="flex items-center gap-2 text-sm font-semibold text-secondary-foreground"><Wallet className="size-4" />Available balance</h2>
            {wallet.isError ? <div role="alert" className="mt-4 space-y-3"><p className="text-sm text-destructive">Your balance could not be loaded.</p><Button variant="outline" size="sm" disabled={wallet.isFetching} onClick={() => void wallet.refetch()}><RefreshCw className="size-4" />Retry balance</Button></div> : <>
              <p aria-live="polite" className="mt-3 min-h-16 font-display text-5xl font-bold tracking-tight text-foreground sm:text-6xl">{wallet.isPending ? <span className="text-xl text-muted-foreground">Loading balance…</span> : formatUsd(bal)}</p>
              <p className="mt-3 text-sm text-muted-foreground">{wallet.isPending ? "" : `${Math.floor(bal / VIDEO_PRICE_CENTS)} video uploads available · $1 per upload`}</p>
            </>}
          </div>
          <div className="space-y-3 pt-7">
            <h2 className="font-display text-xl">Add funds</h2>
            {config.data?.ready === false ? <p role="status" className="flex items-start gap-2 rounded-lg border border-border bg-panel p-4 text-sm leading-6"><ShieldCheck className="mt-1 size-4 shrink-0 text-primary" />Online payment is temporarily unavailable. Please try again in a few minutes.</p> : <>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Choose amount">
                {["5", "10", "20"].map(v => <Button key={v} type="button" variant={amount === v ? "default" : "outline"} className="h-11 min-w-20" onClick={() => { setAmount(v); setAmountTouched(false); setError(""); }}>${v}</Button>)}
              </div>
              <label className="block text-sm font-medium" htmlFor="topup-amount">Custom amount (USD)</label>
              <Input id="topup-amount" inputMode="decimal" value={amount} onChange={e => { setAmount(e.target.value); setError(""); }} onBlur={() => setAmountTouched(true)} aria-invalid={amountError} placeholder="5.00" className="h-11" />
              {amountError && <p role="alert" className="text-sm text-destructive">Enter an amount from $1.00 to $1,000.00, with at most two decimal places.</p>}
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <Button type="button" className="h-11 w-full sm:w-auto" disabled={busy || config.isPending} onClick={() => void addFunds()}>{busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}{busy ? "Starting payment…" : `Pay ${amountCents !== null ? formatUsd(amountCents) : ""} with OxaPay`}</Button>
              <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />You will be redirected to OxaPay to pay. Your balance updates automatically after payment is confirmed.</p>
            </>}
          </div>
          <ol className="wallet-how" aria-label="How billing works">
            <li><span>1</span>Add funds with OxaPay</li>
            <li><span>2</span>Upload a video — $1 after preparation</li>
            <li><span>3</span>Detect, tap-edit, Save</li>
            <li><span>4</span>Export &amp; download free, again and again</li>
          </ol>
          <p className="mt-5 border-t border-border pt-4 text-xs leading-5 text-muted-foreground">Each upload costs $1, deducted after preparation. Editing, export and downloads are free for that upload. A new upload costs another $1. No subscription.</p>
        </section>
        <section className="min-w-0 border-t border-border pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0" aria-labelledby="history-title">
          <div className="mb-4 flex items-center justify-between gap-2"><h2 id="history-title" className="font-display text-xl">Transactions</h2><Button type="button" variant="ghost" size="icon" aria-label="Refresh transactions" title="Refresh transactions" disabled={tx.isFetching} onClick={() => { void tx.refetch(); void wallet.refetch(); }}><RefreshCw className={tx.isFetching ? "size-4 animate-spin" : "size-4"} /></Button></div>
          {tx.isPending ? <p role="status" className="py-10 text-sm text-muted-foreground">Loading transactions…</p> : tx.isError ? <div role="alert" className="space-y-3 py-6"><p className="flex items-center gap-2 text-sm text-destructive"><AlertCircle className="size-4" />Transactions could not be loaded.</p><Button variant="outline" size="sm" disabled={tx.isFetching} onClick={() => void tx.refetch()}>Retry transactions</Button></div> : tx.data?.length ? <ul className="divide-y divide-border">
            {tx.data.map(t => <li key={t.id} className="flex items-center gap-3 py-4">
              <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${t.amount_cents > 0 ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}>{t.amount_cents > 0 ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}</span>
              <span className="min-w-0 flex-1"><span className="block text-sm">{LABEL[t.kind] ?? t.kind}</span><span className="mt-1 block text-xs text-muted-foreground">{new Date(t.created_at).toLocaleString()}</span></span>
              <span className={`shrink-0 font-mono text-sm ${t.amount_cents > 0 ? "text-primary" : ""}`}>{t.amount_cents > 0 ? "+" : "−"}{formatUsd(Math.abs(t.amount_cents))}</span>
            </li>)}
          </ul> : <div className="flex min-h-64 flex-col items-center justify-center gap-3 border-y border-border text-center"><Wallet className="size-8 text-muted-foreground" strokeWidth={1.5} /><h3 className="font-medium">No transactions yet</h3><p className="max-w-xs text-sm text-muted-foreground">Completed top-ups and video charges will appear here.</p></div>}
        </section>
      </div>
    </div>
  </main>;
}
