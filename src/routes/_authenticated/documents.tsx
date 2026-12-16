import { createFileRoute } from "@tanstack/react-router";

import { DocumentsPage } from "@/components/workspace/pages/documents";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/documents")({
  head: () => pageHead("Documents", "Private family records and files."),
  component: DocumentsPage,
});
