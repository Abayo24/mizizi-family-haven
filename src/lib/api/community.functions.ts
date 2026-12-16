// Events, tasks, governance (announcements and votes), documents and notifications.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { fail, isoDate, optionalText, organizationInput, uuid } from "./shared";

// ---------------------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------------------
export const eventTypes = ["meeting", "family_event", "fundraiser", "other"] as const;

export const listEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({ scope: z.enum(["upcoming", "past", "all"]).default("upcoming") })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const now = new Date().toISOString();
    let query = context.supabase
      .from("events")
      .select(
        "id, title, event_type, details, location, starts_at, ends_at, status, event_rsvps(profile_id, response)",
      )
      .eq("organization_id", data.organizationId)
      .limit(200);
    if (data.scope === "upcoming")
      query = query.gte("starts_at", now).order("starts_at", { ascending: true });
    else if (data.scope === "past")
      query = query.lt("starts_at", now).order("starts_at", { ascending: false });
    else query = query.order("starts_at", { ascending: false });
    const { data: rows, error } = await query;
    if (error) fail(error, "Events could not be loaded.");
    return (rows ?? []).map(({ event_rsvps, ...event }) => ({
      ...event,
      going: event_rsvps.filter((r) => r.response === "yes").length,
      maybe: event_rsvps.filter((r) => r.response === "maybe").length,
      notGoing: event_rsvps.filter((r) => r.response === "no").length,
      myResponse: event_rsvps.find((r) => r.profile_id === context.userId)?.response ?? null,
    }));
  });

export const createEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({
        title: z.string().trim().min(3).max(160),
        eventType: z.enum(eventTypes),
        details: optionalText(3000),
        location: optionalText(240),
        startsAt: z.string().datetime({ offset: true }),
        endsAt: z.string().datetime({ offset: true }).optional(),
      })
      .refine((v) => !v.endsAt || new Date(v.endsAt) >= new Date(v.startsAt), {
        message: "The end time must be after the start time.",
        path: ["endsAt"],
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("events").insert({
      organization_id: data.organizationId,
      title: data.title,
      event_type: data.eventType,
      details: data.details ?? null,
      location: data.location ?? null,
      starts_at: data.startsAt,
      ends_at: data.endsAt ?? null,
      created_by: context.userId,
    });
    if (error) fail(error, "The event could not be saved.");
    return { ok: true };
  });

export const setEventStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({ eventId: uuid, status: z.enum(["scheduled", "cancelled", "completed"]) })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("events")
      .update({ status: data.status })
      .eq("organization_id", data.organizationId)
      .eq("id", data.eventId)
      .select("id")
      .maybeSingle();
    if (error) fail(error, "The event could not be updated.");
    if (!row) throw new Error("Your role does not allow changing events.");
    return { ok: true };
  });

export const respondToEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({ eventId: uuid, response: z.enum(["yes", "no", "maybe"]) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("respond_to_event", {
      _event_id: data.eventId,
      _response: data.response,
    });
    if (error) fail(error, "Your response could not be saved.");
    return { ok: true };
  });

// ---------------------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------------------
export const taskStatuses = ["open", "in_progress", "done", "cancelled"] as const;

export const listTasks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("tasks")
      .select(
        "id, title, description, assigned_to, due_on, priority, status, created_at, assignee:profiles!tasks_assigned_to_fkey(display_name)",
      )
      .eq("organization_id", data.organizationId)
      .order("status")
      .order("due_on", { ascending: true, nullsFirst: false })
      .limit(300);
    if (error) fail(error, "Tasks could not be loaded.");
    return (rows ?? []).map(({ assignee, ...task }) => ({
      ...task,
      assigneeName: assignee?.display_name ?? null,
    }));
  });

export const createTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({
        title: z.string().trim().min(3).max(180),
        description: optionalText(3000),
        dueOn: isoDate.optional(),
        priority: z.enum(["low", "normal", "high"]),
        assignedTo: uuid.optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("tasks").insert({
      organization_id: data.organizationId,
      title: data.title,
      description: data.description ?? null,
      due_on: data.dueOn ?? null,
      priority: data.priority,
      assigned_to: data.assignedTo ?? null,
      created_by: context.userId,
    });
    if (error) fail(error, "The task could not be saved.");
    return { ok: true };
  });

