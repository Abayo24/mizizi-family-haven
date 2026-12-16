import { createFileRoute, redirect } from "@tanstack/react-router";

import { pageHead } from "@/components/workspace/workspace-shell";

export const Route = createFileRoute("/index")({
  head: () => pageHead("Opening workspace", "Opening the Mizizi family workspace."),
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
});
