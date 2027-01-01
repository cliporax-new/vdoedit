import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Headset, Loader2, Send, MonitorSmartphone, Ticket, ArrowRight } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SiteHeader } from "@/components/site-header";
import { AuthGate } from "@/components/auth-gate";
import { useSession } from "@/hooks/use-session";
import { APP_NAME } from "@/lib/brand";
import { SUPPORT_CATEGORIES, createTicket, replyTicket, myTickets, type SupportTicket } from "@/lib/support";
import { useMyPass, passPlan, passExpiryLabel } from "@/lib/pass";

export const Route = createFileRoute("/support")({
  validateSearch: (input: Record<string, unknown>) => {
    const topic = z.enum(["extra_device", "pass", "payment", "other"]).safeParse(input["topic"]);
    return topic.success ? { topic: topic.data } : {};
  },
  head: () => ({ meta: [
    { title: `Support — ${APP_NAME}` },
    { name: "description", content: "Message support about your pass, extra devices or payments. A pass works on 1 device; extra devices are added by support." },
  ] }),
  component: SupportPage,
});

function SupportPage() {
  const { session, loading } = useSession();
  const search = Route.useSearch();
  const client = useQueryClient();
  const pass = useMyPass(session?.user.id);
  const tickets = useQuery({ queryKey: ["my-tickets", session?.user.id], enabled: !!session, queryFn: myTickets, retry: false });
  const [category, setCategory] = useState(search.topic ?? "extra_device");
  const [subject, setSubject] = useState(search.topic === "extra_device" ? "Request an extra device for my pass" : "");
  const [body, setBody] = useState(search.topic === "extra_device"
    ? "Hi, my pass is active on my first device and I also need it on this device. Please tell me how to add an extra device." : "");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [sent, setSent] = useState(false);

  async function submit() {
    if (busy) return;
    setError("");
    if (subject.trim().length < 3 || body.trim().length < 3) { setError("Please write a subject and a message."); return; }
    setBusy(true);
    try {
      await createTicket(category, subject.trim(), body.trim());
      setSent(true); setSubject(""); setBody("");
      await client.invalidateQueries({ queryKey: ["my-tickets"] });
    } catch (e) { setError(e instanceof Error ? e.message : "Could not send."); }
    finally { setBusy(false); }
  }

  if (loading) return <main className="grid min-h-screen place-items-center bg-background"><Loader2 className="size-6 animate-spin text-primary" /></main>;
  if (!session) return <AuthGate />;
  return <main className="studio-bg min-h-screen bg-background text-foreground">
    <SiteHeader />
    <div className="mx-auto max-w-4xl px-4 pb-14 pt-8 sm:px-6">
      <p className="flex items-center gap-2 text-sm font-bold text-primary"><Headset className="size-4" />Support</p>
      <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Talk to support</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
        A pass works on <strong className="text-foreground">1 device only</strong>. If you need your pass on a second or third device,
        or your device changed, message us here — we will reply in this thread and can raise your device limit after we agree.
      </p>
      {pass.data?.active && <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-primary/25 bg-primary/5 p-4 text-sm">
        <Ticket className="size-5 shrink-0 text-primary" />
        <span><strong>{passPlan(pass.data.plan_id)?.name ?? "Pass"} active.</strong> {passExpiryLabel(pass.data)} · Device limit: {pass.data.device_limit} · Registered: {pass.data.devices.length}</span>
        <Button asChild variant="outline" size="sm" className="ml-auto"><Link to="/wallet">Wallet &amp; Pass<ArrowRight className="size-3.5" /></Link></Button>
      </div>}

      <section className="mt-8 rounded-2xl border border-border bg-white p-5 shadow-sm sm:p-6" aria-labelledby="new-ticket">
        <h2 id="new-ticket" className="flex items-center gap-2 font-display text-xl font-bold"><MonitorSmartphone className="size-5 text-primary" />New message</h2>
        <div className="mt-4 grid gap-4">
          <div>
            <label htmlFor="support-category" className="mb-1.5 block text-sm font-semibold">Topic</label>
            <select id="support-category" value={category} onChange={e => setCategory(e.target.value as typeof category)}
              className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm">
              {SUPPORT_CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="support-subject" className="mb-1.5 block text-sm font-semibold">Subject</label>
            <Input id="support-subject" value={subject} maxLength={200} onChange={e => setSubject(e.target.value)} placeholder="e.g. Request an extra device for my pass" className="h-11" />
          </div>
          <div>
            <label htmlFor="support-body" className="mb-1.5 block text-sm font-semibold">Message</label>
            <textarea id="support-body" value={body} maxLength={5000} rows={5} onChange={e => setBody(e.target.value)}
              placeholder="Tell us what you need. For an extra device, mention how many devices you need in total."
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm leading-6" />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {sent && <p role="status" className="text-sm font-semibold text-primary">Message sent. Our reply will appear below in your tickets.</p>}
          <Button type="button" className="h-11 w-full sm:w-auto" disabled={busy} onClick={() => void submit()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}{busy ? "Sending…" : "Send to support"}
          </Button>
        </div>
      </section>

      <section className="mt-10" aria-labelledby="my-tickets">
        <h2 id="my-tickets" className="font-display text-xl font-bold">Your tickets</h2>
        {tickets.isPending ? <p className="py-6 text-sm text-muted-foreground">Loading tickets…</p>
          : tickets.isError ? <div className="py-6"><p className="text-sm text-destructive">Tickets could not be loaded.</p><Button variant="outline" size="sm" className="mt-3" onClick={() => void tickets.refetch()}>Retry</Button></div>
          : !tickets.data?.length ? <p className="py-6 text-sm text-muted-foreground">No tickets yet. Send a message above and replies will appear here.</p>
          : <div className="mt-4 grid gap-4">{tickets.data.map(t => <TicketCard key={t.id} ticket={t} />)}</div>}
      </section>
    </div>
  </main>;
}

function TicketCard({ ticket }: { ticket: SupportTicket }) {
  const client = useQueryClient();
  const [reply, setReply] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function send() {
    if (!reply.trim() || busy) return;
    setBusy(true); setError("");
    try {
      await replyTicket(ticket.id, reply.trim());
      setReply("");
      await client.invalidateQueries({ queryKey: ["my-tickets"] });
    } catch (e) { setError(e instanceof Error ? e.message : "Could not send reply."); }
    finally { setBusy(false); }
  }
  return <article className="rounded-2xl border border-border bg-white p-5 shadow-sm">
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="min-w-0 flex-1 break-words font-bold">{ticket.subject}</h3>
      <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${ticket.status === "answered" ? "bg-primary/10 text-primary" : ticket.status === "closed" ? "bg-muted text-muted-foreground" : "bg-amber-100 text-amber-800"}`}>
        {ticket.status === "answered" ? "Support replied" : ticket.status === "closed" ? "Closed" : "Waiting for support"}
      </span>
    </div>
    <p className="mt-1 text-xs text-muted-foreground">{SUPPORT_CATEGORIES.find(c => c.id === ticket.category)?.label ?? ticket.category} · {new Date(ticket.created_at).toLocaleString()}</p>
    <div className="mt-4 grid gap-3">
      {ticket.messages.map(m => <div key={m.id} className={`max-w-[92%] rounded-xl px-4 py-3 text-sm leading-6 ${m.is_admin ? "justify-self-start bg-primary/10" : "justify-self-end bg-muted"}`}>
        <p className="mb-1 text-xs font-bold text-muted-foreground">{m.is_admin ? "Support" : "You"} · {new Date(m.created_at).toLocaleString()}</p>
        <p className="whitespace-pre-wrap break-words">{m.body}</p>
      </div>)}
    </div>
    <div className="mt-4 flex gap-2">
      <Input value={reply} maxLength={5000} onChange={e => setReply(e.target.value)} placeholder="Write a reply…" className="h-11 min-w-0 flex-1"
        onKeyDown={e => { if (e.key === "Enter") void send(); }} />
      <Button type="button" className="h-11 shrink-0" disabled={busy || !reply.trim()} onClick={() => void send()}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}Reply
      </Button>
    </div>
    {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
  </article>;
}
