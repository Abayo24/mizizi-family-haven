import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CalendarPlus, ChartNoAxesCombined, CircleDollarSign, Plus, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createContributionObligation,
  createContributionPlan,
  generatePlanObligations,
  listContributionObligations,
  listContributionPlans,
  planFrequencies,
  setContributionPlanActive,
  waiveObligation,
} from "@/lib/api/contributions.functions";
import { listMembers } from "@/lib/api/members.functions";
import { formatDate, formatMoney, humanize, todayInNairobi } from "@/lib/format";
import {
  EmptyState,
  Field,
  formNumber,
  formOptional,
  formText,
  FormDialog,
  NativeSelect,
  PageHeading,
  ReasonDialog,
  Section,
  StatusBadge,
  TableWrap,
  Td,
  Th,
  useAction,
  useOrgQuery,
} from "../ui";
import { useWorkspace } from "../workspace-context";
import { RecordPaymentDialog } from "./finance";

type Plan = Awaited<ReturnType<typeof listContributionPlans>>[number];
type Obligation = Awaited<ReturnType<typeof listContributionObligations>>[number];

function endOfMonth() {
  const today = todayInNairobi();
  const [y, m] = today.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${today.slice(0, 7)}-${String(last).padStart(2, "0")}`;
}

function monthLabel() {
  return new Intl.DateTimeFormat("en-KE", {
    month: "long",
    year: "numeric",
    timeZone: "Africa/Nairobi",
  }).format(new Date());
}

export function ContributionsPage() {
  const { can } = useWorkspace();
  const plansFn = useServerFn(listContributionPlans);
  const obligationsFn = useServerFn(listContributionObligations);
  const plans = useOrgQuery(["plans"], (organizationId) => plansFn({ data: { organizationId } }));
  const obligations = useOrgQuery(["obligations"], (organizationId) =>
    obligationsFn({ data: { organizationId, status: "all" } }),
  );
  const [planDialog, setPlanDialog] = useState(false);
  const [generateFor, setGenerateFor] = useState<Plan | null>(null);
  const [singleOpen, setSingleOpen] = useState(false);
  const canManage = can("contributions.manage");

  const unpaid = obligations.filter((o) => o.status === "pending" || o.status === "partial");
  const outstanding = unpaid.reduce(
    (total, o) => total + Number(o.amount_due) - Number(o.amount_paid),
    0,
  );
  const overdue = unpaid.filter((o) => o.due_on < todayInNairobi());

  return (
    <>
      <PageHeading
        eyebrow="Contributions"
        title="Dues and contributions"
        description={`${formatMoney(outstanding)} outstanding across ${unpaid.length} item${unpaid.length === 1 ? "" : "s"} · ${overdue.length} overdue`}
      >
        {canManage ? (
          <>
            <Button variant="outline" onClick={() => setSingleOpen(true)}>
              <Plus aria-hidden="true" /> One-off charge
            </Button>
            <Button onClick={() => setPlanDialog(true)}>
              <Plus aria-hidden="true" /> New plan
            </Button>
          </>
        ) : null}
      </PageHeading>

      <Section
        title="Contribution plans"
        description="Recurring or one-time amounts each active member is expected to pay."
      >
        {plans.length ? (
          <ul className="divide-y divide-border">
            {plans.map((plan) => (
              <PlanRow
                key={plan.id}
                plan={plan}
                onGenerate={() => setGenerateFor(plan)}
                canManage={canManage}
              />
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={ChartNoAxesCombined}
            title="No plans yet"
            detail="Create a plan such as “Monthly contribution — KES 500”, then generate dues for all active members."
          >
            {canManage ? (
              <Button onClick={() => setPlanDialog(true)}>Create the first plan</Button>
            ) : null}
          </EmptyState>
        )}
      </Section>

      <ObligationsTable obligations={obligations} />

      {planDialog ? <PlanDialog onClose={() => setPlanDialog(false)} /> : null}
      {generateFor ? (
        <GenerateDialog plan={generateFor} onClose={() => setGenerateFor(null)} />
      ) : null}
      {singleOpen ? (
        <SingleObligationDialog plans={plans} onClose={() => setSingleOpen(false)} />
      ) : null}
    </>
  );
}

function PlanRow({
  plan,
  onGenerate,
  canManage,
}: {
  plan: Plan;
  onGenerate: () => void;
  canManage: boolean;
}) {
  const { organization } = useWorkspace();
  const toggleFn = useServerFn(setContributionPlanActive);
  const { run, pending } = useAction();
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div>
        <p className="flex items-center gap-2 text-sm font-medium">
          {plan.name} {plan.is_active ? null : <StatusBadge value="archived" label="Inactive" />}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {plan.category} · {humanize(plan.frequency)}
          {plan.due_day ? ` · due on day ${plan.due_day}` : ""}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <p className="mr-2 whitespace-nowrap text-sm font-semibold tabular-nums">
          {formatMoney(plan.amount)}
        </p>
        {canManage ? (
          <>
            {plan.is_active ? (
              <Button size="sm" onClick={onGenerate}>
                <CalendarPlus aria-hidden="true" /> Generate dues
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() =>
                void run(
                  () =>
                    toggleFn({
                      data: {
                        organizationId: organization.id,
                        planId: plan.id,
                        isActive: !plan.is_active,
                      },
                    }),
                  {
                    success: plan.is_active ? "Plan deactivated." : "Plan reactivated.",
                    invalidate: ["plans"],
                  },
                )
              }
            >
              {plan.is_active ? "Deactivate" : "Reactivate"}
            </Button>
          </>
        ) : null}
      </div>
    </li>
  );
}

function PlanDialog({ onClose }: { onClose: () => void }) {
  const { organization } = useWorkspace();
  const createFn = useServerFn(createContributionPlan);
  const { run } = useAction();
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="New contribution plan"
      submitLabel="Save plan"
      onSubmit={(form) =>
        run(
          () =>
            createFn({
              data: {
                organizationId: organization.id,
                name: formText(form, "name"),
                category: formText(form, "category") || "General",
                frequency: formText(form, "frequency") as (typeof planFrequencies)[number],
                amount: formNumber(form, "amount") ?? 0,
                ...(formNumber(form, "dueDay") ? { dueDay: formNumber(form, "dueDay") } : {}),
              },
            }),
          { success: "Plan saved.", invalidate: ["plans"] },
        )
      }
    >
      <Field label="Plan name" htmlFor="plan-name">
        <Input
          id="plan-name"
          name="name"
          required
          minLength={2}
          maxLength={120}
          placeholder="Monthly contribution"
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category" htmlFor="plan-category">
          <Input id="plan-category" name="category" maxLength={80} defaultValue="General" />
        </Field>
        <Field label="Frequency" htmlFor="plan-frequency">
          <NativeSelect id="plan-frequency" name="frequency" defaultValue="monthly">
            {planFrequencies.map((f) => (
              <option key={f} value={f}>
                {humanize(f)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Amount per member (KES)" htmlFor="plan-amount">
          <Input
            id="plan-amount"
            name="amount"
            type="number"
            min="0"
            step="0.01"
            required
            inputMode="decimal"
          />
        </Field>
        <Field label="Usual due day (optional)" htmlFor="plan-day">
          <Input id="plan-day" name="dueDay" type="number" min="1" max="31" />
        </Field>
      </div>
    </FormDialog>
  );
}

function GenerateDialog({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const generateFn = useServerFn(generatePlanObligations);
  const { run } = useAction();
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Generate dues: ${plan.name}`}
      description={`Creates a ${formatMoney(plan.amount)} charge for every active member. Members who already have this plan for the same due date are skipped, so running it twice is safe.`}
      submitLabel="Generate"
      onSubmit={(form) =>
        run(
          async () => {
            const result = await generateFn({
              data: {
                planId: plan.id,
                dueOn: formText(form, "dueOn"),
                description: formText(form, "description"),
              },
            });
            const { toast } = await import("sonner");
            toast.success(
              result.created
                ? `Created ${result.created} charge${result.created === 1 ? "" : "s"}.`
                : "Everyone already has this charge.",
            );
          },
          { invalidate: ["obligations", "my-account"] },
        )
      }
    >
      <Field label="Description members will see" htmlFor="gen-desc">
        <Input
          id="gen-desc"
          name="description"
          required
          minLength={2}
          maxLength={180}
          defaultValue={`${plan.name} — ${monthLabel()}`}
        />
      </Field>
      <Field label="Due date" htmlFor="gen-due">
        <Input id="gen-due" name="dueOn" type="date" required defaultValue={endOfMonth()} />
      </Field>
    </FormDialog>
  );
}

