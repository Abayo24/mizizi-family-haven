import type { ReactNode } from "react";
import { LockKeyhole, Sprout } from "lucide-react";

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-screen bg-canvas lg:grid-cols-[minmax(0,1.15fr)_minmax(380px,0.85fr)]">
      <section className="relative flex flex-col justify-between overflow-hidden bg-sidebar px-7 py-8 text-sidebar-foreground sm:px-12 lg:min-h-screen lg:px-16 lg:py-12">
        <div className="relative z-10 flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
            <Sprout className="size-5" aria-hidden="true" />
          </span>
          <span className="text-xl font-semibold">Mizizi</span>
        </div>
        <div className="relative z-10 hidden max-w-2xl py-10 sm:block">
          <p className="text-sm font-medium text-sidebar-primary">
            Family life, thoughtfully organized
          </p>
          <p className="mt-4 max-w-xl text-4xl font-semibold leading-tight sm:text-5xl">
            A stronger root for every family.
          </p>
          <p className="mt-5 max-w-lg text-base leading-7 text-sidebar-foreground/70">
            Keep membership, contributions, welfare and shared decisions in one trusted place.
          </p>
        </div>
        <div className="relative z-10 mt-6 hidden items-center gap-2 text-xs text-sidebar-foreground/60 sm:flex">
          <LockKeyhole className="size-4" aria-hidden="true" /> Each family's records are private to
          that family's workspace.
        </div>
        <div className="pointer-events-none absolute bottom-12 right-10 hidden size-64 items-center justify-center rounded-full border border-sidebar-border lg:flex">
          <div className="flex size-44 items-center justify-center rounded-full border border-sidebar-border">
            <Sprout className="size-16 text-sidebar-primary" aria-hidden="true" />
          </div>
        </div>
      </section>
      <section className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">{children}</div>
      </section>
    </main>
  );
}

export function AuthAlert({
  tone = "error",
  children,
}: {
  tone?: "error" | "success";
  children: ReactNode;
}) {
  return tone === "error" ? (
    <p
      role="alert"
      className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
    >
      {children}
    </p>
  ) : (
    <p role="status" className="rounded-md border border-panel-green bg-panel-green/60 p-3 text-sm">
      {children}
    </p>
  );
}

/** Friendly text for Supabase Auth errors, without confirming whether an account exists. */
export function authErrorMessage(
  error:
    | { message?: string | undefined; code?: string | undefined; status?: number | undefined }
    | null
    | undefined,
) {
  if (!error) return "Something went wrong. Please try again.";
  const code = error.code ?? "";
  const message = (error.message ?? "").toLowerCase();
  if (code === "invalid_credentials" || message.includes("invalid login credentials"))
    return "The email or password is incorrect.";
  if (code === "email_not_confirmed" || message.includes("email not confirmed"))
    return "Confirm your email address first. Check your inbox for the link we sent.";
  if (code === "weak_password" || message.includes("password should"))
    return "Choose a stronger password: at least 10 characters, mixing letters and numbers.";
  if (
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit" ||
    error.status === 429
  )
    return "Too many attempts. Wait a minute and try again.";
  if (code === "same_password") return "Choose a password different from your current one.";
  if (code === "signup_disabled") return "New sign-ups are currently closed.";
  if (message.includes("failed to fetch") || message.includes("network"))
    return "We could not reach the server. Check your connection and try again.";
  return error.message || "Something went wrong. Please try again.";
}
