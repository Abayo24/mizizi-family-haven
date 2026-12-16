import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  CalendarDays,
  CircleDollarSign,
  HandHeart,
  History,
  Megaphone,
  Scale,
  UserPlus,
  UsersRound,
  Wallet,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { Button } from "@/components/ui/button";
import { listAnnouncements, listEvents } from "@/lib/api/community.functions";
import { getMyAccount } from "@/lib/api/contributions.functions";
import {
  getFinanceOverview,
  getOrganizationSummary,
  listAuditActivity,
} from "@/lib/api/workspace.functions";
import { formatDateTime, formatMoney, formatMonth, formatRelative, humanize } from "@/lib/format";
import { EmptyState, PageHeading, Section, StatCard, StatusBadge, useOrgQuery } from "../ui";
import { useWorkspace } from "../workspace-context";

function MoreLink({ to, children }: { to: string; children: string }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
    >
      {children}
      <ArrowUpRight className="size-3.5" aria-hidden="true" />
    </Link>
  );
}

export function DashboardPage() {
  const { organization, profile, can, isLeader } = useWorkspace();
  const summaryFn = useServerFn(getOrganizationSummary);
  const eventsFn = useServerFn(listEvents);
  const announcementsFn = useServerFn(listAnnouncements);
  const summary = useOrgQuery(["summary"], (organizationId) =>
    summaryFn({ data: { organizationId } }),
  );
  const events = useOrgQuery(["events", "upcoming"], (organizationId) =>
    eventsFn({ data: { organizationId, scope: "upcoming" } }),
  );
  const announcements = useOrgQuery(["announcements"], (organizationId) =>
    announcementsFn({ data: { organizationId } }),
  );
  const firstName = profile?.display_name?.trim().split(/\s+/)[0] || "there";
  const published = announcements.filter((a) => a.status === "published").slice(0, 3);
  const showMoney = summary.balanceKes !== null;

  return (
    <>
      <PageHeading
        eyebrow={isLeader ? "Leadership overview" : "Family overview"}
        title={`Welcome back, ${firstName}`}
        description={`What is happening in ${organization.name} right now.`}
      >
        {can("members.manage") ? (
          <Button asChild variant="outline">
            <Link to="/members">
              <UserPlus aria-hidden="true" /> Add a member
            </Link>
          </Button>
        ) : null}
        {organization.memberId ? (
          <Button asChild>
            <Link to="/my">
              <Wallet aria-hidden="true" /> My contributions
            </Link>
          </Button>
        ) : null}
      </PageHeading>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Active members"
          value={summary.activeMembers}
          note={`${summary.pendingMembers} awaiting approval`}
          icon={UsersRound}
          panel="bg-panel-pink"
        />
        {showMoney ? (
          <StatCard
            label="Received this month"
            value={formatMoney(summary.receivedThisMonthKes)}
            note={`${summary.pendingPayments ?? 0} payments to verify`}
            icon={CircleDollarSign}
            panel="bg-panel-yellow"
          />
        ) : (
          <MyBalanceCard />
        )}
        {summary.openWelfareCases !== null ? (
          <StatCard
            label="Open welfare cases"
            value={summary.openWelfareCases}
            note="Need review or payout"
            icon={HandHeart}
            panel="bg-panel-green"
          />
        ) : (
          <StatCard
            label="Announcements"
            value={published.length}
            note="Recent family notices"
            icon={Megaphone}
            panel="bg-panel-green"
          />
        )}
        <StatCard
          label="Upcoming events"
          value={summary.upcomingEvents}
          note={isLeader ? `${summary.openTasks} open leadership tasks` : "On the family calendar"}
          icon={CalendarDays}
          panel="bg-panel-blue"
        />
      </div>

      {showMoney ? (
        <div className="mt-5 grid gap-4 xl:grid-cols-[1.25fr_0.75fr]">
          <Section
            title="Family funds"
            description="From verified payments and recorded expenses."
            action={<MoreLink to="/finance">Open finance</MoreLink>}
          >
            <div className="grid gap-4 sm:grid-cols-4">
              <Metric
                label="Balance"
                value={formatMoney(summary.balanceKes)}
                accent="border-primary"
              />
              <Metric
                label="Spent this month"
                value={formatMoney(summary.spentThisMonthKes)}
                accent="border-panel-pink"
              />
              <Metric
                label="Outstanding dues"
                value={formatMoney(summary.outstandingContributions)}
                accent="border-panel-yellow"
              />
              <Metric
                label="Overdue"
                value={formatMoney(summary.overdueContributions)}
                accent="border-destructive"
              />
            </div>
            {can("finance.read", "finance.manage") ? <FinanceChart /> : null}
          </Section>
          <UpcomingEvents events={events} />
        </div>
      ) : (
        <div className="mt-5 grid gap-4 xl:grid-cols-2">
          <UpcomingEvents events={events} />
          <Announcements items={published} />
        </div>
      )}

      {showMoney ? (
        <div className="mt-4 grid gap-4 xl:grid-cols-2">
          <Announcements items={published} />
          {can("audit.read") ? <RecentActivity /> : null}
        </div>
      ) : null}
    </>
  );
}

