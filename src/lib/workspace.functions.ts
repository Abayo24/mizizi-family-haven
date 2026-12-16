import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const organizationIdSchema = z.string().uuid();

export type OrganizationWorkspace = {
  id: string;
  name: string;
  slug: string;
  status: string;
  roleName: string;
  roleSlug: string;
  permissions: string[];
};

export type MemberProfile = {
  id: string;
  display_name: string;
  phone: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  avatar_url: string | null;
};

export const getMyProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MemberProfile | null> => {
    const { data, error } = await context.supabase
      .from("profiles")
      .select("id, display_name, phone, emergency_contact_name, emergency_contact_phone, avatar_url")
      .eq("id", context.userId)
      .maybeSingle();

    if (error) throw new Error("Your profile could not be loaded.");
    return data;
  });

export const listMyOrganizations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<OrganizationWorkspace[]> => {
    const { data: memberships, error: membershipError } = await context.supabase
      .from("organization_memberships")
      .select("organization_id, role_id")
      .eq("profile_id", context.userId)
      .eq("status", "active");

    if (membershipError) throw new Error("Your family workspaces could not be loaded.");
    if (!memberships?.length) return [];

    const organizationIds = memberships.map((membership) => membership.organization_id);
    const roleIds = memberships.map((membership) => membership.role_id);
    const [organizationResult, roleResult] = await Promise.all([
      context.supabase
        .from("organizations")
        .select("id, name, slug, status")
        .in("id", organizationIds),
      context.supabase
        .from("organization_roles")
        .select("id, name, slug, permissions")
        .in("id", roleIds),
    ]);

    if (organizationResult.error || roleResult.error) {
      throw new Error("Your family workspaces could not be loaded.");
    }

    return (organizationResult.data ?? []).flatMap((organization) => {
      const membership = memberships.find((item) => item.organization_id === organization.id);
      const role = membership
        ? (roleResult.data ?? []).find((item) => item.id === membership.role_id)
        : undefined;
      if (!membership || !role) return [];

      return [{
        ...organization,
        roleName: role.name,
        roleSlug: role.slug,
        permissions: role.permissions,
      }];
    });
  });

const createOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(1).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});

export const createOrganization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => createOrganizationSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc("create_organization", {
      org_name: data.name,
      org_slug: data.slug,
    });

    if (error) throw new Error("The family workspace could not be created. Check its address and try again.");
    if (typeof result !== "object" || result === null || Array.isArray(result)) {
      throw new Error("The family workspace could not be created.");
    }
    const organizationId = result["organization_id"];
    if (typeof organizationId !== "string") {
      throw new Error("The family workspace could not be created.");
    }
    return { organizationId };
  });

const summarySchema = z.object({
  activeMembers: z.number().nullable(),
  pendingMembers: z.number().nullable(),
  outstandingContributions: z.number().nullable(),
  receivedThisMonthKes: z.number().nullable(),
  openWelfareCases: z.number().nullable(),
  openTasks: z.number().nullable(),
  upcomingEvents: z.number().nullable(),
});

export type DashboardSummary = z.infer<typeof summarySchema>;

export const getOrganizationSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ organizationId: organizationIdSchema }).parse(input))
  .handler(async ({ data, context }): Promise<DashboardSummary> => {
    const { data: summary, error } = await context.supabase.rpc("get_org_dashboard_summary", {
      _organization_id: data.organizationId,
    });
    if (error) throw new Error("The organization overview could not be loaded.");
    return summarySchema.parse(summary);
  });

const memberFields =
  "id, membership_number, full_name, email, phone, family_branch, status, joined_on, created_at" as const;

export const listMembers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ organizationId: organizationIdSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: members, error } = await context.supabase
      .from("members")
      .select(memberFields)
      .eq("organization_id", data.organizationId)
      .order("created_at", { ascending: false })
      .limit(250);

    if (error) throw new Error("The member directory could not be loaded.");
    return members ?? [];
  });

const createMemberSchema = z.object({
  organizationId: organizationIdSchema,
  fullName: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(255).optional(),
  phone: z.string().trim().max(40).optional(),
  familyBranch: z.string().trim().max(120).optional(),
});

