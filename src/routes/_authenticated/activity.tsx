import { createFileRoute } from "@tanstack/react-router";

import { ActivityPage } from "@/components/workspace/pages/activity";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/activity")({
  head: () => pageHead("Activity log", "A permanent record of changes in this workspace."),
  component: ActivityPage,
});
