import { createFileRoute } from "@tanstack/react-router";

import { WelfarePage } from "@/components/workspace/workspace-pages";
import { pageHead } from "@/components/workspace/workspace-shell";

export const Route = createFileRoute("/_authenticated/welfare")({
  head: () => pageHead("Welfare review", "Review family welfare requests and record authorized human decisions."),
  component: WelfarePage,
});