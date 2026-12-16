import { useEffect, useState, type FormEvent } from "react";
import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { LoaderCircle, Mail } from "lucide-react";
import { z } from "zod";

import { AuthAlert, AuthLayout, authErrorMessage } from "@/components/auth/auth-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { appUrl, safeRedirect } from "@/lib/redirect";
import { pageHead } from "@/lib/seo";

const MIN_PASSWORD = 10;
const googleEnabled = import.meta.env["VITE_ENABLE_GOOGLE_AUTH"] === "true";

const searchSchema = z.object({
  redirect: z.string().max(512).optional().catch(undefined),
  mode: z.enum(["signin", "signup", "link", "reset"]).optional().catch(undefined),
});

export const Route = createFileRoute("/auth")({
  ssr: false,
  validateSearch: (search) => searchSchema.parse(search),
  head: () => pageHead("Sign in", "Sign in to your Mizizi family workspace."),
  component: AuthPage,
});

type Mode = "signin" | "signup" | "link" | "reset";

function AuthPage() {
  const search = Route.useSearch();
  const router = useRouter();
  const destination = safeRedirect(search.redirect);
  const [mode, setMode] = useState<Mode>(search.mode ?? "signin");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<{ email: string; kind: "signup" | "link" | "reset" } | null>(
    null,
  );

  // Already signed in: go straight on.
  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active && data.session) void router.navigate({ href: destination, replace: true });
    });
    return () => {
      active = false;
    };
  }, [destination, router]);

  const callbackUrl = appUrl(`/auth/callback?redirect=${encodeURIComponent(destination)}`);

  const handle =
    (action: (form: FormData) => Promise<void>) => async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setError("");
      setBusy(true);
      try {
        await action(new FormData(event.currentTarget));
      } catch (caught) {
        setError(authErrorMessage(caught as { message?: string }));
      } finally {
        setBusy(false);
      }
    };

  const signIn = handle(async (form) => {
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: String(form.get("email") ?? "").trim(),
      password: String(form.get("password") ?? ""),
    });
    if (signInError) throw signInError;
    await router.navigate({ href: destination, replace: true });
  });

  const signUp = handle(async (form) => {
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const name = String(form.get("name") ?? "").trim();
    if (password.length < MIN_PASSWORD)
      throw new Error(`Use a password of at least ${MIN_PASSWORD} characters.`);
    if (password !== String(form.get("confirm") ?? ""))
      throw new Error("The passwords do not match.");
    const { data, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: callbackUrl, data: { full_name: name } },
    });
    if (signUpError) throw signUpError;
    if (data.session) {
      // Email confirmation is off for this project: signed in immediately.
      await router.navigate({ href: destination, replace: true });
      return;
    }
    setSent({ email, kind: "signup" });
  });

  const sendLink = handle(async (form) => {
    const email = String(form.get("email") ?? "").trim();
    const { error: linkError } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: callbackUrl, shouldCreateUser: false },
    });
    // Do not reveal whether the email has an account.
    if (
      linkError &&
      linkError.code !== "otp_disabled" &&
      linkError.status !== 400 &&
      linkError.status !== 422
    )
      throw linkError;
    setSent({ email, kind: "link" });
  });

  const resetPassword = handle(async (form) => {
    const email = String(form.get("email") ?? "").trim();
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: appUrl("/auth/update-password"),
    });
    if (resetError && resetError.status === 429) throw resetError;
    setSent({ email, kind: "reset" });
  });

  const signInWithGoogle = async () => {
    setError("");
    setBusy(true);
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callbackUrl },
    });
    if (oauthError) {
      setError(authErrorMessage(oauthError));
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <AuthLayout>
        <span className="flex size-11 items-center justify-center rounded-md bg-panel-green">
          <Mail className="size-5" aria-hidden="true" />
        </span>
        <h1 className="mt-5 text-2xl font-semibold">Check your email</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {sent.kind === "signup"
            ? `We sent a confirmation link to ${sent.email}. Open it on this device to finish creating your account.`
            : sent.kind === "link"
              ? `If ${sent.email} has a Mizizi account, a sign-in link is on its way. It expires in one hour.`
              : `If ${sent.email} has a Mizizi account, we sent a link to choose a new password.`}
        </p>
        <p className="mt-4 text-sm text-muted-foreground">
          Nothing arrived after a few minutes? Check your spam folder or try again.
        </p>
        <Button variant="outline" className="mt-6" onClick={() => setSent(null)}>
          Back
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <p className="text-sm font-medium text-muted-foreground">Welcome to Mizizi</p>
      <h1 className="mt-2 text-2xl font-semibold">
        {mode === "signup"
          ? "Create your account"
          : mode === "reset"
            ? "Reset your password"
            : "Sign in to continue"}
      </h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        {search.redirect?.startsWith("/join/")
          ? "Sign in or create an account with the email address your invitation was sent to."
          : "Use your account to open the family workspaces you belong to."}
      </p>

      {mode === "reset" ? (
        <form onSubmit={resetPassword} className="mt-6 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="reset-email">Email</Label>
            <Input
              id="reset-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              maxLength={255}
            />
          </div>
          {error ? <AuthAlert>{error}</AuthAlert> : null}
          <Button className="h-11 w-full" disabled={busy}>
            {busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null} Send reset
            link
          </Button>
          <button
            type="button"
            className="text-sm text-primary underline-offset-4 hover:underline"
            onClick={() => setMode("signin")}
          >
            Back to sign in
          </button>
        </form>
      ) : (
        <Tabs
          value={mode}
          onValueChange={(value) => {
            setError("");
            setMode(value as Mode);
          }}
          className="mt-6"
        >
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="signin">Sign in</TabsTrigger>
            <TabsTrigger value="signup">Create account</TabsTrigger>
            <TabsTrigger value="link">Email link</TabsTrigger>
          </TabsList>

          <TabsContent value="signin">
            <form onSubmit={signIn} className="mt-4 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="si-email">Email</Label>
                <Input
                  id="si-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  maxLength={255}
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="si-password">Password</Label>
                  <button
                    type="button"
                    className="text-xs text-primary underline-offset-4 hover:underline"
                    onClick={() => {
                      setError("");
                      setMode("reset");
                    }}
                  >
                    Forgot password?
                  </button>
                </div>
                <Input
                  id="si-password"
                  name="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  maxLength={72}
                />
              </div>
              {error ? <AuthAlert>{error}</AuthAlert> : null}
              <Button className="h-11 w-full" disabled={busy}>
                {busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null} Sign in
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="signup">
            <form onSubmit={signUp} className="mt-4 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="su-name">Full name</Label>
                <Input id="su-name" name="name" required autoComplete="name" maxLength={120} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="su-email">Email</Label>
                <Input
                  id="su-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  maxLength={255}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="su-password">Password</Label>
                <Input
                  id="su-password"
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
                <Label htmlFor="su-confirm">Confirm password</Label>
                <Input
                  id="su-confirm"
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
                {busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null} Create
                account
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="link">
            <form onSubmit={sendLink} className="mt-4 space-y-4">
              <p className="text-sm text-muted-foreground">
                We'll email you a one-time link to sign in without a password.
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="ml-email">Email</Label>
                <Input
                  id="ml-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  maxLength={255}
                />
              </div>
              {error ? <AuthAlert>{error}</AuthAlert> : null}
              <Button className="h-11 w-full" disabled={busy}>
                {busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null} Email
                me a link
              </Button>
            </form>
          </TabsContent>
        </Tabs>
      )}

      {googleEnabled && mode !== "reset" ? (
        <>
          <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full bg-card"
            disabled={busy}
            onClick={() => void signInWithGoogle()}
          >
            Continue with Google
          </Button>
        </>
      ) : null}

      <p className="mt-6 border-t border-border pt-5 text-xs leading-5 text-muted-foreground">
        By continuing you agree to the{" "}
        <Link to="/terms" className="underline underline-offset-4">
          terms
        </Link>{" "}
        and{" "}
        <Link to="/privacy" className="underline underline-offset-4">
          privacy notice
        </Link>
        . Family records are visible only to people the family has invited.
      </p>
    </AuthLayout>
  );
}
