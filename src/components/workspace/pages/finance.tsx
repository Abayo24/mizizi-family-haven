import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Check, CircleDollarSign, Download, Plus, Receipt, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { listContributionObligations } from "@/lib/api/contributions.functions";
import {
  expenseCategories,
  exportLedgerCsv,
  listExpenses,
  listPayments,
  recordExpense,
  recordPayment,
  rejectPayment,
  reverseExpense,
  reversePayment,
  verifyPayment,
} from "@/lib/api/finance.functions";
import { listMembers } from "@/lib/api/members.functions";
import { paymentMethods } from "@/lib/api/shared";
import { getOrganizationSummary } from "@/lib/api/workspace.functions";
import {
  errorMessage,
  formatDate,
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
  ReasonDialog,
  Section,
  StatCard,
  StatusBadge,
  TableWrap,
  Td,
  Th,
  useAction,
  useOrgQuery,
} from "../ui";
import { useWorkspace } from "../workspace-context";

type Payment = Awaited<ReturnType<typeof listPayments>>[number];
type Expense = Awaited<ReturnType<typeof listExpenses>>[number];

export function FinancePage() {
  const { organization, can } = useWorkspace();
  const summaryFn = useServerFn(getOrganizationSummary);
  const summary = useOrgQuery(["summary"], (organizationId) =>
    summaryFn({ data: { organizationId } }),
  );
  const [recordOpen, setRecordOpen] = useState(false);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const seeExpenses = can("finance.read", "finance.manage");

  return (
    <>
      <PageHeading
        eyebrow="Finance"
        title="Family funds"
        description="Money in from verified payments, money out from recorded expenses. Corrections are made by reversal, never by editing."
      >
        {seeExpenses ? (
          <Button variant="outline" onClick={() => setExportOpen(true)}>
            <Download aria-hidden="true" /> Export ledger
          </Button>
        ) : null}
        {can("finance.manage") ? (
          <Button variant="outline" onClick={() => setExpenseOpen(true)}>
            <Plus aria-hidden="true" /> Record expense
          </Button>
        ) : null}
        {can("payments.record") ? (
          <Button onClick={() => setRecordOpen(true)}>
            <Plus aria-hidden="true" /> Record payment
          </Button>
        ) : null}
      </PageHeading>

      {summary.balanceKes !== null ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Balance"
            value={formatMoney(summary.balanceKes)}
            note="All verified income less expenses"
            icon={CircleDollarSign}
            panel="bg-panel-green"
          />
          <StatCard
            label="Received this month"
            value={formatMoney(summary.receivedThisMonthKes)}
            icon={Receipt}
            panel="bg-panel-yellow"
          />
          <StatCard
            label="Spent this month"
            value={formatMoney(summary.spentThisMonthKes)}
            icon={Receipt}
            panel="bg-panel-pink"
          />
          <StatCard
            label="Awaiting verification"
            value={summary.pendingPayments ?? 0}
            note="Reported by members"
            icon={ShieldCheck}
            panel="bg-panel-blue"
          />
        </div>
      ) : null}

      <Tabs defaultValue={(summary.pendingPayments ?? 0) > 0 ? "pending" : "payments"}>
        <TabsList>
          <TabsTrigger value="pending">
            To verify{summary.pendingPayments ? ` (${summary.pendingPayments})` : ""}
          </TabsTrigger>
          <TabsTrigger value="payments">All payments</TabsTrigger>
          {seeExpenses ? <TabsTrigger value="expenses">Expenses</TabsTrigger> : null}
        </TabsList>
        <TabsContent value="pending" className="mt-4">
          <PaymentsTable status="pending" />
        </TabsContent>
        <TabsContent value="payments" className="mt-4">
          <PaymentsTable status="all" />
        </TabsContent>
        {seeExpenses ? (
          <TabsContent value="expenses" className="mt-4">
            <ExpensesTable />
          </TabsContent>
        ) : null}
      </Tabs>

      {recordOpen ? <RecordPaymentDialog onClose={() => setRecordOpen(false)} /> : null}
      {expenseOpen ? <ExpenseDialog onClose={() => setExpenseOpen(false)} /> : null}
      {exportOpen ? (
        <ExportDialog
          organizationId={organization.id}
          organizationSlug={organization.slug}
          onClose={() => setExportOpen(false)}
        />
      ) : null}
    </>
  );
}

