import { z } from "zod";

/** Shape of errors returned by supabase-js (PostgREST / storage). */
type SupabaseError = { code?: string; message: string; details?: string | null } | null | undefined;

const PERMISSION_MESSAGE = "Your role does not allow this action.";

/**
 * Turn a database error into a message that is safe and useful to show to a person.
 * Workflow functions raise SQLSTATE P0001 (or 42501 for authorization) with readable text;
 * anything else is logged on the server and replaced with the fallback.
 */
export function toUserMessage(error: SupabaseError, fallback: string): string {
  if (!error) return fallback;
  const code = error.code ?? "";
  const message = error.message ?? "";
  if (code === "P0001") return message;
  if (code === "42501") {
    if (/row-level security|permission denied/i.test(message)) return PERMISSION_MESSAGE;
    return message || PERMISSION_MESSAGE;
  }
  if (code === "23514" && /^At least one active member/.test(message)) return message;
  if (code === "23505") return "That record already exists.";
  if (code === "23514" || code === "22P02" || code === "23502")
    return "Some of the details are not valid. Check them and try again.";
  if (code === "PGRST116") return "That record could not be found.";
  console.error("[database]", code, message, error.details ?? "");
  return fallback;
}

export function fail(error: SupabaseError, fallback: string): never {
  throw new Error(toUserMessage(error, fallback));
}

export const uuid = z.string().uuid();
export const organizationInput = z.object({ organizationId: uuid });
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.");
export const money = z.number().positive().max(100_000_000);

export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value ? value : undefined));

export const paymentMethods = ["mpesa", "bank", "cash", "cheque", "other"] as const;
export type PaymentMethod = (typeof paymentMethods)[number];

/** Copy only keys whose value is defined, so optional RPC arguments are omitted rather than sent as null. */
export function defined<T extends Record<string, unknown>>(
  input: T,
): { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };
}

export function asObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