function Metric({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div className={`border-l-2 pl-3 ${accent}`}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function MyBalanceCard() {
  const { organization } = useWorkspace();
  const accountFn = useServerFn(getMyAccount);
  const account = useOrgQuery(["my-account"], (organizationId) =>
    accountFn({ data: { organizationId } }),
  );
  if (!organization.memberId || !account.member) {
    return (
      <StatCard
        label="Your balance"
        value="—"
        note="Not linked to a member record yet"
        icon={Wallet}
        panel="bg-panel-yellow"
      />
    );
  }
  const outstanding = account.obligations
    .filter((o) => o.status === "pending" || o.status === "partial")
    .reduce((total, o) => total + Number(o.amount_due) - Number(o.amount_paid), 0);
  return (
    <StatCard
      label="Your outstanding dues"
      value={formatMoney(outstanding)}
      note={outstanding > 0 ? "Open My account to pay" : "You are up to date"}
      icon={Wallet}
      panel="bg-panel-yellow"
    />
  );
}

function FinanceChart() {
  const overviewFn = useServerFn(getFinanceOverview);
  const rows = useOrgQuery(["finance-overview", 6], (organizationId) =>
    overviewFn({ data: { organizationId, months: 6 } }),
  );
  const data = rows.map((row) => ({
    month: formatMonth(row.month),
    Income: row.income,
    Expenses: row.expenses,
  }));
  return (
    <div
      className="mt-5 h-56 border-t border-border pt-4"
      role="img"
      aria-label="Income and expenses for the last six months"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
          <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={12} />
          <YAxis
            tickLine={false}
            axisLine={false}
            fontSize={12}
            width={60}
            tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
          />
          <Tooltip
            formatter={(value) => formatMoney(Number(value))}
            cursor={{ fill: "var(--muted)" }}
          />
          <Bar dataKey="Income" fill="var(--chart-2)" radius={[3, 3, 0, 0]} />
          <Bar dataKey="Expenses" fill="var(--chart-1)" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function UpcomingEvents({
  events,
}: {
  events: {
    id: string;
    title: string;
    starts_at: string;
    location: string | null;
    status: string;
    myResponse: string | null;
  }[];
}) {
  const upcoming = events.filter((e) => e.status === "scheduled").slice(0, 4);
  return (
    <Section title="Upcoming family dates" action={<MoreLink to="/events">All events</MoreLink>}>
      {upcoming.length ? (
        <ul className="divide-y divide-border">
          {upcoming.map((event) => (
            <li key={event.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-panel-blue">
                <CalendarDays className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{event.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatDateTime(event.starts_at)}
                  {event.location ? ` · ${event.location}` : ""}
                </p>
              </div>
              {event.myResponse ? (
                <StatusBadge
                  value={event.myResponse}
                  label={event.myResponse === "yes" ? "Going" : humanize(event.myResponse)}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={CalendarDays}
          title="No events scheduled"
          detail="Upcoming meetings and gatherings will show here."
        />
      )}
    </Section>
  );
}

function Announcements({
  items,
}: {
  items: { id: string; title: string; body: string; published_at: string | null }[];
}) {
  return (
    <Section title="Latest announcements" action={<MoreLink to="/governance">Governance</MoreLink>}>
      {items.length ? (
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li key={item.id} className="py-3 first:pt-0 last:pb-0">
              <p className="text-sm font-medium">{item.title}</p>
              <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{item.body}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {item.published_at ? formatRelative(item.published_at) : ""}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={Scale}
          title="No announcements yet"
          detail="Notices from the family leadership will appear here."
        />
      )}
    </Section>
  );
}

function RecentActivity() {
  const activityFn = useServerFn(listAuditActivity);
  const activity = useOrgQuery(["activity", 6], (organizationId) =>
    activityFn({ data: { organizationId, limit: 6 } }),
  );
  return (
    <Section title="Recent activity" action={<MoreLink to="/activity">Activity log</MoreLink>}>
      {activity.length ? (
        <ul className="divide-y divide-border">
          {activity.map((item) => (
            <li
              key={item.id}
              className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
            >
              <div className="min-w-0">
                <p className="truncate text-sm">
                  <span className="font-medium">{item.actor}</span> · {humanize(item.entityType)}{" "}
                  {item.action.replaceAll("_", " ")}
                </p>
                <p className="mt-1 truncate text-xs text-muted-foreground">{item.label}</p>
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">
                {formatRelative(item.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={History} title="No activity yet" />
      )}
    </Section>
  );
}
