import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PERMISSIONS, type Permission } from "@/lib/permissions";
import { asObject, defined, fail, optionalText, organizationInput, uuid } from "./shared";

export type OrganizationWorkspace = {
  id: string;
  name: string;
  slug: string;
  status: string;
  settings: OrganizationSettings;
  membershipId: string;
  memberId: string | null;
  roleName: string;
  roleSlug: string;
  permissions: Permission[];
};

export type OrganizationSettings = {
  currency: string;
  memberPrefix: string;
  welfareRequiredApprovals: number;
  contactEmail: string;
  contactPhone: string;
  description: string;
  paymentInstructions: string;
};

export type MemberProfile = {
  id: string;
  display_name: string;
  phone: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  avatar_url: string | null;
};

function readSettings(value: unknown): OrganizationSettings {
  const raw = asObject(value);
  const approvals = Number(raw["welfare_required_approvals"] ?? 1);
  return {
    currency: typeof raw["currency"] === "string" ? raw["currency"] : "KES",
    memberPrefix: typeof raw["member_prefix"] === "string" ? raw["member_prefix"] : "MZ",
    welfareRequiredApprovals: Number.isFinite(approvals)
      ? Math.min(Math.max(Math.round(approvals), 1), 5)
      : 1,
    contactEmail: typeof raw["contact_email"] === "string" ? raw["contact_email"] : "",
    contactPhone: typeof raw["contact_phone"] === "string" ? raw["contact_phone"] : "",
    description: typeof raw["description"] === "string" ? raw["description"] : "",
    paymentInstructions:
      typeof raw["payment_instructions"] === "string" ? raw["payment_instructions"] : "",
  };
}

// ---------------------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------------------
export const getMyProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MemberProfile | null> => {
    const { data, error } = await context.supabase
      .from("profiles")
      .select(
        "id, display_name, phone, emergency_contact_name, emergency_contact_phone, avatar_url",
      )
      .eq("id", context.userId)
      .maybeSingle();
    if (error) fail(error, "Your profile could not be loaded.");
    return data;
  });

const profileSchema = z.object({
  displayName: z.string().trim().min(1, "Enter your name.").max(120),
  phone: optionalText(40),
  emergencyContactName: optionalText(120),
  emergencyContactPhone: optionalText(40),
});

export const updateMyProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => profileSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("profiles")
      .update({
        display_name: data.displayName,
        phone: data.phone ?? null,
        emergency_contact_name: data.emergencyContactName ?? null,
        emergency_contact_phone: data.emergencyContactPhone ?? null,
      })
      .eq("id", context.userId);
    if (error) fail(error, "Your profile could not be saved.");
    return { ok: true };
  });

// ---------------------------------------------------------------------------------------
// Organizations
// ---------------------------------------------------------------------------------------
export const listMyOrganizations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<OrganizationWorkspace[]> => {
    const { data, error } = await context.supabase
      .from("organization_memberships")
      .select(
        "id, organization_id, organizations!inner(id, name, slug, status, settings), organization_roles!inner(name, slug, permissions)",
      )
      .eq("profile_id", context.userId)
      .eq("status", "active");
    if (error) fail(error, "Your family workspaces could not be loaded.");

    const organizationIds = (data ?? []).map((row) => row.organization_id);
    const { data: members } = organizationIds.length
      ? await context.supabase
          .from("members")
          .select("id, organization_id")
          .eq("profile_id", context.userId)
          .in("organization_id", organizationIds)
      : { data: [] as { id: string; organization_id: string }[] };

    return (data ?? [])
      .filter((row) => row.organizations.status === "active")
      .map((row) => ({
        id: row.organizations.id,
        name: row.organizations.name,
        slug: row.organizations.slug,
        status: row.organizations.status,
        settings: readSettings(row.organizations.settings),
        membershipId: row.id,
        memberId:
          members?.find((member) => member.organization_id === row.organization_id)?.id ?? null,
        roleName: row.organization_roles.name,
        roleSlug: row.organization_roles.slug,
        permissions: row.organization_roles.permissions.filter((p): p is Permission =>
          (PERMISSIONS as readonly string[]).includes(p),
        ),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens."),
});

export const createOrganization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => createOrganizationSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc("create_organization", {
      org_name: data.name,
      org_slug: data.slug,
    });
    if (error) fail(error, "The family workspace could not be created.");
    const organizationId = asObject(result)["organization_id"];
    if (typeof organizationId !== "string")
      throw new Error("The family workspace could not be created.");
    return { organizationId };
  });

