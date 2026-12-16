import { createFileRoute } from "@tanstack/react-router";

import { FinancePage } from "@/components/workspace/pages/finance";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/finance")({
  head: () => pageHead("Finance", "Payments, verification and expenses."),
  component: FinancePage,
});
