import { useEffect, useState } from "react";
import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import { z } from "zod";

import { AuthAlert, AuthLayout } from "@/components/auth/auth-layout";
import { supabase } from "@/integrations/supabase/client";
import { safeRedirect } from "@/lib/redirect";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/auth_/callback")({
  ssr: false,
  validateSearch: (search) =>
    z
      .object({
        redirect: z.string().max(512).optional().catch(undefined),
        code: z.string().max(512).optional().catch(undefined),
        error_description: z.string().max(500).optional().catch(undefined),
      })
      .parse(search),
  head: () => pageHead("Signing you in", "Completing sign-in."),
  component: AuthCallback,
});

/**
 * Landing page for email confirmation, magic links and OAuth. Supabase puts the session in the
 * URL (hash for the implicit flow, ?code= for PKCE); the client picks it up, then we move on.
 */
function AuthCallback() {
  const search = Route.useSearch();
  const router = useRouter();
  const destination = safeRedirect(search.redirect);
  const [error, setError] = useState(() => {
    if (search.error_description) return search.error_description;
    if (typeof window !== "undefined") {
      const hash = new URLSearchParams(window.location.hash.slice(1));
      return hash.get("error_description") ?? "";
    }
    return "";
  });

  useEffect(() => {
    if (error) return;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      void router.navigate({ href: destination, replace: true });
    };

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) finish();
    });

    void (async () => {
      if (search.code) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(search.code);
        if (exchangeError && !done) {
          const { data } = await supabase.auth.getSession();
          if (!data.session)
            setError("This sign-in link is invalid or has expired. Request a new one.");
        }
      }
      const { data } = await supabase.auth.getSession();
      if (data.session) finish();
    })();

    const timeout = window.setTimeout(() => {
      if (!done) setError("This sign-in link is invalid or has expired. Request a new one.");
    }, 10_000);

    return () => {
      listener.subscription.unsubscribe();
      window.clearTimeout(timeout);
    };
  }, [destination, error, router, search.code]);

  return (
    <AuthLayout>
      {error ? (
        <div className="space-y-4">
          <h1 className="text-2xl font-semibold">We could not sign you in</h1>
          <AuthAlert>{error}</AuthAlert>
          <Link
            to="/auth"
            search={{ redirect: destination }}
            className="text-sm text-primary underline-offset-4 hover:underline"
          >
            Back to sign in
          </Link>
        </div>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Signing you in
        </p>
      )}
    </AuthLayout>
  );
}
