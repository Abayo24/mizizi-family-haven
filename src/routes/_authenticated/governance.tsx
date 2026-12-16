import { createFileRoute } from "@tanstack/react-router";

import { GovernancePage } from "@/components/workspace/pages/governance";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/governance")({
  head: () => pageHead("Announcements and votes", "Announcements and secret-ballot votes."),
  component: GovernancePage,
});
