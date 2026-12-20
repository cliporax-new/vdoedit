import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

// Old callers share the website sign-in flow rather than maintaining a second form.
export function TelegramSignIn() {
  return <section className="flex flex-wrap gap-3">
    <Button asChild><Link to="/login" search={{ mode: "login" }}>Sign in</Link></Button>
    <Button asChild variant="outline"><Link to="/login" search={{ mode: "signup" }}>Create account</Link></Button>
  </section>;
}