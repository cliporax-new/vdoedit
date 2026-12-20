import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Loader2, Mail, KeyRound, ArrowRight, Eye, EyeOff, ArrowLeft, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BrandLogo } from "@/components/brand-logo";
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
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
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
  return <main className="studio-bg min-h-screen bg-background text-foreground">
    <header className="border-b border-border/60"><div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5"><Link to="/"><BrandLogo /></Link><Button asChild variant="ghost" size="sm"><Link to="/"><ArrowLeft className="size-4" /><span className="hidden sm:inline">Back to home</span></Link></Button></div></header>
    <div className="mx-auto w-full max-w-md px-6 pb-10 pt-10 sm:pt-14">
      <div className="mb-7"><p className="text-sm font-semibold text-primary">Your editing workspace</p><h1 className="mt-2 text-3xl font-bold leading-tight">{signup ? "Create your account" : "Good to see you again."}</h1><p className="mt-3 text-sm leading-6 text-muted-foreground">{signup ? "Free to join. No email verification. $1 per upload. Export is free." : "Sign in and pick up where you left off."}</p></div>
      <div className="mb-6 grid grid-cols-2 rounded-lg bg-muted p-1" aria-label="Account mode">{["login", "signup"].map(value => <Button key={value} asChild variant={mode === value ? "outline" : "ghost"} className="h-10"><Link to="/login" search={{ mode: value === "signup" ? "signup" : "login" }} aria-current={mode === value ? "page" : undefined}>{value === "signup" ? "Create account" : "Sign in"}</Link></Button>)}</div>
      <form onSubmit={submit} className="space-y-5">
        <div><label htmlFor="auth-email" className="mb-2 flex items-center gap-2 text-sm font-medium"><Mail className="size-4 text-muted-foreground" />Email address</label><Input ref={emailInput} id="auth-email" type="email" autoComplete="email" required disabled={Boolean(busy)} value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" className="h-12 bg-panel text-base" /></div>
        <div><div className="mb-2 flex items-center justify-between gap-2"><label htmlFor="auth-password" className="flex items-center gap-2 text-sm font-medium"><KeyRound className="size-4 text-muted-foreground" />Password</label>{!signup && <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" disabled={Boolean(busy)} onClick={() => void resetPassword()}>{busy === "reset" ? "Sending…" : "Forgot password?"}</Button>}</div><div className="relative"><Input id="auth-password" type={showPassword ? "text" : "password"} minLength={signup ? 6 : undefined} required disabled={Boolean(busy)} autoComplete={signup ? "new-password" : "current-password"} value={password} onChange={e => setPassword(e.target.value)} placeholder={signup ? "At least 6 characters" : "Enter your password"} className="h-12 bg-panel pr-12 text-base" /><Button type="button" variant="ghost" size="icon" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)} className="absolute right-1 top-1 h-10 w-10">{showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</Button></div></div>
        {notice && <div role={failure ? "alert" : "status"} className={`rounded-lg border p-3 text-sm leading-6 ${failure ? "border-destructive/25 bg-destructive/5 text-destructive" : "border-border bg-muted text-foreground"}`}>{notice}{existingAccount && <Button asChild variant="link" className="mt-1 h-auto p-0"><Link to="/login" search={{ mode: "login" }}>Sign in to this account <ArrowRight className="size-4" /></Link></Button>}</div>}
        <Button type="submit" className="h-12 w-full" disabled={Boolean(busy)}>{busy === "email" ? <><Loader2 className="size-4 animate-spin" />{signup ? "Creating account…" : "Signing in…"}</> : <>{signup ? "Create free account" : "Sign in"}<ArrowRight className="ml-auto size-4" /></>}</Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">{signup ? "Already have an account? " : "New to Screen Recorder AI? "}<Link to="/login" search={{ mode: signup ? "login" : "signup" }} className="font-medium text-primary hover:underline">{signup ? "Sign in" : "Create an account"}</Link></p>
      <p className="mt-8 flex items-center justify-center gap-2 border-t border-border pt-5 text-xs text-muted-foreground"><Check className="size-4 text-primary" />No subscription. Your video stays on your device.</p>
    </div>
  </main>;
}
