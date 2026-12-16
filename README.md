# Mizizi — family association workspace

Mizizi helps Kenyan family associations ("family welfare groups") run their affairs in one private place:

- **Members**: a membership register with auto-numbering (e.g. `MZ-0001`), statuses and app invitations.
- **Contributions**: recurring plans (monthly, quarterly, annual, one-off), generated dues, waivers and arrears.
- **Payments**: members report M-Pesa payments with the transaction code; the treasurer verifies them against the statement. Receipts are numbered (`RCT-2026-00001`); mistakes are corrected by reversal, never by editing.
- **Welfare**: confidential requests with attachments, a configurable number of independent approvals (1–5), and disbursement capped at the approved amount.
- **Finance**: expenses, a monthly income and expenses chart, and a CSV ledger export.
- **Family life**: events with RSVPs, tasks, announcements, secret-ballot votes and a document library.
- **Administration**: built-in roles (Chairperson, Secretary, Treasurer, Welfare officer, Member), custom roles, invitations, notifications and an immutable activity log.

## Architecture

| Layer   | Technology                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------ |
| App     | TanStack Start (React 19, file routes, server functions), TanStack Query, Tailwind v4, shadcn/ui |
| Data    | Supabase Postgres with row-level security, Supabase Auth, Supabase Storage                       |
| Hosting | Any Nitro target; the default build targets Cloudflare Workers                                   |

The database is the source of truth for access control. Each table has row-level security policies, and direct writes are limited to specific columns. Workflow changes (verifying a payment, approving welfare, accepting an invitation) go only through `SECURITY DEFINER` functions that check permissions explicitly. The UI hides what a role cannot do, but it is not what enforces security.

```
src/routes/                     pages (/_authenticated/* need sign-in; /auth, /join/$token, /privacy, /terms are public)
src/components/workspace/       shell, shared UI and one file per page under pages/
src/lib/api/*.functions.ts      validated server functions (zod) that call Supabase as the signed-in user
supabase/migrations/            schema, RLS, workflow functions, storage policies
supabase/tests/                 database security tests (run against every migration with PGlite)
```

## Local development

Requirements: [Bun](https://bun.sh) 1.4+ (or npm) and Node.js 22+.

```sh
bun install
cp .env.example .env      # fill in your Supabase URL and publishable key
bun run dev               # http://localhost:8080
```

Useful scripts:

| Script              | What it does                                                        |
| ------------------- | ------------------------------------------------------------------- |
| `bun run typecheck` | TypeScript check                                                    |
| `bun run lint`      | ESLint                                                              |
| `bun run test`      | App tests plus the database security suite (no Docker needed)       |
| `bun run test:db`   | Only the database security suite                                    |
| `bun run db:types`  | Regenerate `src/integrations/supabase/types.ts` from the migrations |
| `bun run build`     | Production build                                                    |

To run a full local Supabase stack instead of a hosted project, install the [Supabase CLI](https://supabase.com/docs/guides/local-development) and Docker, then run `supabase start`. The CLI applies the migrations and prints a local URL and keys for `.env`.

## Deploying to production

1. **Create a Supabase project** in the region closest to your users and note its project ref.
2. **Apply the schema:**
   ```sh
   supabase login
   supabase link --project-ref YOUR-PROJECT-REF
   supabase db push
   ```
3. **Configure Auth** under Dashboard → Authentication:
   - URL configuration: set **Site URL** to your production origin and add these redirect URLs: `https://YOUR-DOMAIN/auth/callback`, `https://YOUR-DOMAIN/auth/callback?**` and `https://YOUR-DOMAIN/auth/update-password`.
   - Email: keep **Confirm email** on. Set the minimum password length to 10 and require letters and digits, matching `supabase/config.jsonc`.
   - **SMTP**: set up a real SMTP provider (e.g. Resend, Postmark, SendGrid). Supabase's built-in mailer sends only a few emails per hour and is not meant for production.
   - Optional Google sign-in: enable the Google provider, then build with `VITE_ENABLE_GOOGLE_AUTH=true`.
4. **Set environment variables** on your host using the names in `.env.example`. Only the project URL and the publishable key are needed. Never put the service-role key in this app.
5. **Build and deploy:**
   ```sh
   bun run build
   npx nitro deploy --prebuilt   # Cloudflare Workers (uses .output/server/wrangler.json)
   ```
   Other Nitro presets work too (for example `NITRO_PRESET=node-server bun run build`, then `node .output/server/index.mjs`).
6. **First use:** sign up, confirm your email, and create the family workspace. You become its Chairperson. Fill in **Settings → How members should pay** (for example your Paybill and account format), then add members and invite them.

CI (`.github/workflows/ci.yml`) runs typecheck, lint, the generated-types check, all tests and the build on every push and pull request.

## Operational notes

- **M-Pesa:** payments are recorded and then verified by hand against the M-Pesa statement. Mizizi never moves money. Automatic confirmation through Safaricom Daraja (C2B callbacks) is a possible next step. It would need a server-side endpoint and a secret service-role key kept outside the browser.
- **Backups:** enable Point-in-Time Recovery or daily backups on the Supabase project. Treasurers can also export the ledger as CSV from Finance.
- **Data protection:** the privacy notice at `/privacy` describes what is stored. Review it and the terms at `/terms` with your own advisers before launch, under the Kenya Data Protection Act, 2019.
- **Schema changes:** add a new timestamped file in `supabase/migrations/`, run `bun run test:db` and `bun run db:types`, then `supabase db push`. Never edit a migration that has already been applied.

## Relationship to Lovable

The project started in [Lovable](https://lovable.dev). Its original database schema lived only in Lovable's hosted project and was never committed, and its OAuth sign-in only works on Lovable hosting. To make the app deployable and auditable anywhere, the schema now lives in `supabase/migrations/` and sign-in uses Supabase Auth directly. If you keep editing in Lovable, connect it to the Supabase project you deploy, and make schema changes through migrations in this repository rather than through Lovable's database tools.
