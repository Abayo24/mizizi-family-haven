import { Suspense, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  CircleAlert,
  FileText,
  HandHeart,
  LoaderCircle,
  Paperclip,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { listMembers } from "@/lib/api/members.functions";
import { paymentMethods } from "@/lib/api/shared";
import {
  createWelfareCategory,
  disburseWelfare,
  getWelfareApplication,
  getWelfareFileUrl,
  listWelfareApplications,
  listWelfareCategories,
  reviewWelfareApplication,
  setWelfareCategoryActive,
} from "@/lib/api/welfare.functions";
import {
  errorMessage,
  formatDate,
  formatDateTime,
  formatMoney,
  humanize,
  paymentMethodLabels,
  todayInNairobi,
} from "@/lib/format";
import {
  EmptyState,
  Field,
  formNumber,
  formOptional,
  formText,
  FormDialog,
  NativeSelect,
  Notice,
  PageHeading,
  Section,
  StatusBadge,
  SubmitButton,
  useAction,
  useOrgQuery,
} from "../ui";
import { useWorkspace } from "../workspace-context";
import { WelfareRequestDialog } from "./my-account";

type Application = Awaited<ReturnType<typeof listWelfareApplications>>[number];

export function WelfarePage() {
  const { can } = useWorkspace();
  const [selected, setSelected] = useState<string | null>(null);
  const [onBehalfOpen, setOnBehalfOpen] = useState(false);
  const canSubmitForOthers = can("welfare.review", "members.manage");

  return (
    <>
      <PageHeading
        eyebrow="Welfare"
        title="Welfare requests"
        description="Confidential support requests. Every decision is made by an authorised person and recorded with a reason."
      >
        {canSubmitForOthers ? (
          <Button onClick={() => setOnBehalfOpen(true)}>
            <Plus aria-hidden="true" /> Request on behalf of a member
          </Button>
        ) : null}
      </PageHeading>
      <Notice icon={CircleAlert} tone="warn">
        Approval records a decision. Money only leaves the family account when the treasurer records
        a disbursement.
      </Notice>
      <Tabs defaultValue="open">
        <TabsList>
          <TabsTrigger value="open">Open</TabsTrigger>
          <TabsTrigger value="closed">Closed</TabsTrigger>
          {can("welfare.review") ? <TabsTrigger value="categories">Categories</TabsTrigger> : null}
        </TabsList>
        <TabsContent value="open" className="mt-4">
          <ApplicationList view="open" onSelect={setSelected} />
        </TabsContent>
        <TabsContent value="closed" className="mt-4">
          <ApplicationList view="closed" onSelect={setSelected} />
        </TabsContent>
        {can("welfare.review") ? (
          <TabsContent value="categories" className="mt-4">
            <Categories />
          </TabsContent>
        ) : null}
      </Tabs>

      <Sheet open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          {selected ? (
            <Suspense
              fallback={
                <p className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Loading
                  request
                </p>
              }
            >
              <ApplicationDetail applicationId={selected} />
            </Suspense>
          ) : null}
        </SheetContent>
      </Sheet>

      {onBehalfOpen ? <OnBehalfDialog onClose={() => setOnBehalfOpen(false)} /> : null}
    </>
  );
}

function OnBehalfDialog({ onClose }: { onClose: () => void }) {
  const membersFn = useServerFn(listMembers);
  const members = useOrgQuery(["members"], (organizationId) =>
    membersFn({ data: { organizationId } }),
  );
  return (
    <WelfareRequestDialog
      open
      onOpenChange={(open) => !open && onClose()}
      onBehalfOf={members
        .filter((m) => m.status === "active")
        .map((m) => ({ id: m.id, name: `${m.full_name} · ${m.membership_number}` }))}
    />
  );
}

function ApplicationList({
  view,
  onSelect,
}: {
  view: "open" | "closed";
  onSelect: (id: string) => void;
}) {
  const listFn = useServerFn(listWelfareApplications);
  const applications = useOrgQuery(["welfare", view], (organizationId) =>
    listFn({ data: { organizationId, view } }),
  );
  if (!applications.length) {
    return (
      <Section title={view === "open" ? "Open requests" : "Closed requests"}>
        <EmptyState
          icon={HandHeart}
          title={view === "open" ? "No open requests" : "No closed requests"}
          detail={view === "open" ? "New requests from members will appear here." : undefined}
        />
      </Section>
    );
  }
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {applications.map((a) => (
        <ApplicationCard key={a.id} application={a} onSelect={() => onSelect(a.id)} />
      ))}
    </div>
  );
}

