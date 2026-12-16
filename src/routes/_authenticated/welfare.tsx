import { createFileRoute } from "@tanstack/react-router";

import { WelfarePage } from "@/components/workspace/pages/welfare";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/welfare")({
  head: () => pageHead("Welfare", "Confidential welfare requests and decisions."),
  component: WelfarePage,
});
