// Runs the real migrations in PGlite (Postgres compiled to WebAssembly) on top of a minimal
// stand-in for the parts of Supabase they depend on: the anon/authenticated/service_role
// roles, auth.users + auth.uid(), and storage.buckets/objects + storage.foldername().
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const SUPABASE_SHIM = readFileSync(path.resolve(__dirname, "supabase-shim.sql"), "utf8");

export type Db = PGlite;

export async function createDatabase(): Promise<Db> {
  const db = await PGlite.create();
  await db.exec(SUPABASE_SHIM);
  const dir = path.resolve(__dirname, "../migrations");
  for (const file of readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    try {
      await db.exec(readFileSync(path.join(dir, file), "utf8"));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
    }
  }
  return db;
}

export async function createUser(
  db: Db,
  email: string,
  options: { confirmed?: boolean; name?: string } = {},
) {
  const id = crypto.randomUUID();
  await db.query(
    "insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, $3, $4)",
    [
      id,
      email,
      options.confirmed === false ? null : new Date().toISOString(),
      JSON.stringify({ full_name: options.name ?? email.split("@")[0] }),
    ],
  );
  return id;
}

/** Run one statement as an authenticated user (or anon when userId is null), like PostgREST does. */
export async function asUser<T = Record<string, unknown>>(
  db: Db,
  userId: string | null,
  sql: string,
  params: unknown[] = [],
) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify(userId ? { sub: userId, role: "authenticated" } : { role: "anon" }),
    ]);
    const result = await tx.query<T>(sql, params);
    return result.rows;
  });
}

export async function expectFailure(promise: Promise<unknown>, pattern?: RegExp) {
  try {
    await promise;
  } catch (error) {
    const message = (error as Error).message;
    if (pattern && !pattern.test(message)) {
      throw new Error(`Expected error matching ${pattern}, got: ${message}`);
    }
    return message;
  }
  throw new Error(
    `Expected the statement to fail${pattern ? ` with ${pattern}` : ""}, but it succeeded.`,
  );
}
