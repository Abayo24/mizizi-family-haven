// @vitest-environment node
// End-to-end checks of tenant isolation, permissions and workflows against the real migrations.
import { beforeAll, describe, expect, it } from "vitest";

import { asUser, createDatabase, createUser, expectFailure, type Db } from "./harness";

type Row = Record<string, unknown>;

let db: Db;
let chair: string; // creates org A, holds every permission
let treasurer: string;
let member: string; // plain member of org A
let outsider: string; // chair of org B, no access to org A
let orgA: string;
let orgB: string;
let memberMemberId: string;

async function one<T = Row>(userId: string | null, sql: string, params: unknown[] = []) {
  const rows = await asUser<T>(db, userId, sql, params);
  return rows[0] as T;
}

async function roleId(org: string, slug: string) {
  const r = await db.query<{ id: string }>(
    "select id from public.organization_roles where organization_id = $1 and slug = $2",
    [org, slug],
  );
  return r.rows[0]!.id;
}

async function invite(org: string, by: string, email: string, role: string) {
  const r = await one<{ r: { token: string } }>(
    by,
    "select public.create_invitation($1, $2, $3) as r",
    [org, email, await roleId(org, role)],
  );
  return r.r.token;
}

beforeAll(async () => {
  db = await createDatabase();
  chair = await createUser(db, "chair@example.com", { name: "Amina Chair" });
  treasurer = await createUser(db, "treasurer@example.com", { name: "Tom Treasurer" });
  member = await createUser(db, "member@example.com", { name: "Mary Member" });
  outsider = await createUser(db, "outsider@example.com", { name: "Otto Outsider" });

  orgA = (
    await one<{ r: { organization_id: string } }>(
      chair,
      "select public.create_organization('Wanjiku Family', 'wanjiku') as r",
    )
  ).r.organization_id;
  orgB = (
    await one<{ r: { organization_id: string } }>(
      outsider,
      "select public.create_organization('Other Family', 'other') as r",
    )
  ).r.organization_id;

  await one(treasurer, "select public.accept_invitation($1)", [
    await invite(orgA, chair, "treasurer@example.com", "treasurer"),
  ]);
  await one(member, "select public.accept_invitation($1)", [
    await invite(orgA, chair, "member@example.com", "member"),
  ]);
  memberMemberId = (
    await db.query<{ id: string }>("select id from public.members where profile_id = $1", [member])
  ).rows[0]!.id;
});

describe("organization setup", () => {
  it("seeds roles, the founder's membership, member record and welfare categories", async () => {
    const roles = await asUser(
      db,
      chair,
      "select slug from public.organization_roles where organization_id = $1 order by slug",
      [orgA],
    );
    expect(roles.map((r) => r.slug)).toEqual([
      "chairperson",
      "member",
      "secretary",
      "treasurer",
      "welfare_officer",
    ]);
    const members = await asUser(
      db,
      chair,
      "select full_name, status, membership_number from public.members where organization_id = $1 order by membership_number",
      [orgA],
    );
    expect(members[0]).toMatchObject({
      full_name: "Amina Chair",
      status: "active",
      membership_number: "MZ-0001",
    });
    const categories = await asUser(
      db,
      chair,
      "select count(*)::int as n from public.welfare_categories where organization_id = $1",
      [orgA],
    );
    expect(categories[0]!.n).toBe(4);
  });

  it("rejects a taken workspace address with a readable message", async () => {
    await expectFailure(
      asUser(db, member, "select public.create_organization('Copy', 'wanjiku')"),
      /already taken/,
    );
  });

  it("gives anonymous callers nothing", async () => {
    await expectFailure(asUser(db, null, "select * from public.members"), /permission denied/);
    await expectFailure(
      asUser(db, null, "select public.create_organization('X', 'x-anon')"),
      /permission denied/,
    );
  });
});

