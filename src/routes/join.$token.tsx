import { useState } from "react";
import { QueryErrorResetBoundary, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { LoaderCircle, Sprout, UsersRound } from "lucide-react";
import { Suspense } from "react";

import { AuthAlert, AuthLayout } from "@/components/auth/auth-layout";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { acceptInvitation, getInvitationPreview } from "@/lib/api/workspace.functions";
import { errorMessage } from "@/lib/format";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/join/$token")({
  ssr: false,
  head: () =>
    pageHead("Join a family workspace", "Accept an invitation to a Mizizi family workspace."),
  beforeLoad: async ({ params }) => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth", search: { redirect: `/join/${params.token}` } });
    return { user: { id: data.user.id, email: data.user.email ?? null } };
  },
  component: JoinPage,
});

function JoinPage() {
  return (
    <AuthLayout>
      <QueryErrorResetBoundary>
        <Suspense
          fallback={
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Loading invitation
            </p>
          }
        >
          <Invitation />
        </Suspense>
      </QueryErrorResetBoundary>
    </AuthLayout>
  );
}

function Invitation() {
  const { token } = Route.useParams();
  const { user } = Route.useRouteContext();
  const router = useRouter();
  const queryClient = useQueryClient();
  const previewFn = useServerFn(getInvitationPreview);
  const acceptFn = useServerFn(acceptInvitation);
  const validToken = /^[a-f0-9]{64}$/.test(token);
  const { data: preview } = useSuspenseQuery({
    queryKey: ["invitation", token],
    queryFn: () => (validToken ? previewFn({ data: { token } }) : Promise.resolve(null)),
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const switchAccount = async () => {
    await supabase.auth.signOut();
    queryClient.clear();
    await router.navigate({ to: "/auth", search: { redirect: `/join/${token}` }, replace: true });
  };

  if (!preview) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Invitation not found</h1>
        <p className="text-sm text-muted-foreground">
          This link is incomplete or the invitation was withdrawn. Ask the person who invited you
          for a new link.
        </p>
        <Button asChild variant="outline">
          <Link to="/dashboard">Go to your workspace</Link>
        </Button>
      </div>
    );
  }

  if (preview.status !== "pending") {
    const text =
      preview.status === "accepted"
        ? "This invitation has already been used. If it was you, open your workspace."
        : preview.status === "expired"
          ? "This invitation has expired. Ask a leader of the family for a new link."
          : "This invitation was withdrawn. Ask a leader of the family for a new link.";
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">{preview.organizationName}</h1>
        <AuthAlert>{text}</AuthAlert>
        <Button asChild variant="outline">
          <Link to="/dashboard">Go to your workspace</Link>
        </Button>
      </div>
    );
  }

  return (
    <div>
      <span className="flex size-11 items-center justify-center rounded-md bg-panel-green">
        <UsersRound className="size-5" aria-hidden="true" />
      </span>
      <p className="mt-5 text-sm font-medium text-muted-foreground">You're invited</p>
      <h1 className="mt-1 text-2xl font-semibold">Join {preview.organizationName}</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        You'll join as <strong className="text-foreground">{preview.roleName}</strong>. The
        invitation was sent to {preview.emailHint}; you're signed in as{" "}
        <strong className="text-foreground">{user.email}</strong>.
      </p>
      {error ? (
        <div className="mt-4">
          <AuthAlert>{error}</AuthAlert>
        </div>
      ) : null}
      <div className="mt-6 flex flex-wrap gap-2">
        <Button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              const { organizationId } = await acceptFn({ data: { token } });
              window.localStorage.setItem("mizizi.activeOrganization", organizationId);
              queryClient.removeQueries({ queryKey: ["org"] });
              await queryClient.invalidateQueries({ queryKey: ["workspace"] });
              await router.navigate({ to: "/dashboard", replace: true });
            } catch (caught) {
              setError(errorMessage(caught));
              setBusy(false);
            }
          }}
        >
          {busy ? (
            <LoaderCircle className="animate-spin" aria-hidden="true" />
          ) : (
            <Sprout aria-hidden="true" />
          )}{" "}
          Accept and join
        </Button>
        <Button variant="outline" onClick={() => void switchAccount()}>
          Use a different account
        </Button>
      </div>
    </div>
  );
}
