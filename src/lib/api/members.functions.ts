import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { fail, isoDate, optionalText, organizationInput, uuid } from "./shared";

const memberFields =
  "id, membership_number, full_name, email, phone, family_branch, relationship, status, joined_on, profile_id, created_at" as const;

export const memberStatuses = ["pending", "active", "suspended", "archived", "deceased"] as const;

export const listMembers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: members, error } = await context.supabase
      .from("members")
      .select(memberFields)
      .eq("organization_id", data.organizationId)
      .order("full_name")
      .limit(2000);
    if (error) fail(error, "The member directory could not be loaded.");
    return members ?? [];
  });

const memberDetails = {
  fullName: z.string().trim().min(2, "Enter the member's full name.").max(160),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Enter a valid email address.")
    .max(255)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  phone: optionalText(40),
  familyBranch: optionalText(120),
  relationship: optionalText(120),
  joinedOn: isoDate.optional(),
};

export const createMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({ ...memberDetails, status: z.enum(["pending", "active"]).default("active") })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: member, error } = await context.supabase
      .from("members")
      .insert({
        organization_id: data.organizationId,
        full_name: data.fullName,
        email: data.email ?? null,
        phone: data.phone ?? null,
        family_branch: data.familyBranch ?? null,
        relationship: data.relationship ?? null,
        status: data.status,
        ...(data.joinedOn ? { joined_on: data.joinedOn } : {}),
        added_by: context.userId,
      })
      .select(memberFields)
      .single();
    if (error) fail(error, "The member could not be added.");
    return member;
  });

export const updateMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput.extend({ memberId: uuid, ...memberDetails }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: member, error } = await context.supabase
      .from("members")
      .update({
        full_name: data.fullName,
        email: data.email ?? null,
        phone: data.phone ?? null,
        family_branch: data.familyBranch ?? null,
        relationship: data.relationship ?? null,
        ...(data.joinedOn ? { joined_on: data.joinedOn } : {}),
      })
      .eq("organization_id", data.organizationId)
      .eq("id", data.memberId)
      .select("id")
      .maybeSingle();
    if (error) fail(error, "The member could not be updated.");
    if (!member) throw new Error("Your role does not allow editing members.");
    return member;
  });

export const updateMemberStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput.extend({ memberId: uuid, status: z.enum(memberStatuses) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: member, error } = await context.supabase
      .from("members")
      .update({ status: data.status })
      .eq("organization_id", data.organizationId)
      .eq("id", data.memberId)
      .select("id, status")
      .maybeSingle();
    if (error) fail(error, "The member status could not be changed.");
    if (!member) throw new Error("Your role does not allow changing member status.");
    return member;
  });
