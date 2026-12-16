import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { MoreHorizontal, Pencil, Search, Send, UserPlus, UsersRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  createMember,
  listMembers,
  memberStatuses,
  updateMember,
  updateMemberStatus,
} from "@/lib/api/members.functions";
import { createInvitation, listRoles } from "@/lib/api/workspace.functions";
import { formatDate, humanize } from "@/lib/format";
import { InviteLinkDialog } from "../invite-link";
import {
  EmptyState,
  Field,
  formOptional,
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

type Member = Awaited<ReturnType<typeof listMembers>>[number];

export function MembersPage() {
  const { organization, can } = useWorkspace();
  const membersFn = useServerFn(listMembers);
  const members = useOrgQuery(["members"], (organizationId) =>
    membersFn({ data: { organizationId } }),
  );
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("current");
  const [editing, setEditing] = useState<Member | "new" | null>(null);
  const [inviting, setInviting] = useState<Member | null>(null);
  const canManage = can("members.manage");

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return members.filter((m) => {
      if (status === "current" && !["active", "pending"].includes(m.status)) return false;
      if (status !== "current" && status !== "all" && m.status !== status) return false;
      if (!needle) return true;
      return `${m.full_name} ${m.membership_number} ${m.email ?? ""} ${m.phone ?? ""} ${m.family_branch ?? ""}`
        .toLowerCase()
        .includes(needle);
    });
  }, [members, query, status]);

  const counts = {
    active: members.filter((m) => m.status === "active").length,
    pending: members.filter((m) => m.status === "pending").length,
  };

  return (
    <>
      <PageHeading
        eyebrow="Membership"
        title="Family members"
        description={`${counts.active} active · ${counts.pending} awaiting approval`}
      >
        {canManage ? (
          <Button onClick={() => setEditing("new")}>
            <UserPlus aria-hidden="true" /> Add member
          </Button>
        ) : null}
      </PageHeading>

      <Section
        title="Member register"
        description="Members without a login can still be recorded, pay dues and receive welfare support."
      >
        <div className="mb-4 flex flex-col gap-3 sm:flex-row">
          <div className="relative max-w-md flex-1">
            <Search
              className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              aria-label="Search members"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-9"
              placeholder="Search by name, number, phone or branch"
            />
          </div>
          <NativeSelect
            aria-label="Filter by status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="sm:w-48"
          >
            <option value="current">Active and pending</option>
            <option value="all">All members</option>
            {memberStatuses.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </NativeSelect>
        </div>
        {visible.length ? (
          <TableWrap minWidth={760}>
            <thead>
              <tr>
                <Th>Member</Th>
                <Th>Number</Th>
                <Th>Branch</Th>
                <Th>Joined</Th>
                <Th>Status</Th>
                {canManage ? <Th className="text-right">Actions</Th> : null}
              </tr>
            </thead>
            <tbody>
              {visible.map((m) => (
                <tr key={m.id}>
                  <Td>
                    <p className="font-medium">{m.full_name}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {[m.phone, m.email].filter(Boolean).join(" · ") || "No contact details"}
                    </p>
                  </Td>
                  <Td className="font-mono text-xs">{m.membership_number}</Td>
                  <Td className="text-muted-foreground">{m.family_branch || "—"}</Td>
                  <Td className="text-muted-foreground">{formatDate(m.joined_on)}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      <StatusBadge value={m.status} />
                      {m.profile_id ? (
                        <StatusBadge value="app" tone="info" label="Uses app" />
                      ) : null}
                    </div>
                  </Td>
                  {canManage ? (
                    <Td className="text-right">
                      <MemberActions
                        member={m}
                        onEdit={() => setEditing(m)}
                        onInvite={() => setInviting(m)}
                      />
                    </Td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState
            icon={UsersRound}
            title={members.length ? "No matching members" : "No members yet"}
            detail={
              members.length
                ? "Try a different search or filter."
                : "Add your family members to start tracking contributions."
            }
          />
        )}
      </Section>

      {editing ? (
        <MemberDialog
          member={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {inviting ? (
        <InviteMemberDialog
          member={inviting}
          onClose={() => setInviting(null)}
          organizationId={organization.id}
          organizationName={organization.name}
        />
      ) : null}
    </>
  );
}

function MemberActions({
  member,
  onEdit,
  onInvite,
}: {
  member: Member;
  onEdit: () => void;
  onInvite: () => void;
}) {
  const { organization, can } = useWorkspace();
  const statusFn = useServerFn(updateMemberStatus);
  const { run } = useAction();
  const setStatus = (status: (typeof memberStatuses)[number], message: string) =>
    run(
      () => statusFn({ data: { organizationId: organization.id, memberId: member.id, status } }),
      { success: message, invalidate: ["members"] },
    );

  return (
    <div className="flex justify-end gap-2">
      {member.status === "pending" ? (
        <Button size="sm" onClick={() => void setStatus("active", `${member.full_name} approved.`)}>
          Approve
        </Button>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" aria-label={`Actions for ${member.full_name}`}>
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onEdit}>
            <Pencil aria-hidden="true" /> Edit details
          </DropdownMenuItem>
          {can("settings.manage") && !member.profile_id && member.status !== "deceased" ? (
            <DropdownMenuItem onSelect={onInvite}>
              <Send aria-hidden="true" /> Invite to the app
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs text-muted-foreground">
            Change status
          </DropdownMenuLabel>
          {member.status !== "active" && member.status !== "pending" ? (
            <DropdownMenuItem onSelect={() => void setStatus("active", "Member reactivated.")}>
              Reactivate
            </DropdownMenuItem>
          ) : null}
          {member.status === "active" ? (
            <DropdownMenuItem onSelect={() => void setStatus("suspended", "Member suspended.")}>
              Suspend
            </DropdownMenuItem>
          ) : null}
          {member.status !== "archived" ? (
            <DropdownMenuItem onSelect={() => void setStatus("archived", "Member archived.")}>
              Archive
            </DropdownMenuItem>
          ) : null}
          {member.status !== "deceased" ? (
            <DropdownMenuItem
              onSelect={() => void setStatus("deceased", "Member marked as deceased.")}
            >
              Mark as deceased
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function MemberDialog({ member, onClose }: { member: Member | null; onClose: () => void }) {
  const { organization } = useWorkspace();
  const createFn = useServerFn(createMember);
  const updateFn = useServerFn(updateMember);
  const { run } = useAction();

  const submit = (form: FormData) => {
    const details = {
      organizationId: organization.id,
      fullName: formText(form, "fullName"),
      email: formOptional(form, "email"),
      phone: formOptional(form, "phone"),
      familyBranch: formOptional(form, "familyBranch"),
      relationship: formOptional(form, "relationship"),
      joinedOn: formOptional(form, "joinedOn"),
    };
    return run(
      () =>
        member
          ? updateFn({ data: { ...details, memberId: member.id } })
          : createFn({
              data: {
                ...details,
                status: formText(form, "status") === "pending" ? "pending" : "active",
              },
            }),
      { success: member ? "Member updated." : "Member added.", invalidate: ["members"] },
    );
  };

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={member ? `Edit ${member.full_name}` : "Add a family member"}
      submitLabel={member ? "Save changes" : "Add member"}
      onSubmit={submit}
      wide
    >
      <Field label="Full name" htmlFor="m-name">
        <Input
          id="m-name"
          name="fullName"
          required
          minLength={2}
          maxLength={160}
          defaultValue={member?.full_name ?? ""}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone" htmlFor="m-phone">
          <Input
            id="m-phone"
            name="phone"
            type="tel"
            maxLength={40}
            defaultValue={member?.phone ?? ""}
            placeholder="07XX XXX XXX"
          />
        </Field>
        <Field
          label="Email"
          htmlFor="m-email"
          hint="Used to link their account when they join the app."
        >
          <Input
            id="m-email"
            name="email"
            type="email"
            maxLength={255}
            defaultValue={member?.email ?? ""}
          />
        </Field>
        <Field label="Family branch" htmlFor="m-branch">
          <Input
            id="m-branch"
            name="familyBranch"
            maxLength={120}
            defaultValue={member?.family_branch ?? ""}
            placeholder="e.g. Mama Njeri's house"
          />
        </Field>
        <Field label="Relationship" htmlFor="m-rel">
          <Input
            id="m-rel"
            name="relationship"
            maxLength={120}
            defaultValue={member?.relationship ?? ""}
            placeholder="e.g. Grandson"
          />
        </Field>
        <Field label="Joined on" htmlFor="m-joined">
          <Input id="m-joined" name="joinedOn" type="date" defaultValue={member?.joined_on ?? ""} />
        </Field>
        {member ? null : (
          <Field label="Status" htmlFor="m-status">
            <NativeSelect id="m-status" name="status" defaultValue="active">
              <option value="active">Active</option>
              <option value="pending">Pending approval</option>
            </NativeSelect>
          </Field>
        )}
      </div>
    </FormDialog>
  );
}

function InviteMemberDialog({
  member,
  onClose,
  organizationId,
  organizationName,
}: {
  member: Member;
  onClose: () => void;
  organizationId: string;
  organizationName: string;
}) {
  const rolesFn = useServerFn(listRoles);
  const inviteFn = useServerFn(createInvitation);
  const roles = useOrgQuery(["roles"], (id) => rolesFn({ data: { organizationId: id } }));
  const { run } = useAction();
  const [created, setCreated] = useState<{
    token: string;
    email: string;
    expiresAt: string;
  } | null>(null);
  const memberRole = roles.find((r) => r.slug === "member");

  if (created)
    return (
      <InviteLinkDialog invite={created} organizationName={organizationName} onClose={onClose} />
    );

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Invite ${member.full_name}`}
      description="They will sign in with this email address and be linked to this member record."
      submitLabel="Create invitation"
      onSubmit={(form) =>
        run(
          async () => {
            const email = formText(form, "email").toLowerCase();
            const result = await inviteFn({
              data: {
                organizationId,
                email,
                roleId: formText(form, "roleId"),
                memberId: member.id,
              },
            });
            setCreated({ token: result.token, email, expiresAt: result.expiresAt });
          },
          { invalidate: ["invitations"] },
        ).then(() => false)
      }
    >
      <Field label="Email address" htmlFor="inv-email">
        <Input
          id="inv-email"
          name="email"
          type="email"
          required
          defaultValue={member.email ?? ""}
        />
      </Field>
      <Field label="Role" htmlFor="inv-role">
        <NativeSelect id="inv-role" name="roleId" required defaultValue={memberRole?.id ?? ""}>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
    </FormDialog>
  );
}
