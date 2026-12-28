import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { identityChanged } from "@/lib/auth-feedback";

const SessionContext = createContext<{ session: Session | null; loading: boolean }>({ session: null, loading: true });
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null), [loading, setLoading] = useState(true);
  const router = useRouter(), query = useQueryClient();
  useEffect(() => {
    let mounted = true;
    let currentId: string | null = null;
    let receivedEvent = false;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const loadingTimeout = setTimeout(() => { if (mounted) setLoading(false); }, 10000);
    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) { void supabase.auth.signOut({ scope: "local" }).catch(() => {}); if (mounted) { setSession(null); setLoading(false); } return; }
      if (mounted && !receivedEvent) { currentId = data.session?.user.id ?? null; setSession(data.session); setLoading(false); }
    }).catch(() => { void supabase.auth.signOut({ scope: "local" }).catch(() => {}); if (mounted) { setSession(null); setLoading(false); } });
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      if (!mounted) return;
      receivedEvent = true;
      const nextId = next?.user.id ?? null;
      const changed = identityChanged(currentId, nextId);
      currentId = nextId;
      setSession(next); setLoading(false);
      if (!changed) return;
      // Auth callbacks hold the client lock: defer any work that may ask for a token.
      const timer = setTimeout(() => {
        timers.delete(timer);
        if (!mounted) return;
        if (changed) { void query.cancelQueries(); query.clear(); }
        void router.invalidate();
      }, 0);
      timers.add(timer);
    });
    return () => { mounted = false; clearTimeout(loadingTimeout); timers.forEach(clearTimeout); data.subscription.unsubscribe(); };
  }, [router, query]);
  return <SessionContext.Provider value={{ session, loading }}>{children}</SessionContext.Provider>;
}
export const useSession = () => useContext(SessionContext);