import { createFileRoute } from "@tanstack/react-router";

import { DocumentsPage } from "@/components/workspace/workspace-pages";
import { pageHead } from "@/components/workspace/workspace-shell";

export const Route = createFileRoute("/_authenticated/documents")({
  head: () => pageHead("Documents", "Find documents already shared with your family workspace."),
  component: DocumentsPage,
});