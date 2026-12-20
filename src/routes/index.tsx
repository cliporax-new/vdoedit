import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, X, Video, RefreshCcw, Clock, Table2, LayoutDashboard, Gauge, ScanText, Hash, Percent, Radar, Volume2, Clapperboard, Lock, Check, Play, Pause, Upload, PencilLine, Save, Download, Sparkles, ShieldCheck, Zap, Infinity as InfinityIcon, Headset, Type, BarChart3, Crosshair, AudioLines, Film, Replace, MonitorSmartphone, CircleDollarSign, HelpCircle, MousePointerClick, BadgeCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@/components/ui/accordion";
import { SiteHeader } from "@/components/site-header";
import { BrandLogo } from "@/components/brand-logo";
import { APP_NAME } from "@/lib/brand";
import { useSession } from "@/hooks/use-session";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [
    { title: `${APP_NAME} — Edit text in your screen recordings` },
    { name: "description", content: "Edit text, numbers, percentages and progress bars directly inside your screen recordings with AI. Original audio preserved, MP4 export, $1 per upload, no subscription." },
    { property: "og:title", content: `${APP_NAME} — Edit text in your screen recordings` },
    { property: "og:description", content: "Your screen recording, perfected with AI. Replace text and numbers without re-recording. $1 per upload." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
  ] }), component: Landing,
});

const strip = [
  { icon: Type, title: "Text & Number Replace", body: "Change any text or number" },
  { icon: BarChart3, title: "Progress & Percentage", body: "Update progress bars & values" },
  { icon: Crosshair, title: "Whole-Video Tracking", body: "Replaces text everywhere" },
  { icon: AudioLines, title: "Original Audio", body: "Keeps your original audio" },
  { icon: Zap, title: "Fast Export", body: "Get MP4 instantly" },
];
const features = [
  { icon: ScanText, title: "AI Text Detection", body: "AI scans a clear frame and finds the visible text, numbers and percentages for you.", demo: <div className="feat-demo"><span className="detect-box">Balance: $12,580</span></div> },
  { icon: Replace, title: "Text & Number Replacement", body: "Replace names, balances, statistics and labels in place, in the same style.", demo: <div className="feat-demo"><span className="chip-old">India</span><ArrowRight className="size-4 text-primary" /><span className="chip-new">United States</span></div> },
  { icon: Percent, title: "Percentage Replacement", body: "Update percentage values anywhere they appear in your recording.", demo: <div className="feat-demo"><span className="chip-old">74.8%</span><ArrowRight className="size-4 text-primary" /><span className="chip-new">82.5%</span></div> },
  { icon: BarChart3, title: "Progress Bar Editing", body: "The bar fill and colour are rebuilt to match your new percentage value.", demo: <div className="w-full"><div className="mb-2 flex justify-between text-sm font-bold"><span className="text-muted-foreground line-through">74.8%</span><span className="text-primary">82.5%</span></div><div className="demo-bar"><div className="demo-bar-fill" style={{ width: "82.5%" }} /></div></div> },
  { icon: Radar, title: "Whole-Video Text Tracking", body: "Repeated text is tracked and updated everywhere, including scrolling content.", demo: <div className="feat-demo"><Crosshair className="size-8 text-primary float-soft" /><span className="text-sm font-semibold">Tracked on every screen</span></div> },
  { icon: Volume2, title: "Original Audio Preservation", body: "Your voice and sound stay untouched while the visuals are edited.", demo: <div className="feat-demo"><span className="wave" aria-hidden="true">{[10,18,26,14,22,30,16,24,12,20].map((h,i)=><i key={i} style={{height:h}} />)}</span></div> },
  { icon: Clapperboard, title: "High-Quality MP4 Export", body: "Export your edited recording as an MP4, free to re-export the same upload.", demo: <div className="feat-demo"><span className="mp4-badge"><Film className="size-4" /> MP4</span><span className="text-sm font-semibold">Ready to share</span></div> },
  { icon: MonitorSmartphone, title: "Mobile & Desktop Compatibility", body: "Edit from your phone or computer — rendering happens on your device.", demo: <div className="feat-demo"><span className="device-chip"><MonitorSmartphone className="size-5" /> Phone + Desktop</span></div> },
];
const steps = [
  { icon: Upload, title: "Upload", body: "Upload your screen recording (MP4, MOV, etc.)." },
  { icon: ScanText, title: "Detect", body: "AI finds the text, numbers, percentages and progress bars." },
  { icon: PencilLine, title: "Replace", body: "Add what you want to change (e.g., India → United States)." },
  { icon: Save, title: "Track", body: "We update it everywhere in the video, even scrolling & reappearing." },
  { icon: Download, title: "Export", body: "Get your edited video in MP4 with the original audio & same look." },
];
const faqs = [
  ["How does AI text editing work?", "Create an account and upload your video. Pause on a clear frame, click Detect text, type your replacements and click Save. When saving finishes, export and download your MP4."],
  ["Does editing affect my original audio?", "No. Your original audio is preserved in the exported MP4."],
  ["Can repeated text be replaced?", "Yes. Save scans the recording and tracks the selected text wherever it is visible, including scrolling and reappearing text. Keep the editor open until it finishes and check the preview before exporting."],
  ["Which video formats are supported?", "Any common video format (MP4, MOV, WebM, MKV and more). If your browser can't play it directly, it's converted to MP4 on your device. Export is MP4."],
  ["Is there a subscription?", "No. Creating an account is free and each uploaded video costs $1 after preparation, paid from your wallet. There are no free video credits and no recurring charges."],
  ["Can I export multiple times?", "Yes. Exports and repeat downloads of the same upload are free and do not cost extra."],
  ["Is my uploaded video secure?", "Video editing and rendering happen on your device. The screenshot you select for AI text detection is sent for analysis; the full video is not uploaded for editing."],
];

