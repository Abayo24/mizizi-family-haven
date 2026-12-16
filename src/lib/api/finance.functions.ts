import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { toCsv } from "@/lib/csv";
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

export const expenseCategories = ["event", "administration", "investment", "other"] as const;

const paymentSelect =
  "id, member_id, obligation_id, amount, currency, method, status, provider_reference, receipt_reference, paid_on, notes, status_reason, verified_at, created_at, members(full_name, membership_number), contribution_obligations(description)" as const;

export const listPayments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({
        status: z.enum(["all", "pending", "verified", "rejected", "reversed"]).default("all"),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    let query = context.supabase
      .from("payments")
      .select(paymentSelect)
      .eq("organization_id", data.organizationId)
      .order("created_at", { ascending: false })
      .limit(500);
    if (data.status !== "all") query = query.eq("status", data.status);
    const { data: rows, error } = await query;
    if (error) fail(error, "Payments could not be loaded.");
    return rows ?? [];
  });

const paymentDetails = {
  amount: money,
  method: z.enum(paymentMethods),
  paidOn: isoDate,
  providerReference: optionalText(64),
  obligationId: uuid.optional(),
  notes: optionalText(1000),
};

export const recordPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({ ...paymentDetails, memberId: uuid, markVerified: z.boolean().default(false) })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc(
      "record_payment",
      defined({
        _organization_id: data.organizationId,
        _member_id: data.memberId,
        _amount: data.amount,
        _method: data.method,
        _paid_on: data.paidOn,
        _provider_reference: data.providerReference,
        _obligation_id: data.obligationId,
        _notes: data.notes,
        _mark_verified: data.markVerified,
      }),
    );
    if (error) fail(error, "The payment could not be recorded.");
    const value = asObject(result);
    return {
      id: String(value["id"]),
      status: String(value["status"]),
      receiptReference: (value["receipt_reference"] as string | null) ?? null,
    };
  });

export const submitMyPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({
        ...paymentDetails,
        method: z.enum(["mpesa", "bank", "other"]),
        providerReference: z.string().trim().min(3).max(64),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc(
      "submit_my_payment",
      defined({
        _organization_id: data.organizationId,
        _amount: data.amount,
        _method: data.method,
        _paid_on: data.paidOn,
        _provider_reference: data.providerReference,
        _obligation_id: data.obligationId,
        _notes: data.notes,
      }),
    );
    if (error) fail(error, "Your payment could not be submitted.");
    return { ok: true };
  });

export const verifyPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ paymentId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc("verify_payment", {
      _payment_id: data.paymentId,
    });
    if (error) fail(error, "The payment could not be verified.");
    return { receiptReference: String(asObject(result)["receipt_reference"] ?? "") };
  });

const reasonInput = z.object({
  id: uuid,
  reason: z.string().trim().min(3, "Give a reason.").max(1000),
});

export const rejectPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => reasonInput.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("reject_payment", {
      _payment_id: data.id,
      _reason: data.reason,
    });
    if (error) fail(error, "The payment could not be rejected.");
    return { ok: true };
  });

export const reversePayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => reasonInput.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("reverse_payment", {
      _payment_id: data.id,
      _reason: data.reason,
    });
    if (error) fail(error, "The payment could not be reversed.");
    return { ok: true };
  });

export const listExpenses = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("expenses")
      .select(
        "id, category, description, amount, currency, method, reference, paid_on, status, status_reason, welfare_application_id, created_at",
      )
      .eq("organization_id", data.organizationId)
      .order("paid_on", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) fail(error, "Expenses could not be loaded.");
    return rows ?? [];
  });

export const recordExpense = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({
        category: z.enum(expenseCategories),
        description: z.string().trim().min(2).max(240),
        amount: money,
        method: z.enum(paymentMethods),
        reference: optionalText(64),
        paidOn: isoDate,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("expenses").insert({
      organization_id: data.organizationId,
      category: data.category,
      description: data.description,
      amount: data.amount,
      method: data.method,
      reference: data.reference?.toUpperCase() ?? null,
      paid_on: data.paidOn,
      recorded_by: context.userId,
    });
    if (error) fail(error, "The expense could not be recorded.");
    return { ok: true };
  });

export const reverseExpense = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => reasonInput.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("reverse_expense", {
      _expense_id: data.id,
      _reason: data.reason,
    });
    if (error) fail(error, "The expense could not be reversed.");
    return { ok: true };
  });

/** A CSV ledger of verified income and recorded expenses for a date range. */
export const exportLedgerCsv = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.extend({ from: isoDate, to: isoDate }).parse(input))
  .handler(async ({ data, context }) => {
    const [payments, expenses] = await Promise.all([
      context.supabase
        .from("payments")
        .select(
          "paid_on, amount, method, provider_reference, receipt_reference, members(full_name, membership_number), contribution_obligations(description)",
        )
        .eq("organization_id", data.organizationId)
        .eq("status", "verified")
        .gte("paid_on", data.from)
        .lte("paid_on", data.to)
        .order("paid_on"),
      context.supabase
        .from("expenses")
        .select("paid_on, amount, method, reference, category, description")
        .eq("organization_id", data.organizationId)
        .eq("status", "recorded")
        .gte("paid_on", data.from)
        .lte("paid_on", data.to)
        .order("paid_on"),
    ]);
    if (payments.error) fail(payments.error, "The ledger could not be exported.");
    if (expenses.error) fail(expenses.error, "The ledger could not be exported.");

    const rows = [
      ...(payments.data ?? []).map((p) => ({
        date: p.paid_on,
        type: "Income",
        category: "Contribution",
        description: p.contribution_obligations?.description ?? "Payment",
        party: p.members ? `${p.members.full_name} (${p.members.membership_number})` : "",
        method: p.method,
        reference: p.provider_reference ?? "",
        receipt: p.receipt_reference ?? "",
        amount_in: Number(p.amount).toFixed(2),
        amount_out: "",
      })),
      ...(expenses.data ?? []).map((e) => ({
        date: e.paid_on,
        type: "Expense",
        category: e.category,
        description: e.description,
        party: "",
        method: e.method,
        reference: e.reference ?? "",
        receipt: "",
        amount_in: "",
        amount_out: Number(e.amount).toFixed(2),
      })),
    ].sort((a, b) => a.date.localeCompare(b.date));

    return toCsv(rows, [
      ["date", "Date"],
      ["type", "Type"],
      ["category", "Category"],
      ["description", "Description"],
      ["party", "Member"],
      ["method", "Method"],
      ["reference", "Reference"],
      ["receipt", "Receipt"],
      ["amount_in", "Money in (KES)"],
      ["amount_out", "Money out (KES)"],
    ]);
  });
