import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, X, Video, RefreshCcw, ScanText, Percent, Radar, Volume2, Clapperboard, Lock, Check, Play, Pause, Upload, PencilLine, Save, Download, Sparkles, ShieldCheck, Zap, Infinity as InfinityIcon, Headset, Type, BarChart3, Crosshair, AudioLines, Film, Replace, MonitorSmartphone, CircleDollarSign, HelpCircle, MousePointerClick, ChartSpline, Wallet, Ticket, ShieldCheck as ShieldCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@/components/ui/accordion";
import { SiteHeader } from "@/components/site-header";
import { BrandLogo } from "@/components/brand-logo";
import { APP_NAME } from "@/lib/brand";
import { useSession } from "@/hooks/use-session";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [
    { title: `${APP_NAME} — Edit text in your screen recordings` },
    { name: "description", content: "Tap any text, percentage bar or graph curve inside your screen recording and edit it right there with AI. Original audio preserved, MP4 export, $1 per upload or an unlimited Pass from $15/month." },
    { property: "og:title", content: `${APP_NAME} — Edit text in your screen recordings` },
    { property: "og:description", content: "Detect text, tap to replace it, sync percentage bars and bend graph curves — without re-recording. $1 per upload." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
  ] }), component: Landing,
});

const strip = [
  { icon: MousePointerClick, title: "Tap-to-Edit Text", body: "Tap the text, type the change" },
  { icon: BarChart3, title: "Bar & Percentage Sync", body: "82.5% fills exactly 82.5%" },
  { icon: ChartSpline, title: "Graph Curve Bend", body: "Grab the curve, shape it your way" },
  { icon: Crosshair, title: "Whole-Video Tracking", body: "Save follows every screen" },
  { icon: AudioLines, title: "Original Audio", body: "Your sound stays untouched" },
];
const features = [
  { icon: ScanText, title: "AI Text Detection", body: "Pause on a clear frame and press Detect text. AI finds every word, number and percentage and outlines it right on the video.", demo: <div className="feat-demo"><span className="detect-box">Balance: $12,580</span></div> },
  { icon: MousePointerClick, title: "Direct Tap Text Replace", body: "No side list, no searching, no numbering. Tap the text on the video, type the new value in the popup beside it, adjust size if you want, and tap the next one.", demo: <div className="feat-demo"><span className="chip-old">India</span><ArrowRight className="size-4 text-primary" /><span className="chip-new">United States</span></div> },
  { icon: Percent, title: "Percentage = Bar Length", body: "Type a percentage and the bar becomes exactly that long — 82.5% fills 82.5% of the track, in preview, Save and export. The percentage text and bar stay in sync.", demo: <div className="w-full"><div className="mb-2 flex justify-between text-sm font-bold"><span className="text-muted-foreground line-through">74.8%</span><span className="text-primary">82.5%</span></div><div className="demo-bar"><div className="demo-bar-fill" style={{ width: "82.5%" }} /></div></div> },
  { icon: BarChart3, title: "Bar Blur, Dark & Thickness", body: "Tap the bar itself for its own options: Blur, Dark / Brightness, Thickness (thick or thin) and Left / Right / Up / Down. Drag it, or pinch to change thickness.", demo: <div className="feat-demo"><span className="mini-chip">Blur</span><span className="mini-chip">Dark</span><span className="mini-chip">Thickness</span></div> },
  { icon: ChartSpline, title: "Graph Curve Bend", body: "Click the graph curve, grab the existing line and drag it any way — up, down, left or right. The dotted curve bends too, and the whole graph can shift. No new points, no new graph.", demo: <svg className="graph-demo" viewBox="0 0 220 72" role="img" aria-label="Pink graph curve bent upward with a dotted curve"><path d="M6 14 C50 16 70 44 112 46 C150 48 168 44 214 42" fill="none" stroke="#9CA3AF" strokeWidth="3" strokeDasharray="2 7" strokeLinecap="round" /><path d="M6 58 C46 62 66 58 96 40 C128 20 160 12 214 10" fill="none" stroke="#E879F9" strokeWidth="4" strokeLinecap="round" /><circle cx="214" cy="10" r="5" fill="#E879F9" /></svg> },
  { icon: Radar, title: "Save Tracks the Whole Video", body: "Edit everything first, then press Save once. Replacements follow scrolling, sliding, tab changes and reappearing text across the full recording.", demo: <div className="feat-demo"><Crosshair className="size-8 text-primary float-soft" /><span className="text-sm font-semibold">Tracked on every screen</span></div> },
  { icon: Volume2, title: "Original Audio & MP4 Export", body: "Your voice and sound stay untouched. Export renders a high-quality MP4, and re-exports of the same upload are always free.", demo: <div className="feat-demo"><span className="wave" aria-hidden="true">{[10,18,26,14,22,30,16,24,12,20].map((h,i)=><i key={i} style={{height:h}} />)}</span><span className="mp4-badge"><Film className="size-4" /> MP4</span></div> },
  { icon: ShieldCheckIcon, title: "Private, Phone & Desktop", body: "Editing, tracking and export run in your browser — only one still frame is sent to AI to read the text. Works on phone and computer.", demo: <div className="feat-demo"><span className="device-chip"><MonitorSmartphone className="size-5" /> Phone + Desktop</span></div> },
];
const steps = [
  { icon: Upload, title: "Upload", body: "Create a free account, add funds to your wallet, then upload your recording (MP4, MOV and more). One upload costs $1." },
  { icon: ScanText, title: "Detect text", body: "Pause where the text is clear and press Detect text. AI outlines every word, number and percentage on the video." },
  { icon: MousePointerClick, title: "Tap & edit", body: "Tap text to replace it, tap a bar for percentage, blur, dark and thickness, or grab a graph curve and bend it your way." },
  { icon: Save, title: "Save", body: "Press Save once. Every edit is tracked through the whole video — scrolling, sliding and reappearing text included." },
  { icon: Download, title: "Export free", body: "Export your MP4 with the original audio. Re-exports and repeat downloads of the same upload cost nothing." },
];
const faqs = [
  ["How does editing work?", "Create a free account, add funds to your wallet and upload your recording ($1). Pause on a clear frame, press Detect text, then tap any text on the video and type the replacement right there. Press Save once so edits follow the whole video, then export your MP4 free."],
  ["Is there a side list or search for text?", "No. After Detect text, every word gets a faint outline on the video itself. Tap the text you want, edit it in the small popup beside it, then tap the next one. No list, no searching, no numbering."],
  ["How do percentage bars work?", "Type a percentage and the bar becomes exactly that long — 82.5% fills 82.5% of the bar, in preview, Save and export. Tap the bar itself for Blur, Dark / Brightness, Thickness and Left / Right / Up / Down options."],
  ["Can I edit a graph curve?", "Yes. Click Edit graph or tap the curve itself, then grab the existing line and drag it up, down, left or right — the same curve bends, nothing new is added. The dotted curve bends too, and you can shift the whole graph. Save once and the bent curve follows the whole video."],
  ["Does editing affect my original audio?", "No. Your original audio is preserved in the exported MP4."],
  ["Can repeated or scrolling text be replaced?", "Yes. Save scans the recording and tracks each edit wherever it is visible, including scrolling, sliding, tab changes and reappearing text. Keep the editor open until Save finishes and check the preview before exporting."],
  ["Which video formats are supported?", "Any common video format (MP4, MOV, WebM, MKV and more). If your browser can't play it directly, it's converted to MP4 on your device when supported. Export is MP4."],
  ["How much does it cost?", "Creating an account is free. Pay per upload: add funds to your wallet and each video costs $1, on any device. Or buy a Pass for unlimited uploads — Monthly $15, 6 Months $49, Yearly $99, Lifetime $499. Exports and repeat downloads are free."],
  ["What is a Pass?", "A Pass gives you unlimited video uploads and edits while it is valid: Monthly Pass $15 for 1 month, 6 Months Pass $49, Yearly Pass $99, and Lifetime Pass $499 forever. Buy it in Wallet & Pass with OxaPay or your wallet balance; it activates as soon as payment is confirmed."],
  ["How many devices can I use a Pass on?", "A Pass works on 1 device only — the first device you use it on. Logging out and in on another device does not move the pass. Wallet pay-per-upload ($1) works on unlimited devices."],
  ["I need my Pass on a second device. What do I do?", "Message Support from your account and ask for an extra device. Support replies in your ticket and can raise your device limit to 2, 3 or more after you agree. If your device changed, support can reset your registered device."],
  ["What happens when my Pass expires?", "Uploads go back to $1 each from your wallet balance, on any device. You can buy a new pass any time; buying while a pass is active extends your validity."],
  ["Is my uploaded video secure?", "Video editing, tracking and export happen in your browser. Only a single still frame is sent to the AI to read the text; the full video is not uploaded for editing."],
  ["Does it work on my phone?", "Yes. The editor works on phone and desktop — on a phone you tap the text, bar or curve directly with your finger, and rendering happens on your device."],
];