function ApplicationCard({
  application: a,
  onSelect,
}: {
  application: Application;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="rounded-md border border-border bg-card p-4 text-left shadow-sm transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{a.title}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {a.reference_number} · {a.members?.full_name ?? "Member"} ·{" "}
            {a.welfare_categories?.name ?? "Other"}
          </p>
        </div>
        <div className="flex gap-1">
          {a.priority === "urgent" || a.priority === "high" ? (
            <StatusBadge value={a.priority} />
          ) : null}
          <StatusBadge value={a.status} />
        </div>
      </div>
      <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{a.description}</p>
      <p className="mt-2 text-xs text-muted-foreground">
        Submitted {formatDate(a.submitted_at)}
        {a.amount_requested ? ` · requested ${formatMoney(a.amount_requested)}` : ""}
        {a.amount_approved ? ` · approved ${formatMoney(a.amount_approved)}` : ""}
      </p>
    </button>
  );
}

function ApplicationDetail({ applicationId }: { applicationId: string }) {
  const { organization, can } = useWorkspace();
  const detailFn = useServerFn(getWelfareApplication);
  const fileFn = useServerFn(getWelfareFileUrl);
  const detail = useOrgQuery(["welfare", "detail", applicationId], (organizationId) =>
    detailFn({ data: { organizationId, applicationId } }),
  );
  if (!detail)
    return <p className="p-6 text-sm text-muted-foreground">This request could not be found.</p>;
  const { application: a, approvals, disbursements, files } = detail;
  const disbursed = disbursements
    .filter((d) => d.status === "recorded")
    .reduce((t, d) => t + Number(d.amount), 0);
  const canReview =
    can("welfare.review") && (a.status === "submitted" || a.status === "under_review");
  const canDisburse = can("welfare.disburse") && a.status === "approved";

  const openFile = async (path: string) => {
    try {
      const { url } = await fileFn({ data: { path } });
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <div className="space-y-6 p-1 pb-8">
      <SheetHeader className="p-0 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge value={a.status} />
          <StatusBadge value={a.priority} label={`${humanize(a.priority)} priority`} />
        </div>
        <SheetTitle className="text-xl">{a.title}</SheetTitle>
        <SheetDescription>
          {a.reference_number} · {a.welfare_categories?.name ?? "Other"} · submitted{" "}
          {formatDateTime(a.submitted_at)}
        </SheetDescription>
      </SheetHeader>

      <div className="grid grid-cols-2 gap-3 rounded-md bg-muted p-3 text-sm">
        <div>
          <p className="text-xs text-muted-foreground">Member</p>
          <p className="font-medium">{a.members?.full_name ?? "—"}</p>
          <p className="text-xs text-muted-foreground">
            {a.members?.membership_number}
            {a.members?.phone ? ` · ${a.members.phone}` : ""}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Requested / approved</p>
          <p className="font-medium">
            {a.amount_requested ? formatMoney(a.amount_requested) : "—"} /{" "}
            {a.amount_approved ? formatMoney(a.amount_approved) : "—"}
          </p>
          {a.welfare_categories?.max_amount ? (
            <p className="text-xs text-muted-foreground">
              Category limit {formatMoney(a.welfare_categories.max_amount)}
            </p>
          ) : null}
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold">Details</h3>
        <p className="mt-2 whitespace-pre-wrap text-sm leading-6">{a.description}</p>
      </div>

      <div>
        <h3 className="text-sm font-semibold">Supporting documents</h3>
        {files.length ? (
          <ul className="mt-2 space-y-1">
            {files.map((f) => (
              <li key={f.path}>
                <button
                  type="button"
                  onClick={() => void openFile(f.path)}
                  className="inline-flex items-center gap-2 text-sm text-primary underline-offset-4 hover:underline"
                >
                  <Paperclip className="size-3.5" aria-hidden="true" />{" "}
                  {f.name.replace(/^[0-9a-f-]{36}-/, "")}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            None attached
            {a.welfare_categories?.requires_documents
              ? " — this category normally requires documents."
              : "."}
          </p>
        )}
      </div>

      <div>
        <h3 className="text-sm font-semibold">Decision history</h3>
        {approvals.length ? (
          <ol className="mt-2 space-y-2">
            {approvals.map((ap) => (
              <li key={ap.id} className="rounded-md border border-border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{ap.reviewer}</span>
                  <StatusBadge
                    value={ap.decision === "request_info" ? "info_requested" : ap.decision}
                    label={
                      ap.decision === "request_info"
                        ? "Asked for information"
                        : humanize(ap.decision)
                    }
                  />
                </div>
                <p className="mt-1 text-muted-foreground">{ap.reason}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatDateTime(ap.created_at)}
                  {ap.amount_approved ? ` · ${formatMoney(ap.amount_approved)}` : ""}
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">No decisions yet.</p>
        )}
        {organization.settings.welfareRequiredApprovals > 1 ? (
          <p className="mt-2 text-xs text-muted-foreground">
            This workspace requires {organization.settings.welfareRequiredApprovals} approvals from
            different officers.
          </p>
        ) : null}
      </div>

      {disbursements.length ? (
        <div>
          <h3 className="text-sm font-semibold">Disbursements</h3>
          <ul className="mt-2 divide-y divide-border text-sm">
            {disbursements.map((d) => (
              <li key={d.id} className="flex justify-between py-2">
                <span>
                  {formatDate(d.paid_on)} · {paymentMethodLabels[d.method] ?? d.method}{" "}
                  {d.reference ? `· ${d.reference}` : ""}
                </span>
                <span
                  className={
                    d.status === "reversed" ? "text-muted-foreground line-through" : "font-medium"
                  }
                >
                  {formatMoney(d.amount)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {canReview ? <ReviewForm application={a} /> : null}
      {canDisburse && a.amount_approved ? (
        <DisburseForm applicationId={a.id} remaining={Number(a.amount_approved) - disbursed} />
      ) : null}
    </div>
  );
}

function ReviewForm({ application }: { application: Application }) {
  const reviewFn = useServerFn(reviewWelfareApplication);
  const { run, pending } = useAction();
  const [decision, setDecision] = useState<"approved" | "rejected" | "request_info">("approved");
  return (
    <form
      className="space-y-3 rounded-md border border-border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const amount = formNumber(form, "amount");
        void run(
          async () => {
            const result = await reviewFn({
              data: {
                applicationId: application.id,
                decision,
                reason: formText(form, "reason"),
                ...(decision === "approved" && amount ? { approvedAmount: amount } : {}),
              },
            });
            toast.success(
              result.status === "under_review"
                ? `Approval recorded (${result.approvals} of ${result.required}). Another officer must also approve.`
                : `Request ${humanize(result.status).toLowerCase()}.`,
            );
          },
          { invalidate: ["welfare"] },
        );
      }}
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <ShieldCheck className="size-4" aria-hidden="true" /> Record your decision
      </h3>
      <Field label="Decision" htmlFor="rv-decision">
        <NativeSelect
          id="rv-decision"
          value={decision}
          onChange={(e) => setDecision(e.target.value as typeof decision)}
        >
          <option value="approved">Approve</option>
          <option value="request_info">Ask the member for more information</option>
          <option value="rejected">Decline</option>
        </NativeSelect>
      </Field>
      {decision === "approved" ? (
        <Field label="Amount to approve (KES)" htmlFor="rv-amount">
          <Input
            id="rv-amount"
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            defaultValue={application.amount_requested ?? ""}
          />
        </Field>
      ) : null}
      <Field
        label={decision === "request_info" ? "What information is needed?" : "Reason"}
        htmlFor="rv-reason"
        hint={
          decision === "request_info"
            ? "The member sees this message."
            : "Recorded in the decision history."
        }
      >
        <Textarea id="rv-reason" name="reason" required minLength={3} maxLength={2000} rows={3} />
      </Field>
      <SubmitButton pending={pending}>Record decision</SubmitButton>
    </form>
  );
}

function DisburseForm({ applicationId, remaining }: { applicationId: string; remaining: number }) {
  const disburseFn = useServerFn(disburseWelfare);
  const { run, pending } = useAction();
  return (
    <form
      className="space-y-3 rounded-md border border-panel-green bg-panel-green/40 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void run(
          () =>
            disburseFn({
              data: {
                applicationId,
                amount: formNumber(form, "amount") ?? 0,
                method: formText(form, "method") as (typeof paymentMethods)[number],
                paidOn: formText(form, "paidOn"),
                reference: formOptional(form, "reference"),
              },
            }),
          { success: "Disbursement recorded.", invalidate: ["welfare", "expenses"] },
        );
      }}
    >
      <h3 className="text-sm font-semibold">Record payout · {formatMoney(remaining)} remaining</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount (KES)" htmlFor="db-amount">
          <Input
            id="db-amount"
            name="amount"
            type="number"
            min="1"
            max={remaining}
            step="0.01"
            required
            defaultValue={remaining}
          />
        </Field>
        <Field label="Paid on" htmlFor="db-date">
          <Input
            id="db-date"
            name="paidOn"
            type="date"
            required
            defaultValue={todayInNairobi()}
            max={todayInNairobi()}
          />
        </Field>
        <Field label="Method" htmlFor="db-method">
          <NativeSelect id="db-method" name="method" defaultValue="mpesa">
            {paymentMethods.map((m) => (
              <option key={m} value={m}>
                {paymentMethodLabels[m]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Transaction reference" htmlFor="db-ref">
          <Input id="db-ref" name="reference" maxLength={64} className="font-mono uppercase" />
        </Field>
      </div>
      <SubmitButton pending={pending}>Record payout</SubmitButton>
    </form>
  );
}

function Categories() {
  const { organization } = useWorkspace();
  const categoriesFn = useServerFn(listWelfareCategories);
  const createFn = useServerFn(createWelfareCategory);
  const toggleFn = useServerFn(setWelfareCategoryActive);
  const categories = useOrgQuery(["welfare-categories"], (organizationId) =>
    categoriesFn({ data: { organizationId } }),
  );
  const { run } = useAction();
  const [open, setOpen] = useState(false);
  const [requiresDocs, setRequiresDocs] = useState(false);
  return (
    <Section
      title="Welfare categories"
      description="The kinds of support members can request, with an optional limit per request."
      action={
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus aria-hidden="true" /> Add category
        </Button>
      }
    >
      {categories.length ? (
        <ul className="divide-y divide-border">
          {categories.map((c) => (
            <li
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
            >
              <div>
                <p className="flex items-center gap-2 text-sm font-medium">
                  {c.name} {c.is_active ? null : <StatusBadge value="archived" label="Inactive" />}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {c.description ?? ""}
                  {c.max_amount ? ` · limit ${formatMoney(c.max_amount)}` : ""}
                  {c.requires_documents ? " · documents required" : ""}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  void run(
                    () =>
                      toggleFn({
                        data: {
                          organizationId: organization.id,
                          categoryId: c.id,
                          isActive: !c.is_active,
                        },
                      }),
                    {
                      success: c.is_active ? "Category deactivated." : "Category reactivated.",
                      invalidate: ["welfare-categories"],
                    },
                  )
                }
              >
                {c.is_active ? "Deactivate" : "Reactivate"}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={FileText} title="No categories" />
      )}
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title="Add a welfare category"
        submitLabel="Save category"
        onSubmit={(form) =>
          run(
            () =>
              createFn({
                data: {
                  organizationId: organization.id,
                  name: formText(form, "name"),
                  description: formOptional(form, "description"),
                  maxAmount: formNumber(form, "maxAmount"),
                  requiresDocuments: requiresDocs,
                },
              }),
            { success: "Category added.", invalidate: ["welfare-categories"] },
          )
        }
      >
        <Field label="Name" htmlFor="cat-name">
          <Input
            id="cat-name"
            name="name"
            required
            minLength={2}
            maxLength={80}
            placeholder="Maternity"
          />
        </Field>
        <Field label="Description" htmlFor="cat-desc">
          <Input id="cat-desc" name="description" maxLength={500} />
        </Field>
        <Field label="Limit per request (KES, optional)" htmlFor="cat-max">
          <Input id="cat-max" name="maxAmount" type="number" min="1" step="0.01" />
        </Field>
        <div className="flex items-center gap-2">
          <Checkbox
            id="cat-docs"
            checked={requiresDocs}
            onCheckedChange={(v) => setRequiresDocs(v === true)}
          />
          <Label htmlFor="cat-docs" className="font-normal">
            Supporting documents normally required
          </Label>
        </div>
      </FormDialog>
    </Section>
  );
}
