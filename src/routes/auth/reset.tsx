import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/use-session";
import { APP_NAME } from "@/lib/brand";
import { authErrorMessage, waitForAuth } from "@/lib/auth-feedback";
import { BrandLogo } from "@/components/brand-logo";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/auth/reset")({ head: () => ({ meta: [
  { title: `${APP_NAME} — Change password` }, { name: "description", content: `Securely change the password of your ${APP_NAME} account.` },
  { property: "og:title", content: `${APP_NAME} — Change password` }, { property: "og:description", content: `Secure password recovery for your ${APP_NAME} account.` }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
] }), component: Reset });
function Reset() {
  const { session, loading } = useSession(), [password, setPassword] = useState(""), [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  return <main className="mx-auto max-w-md space-y-6 px-6 py-12"><Link to="/"><BrandLogo variant="full" /></Link><h1 className="text-3xl font-bold">New password</h1>{loading ? <p role="status" className="text-sm text-muted-foreground">Opening your recovery session…</p> : !session ? <div className="space-y-4"><p className="text-sm text-muted-foreground">Open the recovery link from your email. Need a new link? Enter your email on the sign-in page and click Forgot password.</p><Button asChild variant="outline"><Link to="/login" search={{ mode: "login" }}>Back to sign in</Link></Button></div> : <form className="space-y-4" onSubmit={async event => {
    event.preventDefault(); if (busy) return; setBusy(true); setNotice(""); setFailed(false);
    try { const { error } = await waitForAuth(supabase.auth.updateUser({ password, ...(currentPassword ? { current_password: currentPassword } : {}) })); if (error) throw error; setNotice("Password changed. You can now open your studio."); setPassword(""); setCurrentPassword(""); }
    catch (error) { setNotice(authErrorMessage(error)); setFailed(true); } finally { setBusy(false); }
  }}><div className="space-y-2"><label htmlFor="current-password" className="block text-sm font-medium">Current password</label><Input id="current-password" type="password" autoComplete="current-password" disabled={busy} className="h-12 text-base" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} /><p className="text-xs text-muted-foreground">Needed when changing your password while signed in. Leave blank if you opened an email recovery link.</p></div><label htmlFor="new-password" className="block text-sm font-medium">New password</label><Input id="new-password" type="password" autoComplete="new-password" minLength={6} required disabled={busy} className="h-12 text-base" value={password} onChange={e => setPassword(e.target.value)} /><Button type="submit" className="h-12 w-full" disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />}Change password</Button></form>}{notice && <p role={failed ? "alert" : "status"} className={`text-sm ${failed ? "text-destructive" : "text-foreground"}`}>{notice}</p>}{session && <Button asChild variant="outline"><Link to="/editor">Open studio</Link></Button>}</main>;
}