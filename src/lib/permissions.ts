// Permission strings stored on organization roles. The database enforces the same list
// (organization_roles_known_permissions) and checks them in RLS policies and RPCs; the UI only
// uses them to decide what to show.
export const PERMISSIONS = [
  "members.manage",
  "contributions.manage",
  "payments.record",
  "payments.verify",
  "welfare.read",
  "welfare.review",
  "welfare.disburse",
  "finance.read",
  "finance.manage",
  "events.manage",
  "tasks.manage",
  "governance.manage",
  "documents.manage",
  "settings.manage",
  "audit.read",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_LABELS: Record<Permission, { label: string; group: string }> = {
  "members.manage": { label: "Add and update members", group: "Membership" },
  "contributions.manage": { label: "Set contribution plans and dues", group: "Money" },
  "payments.record": { label: "Record payments", group: "Money" },
  "payments.verify": { label: "Verify, reject and reverse payments", group: "Money" },
  "finance.read": { label: "View finances and reports", group: "Money" },
  "finance.manage": { label: "Record and reverse expenses", group: "Money" },
  "welfare.read": { label: "View welfare requests", group: "Welfare" },
  "welfare.review": { label: "Decide on welfare requests", group: "Welfare" },
  "welfare.disburse": { label: "Pay out approved welfare support", group: "Welfare" },
  "events.manage": { label: "Schedule events", group: "Family life" },
  "tasks.manage": { label: "Assign leadership tasks", group: "Family life" },
  "governance.manage": { label: "Post announcements and run votes", group: "Family life" },
  "documents.manage": { label: "Upload and remove documents", group: "Family life" },
  "settings.manage": { label: "Manage settings, roles and invitations", group: "Administration" },
  "audit.read": { label: "View the activity log", group: "Administration" },
};

export function hasAny(granted: readonly string[], ...required: Permission[]) {
  return required.some((permission) => granted.includes(permission));
}
