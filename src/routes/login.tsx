import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Loader2, Mail, KeyRound, ArrowRight, Eye, EyeOff, ArrowLeft, Check, ShieldCheck, MousePointerClick, ChartSpline, Crosshair, CircleDollarSign, Ticket, Headset } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BrandLogo, LogoMark } from "@/components/brand-logo";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/use-session";
import { APP_NAME } from "@/lib/brand";
import { authErrorMessage, waitForAuth } from "@/lib/auth-feedback";

export const Route = createFileRoute("/login")({
  validateSearch: (s: Record<string, unknown>): { mode: "login" | "signup" } => ({ mode: s["mode"] === "signup" ? "signup" : "login" }),
  head: () => ({ meta: [
    { title: `Sign in or create an account — ${APP_NAME}` },
    { name: "description", content: "Sign in or create a free Screen Recorder AI account to upload and edit your recording. Each upload costs $1; export is free." },
    { property: "og:title", content: `Sign in or create an account — ${APP_NAME}` },
    { property: "og:description", content: "Your screen recording workspace. Free signup, no email verification, $1 per upload. Export is free." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }, { property: "og:image", content: "/og-image.png" },
  ] }), component: LoginPage,
});
function LoginPage() {
  const { mode } = Route.useSearch();
  const navigate = useNavigate();
  const { session } = useSession();
  const [email, setEmail] = useState(""), [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"" | "email" | "reset">("");
  const [notice, setNotice] = useState(""), [failure, setFailure] = useState(false);
  const [showPassword, setShowPassword] = useState(false), [existingAccount, setExistingAccount] = useState(false);
  const action = useRef(false), emailInput = useRef<HTMLInputElement>(null);
  const signup = mode === "signup";
  useEffect(() => { if (session) void navigate({ to: "/editor", replace: true }); }, [session, navigate]);
  useEffect(() => { setNotice(""); setFailure(false); setExistingAccount(false); }, [mode]);
  async function run(kind: "email" | "reset", task: () => Promise<void>) {
    if (action.current) return;
    action.current = true; setBusy(kind); setNotice(""); setFailure(false); setExistingAccount(false);
    try { await task(); }
    catch (error) {
      setNotice(authErrorMessage(error)); setFailure(true);
      const code = error && typeof error === "object" && "code" in error ? error.code : "";
      setExistingAccount(code === "user_already_exists");
    } finally { action.current = false; setBusy(""); }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    await run("email", async () => {
      const result = await waitForAuth(signup
        ? supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: `${window.location.origin}/login` } })
        : supabase.auth.signInWithPassword({ email: email.trim(), password }));
      if (result.error) throw result.error;
      if (result.data.session) { await navigate({ to: "/editor", replace: true }); return; }
      setNotice("Your account has been created. Sign in with the same email and password.");
    });
  }
  async function resetPassword() {
    if (!emailInput.current?.reportValidity() || !email.trim()) { emailInput.current?.focus(); return; }
    await run("reset", async () => {
      const result = await waitForAuth(supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/auth/reset` }));
      if (result.error) throw result.error;
      setNotice("If this email has an account, a password reset link will arrive in your inbox.");
    });
  }
  const features = [
    { icon: MousePointerClick, title: "Tap-to-edit text & bars", text: "Detect, then tap any text or bar on the video and edit it right there." },
    { icon: ChartSpline, title: "Graph curve bend", text: "Grab the existing curve — dotted too — and shape it exactly your way." },
    { icon: Crosshair, title: "Save tracks the whole video", text: "Scrolling, sliding and reappearing text updated in one Save. Original audio kept." },
  ];
  return <main className="login-shell min-h-screen text-foreground">
    <div className="login-glow" aria-hidden="true" />
    <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-5">
      <Link to="/"><BrandLogo /></Link>
      <div className="flex items-center gap-2">
        <Button asChild variant="outline" size="sm" className="header-support h-11"><Link to="/support"><Headset className="size-4" />Support</Link></Button>
        <Button asChild variant="ghost" size="sm" className="login-back h-11"><Link to="/"><ArrowLeft className="size-4" /><span className="hidden sm:inline">Back to home</span></Link></Button>
      </div>
    </header>
    <div className="relative z-10 mx-auto grid w-full max-w-6xl items-stretch gap-6 px-5 pb-14 pt-2 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-10 lg:pt-6">
      <section className="login-panel relative order-2 overflow-hidden p-6 sm:p-10 lg:order-1 text-white shadow-[0_30px_70px_-30px_rgb(124_58_237/0.65)] sm:p-10">
        <div className="login-panel-grid" aria-hidden="true" />
        <div className="relative">
          <p className="flex items-center gap-3 text-sm font-semibold text-white/85"><LogoMark className="size-11" />Screen Recording Editor AI</p>
          <h2 className="mt-3 max-w-md text-3xl font-bold leading-[1.18] tracking-tight sm:text-[2rem]">Edit text, bars and graph curves inside your recording.</h2>
          <p className="mt-3 max-w-md text-sm leading-6 text-white/80 sm:text-base">Upload once, tap the text on the video and change it in place. No re-recording, original audio kept, MP4 export free.</p>
          <ul className="mt-8 space-y-4">
            {features.map(f => <li key={f.title} className="flex gap-3.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25"><f.icon className="size-5" /></span>
              <span><span className="block text-sm font-bold">{f.title}</span><span className="mt-0.5 block text-sm leading-5 text-white/75">{f.text}</span></span>
            </li>)}
          </ul>
          <div className="login-mini mt-10 hidden rounded-2xl bg-white/10 p-4 ring-1 ring-white/20 backdrop-blur sm:block" aria-hidden="true">
            <div className="flex items-center justify-between text-xs font-bold"><span className="inline-flex items-center gap-2"><span className="login-live-dot" />Top countries</span><span className="rounded-full bg-white/15 px-2 py-0.5">1080p</span></div>
            <div className="mt-3 space-y-2 text-xs font-semibold">
              <div className="flex items-center gap-3"><span className="w-24 shrink-0">United States</span><span className="login-bar"><span style={{ width: "82.5%" }} /></span><span>82.5%</span></div>
              <div className="flex items-center gap-3 text-white/75"><span className="w-24 shrink-0">Bangladesh</span><span className="login-bar"><span style={{ width: "64%" }} /></span><span>64.0%</span></div>
            </div>
            <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300"><Check className="size-3.5" />Tap-edited · India → United States · bar synced to 82.5%</p>
          </div>
          <ul className="auth-choice mt-9">
            <li><CircleDollarSign className="size-5" /><span><strong>Single video — $1 per upload.</strong> Top up $1 or $2 to start. Works on unlimited devices.</span></li>
            <li><Ticket className="size-5" /><span><strong>Unlimited Pass — from $15/month.</strong> Unlimited uploads on 1 device. Extra devices via Support.</span></li>
            <li><Headset className="size-5" /><span><strong>Support inside your account.</strong> Message us about payments, passes or extra devices.</span></li>
          </ul>
        </div>
      </section>
      <section className="login-card order-1 lg:order-2 p-6 sm:p-9 shadow-[0_30px_70px_-35px_rgb(76_29_149/0.45)] ring-1 ring-[#EAE6F5] backdrop-blur sm:p-9">
        <p className="text-sm font-semibold text-primary">{signup ? "Free account" : "Your account"}</p>
        <h1 className="mt-2 text-[1.7rem] font-bold leading-tight tracking-tight">{signup ? "Create your free account" : "Welcome back"}</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">{signup ? "Any email works and there is no email verification. After signup, add $1 or $2 to your wallet for single uploads — or choose a Pass later." : "Sign in to open the editor and see your wallet, pass and support tickets."}</p>
        <div className="login-tabs mt-7 grid grid-cols-2 rounded-full bg-[#F3EFFF] p-1 ring-1 ring-[#E7E0FA]" aria-label="Account mode">{["login", "signup"].map(value => <Link key={value} to="/login" search={{ mode: value === "signup" ? "signup" : "login" }} aria-current={mode === value ? "page" : undefined} className={`flex h-11 items-center justify-center rounded-full text-sm font-bold transition-all duration-300 ${mode === value ? "bg-[#6D28D9] text-white shadow-[0_10px_24px_-12px_rgb(109_40_217/0.8)]" : "text-muted-foreground hover:text-foreground"}`}>{value === "signup" ? "Create account" : "Sign in"}</Link>)}</div>
        <form onSubmit={submit} className="mt-7 space-y-5">
          <div><label htmlFor="auth-email" className="mb-2 block text-sm font-semibold">Email address</label><Input ref={emailInput} id="auth-email" type="email" autoComplete="email" required disabled={Boolean(busy)} value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" className="login-input h-13 rounded-2xl bg-white px-4 text-base ring-1 ring-[#E7E0FA]" /></div>
          <div><div className="mb-2 flex items-center justify-between gap-2"><label htmlFor="auth-password" className="text-sm font-semibold">Password</label>{!signup && <Button type="button" variant="link" size="sm" className="h-11 px-1 text-xs font-bold" disabled={Boolean(busy)} onClick={() => void resetPassword()}>{busy === "reset" ? "Sending…" : "Forgot password?"}</Button>}</div><div className="relative"><Input id="auth-password" type={showPassword ? "text" : "password"} minLength={signup ? 6 : undefined} required disabled={Boolean(busy)} autoComplete={signup ? "new-password" : "current-password"} value={password} onChange={e => setPassword(e.target.value)} placeholder={signup ? "At least 6 characters" : "Enter your password"} className="login-input h-13 rounded-2xl bg-white px-4 pr-12 text-base ring-1 ring-[#E7E0FA]" /><Button type="button" variant="ghost" size="icon" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)} className="absolute right-1.5 top-1/2 h-10 w-10 -translate-y-1/2 rounded-full">{showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</Button></div></div>
          {notice && <div role={failure ? "alert" : "status"} className={`rounded-2xl border p-3.5 text-sm leading-6 ${failure ? "border-destructive/25 bg-destructive/5 text-destructive" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>{notice}{existingAccount && <Button asChild variant="link" className="mt-1 h-auto p-0"><Link to="/login" search={{ mode: "login" }}>Sign in to this account <ArrowRight className="size-4" /></Link></Button>}</div>}
          <Button type="submit" className="login-submit h-13 w-full rounded-[0.9rem] bg-[#6D28D9] text-base font-extrabold text-white shadow-[0_16px_32px_-16px_rgb(109_40_217/0.85)] transition-all duration-300 hover:-translate-y-0.5 hover:bg-[#5B21B6]" disabled={Boolean(busy)}>{busy === "email" ? <><Loader2 className="size-4 animate-spin" />{signup ? "Creating account…" : "Signing in…"}</> : <>{signup ? "Create free account" : "Sign in"}<ArrowRight className="ml-auto size-5" /></>}</Button>
        </form>
        <div className="mt-7 flex items-center gap-3 text-xs font-semibold text-muted-foreground" aria-hidden="true"><span className="h-px flex-1 bg-[#E7E0FA]" />or<span className="h-px flex-1 bg-[#E7E0FA]" /></div>
        <p className="mt-5 text-center text-sm text-muted-foreground">{signup ? "Already have an account? " : "New to Screen Recorder AI? "}<Link to="/login" search={{ mode: signup ? "login" : "signup" }} className="inline-flex min-h-11 items-center font-bold text-primary hover:underline">{signup ? "Sign in" : "Create an account"}</Link></p>
        <div className="mt-7 border-t border-[#EFE9FD] pt-5 text-center">
          <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs font-semibold text-muted-foreground"><ShieldCheck className="size-4 text-primary" />$1 per upload on any device, or unlimited with a Pass on 1 device. Your video stays on your device.</p>
          <p className="mt-3 text-sm text-muted-foreground">Need help? <Link to="/support" className="inline-flex min-h-11 items-center gap-1.5 font-bold text-primary hover:underline"><Headset className="size-4" />Talk to Support</Link></p>
        </div>
      </section>
    </div>
  </main>;
}