function SingleObligationDialog({ plans, onClose }: { plans: Plan[]; onClose: () => void }) {
  const { organization } = useWorkspace();
  const membersFn = useServerFn(listMembers);
  const createFn = useServerFn(createContributionObligation);
  const members = useOrgQuery(["members"], (organizationId) =>
    membersFn({ data: { organizationId } }),
  );
  const { run } = useAction();
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="One-off charge for a member"
      description="For example a registration fee or a special levy for one member."
      submitLabel="Save charge"
      onSubmit={(form) =>
        run(
          () =>
            createFn({
              data: {
                organizationId: organization.id,
                memberId: formText(form, "memberId"),
                description: formText(form, "description"),
                dueOn: formText(form, "dueOn"),
                amountDue: formNumber(form, "amount") ?? 0,
                ...(formOptional(form, "planId") ? { planId: formOptional(form, "planId") } : {}),
              },
            }),
          { success: "Charge recorded.", invalidate: ["obligations"] },
        )
      }
    >
      <Field label="Member" htmlFor="ob-member">
        <NativeSelect id="ob-member" name="memberId" required defaultValue="">
          <option value="" disabled>
            Choose a member
          </option>
          {members
            .filter((m) => m.status === "active" || m.status === "pending")
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.full_name} · {m.membership_number}
              </option>
            ))}
        </NativeSelect>
      </Field>
      <Field label="Linked plan (optional)" htmlFor="ob-plan">
        <NativeSelect id="ob-plan" name="planId" defaultValue="">
          <option value="">None</option>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Description" htmlFor="ob-desc">
        <Input
          id="ob-desc"
          name="description"
          required
          minLength={2}
          maxLength={180}
          placeholder="Registration fee"
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount (KES)" htmlFor="ob-amount">
          <Input id="ob-amount" name="amount" type="number" min="0" step="0.01" required />
        </Field>
        <Field label="Due date" htmlFor="ob-due">
          <Input id="ob-due" name="dueOn" type="date" required defaultValue={endOfMonth()} />
        </Field>
      </div>
    </FormDialog>
  );
}

