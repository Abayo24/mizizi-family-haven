import { useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  Bell,
  CalendarDays,
  Check,
  CircleAlert,
  CircleDollarSign,
  Clock3,
  FileText,
  HandHeart,
  Plus,
  Search,
  ShieldCheck,
  UsersRound,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  createContributionObligation,
  createContributionPlan,
  createEvent,
  createMember,
  createTask,
  getOrganizationSummary,
  listAuditActivity,
  listContributionObligations,
  listContributionPlans,
  listDocuments,
  listEvents,
  listMembers,
  listNotifications,
  listOrganizationRoles,
  listPayments,
  listTasks,
  listWelfareQueue,
  markNotificationRead,
  reviewWelfareApplication,
  updateMemberStatus,
  updateTaskStatus,
} from "@/lib/workspace.functions";
import { useWorkspace } from "@/components/workspace/workspace-shell";

const money = new Intl.NumberFormat("en-KE", { style: "currency", currency: "KES", maximumFractionDigits: 0 });
const dateFormat = new Intl.DateTimeFormat("en-KE", { day: "numeric", month: "short", year: "numeric" });
const dateTimeFormat = new Intl.DateTimeFormat("en-KE", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function formatDate(value: string | null | undefined, withTime = false) {
  if (!value) return "Not scheduled";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : (withTime ? dateTimeFormat : dateFormat).format(date);
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function fieldText(record: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return "";
}

function fieldNumber(record: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  }
  return 0;
}

function PageHeading({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{eyebrow}</p>
        <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
      </div>
      {children ? <div className="flex shrink-0 flex-wrap gap-2">{children}</div> : null}
    </div>
  );
}

function Section({ title, description, children, className = "" }: { title: string; description?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-md border border-border bg-card p-4 shadow-sm sm:p-5 ${className}`}>
      <div className="mb-4">
        <h2 className="text-base font-semibold">{title}</h2>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

function EmptyState({ icon: Icon, title, detail }: { icon: typeof UsersRound; title: string; detail: string }) {
  return <div className="flex min-h-36 flex-col items-center justify-center px-4 py-7 text-center"><span className="flex size-10 items-center justify-center rounded-md bg-muted text-muted-foreground"><Icon className="size-5" aria-hidden="true" /></span><p className="mt-3 text-sm font-medium">{title}</p><p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">{detail}</p></div>;
}

function StateLabel({ value }: { value: string }) {
  const normalized = value.toLowerCase().replaceAll("_", " ");
  return <span className="inline-flex rounded-sm bg-muted px-2 py-1 text-xs capitalize text-muted-foreground">{normalized || "unknown"}</span>;
}

function OrganizationLink({ to, children }: { to: string; children: ReactNode }) {
  return <a href={to} className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">{children}<ArrowUpRight className="size-3.5" aria-hidden="true" /></a>;
}

export function DashboardPage() {
  const { organization, profile } = useWorkspace();
  const summaryFn = useServerFn(getOrganizationSummary);
  const eventsFn = useServerFn(listEvents);
  const tasksFn = useServerFn(listTasks);
  const activityFn = useServerFn(listAuditActivity);
  const { data: summary } = useSuspenseQuery({ queryKey: ["org", organization.id, "summary"], queryFn: () => summaryFn({ data: { organizationId: organization.id } }) });
  const { data: events } = useSuspenseQuery({ queryKey: ["org", organization.id, "events"], queryFn: () => eventsFn({ data: { organizationId: organization.id } }) });
  const { data: tasks } = useSuspenseQuery({ queryKey: ["org", organization.id, "tasks"], queryFn: () => tasksFn({ data: { organizationId: organization.id } }) });
  const { data: activity } = useSuspenseQuery({ queryKey: ["org", organization.id, "activity"], queryFn: () => activityFn({ data: { organizationId: organization.id } }) });
  const firstName = profile?.display_name?.trim().split(/\s+/)[0] || "there";
  const metrics = [
    { label: "Active members", value: summary.activeMembers ?? 0, note: `${summary.pendingMembers ?? 0} pending review`, icon: UsersRound, panel: "bg-panel-pink" },
    { label: "Received this month", value: money.format(summary.receivedThisMonthKes ?? 0), note: "Saved payment records", icon: CircleDollarSign, panel: "bg-panel-yellow" },
    { label: "Open welfare cases", value: summary.openWelfareCases ?? 0, note: "Human review required", icon: HandHeart, panel: "bg-panel-green" },
    { label: "Upcoming events", value: summary.upcomingEvents ?? 0, note: `${summary.openTasks ?? 0} open leadership tasks`, icon: CalendarDays, panel: "bg-panel-blue" },
  ];

  return (
    <>
      <PageHeading eyebrow="Leadership overview" title={`Welcome back, ${firstName}`} description={`A clear view of ${organization.name} membership, contribution activity, welfare, and upcoming family commitments.`}>
        <Button asChild variant="outline"><Link to="/members"><Plus aria-hidden="true" /> Add a member</Link></Button>
      </PageHeading>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(({ label, value, note, icon: Icon, panel }) => <article key={label} className={`min-h-36 rounded-md border border-border p-4 ${panel}`}><div className="flex items-center justify-between gap-2"><p className="text-sm font-medium">{label}</p><Icon className="size-4 shrink-0 text-foreground/65" aria-hidden="true" /></div><p className="mt-5 text-2xl font-semibold">{value}</p><p className="mt-1 text-xs text-foreground/65">{note}</p></article>)}
      </div>
      <div className="mt-5 grid gap-4 xl:grid-cols-[1.25fr_0.75fr]">
        <Section title="Family pulse" description="Current totals from your family workspace records.">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="border-l-2 border-primary pl-3"><p className="text-xs text-muted-foreground">Outstanding contributions</p><p className="mt-2 text-xl font-semibold">{money.format(summary.outstandingContributions ?? 0)}</p></div>
            <div className="border-l-2 border-panel-green pl-3"><p className="text-xs text-muted-foreground">Members awaiting review</p><p className="mt-2 text-xl font-semibold">{summary.pendingMembers ?? 0}</p></div>
            <div className="border-l-2 border-panel-pink pl-3"><p className="text-xs text-muted-foreground">Leadership tasks open</p><p className="mt-2 text-xl font-semibold">{summary.openTasks ?? 0}</p></div>
          </div>
          <div className="mt-5 flex flex-wrap gap-4 border-t border-border pt-4"><OrganizationLink to="/contributions">Review contributions</OrganizationLink><OrganizationLink to="/welfare">Open welfare queue</OrganizationLink></div>
        </Section>
        <Section title="Upcoming family dates" description="The next scheduled events on the family calendar.">
          {events.length ? <ul className="divide-y divide-border">{events.slice(0, 4).map((event) => <li key={event.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0"><span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-panel-blue"><CalendarDays className="size-4" aria-hidden="true" /></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{event.title}</p><p className="mt-1 text-xs text-muted-foreground">{formatDate(event.starts_at, true)}{event.location ? ` · ${event.location}` : ""}</p></div><StateLabel value={event.status} /></li>)}</ul> : <EmptyState icon={CalendarDays} title="No events scheduled" detail="Create a family meeting or event to start the shared calendar." />}
        </Section>
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Section title="Leadership tasks" description="The work currently assigned to the family team.">
          {tasks.length ? <ul className="divide-y divide-border">{tasks.slice(0, 5).map((task) => <li key={task.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"><div className="min-w-0"><p className="text-sm font-medium">{task.title}</p><p className="mt-1 text-xs text-muted-foreground">Due {formatDate(task.due_on)} · {task.priority} priority</p></div><StateLabel value={task.status} /></li>)}</ul> : <EmptyState icon={CheckSquareIcon} title="No leadership tasks" detail="Create a task to keep family responsibilities visible." />}
        </Section>
        <Section title="Recent activity" description="Latest auditable activity recorded in this workspace.">
          {activity.length ? <ul className="divide-y divide-border">{activity.slice(0, 5).map((item) => <li key={item.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"><div className="min-w-0"><p className="text-sm font-medium">{item.action.replaceAll("_", " ")}</p><p className="mt-1 text-xs text-muted-foreground">{item.entity_type} · {formatDate(item.created_at, true)}</p></div><StateLabel value={item.entity_type} /></li>)}</ul> : <EmptyState icon={ShieldCheck} title="No activity recorded yet" detail="Sensitive actions will appear here after they are recorded." />}
        </Section>
      </div>
    </>
  );
}

const CheckSquareIcon = Check;

export function MembersPage() {
  const { organization } = useWorkspace();
  const queryClient = useQueryClient();
  const membersFn = useServerFn(listMembers);
  const addMemberFn = useServerFn(createMember);
  const updateStatusFn = useServerFn(updateMemberStatus);
  const { data: members } = useSuspenseQuery({ queryKey: ["org", organization.id, "members"], queryFn: () => membersFn({ data: { organizationId: organization.id } }) });
  const [query, setQuery] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [branch, setBranch] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const visibleMembers = members.filter((member) => `${member.full_name} ${member.membership_number} ${member.email ?? ""} ${member.family_branch ?? ""}`.toLowerCase().includes(query.toLowerCase()));

  const submitMember = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice("");
    setError("");
    try {
      await addMemberFn({ data: { organizationId: organization.id, fullName: name, ...(email ? { email } : {}), ...(phone ? { phone } : {}), ...(branch ? { familyBranch: branch } : {}) } });
      await queryClient.invalidateQueries({ queryKey: ["org", organization.id, "members"] });
      setName(""); setEmail(""); setPhone(""); setBranch(""); setShowForm(false);
      setNotice("Member added for approval.");
    } catch {
      setError("The member could not be added. Check the details and try again.");
    }
  };

  const changeStatus = async (memberId: string, status: "active" | "suspended" | "archived") => {
    setError(""); setNotice("");
    try {
      await updateStatusFn({ data: { organizationId: organization.id, memberId, status } });
      await queryClient.invalidateQueries({ queryKey: ["org", organization.id, "members"] });
      setNotice("Member status updated.");
    } catch {
      setError("The member status could not be changed.");
    }
  };

  return (
    <>
      <PageHeading eyebrow="Membership" title="Family members" description="Keep member details and approval status current for this family association.">
        <Button type="button" onClick={() => setShowForm((value) => !value)}><Plus aria-hidden="true" /> {showForm ? "Close form" : "Add member"}</Button>
      </PageHeading>
      {showForm ? <Section title="Add a family member" description="New entries are saved as pending until an authorized leader reviews them." className="mb-4">
        <form onSubmit={submitMember} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-2"><Label htmlFor="member-name">Full name</Label><Input id="member-name" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={160} /></div>
          <div className="space-y-2"><Label htmlFor="member-email">Email</Label><Input id="member-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={255} /></div>
          <div className="space-y-2"><Label htmlFor="member-phone">Phone</Label><Input id="member-phone" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={40} /></div>
          <div className="space-y-2"><Label htmlFor="member-branch">Family branch</Label><Input id="member-branch" value={branch} onChange={(event) => setBranch(event.target.value)} maxLength={120} /></div>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2 xl:col-span-4"><Button type="submit"><Check aria-hidden="true" /> Save pending member</Button>{error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}</div>
        </form>
      </Section> : null}
      {notice ? <p role="status" className="mb-4 text-sm text-muted-foreground">{notice}</p> : null}
      {error && !showForm ? <p role="alert" className="mb-4 text-sm text-destructive">{error}</p> : null}
      <Section title={`${members.length} member${members.length === 1 ? "" : "s"}`} description="Search by name, membership number, email, or family branch.">
        <div className="relative mb-4 max-w-md"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input aria-label="Search family members" value={query} onChange={(event) => setQuery(event.target.value)} className="pl-9" placeholder="Search members" /></div>
        {visibleMembers.length ? <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="border-b border-border text-xs text-muted-foreground"><tr><th className="pb-3 pr-4 font-medium">Member</th><th className="pb-3 pr-4 font-medium">Number</th><th className="pb-3 pr-4 font-medium">Branch</th><th className="pb-3 pr-4 font-medium">Joined</th><th className="pb-3 pr-4 font-medium">Status</th><th className="pb-3 font-medium">Action</th></tr></thead><tbody className="divide-y divide-border">{visibleMembers.map((member) => <tr key={member.id}><td className="py-3 pr-4"><p className="font-medium">{member.full_name}</p><p className="mt-1 text-xs text-muted-foreground">{member.email || member.phone || "No contact details"}</p></td><td className="py-3 pr-4 text-muted-foreground">{member.membership_number}</td><td className="py-3 pr-4 text-muted-foreground">{member.family_branch || "—"}</td><td className="py-3 pr-4 text-muted-foreground">{formatDate(member.joined_on)}</td><td className="py-3 pr-4"><StateLabel value={member.status} /></td><td className="py-3">{member.status === "pending" ? <Button type="button" size="sm" onClick={() => void changeStatus(member.id, "active")}>Approve</Button> : member.status === "active" ? <Button type="button" size="sm" variant="outline" onClick={() => void changeStatus(member.id, "suspended")}>Suspend</Button> : member.status === "suspended" ? <Button type="button" size="sm" variant="outline" onClick={() => void changeStatus(member.id, "active")}>Reactivate</Button> : <span className="text-xs text-muted-foreground">Archived</span>}</td></tr>)}</tbody></table></div> : <EmptyState icon={UsersRound} title={members.length ? "No matching members" : "No members added yet"} detail={members.length ? "Try a different search term." : "Add a member to begin building your family directory."} />}
      </Section>
    </>
  );
}

export function ContributionsPage() {
  const { organization } = useWorkspace();
  const queryClient = useQueryClient();
  const plansFn = useServerFn(listContributionPlans);
  const obligationsFn = useServerFn(listContributionObligations);
  const membersFn = useServerFn(listMembers);
  const createPlanFn = useServerFn(createContributionPlan);
  const createObligationFn = useServerFn(createContributionObligation);
  const { data: plans } = useSuspenseQuery({ queryKey: ["org", organization.id, "plans"], queryFn: () => plansFn({ data: { organizationId: organization.id } }) });
  const { data: obligations } = useSuspenseQuery({ queryKey: ["org", organization.id, "obligations"], queryFn: () => obligationsFn({ data: { organizationId: organization.id } }) });
  const { data: members } = useSuspenseQuery({ queryKey: ["org", organization.id, "members"], queryFn: () => membersFn({ data: { organizationId: organization.id } }) });
  const [planName, setPlanName] = useState("");
  const [category, setCategory] = useState("Family contribution");
  const [frequency, setFrequency] = useState("monthly");
  const [amount, setAmount] = useState("");
  const [memberId, setMemberId] = useState("");
  const [planId, setPlanId] = useState("none");
  const [description, setDescription] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [obligationAmount, setObligationAmount] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const obligationRows = Array.isArray(obligations) ? obligations.map(asRecord) : [];

  const savePlan = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setNotice(""); setError("");
    try {
      await createPlanFn({ data: { organizationId: organization.id, name: planName, category, frequency: frequency as "monthly" | "quarterly" | "annual" | "one_time" | "special", amount: Number(amount) } });
      await queryClient.invalidateQueries({ queryKey: ["org", organization.id, "plans"] });
      setPlanName(""); setAmount(""); setNotice("Contribution plan saved.");
    } catch {
      setError("The contribution plan could not be saved.");
    }
  };

  const assignObligation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setNotice(""); setError("");
    try {
      await createObligationFn({ data: { organizationId: organization.id, memberId, ...(planId !== "none" ? { planId } : {}), description, dueOn, amountDue: Number(obligationAmount) } });
      await queryClient.invalidateQueries({ queryKey: ["org", organization.id, "obligations"] });
      setMemberId(""); setPlanId("none"); setDescription(""); setDueOn(""); setObligationAmount(""); setNotice("Contribution obligation recorded.");
    } catch {
      setError("The contribution obligation could not be recorded.");
    }
  };

  return (
    <>
      <PageHeading eyebrow="Contributions" title="Contribution oversight" description="Set contribution plans, assign member obligations, and review balances from saved family records." />
      {notice ? <p role="status" className="mb-4 text-sm text-muted-foreground">{notice}</p> : null}{error ? <p role="alert" className="mb-4 text-sm text-destructive">{error}</p> : null}
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Contribution plans" description="Create the family’s recurring or one-time contribution rules.">
          <form onSubmit={savePlan} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="plan-name">Plan name</Label><Input id="plan-name" value={planName} onChange={(event) => setPlanName(event.target.value)} required minLength={2} maxLength={120} /></div>
            <div className="space-y-2"><Label htmlFor="plan-category">Category</Label><Input id="plan-category" value={category} onChange={(event) => setCategory(event.target.value)} required maxLength={80} /></div>
            <div className="space-y-2"><Label>Frequency</Label><Select value={frequency} onValueChange={setFrequency}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="monthly">Monthly</SelectItem><SelectItem value="quarterly">Quarterly</SelectItem><SelectItem value="annual">Annual</SelectItem><SelectItem value="one_time">One time</SelectItem><SelectItem value="special">Special</SelectItem></SelectContent></Select></div>
            <div className="space-y-2"><Label htmlFor="plan-amount">Amount (KES)</Label><Input id="plan-amount" type="number" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required /></div>
            <div className="sm:col-span-2"><Button type="submit"><Plus aria-hidden="true" /> Save plan</Button></div>
          </form>
          <div className="mt-5 border-t border-border pt-4">
            {plans.length ? <ul className="divide-y divide-border">{plans.map((plan) => <li key={plan.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"><div><p className="text-sm font-medium">{plan.name}</p><p className="mt-1 text-xs capitalize text-muted-foreground">{plan.category} · {plan.frequency.replaceAll("_", " ")}</p></div><p className="whitespace-nowrap text-sm font-semibold">{money.format(plan.amount)}</p></li>)}</ul> : <EmptyState icon={CircleDollarSign} title="No plans yet" detail="Create a plan before assigning family contribution obligations." />}
          </div>
        </Section>
        <Section title="Assign an obligation" description="Record what a member is expected to contribute and when it is due.">
          {members.length ? <form onSubmit={assignObligation} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2"><Label>Member</Label><Select value={memberId} onValueChange={setMemberId} required><SelectTrigger><SelectValue placeholder="Choose a member" /></SelectTrigger><SelectContent>{members.map((member) => <SelectItem key={member.id} value={member.id}>{member.full_name} · {member.membership_number}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2 sm:col-span-2"><Label>Linked plan</Label><Select value={planId} onValueChange={setPlanId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No linked plan</SelectItem>{plans.map((plan) => <SelectItem key={plan.id} value={plan.id}>{plan.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2 sm:col-span-2"><Label htmlFor="obligation-description">Description</Label><Input id="obligation-description" value={description} onChange={(event) => setDescription(event.target.value)} required minLength={2} maxLength={180} placeholder="e.g. June family contribution" /></div>
            <div className="space-y-2"><Label htmlFor="obligation-due">Due date</Label><Input id="obligation-due" type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} required /></div>
            <div className="space-y-2"><Label htmlFor="obligation-amount">Amount (KES)</Label><Input id="obligation-amount" type="number" min="0" step="0.01" value={obligationAmount} onChange={(event) => setObligationAmount(event.target.value)} required /></div>
            <div className="sm:col-span-2"><Button type="submit"><Plus aria-hidden="true" /> Record obligation</Button></div>
          </form> : <EmptyState icon={UsersRound} title="Add members first" detail="Contribution obligations are assigned to a saved member record." />}
        </Section>
      </div>
      <Section title="Contribution obligations" description="Amounts due and payments received from the family records." className="mt-4">
        {obligationRows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead className="border-b border-border text-xs text-muted-foreground"><tr><th className="pb-3 pr-4 font-medium">Member</th><th className="pb-3 pr-4 font-medium">Description</th><th className="pb-3 pr-4 font-medium">Due</th><th className="pb-3 pr-4 font-medium">Due amount</th><th className="pb-3 pr-4 font-medium">Paid</th><th className="pb-3 font-medium">Status</th></tr></thead><tbody className="divide-y divide-border">{obligationRows.map((row, index) => <tr key={fieldText(row, "id") || `${fieldText(row, "description")}-${index}`}><td className="py-3 pr-4 font-medium">{fieldText(row, "member_name", "full_name") || "Member"}</td><td className="py-3 pr-4">{fieldText(row, "description") || "Contribution"}</td><td className="py-3 pr-4 text-muted-foreground">{formatDate(fieldText(row, "due_on", "dueOn"))}</td><td className="py-3 pr-4">{money.format(fieldNumber(row, "amount_due", "amountDue"))}</td><td className="py-3 pr-4">{money.format(fieldNumber(row, "amount_paid", "amountPaid"))}</td><td className="py-3"><StateLabel value={fieldText(row, "status") || "open"} /></td></tr>)}</tbody></table></div> : <EmptyState icon={CircleDollarSign} title="No obligations recorded" detail="Create a plan and assign an obligation to start tracking contribution balances." />}
      </Section>
    </>
  );
}

export function WelfarePage() {
  const { organization } = useWorkspace();
  const queryClient = useQueryClient();
  const welfareFn = useServerFn(listWelfareQueue);
  const { data: applications } = useSuspenseQuery({ queryKey: ["org", organization.id, "welfare"], queryFn: () => welfareFn({ data: { organizationId: organization.id } }) });
  const rows = Array.isArray(applications) ? applications.map(asRecord) : [];
  return (
    <>
      <PageHeading eyebrow="Welfare" title="Welfare review" description="Review assistance requests with a recorded decision and reason. Every decision is made by an authorized person." />
      <div className="mb-4 flex items-start gap-3 rounded-md border border-panel-yellow bg-panel-yellow p-4 text-sm"><CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><p>Approval records a human decision only. It does not issue or verify a payment.</p></div>
      <Section title={`${rows.length} request${rows.length === 1 ? "" : "s"} in the review queue`} description="Sensitive case details are shown only when the server authorizes access to this family workspace.">
        {rows.length ? <div className="space-y-3">{rows.map((row, index) => <WelfareCase key={fieldText(row, "id", "application_id") || `case-${index}`} row={row} organizationId={organization.id} onSaved={() => queryClient.invalidateQueries({ queryKey: ["org", organization.id, "welfare"] })} />)}</div> : <EmptyState icon={HandHeart} title="No welfare requests in the queue" detail="New requests will appear here when the family records them." />}
      </Section>
    </>
  );
}

function WelfareCase({ row, organizationId, onSaved }: { row: Record<string, unknown>; organizationId: string; onSaved: () => Promise<unknown> }) {
  const reviewFn = useServerFn(reviewWelfareApplication);
  const [decision, setDecision] = useState("approved");
  const [reason, setReason] = useState("");
  const [approvedAmount, setApprovedAmount] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const id = fieldText(row, "id", "application_id");
  const submitReview = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(""); setNotice("");
    if (!id) { setError("This request has no review identifier."); return; }
    try {
      await reviewFn({ data: { organizationId, applicationId: id, decision: decision as "approved" | "rejected" | "request_info", reason, ...(decision === "approved" ? { approvedAmount: Number(approvedAmount) } : {}) } });
      await onSaved();
      setNotice("Decision recorded."); setReason(""); setApprovedAmount("");
    } catch {
      setError("The decision could not be recorded. Confirm your role and try again.");
    }
  };

  return (
    <article className="rounded-md border border-border p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{fieldText(row, "applicant_name", "member_name", "full_name") || "Welfare request"}</h3><StateLabel value={fieldText(row, "status") || "pending review"} /></div>
          <p className="mt-1 text-sm text-muted-foreground">{fieldText(row, "category", "welfare_type", "application_type") || "Assistance request"}{fieldText(row, "priority") ? ` · ${fieldText(row, "priority")} priority` : ""}</p>
          <p className="mt-2 max-w-3xl whitespace-pre-wrap text-sm leading-6">{fieldText(row, "description", "reason", "details") || "No summary provided."}</p>
          <p className="mt-2 text-xs text-muted-foreground">Submitted {formatDate(fieldText(row, "created_at", "submitted_at"), true)} · Requested {money.format(fieldNumber(row, "requested_amount", "amount_requested"))}</p>
        </div>
        <div className="text-xs text-muted-foreground">{fieldText(row, "reference_number", "reference")}</div>
      </div>
      <form onSubmit={submitReview} className="mt-4 grid gap-3 border-t border-border pt-4 md:grid-cols-[1fr_1.5fr_1fr_auto] md:items-end">
        <div className="space-y-2"><Label>Decision</Label><Select value={decision} onValueChange={setDecision}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="approved">Approve</SelectItem><SelectItem value="rejected">Reject</SelectItem><SelectItem value="request_info">Request more information</SelectItem></SelectContent></Select></div>
        {decision === "approved" ? <div className="space-y-2"><Label htmlFor={`approved-${id || "case"}`}>Approved amount (KES)</Label><Input id={`approved-${id || "case"}`} type="number" min="0.01" step="0.01" value={approvedAmount} onChange={(event) => setApprovedAmount(event.target.value)} required /></div> : <div className="space-y-2"><Label htmlFor={`reason-${id || "case"}`}>Reason</Label><Input id={`reason-${id || "case"}`} value={reason} onChange={(event) => setReason(event.target.value)} required minLength={3} maxLength={2000} />{null}</div>}
        {decision === "approved" ? <div className="space-y-2"><Label htmlFor={`approval-reason-${id || "case"}`}>Reason</Label><Input id={`approval-reason-${id || "case"}`} value={reason} onChange={(event) => setReason(event.target.value)} required minLength={3} maxLength={2000} /></div> : <div className="hidden md:block" />}
        <Button type="submit"><ShieldCheck aria-hidden="true" /> Record decision</Button>
      </form>
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}{notice ? <p role="status" className="mt-3 text-sm text-muted-foreground">{notice}</p> : null}
    </article>
  );
}

export function EventsPage() {
  const { organization } = useWorkspace();
  const queryClient = useQueryClient();
  const eventsFn = useServerFn(listEvents);
  const createEventFn = useServerFn(createEvent);
  const { data: events } = useSuspenseQuery({ queryKey: ["org", organization.id, "events"], queryFn: () => eventsFn({ data: { organizationId: organization.id } }) });
  const [title, setTitle] = useState("");
  const [type, setType] = useState("family_event");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [location, setLocation] = useState("");
  const [details, setDetails] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const saveEvent = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setNotice(""); setError("");
    try {
      await createEventFn({ data: { organizationId: organization.id, title, eventType: type as "meeting" | "family_event" | "fundraiser" | "other", startsAt: new Date(startsAt).toISOString(), ...(endsAt ? { endsAt: new Date(endsAt).toISOString() } : {}), ...(location ? { location } : {}), ...(details ? { details } : {}) } });
      await queryClient.invalidateQueries({ queryKey: ["org", organization.id, "events"] });
      setTitle(""); setStartsAt(""); setEndsAt(""); setLocation(""); setDetails(""); setNotice("Family event saved.");
    } catch {
      setError("The event could not be saved. Check the dates and try again.");
    }
  };

  return (
    <>
      <PageHeading eyebrow="Family life" title="Events and meetings" description="Plan the next family gathering and keep its time, place, and details together." />
      {notice ? <p role="status" className="mb-4 text-sm text-muted-foreground">{notice}</p> : null}{error ? <p role="alert" className="mb-4 text-sm text-destructive">{error}</p> : null}
      <div className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]">
        <Section title="Schedule a family date">
          <form onSubmit={saveEvent} className="space-y-4">
            <div className="space-y-2"><Label htmlFor="event-title">Title</Label><Input id="event-title" value={title} onChange={(event) => setTitle(event.target.value)} minLength={3} maxLength={160} required /></div>
            <div className="space-y-2"><Label>Type</Label><Select value={type} onValueChange={setType}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="meeting">Meeting</SelectItem><SelectItem value="family_event">Family event</SelectItem><SelectItem value="fundraiser">Fundraiser</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent></Select></div>
            <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="event-start">Starts</Label><Input id="event-start" type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} required /></div><div className="space-y-2"><Label htmlFor="event-end">Ends (optional)</Label><Input id="event-end" type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} /></div></div>
            <div className="space-y-2"><Label htmlFor="event-location">Location</Label><Input id="event-location" value={location} onChange={(event) => setLocation(event.target.value)} maxLength={240} /></div>
            <div className="space-y-2"><Label htmlFor="event-details">Details</Label><Textarea id="event-details" value={details} onChange={(event) => setDetails(event.target.value)} maxLength={3000} rows={3} /></div>
            <Button type="submit"><Plus aria-hidden="true" /> Save event</Button>
          </form>
        </Section>
        <Section title="Family calendar" description={`${events.length} scheduled event${events.length === 1 ? "" : "s"}`}>
          {events.length ? <ol className="divide-y divide-border">{events.map((event) => <li key={event.id} className="flex gap-4 py-4 first:pt-0 last:pb-0"><div className="flex w-14 shrink-0 flex-col items-center justify-center rounded-md bg-panel-blue px-2 py-3 text-center"><span className="text-xs font-medium uppercase text-muted-foreground">{new Date(event.starts_at).toLocaleDateString("en-KE", { month: "short" })}</span><span className="mt-1 text-xl font-semibold">{new Date(event.starts_at).toLocaleDateString("en-KE", { day: "numeric" })}</span></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="font-medium">{event.title}</h3><StateLabel value={event.event_type} /></div><p className="mt-1 text-sm text-muted-foreground">{formatDate(event.starts_at, true)}{event.location ? ` · ${event.location}` : ""}</p>{event.details ? <p className="mt-2 text-sm leading-5 text-muted-foreground">{event.details}</p> : null}</div></li>)}</ol> : <EmptyState icon={CalendarDays} title="The family calendar is clear" detail="Schedule a meeting, celebration, or fundraiser to share the next date." />}
        </Section>
      </div>
    </>
  );
}

export function TasksPage() {
  const { organization } = useWorkspace();
  const queryClient = useQueryClient();
  const tasksFn = useServerFn(listTasks);
  const createTaskFn = useServerFn(createTask);
  const updateStatusFn = useServerFn(updateTaskStatus);
  const { data: tasks } = useSuspenseQuery({ queryKey: ["org", organization.id, "tasks"], queryFn: () => tasksFn({ data: { organizationId: organization.id } }) });
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [priority, setPriority] = useState("normal");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const addTask = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setNotice(""); setError("");
    try {
      await createTaskFn({ data: { organizationId: organization.id, title, priority: priority as "low" | "normal" | "high", ...(description ? { description } : {}), ...(dueOn ? { dueOn } : {}) } });
      await queryClient.invalidateQueries({ queryKey: ["org", organization.id, "tasks"] });
      setTitle(""); setDescription(""); setDueOn(""); setNotice("Task saved.");
    } catch {
      setError("The task could not be saved.");
    }
  };
  const updateStatus = async (taskId: string, status: "open" | "in_progress" | "done" | "cancelled") => {
    setError(""); setNotice("");
    try {
      await updateStatusFn({ data: { organizationId: organization.id, taskId, status } });
      await queryClient.invalidateQueries({ queryKey: ["org", organization.id, "tasks"] });
      setNotice("Task status updated.");
    } catch {
      setError("The task status could not be changed.");
    }
  };

  return (
    <>
      <PageHeading eyebrow="Family life" title="Leadership tasks" description="Keep shared responsibilities visible with clear due dates, priorities, and progress." />
      {notice ? <p role="status" className="mb-4 text-sm text-muted-foreground">{notice}</p> : null}{error ? <p role="alert" className="mb-4 text-sm text-destructive">{error}</p> : null}
      <div className="grid gap-4 xl:grid-cols-[0.75fr_1.25fr]">
        <Section title="Add a leadership task">
          <form onSubmit={addTask} className="space-y-4">
            <div className="space-y-2"><Label htmlFor="task-title">Task</Label><Input id="task-title" value={title} onChange={(event) => setTitle(event.target.value)} minLength={3} maxLength={180} required /></div>
            <div className="space-y-2"><Label htmlFor="task-description">Details</Label><Textarea id="task-description" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={3000} rows={3} /></div>
            <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="task-due">Due date</Label><Input id="task-due" type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} /></div><div className="space-y-2"><Label>Priority</Label><Select value={priority} onValueChange={setPriority}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="low">Low</SelectItem><SelectItem value="normal">Normal</SelectItem><SelectItem value="high">High</SelectItem></SelectContent></Select></div></div>
            <Button type="submit"><Plus aria-hidden="true" /> Save task</Button>
          </form>
        </Section>
        <Section title="Open work" description={`${tasks.length} saved task${tasks.length === 1 ? "" : "s"}`}>
          {tasks.length ? <ul className="divide-y divide-border">{tasks.map((task) => <li key={task.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="font-medium">{task.title}</h3><StateLabel value={task.priority} /><StateLabel value={task.status} /></div>{task.description ? <p className="mt-1 text-sm leading-5 text-muted-foreground">{task.description}</p> : null}<p className="mt-1 text-xs text-muted-foreground">Due {formatDate(task.due_on)}</p></div><Select value={task.status} onValueChange={(value) => void updateStatus(task.id, value as "open" | "in_progress" | "done" | "cancelled")}><SelectTrigger aria-label={`Update status for ${task.title}`} className="w-full sm:w-40"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="open">Open</SelectItem><SelectItem value="in_progress">In progress</SelectItem><SelectItem value="done">Done</SelectItem><SelectItem value="cancelled">Cancelled</SelectItem></SelectContent></Select></li>)}</ul> : <EmptyState icon={Clock3} title="No leadership tasks" detail="Add the next action to keep responsibilities moving." />}
        </Section>
      </div>
    </>
  );
}

export function FinancePage() {
  const { organization } = useWorkspace();
  const paymentsFn = useServerFn(listPayments);
  const { data: payments } = useSuspenseQuery({ queryKey: ["org", organization.id, "payments"], queryFn: () => paymentsFn({ data: { organizationId: organization.id } }) });
  const verifiedPayments = payments.filter((payment) => Boolean(payment.verified_at));
  const verifiedTotal = verifiedPayments.reduce((total, payment) => total + payment.amount, 0);
  return (
    <>
      <PageHeading eyebrow="Finance" title="Payment records" description="Review saved payment records and their verification state. Financial posting and provider reconciliation are not represented here." />
      <div className="mb-4 grid gap-3 sm:grid-cols-3"><article className="rounded-md border border-border bg-panel-green p-4"><p className="text-xs text-muted-foreground">Verified records</p><p className="mt-2 text-2xl font-semibold">{verifiedPayments.length}</p></article><article className="rounded-md border border-border bg-panel-yellow p-4"><p className="text-xs text-muted-foreground">Verified total</p><p className="mt-2 text-2xl font-semibold">{money.format(verifiedTotal)}</p></article><article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">All records</p><p className="mt-2 text-2xl font-semibold">{payments.length}</p></article></div>
      <Section title="Recent payments" description="A payment is only shown as verified when the saved record includes a verification timestamp.">
        {payments.length ? <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead className="border-b border-border text-xs text-muted-foreground"><tr><th className="pb-3 pr-4 font-medium">Date</th><th className="pb-3 pr-4 font-medium">Amount</th><th className="pb-3 pr-4 font-medium">Method</th><th className="pb-3 pr-4 font-medium">Reference</th><th className="pb-3 font-medium">Verification</th></tr></thead><tbody className="divide-y divide-border">{payments.map((payment) => <tr key={payment.id}><td className="py-3 pr-4 text-muted-foreground">{formatDate(payment.created_at, true)}</td><td className="py-3 pr-4 font-medium">{money.format(payment.amount)}</td><td className="py-3 pr-4 capitalize">{payment.method.replaceAll("_", " ")}</td><td className="py-3 pr-4 text-muted-foreground">{payment.receipt_reference || "—"}</td><td className="py-3">{payment.verified_at ? <span className="inline-flex items-center gap-1 text-xs font-medium"><Check className="size-3.5" aria-hidden="true" /> Verified {formatDate(payment.verified_at)}</span> : <StateLabel value={payment.status} />}</td></tr>)}</tbody></table></div> : <EmptyState icon={CircleDollarSign} title="No payment records" detail="Verified payments will appear here after they are independently confirmed and saved." />}
      </Section>
    </>
  );
}

export function GovernancePage() {
  const { organization } = useWorkspace();
  const rolesFn = useServerFn(listOrganizationRoles);
  const auditFn = useServerFn(listAuditActivity);
  const { data: roles } = useSuspenseQuery({ queryKey: ["org", organization.id, "roles"], queryFn: () => rolesFn({ data: { organizationId: organization.id } }) });
  const { data: activity } = useSuspenseQuery({ queryKey: ["org", organization.id, "activity"], queryFn: () => auditFn({ data: { organizationId: organization.id } }) });
  return (
    <>
      <PageHeading eyebrow="Governance" title="Roles and decisions" description="Review the roles assigned in this family workspace and the latest recorded activity." />
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Leadership roles" description="Permissions are enforced by the family workspace services, not by these labels.">
          {roles.length ? <ul className="divide-y divide-border">{roles.map((role) => <li key={role.id} className="flex items-start justify-between gap-3 py-4 first:pt-0 last:pb-0"><div><div className="flex flex-wrap items-center gap-2"><h3 className="font-medium">{role.name}</h3>{role.is_system ? <StateLabel value="system role" /> : null}</div><p className="mt-1 text-xs text-muted-foreground">{role.permissions.length} permission{role.permissions.length === 1 ? "" : "s"} · {role.slug}</p></div><ShieldCheck className="mt-1 size-4 text-muted-foreground" aria-hidden="true" /></li>)}</ul> : <EmptyState icon={ShieldCheck} title="No roles available" detail="Role records could not be found for this family workspace." />}
        </Section>
        <Section title="Recent audit activity" description="Recorded activity for this organization.">
          {activity.length ? <ul className="divide-y divide-border">{activity.map((item) => <li key={item.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"><div><p className="text-sm font-medium capitalize">{item.action.replaceAll("_", " ")}</p><p className="mt-1 text-xs text-muted-foreground">{item.entity_type} · {formatDate(item.created_at, true)}</p></div><StateLabel value={item.entity_type} /></li>)}</ul> : <EmptyState icon={ShieldCheck} title="No audited activity yet" detail="Sensitive family actions will appear after they are recorded." />}
        </Section>
      </div>
    </>
  );
}

export function DocumentsPage() {
  const { organization } = useWorkspace();
  const documentsFn = useServerFn(listDocuments);
  const { data: documents } = useSuspenseQuery({ queryKey: ["org", organization.id, "documents"], queryFn: () => documentsFn({ data: { organizationId: organization.id } }) });
  return (
    <>
      <PageHeading eyebrow="Family records" title="Documents" description="Find the documents already shared with this family workspace, with their visibility and category." />
      <Section title="Family document library" description={`${documents.length} saved document${documents.length === 1 ? "" : "s"}`}>
        {documents.length ? <ul className="divide-y divide-border">{documents.map((document) => <li key={document.id} className="flex items-start gap-3 py-4 first:pt-0 last:pb-0"><span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-panel-blue"><FileText className="size-5" aria-hidden="true" /></span><div className="min-w-0 flex-1"><h3 className="font-medium">{document.title}</h3><p className="mt-1 text-xs capitalize text-muted-foreground">{document.category} · {document.mime_type.split("/").at(-1)?.replaceAll(".", " ") || "file"}</p><p className="mt-1 text-xs text-muted-foreground">Added {formatDate(document.created_at)} · {document.version_number > 1 ? `Version ${document.version_number}` : "Current version"}</p></div><StateLabel value={document.visibility} /></li>)}</ul> : <EmptyState icon={FileText} title="No documents shared yet" detail="Family documents will appear here when they are uploaded to the authorized workspace." />}
      </Section>
    </>
  );
}

export function NotificationsPage() {
  const { organization } = useWorkspace();
  const queryClient = useQueryClient();
  const notificationsFn = useServerFn(listNotifications);
  const markReadFn = useServerFn(markNotificationRead);
  const { data: notifications } = useSuspenseQuery({ queryKey: ["org", organization.id, "notifications"], queryFn: () => notificationsFn({ data: { organizationId: organization.id } }) });
  const [error, setError] = useState("");
  const markRead = async (notificationId: string) => {
    setError("");
    try {
      await markReadFn({ data: { organizationId: organization.id, notificationId } });
      await queryClient.invalidateQueries({ queryKey: ["org", organization.id, "notifications"] });
    } catch {
      setError("This notification could not be updated.");
    }
  };
  return (
    <>
      <PageHeading eyebrow="Inbox" title="Notifications" description="See updates addressed to your profile and mark items you have read." />
      {error ? <p role="alert" className="mb-4 text-sm text-destructive">{error}</p> : null}
      <Section title="Your updates" description={`${notifications.filter((item) => !item.read_at).length} unread`}>
        {notifications.length ? <ul className="divide-y divide-border">{notifications.map((item) => <li key={item.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"><div className="flex min-w-0 gap-3"><span className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md ${item.read_at ? "bg-muted" : "bg-panel-yellow"}`}><Bell className="size-4" aria-hidden="true" /></span><div className="min-w-0"><p className="font-medium">{item.title}</p><p className="mt-1 text-sm leading-5 text-muted-foreground">{item.body}</p><p className="mt-2 text-xs text-muted-foreground">{formatDate(item.created_at, true)} · {item.notification_type.replaceAll("_", " ")}</p></div></div>{item.read_at ? <StateLabel value="read" /> : <Button type="button" size="sm" variant="outline" onClick={() => void markRead(item.id)}>Mark read</Button>}</li>)}</ul> : <EmptyState icon={Bell} title="You are all caught up" detail="Updates addressed to your profile will appear here." />}
      </Section>
    </>
  );
}