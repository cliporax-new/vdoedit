import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useRef } from "react";
import { ShieldCheck, Search, Users, Plus, Minus, RefreshCw, ArrowLeft, ArrowRight, Loader2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SiteHeader } from "@/components/site-header";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from "@/components/ui/alert-dialog";
import { adminAccess, adminUsers, adminAdjust, adminHistory } from "@/lib/admin.functions";
import { manualCreditCents, validateWalletAdjustment, type AdminUser, type WalletDirection } from "@/lib/admin";
import { formatUsd } from "@/lib/wallet";
import { APP_NAME } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/admin")({
  loader: async () => ({ allowed: await adminAccess() }),
  head: () => ({ meta: [
    { title: `Admin — ${APP_NAME}` },
    { name: "description", content: "Private user and wallet management for the Screen Recorder AI owner." },
    { property: "og:title", content: `Admin — ${APP_NAME}` },
    { property: "og:description", content: "Private user and wallet administration." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex, nofollow" },
  ] }),
  component: AdminPage,
});

function AdminPage() {
  const { allowed } = Route.useLoaderData();
  return <main className="studio-bg min-h-screen bg-background text-foreground"><SiteHeader />
    {allowed ? <AdminWorkspace /> : <div className="mx-auto max-w-xl px-5 py-20 text-center"><ShieldCheck className="mx-auto mb-4 size-10 text-primary" /><h1 className="font-display text-3xl">Admin access only</h1><p className="mt-3 text-muted-foreground">This account cannot manage users or wallet balances.</p><Button asChild className="mt-6"><Link to="/editor">Back to editor</Link></Button></div>}
  </main>;
}

