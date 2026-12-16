import { useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { LoaderCircle, Sprout } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Mizizi | Family welfare workspace" },
      {
        name: "description",
        content:
          "A secure workspace for family membership, contributions, welfare, and shared decisions.",
      },
      { property: "og:title", content: "Mizizi | Family welfare workspace" },
      {
        property: "og:description",
        content:
          "A secure workspace for family membership, contributions, welfare, and shared decisions.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active) {
          void navigate({ to: data.session ? "/dashboard" : "/auth", replace: true });
        }
      })
      .catch(() => {
        if (active) void navigate({ to: "/auth", replace: true });
      });

    return () => {
      active = false;
    };
  }, [navigate]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-6 text-foreground">
      <div className="flex items-center gap-3" aria-live="polite">
        <span className="flex size-11 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Sprout className="size-5" aria-hidden="true" />
        </span>
        <div>
          <p className="font-semibold">Mizizi</p>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            Opening your workspace
          </p>
        </div>
      </div>
    </main>
  );
}