const settingsSchema = z.object({
  organizationId: uuid,
  name: z.string().trim().min(2).max(120),
  memberPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,6}$/, "Use up to 6 letters or numbers."),
  welfareRequiredApprovals: z.number().int().min(1).max(5),
  contactEmail: z.union([z.literal(""), z.string().trim().email().max(255)]),
  contactPhone: z.string().trim().max(40),
  description: z.string().trim().max(1000),
  paymentInstructions: z.string().trim().max(1000),
});

export const updateOrganizationSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => settingsSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: current, error: readError } = await context.supabase
      .from("organizations")
      .select("settings")
      .eq("id", data.organizationId)
      .single();
    if (readError) fail(readError, "Workspace settings could not be loaded.");
    const { data: updated, error } = await context.supabase
      .from("organizations")
      .update({
        name: data.name,
        settings: {
          ...asObject(current.settings),
          member_prefix: data.memberPrefix,
          welfare_required_approvals: data.welfareRequiredApprovals,
          contact_email: data.contactEmail,
          contact_phone: data.contactPhone,
          description: data.description,
          payment_instructions: data.paymentInstructions,
        },
      })
      .eq("id", data.organizationId)
      .select("id")
      .maybeSingle();
    if (error) fail(error, "Workspace settings could not be saved.");
    if (!updated) throw new Error("Your role does not allow changing workspace settings.");
    return { ok: true };
  });

// ---------------------------------------------------------------------------------------
// Dashboard and reporting
// ---------------------------------------------------------------------------------------
const nullableNumber = z.coerce
  .number()
  .nullable()
  .optional()
  .transform((value) => value ?? null);
const summarySchema = z.object({
  activeMembers: z.coerce.number(),
  pendingMembers: z.coerce.number(),
  upcomingEvents: z.coerce.number(),
  openTasks: z.coerce.number(),
  outstandingContributions: nullableNumber,
  overdueContributions: nullableNumber,
  receivedThisMonthKes: nullableNumber,
  spentThisMonthKes: nullableNumber,
  balanceKes: nullableNumber,
  pendingPayments: nullableNumber,
  openWelfareCases: nullableNumber,
});

export type DashboardSummary = z.infer<typeof summarySchema>;

export const getOrganizationSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }): Promise<DashboardSummary> => {
    const { data: summary, error } = await context.supabase.rpc("get_org_dashboard_summary", {
      _organization_id: data.organizationId,
    });
    if (error) fail(error, "The overview could not be loaded.");
    return summarySchema.parse(summary);
  });

export const getFinanceOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput.extend({ months: z.number().int().min(1).max(36).default(12) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase.rpc("get_finance_overview", {
      _organization_id: data.organizationId,
      _months: data.months,
    });
    if (error) fail(error, "The finance overview could not be loaded.");
    return (rows ?? []).map((row) => ({
      month: row.month,
      income: Number(row.income),
      expenses: Number(row.expenses),
    }));
  });

export const listAuditActivity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput.extend({ limit: z.number().int().min(1).max(200).default(50) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("audit_logs")
      .select(
        "id, action, entity_type, entity_id, details, created_at, actor_profile_id, profiles(display_name)",
      )
      .eq("organization_id", data.organizationId)
      .order("created_at", { ascending: false })
      .limit(data.limit);
    if (error) fail(error, "Activity could not be loaded.");
    return (rows ?? []).map((row) => ({
      id: row.id,
      action: row.action,
      entityType: row.entity_type,
      label:
        typeof asObject(row.details)["label"] === "string"
          ? (asObject(row.details)["label"] as string)
          : "",
      actor: row.profiles?.display_name || (row.actor_profile_id ? "A member" : "System"),
      createdAt: row.created_at,
    }));
  });

// ---------------------------------------------------------------------------------------
// People, roles and invitations
// ---------------------------------------------------------------------------------------
export const listPeople = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase.rpc("get_org_people", {
      _organization_id: data.organizationId,
    });
    if (error) fail(error, "People could not be loaded.");
    return rows ?? [];
  });

export const updateMembership = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({
        membershipId: uuid,
        roleId: uuid.optional(),
        status: z.enum(["active", "suspended"]).optional(),
      })
      .refine((value) => value.roleId || value.status, "Nothing to change.")
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("organization_memberships")
      .update(defined({ role_id: data.roleId, status: data.status }))
      .eq("organization_id", data.organizationId)
      .eq("id", data.membershipId)
      .select("id")
      .maybeSingle();
    if (error) fail(error, "The membership could not be updated.");
    if (!row) throw new Error("Your role does not allow changing memberships.");
    return { ok: true };
  });