function Landing() {
  const { session } = useSession();
  const [progress, setProgress] = useState(0);
  const [showBar, setShowBar] = useState(false);
  const [barClosed, setBarClosed] = useState(false);
  useEffect(() => {
    const onScroll = () => {
      const h = document.documentElement;
      const max = h.scrollHeight - h.clientHeight;
      setProgress(max > 0 ? Math.min(100, (h.scrollTop / max) * 100) : 0);
      setShowBar(h.scrollTop > 700);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    const els = document.querySelectorAll(".reveal");
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: 0.12 });
    els.forEach(el => io.observe(el));
    return () => io.disconnect();
  }, []);
  const start = (label: string) => session
    ? <Link to="/editor">{label} <ArrowRight className="size-4" /></Link>
    : <Link to="/login" search={{ mode: "signup" }}>{label} <ArrowRight className="size-4" /></Link>;
  return <main className="sre-home min-h-screen text-foreground">
    <div className="scroll-progress" style={{ width: `${progress}%` }} aria-hidden="true" />
    <div className="announce-bar"><Sparkles className="size-4" /> $1 per upload — no subscription, free exports. <a href="#pricing">Try it now <ArrowRight className="size-3.5" /></a></div>
    <SiteHeader />
    {/* HERO */}
    <section className="hero-bg relative overflow-hidden">
      <div className="hero-mesh" aria-hidden="true" /><div className="hero-grid" aria-hidden="true" /><div className="blob blob-a" aria-hidden="true" /><div className="blob blob-b" aria-hidden="true" /><div className="hero-mask" aria-hidden="true" />
      <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 pb-16 pt-12 sm:px-8 lg:grid-cols-2 lg:pb-24 lg:pt-20">
        <div className="reveal">
          <p className="hero-badge"><Sparkles className="size-4" /> AI-Powered Screen Recording Editor</p>
          <h1 className="mt-6 font-display text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl xl:text-6xl">Your Screen Recording.<br /><span className="grad-text">Perfected with AI.</span></h1>
          <p className="mt-6 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg">Replace text, numbers and percentages directly inside your screen recordings. Preserve the original appearance, movement and audio.</p>
          <div className="mt-9 flex flex-wrap gap-4">
            <Button asChild size="lg" className="cta-primary"><Link to="/editor">Start Editing Now <ArrowRight className="size-4" /></Link></Button>
            <Button asChild variant="outline" size="lg" className="cta-ghost"><a href="#demo"><Play className="size-4" /> Watch Product Demo</a></Button>
          </div>
          <ul className="mt-9 flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold">
            {[{icon:CircleDollarSign,t:"$1 Per Upload"},{icon:InfinityIcon,t:"Free Exports"},{icon:AudioLines,t:"Original Audio"},{icon:Crosshair,t:"Whole-Video Tracking"}].map(x => <li key={x.t} className="trust-item"><x.icon className="size-4" />{x.t}</li>)}
          </ul>
        </div>
        <div className="reveal"><HeroEditor /></div>
      </div>
      <div className="relative mx-auto max-w-7xl px-5 pb-14 sm:px-8">
        <ul className="glass-strip reveal grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-5">
          {strip.map(s => <li key={s.title} className="strip-item"><span className="strip-icon"><s.icon className="size-5" /></span><span><strong className="block text-sm">{s.title}</strong><span className="text-xs text-muted-foreground">{s.body}</span></span></li>)}
        </ul>
      </div>
    </section>

    {/* STATS */}
    <section className="stats-band">
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-5 py-10 text-center sm:px-8 lg:grid-cols-4">
        {[{v:"$1",l:"Per upload, no subscription"},{v:"5 steps",l:"Upload to exported MP4"},{v:"MP4",l:"High-quality export, free re-exports"},{v:"100%",l:"Original audio preserved"}].map(x => <div key={x.l} className="reveal"><p className="stat-num">{x.v}</p><p className="mt-1 text-sm font-semibold text-muted-foreground">{x.l}</p></div>)}
      </div>
    </section>

    {/* OLD WAY VS OUR WAY */}
    <section className="section-pad">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="reveal text-center">
          <p className="eyebrow justify-center">Why editors switch</p>
          <h2 className="section-title mt-4">Stop re-recording. <span className="grad-text">Start replacing.</span></h2>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-muted-foreground">One wrong number used to mean recording the whole video again. Not anymore.</p>
        </div>
        <div className="mt-12 grid gap-6 lg:grid-cols-2">
          <article className="compare-card compare-old reveal">
            <span className="compare-tag compare-tag-old"><RefreshCcw className="size-4" /> The old way</span>
            <h3 className="mt-5 text-2xl font-extrabold">Re-record everything</h3>
            <ul className="compare-list">
              {["Set up the screen and record the full video again","Hope the numbers and timing match this time","Re-edit, re-export and re-upload from scratch","Repeat for every single text change"].map(t => <li key={t}><X className="size-5 shrink-0 text-rose-500" />{t}</li>)}
            </ul>
          </article>
          <article className="compare-card compare-new reveal">
            <span className="compare-tag compare-tag-new"><Sparkles className="size-4" /> With Screen Recording Editor AI</span>
            <h3 className="mt-5 text-2xl font-extrabold">Replace it in place</h3>
            <ul className="compare-list">
              {["AI detects the text, numbers and percentages for you","Type the replacement — style and position stay original","Tracking updates every occurrence across the whole video","Export MP4 with the original audio, free re-exports"].map(t => <li key={t}><Check className="size-5 shrink-0 text-emerald-500" />{t}</li>)}
            </ul>
            <Button asChild size="lg" className="cta-primary mt-8">{start("Start Editing Now")}</Button>
          </article>
        </div>
      </div>
    </section>

    {/* FEATURES */}
    <section id="features" className="section-pad scroll-mt-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="reveal max-w-2xl">
          <p className="eyebrow">Features</p>
          <h2 className="section-title mt-4">Powerful Features for <span className="grad-text">Screen Editors</span></h2>
          <p className="mt-4 text-lg text-muted-foreground">Everything you need to update a recording without recording it again.</p>
        </div>
        <div className="mt-12 grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
          {features.map(f => <article key={f.title} className="feature-card reveal">
            <div className="feature-visual">{f.demo}</div>
            <span className="feature-icon"><f.icon className="size-5" /></span>
            <h3 className="mt-4 text-xl font-bold">{f.title}</h3>
            <p className="mt-3 leading-7 text-muted-foreground">{f.body}</p>
          </article>)}
        </div>
      </div>
    </section>

    {/* HOW IT WORKS */}
    <section id="workflow" className="section-pad lavender scroll-mt-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="reveal text-center">
          <p className="eyebrow justify-center"><Zap className="size-4" /> How It Works</p>
          <h2 className="section-title mt-4">Edit Your Recording in <span className="grad-text">5 Simple Steps</span></h2>
        </div>
        <ol className="steps reveal mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
          {steps.map((s, i) => <li key={s.title} className="step-card">
            <span className="step-num">{i + 1}</span>
            <s.icon className="mx-auto size-9 text-primary" />
            <h3 className="mt-4 text-lg font-bold">{s.title}</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{s.body}</p>
          </li>)}
        </ol>
        <div className="mt-10 text-center"><Button asChild variant="outline" size="lg" className="cta-ghost"><Link to="/guide">Read the step-by-step guide <ArrowRight className="size-4" /></Link></Button></div>
      </div>
    </section>

    {/* DEMO */}
    <section id="demo" className="section-pad scroll-mt-24">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 sm:px-8 lg:grid-cols-[.9fr_1.1fr]">
        <div className="reveal">
          <p className="eyebrow">Examples</p>
          <h2 className="section-title mt-4">See a replacement <span className="grad-text">before & after</span></h2>
          <p className="mt-5 text-lg leading-8 text-muted-foreground">This is a sample preview of how an edit looks — balances, country names, percentages and bars updated in place, in the same position and style.</p>
          <ul className="mt-8 grid gap-3 text-base sm:grid-cols-2">
            {["AI text detection", "Background preserved", "Original text size & colour", "Percentage bar matching", "Scrolling text tracking", "Original audio"].map(t => <li key={t} className="flex items-center gap-2.5"><Check className="size-5 shrink-0 rounded-full bg-primary p-1 text-primary-foreground" />{t}</li>)}
          </ul>
          <Button asChild size="lg" className="cta-primary mt-10">{start("Try it on your video")}</Button>
        </div>
        <div className="reveal"><DemoPreview /></div>
      </div>
    </section>

    {/* TABBED EXPLORER */}
    <section className="section-pad lavender">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="reveal text-center">
          <p className="eyebrow justify-center">Explore the editor</p>
          <h2 className="section-title mt-4">One editor, <span className="grad-text">every kind of edit</span></h2>
        </div>
        <div className="reveal mt-12"><FeatureExplorer /></div>
      </div>
    </section>

    {/* COMPARISON TABLE */}
    <section className="section-pad">
      <div className="mx-auto max-w-4xl px-5 sm:px-8">
        <div className="reveal text-center">
          <p className="eyebrow justify-center"><Table2 className="size-4" /> Comparison</p>
          <h2 className="section-title mt-4">Manual editing vs <span className="grad-text">AI replacement</span></h2>
        </div>
        <div className="compare-table reveal mt-12">
          <div className="ct-row ct-head"><span>Task</span><span>Manual re-record</span><span className="grad-text">This editor</span></div>
          {[["Change a country name","Record the whole video again","Type it once, tracked everywhere"],["Update a percentage + bar","Rebuild the screen by hand","Value and bar fill update together"],["Fix a balance/number","Match the moment perfectly","Replaced in the same style & spot"],["Keep original audio","Re-record the voice too","Audio stays 100% untouched"],["Cost per video","Your time, every time","$1 per upload, free re-exports"]].map(r => <div key={r[0]} className="ct-row"><span className="font-bold">{r[0]}</span><span className="text-muted-foreground">{r[1]}</span><span className="font-semibold">{r[2]}</span></div>)}
        </div>
      </div>
    </section>

    {/* DASHBOARD PREVIEW */}
    <section className="section-pad lavender">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 sm:px-8 lg:grid-cols-[.85fr_1.15fr]">
        <div className="reveal">
          <p className="eyebrow"><LayoutDashboard className="size-4" /> Inside the editor</p>
          <h2 className="section-title mt-4">A clean workspace, <span className="grad-text">built for speed</span></h2>
          <p className="mt-5 text-lg leading-8 text-muted-foreground">Upload, detect, replace, track and export — every step in one simple screen, on phone or desktop. Rendering happens on your device.</p>
          <ul className="mt-8 grid gap-3 text-base">
            {["Detected text listed for quick editing","Live preview before you export","Wallet balance and uploads at a glance"].map(t => <li key={t} className="flex items-center gap-2.5"><Check className="size-5 shrink-0 rounded-full bg-primary p-1 text-primary-foreground" />{t}</li>)}
          </ul>
        </div>
        <div className="reveal"><DashboardPreview /></div>
      </div>
    </section>

    {/* PRICING + FAQ */}
    <section id="pricing" className="section-pad lavender scroll-mt-24">
      <div className="mx-auto grid max-w-7xl gap-12 px-5 sm:px-8 lg:grid-cols-2">
        <div className="reveal">
          <p className="eyebrow">Simple & Affordable</p>
          <div className="mt-6 flex flex-wrap items-end gap-x-4">
            <span className="price-big">$1</span>
            <span className="pb-3 text-2xl font-extrabold">per upload</span>
          </div>
          <ul className="mt-8 space-y-4 text-base">
            {["Pay only $1 for each video upload", "Free exports — export as many times as you want", "MP4 output with original audio", "No subscription or recurring charges"].map(t => <li key={t} className="flex items-center gap-3"><Check className="size-5 shrink-0 text-success" />{t}</li>)}
          </ul>
          <Button asChild size="lg" className="cta-primary mt-10">{start("Start Editing for $1")}</Button>
          <p className="mt-4 text-sm text-muted-foreground">Free signup. Secure wallet payments with OxaPay. No free video credits.</p>
          <PricingEstimator />
        </div>
        <div id="faq" className="reveal scroll-mt-28">
          <h2 className="flex items-center gap-3 text-2xl font-extrabold"><span className="faq-q"><HelpCircle className="size-5" /></span> Frequently Asked Questions</h2>
          <Accordion type="single" collapsible className="mt-7 space-y-3">
            {faqs.map(([q, a], i) => <AccordionItem key={q} value={`faq-${i}`} className="faq-item">
              <AccordionTrigger className="px-5 py-4 text-left text-base font-bold hover:no-underline">{q}</AccordionTrigger>
              <AccordionContent className="px-5 pb-5 text-base leading-7 text-muted-foreground">{a}</AccordionContent>
            </AccordionItem>)}
          </Accordion>
        </div>
      </div>
    </section>

    {/* FINAL CTA */}
    <section className="px-5 pb-20 sm:px-8">
      <div className="final-cta reveal mx-auto max-w-6xl">
        <p className="eyebrow justify-center text-white/80"><Video className="size-4" /> Ready when you are</p>
        <h2 className="mx-auto mt-4 max-w-2xl text-3xl font-extrabold leading-tight sm:text-4xl">Your next recording deserves a perfect edit.</h2>
        <p className="mx-auto mt-4 max-w-xl text-white/85">Upload once, replace anything, export free as many times as you want — for just $1.</p>
        <Button asChild size="lg" className="cta-white mt-9">{start("Start Editing for $1")}</Button>
      </div>
    </section>

    {/* FOOTER */}
    <footer className="footer-bg">
      <div className="mx-auto max-w-7xl px-5 py-14 sm:px-8">
        <div className="grid gap-12 sm:grid-cols-2 lg:grid-cols-[1.8fr_1fr_1fr_1fr]">
          <div>
            <BrandLogo />
            <p className="mt-5 max-w-xs leading-7 text-muted-foreground">AI Video Editing for Everyone. Make the words in your screen recording say exactly what you need.</p>
            <p className="mt-5 flex items-center gap-2 text-sm text-muted-foreground"><Lock className="size-4" /> Video editing stays on your device.</p>
          </div>
          <nav aria-label="Product"><h3 className="footer-h">Product</h3><div className="footer-links">
            <a href="#features">Features</a><a href="#workflow">How It Works</a><a href="#demo">Examples</a><a href="#pricing">Pricing</a>
          </div></nav>
          <nav aria-label="Workspace"><h3 className="footer-h">Workspace</h3><div className="footer-links">
            <Link to="/editor">Video editor</Link><Link to="/wallet">Wallet & payments</Link><Link to="/guide">Getting started</Link><a href="#faq">Frequently asked questions</a>
          </div></nav>
          <nav aria-label="Account"><h3 className="footer-h">Your account</h3><div className="footer-links">
            <Link to="/login" search={{ mode: "login" }}>Sign in</Link>
            <Link to="/login" search={{ mode: "signup" }}>Create an account</Link>
          </div></nav>
        </div>
        <div className="mt-12 flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-border pt-7 text-sm text-muted-foreground">
          <span>© {new Date().getFullYear()} {APP_NAME}. All rights reserved.</span>
          <span className="flex items-center gap-2"><ShieldCheck className="size-4 text-primary" /> Secure & Private</span>
          <span className="flex items-center gap-2"><Zap className="size-4 text-primary" /> Fast Processing</span>
          <span className="flex items-center gap-2"><InfinityIcon className="size-4 text-primary" /> No Watermark</span>
          <span className="flex items-center gap-2"><Headset className="size-4 text-primary" /> Support via guide</span>
        </div>
      </div>
    </footer>
    {showBar && !barClosed && <div className="sticky-cta" role="region" aria-label="Quick start">
      <span className="hidden items-center gap-2 font-bold sm:flex"><span className="live-pulse" /> Edit your recording for $1</span>
      <span className="font-bold sm:hidden">$1 per upload</span>
      <Button asChild size="sm" className="cta-primary sticky-cta-btn">{start("Start Editing")}</Button>
      <button type="button" aria-label="Dismiss" className="sticky-cta-x" onClick={() => setBarClosed(true)}><X className="size-4" /></button>
    </div>}
  </main>;
}

