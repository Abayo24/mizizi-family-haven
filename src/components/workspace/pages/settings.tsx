import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MailPlus, Pencil, Plus, ShieldCheck, Trash2, UsersRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  createInvitation,
  createRole,
  deleteRole,
  listInvitations,
  listPeople,
  listRoles,
  revokeInvitation,
  updateMembership,
  updateOrganizationSettings,
  updateRole,
} from "@/lib/api/workspace.functions";
import { formatDate } from "@/lib/format";
import { PERMISSION_LABELS, PERMISSIONS, type Permission } from "@/lib/permissions";
import { InviteLinkDialog } from "../invite-link";
import {
  ConfirmDialog,
  EmptyState,
  Field,
  formNumber,
  formText,
  FormDialog,
  NativeSelect,
  PageHeading,
  Section,
  StatusBadge,
  SubmitButton,
  TableWrap,
  Td,
  Th,
  useAction,
  useOrgQuery,
} from "../ui";
import { useWorkspace } from "../workspace-context";

type Role = Awaited<ReturnType<typeof listRoles>>[number];

export function SettingsPage() {
  return (
    <>
      <PageHeading
        eyebrow="Settings"
        title="Workspace settings"
        description="Details, people, roles and invitations for this family workspace."
      />
      <Tabs defaultValue="general">
        <TabsList className="flex-wrap">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="people">People</TabsTrigger>
          <TabsTrigger value="roles">Roles</TabsTrigger>
          <TabsTrigger value="invitations">Invitations</TabsTrigger>
        </TabsList>
        <TabsContent value="general" className="mt-4">
          <GeneralSettings />
        </TabsContent>
        <TabsContent value="people" className="mt-4">
          <People />
        </TabsContent>
        <TabsContent value="roles" className="mt-4">
          <Roles />
        </TabsContent>
        <TabsContent value="invitations" className="mt-4">
          <Invitations />
        </TabsContent>
      </Tabs>
    </>
  );
}

function GeneralSettings() {
  const { organization, user } = useWorkspace();
  const queryClient = useQueryClient();
  const saveFn = useServerFn(updateOrganizationSettings);
  const { run, pending } = useAction();
  const s = organization.settings;

  return (
    <Section
      title="Workspace details"
      description="Shown to members on their account page and in invitations."
    >
      <form
        className="grid max-w-2xl gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void run(
            () =>
              saveFn({
                data: {
                  organizationId: organization.id,
                  name: formText(form, "name"),
                  memberPrefix: formText(form, "memberPrefix"),
                  welfareRequiredApprovals: formNumber(form, "welfareRequiredApprovals") ?? 1,
                  contactEmail: formText(form, "contactEmail"),
                  contactPhone: formText(form, "contactPhone"),
                  description: formText(form, "description"),
                  paymentInstructions: formText(form, "paymentInstructions"),
                },
              }),
            {
              success: "Settings saved.",
              onSuccess: () =>
                void queryClient.invalidateQueries({
                  queryKey: ["workspace", "organizations", user.id],
                }),
            },
          );
        }}
      >
        <Field label="Workspace name" htmlFor="set-name">
          <Input
            id="set-name"
            name="name"
            required
            minLength={2}
            maxLength={120}
            defaultValue={organization.name}
          />
        </Field>
        <Field label="About this family group" htmlFor="set-desc">
          <Textarea
            id="set-desc"
            name="description"
            maxLength={1000}
            rows={2}
            defaultValue={s.description}
          />
        </Field>
        <Field
          label="How members should pay"
          htmlFor="set-pay"
          hint="Shown on every member's account page, e.g. 'M-Pesa Paybill 123456, account: your membership number'."
        >
          <Textarea
            id="set-pay"
            name="paymentInstructions"
            maxLength={1000}
            rows={3}
            defaultValue={s.paymentInstructions}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Contact email" htmlFor="set-email">
            <Input
              id="set-email"
              name="contactEmail"
              type="email"
              maxLength={255}
              defaultValue={s.contactEmail}
            />
          </Field>
          <Field label="Contact phone" htmlFor="set-phone">
            <Input
              id="set-phone"
              name="contactPhone"
              type="tel"
              maxLength={40}
              defaultValue={s.contactPhone}
            />
          </Field>
          <Field
            label="Membership number prefix"
            htmlFor="set-prefix"
            hint="Applies to members added from now on, e.g. MZ-0001."
          >
            <Input
              id="set-prefix"
              name="memberPrefix"
              required
              pattern="[A-Za-z0-9]{1,6}"
              maxLength={6}
              defaultValue={s.memberPrefix}
              className="uppercase"
            />
          </Field>
          <Field
            label="Approvals needed for welfare"
            htmlFor="set-approvals"
            hint="Different officers must each approve a request."
          >
            <NativeSelect
              id="set-approvals"
              name="welfareRequiredApprovals"
              defaultValue={String(s.welfareRequiredApprovals)}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? "approval" : "approvals"}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <p className="text-xs text-muted-foreground">
          Currency: {s.currency}. Workspace address: {organization.slug}.
        </p>
        <div>
          <SubmitButton pending={pending}>Save settings</SubmitButton>
        </div>
      </form>
    </Section>
  );
}