export const leaveOrganization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("leave_organization", {
      _organization_id: data.organizationId,
    });
    if (error) fail(error, "You could not leave this workspace.");
    return { ok: true };
  });

export const listRoles = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: roles, error } = await context.supabase
      .from("organization_roles")
      .select("id, name, slug, permissions, is_system")
      .eq("organization_id", data.organizationId)
      .order("is_system", { ascending: false })
      .order("name");
    if (error) fail(error, "Roles could not be loaded.");
    return roles ?? [];
  });

const roleSchema = organizationInput.extend({
  name: z.string().trim().min(2).max(60),
  permissions: z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length),
});

export const createRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => roleSchema.parse(input))
  .handler(async ({ data, context }) => {
    const slug =
      data.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 50) || "role";
    const { error } = await context.supabase.from("organization_roles").insert({
      organization_id: data.organizationId,
      name: data.name,
      slug: `${slug}_${crypto.randomUUID().slice(0, 4)}`,
      permissions: [...new Set(data.permissions)],
    });
    if (error) fail(error, "The role could not be created.");
    return { ok: true };
  });

export const updateRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => roleSchema.extend({ roleId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("organization_roles")
      .update({ name: data.name, permissions: [...new Set(data.permissions)] })
      .eq("organization_id", data.organizationId)
      .eq("id", data.roleId)
      .select("id")
      .maybeSingle();
    if (error) fail(error, "The role could not be saved.");
    if (!row) throw new Error("Built-in roles cannot be edited.");
    return { ok: true };
  });

export const deleteRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.extend({ roleId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("organization_roles")
      .delete()
      .eq("organization_id", data.organizationId)
      .eq("id", data.roleId);
    if (error) {
      if (error.code === "23503")
        throw new Error("Move everyone off this role before deleting it.");
      fail(error, "The role could not be deleted.");
    }
    return { ok: true };
  });

export const listInvitations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("invitations")
      .select("id, email, status, expires_at, created_at, accepted_at, organization_roles(name)")
      .eq("organization_id", data.organizationId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) fail(error, "Invitations could not be loaded.");
    return (rows ?? []).map((row) => ({
      id: row.id,
      email: row.email,
      status:
        row.status === "pending" && new Date(row.expires_at).getTime() < Date.now()
          ? "expired"
          : row.status,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
      acceptedAt: row.accepted_at,
      roleName: row.organization_roles?.name ?? "",
    }));
  });

export const createInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({
        email: z.string().trim().toLowerCase().email().max(255),
        roleId: uuid,
        memberId: uuid.optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc(
      "create_invitation",
      defined({
        _organization_id: data.organizationId,
        _email: data.email,
        _role_id: data.roleId,
        _member_id: data.memberId,
      }),
    );
    if (error) fail(error, "The invitation could not be created.");
    const token = asObject(result)["token"];
    if (typeof token !== "string") throw new Error("The invitation could not be created.");
    return { token, expiresAt: String(asObject(result)["expires_at"] ?? "") };
  });

export const revokeInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.extend({ invitationId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("invitations")
      .update({ status: "revoked" })
      .eq("organization_id", data.organizationId)
      .eq("id", data.invitationId)
      .select("id")
      .maybeSingle();
    if (error) fail(error, "The invitation could not be withdrawn.");
    if (!row) throw new Error("Only pending invitations can be withdrawn.");
    return { ok: true };
  });

const tokenSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/, "This invitation link is not valid."),
});

export const getInvitationPreview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => tokenSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: preview, error } = await context.supabase.rpc("get_invitation", {
      _token: data.token,
    });
    if (error) fail(error, "The invitation could not be loaded.");
    if (!preview) return null;
    const value = asObject(preview);
    return {
      organizationName: String(value["organization_name"] ?? ""),
      roleName: String(value["role_name"] ?? ""),
      emailHint: String(value["email_hint"] ?? ""),
      status: String(value["status"] ?? "pending"),
    };
  });

export const acceptInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => tokenSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc("accept_invitation", {
      _token: data.token,
    });
    if (error) fail(error, "The invitation could not be accepted.");
    const organizationId = asObject(result)["organization_id"];
    if (typeof organizationId !== "string")
      throw new Error("The invitation could not be accepted.");
    return { organizationId };
  });
