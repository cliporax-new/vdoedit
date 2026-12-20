import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { Wallet, LogOut, Menu, X, ArrowRight, ChevronDown, Home, Clapperboard, BookOpen, ShieldCheck } from "lucide-react";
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
  return <header className="sticky top-0 z-40 border-b border-[#E7E0FA] bg-white/80 backdrop-blur-xl shadow-[0_10px_36px_-24px_rgb(76_29_149/0.45)]">
    <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:px-6 xl:flex xl:py-5">
      <Link to="/" className="min-w-0"><BrandLogo /></Link>
      {landing && <nav aria-label="Explore" className="mx-auto hidden items-center gap-7 text-sm font-semibold xl:flex"><a href="#features" className="hover:text-primary">Features</a><a href="#workflow" className="hover:text-primary">How It Works</a><a href="#demo" className="hover:text-primary">Examples</a><a href="#pricing" className="flex items-center gap-2 hover:text-primary">Pricing <span className="rounded-full bg-accent px-2 py-1 text-xs text-accent-foreground">$1 / upload</span></a><a href="#faq" className="hover:text-primary">FAQ</a></nav>}
      <Button variant="outline" size="sm" aria-label={menuOpen ? "Close menu" : "Open menu"} aria-controls="site-navigation" aria-expanded={menuOpen} className="ml-auto xl:hidden" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X className="size-4" /> : <Menu className="size-4" />}Menu</Button>
      <nav id="site-navigation" aria-label="Main navigation" className={`col-span-2 w-full flex-wrap items-center gap-2 border-t border-border pt-3 xl:ml-auto xl:flex xl:w-auto xl:shrink-0 xl:border-0 xl:pt-0 ${menuOpen ? "flex" : "hidden"}`}>
        {landing && menuOpen && <div className="mb-2 flex w-full flex-wrap gap-5 py-2 text-sm font-semibold xl:hidden"><a href="#features" onClick={() => setMenuOpen(false)}>Features</a><a href="#workflow" onClick={() => setMenuOpen(false)}>How It Works</a><a href="#demo" onClick={() => setMenuOpen(false)}>Examples</a><a href="#pricing" onClick={() => setMenuOpen(false)}>Pricing</a><a href="#faq" onClick={() => setMenuOpen(false)}>FAQ</a></div>}
        {!landing && <Button asChild variant="ghost" size="sm"><Link to="/" onClick={() => setMenuOpen(false)}><Home className="size-4" />Home</Link></Button>}
        <Button asChild variant={pathname === "/guide" ? "secondary" : "ghost"} size="sm"><Link to="/guide" aria-current={pathname === "/guide" ? "page" : undefined} onClick={() => setMenuOpen(false)}><BookOpen className="size-4" />Guide</Link></Button>
        {session ? <>
          <Button asChild variant={pathname === "/editor" ? "secondary" : "ghost"} size="sm"><Link to="/editor" aria-current={pathname === "/editor" ? "page" : undefined} onClick={() => setMenuOpen(false)}><Clapperboard className="size-4" />Editor</Link></Button>
          {admin.data === true && <Button asChild variant={pathname === "/admin" ? "secondary" : "ghost"} size="sm"><Link to="/admin" aria-current={pathname === "/admin" ? "page" : undefined} onClick={() => setMenuOpen(false)}><ShieldCheck className="size-4" />Admin</Link></Button>}
          <Button asChild variant={pathname === "/wallet" ? "secondary" : "outline"} size="sm"><Link to="/wallet" aria-current={pathname === "/wallet" ? "page" : undefined} onClick={() => setMenuOpen(false)}><Wallet className="size-3.5" /><span>Wallet</span><span className="hidden sm:inline">{wallet.isError ? "—" : wallet.data == null ? "…" : formatUsd(wallet.data)}</span></Link></Button>
          {landing && <Button asChild size="sm" className="bg-gradient-to-r from-[#7C3AED] to-[#D946EF] shadow-[0_10px_24px_-10px_rgb(113_56_245/0.7)]"><Link to="/editor" onClick={() => setMenuOpen(false)}>Start Editing</Link></Button>}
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
          <Button asChild variant="outline" size="sm"><Link to="/login" search={{ mode: "login" }} onClick={() => setMenuOpen(false)}>Sign In</Link></Button>
          <Button asChild size="sm" className="bg-gradient-to-r from-[#7C3AED] to-[#D946EF] shadow-[0_10px_24px_-10px_rgb(113_56_245/0.7)]"><Link to="/login" search={{ mode: "signup" }} onClick={() => setMenuOpen(false)}>Start Editing <ArrowRight className="size-3.5" /></Link></Button>
        </>}
      </nav>
      {authError && <p role="alert" className="w-full text-sm text-destructive">{authError}</p>}
    </div>
  </header>;
}
