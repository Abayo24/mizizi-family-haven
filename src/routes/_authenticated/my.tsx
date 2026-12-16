import { createFileRoute } from "@tanstack/react-router";

import { MyAccountPage } from "@/components/workspace/pages/my-account";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/my")({
  head: () => pageHead("My account", "Your dues, payments and welfare requests."),
  component: MyAccountPage,
});