describe("tenant isolation", () => {
  it("hides another organization's rows", async () => {
    for (const table of [
      "organizations",
      "members",
      "organization_roles",
      "contribution_plans",
      "welfare_categories",
      "audit_logs",
    ]) {
      const column = table === "organizations" ? "id" : "organization_id";
      const rows = await asUser(
        db,
        outsider,
        `select 1 from public.${table} where ${column} = $1`,
        [orgA],
      );
      expect(rows, table).toHaveLength(0);
    }
  });

  it("blocks writes into another organization", async () => {
    await expectFailure(
      asUser(
        db,
        outsider,
        "insert into public.members (organization_id, full_name, added_by) values ($1, 'Intruder', $2)",
        [orgA, outsider],
      ),
      /row-level security/,
    );
    await expectFailure(
      asUser(
        db,
        outsider,
        "select public.generate_plan_obligations(gen_random_uuid(), current_date, 'x')",
      ),
      /not found/,
    );
    await expectFailure(
      asUser(db, outsider, "select public.create_invitation($1, 'x@example.com', $2)", [
        orgA,
        await roleId(orgA, "chairperson"),
      ]),
      /not allow/,
    );
    await expectFailure(
      asUser(db, outsider, "select public.get_org_dashboard_summary($1)", [orgA]),
      /not a member/,
    );
  });

  it("prevents moving a record into another tenant", async () => {
    await expectFailure(
      asUser(
        db,
        chair,
        "update public.members set organization_id = $1 where organization_id = $2",
        [orgB, orgA],
      ),
    );
  });
});

describe("invitations", () => {
  it("only lets the invited, confirmed email accept", async () => {
    const token = await invite(orgA, chair, "newcomer@example.com", "member");
    const wrong = await createUser(db, "someone-else@example.com");
    await expectFailure(
      asUser(db, wrong, "select public.accept_invitation($1)", [token]),
      /different email/,
    );
    const unconfirmed = await createUser(db, "newcomer@example.com", { confirmed: false });
    await expectFailure(
      asUser(db, unconfirmed, "select public.accept_invitation($1)", [token]),
      /Confirm your email/,
    );
    await expectFailure(
      asUser(db, wrong, "select public.accept_invitation($1)", ["f".repeat(64)]),
      /not valid/,
    );
  });

  it("links an existing register entry with the same email instead of duplicating it", async () => {
    await asUser(
      db,
      chair,
      "insert into public.members (organization_id, full_name, email, added_by) values ($1, 'Grace Elder', 'grace@example.com', $2)",
      [orgA, chair],
    );
    const grace = await createUser(db, "grace@example.com");
    await one(grace, "select public.accept_invitation($1)", [
      await invite(orgA, chair, "grace@example.com", "member"),
    ]);
    const rows = await asUser(
      db,
      chair,
      "select profile_id, status from public.members where organization_id = $1 and email = 'grace@example.com'",
      [orgA],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ profile_id: grace, status: "active" });
  });

  it("hides invitations and tokens from non-managers", async () => {
    expect(await asUser(db, member, "select * from public.invitations")).toHaveLength(0);
    expect(
      (
        await asUser(db, chair, "select * from public.invitations where organization_id = $1", [
          orgA,
        ])
      ).length,
    ).toBeGreaterThan(0);
    await expectFailure(
      asUser(db, member, "select public.get_invitation('abc')").then((rows) => {
        if ((rows[0] as Row).get_invitation === null) throw new Error("null preview");
      }),
      /null preview/,
    );
  });
});

describe("roles and permissions", () => {
  it("stops a plain member from managing records", async () => {
    await expectFailure(
      asUser(
        db,
        member,
        "insert into public.members (organization_id, full_name, added_by) values ($1, 'Someone', $2)",
        [orgA, member],
      ),
      /row-level security/,
    );
    const promoted = await asUser(
      db,
      member,
      "update public.organization_memberships set role_id = $1 where profile_id = $2 returning id",
      [await roleId(orgA, "chairperson"), member],
    );
    expect(promoted).toHaveLength(0);
  });

  it("keeps at least one workspace manager", async () => {
    await expectFailure(
      asUser(
        db,
        chair,
        "update public.organization_memberships set role_id = $1 where profile_id = $2 and organization_id = $3",
        [await roleId(orgA, "member"), chair, orgA],
      ),
      /At least one active member/,
    );
  });

  it("does not allow editing system roles", async () => {
    const rows = await asUser(
      db,
      chair,
      "update public.organization_roles set permissions = '{}' where organization_id = $1 and slug = 'chairperson' returning id",
      [orgA],
    );
    expect(rows).toHaveLength(0);
  });

  it("restricts profile updates to safe columns", async () => {
    await asUser(db, member, "update public.profiles set display_name = 'Mary M.' where id = $1", [
      member,
    ]);
    await expectFailure(
      asUser(db, member, "update public.profiles set id = gen_random_uuid() where id = $1", [
        member,
      ]),
      /permission denied/,
    );
  });
});