function HeroEditor() {
  const beforeRows = [
    { name: "Bangladesh", pct: "82.5%", w: "82.5%" },
    { name: "India", pct: "74.8%", w: "74.8%", changed: true },
    { name: "Pakistan", pct: "41.2%", w: "41.2%" },
    { name: "Brazil", pct: "18.6%", w: "18.6%" },
  ];
  const afterRows = [
    { name: "United States", pct: "82.5%", w: "82.5%", changed: true },
    { name: "Bangladesh", pct: "64.1%", w: "64.1%" },
    { name: "Pakistan", pct: "41.2%", w: "41.2%" },
    { name: "Brazil", pct: "18.6%", w: "18.6%" },
  ];
  const pane = (title: string, rows: typeof beforeRows, balance: string, after: boolean) => (
    <div className={`ba-pane ${after ? "ba-after" : "ba-before"}`}>
      <div className="ba-head">
        <span className={`ba-tag ${after ? "ba-tag-after" : ""}`}>{title}</span>
        <span className="ba-insights">Reel insights</span>
      </div>
      <p className="ba-countries">Top countries</p>
      <div className="ba-rows">
        {rows.map((r) => (
          <div key={r.name} className={`ba-row ${r.changed ? "ba-row-changed" : ""}`}>
            <span className="ba-row-top"><span className="ba-country">{r.name}</span><span className="ba-pct">{r.pct}</span></span>
            <span className="ba-track"><i style={{ width: r.w }} /></span>
          </div>
        ))}
      </div>
      <span className={`ba-balance ${after ? "ba-balance-new" : ""}`}>{balance}</span>
    </div>
  );
  return <div className="hero-editor-wrap">
    <div className="ai-badge float-soft" aria-hidden="true">AI</div>
    <div className="float-card float-card-a" aria-hidden="true"><BadgeCheck className="size-4 text-primary" /> Text replaced</div>
    <div className="float-card float-card-b" aria-hidden="true"><Radar className="size-4 text-primary" /> Tracking whole video</div>
    <div className="editor-mock" role="img" aria-label="Editor preview showing India 74.8 percent replaced with United States 82.5 percent and a balance changed from $12,580 to $64,920">
      <div className="editor-top">
        <span className="editor-title"><span className="play-dot"><Play className="size-3" /></span> Screen Recording Editor AI</span>
        <span className="editor-actions"><span className="res-chip">1080p</span><span className="export-chip"><Download className="size-3.5" /> Export MP4</span></span>
      </div>
      <div className="editor-body">
        <div className="editor-side" aria-hidden="true">
          <span className="side-active"><Type className="size-4" /> Text Replace</span>
          <span><Percent className="size-4" /> Progress</span>
          <span><Crosshair className="size-4" /> Tracking</span>
          <span><Volume2 className="size-4" /> Audio</span>
          <span><Download className="size-4" /> Export</span>
          <span className="side-note"><Sparkles className="size-3.5" /> AI detection on</span>
        </div>
        <div className="editor-stage">
          <div className="ba-grid">
            {pane("Before", beforeRows, "Balance: $12,580", false)}
            {pane("After", afterRows, "Balance: $64,920", true)}
          </div>
          <div className="replace-panel" aria-hidden="true">
            <div className="replace-row"><span className="replace-label"><Type className="size-3.5" /> Text</span><span className="replace-field">India</span><ArrowRight className="size-4 shrink-0 text-primary" /><span className="replace-field replace-field-new">United States</span><span className="replace-ok"><Check className="size-3.5" /> Applied</span></div>
            <div className="replace-row"><span className="replace-label"><Percent className="size-3.5" /> Value</span><span className="replace-field">74.8%</span><span className="pct-slider"><i /></span><span className="replace-field replace-field-new">82.5%</span></div>
          </div>
          <div className="mock-progress">
            <div className="mb-1.5 flex justify-between text-xs font-bold"><span className="text-muted-foreground">Progress bar</span><span className="text-primary">82.5%</span></div>
            <div className="demo-bar"><div className="demo-bar-fill animate-bar" /></div>
          </div>
          <div className="timeline" aria-hidden="true">
            <span className="play-dot"><Play className="size-3" /></span>
            <span className="timeline-track"><i /></span>
            <span className="timeline-time">0:00 / 2:34</span>
          </div>
        </div>
      </div>
    </div>
  </div>;
}

