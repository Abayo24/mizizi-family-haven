import { createFileRoute } from "@tanstack/react-router";

import { MembersPage } from "@/components/workspace/workspace-pages";
import { pageHead } from "@/components/workspace/workspace-shell";

export const Route = createFileRoute("/_authenticated/members")({
  head: () => pageHead("Members", "Manage family member details and review membership status."),
  component: MembersPage,
});