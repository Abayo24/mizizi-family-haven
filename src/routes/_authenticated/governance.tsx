import { createFileRoute } from "@tanstack/react-router";

import { GovernancePage } from "@/components/workspace/workspace-pages";
import { pageHead } from "@/components/workspace/workspace-shell";

export const Route = createFileRoute("/_authenticated/governance")({
  head: () => pageHead("Governance", "Review workspace leadership roles and recorded family activity."),
  component: GovernancePage,
});