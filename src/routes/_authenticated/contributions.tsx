import { createFileRoute } from "@tanstack/react-router";

import { ContributionsPage } from "@/components/workspace/pages/contributions";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/contributions")({
  head: () => pageHead("Contributions", "Contribution plans and member dues."),
  component: ContributionsPage,
});
