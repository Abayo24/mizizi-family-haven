import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  asObject,
  defined,
  fail,
  isoDate,
  money,
  optionalText,
  organizationInput,
  paymentMethods,
  uuid,
} from "./shared";

export const welfarePriorities = ["low", "normal", "high", "urgent"] as const;

export const listWelfareCategories = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("welfare_categories")
      .select("id, name, description, max_amount, requires_documents, is_active")
      .eq("organization_id", data.organizationId)
      .order("name");
    if (error) fail(error, "Welfare categories could not be loaded.");
    return rows ?? [];
  });

const categorySchema = {
  name: z.string().trim().min(2).max(80),
  description: optionalText(500),
  maxAmount: money.optional(),
  requiresDocuments: z.boolean().default(false),
};

export const createWelfareCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.extend(categorySchema).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("welfare_categories").insert({
      organization_id: data.organizationId,
      name: data.name,
      description: data.description ?? null,
      max_amount: data.maxAmount ?? null,
      requires_documents: data.requiresDocuments,
    });
    if (error) fail(error, "The category could not be saved.");
    return { ok: true };
  });

export const setWelfareCategoryActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput.extend({ categoryId: uuid, isActive: z.boolean() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("welfare_categories")
      .update({ is_active: data.isActive })
      .eq("organization_id", data.organizationId)
      .eq("id", data.categoryId)
      .select("id")
      .maybeSingle();
    if (error) fail(error, "The category could not be updated.");
    if (!row) throw new Error("Your role does not allow changing welfare categories.");
    return { ok: true };
  });

const applicationSelect =
  "id, reference_number, title, description, status, priority, amount_requested, amount_approved, submitted_at, decided_at, applicant_member_id, members(full_name, membership_number, phone), welfare_categories(name, max_amount, requires_documents)" as const;

export const listWelfareApplications = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({ view: z.enum(["open", "closed", "all"]).default("open") })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    let query = context.supabase
      .from("welfare_applications")
      .select(applicationSelect)
      .eq("organization_id", data.organizationId)
      .order("submitted_at", { ascending: false })
      .limit(300);
    if (data.view === "open")
      query = query.in("status", ["submitted", "under_review", "info_requested", "approved"]);
    if (data.view === "closed") query = query.in("status", ["rejected", "disbursed", "closed"]);
    const { data: rows, error } = await query;
    if (error) fail(error, "Welfare requests could not be loaded.");
    return rows ?? [];
  });

export const getWelfareApplication = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.extend({ applicationId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: application, error } = await context.supabase
      .from("welfare_applications")
      .select(applicationSelect)
      .eq("organization_id", data.organizationId)
      .eq("id", data.applicationId)
      .maybeSingle();
    if (error) fail(error, "The welfare request could not be loaded.");
    if (!application) return null;

    const [approvals, disbursements, files] = await Promise.all([
      context.supabase
        .from("welfare_approvals")
        .select("id, decision, reason, amount_approved, created_at, profiles(display_name)")
        .eq("application_id", data.applicationId)
        .order("created_at"),
      context.supabase
        .from("expenses")
        .select("id, amount, method, reference, paid_on, status")
        .eq("welfare_application_id", data.applicationId)
        .order("paid_on"),
      context.supabase.storage
        .from("welfare-attachments")
        .list(`${data.organizationId}/${data.applicationId}`, { limit: 50 }),
    ]);
    return {
      application,
      approvals: (approvals.data ?? []).map((a) => ({
        ...a,
        reviewer: a.profiles?.display_name || "Officer",
      })),
      // Disbursements are only visible to finance roles; others simply see none.
      disbursements: disbursements.data ?? [],
      files: (files.data ?? [])
        .filter((file) => file.name && !file.name.startsWith("."))
        .map((file) => ({
          name: file.name,
          path: `${data.organizationId}/${data.applicationId}/${file.name}`,
        })),
    };
  });

export const submitWelfareApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({
        title: z.string().trim().min(3).max(160),
        description: z
          .string()
          .trim()
          .min(10, "Describe the situation in at least 10 characters.")
          .max(5000),
        amountRequested: money.optional(),
        categoryId: uuid.optional(),
        priority: z.enum(welfarePriorities).default("normal"),
        applicantMemberId: uuid.optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc(
      "submit_welfare_application",
      defined({
        _organization_id: data.organizationId,
        _title: data.title,
        _description: data.description,
        _amount_requested: data.amountRequested,
        _category_id: data.categoryId,
        _priority: data.priority,
        _applicant_member_id: data.applicantMemberId,
      }),
    );
    if (error) fail(error, "Your welfare request could not be submitted.");
    const value = asObject(result);
    return { id: String(value["id"]), referenceNumber: String(value["reference_number"]) };
  });

export const reviewWelfareApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        applicationId: uuid,
        decision: z.enum(["approved", "rejected", "request_info"]),
        reason: z.string().trim().min(3, "Record a reason for the decision.").max(2000),
        approvedAmount: money.optional(),
      })
      .superRefine((value, ctx) => {
        if (value.decision === "approved" && value.approvedAmount === undefined) {
          ctx.addIssue({
            code: "custom",
            message: "Enter the amount to approve.",
            path: ["approvedAmount"],
          });
        }
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc(
      "review_welfare_application",
      defined({
        application_id: data.applicationId,
        decision: data.decision,
        decision_reason: data.reason,
        approved_amount: data.decision === "approved" ? data.approvedAmount : undefined,
      }),
    );
    if (error) fail(error, "The decision could not be recorded.");
    const value = asObject(result);
    return {
      status: String(value["status"]),
      approvals: Number(value["approvals"] ?? 0),
      required: Number(value["required"] ?? 1),
    };
  });

export const resubmitWelfareApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({ applicationId: uuid, information: z.string().trim().min(3).max(3000) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("resubmit_welfare_application", {
      _application_id: data.applicationId,
      _additional_information: data.information,
    });
    if (error) fail(error, "The information could not be sent.");
    return { ok: true };
  });

export const withdrawWelfareApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ applicationId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("withdraw_welfare_application", {
      _application_id: data.applicationId,
    });
    if (error) fail(error, "The request could not be withdrawn.");
    return { ok: true };
  });

export const disburseWelfare = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        applicationId: uuid,
        amount: money,
        method: z.enum(paymentMethods),
        paidOn: isoDate,
        reference: optionalText(64),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc(
      "disburse_welfare",
      defined({
        _application_id: data.applicationId,
        _amount: data.amount,
        _method: data.method,
        _paid_on: data.paidOn,
        _reference: data.reference,
      }),
    );
    if (error) fail(error, "The disbursement could not be recorded.");
    return { status: String(asObject(result)["status"]) };
  });

/** Short-lived download link for a welfare attachment; storage policies decide access. */
export const getWelfareFileUrl = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        path: z
          .string()
          .min(3)
          .max(512)
          .refine((value) => !value.includes(".."), "Invalid file path."),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: signed, error } = await context.supabase.storage
      .from("welfare-attachments")
      .createSignedUrl(data.path, 60);
    if (error || !signed) throw new Error("The file could not be opened.");
    return { url: signed.signedUrl };
  });
