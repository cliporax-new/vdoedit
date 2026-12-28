import { createFileRoute, Link } from "@tanstack/react-router";
import { CheckCircle2, ArrowRight, HelpCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SiteHeader } from "@/components/site-header";
import { GUIDE_STEPS } from "@/lib/guide-steps";
import { APP_NAME } from "@/lib/brand";

export const Route = createFileRoute("/guide")({
  head: () => ({ meta: [
    { title: `How it works — ${APP_NAME}` },
    { name: "description", content: "Step-by-step guide: sign up, upload a screen recording, detect text with AI, replace it and export your video." },
    { property: "og:title", content: `How it works — ${APP_NAME}` },
    { property: "og:description", content: "Six simple steps from upload to edited MP4." },
    { property: "og:type", content: "article" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Guide,
});

const FAQ = [
  ["How much does it cost?", "$1 when you upload a recording. Editing, export and repeat downloads of that upload are free."],
  ["Is my video uploaded to your server?", "No. Editing, tracking and export run in your own browser. Only a single still frame is sent to the AI to read the text."],
  ["Which formats work?", "Any common video format. If your browser can't play it directly, it's converted to MP4 on your device."],
  ["The old text flashes for a moment — what do I do?", "Detect on a frame where the text is sharp, then Save again. Tracking follows text through scrolling and tab changes."],
  ["How do I add money?", "Online payment is paused for now. Contact the admin to add funds to your wallet manually; your balance updates in Wallet once added."],
];

function Guide() {
  return <main className="studio-bg min-h-screen bg-background text-foreground">
    <SiteHeader />
    <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
      <div className="space-y-3 text-center animate-rise">
        <span className="text-xs font-bold uppercase tracking-[0.14em] text-primary">Step-by-step guide</span>
        <h1 className="font-display text-4xl sm:text-5xl">From recording to <span className="text-gradient">edited video</span></h1>
        <p className="mx-auto max-w-xl text-muted-foreground">Every click, from creating your account to saving the finished MP4.</p>
      </div>
      <ol className="relative mt-12 space-y-5 before:absolute before:bottom-6 before:left-6 before:top-6 before:w-px before:bg-border sm:before:left-7">
        {GUIDE_STEPS.map((s, i) => <li key={s.title} className="relative flex gap-4 animate-rise" style={{ animationDelay: `${i * 80}ms` }}>
          <span className="relative z-10 grid size-12 shrink-0 place-items-center rounded-2xl border border-primary/40 bg-background text-primary glow sm:size-14"><s.icon className="size-5 sm:size-6" /></span>
          <div className="panel min-w-0 flex-1 p-5">
            <p className="font-mono text-xs text-muted-foreground">STEP {String(i + 1).padStart(2, "0")}</p>
            <h2 className="mt-1 font-display text-xl">{s.title}</h2>
            <ul className="mt-3 space-y-2">{s.tips.map(t => <li key={t} className="flex gap-2 text-sm text-muted-foreground"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />{t}</li>)}</ul>
          </div>
        </li>)}
      </ol>
      <div className="mt-14 space-y-3">
        <h2 className="flex items-center gap-2 font-display text-2xl"><HelpCircle className="size-5 text-primary" />Questions</h2>
        {FAQ.map(([q, a]) => <details key={q} className="panel group p-4"><summary className="flex min-h-11 cursor-pointer list-none items-center font-medium marker:hidden">{q}</summary><p className="mt-2 text-sm text-muted-foreground">{a}</p></details>)}
      </div>
      <div className="mt-12 text-center"><Button asChild size="lg" className="cta-primary"><Link to="/editor">Open the editor <ArrowRight className="size-4" /></Link></Button></div>
    </section>
  </main>;
}
