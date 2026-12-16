import { createFileRoute } from "@tanstack/react-router";

import { SettingsPage } from "@/components/workspace/pages/settings";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => pageHead("Settings", "Workspace details, people, roles and invitations."),
  component: SettingsPage,
});
