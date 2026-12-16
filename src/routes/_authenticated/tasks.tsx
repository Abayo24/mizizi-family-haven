import { createFileRoute } from "@tanstack/react-router";

import { TasksPage } from "@/components/workspace/pages/tasks";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/tasks")({
  head: () => pageHead("Tasks", "Follow-ups and action items."),
  component: TasksPage,
});
