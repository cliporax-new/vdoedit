import { createFileRoute, Link } from "@tanstack/react-router";
import { CheckCircle2, ArrowRight, HelpCircle, Headset } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SiteHeader } from "@/components/site-header";
import { GUIDE_STEPS } from "@/lib/guide-steps";
import { APP_NAME } from "@/lib/brand";

export const Route = createFileRoute("/guide")({
  head: () => ({ meta: [
    { title: `How it works — ${APP_NAME}` },
    { name: "description", content: "Step-by-step guide: sign up, add funds, upload, detect text with AI, tap to edit text, bars and graph curves, save and export free." },
    { property: "og:title", content: `How it works — ${APP_NAME}` },
    { property: "og:description", content: "From free signup to edited MP4 — tap text, sync bars, bend graph curves." },
    { property: "og:type", content: "article" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Guide,
});

const FAQ = [
  ["How much does it cost?", "Creating an account is free. Pay per upload: add funds to your wallet and each upload costs $1, on any device. Or buy a Pass for unlimited uploads — Monthly $15, 6 Months $49, Yearly $99, Lifetime $499. Editing, Save, export and repeat downloads are free."],
  ["How many devices does a Pass work on?", "1 device only — the first device you use it on. Logging out and in on another device does not move the pass. Wallet pay-per-upload works on unlimited devices."],
  ["I need my Pass on another device — what do I do?", "Open Support in your account and request an extra device. Support replies in your ticket and can raise your device limit to 2, 3 or more, or reset your registered device if you changed phones/computers."],
  ["Is there a side list or search for text?", "No. Press Detect text and every word is outlined on the video itself. Tap the text, type the replacement in the popup beside it, then tap the next one."],
  ["How do percentage bars work?", "Type a percentage and the bar becomes exactly that long — 82.5% fills 82.5% of the track. Tap the bar itself for Blur, Dark / Brightness, Thickness and Left / Right / Up / Down options."],
  ["How do I edit a graph curve?", "Click Edit graph or tap the curve itself, then grab the existing line and drag it up, down, left or right. The dotted curve bends too, and dragging inside the graph moves the whole curve. Save once and it follows the whole video."],
  ["Is my video uploaded to your server?", "No. Editing, tracking and export run in your own browser. Only a single still frame is sent to the AI to read the text."],
  ["Which formats work?", "Any common video format — MP4, MOV, WebM, MKV and more. If your browser can't play it directly, it's converted to MP4 on your device when supported. Export is MP4 with your original audio."],
  ["The old text flashes for a moment — what do I do?", "Detect on a frame where the text is sharp, then Save again. Tracking follows text through scrolling, sliding and tab changes; play the whole video and check before exporting."],
  ["How do I add money or buy a Pass?", "Open Wallet & Pass. Add funds is at the top for single uploads — choose $1, $2, $5, $10, $20 or a custom amount and pay with OxaPay. Pass plans are below that; pay with OxaPay or your wallet balance. Everything activates automatically after payment is confirmed."],
  ["Does it work on my phone?", "Yes. On a phone you tap the text, bar or curve directly with your finger. Keep the tab open while Save and export run, then tap Download ready video."],
];

function Guide() {
  return <main className="studio-bg min-h-screen bg-background text-foreground">
    <SiteHeader />
    <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
      <div className="space-y-3 text-center animate-rise">
        <span className="text-xs font-bold uppercase tracking-[0.14em] text-primary">Step-by-step guide</span>
        <h1 className="font-display text-4xl sm:text-5xl">From recording to <span className="text-gradient">edited video</span></h1>
        <p className="mx-auto max-w-2xl text-muted-foreground">Every click, from creating your free account to downloading the finished MP4 — detect, tap-edit text, sync bars, bend graph curves, save once, export free.</p>
      </div>
      <nav aria-label="Guide steps" className="guide-jump mt-8 flex flex-wrap justify-center gap-2">{GUIDE_STEPS.map((s, i) => <a key={s.title} href={`#guide-step-${i + 1}`} className="guide-jump-chip"><span>{i + 1}</span>{s.title}</a>)}</nav>
      <ol className="relative mt-12 space-y-5 before:absolute before:bottom-6 before:left-6 before:top-6 before:w-px before:bg-border sm:before:left-7">
        {GUIDE_STEPS.map((s, i) => <li key={s.title} id={`guide-step-${i + 1}`} className="relative flex scroll-mt-28 gap-4 animate-rise" style={{ animationDelay: `${i * 80}ms` }}>
          <span className="relative z-10 grid size-12 shrink-0 place-items-center rounded-2xl border border-primary/40 bg-background text-primary glow sm:size-14"><s.icon className="size-5 sm:size-6" /></span>
          <div className="panel min-w-0 flex-1 p-5">
            <p className="font-mono text-xs text-muted-foreground">STEP {String(i + 1).padStart(2, "0")}</p>
            <h2 className="mt-1 font-display text-xl">{s.title}</h2><p className="mt-1.5 text-sm font-medium leading-6 text-foreground/80">{s.short}</p>
            <ul className="mt-3 space-y-2">{s.tips.map(t => <li key={t} className="flex gap-2 text-sm text-muted-foreground"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />{t}</li>)}</ul>
          </div>
        </li>)}
      </ol>
      <div className="mt-14 space-y-3">
        <h2 className="flex items-center gap-2 font-display text-2xl"><HelpCircle className="size-5 text-primary" />Questions</h2>
        {FAQ.map(([q, a]) => <details key={q} className="panel group p-4"><summary className="flex min-h-11 cursor-pointer list-none items-center font-medium marker:hidden">{q}</summary><p className="mt-2 text-sm text-muted-foreground">{a}</p></details>)}
      </div>
      <div className="support-strip mt-12">
          <p className="flex items-start gap-3 text-[0.95rem] leading-6 text-muted-foreground"><Headset className="mt-0.5 size-6 shrink-0 text-primary" /><span><strong className="text-foreground">Still stuck, or need an extra device for your pass?</strong><br />Message Support from your account. We reply in your ticket and can raise your pass device limit.</span></p>
          <Button asChild size="lg" className="cta-primary shrink-0"><Link to="/support"><Headset className="size-4" />Talk to Support</Link></Button>
        </div>
        <div className="mt-8 text-center"><Button asChild size="lg" className="cta-primary"><Link to="/editor">Open the editor <ArrowRight className="size-4" /></Link></Button></div>
    </section>
  </main>;
}
