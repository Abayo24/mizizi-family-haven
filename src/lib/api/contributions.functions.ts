import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { defined, fail, isoDate, organizationInput, uuid } from "./shared";

const planFields =
  "id, name, category, frequency, amount, currency, due_day, is_active, created_at" as const;
export const planFrequencies = ["monthly", "quarterly", "annual", "one_time", "special"] as const;

export const listContributionPlans = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: plans, error } = await context.supabase
      .from("contribution_plans")
      .select(planFields)
      .eq("organization_id", data.organizationId)
      .order("is_active", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) fail(error, "Contribution plans could not be loaded.");
    return plans ?? [];
  });

export const createContributionPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({
        name: z.string().trim().min(2).max(120),
        category: z.string().trim().min(1).max(80),
        frequency: z.enum(planFrequencies),
        amount: z.number().min(0).max(100_000_000),
        dueDay: z.number().int().min(1).max(31).optional(),
      })
      .parse(input),
  )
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
      .select(planFields)
      .single();
    if (error) fail(error, "The contribution plan could not be saved.");
    return plan;
  });

export const setContributionPlanActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput.extend({ planId: uuid, isActive: z.boolean() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: plan, error } = await context.supabase
      .from("contribution_plans")
      .update({ is_active: data.isActive })
      .eq("organization_id", data.organizationId)
      .eq("id", data.planId)
      .select("id")
      .maybeSingle();
    if (error) fail(error, "The plan could not be updated.");
    if (!plan) throw new Error("Your role does not allow changing contribution plans.");
    return { ok: true };
  });

export const generatePlanObligations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        planId: uuid,
        dueOn: isoDate,
        description: z.string().trim().min(2).max(180),
        periodStart: isoDate.optional(),
        periodEnd: isoDate.optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: count, error } = await context.supabase.rpc(
      "generate_plan_obligations",
      defined({
        _plan_id: data.planId,
        _due_on: data.dueOn,
        _description: data.description,
        _period_start: data.periodStart,
        _period_end: data.periodEnd,
      }),
    );
    if (error) fail(error, "Contributions could not be generated.");
    return { created: Number(count ?? 0) };
  });

const obligationSelect =
  "id, member_id, plan_id, description, due_on, amount_due, amount_paid, status, waiver_reason, created_at, members(full_name, membership_number), contribution_plans(name)" as const;

export const listContributionObligations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({
        status: z.enum(["all", "unpaid", "paid", "waived"]).default("all"),
        memberId: uuid.optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    let query = context.supabase
      .from("contribution_obligations")
      .select(obligationSelect)
      .eq("organization_id", data.organizationId)
      .order("due_on", { ascending: false })
      .limit(1000);
    if (data.status === "unpaid") query = query.in("status", ["pending", "partial"]);
    if (data.status === "paid") query = query.eq("status", "paid");
    if (data.status === "waived") query = query.eq("status", "waived");
    if (data.memberId) query = query.eq("member_id", data.memberId);
    const { data: rows, error } = await query;
    if (error) fail(error, "Contributions could not be loaded.");
    return rows ?? [];
  });

export const createContributionObligation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({
        memberId: uuid,
        planId: uuid.optional(),
        description: z.string().trim().min(2).max(180),
        dueOn: isoDate,
        amountDue: z.number().min(0).max(100_000_000),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: obligation, error } = await context.supabase
      .from("contribution_obligations")
      .insert({
        organization_id: data.organizationId,
        member_id: data.memberId,
        plan_id: data.planId ?? null,
        description: data.description,
        due_on: data.dueOn,
        amount_due: data.amountDue,
        created_by: context.userId,
      })
      .select("id")
      .single();
    if (error) fail(error, "The contribution could not be recorded.");
    return obligation;
  });

export const waiveObligation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({ obligationId: uuid, reason: z.string().trim().min(3).max(500) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("waive_obligation", {
      _obligation_id: data.obligationId,
      _reason: data.reason,
    });
    if (error) fail(error, "The contribution could not be waived.");
    return { ok: true };
  });

/** The signed-in person's own dues, payments and welfare requests in one workspace. */
export const getMyAccount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: member, error: memberError } = await context.supabase
      .from("members")
      .select("id, full_name, membership_number, status, joined_on, family_branch")
      .eq("organization_id", data.organizationId)
      .eq("profile_id", context.userId)
      .maybeSingle();
    if (memberError) fail(memberError, "Your account could not be loaded.");
    if (!member) return { member: null, obligations: [], payments: [], welfare: [] };

    const [obligations, payments, welfare] = await Promise.all([
      context.supabase
        .from("contribution_obligations")
        .select("id, description, due_on, amount_due, amount_paid, status, waiver_reason")
        .eq("organization_id", data.organizationId)
        .eq("member_id", member.id)
        .order("due_on", { ascending: false })
        .limit(200),
      context.supabase
        .from("payments")
        .select(
          "id, amount, method, status, provider_reference, receipt_reference, paid_on, status_reason, obligation_id, created_at",
        )
        .eq("organization_id", data.organizationId)
        .eq("member_id", member.id)
        .order("created_at", { ascending: false })
        .limit(200),
      context.supabase
        .from("welfare_applications")
        .select(
          "id, reference_number, title, status, amount_requested, amount_approved, submitted_at, welfare_categories(name)",
        )
        .eq("organization_id", data.organizationId)
        .eq("applicant_member_id", member.id)
        .order("submitted_at", { ascending: false })
        .limit(100),
    ]);
    if (obligations.error) fail(obligations.error, "Your contributions could not be loaded.");
    if (payments.error) fail(payments.error, "Your payments could not be loaded.");
    if (welfare.error) fail(welfare.error, "Your welfare requests could not be loaded.");
    return {
      member,
      obligations: obligations.data ?? [],
      payments: payments.data ?? [],
      welfare: welfare.data ?? [],
    };
  });
