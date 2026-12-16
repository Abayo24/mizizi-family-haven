<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Architecture rules
- Keep application pages in TanStack route modules and put tenant-aware reads and writes behind validated server functions plus database policies, so the existing framework remains authoritative and browser code cannot bypass access controls.
- Keep authenticated family workspace routes under the shared pathless gate and render their shared organization context/navigation through one shell, so tenant switching and identity handling stay consistent across modules.
- The database schema is owned by this repository: `supabase/migrations/` is the source of truth (the original Lovable schema was never committed). Add a new timestamped migration for every change, never edit an applied one, keep `supabase/tests/security.test.ts` passing (`bun run test:db`), and regenerate `src/integrations/supabase/types.ts` with `bun run db:types`.
- State-changing workflows (payments, welfare decisions, invitations, votes) go through `SECURITY DEFINER` functions with `set search_path = ''` and explicit permission checks; do not add direct table write grants for them.