function PaymentsTable({ status }: { status: "pending" | "all" }) {
  const { can } = useWorkspace();
  const paymentsFn = useServerFn(listPayments);
  const verifyFn = useServerFn(verifyPayment);
  const rejectFn = useServerFn(rejectPayment);
  const reverseFn = useServerFn(reversePayment);
  const payments = useOrgQuery(["payments", status], (organizationId) =>
    paymentsFn({ data: { organizationId, status } }),
  );
  const { run, pending } = useAction();
  const [rejecting, setRejecting] = useState<Payment | null>(null);
  const [reversing, setReversing] = useState<Payment | null>(null);
  const canVerify = can("payments.verify");
  const invalidate = ["payments", "obligations", "my-account"];

  return (
    <Section
      title={status === "pending" ? "Payments waiting for verification" : "Payment records"}
      description={
        status === "pending"
          ? "Check each one against the M-Pesa statement or bank account before verifying."
          : undefined
      }
    >
      {status === "pending" && payments.length ? (
        <Notice icon={ShieldCheck} tone="warn">
          Only verify a payment once you can see the money in the family account. Verification
          issues a receipt and updates the member’s balance.
        </Notice>
      ) : null}
      {payments.length ? (
        <TableWrap minWidth={900}>
          <thead>
            <tr>
              <Th>Date</Th>
              <Th>Member</Th>
              <Th>For</Th>
              <Th>Amount</Th>
              <Th>Method / reference</Th>
              <Th>Status</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id}>
                <Td className="whitespace-nowrap">{formatDate(p.paid_on)}</Td>
                <Td>
                  <p className="font-medium">{p.members?.full_name ?? "Member"}</p>
                  <p className="text-xs text-muted-foreground">{p.members?.membership_number}</p>
                </Td>
                <Td className="text-muted-foreground">
                  {p.contribution_obligations?.description ?? "General"}
                </Td>
                <Td className="font-medium tabular-nums">{formatMoney(p.amount, true)}</Td>
                <Td>
                  <p>{paymentMethodLabels[p.method] ?? p.method}</p>
                  <p className="font-mono text-xs text-muted-foreground">
                    {p.provider_reference ?? "—"}
                  </p>
                </Td>
                <Td>
                  <StatusBadge value={p.status} />
                  {p.receipt_reference ? (
                    <p className="mt-1 font-mono text-xs text-muted-foreground">
                      {p.receipt_reference}
                    </p>
                  ) : null}
                  {p.status_reason ? (
                    <p className="mt-1 max-w-[200px] text-xs text-muted-foreground">
                      {p.status_reason}
                    </p>
                  ) : null}
                </Td>
                <Td className="text-right">
                  {canVerify && p.status === "pending" ? (
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        disabled={pending}
                        onClick={() =>
                          void run(() => verifyFn({ data: { paymentId: p.id } }), {
                            success: "Payment verified and receipt issued.",
                            invalidate,
                          })
                        }
                      >
                        <Check aria-hidden="true" /> Verify
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setRejecting(p)}
                        aria-label="Reject payment"
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </div>
                  ) : null}
                  {canVerify && p.status === "verified" ? (
                    <Button size="sm" variant="ghost" onClick={() => setReversing(p)}>
                      Reverse
                    </Button>
                  ) : null}
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      ) : (
        <EmptyState
          icon={Receipt}
          title={status === "pending" ? "Nothing to verify" : "No payments recorded yet"}
          detail={
            status === "pending" ? "Payments reported by members will appear here." : undefined
          }
        />
      )}
      <ReasonDialog
        open={rejecting !== null}
        onOpenChange={(open) => !open && setRejecting(null)}
        title="Reject this payment?"
        description="The member will be told why so they can correct it (for example a wrong transaction code)."
        confirmLabel="Reject payment"
        onConfirm={(reason) =>
          rejecting
            ? run(() => rejectFn({ data: { id: rejecting.id, reason } }), {
                success: "Payment rejected.",
                invalidate,
              })
            : Promise.resolve(false)
        }
      />
      <ReasonDialog
        open={reversing !== null}
        onOpenChange={(open) => !open && setReversing(null)}
        title="Reverse this verified payment?"
        description="Use this if a payment was recorded by mistake or bounced. The member’s balance is restored and the reversal is recorded."
        confirmLabel="Reverse payment"
        onConfirm={(reason) =>
          reversing
            ? run(() => reverseFn({ data: { id: reversing.id, reason } }), {
                success: "Payment reversed.",
                invalidate,
              })
            : Promise.resolve(false)
        }
      />
    </Section>
  );
}