export const setTaskStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ taskId: uuid, status: z.enum(taskStatuses) }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("set_task_status", {
      _task_id: data.taskId,
      _status: data.status,
    });
    if (error) fail(error, "The task could not be updated.");
    return { ok: true };
  });

export const deleteTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.extend({ taskId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("tasks")
      .delete()
      .eq("organization_id", data.organizationId)
      .eq("id", data.taskId);
    if (error) fail(error, "The task could not be deleted.");
    return { ok: true };
  });

// ---------------------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------------------
export const listAnnouncements = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("announcements")
      .select(
        "id, title, body, audience, status, published_at, created_at, author:profiles!announcements_created_by_fkey(display_name)",
      )
      .eq("organization_id", data.organizationId)
      .neq("status", "archived")
      .order("published_at", { ascending: false, nullsFirst: true })
      .limit(100);
    if (error) fail(error, "Announcements could not be loaded.");
    return (rows ?? []).map(({ author, ...row }) => ({
      ...row,
      authorName: author?.display_name ?? null,
    }));
  });

export const createAnnouncement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({
        title: z.string().trim().min(3).max(160),
        body: z.string().trim().min(3).max(5000),
        audience: z.enum(["all", "leaders"]),
        publish: z.boolean(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("announcements").insert({
      organization_id: data.organizationId,
      title: data.title,
      body: data.body,
      audience: data.audience,
      status: data.publish ? "published" : "draft",
      created_by: context.userId,
    });
    if (error) fail(error, "The announcement could not be saved.");
    return { ok: true };
  });

export const setAnnouncementStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({ announcementId: uuid, status: z.enum(["published", "archived"]) })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("announcements")
      .update({ status: data.status })
      .eq("organization_id", data.organizationId)
      .eq("id", data.announcementId)
      .select("id")
      .maybeSingle();
    if (error) fail(error, "The announcement could not be updated.");
    if (!row) throw new Error("Your role does not allow changing announcements.");
    return { ok: true };
  });

// ---------------------------------------------------------------------------------------
// Polls
// ---------------------------------------------------------------------------------------
export const listPolls = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: polls, error } = await context.supabase
      .from("polls")
      .select("id, title, description, status, closes_at, created_at")
      .eq("organization_id", data.organizationId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) fail(error, "Votes could not be loaded.");
    const results = await Promise.all(
      (polls ?? []).map(async (poll) => {
        const { data: options, error: resultError } = await context.supabase.rpc(
          "get_poll_results",
          { _poll_id: poll.id },
        );
        if (resultError) fail(resultError, "Vote results could not be loaded.");
        const first = options?.[0];
        const closed =
          poll.status === "closed" ||
          (poll.closes_at !== null && new Date(poll.closes_at).getTime() <= Date.now());
        return {
          ...poll,
          closed,
          totalVotes: Number(first?.total_votes ?? 0),
          myOptionId: first?.my_option_id ?? null,
          resultsVisible: Boolean(first?.results_visible),
          options: (options ?? []).map((o) => ({
            id: o.option_id,
            label: o.label,
            votes: o.votes === null ? null : Number(o.votes),
          })),
        };
      }),
    );
    return results;
  });

export const createPoll = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({
        title: z.string().trim().min(3).max(200),
        description: optionalText(3000),
        options: z.array(z.string().trim().min(1).max(200)).min(2).max(10),
        closesAt: z.string().datetime({ offset: true }).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("create_poll", {
      _organization_id: data.organizationId,
      _title: data.title,
      _description: data.description ?? "",
      _options: data.options,
      ...(data.closesAt ? { _closes_at: data.closesAt } : {}),
    });
    if (error) fail(error, "The vote could not be created.");
    return { ok: true };
  });

export const castVote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ pollId: uuid, optionId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("cast_vote", {
      _poll_id: data.pollId,
      _option_id: data.optionId,
    });
    if (error) fail(error, "Your vote could not be recorded.");
    return { ok: true };
  });

