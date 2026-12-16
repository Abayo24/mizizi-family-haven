import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CircleAlert, FileUp, HandHeart, Info, Receipt, Send, Wallet } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { getMyAccount } from "@/lib/api/contributions.functions";
import { submitMyPayment } from "@/lib/api/finance.functions";
import {
  listWelfareCategories,
  resubmitWelfareApplication,
  submitWelfareApplication,
  withdrawWelfareApplication,
} from "@/lib/api/welfare.functions";
import { formatDate, formatMoney, paymentMethodLabels, todayInNairobi } from "@/lib/format";
import {
  ConfirmDialog,
  EmptyState,
  Field,
  formNumber,
  formOptional,
  formText,
  FormDialog,
  Notice,
  PageHeading,
  Section,
  StatCard,
  StatusBadge,
  TableWrap,
  Td,
  Th,
  NativeSelect,
  useAction,
  useOrgQuery,
} from "../ui";
import { useWorkspace } from "../workspace-context";

export const WELFARE_FILE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
export const WELFARE_FILE_MAX = 10 * 1024 * 1024;

export async function uploadWelfareFiles(
  organizationId: string,
  applicationId: string,
  files: File[],
) {
  let failed = 0;
  for (const file of files) {
    if (!WELFARE_FILE_TYPES.includes(file.type) || file.size > WELFARE_FILE_MAX) {
      failed += 1;
      continue;
    }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80);
    const { error } = await supabase.storage
      .from("welfare-attachments")
      .upload(`${organizationId}/${applicationId}/${crypto.randomUUID()}-${safeName}`, file, {
        contentType: file.type,
        upsert: false,
      });
    if (error) failed += 1;
  }
  return failed;
}

function isOverdue(status: string, dueOn: string) {
  return (status === "pending" || status === "partial") && dueOn < todayInNairobi();
}