function People() {
  const { organization, user } = useWorkspace();
  const peopleFn = useServerFn(listPeople);
  const rolesFn = useServerFn(listRoles);
  const updateFn = useServerFn(updateMembership);
  const people = useOrgQuery(["people"], (organizationId) =>
    peopleFn({ data: { organizationId } }),
  );
  const roles = useOrgQuery(["roles"], (organizationId) => rolesFn({ data: { organizationId } }));
  const { run, pending } = useAction();

  return (
    <Section
      title="People with app access"
      description="Everyone who has joined this workspace. A role decides what each person can see and do."
    >
      {people.length ? (
        <TableWrap minWidth={640}>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Role</Th>
              <Th>Status</Th>
              <Th>Joined</Th>
              <Th className="text-right">Access</Th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => {
              const self = p.profile_id === user.id;
              return (
                <tr key={p.membership_id}>
                  <Td>
                    <p className="font-medium">
                      {p.display_name}
                      {self ? (
                        <span className="ml-1 text-xs text-muted-foreground">(you)</span>
                      ) : null}
                    </p>
                    {p.email ? <p className="text-xs text-muted-foreground">{p.email}</p> : null}
                  </Td>
                  <Td>
                    <NativeSelect
                      aria-label={`Role for ${p.display_name}`}
                      value={p.role_id}
                      disabled={pending}
                      className="w-44"
                      onChange={(e) =>
                        void run(
                          () =>
                            updateFn({
                              data: {
                                organizationId: organization.id,
                                membershipId: p.membership_id,
                                roleId: e.target.value,
                              },
                            }),
                          {
                            success: "Role updated.",
                            invalidate: ["people"],
                          },
                        )
                      }
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </Td>
                  <Td>
                    <StatusBadge value={p.status} />
                  </Td>
                  <Td className="text-muted-foreground">{formatDate(p.joined_at)}</Td>
                  <Td className="text-right">
                    {self ? null : p.status === "active" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        disabled={pending}
                        onClick={() =>
                          void run(
                            () =>
                              updateFn({
                                data: {
                                  organizationId: organization.id,
                                  membershipId: p.membership_id,
                                  status: "suspended",
                                },
                              }),
                            {
                              success: `${p.display_name} can no longer open this workspace.`,
                              invalidate: ["people"],
                            },
                          )
                        }
                      >
                        Suspend
                      </Button>
                    ) : p.status === "suspended" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() =>
                          void run(
                            () =>
                              updateFn({
                                data: {
                                  organizationId: organization.id,
                                  membershipId: p.membership_id,
                                  status: "active",
                                },
                              }),
                            {
                              success: "Access restored.",
                              invalidate: ["people"],
                            },
                          )
                        }
                      >
                        Restore
                      </Button>
                    ) : null}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      ) : (
        <EmptyState icon={UsersRound} title="Nobody has joined yet" />
      )}
      <p className="mt-4 text-xs text-muted-foreground">
        The workspace always keeps at least one active person who can manage settings, so the last
        administrator cannot be removed or demoted.
      </p>
    </Section>
  );
}

