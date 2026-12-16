import { createFileRoute } from "@tanstack/react-router";

import { NotificationsPage } from "@/components/workspace/pages/notifications";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/notifications")({
  head: () => pageHead("Notifications", "Updates that involve you."),
  component: NotificationsPage,
});
