import { createFileRoute } from "@tanstack/react-router";

import { NotificationsPage } from "@/components/workspace/workspace-pages";
import { pageHead } from "@/components/workspace/workspace-shell";

export const Route = createFileRoute("/_authenticated/notifications")({
  head: () => pageHead("Notifications", "Review updates addressed to your profile."),
  component: NotificationsPage,
});