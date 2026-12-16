import { createFileRoute } from "@tanstack/react-router";

import { EventsPage } from "@/components/workspace/pages/events";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/events")({
  head: () => pageHead("Events", "Meetings and family events."),
  component: EventsPage,
});
