import { createFileRoute } from "@tanstack/react-router";

import { EventsPage } from "@/components/workspace/workspace-pages";
import { pageHead } from "@/components/workspace/workspace-shell";

export const Route = createFileRoute("/_authenticated/events")({
  head: () => pageHead("Events", "Schedule and review family meetings and events."),
  component: EventsPage,
});