describe("contributions and payments", () => {
  let planId: string;
  let obligationId: string;

  it("generates obligations for every active member once", async () => {
    planId = (
      await one<{ id: string }>(
        treasurer,
        "insert into public.contribution_plans (organization_id, name, frequency, amount) values ($1, 'Monthly', 'monthly', 500) returning id",
        [orgA],
      )
    ).id;
    const created = await one<{ n: number }>(
      treasurer,
      "select public.generate_plan_obligations($1, '2026-12-31', 'December contribution') as n",
      [planId],
    );
    expect(created.n).toBeGreaterThanOrEqual(3);
    const again = await one<{ n: number }>(
      treasurer,
      "select public.generate_plan_obligations($1, '2026-12-31', 'December contribution') as n",
      [planId],
    );
    expect(again.n).toBe(0);
    obligationId = (
      await db.query<{ id: string }>(
        "select id from public.contribution_obligations where member_id = $1",
        [memberMemberId],
      )
    ).rows[0]!.id;
  });

  it("shows members only their own obligations and payments", async () => {
    const mine = await asUser(
      db,
      member,
      "select member_id from public.contribution_obligations where organization_id = $1",
      [orgA],
    );
    expect(mine.length).toBe(1);
    expect(mine[0]!.member_id).toBe(memberMemberId);
    const all = await asUser(
      db,
      treasurer,
      "select 1 from public.contribution_obligations where organization_id = $1",
      [orgA],
    );
    expect(all.length).toBeGreaterThan(1);
  });

  it("lets a member report an M-Pesa payment and a treasurer verify it", async () => {
    await expectFailure(
      asUser(db, member, "select public.submit_my_payment($1, 500, 'mpesa', current_date, 'bad')", [
        orgA,
      ]),
      /M-Pesa transaction code/,
    );
    const submitted = await one<{ r: { id: string; status: string } }>(
      member,
      "select public.submit_my_payment($1, 500, 'mpesa', current_date, 'qjk3xy7abc', $2) as r",
      [orgA, obligationId],
    );
    expect(submitted.r.status).toBe("pending");

    await expectFailure(
      asUser(
        db,
        member,
        "select public.submit_my_payment($1, 500, 'mpesa', current_date, 'QJK3XY7ABC')",
        [orgA],
      ),
      /already been recorded/,
    );
    await expectFailure(
      asUser(db, member, "select public.verify_payment($1)", [submitted.r.id]),
      /not allow/,
    );
    await expectFailure(
      asUser(db, member, "update public.payments set status = 'verified' where id = $1", [
        submitted.r.id,
      ]),
      /permission denied/,
    );

    const verified = await one<{ r: { receipt_reference: string } }>(
      treasurer,
      "select public.verify_payment($1) as r",
      [submitted.r.id],
    );
    expect(verified.r.receipt_reference).toMatch(/^RCT-\d{4}-00001$/);

    const ob = await one<{ status: string; amount_paid: string }>(
      member,
      "select status, amount_paid from public.contribution_obligations where id = $1",
      [obligationId],
    );
    expect(ob.status).toBe("paid");
    expect(Number(ob.amount_paid)).toBe(500);

    const notes = await asUser(
      db,
      member,
      "select title from public.notifications where recipient_profile_id = $1 and notification_type = 'payment'",
      [member],
    );
    expect(notes.map((n) => n.title)).toContain("Payment verified");
  });

  it("reverses a payment and restores the balance", async () => {
    const pid = (
      await db.query<{ id: string }>("select id from public.payments where obligation_id = $1", [
        obligationId,
      ])
    ).rows[0]!.id;
    await one(treasurer, "select public.reverse_payment($1, 'Duplicate entry')", [pid]);
    const ob = await one<{ status: string }>(
      treasurer,
      "select status from public.contribution_obligations where id = $1",
      [obligationId],
    );
    expect(ob.status).toBe("pending");
  });

  it("keeps the audit trail immutable", async () => {
    const entries = await asUser(
      db,
      chair,
      "select action, entity_type from public.audit_logs where organization_id = $1 and entity_type = 'payments'",
      [orgA],
    );
    expect(entries.map((e) => e.action)).toEqual(
      expect.arrayContaining(["created", "verified", "reversed"]),
    );
    await expectFailure(
      asUser(db, chair, "delete from public.audit_logs where organization_id = $1", [orgA]),
      /permission denied/,
    );
    await expectFailure(
      db.query("update public.audit_logs set action = 'tampered'"),
      /cannot be changed/,
    );
    expect(
      await asUser(db, member, "select 1 from public.audit_logs where organization_id = $1", [
        orgA,
      ]),
    ).toHaveLength(0);
  });
});

