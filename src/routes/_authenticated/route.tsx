import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { WorkspaceShell } from "@/components/workspace/workspace-shell";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      throw redirect({ to: "/auth", search: { redirect: location.href } });
    }
    return { user: { id: data.user.id, email: data.user.email ?? null } };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { user } = Route.useRouteContext();
  return (
    <WorkspaceShell user={user}>
      <Outlet />
    </WorkspaceShell>
  );
}