function Landing() {
  const { session } = useSession();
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
    <SiteHeader />
    {/* HERO */}
    <section className="hero-bg relative overflow-hidden">
      <div className="hero-mesh" aria-hidden="true" /><div className="hero-grid" aria-hidden="true" /><div className="blob blob-a" aria-hidden="true" /><div className="blob blob-b" aria-hidden="true" /><div className="hero-mask" aria-hidden="true" />
      <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 pb-16 pt-12 sm:px-8 lg:grid-cols-2 lg:pb-24 lg:pt-20">
        <div className="reveal">
          <p className="hero-badge"><Sparkles className="size-4" /> Tap-to-Edit AI Screen Recording Editor</p>
          <h1 className="mt-6 font-display text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl xl:text-6xl">Your Screen Recording.<br /><span className="grad-text">Perfected with AI.</span></h1>
          <p className="mt-6 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg">Detect the text, tap it right on the video and type the change. Sync percentage bars, bend graph curves, then Save once — every edit follows the whole recording, with your original audio.</p>
          <div className="hero-ctas mt-9 flex flex-wrap gap-4">
            <Button asChild size="lg" className="cta-primary"><Link to="/editor">Start Editing Now <ArrowRight className="size-4" /></Link></Button>
            <Button asChild variant="outline" size="lg" className="cta-ghost"><a href="#demo"><Play className="size-4" /> Watch Product Demo</a></Button>
          </div>
          <ul className="hero-chips mt-9 text-sm font-semibold">
            {[{icon:CircleDollarSign,t:"$1 Per Upload · Any Device"},{icon:Ticket,t:"Unlimited Pass Available"},{icon:MousePointerClick,t:"Tap to Edit"},{icon:InfinityIcon,t:"Free Exports"}].map(x => <li key={x.t} className="trust-item"><x.icon className="size-4" />{x.t}</li>)}
          </ul>
        </div>
        <div className="reveal"><HeroEditor /></div>
      </div>
      <div className="relative mx-auto max-w-7xl px-5 pb-14 sm:px-8">
        <ul className="glass-strip reveal grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-5">
          {strip.map(s => <li key={s.title} className="strip-item"><span className="strip-icon"><s.icon className="size-5" /></span><span className="strip-text"><strong className="block text-sm">{s.title}</strong><span className="strip-body text-xs text-muted-foreground">{s.body}</span></span></li>)}
        </ul>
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
            <p className="compare-foot"><RefreshCcw className="size-4 shrink-0" /> Hours of work, repeated for one small change.</p>
          </article>
          <article className="compare-card compare-new reveal">
            <span className="compare-tag compare-tag-new"><Sparkles className="size-4" /> With Screen Recording Editor AI</span>
            <h3 className="mt-5 text-2xl font-extrabold">Replace it in place</h3>
            <ul className="compare-list">
              {["AI outlines every word, number and percentage on the video","Tap the text and type — style, size and position stay original","Bars sync to the percentage; graph curves bend by hand","Save tracks it all, export MP4 free with original audio"].map(t => <li key={t}><Check className="size-5 shrink-0 text-emerald-500" />{t}</li>)}
            </ul>
            <Button asChild size="lg" className="cta-primary mt-8">{start("Start Editing Now")}</Button>
          </article>
        </div>
      </div>
    </section>

    {/* FEATURES */}
    <section id="features" className="section-pad scroll-mt-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="reveal features-head">
          <div>
            <p className="eyebrow">Features</p>
            <h2 className="section-title mt-4">Powerful Features for <span className="grad-text">Screen Editors</span></h2>
          </div>
          <p className="features-head-copy text-lg text-muted-foreground">Tap-to-edit text, percentage bars that sync themselves, graph curves you bend by hand — detection, editing, tracking and export in one editor.</p>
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
          <p className="mt-5 text-lg leading-8 text-muted-foreground">This is a sample preview of how an edit looks — tap a country name, balance or percentage and it updates in place, bar included, in the same position and style.</p>
          <ul className="mt-8 grid gap-3 text-base sm:grid-cols-2">
            {["Direct tap editing, no side list", "Percentage = exact bar length", "Graph & dotted curve bend", "Original size, colour & style", "Scrolling text tracking", "Original audio"].map(t => <li key={t} className="flex items-center gap-2.5"><Check className="size-5 shrink-0 rounded-full bg-primary p-1 text-primary-foreground" />{t}</li>)}
          </ul>
          <Button asChild size="lg" className="cta-primary mt-10">{start("Try it on your video")}</Button>
        </div>
        <div className="reveal"><DemoPreview /></div>
      </div>
    </section>

    {/* PRICING + FAQ */}
    <section id="pricing" className="section-pad lavender scroll-mt-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="reveal text-center">
          <p className="eyebrow justify-center">Pricing</p>
          <h2 className="section-title mt-4">Pay per upload, or go <span className="grad-text">unlimited with a Pass</span></h2>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-muted-foreground">$1 per upload from your wallet works on any device. A Pass gives unlimited uploads on <strong>1 device only</strong> — extra devices can be added by Support.</p>
        </div>
        <div className="reveal choice-line" aria-label="Choose how to pay">
          <span><CircleDollarSign className="size-4" />Just one video? Pay $1 for that upload.</span>
          <span><InfinityIcon className="size-4" />Many videos? Take an Unlimited Pass.</span>
        </div>
        <article className="price-single reveal mt-8">
          <div>
            <span className="price-single-badge">Start here · Single video</span>
            <h3 className="mt-4 font-display text-2xl font-bold">Pay per upload</h3>
            <p className="mt-2"><span className="price-amount">$1<small> / upload</small></span></p>
            <p className="mt-3 max-w-md leading-7 text-muted-foreground">Top up your wallet with $1, $2, $5, $10, $20 or any custom amount. Each upload uses $1 — exports and re-exports of that video are free.</p>
          </div>
          <div>
            <ul className="grid gap-2.5 text-[0.95rem] text-muted-foreground">
              <li className="flex gap-2.5"><Check className="mt-0.5 size-5 shrink-0 text-success" /><span><strong className="text-foreground">Unlimited devices</strong> — log in on phone, laptop, anywhere</span></li>
              <li className="flex gap-2.5"><Check className="mt-0.5 size-5 shrink-0 text-success" />No pass or subscription needed</li>
              <li className="flex gap-2.5"><Check className="mt-0.5 size-5 shrink-0 text-success" />Tap-edit text, bars &amp; graph curves, Save, free MP4 export</li>
            </ul>
            <Button asChild size="lg" className="cta-primary mt-6 w-full sm:w-auto">{start("Start with a single video — $1")}</Button>
          </div>
        </article>
        <h3 className="reveal mt-12 text-center font-display text-2xl font-bold">Or go unlimited with a <span className="grad-text">Pass</span></h3>
        <p className="reveal mx-auto mt-2 max-w-2xl text-center text-muted-foreground">Unlimited uploads and edits while the pass is valid, on <strong className="text-foreground">1 device only</strong>. Extra devices can be added by Support.</p>
        <div className="price-pass-grid reveal mt-8">
          {[
            { name: "Monthly Pass", price: "$15", per: "1 month", popular: false },
            { name: "6 Months Pass", price: "$49", per: "6 months", popular: false },
            { name: "Yearly Pass", price: "$99", per: "1 year", popular: true },
            { name: "Lifetime Pass", price: "$499", per: "lifetime", popular: false },
          ].map(plan => <article key={plan.name} className={`price-card relative ${plan.popular ? "price-card-popular" : ""}`}>
            {plan.popular && <span className="absolute -top-3 left-4 rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-primary-foreground">Most popular</span>}
            <h4 className="font-display text-lg font-bold">{plan.name}</h4>
            <p className="mt-2"><span className="price-amount">{plan.price}<small> / {plan.per}</small></span></p>
            <ul className="mt-4 grid gap-2 text-sm leading-6 text-muted-foreground">
              <li className="flex gap-2"><InfinityIcon className="mt-0.5 size-4 shrink-0 text-primary" />Unlimited uploads &amp; edits</li>
              <li className="flex gap-2"><MonitorSmartphone className="mt-0.5 size-4 shrink-0 text-primary" /><span><strong className="text-foreground">1 device only</strong> — extra device via Support</span></li>
              <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" />Tap-edit, Save &amp; free MP4 export</li>
            </ul>
            <Button asChild size="lg" variant={plan.popular ? "default" : "outline"} className={`mt-6 h-12 w-full ${plan.popular ? "cta-primary" : ""}`}><Link to="/wallet">Get {plan.name}</Link></Button>
          </article>)}
        </div>
        <div className="support-strip reveal mt-8">
          <p className="flex items-start gap-3 text-[0.95rem] leading-6 text-muted-foreground"><Headset className="mt-0.5 size-6 shrink-0 text-primary" /><span><strong className="text-foreground">Need help choosing, or an extra device for your pass?</strong><br />Message Support from your account — we reply in your ticket and can raise your device limit to 2, 3 or more. A pass stays on its first device until Support changes it.</span></p>
          <Button asChild size="lg" className="cta-primary shrink-0"><Link to="/support" search={{ topic: "extra_device" }}><Headset className="size-4" />Talk to Support</Link></Button>
        </div>
        <div id="faq" className="reveal mx-auto mt-16 max-w-3xl scroll-mt-28">
          <h2 className="flex items-center gap-3 text-2xl font-extrabold"><span className="faq-q"><HelpCircle className="size-5" /></span> Frequently Asked Questions</h2>
          <Accordion type="single" collapsible className="mt-7 space-y-3">
            {faqs.map(([q, a], i) => <AccordionItem key={q} value={`faq-${i}`} className="faq-item">
              <AccordionTrigger className="faq-trigger px-5 py-4 text-left text-base font-bold hover:no-underline">{q}</AccordionTrigger>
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
        <h2 className="final-cta-title mx-auto mt-4 max-w-3xl text-3xl font-extrabold leading-tight sm:text-4xl">Your next recording deserves a perfect edit.</h2>
        <p className="final-cta-copy mx-auto mt-4 max-w-2xl text-white/85">Upload once, tap-edit text, bars and graph curves, export free as many times as you want — $1 per upload, or unlimited with a Pass.</p>
        <Button asChild size="lg" className="cta-white mt-9">{start("Start Editing")}</Button>
      </div>
    </section>

    {/* FOOTER */}
    <footer className="footer-bg">
      <div className="mx-auto max-w-7xl px-5 py-14 sm:px-8">
        <div className="grid gap-12 sm:grid-cols-2 lg:grid-cols-[1.8fr_1fr_1fr_1fr]">
          <div>
            <BrandLogo variant="full" />
            <p className="mt-5 max-w-xs leading-7 text-muted-foreground">Tap-to-edit AI for screen recordings. Make the words, bars and graph curves say exactly what you need.</p>
            <p className="mt-5 flex items-center gap-2 text-sm text-muted-foreground"><Lock className="size-4" /> Video editing stays on your device.</p>
          </div>
          <nav aria-label="Product"><h3 className="footer-h">Product</h3><div className="footer-links">
            <a href="#features">Features</a><a href="#workflow">How It Works</a><a href="#demo">Examples</a><a href="#pricing">Pricing</a>
          </div></nav>
          <nav aria-label="Workspace"><h3 className="footer-h">Workspace</h3><div className="footer-links">
            <Link to="/editor">Video editor</Link><Link to="/wallet">Wallet & Pass</Link><Link to="/support">Support</Link><Link to="/guide">Getting started</Link><a href="#faq">Frequently asked questions</a>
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
          <span className="flex items-center gap-2"><InfinityIcon className="size-4 text-primary" /> Free re-exports</span>
          <span className="flex items-center gap-2"><Headset className="size-4 text-primary" /> Step-by-step guide included</span>
        </div>
      </div>
    </footer>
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
          <div key={r.name} className={`ba-row ${r.changed ? "ba-row-changed" : ""} ${r.name === "Brazil" ? "ba-row-extra" : ""}`}>
            <span className="ba-row-top"><span className="ba-country">{r.name}</span><span className="ba-pct">{r.pct}</span></span>
            <span className="ba-track"><i style={{ width: r.w }} /></span>
          </div>
        ))}
      </div>
      <span className={`ba-balance ${after ? "ba-balance-new" : ""}`}>{balance}</span>
    </div>
  );
  return <div className="hero-editor-wrap">
    <div className="editor-mock" role="img" aria-label="Editor preview showing India 74.8 percent replaced with United States 82.5 percent and a balance changed from $12,580 to $64,920">
      <div className="editor-top">
        <span className="editor-title"><span className="play-dot"><Play className="size-3" /></span> Screen Recording Editor AI</span>
        <span className="editor-actions"><span className="res-chip">1080p</span><span className="export-chip"><Download className="size-3.5" /> Export<span className="mock-mp4">&nbsp;MP4</span></span></span>
      </div>
      <div className="editor-body">
        <div className="editor-side" aria-hidden="true">
          <span className="side-active"><MousePointerClick className="size-4" /> Tap to Edit</span>
          <span className="side-extra"><ScanText className="size-4" /> Detect Text</span>
          <span><Percent className="size-4" /> Bar & %</span>
          <span><ChartSpline className="size-4" /> Graph Bend</span>
          <span><Crosshair className="size-4" /> Tracking</span>
          <span className="side-audio"><Volume2 className="size-4" /> Audio</span>
          <span className="side-extra"><Save className="size-4" /> Save</span>
          <span><Download className="size-4" /> Export</span>
          <span className="side-wallet"><CircleDollarSign className="size-4" /> $1 / upload</span>
          <span className="side-note"><Sparkles className="size-3.5" /> AI detection on</span>
        </div>
        <div className="editor-stage">
          <div className="ba-grid">
            {pane("Before", beforeRows, "Balance: $12,580", false)}
            {pane("After", afterRows, "Balance: $64,920", true)}
          </div>
          <div className="replace-panel" aria-hidden="true">
            <div className="replace-row"><span className="replace-label"><MousePointerClick className="size-3.5" /> Tap text</span><span className="replace-field">India</span><ArrowRight className="size-4 shrink-0 text-primary" /><span className="replace-field replace-field-new">United States</span><span className="replace-ok"><Check className="size-3.5" /> Applied</span></div>
            <div className="replace-row"><span className="replace-label"><Percent className="size-3.5" /> Bar %</span><span className="replace-field">74.8%</span><span className="pct-slider"><i /></span><span className="replace-field replace-field-new">82.5%</span></div>
            <div className="replace-row"><span className="replace-label"><ChartSpline className="size-3.5" /> Graph</span><svg className="graph-demo graph-demo-sm" viewBox="0 0 220 72" aria-hidden="true"><path d="M6 14 C50 16 70 44 112 46 C150 48 168 44 214 42" fill="none" stroke="#9CA3AF" strokeWidth="3" strokeDasharray="2 7" strokeLinecap="round" /><path d="M6 58 C46 62 66 58 96 40 C128 20 160 12 214 10" fill="none" stroke="#E879F9" strokeWidth="4" strokeLinecap="round" /></svg><span className="replace-ok"><Check className="size-3.5" /> Bent</span></div>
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
      <div className="demo-toggle flex rounded-full bg-muted p-1">
        {[false, true].map(v => <button key={String(v)} type="button" aria-pressed={edited === v} onClick={() => setEdited(v)} className={`demo-toggle-btn rounded-full px-5 text-xs font-bold transition ${edited === v ? "bg-primary text-primary-foreground shadow" : "text-muted-foreground"}`}>{v ? "After" : "Before"}</button>)}
      </div>
    </div>
    <div className="px-6 py-6 sm:px-8">
      <p className="text-xs font-bold tracking-wide text-muted-foreground">REEL INSIGHTS</p>
      <h3 className="mt-1 text-xl font-extrabold">Top countries</h3>
      <div className="mt-5 space-y-5">
        {rows.map(r => <div key={r.old}>
          <div className="mb-2 flex justify-between text-sm font-semibold"><span key={edited ? r.next : r.old} className="demo-swap">{edited ? r.next : r.old}</span><span key={edited ? r.after : r.before} className="demo-swap tabular-nums">{edited ? r.after : r.before}</span></div>
          <div className="demo-bar"><div className="demo-bar-fill" style={{ width: r.w }} /></div>
        </div>)}
      </div>
      <div className="demo-balance"><span className="text-muted-foreground">Balance</span><span className="demo-balance-old">$12,580</span><ArrowRight className="size-4 text-primary" /><span className="demo-balance-new">$64,920</span></div>
      <div className="timeline mt-6">
        <button type="button" aria-label={playing ? "Pause sample" : "Play sample"} onClick={() => setPlaying(!playing)} className="play-dot demo-play"><span>{playing ? <Pause className="size-3" /> : <Play className="size-3" />}</span></button>
        <span className="timeline-track"><i className={playing ? "playing" : ""} /></span>
        <span className="text-xs font-semibold text-muted-foreground">0:00 / 2:34</span>
        <span className="export-chip"><Download className="size-3.5" /> Export</span>
      </div>
    </div>
    <div className="demo-foot flex items-center justify-between gap-3 border-t border-border px-5 py-4 text-xs font-semibold text-muted-foreground">
      <span>Example recording — demo only</span>
      <span className="flex items-center gap-1.5 text-primary"><Check className="size-3.5" /> {edited ? "Replacements applied" : "Original text"}</span>
    </div>
  </div>;
}