describe("welfare", () => {
  let applicationId: string;

  it("keeps requests confidential to the applicant and welfare officers", async () => {
    const r = await one<{ r: { id: string; reference_number: string } }>(
      member,
      "select public.submit_welfare_application($1, 'Hospital bill', 'My mother was admitted to hospital last week.', 20000) as r",
      [orgA],
    );
    applicationId = r.r.id;
    expect(r.r.reference_number).toMatch(/^WF-\d{4}-0001$/);
    expect(
      await asUser(db, member, "select 1 from public.welfare_applications where id = $1", [
        applicationId,
      ]),
    ).toHaveLength(1);
    expect(
      await asUser(db, outsider, "select 1 from public.welfare_applications where id = $1", [
        applicationId,
      ]),
    ).toHaveLength(0);
    expect(
      await asUser(db, chair, "select 1 from public.welfare_applications where id = $1", [
        applicationId,
      ]),
    ).toHaveLength(1);
  });

  it("does not let applicants review their own request", async () => {
    await expectFailure(
      asUser(db, member, "select public.review_welfare_application($1, 'approved', 'ok', 100)", [
        applicationId,
      ]),
      /not allow/,
    );
  });

  it("supports requiring two approvals", async () => {
    await asUser(
      db,
      chair,
      "update public.organizations set settings = settings || '{\"welfare_required_approvals\": 2}' where id = $1",
      [orgA],
    );
    const officer = await createUser(db, "officer@example.com");
    await one(officer, "select public.accept_invitation($1)", [
      await invite(orgA, chair, "officer@example.com", "welfare_officer"),
    ]);

    const first = await one<{ r: { status: string } }>(
      chair,
      "select public.review_welfare_application($1, 'approved', 'Verified with hospital', 15000) as r",
      [applicationId],
    );
    expect(first.r.status).toBe("under_review");
    await expectFailure(
      asUser(
        db,
        chair,
        "select public.review_welfare_application($1, 'approved', 'again', 15000)",
        [applicationId],
      ),
      /already approved/,
    );
    const second = await one<{ r: { status: string } }>(
      officer,
      "select public.review_welfare_application($1, 'approved', 'Agree', 12000) as r",
      [applicationId],
    );
    expect(second.r.status).toBe("approved");
    const app = await one<{ amount_approved: string }>(
      member,
      "select amount_approved from public.welfare_applications where id = $1",
      [applicationId],
    );
    expect(Number(app.amount_approved)).toBe(12000);
  });

  it("caps disbursement at the approved amount and records it as an expense", async () => {
    await expectFailure(
      asUser(
        db,
        treasurer,
        "select public.disburse_welfare($1, 13000, 'mpesa', current_date, 'ABC123')",
        [applicationId],
      ),
      /more than the approved amount/,
    );
    await one(
      treasurer,
      "select public.disburse_welfare($1, 5000, 'mpesa', current_date, 'ABC123')",
      [applicationId],
    );
    const partial = await one<{ status: string }>(
      treasurer,
      "select status from public.welfare_applications where id = $1",
      [applicationId],
    );
    expect(partial.status).toBe("approved");
    await one(
      treasurer,
      "select public.disburse_welfare($1, 7000, 'mpesa', current_date, 'ABC124')",
      [applicationId],
    );
    const done = await one<{ status: string }>(
      member,
      "select status from public.welfare_applications where id = $1",
      [applicationId],
    );
    expect(done.status).toBe("disbursed");
    await expectFailure(
      asUser(
        db,
        treasurer,
        "update public.expenses set amount = 1 where welfare_application_id = $1",
        [applicationId],
      ),
      /permission denied/,
    );
  });

  it("reports finances to finance roles only", async () => {
    const summary = await one<{ s: Row }>(
      chair,
      "select public.get_org_dashboard_summary($1) as s",
      [orgA],
    );
    expect(Number(summary.s.spentThisMonthKes)).toBe(12000);
    const memberView = await one<{ s: Row }>(
      member,
      "select public.get_org_dashboard_summary($1) as s",
      [orgA],
    );
    expect(memberView.s.balanceKes).toBeNull();
    await expectFailure(
      asUser(db, member, "select * from public.get_finance_overview($1)", [orgA]),
      /not allow/,
    );
    const series = await asUser(db, treasurer, "select * from public.get_finance_overview($1, 6)", [
      orgA,
    ]);
    expect(series).toHaveLength(6);
  });
});

