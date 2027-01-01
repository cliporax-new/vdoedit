import { createFileRoute, Link } from "@tanstack/react-router";
import { Wallet, Plus, ArrowDownLeft, ArrowUpRight, Film, ShieldCheck, Loader2, RefreshCw, ArrowRight, Clock3, CheckCircle2, AlertCircle, Ticket, MonitorSmartphone, Infinity as InfinityIcon, Headset } from "lucide-react";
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
import { paymentAvailability, startTopup, startPass } from "@/lib/oxapay.functions";
import { PASS_PLANS, useMyPass, passPlan, passExpiryLabel, buyPassWithWallet, registerThisDevice, getDeviceId, type PassPlanId } from "@/lib/pass";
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

const LABEL: Record<string, string> = { bonus: "Welcome bonus", video: "Video charge", topup: "Top-up", admin_credit: "Manual credit", pass_video: "Pass upload (unlimited)", pass_purchase: "Pass purchase", pass_grant: "Pass added by support" };

function WalletPage() {
  const { session, loading } = useSession();
  const wallet = useWallet(session?.user.id), tx = useTransactions(session?.user.id);
  const search = Route.useSearch();
  const queryClient = useQueryClient();
  const availability = useServerFn(paymentAvailability), topup = useServerFn(startTopup), passCheckout = useServerFn(startPass);
  const myPass = useMyPass(session?.user.id);
  const [passBusy, setPassBusy] = useState(""), [passError, setPassError] = useState(""), [passMsg, setPassMsg] = useState(""), [deviceState, setDeviceState] = useState<boolean | null>(null);
  const [amount, setAmount] = useState("2"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const config = useQuery({ queryKey: ["payment-availability"], queryFn: () => availability(), enabled: Boolean(session), staleTime: 30000 });
  const amountCents = topupAmountCents(amount);
  const [amountTouched, setAmountTouched] = useState(false);
  const amountError = amountTouched && amountCents === null;
  const payment = useQuery({
    queryKey: ["wallet-payment", session?.user.id, search.order],
    enabled: Boolean(session && search.order),
    queryFn: async () => {
      if (!search.order) return null;
      const result = await supabase.from("wallet_payments").select("id,status,amount_cents,kind,plan_id").eq("id", search.order).maybeSingle();
      if (result.error) throw result.error;
      return result.data;
    },
    refetchInterval: query => query.state.data?.status === "paid" || query.state.data?.status === "expired" || query.state.data?.status === "failed" ? false : 5000,
  });
  useEffect(() => {
    if (payment.data?.status !== "paid") return;
    void queryClient.invalidateQueries({ queryKey: ["wallet"] });
    void queryClient.invalidateQueries({ queryKey: ["wallet-tx"] });
    void queryClient.invalidateQueries({ queryKey: ["my-pass"] });
    void registerThisDevice().then(r => setDeviceState(r.allowed ?? null)).catch(() => {});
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
  async function buyPassOxaPay(plan: PassPlanId) {
    if (passBusy) return;
    setPassError(""); setPassMsg(""); setPassBusy(plan);
    try {
      const result = await passCheckout({ data: { plan } });
      window.location.assign(result.url);
    } catch (e) { setPassError(e instanceof Error ? e.message : "The pass payment could not be started."); setPassBusy(""); }
  }
  async function buyPassWallet(plan: PassPlanId) {
    if (passBusy) return;
    setPassError(""); setPassMsg(""); setPassBusy(`wallet-${plan}`);
    try {
      const r = await buyPassWithWallet(plan);
      const reg = await registerThisDevice().catch(() => null);
      setDeviceState(reg?.allowed ?? null);
      setPassMsg(`${passPlan(r.plan_id)?.name ?? "Pass"} active. ${r.expires_at ? `Valid until ${new Date(r.expires_at).toLocaleDateString()}.` : "Lifetime — never expires."} Unlimited uploads on this device.`);
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["wallet"] }), queryClient.invalidateQueries({ queryKey: ["wallet-tx"] }), queryClient.invalidateQueries({ queryKey: ["my-pass"] })]);
    } catch (e) { setPassError(e instanceof Error ? e.message : "The pass could not be activated."); }
    finally { setPassBusy(""); }
  }
  if (loading) return <main className="grid min-h-screen place-items-center bg-background"><Loader2 className="size-6 animate-spin text-primary" /></main>;
  if (!session) return <AuthGate />;
  const bal = wallet.data ?? 0;
  return <main className="studio-bg min-h-screen bg-background text-foreground">
    <SiteHeader />
    <div className="mx-auto max-w-5xl px-4 pb-12 pt-8 sm:px-6">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-sm font-bold text-primary">Your account</p><h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Wallet &amp; Pass</h1><p className="mt-2 break-all text-sm text-muted-foreground">{session.user.email}</p><p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">Single video? Top up below and pay $1 per upload on any device. Many videos? An Unlimited Pass is further down this page.</p></div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" className="header-support h-11"><Link to="/support"><Headset className="size-4" />Support</Link></Button>
          <Button asChild variant="outline" className="h-11"><Link to="/editor"><Film className="size-4" />Upload video</Link></Button>
        </div>
      </div>
      {search.payment && <div role="status" className="mb-6 flex flex-wrap items-start gap-3 rounded-lg border border-border bg-panel p-4">
        {payment.data?.status === "paid" ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-primary" /> : <Clock3 className="mt-0.5 size-5 shrink-0 text-muted-foreground" />}
        <p className="min-w-0 flex-1 text-sm leading-6">
          {search.payment === "failed" ? "Payment was cancelled or failed. Your wallet has not been credited." :
            payment.data?.status === "paid" ? (payment.data.kind === "pass"
              ? `Payment confirmed. Your ${passPlan(payment.data.plan_id)?.name ?? "pass"} is active — unlimited uploads on this device.`
              : `Payment confirmed. ${formatUsd(payment.data.amount_cents)} was added to your wallet.`) :
            payment.data?.status === "failed" || payment.data?.status === "expired" ? "This payment was not completed. Start a new top-up below." :
            !search.order ? "Check your balance and history below. Funds appear only after OxaPay confirms payment." :
            payment.isError ? "Payment status is temporarily unavailable. Your payment has not been marked as failed." :
            "Awaiting payment confirmation from OxaPay."}
        </p>
        {search.order && payment.data?.status !== "paid" && <Button variant="outline" size="sm" disabled={payment.isFetching} onClick={() => void payment.refetch()}><RefreshCw className={payment.isFetching ? "size-4 animate-spin" : "size-4"} />Check status</Button>}
      </div>}
      {myPass.data?.active && <p className="pass-active-banner mb-6"><Ticket className="size-5 shrink-0 text-primary" /><span><strong>{passPlan(myPass.data.plan_id)?.name ?? "Pass"} active</strong> — {passExpiryLabel(myPass.data)} · unlimited uploads · device limit {myPass.data.device_limit}. Pass details are below your wallet.</span></p>}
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
            <h2 className="font-display text-xl">Add funds — single uploads</h2>
            <p className="text-sm leading-6 text-muted-foreground">Start with $1 or $2 for one or two videos. Wallet uploads work on unlimited devices.</p>
            {config.data?.ready === false ? <p role="status" className="flex items-start gap-2 rounded-lg border border-border bg-panel p-4 text-sm leading-6"><ShieldCheck className="mt-1 size-4 shrink-0 text-primary" />Online payment is temporarily unavailable. Please try again in a few minutes.</p> : <>
              <div className="amount-row" role="group" aria-label="Choose amount">
                {["1", "2", "5", "10", "20"].map(v => <Button key={v} type="button" variant={amount === v ? "default" : "outline"} onClick={() => { setAmount(v); setAmountTouched(false); setError(""); }}>${v}</Button>)}
              </div>
              <label className="block text-sm font-medium" htmlFor="topup-amount">Custom amount (USD)</label>
              <Input id="topup-amount" inputMode="decimal" value={amount} onChange={e => { setAmount(e.target.value); setError(""); }} onBlur={() => setAmountTouched(true)} aria-invalid={amountError} placeholder="2.00" className="h-11" />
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
          <p className="mt-5 border-t border-border pt-4 text-xs leading-5 text-muted-foreground">Wallet uploads cost $1 each, deducted after preparation, and work on any device. A Pass gives unlimited uploads on 1 device only — extra devices can be added by Support.</p>
        </section>
        <section className="min-w-0 border-t border-border pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0" aria-labelledby="history-title">
          <div className="mb-4 flex items-center justify-between gap-2"><h2 id="history-title" className="font-display text-xl">Transactions</h2><Button type="button" variant="ghost" size="icon" aria-label="Refresh transactions" title="Refresh transactions" disabled={tx.isFetching} onClick={() => { void tx.refetch(); void wallet.refetch(); }}><RefreshCw className={tx.isFetching ? "size-4 animate-spin" : "size-4"} /></Button></div>
          {tx.isPending ? <p role="status" className="py-10 text-sm text-muted-foreground">Loading transactions…</p> : tx.isError ? <div role="alert" className="space-y-3 py-6"><p className="flex items-center gap-2 text-sm text-destructive"><AlertCircle className="size-4" />Transactions could not be loaded.</p><Button variant="outline" size="sm" disabled={tx.isFetching} onClick={() => void tx.refetch()}>Retry transactions</Button></div> : tx.data?.length ? <ul className="divide-y divide-border">
            {tx.data.map(t => <li key={t.id} className="flex items-center gap-3 py-4">
              <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${t.amount_cents > 0 ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}>{t.amount_cents > 0 ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}</span>
              <span className="min-w-0 flex-1"><span className="block text-sm">{LABEL[t.kind] ?? t.kind}</span><span className="mt-1 block text-xs text-muted-foreground">{new Date(t.created_at).toLocaleString()}</span></span>
              <span className={`shrink-0 font-mono text-sm ${t.amount_cents > 0 ? "text-primary" : ""}`}>{t.amount_cents === 0 ? formatUsd(0) : `${t.amount_cents > 0 ? "+" : "−"}${formatUsd(Math.abs(t.amount_cents))}`}</span>
            </li>)}
          </ul> : <div className="flex min-h-64 flex-col items-center justify-center gap-3 border-y border-border text-center"><Wallet className="size-8 text-muted-foreground" strokeWidth={1.5} /><h3 className="font-medium">No transactions yet</h3><p className="max-w-xs text-sm text-muted-foreground">Completed top-ups and video charges will appear here.</p></div>}
        </section>
      </div>
      <div className="mt-12 border-t border-border pt-10">
        <PassSection pass={myPass} balance={bal} busy={passBusy} error={passError} msg={passMsg} deviceState={deviceState}
          onOxaPay={buyPassOxaPay} onWallet={buyPassWallet} paymentsReady={config.data?.ready !== false} />
      </div>
    </div>
  </main>;
}

function PassSection({ pass, balance, busy, error, msg, deviceState, onOxaPay, onWallet, paymentsReady }: {
  pass: ReturnType<typeof useMyPass>; balance: number; busy: string; error: string; msg: string;
  deviceState: boolean | null; onOxaPay: (p: PassPlanId) => void; onWallet: (p: PassPlanId) => void; paymentsReady: boolean;
}) {
  const data = pass.data;
  const lifetime = data?.active && data.plan_id === "lifetime";
  return <section className="mb-10" aria-labelledby="pass-title">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 id="pass-title" className="flex items-center gap-2 font-display text-2xl font-extrabold"><Ticket className="size-6 text-primary" />Or go unlimited with a Pass</h2>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">Upload and edit unlimited videos while your pass is valid. <strong className="text-foreground">A pass works on 1 device only</strong> — the first device you use it on. Need a second device? <Link to="/support" search={{ topic: "extra_device" }} className="font-semibold text-primary underline">Ask Support</Link> and we can raise your device limit.</p>
      </div>
      <Button asChild variant="outline" className="h-11"><Link to="/support"><Headset className="size-4" />Support</Link></Button>
    </div>
    {pass.isPending ? <p className="py-6 text-sm text-muted-foreground">Loading your pass…</p> : data?.active ? (
      <div className="mt-5 rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/10 to-white p-5">
        <p className="flex flex-wrap items-center gap-2 font-display text-xl font-extrabold"><InfinityIcon className="size-6 text-primary" />{passPlan(data.plan_id)?.name ?? "Pass"} active</p>
        <p className="mt-1 text-sm text-muted-foreground">{passExpiryLabel(data)} · Unlimited uploads · Device limit: {data.device_limit} device{data.device_limit === 1 ? "" : "s"}</p>
        {data.devices.length > 0 && <ul className="mt-3 grid gap-1.5 text-sm">
          {data.devices.map(d => <li key={d.id} className="flex items-center gap-2"><MonitorSmartphone className="size-4 text-primary" />{d.label || "Registered device"}<span className="text-xs text-muted-foreground">since {new Date(d.created_at).toLocaleDateString()}</span></li>)}
        </ul>}
        {deviceState === false && <p role="alert" className="mt-3 text-sm font-semibold text-destructive">This device is not registered for your pass. Your pass is active on another device — request an extra device from Support, or pay $1 from your wallet here.</p>}
        {!lifetime && <p className="mt-3 text-sm text-muted-foreground">Buying another pass extends your validity. A Lifetime Pass replaces timed validity forever.</p>}
      </div>
    ) : (
      <p className="mt-4 rounded-xl border border-border bg-panel p-4 text-sm text-muted-foreground">No active pass. You are on pay-per-upload: $1 from your wallet, on any device. Choose a pass below for unlimited uploads on 1 device.</p>
    )}
    {msg && <p role="status" className="mt-4 text-sm font-semibold text-primary">{msg}</p>}
    {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
    {!lifetime && <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {PASS_PLANS.map(plan => <article key={plan.id} className={`relative flex flex-col rounded-2xl border bg-white p-5 shadow-sm ${plan.popular ? "border-primary ring-2 ring-primary/20" : "border-border"}`}>
        {plan.popular && <span className="absolute -top-3 left-4 rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-primary-foreground">Most popular</span>}
        <h3 className="font-display text-lg font-extrabold">{plan.name}</h3>
        <p className="mt-2"><span className="font-display text-4xl font-extrabold">{formatUsd(plan.priceCents).replace(".00", "")}</span><span className="text-sm text-muted-foreground"> / {plan.validity}</span></p>
        <ul className="mt-3 grid gap-1.5 text-sm text-muted-foreground">
          <li className="flex gap-2"><InfinityIcon className="mt-0.5 size-4 shrink-0 text-primary" />Unlimited uploads &amp; edits</li>
          <li className="flex gap-2"><MonitorSmartphone className="mt-0.5 size-4 shrink-0 text-primary" /><span><strong className="text-foreground">1 device only</strong> — extra device via Support</span></li>
          <li className="flex gap-2"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />{plan.blurb}</li>
        </ul>
        <div className="mt-5 grid gap-2 pt-1 mt-auto">
          <Button type="button" className="h-11 w-full" disabled={!!busy || !paymentsReady} onClick={() => onOxaPay(plan.id)}>
            {busy === plan.id ? <Loader2 className="size-4 animate-spin" /> : <Ticket className="size-4" />}{busy === plan.id ? "Starting payment…" : `Buy ${plan.name}`}
          </Button>
          {balance >= plan.priceCents && <Button type="button" variant="outline" className="h-11 w-full" disabled={!!busy} onClick={() => onWallet(plan.id)}>
            {busy === `wallet-${plan.id}` ? <Loader2 className="size-4 animate-spin" /> : <Wallet className="size-4" />}Pay from wallet ({formatUsd(balance)})
          </Button>}
        </div>
      </article>)}
    </div>}
    <p className="mt-4 text-xs leading-5 text-muted-foreground">Pass payment is confirmed by OxaPay before activation. Logging out and in on another device does not move your pass — the registered device stays the same until Support resets or extends it.</p>
  </section>;
}
