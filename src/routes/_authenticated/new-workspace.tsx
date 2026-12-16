import { createFileRoute } from "@tanstack/react-router";

import { NewWorkspacePage } from "@/components/workspace/pages/profile";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/new-workspace")({
  head: () => pageHead("New workspace", "Create another family workspace."),
  component: NewWorkspacePage,
});