function ObligationsTable({ obligations }: { obligations: Obligation[] }) {
  const { can } = useWorkspace();
  const waiveFn = useServerFn(waiveObligation);
  const { run } = useAction();
  const [filter, setFilter] = useState("unpaid");
  const [query, setQuery] = useState("");
  const [waiving, setWaiving] = useState<Obligation | null>(null);
  const [paying, setPaying] = useState<Obligation | null>(null);
  const today = todayInNairobi();

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return obligations.filter((o) => {
      const isUnpaid = o.status === "pending" || o.status === "partial";
      if (filter === "unpaid" && !isUnpaid) return false;
      if (filter === "overdue" && !(isUnpaid && o.due_on < today)) return false;
      if (filter === "paid" && o.status !== "paid") return false;
      if (filter === "waived" && o.status !== "waived") return false;
      if (!needle) return true;
      return `${o.members?.full_name ?? ""} ${o.members?.membership_number ?? ""} ${o.description}`
        .toLowerCase()
        .includes(needle);
    });
  }, [obligations, filter, query, today]);

  return (
    <Section
      title="Member dues"
      className="mt-4"
      description="Balances update automatically when the treasurer verifies a payment."
    >
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <div className="relative max-w-md flex-1">
          <Search
            className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label="Search dues"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-9"
            placeholder="Search member or description"
          />
        </div>
        <NativeSelect
          aria-label="Filter dues"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="sm:w-44"
        >
          <option value="unpaid">Unpaid</option>
          <option value="overdue">Overdue</option>
          <option value="paid">Paid</option>
          <option value="waived">Waived</option>
          <option value="all">All</option>
        </NativeSelect>
      </div>
      {rows.length ? (
        <TableWrap minWidth={820}>
          <thead>
            <tr>
              <Th>Member</Th>
              <Th>Description</Th>
              <Th>Due</Th>
              <Th>Amount</Th>
              <Th>Paid</Th>
              <Th>Status</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => {
              const isUnpaid = o.status === "pending" || o.status === "partial";
              return (
                <tr key={o.id}>
                  <Td>
                    <p className="font-medium">{o.members?.full_name ?? "Member"}</p>
                    <p className="text-xs text-muted-foreground">{o.members?.membership_number}</p>
                  </Td>
                  <Td>{o.description}</Td>
                  <Td className="whitespace-nowrap text-muted-foreground">
                    {formatDate(o.due_on)}
                  </Td>
                  <Td className="tabular-nums">{formatMoney(o.amount_due)}</Td>
                  <Td className="tabular-nums">{formatMoney(o.amount_paid)}</Td>
                  <Td>
                    <StatusBadge value={isUnpaid && o.due_on < today ? "overdue" : o.status} />
                  </Td>
                  <Td className="text-right">
                    {isUnpaid ? (
                      <div className="flex justify-end gap-1">
                        {can("payments.record") ? (
                          <Button size="sm" variant="outline" onClick={() => setPaying(o)}>
                            Record payment
                          </Button>
                        ) : null}
                        {can("contributions.manage") ? (
                          <Button size="sm" variant="ghost" onClick={() => setWaiving(o)}>
                            Waive
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      ) : (
        <EmptyState
          icon={CircleDollarSign}
          title="Nothing to show"
          detail="No dues match this filter."
        />
      )}
      <ReasonDialog
        open={waiving !== null}
        onOpenChange={(open) => !open && setWaiving(null)}
        title="Waive this contribution?"
        description={
          waiving
            ? `${waiving.members?.full_name ?? "The member"} will no longer owe “${waiving.description}”. This is recorded in the activity log.`
            : ""
        }
        confirmLabel="Waive"
        onConfirm={(reason) =>
          waiving
            ? run(() => waiveFn({ data: { obligationId: waiving.id, reason } }), {
                success: "Contribution waived.",
                invalidate: ["obligations"],
              })
            : Promise.resolve(false)
        }
      />
      {paying ? (
        <RecordPaymentDialog
          onClose={() => setPaying(null)}
          preset={{
            memberId: paying.member_id,
            obligationId: paying.id,
            amount: Number(paying.amount_due) - Number(paying.amount_paid),
            label: `${paying.members?.full_name ?? ""} — ${paying.description}`,
          }}
        />
      ) : null}
    </Section>
  );
}