describe("governance", () => {
  it("runs a secret-ballot vote with one vote per person", async () => {
    const pollId = (
      await one<{ id: string }>(
        chair,
        "select public.create_poll($1, 'Venue for the reunion?', null, array['Nyeri', 'Nakuru', ' Nyeri ']) as id",
        [orgA],
      )
    ).id;
    const options = await asUser<{
      option_id: string;
      votes: number | null;
      results_visible: boolean;
    }>(db, member, "select * from public.get_poll_results($1)", [pollId]);
    expect(options).toHaveLength(2);
    expect(options[0]!.results_visible).toBe(false);
    expect(options[0]!.votes).toBeNull();

    await one(member, "select public.cast_vote($1, $2)", [pollId, options[0]!.option_id]);
    await expectFailure(
      asUser(db, member, "select public.cast_vote($1, $2)", [pollId, options[1]!.option_id]),
      /already voted/,
    );
    await one(treasurer, "select public.cast_vote($1, $2)", [pollId, options[1]!.option_id]);

    expect(
      await asUser(db, member, "select * from public.poll_votes where poll_id = $1", [pollId]),
    ).toHaveLength(1);
    const after = await asUser<{ votes: string }>(
      db,
      member,
      "select * from public.get_poll_results($1)",
      [pollId],
    );
    expect(after.map((o) => Number(o.votes))).toEqual([1, 1]);
    await expectFailure(
      asUser(db, outsider, "select public.cast_vote($1, $2)", [pollId, options[0]!.option_id]),
      /not a member/,
    );
  });

  it("notifies members when an announcement is published and hides drafts", async () => {
    const id = (
      await one<{ id: string }>(
        chair,
        "insert into public.announcements (organization_id, title, body, created_by) values ($1, 'AGM date', 'The AGM is on 4 January.', $2) returning id",
        [orgA, chair],
      )
    ).id;
    expect(
      await asUser(db, member, "select 1 from public.announcements where id = $1", [id]),
    ).toHaveLength(0);
    await asUser(db, chair, "update public.announcements set status = 'published' where id = $1", [
      id,
    ]);
    expect(
      await asUser(db, member, "select 1 from public.announcements where id = $1", [id]),
    ).toHaveLength(1);
    const notes = await asUser(
      db,
      member,
      "select 1 from public.notifications where recipient_profile_id = $1 and notification_type = 'announcement'",
      [member],
    );
    expect(notes.length).toBe(1);
  });
});

describe("documents storage", () => {
  it("separates leader-only files from member files", async () => {
    await asUser(
      db,
      chair,
      "insert into storage.objects (bucket_id, name) values ('documents', $1), ('documents', $2)",
      [`${orgA}/members/constitution.pdf`, `${orgA}/leaders/bank-statement.pdf`],
    );
    const memberFiles = await asUser(
      db,
      member,
      "select name from storage.objects where bucket_id = 'documents'",
    );
    expect(memberFiles.map((f) => f.name)).toEqual([`${orgA}/members/constitution.pdf`]);
    await expectFailure(
      asUser(db, member, "insert into storage.objects (bucket_id, name) values ('documents', $1)", [
        `${orgA}/members/x.pdf`,
      ]),
      /row-level security/,
    );
    expect(
      await asUser(db, outsider, "select name from storage.objects where bucket_id = 'documents'"),
    ).toHaveLength(0);
  });
});