function DemoPreview() {
  const [edited, setEdited] = useState(true);
  const [playing, setPlaying] = useState(false);
  const rows = [
    { old: "India", next: "United States", before: "74.8%", after: "82.5%", w: edited ? "82.5%" : "74.8%" },
    { old: "Brazil", next: "UK", before: "8.4%", after: "50.0%", w: edited ? "50%" : "8.4%" },
    { old: "Mexico", next: "Canada", before: "4.1%", after: "21.3%", w: edited ? "21.3%" : "4.1%" },
  ];
  return <div className="demo-card">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
      <span className="flex items-center gap-2 text-xs font-bold text-muted-foreground"><Clapperboard className="size-4 text-primary" /> recording.mp4 · sample preview</span>
      <div className="flex rounded-full bg-muted p-1">
        {[false, true].map(v => <button key={String(v)} type="button" aria-pressed={edited === v} onClick={() => setEdited(v)} className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${edited === v ? "bg-primary text-primary-foreground shadow" : "text-muted-foreground"}`}>{v ? "After" : "Before"}</button>)}
      </div>
    </div>
    <div className="px-6 py-7 sm:px-8">
      <p className="text-xs font-bold tracking-wide text-muted-foreground">REEL INSIGHTS</p>
      <h3 className="mt-1 text-xl font-extrabold">Top countries</h3>
      <div className="mt-6 space-y-6">
        {rows.map(r => <div key={r.old}>
          <div className="mb-2 flex justify-between text-sm font-semibold"><span key={edited ? r.next : r.old} className="demo-swap">{edited ? r.next : r.old}</span><span key={edited ? r.after : r.before} className="demo-swap tabular-nums">{edited ? r.after : r.before}</span></div>
          <div className="demo-bar"><div className="demo-bar-fill" style={{ width: r.w }} /></div>
        </div>)}
      </div>
      <div className="timeline mt-8">
        <button type="button" aria-label={playing ? "Pause sample" : "Play sample"} onClick={() => setPlaying(!playing)} className="play-dot"><span>{playing ? <Pause className="size-3" /> : <Play className="size-3" />}</span></button>
        <span className="timeline-track"><i className={playing ? "playing" : ""} /></span>
        <span className="text-xs font-semibold text-muted-foreground">0:00 / 2:34</span>
        <span className="export-chip"><Download className="size-3.5" /> Export</span>
      </div>
    </div>
    <div className="flex items-center justify-between border-t border-border px-5 py-4 text-xs font-semibold text-muted-foreground">
      <span>Example recording — demo only</span>
      <span className="flex items-center gap-1.5 text-primary"><Check className="size-3.5" /> {edited ? "Replacements applied" : "Original text"}</span>
    </div>
  </div>;
}

const explorerTabs = [
  { id: "text", label: "Text Replace", icon: Type, title: "Replace any visible text", body: "Names, labels and balances are swapped in place, keeping the original font weight, colour and position.", chips: ["India → United States", "Balance $12,580 → $64,920"], stat: "Same style", statLabel: "font, size & colour matched" },
  { id: "pct", label: "Percentage", icon: Percent, title: "Percentages and bars together", body: "Change the value and the progress bar fill and colour are rebuilt to match the new percentage.", chips: ["74.8% → 82.5%", "Bar fill rebuilt"], stat: "82.5%", statLabel: "bar and value in sync" },
  { id: "track", label: "Tracking", icon: Radar, title: "Tracked across the whole video", body: "Repeated text is followed through scrolling screens and reappearing panels, so every occurrence updates.", chips: ["Scrolling lists", "Reappearing panels"], stat: "Every frame", statLabel: "checked while saving" },
  { id: "export", label: "Export", icon: Download, title: "MP4 export, original audio", body: "Download a high-quality MP4 with your original voice and sound untouched. Re-export the same upload free.", chips: ["MP4 output", "Free re-exports"], stat: "$1", statLabel: "per upload, no subscription" },
];
function FeatureExplorer() {
  const [tab, setTab] = useState(explorerTabs[0]);
  return <div className="explorer-card">
    <div className="explorer-tabs" role="tablist" aria-label="Feature explorer">
      {explorerTabs.map(t => <button key={t.id} type="button" role="tab" aria-selected={tab.id === t.id} onClick={() => setTab(t)} className={`explorer-tab ${tab.id === t.id ? "explorer-tab-active" : ""}`}><t.icon className="size-4" />{t.label}</button>)}
    </div>
    <div key={tab.id} className="explorer-body demo-swap">
      <div>
        <span className="feature-icon"><tab.icon className="size-5" /></span>
        <h3 className="mt-5 text-2xl font-extrabold">{tab.title}</h3>
        <p className="mt-3 max-w-md leading-7 text-muted-foreground">{tab.body}</p>
        <div className="mt-6 flex flex-wrap gap-2">{tab.chips.map(c => <span key={c} className="explorer-chip">{c}</span>)}</div>
      </div>
      <div className="explorer-stat">
        <Gauge className="size-6 text-primary" />
        <p className="stat-num mt-3">{tab.stat}</p>
        <p className="mt-1 text-sm font-semibold text-muted-foreground">{tab.statLabel}</p>
        <div className="demo-bar mt-6"><div className="demo-bar-fill animate-bar" /></div>
      </div>
    </div>
  </div>;
}

function DashboardPreview() {
  return <div className="browser-mock" role="img" aria-label="Editor dashboard preview">
    <div className="browser-top">
      <span className="browser-dots" aria-hidden="true"><i /><i /><i /></span>
      <span className="browser-url">screenrecordingeditor.site/editor</span>
      <span className="status-chip"><span className="live-pulse" /> Ready</span>
    </div>
    <div className="browser-body">
      <div className="browser-side" aria-hidden="true">
        <span className="side-active"><Clapperboard className="size-4" /> Editor</span>
        <span><ScanText className="size-4" /> Detect</span>
        <span><Replace className="size-4" /> Replace</span>
        <span><Download className="size-4" /> Export</span>
      </div>
      <div className="browser-main">
        <div className="flex items-center justify-between gap-3"><strong className="text-sm">Top countries</strong><span className="status-chip">Sample</span></div>
        {[["United States","82.5%","82.5%"],["UK","50.0%","50%"],["Canada","21.3%","21.3%"]].map(r => <div key={r[0]} className="mt-5">
          <div className="mb-1.5 flex justify-between text-sm font-semibold"><span>{r[0]}</span><span className="tabular-nums">{r[1]}</span></div>
          <div className="demo-bar"><div className="demo-bar-fill" style={{ width: r[2] }} /></div>
        </div>)}
        <div className="mt-6 flex flex-wrap gap-2">
          <span className="explorer-chip"><Check className="size-3.5" /> Text replaced</span>
          <span className="explorer-chip"><AudioLines className="size-3.5" /> Original audio</span>
          <span className="export-chip"><Download className="size-3.5" /> Export MP4</span>
        </div>
      </div>
    </div>
  </div>;
}

function PricingEstimator() {
  const [uploads, setUploads] = useState(5);
  return <div className="estimator">
    <div className="flex items-center justify-between gap-3">
      <strong className="flex items-center gap-2 text-sm"><Clock className="size-4 text-primary" /> Cost estimator</strong>
      <span className="text-sm font-bold text-muted-foreground">{uploads} upload{uploads === 1 ? "" : "s"}</span>
    </div>
    <input type="range" min={1} max={50} value={uploads} onChange={e => setUploads(Number(e.target.value))} className="estimator-range" aria-label="Number of uploads" />
    <p className="text-sm text-muted-foreground">Total: <strong className="grad-text text-xl font-extrabold">${uploads}</strong> — exports and re-downloads free.</p>
  </div>;
}