export function MyAccountPage() {
  const { organization } = useWorkspace();
  const accountFn = useServerFn(getMyAccount);
  const account = useOrgQuery(["my-account"], (organizationId) =>
    accountFn({ data: { organizationId } }),
  );
  const [payFor, setPayFor] = useState<{ id?: string; amount?: number; label: string } | null>(
    null,
  );
  const [applyOpen, setApplyOpen] = useState(false);

  if (!account.member) {
    return (
      <>
        <PageHeading eyebrow="My account" title="Your membership" />
        <EmptyState
          icon={Info}
          title="Your account is not linked to a member record"
          detail="Ask the family secretary to send you an invitation linked to your member record."
        />
      </>
    );
  }

  const unpaid = account.obligations.filter(
    (o) => o.status === "pending" || o.status === "partial",
  );
  const outstanding = unpaid.reduce(
    (total, o) => total + Number(o.amount_due) - Number(o.amount_paid),
    0,
  );
  const paidThisYear = account.payments
    .filter(
      (p) => p.status === "verified" && p.paid_on.slice(0, 4) === todayInNairobi().slice(0, 4),
    )
    .reduce((total, p) => total + Number(p.amount), 0);
  const pendingCount = account.payments.filter((p) => p.status === "pending").length;

  return (
    <>
      <PageHeading
        eyebrow="My account"
        title={account.member.full_name}
        description={`Membership ${account.member.membership_number} · joined ${formatDate(account.member.joined_on)}`}
      >
        <Button variant="outline" onClick={() => setApplyOpen(true)}>
          <HandHeart aria-hidden="true" /> Request welfare support
        </Button>
        <Button onClick={() => setPayFor({ label: "General contribution" })}>
          <Send aria-hidden="true" /> Report a payment
        </Button>
      </PageHeading>

      {organization.settings.paymentInstructions ? (
        <Notice icon={Wallet}>
          <p className="font-medium">How to pay</p>
          <p className="mt-1 whitespace-pre-wrap">{organization.settings.paymentInstructions}</p>
        </Notice>
      ) : null}

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Outstanding"
          value={formatMoney(outstanding)}
          note={`${unpaid.length} unpaid item${unpaid.length === 1 ? "" : "s"}`}
          icon={Wallet}
          panel="bg-panel-yellow"
        />
        <StatCard
          label="Paid this year"
          value={formatMoney(paidThisYear)}
          note="Verified payments"
          icon={Receipt}
          panel="bg-panel-green"
        />
        <StatCard
          label="Awaiting verification"
          value={pendingCount}
          note="Reported payments the treasurer is checking"
          icon={CircleAlert}
          panel="bg-panel-blue"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="My contributions" description="What is due and what you have paid.">
          {account.obligations.length ? (
            <ul className="divide-y divide-border">
              {account.obligations.map((o) => {
                const remaining = Number(o.amount_due) - Number(o.amount_paid);
                const overdue = isOverdue(o.status, o.due_on);
                return (
                  <li
                    key={o.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{o.description}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Due {formatDate(o.due_on)} · {formatMoney(o.amount_due)}
                        {Number(o.amount_paid) > 0 ? ` · paid ${formatMoney(o.amount_paid)}` : ""}
                        {o.waiver_reason ? ` · ${o.waiver_reason}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge value={overdue ? "overdue" : o.status} />
                      {remaining > 0 && o.status !== "waived" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setPayFor({ id: o.id, amount: remaining, label: o.description })
                          }
                        >
                          Pay
                        </Button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              icon={Wallet}
              title="Nothing due"
              detail="Contributions assigned to you will show here."
            />
          )}
        </Section>

        <Section
          title="My welfare requests"
          description="Only you and the welfare officers can see these."
        >
          {account.welfare.length ? (
            <ul className="divide-y divide-border">
              {account.welfare.map((w) => (
                <MyWelfareRow key={w.id} request={w} />
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={HandHeart}
              title="No welfare requests"
              detail="If you or your household need support, you can request it here."
            />
          )}
        </Section>
      </div>

      <Section title="Payment history" className="mt-4">
        {account.payments.length ? (
          <TableWrap minWidth={640}>
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Amount</Th>
                <Th>Method</Th>
                <Th>Reference</Th>
                <Th>Receipt</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {account.payments.map((p) => (
                <tr key={p.id}>
                  <Td>{formatDate(p.paid_on)}</Td>
                  <Td className="font-medium tabular-nums">{formatMoney(p.amount, true)}</Td>
                  <Td>{paymentMethodLabels[p.method] ?? p.method}</Td>
                  <Td className="font-mono text-xs">{p.provider_reference ?? "—"}</Td>
                  <Td className="font-mono text-xs">{p.receipt_reference ?? "—"}</Td>
                  <Td>
                    <StatusBadge value={p.status} />
                    {p.status_reason ? (
                      <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                        {p.status_reason}
                      </p>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState icon={Receipt} title="No payments yet" />
        )}
      </Section>

      {payFor ? <ReportPaymentDialog target={payFor} onClose={() => setPayFor(null)} /> : null}
      <WelfareRequestDialog open={applyOpen} onOpenChange={setApplyOpen} />
    </>
  );
}

function ReportPaymentDialog({
  target,
  onClose,
}: {
  target: { id?: string; amount?: number; label: string };
  onClose: () => void;
}) {
  const { organization } = useWorkspace();
  const submitFn = useServerFn(submitMyPayment);
  const { run } = useAction();
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Report a payment"
      description={`For: ${target.label}. The treasurer checks it against the M-Pesa or bank statement before it counts.`}
      submitLabel="Submit for verification"
      onSubmit={(form) =>
        run(
          () =>
            submitFn({
              data: {
                organizationId: organization.id,
                amount: formNumber(form, "amount") ?? 0,
                method: formText(form, "method") as "mpesa" | "bank" | "other",
                paidOn: formText(form, "paidOn"),
                providerReference: formText(form, "reference"),
                ...(target.id ? { obligationId: target.id } : {}),
                ...(formOptional(form, "notes") ? { notes: formOptional(form, "notes") } : {}),
              },
            }),
          {
            success: "Payment submitted. You will be notified once it is verified.",
            invalidate: ["my-account", "payments"],
          },
        )
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount (KES)" htmlFor="pay-amount">
          <Input
            id="pay-amount"
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            defaultValue={target.amount ?? ""}
            inputMode="decimal"
          />
        </Field>
        <Field label="Paid on" htmlFor="pay-date">
          <Input
            id="pay-date"
            name="paidOn"
            type="date"
            required
            defaultValue={todayInNairobi()}
            max={todayInNairobi()}
          />
        </Field>
      </div>
      <Field label="Method" htmlFor="pay-method">
        <NativeSelect id="pay-method" name="method" defaultValue="mpesa">
          <option value="mpesa">M-Pesa</option>
          <option value="bank">Bank transfer</option>
          <option value="other">Other</option>
        </NativeSelect>
      </Field>
      <Field
        label="Transaction code or reference"
        htmlFor="pay-ref"
        hint="For M-Pesa, the 10-character code in the confirmation SMS, e.g. QJK3XY7ABC."
      >
        <Input
          id="pay-ref"
          name="reference"
          required
          minLength={3}
          maxLength={64}
          autoCapitalize="characters"
          className="font-mono uppercase"
        />
      </Field>
      <Field label="Note (optional)" htmlFor="pay-notes">
        <Input id="pay-notes" name="notes" maxLength={1000} />
      </Field>
    </FormDialog>
  );
}

export function WelfareRequestDialog({
  open,
  onOpenChange,
  onBehalfOf,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onBehalfOf?: { id: string; name: string }[];
}) {
  const { organization } = useWorkspace();
  const categoriesFn = useServerFn(listWelfareCategories);
  const submitFn = useServerFn(submitWelfareApplication);
  const categories = useOrgQuery(["welfare-categories"], (organizationId) =>
    categoriesFn({ data: { organizationId } }),
  );
  const { run } = useAction();
  const [files, setFiles] = useState<File[]>([]);

  return (
    <FormDialog
      open={open}
      onOpenChange={(value) => {
        if (!value) setFiles([]);
        onOpenChange(value);
      }}
      wide
      title="Request welfare support"
      description="Your request is confidential to the welfare officers. Every decision is recorded with a reason."
      submitLabel="Submit request"
      onSubmit={(form) =>
        run(
          async () => {
            const amount = formNumber(form, "amount");
            const categoryId = formOptional(form, "categoryId");
            const applicant = formOptional(form, "applicantMemberId");
            const result = await submitFn({
              data: {
                organizationId: organization.id,
                title: formText(form, "title"),
                description: formText(form, "description"),
                priority: formText(form, "priority") as "low" | "normal" | "high" | "urgent",
                ...(amount ? { amountRequested: amount } : {}),
                ...(categoryId ? { categoryId } : {}),
                ...(applicant ? { applicantMemberId: applicant } : {}),
              },
            });
            if (files.length) {
              const failed = await uploadWelfareFiles(organization.id, result.id, files);
              if (failed)
                toast.warning(
                  `${failed} attachment${failed === 1 ? "" : "s"} could not be uploaded (PDF or image up to 10 MB).`,
                );
            }
            setFiles([]);
            toast.success(`Request ${result.referenceNumber} submitted.`);
          },
          { invalidate: ["my-account", "welfare"] },
        )
      }
    >
      {onBehalfOf ? (
        <Field label="Member" htmlFor="welfare-member">
          <NativeSelect id="welfare-member" name="applicantMemberId" required defaultValue="">
            <option value="" disabled>
              Choose a member
            </option>
            {onBehalfOf.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Type of support" htmlFor="welfare-category">
          <NativeSelect id="welfare-category" name="categoryId" defaultValue="">
            <option value="">Other</option>
            {categories
              .filter((c) => c.is_active)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.max_amount ? ` (up to ${formatMoney(c.max_amount)})` : ""}
                </option>
              ))}
          </NativeSelect>
        </Field>
        <Field label="How urgent is it?" htmlFor="welfare-priority">
          <NativeSelect id="welfare-priority" name="priority" defaultValue="normal">
            <option value="low">Can wait</option>
            <option value="normal">Normal</option>
            <option value="high">Soon</option>
            <option value="urgent">Urgent</option>
          </NativeSelect>
        </Field>
      </div>
      <Field label="Short title" htmlFor="welfare-title">
        <Input
          id="welfare-title"
          name="title"
          required
          minLength={3}
          maxLength={160}
          placeholder="e.g. Hospital bill for my father"
        />
      </Field>
      <Field label="What happened and what do you need?" htmlFor="welfare-description">
        <Textarea
          id="welfare-description"
          name="description"
          required
          minLength={10}
          maxLength={5000}
          rows={5}
        />
      </Field>
      <Field label="Amount requested (KES, optional)" htmlFor="welfare-amount">
        <Input
          id="welfare-amount"
          name="amount"
          type="number"
          min="1"
          step="0.01"
          inputMode="decimal"
        />
      </Field>
      <Field
        label="Supporting documents (optional)"
        htmlFor="welfare-files"
        hint="PDF or photos, up to 10 MB each — e.g. a hospital invoice or burial permit."
      >
        <Input
          id="welfare-files"
          type="file"
          multiple
          accept={WELFARE_FILE_TYPES.join(",")}
          onChange={(event) => setFiles(Array.from(event.target.files ?? []).slice(0, 5))}
        />
      </Field>
    </FormDialog>
  );
}

function MyWelfareRow({
  request,
}: {
  request: {
    id: string;
    reference_number: string;
    title: string;
    status: string;
    amount_requested: number | null;
    amount_approved: number | null;
    submitted_at: string;
    welfare_categories: { name: string } | null;
  };
}) {
  const { organization } = useWorkspace();
  const resubmitFn = useServerFn(resubmitWelfareApplication);
  const withdrawFn = useServerFn(withdrawWelfareApplication);
  const { run } = useAction();
  const [infoOpen, setInfoOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const canWithdraw = ["submitted", "under_review", "info_requested"].includes(request.status);

  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">{request.title}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {request.reference_number} · {request.welfare_categories?.name ?? "Other"} ·{" "}
            {formatDate(request.submitted_at)}
            {request.amount_approved
              ? ` · approved ${formatMoney(request.amount_approved)}`
              : request.amount_requested
                ? ` · requested ${formatMoney(request.amount_requested)}`
                : ""}
          </p>
        </div>
        <StatusBadge value={request.status} />
      </div>
      {request.status === "info_requested" || canWithdraw ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {request.status === "info_requested" ? (
            <Button size="sm" onClick={() => setInfoOpen(true)}>
              <FileUp aria-hidden="true" /> Add information
            </Button>
          ) : null}
          {canWithdraw ? (
            <Button size="sm" variant="ghost" onClick={() => setWithdrawOpen(true)}>
              Withdraw
            </Button>
          ) : null}
        </div>
      ) : null}
      <FormDialog
        open={infoOpen}
        onOpenChange={setInfoOpen}
        title="Add the requested information"
        description="The welfare officers asked for more details. Your answer is added to the request and it goes back for review."
        submitLabel="Send"
        onSubmit={(form) =>
          run(
            async () => {
              if (files.length) await uploadWelfareFiles(organization.id, request.id, files);
              await resubmitFn({
                data: { applicationId: request.id, information: formText(form, "information") },
              });
              setFiles([]);
            },
            {
              success: "Information sent to the welfare officers.",
              invalidate: ["my-account", "welfare"],
            },
          )
        }
      >
        <Field label="Information" htmlFor={`info-${request.id}`}>
          <Textarea
            id={`info-${request.id}`}
            name="information"
            required
            minLength={3}
            maxLength={3000}
            rows={4}
          />
        </Field>
        <Field label="Attach documents (optional)" htmlFor={`info-files-${request.id}`}>
          <Input
            id={`info-files-${request.id}`}
            type="file"
            multiple
            accept={WELFARE_FILE_TYPES.join(",")}
            onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 5))}
          />
        </Field>
      </FormDialog>
      <ConfirmDialog
        open={withdrawOpen}
        onOpenChange={setWithdrawOpen}
        title="Withdraw this request?"
        description="The request will be closed and the officers will no longer review it."
        confirmLabel="Withdraw request"
        onConfirm={() =>
          run(() => withdrawFn({ data: { applicationId: request.id } }), {
            success: "Request withdrawn.",
            invalidate: ["my-account", "welfare"],
          })
        }
      />
    </li>
  );
}
