import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Check, Download, Lock, Percent, Play, Save, ScanText, MousePointerClick, ChartSpline, Crosshair, Headset } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/brand-logo";

/** Login wall for /editor: header + a clean editor preview beside the sign-in card. */
export function AuthGate() {
  return <main className="studio-bg flex min-h-svh flex-col bg-background text-foreground">
    <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
      <Link to="/" className="min-w-0 text-left"><BrandLogo variant="full" /></Link>
      <Button asChild variant="outline" className="h-10 shrink-0 rounded-[0.65rem] border-[#EAE6F5] bg-white px-4">
        <Link to="/"><ArrowLeft className="size-4" />Back to home</Link>
      </Button>
    </header>
    <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-[minmax(0,1fr)] items-center gap-10 px-5 pb-14 pt-4 sm:px-8 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:gap-14">
      <section aria-hidden="true" className="auth-preview order-2 min-w-0 lg:order-1">
        <p className="eyebrow">Screen Recording Editor AI</p>
        <h2 className="mt-3 max-w-md text-3xl font-extrabold leading-tight tracking-tight">Tap-edit text, bars and graph curves.</h2>
        <p className="mt-3 max-w-md leading-7 text-muted-foreground">AI outlines every word on the video. Tap text, bars or the graph curve to edit them right there, Save once, and the whole video updates in place — original audio preserved.</p>
        <div className="editor-mock mt-7">
          <div className="editor-top">
            <span className="editor-title"><span className="play-dot"><Play className="size-3" /></span> Screen Recording Editor AI</span>
            <span className="editor-actions"><span className="res-chip">1080p</span><span className="export-chip">Export MP4</span></span>
          </div>
          <div className="editor-body">
            <div className="editor-side">
              <span className="side-active"><MousePointerClick className="size-4" /> Tap to Edit</span>
              <span className="side-extra"><ScanText className="size-4" /> Detect Text</span>
              <span><Percent className="size-4" /> Bar & %</span>
              <span><ChartSpline className="size-4" /> Graph Bend</span>
              <span><Crosshair className="size-4" /> Tracking</span>
              <span className="side-extra"><Save className="size-4" /> Save</span>
              <span><Download className="size-4" /> Export</span>
              <span className="side-note"><Check className="size-3.5" /> AI detection on</span>
            </div>
            <div className="editor-stage">
              <div className="ba-grid">
                <div className="ba-pane ba-before">
                  <div className="ba-head"><span className="ba-tag">Before</span><span className="ba-insights">Reel insights</span></div>
                  <p className="ba-countries">Top countries</p>
                  <div className="ba-rows">
                    <div className="ba-row ba-row-changed"><span className="ba-row-top"><span className="ba-country">India</span><span className="ba-pct">74.8%</span></span><span className="ba-track"><i style={{ width: "74.8%" }} /></span></div>
                    <div className="ba-row"><span className="ba-row-top"><span className="ba-country">Pakistan</span><span className="ba-pct">41.2%</span></span><span className="ba-track"><i style={{ width: "41.2%" }} /></span></div>
                  </div>
                  <span className="ba-balance">Balance: $12,580</span>
                </div>
                <div className="ba-pane ba-after">
                  <div className="ba-head"><span className="ba-tag ba-tag-after">After</span><span className="ba-insights">Reel insights</span></div>
                  <p className="ba-countries">Top countries</p>
                  <div className="ba-rows">
                    <div className="ba-row ba-row-changed"><span className="ba-row-top"><span className="ba-country">United States</span><span className="ba-pct">82.5%</span></span><span className="ba-track"><i style={{ width: "82.5%" }} /></span></div>
                    <div className="ba-row"><span className="ba-row-top"><span className="ba-country">Pakistan</span><span className="ba-pct">41.2%</span></span><span className="ba-track"><i style={{ width: "41.2%" }} /></span></div>
                  </div>
                  <span className="ba-balance ba-balance-new">Balance: $64,920</span>
                </div>
              </div>
              <div className="replace-panel">
                <div className="replace-row"><span className="replace-label"><MousePointerClick className="size-3.5" /> Tap text</span><span className="replace-field">India</span><ArrowRight className="size-4 shrink-0 text-primary" /><span className="replace-field replace-field-new">United States</span><span className="replace-ok"><Check className="size-3.5" /> Applied</span></div>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className="order-1 min-w-0 lg:order-2">
        <div className="panel auth-card mx-auto w-full max-w-md space-y-5 p-7 text-center sm:p-8">
          <div className="flex justify-center text-left"><BrandLogo variant="full" /></div>
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#EDE9FE] text-[#6D28D9]"><Lock className="size-6" /></span>
          <h1 className="font-display text-2xl font-bold">Sign in to open the editor</h1>
          <p className="mx-auto max-w-sm text-sm leading-6 text-muted-foreground">Create a free account with any email — no verification needed. Single uploads cost $1 from your wallet on any device, or choose an Unlimited Pass later.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Button asChild className="h-11 rounded-[0.7rem] bg-[#6D28D9] font-bold hover:bg-[#5B21B6]"><Link to="/login" search={{ mode: "signup" }}>Create account</Link></Button>
            <Button asChild variant="outline" className="h-11 rounded-[0.7rem] border-[#DDD6FE] font-bold"><Link to="/login" search={{ mode: "login" }}>Sign in</Link></Button>
          </div>
          <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-[#EAE6F5] pt-5 text-xs font-semibold text-muted-foreground">
            <li className="flex items-center gap-1.5"><Check className="size-3.5 text-[#6D28D9]" />$1 per upload</li>
            <li className="flex items-center gap-1.5"><Check className="size-3.5 text-[#6D28D9]" />Free exports</li>
            <li className="flex items-center gap-1.5"><Check className="size-3.5 text-[#6D28D9]" />Unlimited Pass available</li>
          </ul>
          <p className="text-sm text-muted-foreground">Need help? <Link to="/support" className="inline-flex min-h-11 items-center gap-1.5 font-bold text-primary hover:underline"><Headset className="size-4" />Talk to Support</Link></p>
        </div>
      </section>
    </div>
  </main>;
}
