# Mizizi Family Welfare Platform

## Goal
Turn the supplied brief into a secure, mobile-friendly family-association management platform, using the uploaded dashboard image as visual direction. The initial visible workspace will use the provisional name “Mizizi”; this can be renamed after the user answers.

## Architecture
- Keep the existing TanStack Start, React, TypeScript, Tailwind, and shadcn foundation; do not migrate to the brief’s Next.js stack.
- Use Lovable Cloud for managed sign-in, persistent data, and private document storage. Model organizations as tenants, membership in organizations separately from login identity, and permissions as server/database-enforced roles. Every organization-owned record carries an organization key and is protected by tenant-scoped database policies; UI filtering is never the security boundary.
- Keep business actions in validated, authorized server functions. External payment callbacks use secured public server routes. Use the Worker-compatible runtime and do not claim payment success until independently verified.
- Organize the app into three role-aware workspaces: platform operations, family leadership, and family member. Start with the shared shell and leadership workspace, then add member and platform workflows against the same tenant-aware data model.

## First implementation increment
- Replace the blank home page with a polished, responsive leadership dashboard inspired by the uploaded reference: warm ivory canvas, near-black navigation, soft pink/yellow/green/blue accents, crisp charts, and compact, scannable operational panels.
- Add usable navigation and organization context for membership, contributions, welfare, finance, events, governance, documents, tasks, and notifications; implement the core membership, contribution oversight, welfare review, and event/task screens with real persistent data and explicit empty/loading/error states.
- Add authenticated onboarding and profile handling only after the account-profile answer is confirmed. Start with an organization-aware identity and role model; never imply that an unsigned-in role selector provides security.
- Keep payment-provider and message-provider connections as explicit later milestones. Do not simulate M-Pesa payments, financial postings, welfare approvals, or other sensitive outcomes.

## Milestones
1. Establish the tenant-aware identity, organization, role, audit, and policy foundation in Lovable Cloud.
2. Deliver the responsive shared shell, leadership overview, and initial membership/contribution/welfare/event workflows.
3. Add member self-service, verified payment integration, double-entry finance, and approval/disbursement controls.
4. Add communication, governance/voting, documents, automation, reports, and platform subscription operations.
5. Verify cross-tenant isolation, sensitive approvals, mobile usability, and each supported end-to-end workflow; document any provider setup still required.

## Security and integrity
- Require server-verified identity and organization membership for protected actions; store roles separately and check permissions on the server/database.
- Scope reads and writes by tenant in database policies; keep welfare details private to the applicant and authorized officers.
- Make posted financial records append-only, correcting mistakes through audited reversals. Require authorized human decisions for welfare assistance and disbursements.
- Validate all inputs and uploads, audit sensitive decisions, and leave external payments unimplemented until a provider is connected and callbacks can be verified.

## Validation gate
The brief explicitly asks for architectural validation before major structural changes. Approval of this plan is the architecture checkpoint; no authentication, database, or payment implementation begins until it is approved. The requested account-profile answer is also required before building auth/profile storage.

## Technical notes
- The project is already TanStack Start, so its existing framework takes precedence over the prompt’s Next.js request.
- Use semantic CSS tokens in `src/styles.css`; preserve the reference’s palette and geometry without embedding the uploaded reference image as product media.
- Give every content page its own app-specific title and description metadata.