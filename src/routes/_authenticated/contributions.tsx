import { createFileRoute } from "@tanstack/react-router";

import { ContributionsPage } from "@/components/workspace/workspace-pages";
import { pageHead } from "@/components/workspace/workspace-shell";

export const Route = createFileRoute("/_authenticated/contributions")({
  head: () => pageHead("Contributions", "Create contribution plans, assign obligations, and review family balances."),
  component: ContributionsPage,
});