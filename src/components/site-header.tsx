import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { Wallet, LogOut, Menu, X, ArrowRight, ChevronDown, Home, Clapperboard, BookOpen, ShieldCheck, Headset } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/brand-logo";
import { useSession } from "@/hooks/use-session";
import { useWallet, formatUsd } from "@/lib/wallet";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { authErrorMessage, waitForAuth } from "@/lib/auth-feedback";
import { useAdminAccess } from "@/hooks/use-admin-access";

export function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false), [authError, setAuthError] = useState("");
  const queryClient = useQueryClient();
  const { session } = useSession();
  const wallet = useWallet(session?.user.id);
  const admin = useAdminAccess(session?.user.id);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: state => state.location.pathname });
  const landing = pathname === "/";
  return <header className="sticky top-0 z-40 border-b border-[#E7E0FA] bg-white/90 backdrop-blur-md">
    <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:px-6 xl:flex xl:py-3.5">
      <Link to="/" className="min-w-0 shrink-0"><BrandLogo variant={pathname === "/editor" ? "compact" : "auto"} /></Link>
      {landing && <nav aria-label="Explore" className="mx-auto hidden items-center gap-1 text-sm font-semibold xl:flex"><a href="#features" className="header-nav-link">Features</a><a href="#workflow" className="header-nav-link">How It Works</a><a href="#demo" className="header-nav-link">Examples</a><a href="#pricing" className="header-nav-link">Pricing <span className="ml-1.5 rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground">$1 or Pass</span></a><a href="#faq" className="header-nav-link">FAQ</a></nav>}
      <Button variant="outline" size="sm" aria-label={menuOpen ? "Close menu" : "Open menu"} aria-controls="site-navigation" aria-expanded={menuOpen} className="header-btn ml-auto xl:hidden" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X className="size-4" /> : <Menu className="size-4" />}Menu</Button>
      <nav id="site-navigation" aria-label="Main navigation" className={`col-span-2 w-full flex-wrap items-center gap-2 border-t border-border pt-3 xl:ml-auto xl:flex xl:w-auto xl:shrink-0 xl:border-0 xl:pt-0 ${menuOpen ? "nav-open flex" : "hidden"}`}>
        {landing && menuOpen && <div className="nav-landing-links mb-1 w-full py-1 text-sm font-semibold xl:hidden"><a href="#features" onClick={() => setMenuOpen(false)}>Features</a><a href="#workflow" onClick={() => setMenuOpen(false)}>How It Works</a><a href="#demo" onClick={() => setMenuOpen(false)}>Examples</a><a href="#pricing" onClick={() => setMenuOpen(false)}>Pricing</a><a href="#faq" onClick={() => setMenuOpen(false)}>FAQ</a></div>}
        {!landing && <Button asChild variant="ghost" size="sm"><Link to="/" onClick={() => setMenuOpen(false)}><Home className="size-4" />Home</Link></Button>}
        <Button asChild variant={pathname === "/guide" ? "secondary" : "ghost"} size="sm"><Link to="/guide" aria-current={pathname === "/guide" ? "page" : undefined} onClick={() => setMenuOpen(false)}><BookOpen className="size-4" />Guide</Link></Button>
        {session ? <>
          <Button asChild variant={pathname === "/editor" ? "secondary" : "ghost"} size="sm"><Link to="/editor" aria-current={pathname === "/editor" ? "page" : undefined} onClick={() => setMenuOpen(false)}><Clapperboard className="size-4" />Editor</Link></Button>
          {admin.data === true && <Button asChild variant={pathname === "/admin" ? "secondary" : "ghost"} size="sm"><Link to="/admin" aria-current={pathname === "/admin" ? "page" : undefined} onClick={() => setMenuOpen(false)}><ShieldCheck className="size-4" />Admin</Link></Button>}
          <Button asChild variant={pathname === "/wallet" ? "secondary" : "outline"} size="sm"><Link to="/wallet" aria-current={pathname === "/wallet" ? "page" : undefined} onClick={() => setMenuOpen(false)}><Wallet className="size-3.5" /><span>Wallet &amp; Pass</span><span className="hidden sm:inline">{wallet.isError ? "—" : wallet.data == null ? "…" : formatUsd(wallet.data)}</span></Link></Button>
          <Button asChild variant="outline" size="sm" className="header-support"><Link to="/support" aria-current={pathname === "/support" ? "page" : undefined} onClick={() => setMenuOpen(false)}><Headset className="size-4" />Support</Link></Button>
          {landing && <Button asChild size="sm" className="header-cta"><Link to="/editor" onClick={() => setMenuOpen(false)}>Start Editing</Link></Button>}
          <Button size="icon" variant="ghost" aria-label="Sign out" disabled={signingOut} onClick={async () => {
            setSigningOut(true); setAuthError("");
            try {
              await queryClient.cancelQueries(); queryClient.clear();
              const result = await waitForAuth(supabase.auth.signOut());
              if (result.error) throw result.error;
              void navigate({ to: "/", replace: true });
            } catch (error) { setAuthError(authErrorMessage(error)); }
            finally { setSigningOut(false); }
          }}><LogOut className="size-4" /></Button>
        </> : <>
          <Button asChild variant="outline" size="sm" className="header-support"><Link to="/support" onClick={() => setMenuOpen(false)}><Headset className="size-4" />Support</Link></Button>
          <Button asChild variant="outline" size="sm"><Link to="/login" search={{ mode: "login" }} onClick={() => setMenuOpen(false)}>Sign In</Link></Button>
          <Button asChild size="sm" className="header-cta"><Link to="/login" search={{ mode: "signup" }} onClick={() => setMenuOpen(false)}>Start Editing <ArrowRight className="size-3.5" /></Link></Button>
        </>}
      </nav>
      {authError && <p role="alert" className="w-full text-sm text-destructive">{authError}</p>}
    </div>
  </header>;
}
