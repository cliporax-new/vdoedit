import { Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/brand-logo";

export function AuthGate() {
  return <main className="studio-bg grid min-h-screen place-items-center bg-background px-5 text-foreground">
    <div className="panel w-full max-w-md space-y-5 rounded-3xl p-8 text-center">
      <div className="flex justify-center"><BrandLogo /></div>
      <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-primary/15 text-primary"><Lock className="size-6" /></span>
      <h1 className="font-display text-2xl">Sign in to open the editor</h1>
      <p className="text-sm text-muted-foreground">Create a free account with any email — no verification needed. Add funds to your wallet — each video costs $1.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button asChild><Link to="/login" search={{ mode: "signup" }}>Create account</Link></Button>
        <Button asChild variant="outline"><Link to="/login" search={{ mode: "login" }}>Sign in</Link></Button>
      </div>
    </div>
  </main>;
}
