import { createFileRoute } from "@tanstack/react-router";

import { DashboardPage } from "@/components/workspace/workspace-pages";
import { pageHead } from "@/components/workspace/workspace-shell";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => pageHead("Overview", "See current membership, contribution, welfare, event, and leadership activity for your family workspace."),
  component: DashboardPage,
});