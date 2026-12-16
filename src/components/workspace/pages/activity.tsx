import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { History } from "lucide-react";

import { Button } from "@/components/ui/button";
import { listAuditActivity } from "@/lib/api/workspace.functions";
import { formatDateTime, humanize } from "@/lib/format";
import {
  EmptyState,
  PageHeading,
  Section,
  StatusBadge,
  TableWrap,
  Td,
  Th,
  useOrgQuery,
} from "../ui";

const entityLabels: Record<string, string> = {
  organizations: "Workspace",
  organization_roles: "Role",
  organization_memberships: "Access",
  members: "Member",
  contribution_plans: "Contribution plan",
  contribution_obligations: "Due",
  payments: "Payment",
  expenses: "Expense",
  welfare_categories: "Welfare category",
  welfare_applications: "Welfare request",
  welfare_approvals: "Welfare decision",
  events: "Event",
  tasks: "Task",
  documents: "Document",
  announcements: "Announcement",
  polls: "Vote",
  invitations: "Invitation",
};

export function ActivityPage() {
  const [limit, setLimit] = useState(50);
  const listFn = useServerFn(listAuditActivity);
  const activity = useOrgQuery(["audit", limit], (organizationId) =>
    listFn({ data: { organizationId, limit } }),
  );

  return (
    <>
      <PageHeading
        eyebrow="Activity log"
        title="Who changed what"
        description="A permanent record of every change in this workspace. Entries cannot be edited or deleted, even by administrators."
      />
      <Section title="Recent activity">
        {activity.length ? (
          <>
            <TableWrap minWidth={640}>
              <thead>
                <tr>
                  <Th>When</Th>
                  <Th>Who</Th>
                  <Th>What</Th>
                  <Th>Action</Th>
                </tr>
              </thead>
              <tbody>
                {activity.map((a) => (
                  <tr key={a.id}>
                    <Td className="whitespace-nowrap text-muted-foreground">
                      {formatDateTime(a.createdAt)}
                    </Td>
                    <Td>{a.actor}</Td>
                    <Td>
                      <span className="text-muted-foreground">
                        {entityLabels[a.entityType] ?? humanize(a.entityType)}
                      </span>
                      {a.label ? <span className="ml-1 font-medium">{a.label}</span> : null}
                    </Td>
                    <Td>
                      <StatusBadge value={a.action} />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            {activity.length >= limit && limit < 200 ? (
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => setLimit((l) => Math.min(l + 50, 200))}
              >
                Show more
              </Button>
            ) : null}
          </>
        ) : (
          <EmptyState icon={History} title="No activity yet" />
        )}
      </Section>
    </>
  );
}
