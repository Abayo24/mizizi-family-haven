import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Download, FileText, Lock, Search, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import {
  createDocumentRecord,
  deleteDocument,
  documentMimeTypes,
  getDocumentUrl,
  listDocuments,
} from "@/lib/api/community.functions";
import { errorMessage, formatDate } from "@/lib/format";
import {
  ConfirmDialog,
  EmptyState,
  Field,
  formText,
  FormDialog,
  NativeSelect,
  PageHeading,
  Section,
  StatusBadge,
  TableWrap,
  Td,
  Th,
  useAction,
  useOrgQuery,
} from "../ui";
import { useWorkspace } from "../workspace-context";

const MAX_BYTES = 20 * 1024 * 1024;
const DEFAULT_CATEGORIES = [
  "Minutes",
  "Constitution",
  "Financial reports",
  "Receipts",
  "Welfare",
  "Other",
];

function formatSize(bytes: number | null) {
  if (!bytes) return "—";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DocumentsPage() {
  const { can, organization } = useWorkspace();
  const listFn = useServerFn(listDocuments);
  const createFn = useServerFn(createDocumentRecord);
  const urlFn = useServerFn(getDocumentUrl);
  const deleteFn = useServerFn(deleteDocument);
  const documents = useOrgQuery(["documents"], (organizationId) =>
    listFn({ data: { organizationId } }),
  );
  const { run } = useAction();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [toDelete, setToDelete] = useState<{ id: string; title: string } | null>(null);
  const manage = can("documents.manage");

  const categories = useMemo(
    () => [...new Set([...DEFAULT_CATEGORIES, ...documents.map((d) => d.category)])].sort(),
    [documents],
  );
  const visible = documents.filter(
    (d) =>
      (category === "all" || d.category === category) &&
      (query.trim() === "" || d.title.toLowerCase().includes(query.trim().toLowerCase())),
  );

  const openDocument = async (documentId: string) => {
    try {
      const { url } = await urlFn({ data: { organizationId: organization.id, documentId } });
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="Documents"
        title="Family records"
        description="Minutes, constitution, reports and receipts, stored privately. Links expire after a minute."
      >
        {manage ? (
          <Button onClick={() => setOpen(true)}>
            <Upload aria-hidden="true" /> Upload document
          </Button>
        ) : null}
      </PageHeading>
      <Section
        title="Documents"
        action={
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                aria-label="Search documents"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search"
                className="w-48 pl-8"
              />
            </div>
            <NativeSelect
              aria-label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-auto"
            >
              <option value="all">All categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </NativeSelect>
          </div>
        }
      >
        {visible.length ? (
          <TableWrap minWidth={640}>
            <thead>
              <tr>
                <Th>Title</Th>
                <Th>Category</Th>
                <Th>Uploaded</Th>
                <Th>Size</Th>
                <Th className="text-right">Actions</Th>
              </tr>
            </thead>
            <tbody>
              {visible.map((d) => (
                <tr key={d.id}>
                  <Td>
                    <span className="flex items-center gap-2 font-medium">
                      {d.title}
                      {d.visibility === "leaders" ? (
                        <span title="Leaders only">
                          <Lock
                            className="size-3.5 text-muted-foreground"
                            aria-label="Leaders only"
                          />
                        </span>
                      ) : null}
                    </span>
                  </Td>
                  <Td>
                    <StatusBadge value={d.category} label={d.category} tone="info" />
                  </Td>
                  <Td className="text-muted-foreground">
                    {formatDate(d.created_at)}
                    {d.uploaderName ? ` · ${d.uploaderName}` : ""}
                  </Td>
                  <Td className="text-muted-foreground">{formatSize(d.size_bytes)}</Td>
                  <Td className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="outline" onClick={() => void openDocument(d.id)}>
                        <Download aria-hidden="true" /> Open
                      </Button>
                      {manage ? (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Delete ${d.title}`}
                          onClick={() => setToDelete({ id: d.id, title: d.title })}
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState
            icon={FileText}
            title={documents.length ? "No documents match" : "No documents yet"}
            detail={
              manage && !documents.length
                ? "Upload meeting minutes or your constitution to get started."
                : undefined
            }
          />
        )}
      </Section>

      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title="Upload a document"
        description="PDF, Word, Excel or an image, up to 20 MB."
        submitLabel="Upload"
        onSubmit={async (form) => {
          const file = form.get("file");
          if (!(file instanceof File) || file.size === 0) {
            toast.error("Choose a file to upload.");
            return false;
          }
          if (!(documentMimeTypes as readonly string[]).includes(file.type)) {
            toast.error("This file type is not supported. Use PDF, Word, Excel, JPG, PNG or WebP.");
            return false;
          }
          if (file.size > MAX_BYTES) {
            toast.error("The file is larger than 20 MB.");
            return false;
          }
          const visibility = formText(form, "visibility") as "leaders" | "members";
          const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80);
          const storagePath = `${organization.id}/${visibility}/${crypto.randomUUID()}-${safeName}`;
          return run(
            async () => {
              const { error } = await supabase.storage
                .from("documents")
                .upload(storagePath, file, { contentType: file.type, upsert: false });
              if (error)
                throw new Error(
                  "The file could not be uploaded. Check your connection and try again.",
                );
              await createFn({
                data: {
                  organizationId: organization.id,
                  title: formText(form, "title") || file.name,
                  category: formText(form, "category") || "Other",
                  storagePath,
                  mimeType: file.type as (typeof documentMimeTypes)[number],
                  sizeBytes: file.size,
                  visibility,
                },
              });
            },
            { success: "Document uploaded.", invalidate: ["documents"] },
          );
        }}
      >
        <Field label="File" htmlFor="doc-file">
          <Input
            id="doc-file"
            name="file"
            type="file"
            required
            accept={documentMimeTypes.join(",")}
          />
        </Field>
        <Field label="Title" htmlFor="doc-title" hint="Defaults to the file name.">
          <Input
            id="doc-title"
            name="title"
            maxLength={180}
            placeholder="AGM minutes, March 2026"
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" htmlFor="doc-category">
            <Input
              id="doc-category"
              name="category"
              list="doc-categories"
              maxLength={80}
              defaultValue="Minutes"
            />
            <datalist id="doc-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Who can open it" htmlFor="doc-visibility">
            <NativeSelect id="doc-visibility" name="visibility" defaultValue="members">
              <option value="members">All members</option>
              <option value="leaders">Leaders only</option>
            </NativeSelect>
          </Field>
        </div>
      </FormDialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(value) => !value && setToDelete(null)}
        title={`Delete “${toDelete?.title ?? ""}”?`}
        description="The file is permanently removed from storage. This cannot be undone."
        confirmLabel="Delete document"
        onConfirm={() =>
          toDelete
            ? run(
                () =>
                  deleteFn({ data: { organizationId: organization.id, documentId: toDelete.id } }),
                { success: "Document deleted.", invalidate: ["documents"] },
              )
            : Promise.resolve(true)
        }
      />
    </>
  );
}
