import { createFileRoute } from "@tanstack/react-router";

import { TasksPage } from "@/components/workspace/workspace-pages";
import { pageHead } from "@/components/workspace/workspace-shell";

export const Route = createFileRoute("/_authenticated/tasks")({
  head: () => pageHead("Tasks", "Assign and track leadership tasks for your family association."),
  component: TasksPage,
});