export const closePoll = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.extend({ pollId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("polls")
      .update({ status: "closed" })
      .eq("organization_id", data.organizationId)
      .eq("id", data.pollId)
      .select("id")
      .maybeSingle();
    if (error) fail(error, "The vote could not be closed.");
    if (!row) throw new Error("Your role does not allow closing votes.");
    return { ok: true };
  });

// ---------------------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------------------
export const documentMimeTypes = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
] as const;

export const listDocuments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("documents")
      .select(
        "id, title, category, storage_path, mime_type, size_bytes, visibility, created_at, uploader:profiles!documents_uploaded_by_fkey(display_name)",
      )
      .eq("organization_id", data.organizationId)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) fail(error, "Documents could not be loaded.");
    return (rows ?? []).map(({ uploader, ...row }) => ({
      ...row,
      uploaderName: uploader?.display_name ?? null,
    }));
  });

export const createDocumentRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput
      .extend({
        title: z.string().trim().min(2).max(180),
        category: z.string().trim().min(1).max(80),
        storagePath: z.string().min(1).max(512),
        mimeType: z.enum(documentMimeTypes),
        sizeBytes: z
          .number()
          .int()
          .positive()
          .max(20 * 1024 * 1024),
        visibility: z.enum(["leaders", "members"]),
      })
      .superRefine((v, ctx) => {
        if (
          !v.storagePath.startsWith(`${v.organizationId}/${v.visibility}/`) ||
          v.storagePath.includes("..")
        ) {
          ctx.addIssue({
            code: "custom",
            message: "The document path does not match this workspace.",
            path: ["storagePath"],
          });
        }
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("documents").insert({
      organization_id: data.organizationId,
      title: data.title,
      category: data.category,
      storage_path: data.storagePath,
      mime_type: data.mimeType,
      size_bytes: data.sizeBytes,
      visibility: data.visibility,
      uploaded_by: context.userId,
    });
    if (error) {
      // Do not leave an orphaned file behind if the record could not be saved.
      await context.supabase.storage.from("documents").remove([data.storagePath]);
      fail(error, "The document could not be saved.");
    }
    return { ok: true };
  });

export const getDocumentUrl = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.extend({ documentId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: doc, error } = await context.supabase
      .from("documents")
      .select("storage_path")
      .eq("organization_id", data.organizationId)
      .eq("id", data.documentId)
      .maybeSingle();
    if (error || !doc) throw new Error("The document could not be found.");
    const { data: signed, error: signError } = await context.supabase.storage
      .from("documents")
      .createSignedUrl(doc.storage_path, 60);
    if (signError || !signed) throw new Error("The document could not be opened.");
    return { url: signed.signedUrl };
  });

export const deleteDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.extend({ documentId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: doc, error } = await context.supabase
      .from("documents")
      .delete()
      .eq("organization_id", data.organizationId)
      .eq("id", data.documentId)
      .select("storage_path")
      .maybeSingle();
    if (error) fail(error, "The document could not be deleted.");
    if (!doc) throw new Error("Your role does not allow deleting documents.");
    await context.supabase.storage.from("documents").remove([doc.storage_path]);
    return { ok: true };
  });

// ---------------------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------------------
export const listNotifications = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("notifications")
      .select("id, title, body, notification_type, link, read_at, created_at")
      .eq("organization_id", data.organizationId)
      .eq("recipient_profile_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) fail(error, "Notifications could not be loaded.");
    return rows ?? [];
  });

export const countUnreadNotifications = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => organizationInput.parse(input))
  .handler(async ({ data, context }) => {
    const { count, error } = await context.supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", data.organizationId)
      .eq("recipient_profile_id", context.userId)
      .is("read_at", null);
    if (error) return 0;
    return count ?? 0;
  });

export const markNotificationsRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    organizationInput.extend({ notificationId: uuid.optional() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    let query = context.supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("organization_id", data.organizationId)
      .eq("recipient_profile_id", context.userId)
      .is("read_at", null);
    if (data.notificationId) query = query.eq("id", data.notificationId);
    const { error } = await query;
    if (error) fail(error, "Notifications could not be updated.");
    return { ok: true };
  });