export const createMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => createMemberSchema.parse(input))
  .handler(async ({ data, context }) => {
    const membershipNumber = `MZ-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const { data: member, error } = await context.supabase
      .from("members")
      .insert({
        organization_id: data.organizationId,
        membership_number: membershipNumber,
        full_name: data.fullName,
        email: data.email ?? null,
        phone: data.phone ?? null,
        family_branch: data.familyBranch ?? null,
        added_by: context.userId,
        status: "pending",
      })
      .select(memberFields)
      .single();

    if (error || !member) throw new Error("The member could not be added.");
    return member;
  });

export const updateMemberStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    organizationId: organizationIdSchema,
    memberId: z.string().uuid(),
    status: z.enum(["active", "suspended", "archived"]),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: member, error } = await context.supabase
      .from("members")
      .update({ status: data.status })
      .eq("organization_id", data.organizationId)
      .eq("id", data.memberId)
      .select("id, status")
      .maybeSingle();

    if (error || !member) throw new Error("The member status could not be changed.");
    return member;
  });

export const listContributionPlans = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ organizationId: organizationIdSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: plans, error } = await context.supabase
      .from("contribution_plans")
      .select("id, name, category, frequency, amount, currency, due_day, is_active, created_at")
      .eq("organization_id", data.organizationId)
      .order("created_at", { ascending: false });
    if (error) throw new Error("Contribution plans could not be loaded.");
    return plans ?? [];
  });

export const listContributionObligations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ organizationId: organizationIdSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: obligations, error } = await context.supabase.rpc("get_contribution_obligations", {
      _organization_id: data.organizationId,
    });
    if (error) throw new Error("Contribution obligations could not be loaded.");
    return obligations ?? [];
  });

export const listContributionMemberOptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ organizationId: organizationIdSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: members, error } = await context.supabase.rpc("get_contribution_member_options", {
      _organization_id: data.organizationId,
    });
    if (error) return [];
    return members ?? [];
  });

const contributionPlanSchema = z.object({
  organizationId: organizationIdSchema,
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(1).max(80),
  frequency: z.enum(["monthly", "quarterly", "annual", "one_time", "special"]),
  amount: z.number().min(0).max(100_000_000),
  dueDay: z.number().int().min(1).max(31).optional(),
});

export const createContributionPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => contributionPlanSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: plan, error } = await context.supabase
      .from("contribution_plans")
      .insert({
        organization_id: data.organizationId,
        name: data.name,
        category: data.category,
        frequency: data.frequency,
        amount: data.amount,
        due_day: data.dueDay ?? null,
        created_by: context.userId,
      })
      .select("id, name, category, frequency, amount, currency, due_day, is_active, created_at")
      .single();
    if (error || !plan) throw new Error("The contribution plan could not be saved.");
    return plan;
  });

const createObligationSchema = z.object({
  organizationId: organizationIdSchema,
  memberId: z.string().uuid(),
  planId: z.string().uuid().optional(),
  description: z.string().trim().min(2).max(180),
  dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amountDue: z.number().min(0).max(100_000_000),
});

export const createContributionObligation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => createObligationSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: obligation, error } = await context.supabase
      .from("contribution_obligations")
      .insert({
        organization_id: data.organizationId,
        member_id: data.memberId,
        ...(data.planId ? { plan_id: data.planId } : {}),
        description: data.description,
        due_on: data.dueOn,
        amount_due: data.amountDue,
        created_by: context.userId,
      })
      .select("id")
      .single();
    if (error || !obligation) throw new Error("The contribution obligation could not be created.");
    return obligation;
  });

export const listWelfareQueue = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ organizationId: organizationIdSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: applications, error } = await context.supabase.rpc("get_welfare_queue", {
      _organization_id: data.organizationId,
    });
    if (error) throw new Error("Welfare applications could not be loaded.");
    return applications ?? [];
  });

const reviewSchema = z.object({
  organizationId: organizationIdSchema,
  applicationId: z.string().uuid(),
  decision: z.enum(["approved", "rejected", "request_info"]),
  reason: z.string().trim().min(3).max(2000),
  approvedAmount: z.number().positive().max(100_000_000).optional(),
}).superRefine((input, context) => {
  if (input.decision === "approved" && input.approvedAmount === undefined) {
    context.addIssue({ code: "custom", message: "Enter the amount to approve.", path: ["approvedAmount"] });
  }
  if (input.decision !== "approved" && input.approvedAmount !== undefined) {
    context.addIssue({ code: "custom", message: "An amount is only used for approval.", path: ["approvedAmount"] });
  }
});

export const reviewWelfareApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => reviewSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc("review_welfare_application", {
      application_id: data.applicationId,
      decision: data.decision,
      decision_reason: data.reason,
      ...(data.approvedAmount === undefined ? {} : { approved_amount: data.approvedAmount }),
    });
    if (error) throw new Error("The welfare decision could not be recorded.");
    return result;
  });

export const listEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ organizationId: organizationIdSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: events, error } = await context.supabase
      .from("events")
      .select("id, title, event_type, details, location, starts_at, ends_at, status")
      .eq("organization_id", data.organizationId)
      .order("starts_at", { ascending: true })
      .limit(100);
    if (error) throw new Error("Family events could not be loaded.");
    return events ?? [];
  });

const createEventSchema = z.object({
  organizationId: organizationIdSchema,
  title: z.string().trim().min(3).max(160),
  eventType: z.enum(["meeting", "family_event", "fundraiser", "other"]),
  details: z.string().trim().max(3000).optional(),
  location: z.string().trim().max(240).optional(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().optional(),
}).superRefine((input, context) => {
  if (input.endsAt && new Date(input.endsAt).getTime() < new Date(input.startsAt).getTime()) {
    context.addIssue({ code: "custom", message: "The end time must be after the start time.", path: ["endsAt"] });
  }
});

export const createEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => createEventSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: event, error } = await context.supabase
      .from("events")
      .insert({
        organization_id: data.organizationId,
        title: data.title,
        event_type: data.eventType,
        details: data.details ?? null,
        location: data.location ?? null,
        starts_at: data.startsAt,
        ends_at: data.endsAt ?? null,
        created_by: context.userId,
      })
      .select("id, title")
      .single();
    if (error || !event) throw new Error("The family event could not be saved.");
    return event;
  });

export const listTasks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ organizationId: organizationIdSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: tasks, error } = await context.supabase
      .from("tasks")
      .select("id, title, description, assigned_to, due_on, priority, status, created_at")
      .eq("organization_id", data.organizationId)
      .order("due_on", { ascending: true })
      .limit(150);
    if (error) throw new Error("Leadership tasks could not be loaded.");
    return tasks ?? [];
  });

const createTaskSchema = z.object({
  organizationId: organizationIdSchema,
  title: z.string().trim().min(3).max(180),
  description: z.string().trim().max(3000).optional(),
  dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  priority: z.enum(["low", "normal", "high"]),
});

export const createTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => createTaskSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: task, error } = await context.supabase
      .from("tasks")
      .insert({
        organization_id: data.organizationId,
        title: data.title,
        description: data.description ?? null,
        due_on: data.dueOn ?? null,
        priority: data.priority,
        created_by: context.userId,
      })
      .select("id, title")
      .single();
    if (error || !task) throw new Error("The task could not be saved.");
    return task;
  });

export const updateTaskStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    organizationId: organizationIdSchema,
    taskId: z.string().uuid(),
    status: z.enum(["open", "in_progress", "done", "cancelled"]),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: task, error } = await context.supabase
      .from("tasks")
      .update({ status: data.status })
      .eq("organization_id", data.organizationId)
      .eq("id", data.taskId)
      .select("id, status")
      .maybeSingle();
    if (error || !task) throw new Error("The task status could not be changed.");
    return task;
  });

export const listPayments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ organizationId: organizationIdSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: payments, error } = await context.supabase
      .from("payments")
      .select("id, amount, currency, method, status, receipt_reference, verified_at, created_at")
      .eq("organization_id", data.organizationId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error("Payment records could not be loaded.");
    return payments ?? [];
  });

export const listDocuments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ organizationId: organizationIdSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: documents, error } = await context.supabase
      .from("documents")
      .select("id, title, category, storage_path, mime_type, version_number, visibility, created_at")
      .eq("organization_id", data.organizationId)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error("Family documents could not be loaded.");
    return documents ?? [];
  });

const createDocumentSchema = z.object({
  organizationId: organizationIdSchema,
  title: z.string().trim().min(2).max(180),
  category: z.string().trim().min(1).max(80),
  storagePath: z.string().min(1).max(512),
  mimeType: z.enum([
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ]),
  visibility: z.enum(["leaders", "members"]),
}).superRefine((input, context) => {
  if (!input.storagePath.startsWith(`${input.organizationId}/${input.visibility}/`) || input.storagePath.includes("..")) {
    context.addIssue({ code: "custom", message: "The document path does not match this organization.", path: ["storagePath"] });
  }
});

export const createDocumentRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => createDocumentSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: document, error } = await context.supabase
      .from("documents")
      .insert({
        organization_id: data.organizationId,
        title: data.title,
        category: data.category,
        storage_path: data.storagePath,
        mime_type: data.mimeType,
        visibility: data.visibility,
        uploaded_by: context.userId,
      })
      .select("id, title")
      .single();
    if (error || !document) throw new Error("The document record could not be saved.");
    return document;
  });

export const listNotifications = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ organizationId: organizationIdSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: notifications, error } = await context.supabase
      .from("notifications")
      .select("id, title, body, notification_type, read_at, created_at")
      .eq("organization_id", data.organizationId)
      .eq("recipient_profile_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error("Notifications could not be loaded.");
    return notifications ?? [];
  });

export const markNotificationRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ organizationId: organizationIdSchema, notificationId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("organization_id", data.organizationId)
      .eq("recipient_profile_id", context.userId)
      .eq("id", data.notificationId);
    if (error) throw new Error("The notification could not be marked as read.");
    return { ok: true };
  });

export const listOrganizationRoles = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ organizationId: organizationIdSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: roles, error } = await context.supabase
      .from("organization_roles")
      .select("id, name, slug, permissions, is_system")
      .eq("organization_id", data.organizationId)
      .order("name");
    if (error) throw new Error("Organization roles could not be loaded.");
    return roles ?? [];
  });

export const listAuditActivity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ organizationId: organizationIdSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: activity, error } = await context.supabase
      .from("audit_logs")
      .select("id, action, entity_type, details, created_at")
      .eq("organization_id", data.organizationId)
      .order("created_at", { ascending: false })
      .limit(8);
    if (error) return [];
    return activity ?? [];
  });