const permissionGroups = PERMISSIONS.reduce<Record<string, Permission[]>>((groups, permission) => {
  const group = PERMISSION_LABELS[permission].group;
  (groups[group] ??= []).push(permission);
  return groups;
}, {});

function Roles() {
  const { organization } = useWorkspace();
  const rolesFn = useServerFn(listRoles);
  const deleteFn = useServerFn(deleteRole);
  const roles = useOrgQuery(["roles"], (organizationId) => rolesFn({ data: { organizationId } }));
  const { run } = useAction();
  const [editing, setEditing] = useState<Role | "new" | null>(null);
  const [toDelete, setToDelete] = useState<Role | null>(null);

  return (
    <Section
      title="Roles"
      description="Built-in roles cover most families. Create a custom role when someone needs a specific mix of permissions."
      action={
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus aria-hidden="true" /> Custom role
        </Button>
      }
    >
      <ul className="divide-y divide-border">
        {roles.map((r) => (
          <li
            key={r.id}
            className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
          >
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-sm font-medium">
                {r.name}{" "}
                {r.is_system ? <StatusBadge value="built_in" label="Built-in" tone="info" /> : null}
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {r.permissions.length
                  ? r.permissions
                      .map((p) => PERMISSION_LABELS[p as Permission]?.label ?? p)
                      .join(" · ")
                  : "Member access: their own account, events, announcements, votes and shared documents."}
              </p>
            </div>
            {r.is_system ? null : (
              <div className="flex gap-1">
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Edit ${r.name}`}
                  onClick={() => setEditing(r)}
                >
                  <Pencil aria-hidden="true" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Delete ${r.name}`}
                  onClick={() => setToDelete(r)}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing ? (
        <RoleDialog role={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(value) => !value && setToDelete(null)}
        title={`Delete the ${toDelete?.name ?? ""} role?`}
        description="Only roles nobody holds can be deleted. Move people to another role first."
        confirmLabel="Delete role"
        onConfirm={() =>
          toDelete
            ? run(
                () => deleteFn({ data: { organizationId: organization.id, roleId: toDelete.id } }),
                { success: "Role deleted.", invalidate: ["roles"] },
              )
            : Promise.resolve(true)
        }
      />
    </Section>
  );
}

function RoleDialog({ role, onClose }: { role: Role | null; onClose: () => void }) {
  const { organization } = useWorkspace();
  const createFn = useServerFn(createRole);
  const updateFn = useServerFn(updateRole);
  const { run } = useAction();
  const [selected, setSelected] = useState<Set<Permission>>(
    new Set((role?.permissions ?? []) as Permission[]),
  );

  const toggle = (permission: Permission, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(permission);
      else next.delete(permission);
      return next;
    });

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={role ? `Edit ${role.name}` : "New custom role"}
      submitLabel="Save role"
      wide
      onSubmit={(form) => {
        const payload = {
          organizationId: organization.id,
          name: formText(form, "name"),
          permissions: [...selected],
        };
        return run(
          () =>
            role
              ? updateFn({ data: { ...payload, roleId: role.id } })
              : createFn({ data: payload }),
          {
            success: "Role saved.",
            invalidate: ["roles", "people"],
          },
        );
      }}
    >
      <Field label="Role name" htmlFor="role-name">
        <Input
          id="role-name"
          name="name"
          required
          minLength={2}
          maxLength={60}
          defaultValue={role?.name ?? ""}
          placeholder="Assistant treasurer"
        />
      </Field>
      {Object.entries(permissionGroups).map(([group, permissions]) => (
        <fieldset key={group} className="space-y-2">
          <legend className="text-sm font-medium">{group}</legend>
          {permissions.map((permission) => (
            <div key={permission} className="flex items-center gap-2">
              <Checkbox
                id={`perm-${permission}`}
                checked={selected.has(permission)}
                onCheckedChange={(v) => toggle(permission, v === true)}
              />
              <Label htmlFor={`perm-${permission}`} className="font-normal">
                {PERMISSION_LABELS[permission].label}
              </Label>
            </div>
          ))}
        </fieldset>
      ))}
      {selected.has("settings.manage") ? (
        <p className="rounded-md bg-panel-yellow p-3 text-xs">
          Settings access lets this person change roles, including their own. Give it only to
          trusted officials.
        </p>
      ) : null}
    </FormDialog>
  );
}

function Invitations() {
  const { organization } = useWorkspace();
  const listFn = useServerFn(listInvitations);
  const rolesFn = useServerFn(listRoles);
  const createFn = useServerFn(createInvitation);
  const revokeFn = useServerFn(revokeInvitation);
  const invitations = useOrgQuery(["invitations"], (organizationId) =>
    listFn({ data: { organizationId } }),
  );
  const roles = useOrgQuery(["roles"], (organizationId) => rolesFn({ data: { organizationId } }));
  const { run } = useAction();
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<{
    token: string;
    email: string;
    expiresAt: string;
  } | null>(null);
  const memberRole = roles.find((r) => r.slug === "member") ?? roles[roles.length - 1];

  return (
    <Section
      title="Invitations"
      description="Invite someone by email. To link an invitation to an existing member record, use Invite to the app on the Members page."
      action={
        <Button size="sm" onClick={() => setOpen(true)}>
          <MailPlus aria-hidden="true" /> Invite someone
        </Button>
      }
    >
      {invitations.length ? (
        <TableWrap minWidth={600}>
          <thead>
            <tr>
              <Th>Email</Th>
              <Th>Role</Th>
              <Th>Status</Th>
              <Th>Sent</Th>
              <Th className="text-right">Action</Th>
            </tr>
          </thead>
          <tbody>
            {invitations.map((i) => (
              <tr key={i.id}>
                <Td className="font-medium">{i.email}</Td>
                <Td>{i.roleName}</Td>
                <Td>
                  <StatusBadge value={i.status} />
                </Td>
                <Td className="text-muted-foreground">
                  {formatDate(i.createdAt)}
                  {i.status === "pending" ? ` · expires ${formatDate(i.expiresAt)}` : ""}
                </Td>
                <Td className="text-right">
                  {i.status === "pending" ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void run(
                          () =>
                            revokeFn({
                              data: { organizationId: organization.id, invitationId: i.id },
                            }),
                          { success: "Invitation withdrawn.", invalidate: ["invitations"] },
                        )
                      }
                    >
                      Withdraw
                    </Button>
                  ) : null}
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      ) : (
        <EmptyState icon={ShieldCheck} title="No invitations yet" />
      )}
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title="Invite someone"
        description="They must sign in with this exact email address to accept."
        submitLabel="Create invitation"
        onSubmit={(form) => {
          const email = formText(form, "email");
          return run(
            async () => {
              const result = await createFn({
                data: { organizationId: organization.id, email, roleId: formText(form, "roleId") },
              });
              setCreated({ ...result, email });
            },
            { invalidate: ["invitations"] },
          );
        }}
      >
        <Field label="Email" htmlFor="inv-email">
          <Input
            id="inv-email"
            name="email"
            type="email"
            required
            maxLength={255}
            autoComplete="off"
          />
        </Field>
        <Field label="Role" htmlFor="inv-role">
          <NativeSelect id="inv-role" name="roleId" defaultValue={memberRole?.id}>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </FormDialog>
      <InviteLinkDialog
        invite={created}
        organizationName={organization.name}
        onClose={() => setCreated(null)}
      />
    </Section>
  );
}