function AdminWorkspace() {
  const list = useServerFn(adminUsers), adjust = useServerFn(adminAdjust), historyFn = useServerFn(adminHistory);
  const client = useQueryClient();
  const [search, setSearch] = useState(""), [draft, setDraft] = useState(""), [page, setPage] = useState(0);
  const [selected, setSelected] = useState<AdminUser | null>(null), [amount, setAmount] = useState(""), [note, setNote] = useState(""), [direction, setDirection] = useState<WalletDirection>("add");
  const manageRef = useRef<HTMLElement | null>(null);
  const [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [error, setError] = useState("");
  const pending = useRef<{ key: string; id: string } | null>(null);
  const users = useQuery({ queryKey: ["admin-users", search, page], queryFn: () => list({ data: { search, page } }), retry: false });
  const history = useQuery({ queryKey: ["admin-history", selected?.id], queryFn: () => historyFn({ data: { userId: selected?.id ?? "" } }), enabled: Boolean(selected), retry: false });
  const cents = manualCreditCents(amount);
  function selectUser(user: AdminUser) {
    setSelected(user); setAmount(""); setNote(""); setDirection("add"); setError(""); setMessage(""); pending.current = null;
    // On a phone the manage panel sits below the long user list: bring it
    // straight into view so Add/Deduct is right there after tapping Manage.
    requestAnimationFrame(() => manageRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }
  async function addCredit() {
    if (!selected || cents === null || !note.trim() || busy) return;
    const problem = validateWalletAdjustment(selected.balance_cents, cents, direction);
    if (problem) { setError(problem); setConfirm(false); return; }
    const key = `${selected.id}:${direction}:${cents}:${note.trim()}`;
    if (pending.current && pending.current.key !== key) { setError("Retry the previous amount and reason first to confirm its outcome."); return; }
    if (!pending.current) pending.current = { key, id: crypto.randomUUID() };
    const requestId = pending.current.id;
    setBusy(true); setError("");
    try {
      const balance = await adjust({ data: { userId: selected.id, email: selected.email, direction, amountCents: cents, note: note.trim(), requestId } });
      setSelected({ ...selected, balance_cents: balance });
      setMessage(direction === "deduct" ? `${formatUsd(cents)} deducted. New balance: ${formatUsd(balance)}.` : `${formatUsd(cents)} added. New balance: ${formatUsd(balance)}.`);
      setAmount(""); setNote(""); setConfirm(false); pending.current = null;
      await Promise.all([client.invalidateQueries({ queryKey: ["admin-users"] }), client.invalidateQueries({ queryKey: ["admin-history"] }), client.invalidateQueries({ queryKey: ["wallet"] }), client.invalidateQueries({ queryKey: ["wallet-tx"] })]);
    } catch (err) { setError(err instanceof Error ? err.message : "Wallet could not be updated."); }
    finally { setBusy(false); }
  }
  return <div className="mx-auto w-full max-w-7xl overflow-x-clip px-3 py-6 sm:px-6 sm:py-8">
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4"><div><p className="flex items-center gap-2 text-sm font-semibold text-primary"><ShieldCheck className="size-4" />Owner workspace</p><h1 className="mt-2 font-display text-2xl sm:text-4xl">Users & wallets</h1></div><Button variant="outline" onClick={() => { void users.refetch(); void history.refetch(); }} disabled={users.isFetching}><RefreshCw className="size-4" />Refresh</Button></div>
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-8">
      <section className="min-w-0" aria-labelledby="users-heading">
        <div className="mb-4 flex items-center justify-between"><h2 id="users-heading" className="flex items-center gap-2 text-xl font-bold"><Users className="size-5 text-primary" />Users</h2><span className="text-sm text-muted-foreground">{users.data?.total ?? "—"} accounts</span></div>
        <form className="mb-5 flex gap-2" onSubmit={event => { event.preventDefault(); setSearch(draft.trim()); setPage(0); }}><Input className="min-h-12 min-w-0 flex-1 text-base" aria-label="Search users by email" type="search" value={draft} maxLength={200} placeholder="Search by email" onChange={event => setDraft(event.target.value)} /><Button type="submit" size="icon" className="size-12 shrink-0" aria-label="Search users"><Search className="size-4" /></Button></form>
        {users.isPending && <p role="status" className="flex items-center gap-2 py-6 text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading users…</p>}
        {users.isError && <div role="alert" className="py-6"><p className="mb-3 text-destructive">Users could not be loaded.</p><Button variant="outline" onClick={() => void users.refetch()}>Retry</Button></div>}
        {users.data?.users.length === 0 && <p className="py-8 text-muted-foreground">No users match this email.</p>}
        <div className="divide-y divide-border border-y border-border">{users.data?.users.map(user => <div key={user.id} className={`flex min-w-0 flex-wrap items-center justify-between gap-3 px-3 py-4 ${selected?.id === user.id ? "bg-accent" : "bg-panel/60"}`}><div className="min-w-0 flex-1"><p className="break-all text-sm font-semibold">{user.email ?? "No email"}</p><p className="mt-1 text-xs text-muted-foreground">Joined {new Date(user.created_at).toLocaleDateString()}</p></div><strong className="text-sm tabular-nums">{formatUsd(user.balance_cents)}</strong><Button size="sm" className="min-h-11 shrink-0 px-4" variant={selected?.id === user.id ? "secondary" : "outline"} disabled={busy || Boolean(pending.current)} onClick={() => selectUser(user)} aria-label={`Manage ${user.email ?? user.id}`}>Manage<ArrowRight className="size-3.5" /></Button></div>)}</div>
        <div className="mt-4 flex items-center justify-between"><Button variant="outline" size="icon" className="size-11" aria-label="Previous page" disabled={page === 0 || users.isFetching} onClick={() => setPage(page - 1)}><ArrowLeft className="size-4" /></Button><span className="text-sm text-muted-foreground">Page {page + 1} of {Math.max(1, Math.ceil((users.data?.total ?? 0) / 25))}</span><Button variant="outline" size="icon" className="size-11" aria-label="Next page" disabled={!users.data || (page + 1) * 25 >= users.data.total || users.isFetching} onClick={() => setPage(page + 1)}><ArrowRight className="size-4" /></Button></div>
      </section>
      <section ref={manageRef} className="min-w-0 scroll-mt-20 border-t border-border pt-6 lg:border-l lg:border-t-0 lg:pl-7 lg:pt-0" aria-labelledby="manage-heading"><h2 id="manage-heading" className="flex items-center gap-2 text-xl font-bold"><Wallet className="size-5 text-primary" />Manage wallet</h2>
        {!selected ? <p className="mt-5 text-muted-foreground">No user selected.</p> : <>
          <p className="mt-4 break-all text-sm font-semibold">{selected.email}</p><p className="mt-1 text-xs text-muted-foreground">Last login: {selected.last_sign_in_at ? new Date(selected.last_sign_in_at).toLocaleString() : "Never"}</p>
          <div className="my-5 border-y border-primary/20 bg-secondary/60 px-4 py-5"><p className="text-sm text-muted-foreground">Available balance</p><p className="mt-1 text-3xl font-bold text-primary tabular-nums">{formatUsd(selected.balance_cents)}</p></div>
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); setError(""); if (cents === null) { setError("Enter $0.01–$1,000.00, with at most two decimal places."); return; } const problem = validateWalletAdjustment(selected.balance_cents, cents, direction); if (problem) { setError(problem); return; } setConfirm(true); }}>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Add or deduct funds">
              <Button type="button" variant={direction === "add" ? "default" : "outline"} className="min-h-12 text-base" aria-pressed={direction === "add"} disabled={busy || Boolean(pending.current)} onClick={() => setDirection("add")}><Plus className="size-5" />Add</Button>
              <Button type="button" variant={direction === "deduct" ? "destructive" : "outline"} className="min-h-12 text-base" aria-pressed={direction === "deduct"} disabled={busy || Boolean(pending.current)} onClick={() => setDirection("deduct")}><Minus className="size-5" />Deduct</Button>
            </div>
            <div><label htmlFor="credit-amount" className="mb-2 block text-sm font-semibold">{direction === "deduct" ? "Deduct dollars (USD)" : "Add dollars (USD)"}</label><Input id="credit-amount" className="min-h-12 text-base" inputMode="decimal" placeholder="e.g. 10.00" value={amount} onChange={event => setAmount(event.target.value)} disabled={busy || Boolean(pending.current)} required />{direction === "deduct" && <p className="mt-1 text-xs text-muted-foreground">Maximum {formatUsd(selected.balance_cents)} — balance cannot go below $0.00.</p>}</div>
            <div><label htmlFor="credit-note" className="mb-2 block text-sm font-semibold">Reason</label><Input id="credit-note" className="min-h-12 text-base" placeholder={direction === "deduct" ? "e.g. Refund / correction" : "e.g. Manual payment received"} value={note} maxLength={300} onChange={event => setNote(event.target.value)} disabled={busy || Boolean(pending.current)} required /></div>
            <Button type="submit" variant={direction === "deduct" ? "destructive" : "default"} className="min-h-12 w-full text-base" disabled={busy}>{direction === "deduct" ? <Minus className="size-4" /> : <Plus className="size-4" />}{pending.current ? "Retry confirmation" : direction === "deduct" ? "Review deduction" : "Review credit"}</Button>
          </form>
          {message && <p role="status" className="mt-4 text-sm font-semibold text-primary">{message}</p>}{error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
          <h3 className="mb-3 mt-8 font-bold">Recent wallet activity</h3>
          {history.isPending ? <p className="text-sm text-muted-foreground">Loading history…</p> : history.isError ? <Button variant="outline" onClick={() => void history.refetch()}>Retry history</Button> : history.data?.length === 0 ? <p className="text-sm text-muted-foreground">No wallet activity yet.</p> : <div className="divide-y divide-border">{history.data?.map(tx => <div key={tx.id} className="flex items-start justify-between gap-3 py-3"><div className="min-w-0"><p className="text-sm font-semibold">{tx.kind === "admin_credit" ? (tx.amount_cents < 0 ? "Manual deduction" : "Manual credit") : tx.kind === "video" ? "Video upload" : "Wallet top-up"}</p>{tx.note && <p className="mt-1 break-words text-sm text-muted-foreground">{tx.note}</p>}<p className="mt-1 text-xs text-muted-foreground">{new Date(tx.created_at).toLocaleString()}</p></div><strong className="shrink-0 text-sm tabular-nums">{tx.amount_cents > 0 ? "+" : ""}{formatUsd(tx.amount_cents)}</strong></div>)}</div>}
        </>}
      </section>
    </div>
    <AlertDialog open={confirm} onOpenChange={open => { if (!busy) setConfirm(open); }}><AlertDialogContent className="max-h-[90svh] w-[calc(100%-2rem)] overflow-y-auto"><AlertDialogHeader><AlertDialogTitle>{direction === "deduct" ? "Confirm manual deduction" : "Confirm manual credit"}</AlertDialogTitle><AlertDialogDescription className="break-words">{direction === "deduct" ? <>Deduct {formatUsd(cents ?? 0)} from {selected?.email}? New balance will be {formatUsd(Math.max(0, (selected?.balance_cents ?? 0) - (cents ?? 0)))}.</> : <>Add {formatUsd(cents ?? 0)} to {selected?.email}? This adds funds without an OxaPay payment.</>}</AlertDialogDescription></AlertDialogHeader><p className="break-words text-sm text-muted-foreground">Reason: {note}</p>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<AlertDialogFooter><AlertDialogCancel className="min-h-11" disabled={busy}>Cancel</AlertDialogCancel><Button variant={direction === "deduct" ? "destructive" : "default"} className="min-h-11" onClick={() => void addCredit()} disabled={busy}>{busy ? <Loader2 className="size-4 animate-spin" /> : direction === "deduct" ? <Minus className="size-4" /> : <Plus className="size-4" />}{direction === "deduct" ? "Confirm & deduct" : "Confirm & add funds"}</Button></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>;
}