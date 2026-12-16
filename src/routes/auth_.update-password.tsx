import { useEffect, useState, type FormEvent } from "react";
import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";

import { AuthAlert, AuthLayout, authErrorMessage } from "@/components/auth/auth-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { pageHead } from "@/lib/seo";

const MIN_PASSWORD = 10;

export const Route = createFileRoute("/auth_/update-password")({
  ssr: false,
  head: () => pageHead("Choose a new password", "Set a new password for your Mizizi account."),
  component: UpdatePassword,
});

function UpdatePassword() {
  const router = useRouter();
  const [ready, setReady] = useState<"checking" | "yes" | "no">("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // The recovery link signs the person in; wait for that session before showing the form.
  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (
        session &&
        (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN" || event === "INITIAL_SESSION")
      )
        setReady("yes");
    });
    const timeout = window.setTimeout(() => {
      void supabase.auth.getSession().then(({ data }) => setReady(data.session ? "yes" : "no"));
    }, 1500);
    return () => {
      listener.subscription.unsubscribe();
      window.clearTimeout(timeout);
    };
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    setError("");
    if (password.length < MIN_PASSWORD) return setError(`Use at least ${MIN_PASSWORD} characters.`);
    if (password !== String(form.get("confirm") ?? ""))
      return setError("The passwords do not match.");
    setBusy(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (updateError) return setError(authErrorMessage(updateError));
    await router.navigate({ to: "/dashboard", replace: true });
  };

  return (
    <AuthLayout>
      <h1 className="text-2xl font-semibold">Choose a new password</h1>
      {ready === "checking" ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Checking your reset
          link
        </p>
      ) : ready === "no" ? (
        <div className="mt-4 space-y-4">
          <AuthAlert>This reset link is invalid or has expired. Request a new one.</AuthAlert>
          <Link
            to="/auth"
            search={{ mode: "reset" }}
            className="text-sm text-primary underline-offset-4 hover:underline"
          >
            Request a new link
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-6 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="np-password">New password</Label>
            <Input
              id="np-password"
              name="password"
              type="password"
              required
              minLength={MIN_PASSWORD}
              maxLength={72}
              autoComplete="new-password"
            />
            <p className="text-xs text-muted-foreground">At least {MIN_PASSWORD} characters.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="np-confirm">Confirm new password</Label>
            <Input
              id="np-confirm"
              name="confirm"
              type="password"
              required
              minLength={MIN_PASSWORD}
              maxLength={72}
              autoComplete="new-password"
            />
          </div>
          {error ? <AuthAlert>{error}</AuthAlert> : null}
          <Button className="h-11 w-full" disabled={busy}>
            {busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null} Save
            password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
