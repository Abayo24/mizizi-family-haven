import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowRight, Chrome, LockKeyhole, Sprout } from "lucide-react";

import { Button } from "@/components/ui/button";
import { pageHead } from "@/components/workspace/workspace-shell";
import { lovable } from "@/integrations/lovable";

export const Route = createFileRoute("/auth")({
  head: () => pageHead("Sign in", "Sign in to your Mizizi family workspace."),
  component: AuthPage,
});

function AuthPage() {
  const [busy, setBusy] = useState<"google" | "lovable" | null>(null);
  const [message, setMessage] = useState("");

  const signIn = async (provider: "google" | "lovable") => {
    setMessage("");
    setBusy(provider);
    try {
      const result = await lovable.auth.signInWithOAuth(provider, { redirect_uri: window.location.origin });
      if (result.error) setMessage("Sign-in could not start. The hosted database may be paused or this sign-in option may not be enabled yet.");
    } catch {
      setMessage("Sign-in could not start. The hosted database may be paused or this sign-in option may not be enabled yet.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <main className="grid min-h-screen bg-canvas lg:grid-cols-[minmax(0,1.15fr)_minmax(380px,0.85fr)]">
      <section className="relative flex min-h-[38vh] flex-col justify-between overflow-hidden bg-sidebar px-7 py-8 text-sidebar-foreground sm:px-12 lg:min-h-screen lg:px-16 lg:py-12">
        <div className="relative z-10 flex items-center gap-3"><span className="flex size-11 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground"><Sprout className="size-5" aria-hidden="true" /></span><span className="text-xl font-semibold">Mizizi</span></div>
        <div className="relative z-10 max-w-2xl py-10">
          <p className="text-sm font-medium text-sidebar-primary">Family life, thoughtfully organized</p>
          <h1 className="mt-4 max-w-xl text-4xl font-semibold leading-tight sm:text-5xl">A stronger root for every family.</h1>
          <p className="mt-5 max-w-lg text-base leading-7 text-sidebar-foreground/70">Keep membership, contributions, welfare, and shared decisions in one trusted place.</p>
        </div>
        <div className="relative z-10 flex items-center gap-2 text-xs text-sidebar-foreground/60"><LockKeyhole className="size-4" aria-hidden="true" /> Private family records stay within authorized workspaces.</div>
        <div className="pointer-events-none absolute bottom-12 right-10 hidden size-64 items-center justify-center rounded-full border border-sidebar-border lg:flex"><div className="flex size-44 items-center justify-center rounded-full border border-sidebar-border"><Sprout className="size-16 text-sidebar-primary" aria-hidden="true" /></div></div>
      </section>
      <section className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <p className="text-sm font-medium text-muted-foreground">Welcome to Mizizi</p>
          <h2 className="mt-2 text-2xl font-semibold">Sign in to continue</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Use your account to access the family association you belong to.</p>
          <div className="mt-7 space-y-3">
            <Button type="button" variant="outline" className="h-11 w-full justify-between bg-card" disabled={busy !== null} onClick={() => void signIn("google")}>
              <span className="flex items-center gap-3"><Chrome aria-hidden="true" /> Continue with Google</span><ArrowRight aria-hidden="true" />
            </Button>
            <Button type="button" className="h-11 w-full justify-between" disabled={busy !== null} onClick={() => void signIn("lovable")}>
              <span className="flex items-center gap-3"><Sprout aria-hidden="true" /> Continue with Lovable</span><ArrowRight aria-hidden="true" />
            </Button>
          </div>
          {busy ? <p role="status" className="mt-4 text-sm text-muted-foreground">Opening secure sign-in…</p> : null}
          {message ? <p role="alert" className="mt-4 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{message}</p> : null}
          <p className="mt-6 border-t border-border pt-5 text-xs leading-5 text-muted-foreground">By continuing, you agree to use family records responsibly. Welfare decisions and disbursements remain subject to authorized human review.</p>
        </div>
      </section>
    </main>
  );
}