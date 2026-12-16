import { createFileRoute } from "@tanstack/react-router";

import { MembersPage } from "@/components/workspace/pages/members";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/members")({
  head: () => pageHead("Members", "The family membership register."),
  component: MembersPage,
});