function ExpensesTable() {
  const { can } = useWorkspace();
  const expensesFn = useServerFn(listExpenses);
  const reverseFn = useServerFn(reverseExpense);
  const expenses = useOrgQuery(["expenses"], (organizationId) =>
    expensesFn({ data: { organizationId } }),
  );
  const { run } = useAction();
  const [reversing, setReversing] = useState<Expense | null>(null);
  return (
    <Section
      title="Expenses"
      description="Welfare payouts are added automatically when support is disbursed."
    >
      {expenses.length ? (
        <TableWrap minWidth={760}>
          <thead>
            <tr>
              <Th>Date</Th>
              <Th>Description</Th>
              <Th>Category</Th>
              <Th>Amount</Th>
              <Th>Method / reference</Th>
              <Th>Status</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </thead>
          <tbody>
            {expenses.map((e) => (
              <tr key={e.id}>
                <Td className="whitespace-nowrap">{formatDate(e.paid_on)}</Td>
                <Td>{e.description}</Td>
                <Td>{humanize(e.category)}</Td>
                <Td className="font-medium tabular-nums">{formatMoney(e.amount, true)}</Td>
                <Td>
                  <p>{paymentMethodLabels[e.method] ?? e.method}</p>
                  <p className="font-mono text-xs text-muted-foreground">{e.reference ?? "—"}</p>
                </Td>
                <Td>
                  <StatusBadge value={e.status} />
                  {e.status_reason ? (
                    <p className="mt-1 max-w-[200px] text-xs text-muted-foreground">
                      {e.status_reason}
                    </p>
                  ) : null}
                </Td>
                <Td className="text-right">
                  {can("finance.manage") && e.status === "recorded" ? (
                    <Button size="sm" variant="ghost" onClick={() => setReversing(e)}>
                      Reverse
                    </Button>
                  ) : null}
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      ) : (
        <EmptyState icon={Receipt} title="No expenses recorded" />
      )}
      <ReasonDialog
        open={reversing !== null}
        onOpenChange={(open) => !open && setReversing(null)}
        title="Reverse this expense?"
        description="The expense stays in the records, marked as reversed, and no longer counts against the balance."
        confirmLabel="Reverse expense"
        onConfirm={(reason) =>
          reversing
            ? run(() => reverseFn({ data: { id: reversing.id, reason } }), {
                success: "Expense reversed.",
                invalidate: ["expenses", "welfare"],
              })
            : Promise.resolve(false)
        }
      />
    </Section>
  );
}

export function RecordPaymentDialog({
  onClose,
  preset,
}: {
  onClose: () => void;
  preset?: { memberId: string; obligationId: string; amount: number; label: string };
}) {
  const { organization, can } = useWorkspace();
  const membersFn = useServerFn(listMembers);
  const obligationsFn = useServerFn(listContributionObligations);
  const recordFn = useServerFn(recordPayment);
  const members = useOrgQuery(["members"], (organizationId) =>
    membersFn({ data: { organizationId } }),
  );
  const obligations = useOrgQuery(["obligations"], (organizationId) =>
    obligationsFn({ data: { organizationId, status: "all" } }),
  );
  const { run } = useAction();
  const [memberId, setMemberId] = useState(preset?.memberId ?? "");
  const [verify, setVerify] = useState(can("payments.verify"));
  const openDues = obligations.filter(
    (o) => o.member_id === memberId && (o.status === "pending" || o.status === "partial"),
  );

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Record a payment"
      description={preset ? preset.label : "For cash, cheque or payments you received directly."}
      submitLabel="Save payment"
      onSubmit={(form) =>
        run(
          async () => {
            const result = await recordFn({
              data: {
                organizationId: organization.id,
                memberId: preset?.memberId ?? formText(form, "memberId"),
                amount: formNumber(form, "amount") ?? 0,
                method: formText(form, "method") as (typeof paymentMethods)[number],
                paidOn: formText(form, "paidOn"),
                providerReference: formOptional(form, "reference"),
                obligationId: preset?.obligationId ?? formOptional(form, "obligationId"),
                notes: formOptional(form, "notes"),
                markVerified: verify,
              },
            });
            toast.success(
              result.receiptReference
                ? `Payment verified. Receipt ${result.receiptReference}.`
                : "Payment saved for verification.",
            );
          },
          { invalidate: ["payments", "obligations", "my-account"] },
        )
      }
    >
      {preset ? null : (
        <>
          <Field label="Member" htmlFor="rp-member">
            <NativeSelect
              id="rp-member"
              name="memberId"
              required
              value={memberId}
              onChange={(e) => setMemberId(e.target.value)}
            >
              <option value="" disabled>
                Choose a member
              </option>
              {members
                .filter((m) => m.status !== "archived")
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name} · {m.membership_number}
                  </option>
                ))}
            </NativeSelect>
          </Field>
          <Field label="Apply to" htmlFor="rp-ob">
            <NativeSelect id="rp-ob" name="obligationId" defaultValue="" key={memberId}>
              <option value="">General contribution (not linked)</option>
              {openDues.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.description} — {formatMoney(Number(o.amount_due) - Number(o.amount_paid))} due
                </option>
              ))}
            </NativeSelect>
          </Field>
        </>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount (KES)" htmlFor="rp-amount">
          <Input
            id="rp-amount"
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            defaultValue={preset?.amount ?? ""}
            inputMode="decimal"
          />
        </Field>
        <Field label="Paid on" htmlFor="rp-date">
          <Input
            id="rp-date"
            name="paidOn"
            type="date"
            required
            defaultValue={todayInNairobi()}
            max={todayInNairobi()}
          />
        </Field>
        <Field label="Method" htmlFor="rp-method">
          <NativeSelect id="rp-method" name="method" defaultValue="mpesa">
            {paymentMethods.map((m) => (
              <option key={m} value={m}>
                {paymentMethodLabels[m]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Reference" htmlFor="rp-ref" hint="Required for M-Pesa.">
          <Input id="rp-ref" name="reference" maxLength={64} className="font-mono uppercase" />
        </Field>
      </div>
      <Field label="Note (optional)" htmlFor="rp-notes">
        <Input id="rp-notes" name="notes" maxLength={1000} />
      </Field>
      {can("payments.verify") ? (
        <div className="flex items-start gap-2">
          <Checkbox
            id="rp-verify"
            checked={verify}
            onCheckedChange={(value) => setVerify(value === true)}
          />
          <Label htmlFor="rp-verify" className="text-sm font-normal leading-5">
            I have confirmed the money was received — verify now and issue a receipt.
          </Label>
        </div>
      ) : null}
    </FormDialog>
  );
}

function ExpenseDialog({ onClose }: { onClose: () => void }) {
  const { organization } = useWorkspace();
  const recordFn = useServerFn(recordExpense);
  const { run } = useAction();
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Record an expense"
      description="Welfare payouts are recorded from the welfare request instead."
      submitLabel="Save expense"
      onSubmit={(form) =>
        run(
          () =>
            recordFn({
              data: {
                organizationId: organization.id,
                category: formText(form, "category") as (typeof expenseCategories)[number],
                description: formText(form, "description"),
                amount: formNumber(form, "amount") ?? 0,
                method: formText(form, "method") as (typeof paymentMethods)[number],
                reference: formOptional(form, "reference"),
                paidOn: formText(form, "paidOn"),
              },
            }),
          { success: "Expense recorded.", invalidate: ["expenses"] },
        )
      }
    >
      <Field label="Description" htmlFor="ex-desc">
        <Input
          id="ex-desc"
          name="description"
          required
          minLength={2}
          maxLength={240}
          placeholder="Tent hire for the AGM"
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category" htmlFor="ex-cat">
          <NativeSelect id="ex-cat" name="category" defaultValue="administration">
            {expenseCategories.map((c) => (
              <option key={c} value={c}>
                {humanize(c)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Amount (KES)" htmlFor="ex-amount">
          <Input id="ex-amount" name="amount" type="number" min="1" step="0.01" required />
        </Field>
        <Field label="Method" htmlFor="ex-method">
          <NativeSelect id="ex-method" name="method" defaultValue="mpesa">
            {paymentMethods.map((m) => (
              <option key={m} value={m}>
                {paymentMethodLabels[m]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Paid on" htmlFor="ex-date">
          <Input
            id="ex-date"
            name="paidOn"
            type="date"
            required
            defaultValue={todayInNairobi()}
            max={todayInNairobi()}
          />
        </Field>
      </div>
      <Field label="Reference (optional)" htmlFor="ex-ref">
        <Input id="ex-ref" name="reference" maxLength={64} className="font-mono uppercase" />
      </Field>
    </FormDialog>
  );
}

function ExportDialog({
  organizationId,
  organizationSlug,
  onClose,
}: {
  organizationId: string;
  organizationSlug: string;
  onClose: () => void;
}) {
  const exportFn = useServerFn(exportLedgerCsv);
  const today = todayInNairobi();
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Export the ledger"
      description="Downloads a CSV of verified income and recorded expenses that opens in Excel or Google Sheets."
      submitLabel="Download CSV"
      onSubmit={async (form) => {
        try {
          const from = formText(form, "from");
          const to = formText(form, "to");
          const csv = await exportFn({ data: { organizationId, from, to } });
          const url = URL.createObjectURL(
            new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }),
          );
          const link = document.createElement("a");
          link.href = url;
          link.download = `${organizationSlug}-ledger-${from}-to-${to}.csv`;
          link.click();
          URL.revokeObjectURL(url);
          return true;
        } catch (error) {
          toast.error(errorMessage(error));
          return false;
        }
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="From" htmlFor="exp-from">
          <Input
            id="exp-from"
            name="from"
            type="date"
            required
            defaultValue={`${today.slice(0, 4)}-01-01`}
          />
        </Field>
        <Field label="To" htmlFor="exp-to">
          <Input id="exp-to" name="to" type="date" required defaultValue={today} />
        </Field>
      </div>
    </FormDialog>
  );
}
