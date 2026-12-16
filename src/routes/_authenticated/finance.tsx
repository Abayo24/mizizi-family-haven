import { createFileRoute } from "@tanstack/react-router";

import { FinancePage } from "@/components/workspace/workspace-pages";
import { pageHead } from "@/components/workspace/workspace-shell";

export const Route = createFileRoute("/_authenticated/finance")({
  head: () => pageHead("Finance", "Review saved payment records and their verification state."),
  component: FinancePage,
});