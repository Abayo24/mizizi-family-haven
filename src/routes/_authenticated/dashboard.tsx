import { createFileRoute } from "@tanstack/react-router";

import { DashboardPage } from "@/components/workspace/pages/dashboard";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => pageHead("Overview", "Your family workspace at a glance."),
  component: DashboardPage,
});
