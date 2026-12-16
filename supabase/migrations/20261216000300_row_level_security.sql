-- Row Level Security and privileges.
--
-- Principles:
--  * anon gets nothing in the public schema.
--  * authenticated gets table privileges only for the columns it may write directly; every
--    workflow transition (payments, welfare, invitations, votes) is RPC-only.
--  * Policies scope every row to an organization the caller actively belongs to.

-- ---------------------------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------------------------
do $$
declare
  _table text;
begin
  for _table in select tablename from pg_tables where schemaname = 'public' loop
    -- Not FORCEd: SECURITY DEFINER workflow functions run as the table owner by design.
    execute format('alter table public.%I enable row level security', _table);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------
-- Baseline privileges
-- ---------------------------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;

alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;

-- Direct-write column grants (everything else is RPC-only)
grant update (display_name, phone, emergency_contact_name, emergency_contact_phone, avatar_url, preferences)
  on public.profiles to authenticated;
grant update (name, settings) on public.organizations to authenticated;
grant insert, update (name, permissions), delete on public.organization_roles to authenticated;
grant update (role_id, status) on public.organization_memberships to authenticated;
grant insert (organization_id, full_name, email, phone, family_branch, relationship, status, joined_on, added_by),
  update (full_name, email, phone, family_branch, relationship, status, joined_on)
  on public.members to authenticated;
grant insert, update (name, category, frequency, amount, due_day, is_active) on public.contribution_plans to authenticated;
grant insert (organization_id, member_id, plan_id, description, due_on, period_start, period_end, amount_due, created_by),
  update (description, due_on, amount_due)
  on public.contribution_obligations to authenticated;
grant insert (organization_id, category, description, amount, currency, method, reference, paid_on, recorded_by)
  on public.expenses to authenticated;
grant insert, update (name, description, max_amount, requires_documents, is_active) on public.welfare_categories to authenticated;
grant insert, update (title, event_type, details, location, starts_at, ends_at, status) on public.events to authenticated;
grant insert, update (title, description, assigned_to, due_on, priority, status), delete on public.tasks to authenticated;
grant insert, update (title, category), delete on public.documents to authenticated;
grant insert, update (title, body, audience, status), delete on public.announcements to authenticated;
grant update (status, closes_at) on public.polls to authenticated;
grant update (status) on public.invitations to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------------------------------------------------------------------------------------
-- Function privileges: nothing is callable unless granted below.
-- ---------------------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
grant execute on function
  public.is_org_member(uuid),
  public.has_org_permission(uuid, text),
  public.is_org_leader(uuid),
  public.has_platform_role(public.app_role),
  public.shares_organization_with(uuid),
  public.current_member_id(uuid),
  public.is_own_member(uuid),
  public.is_welfare_applicant(uuid)
to authenticated;

-- ---------------------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------------------

-- profiles
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.shares_organization_with(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- user_roles
create policy user_roles_select on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()));

-- organizations
create policy organizations_select on public.organizations for select to authenticated
  using (public.is_org_member(id) or public.has_platform_role('platform_admin'));
create policy organizations_update on public.organizations for update to authenticated
  using (public.has_org_permission(id, 'settings.manage'))
  with check (public.has_org_permission(id, 'settings.manage'));

-- organization_roles
create policy organization_roles_select on public.organization_roles for select to authenticated
  using (public.is_org_member(organization_id));
create policy organization_roles_insert on public.organization_roles for insert to authenticated
  with check (public.has_org_permission(organization_id, 'settings.manage') and not is_system);
create policy organization_roles_update on public.organization_roles for update to authenticated
  using (public.has_org_permission(organization_id, 'settings.manage') and not is_system)
  with check (public.has_org_permission(organization_id, 'settings.manage') and not is_system);
create policy organization_roles_delete on public.organization_roles for delete to authenticated
  using (public.has_org_permission(organization_id, 'settings.manage') and not is_system);

-- organization_memberships
create policy organization_memberships_select on public.organization_memberships for select to authenticated
  using (profile_id = (select auth.uid()) or public.is_org_member(organization_id));
create policy organization_memberships_update on public.organization_memberships for update to authenticated
  using (public.has_org_permission(organization_id, 'settings.manage'))
  with check (public.has_org_permission(organization_id, 'settings.manage'));

-- members: the family register is visible to every active member of the organization.
create policy members_select on public.members for select to authenticated
  using (public.is_org_member(organization_id));
create policy members_insert on public.members for insert to authenticated
  with check (public.has_org_permission(organization_id, 'members.manage') and added_by = (select auth.uid()));
create policy members_update on public.members for update to authenticated
  using (public.has_org_permission(organization_id, 'members.manage'))
  with check (public.has_org_permission(organization_id, 'members.manage'));

-- contribution_plans
create policy contribution_plans_select on public.contribution_plans for select to authenticated
  using (public.is_org_member(organization_id));
create policy contribution_plans_insert on public.contribution_plans for insert to authenticated
  with check (public.has_org_permission(organization_id, 'contributions.manage'));
create policy contribution_plans_update on public.contribution_plans for update to authenticated
  using (public.has_org_permission(organization_id, 'contributions.manage'))
  with check (public.has_org_permission(organization_id, 'contributions.manage'));

-- contribution_obligations: officers see all, members see their own.
create policy contribution_obligations_select on public.contribution_obligations for select to authenticated
  using (
    public.has_org_permission(organization_id, 'contributions.manage')
    or public.has_org_permission(organization_id, 'finance.read')
    or public.has_org_permission(organization_id, 'payments.record')
    or (public.is_org_member(organization_id) and public.is_own_member(member_id))
  );
create policy contribution_obligations_insert on public.contribution_obligations for insert to authenticated
  with check (public.has_org_permission(organization_id, 'contributions.manage') and created_by = (select auth.uid()));
create policy contribution_obligations_update on public.contribution_obligations for update to authenticated
  using (public.has_org_permission(organization_id, 'contributions.manage') and status in ('pending', 'partial'))
  with check (public.has_org_permission(organization_id, 'contributions.manage'));

-- payments (writes are RPC-only)
create policy payments_select on public.payments for select to authenticated
  using (
    public.has_org_permission(organization_id, 'finance.read')
    or public.has_org_permission(organization_id, 'payments.record')
    or public.has_org_permission(organization_id, 'payments.verify')
    or (public.is_org_member(organization_id) and public.is_own_member(member_id))
  );

-- expenses
create policy expenses_select on public.expenses for select to authenticated
  using (public.has_org_permission(organization_id, 'finance.read') or public.has_org_permission(organization_id, 'finance.manage'));
create policy expenses_insert on public.expenses for insert to authenticated
  with check (
    public.has_org_permission(organization_id, 'finance.manage')
    and category <> 'welfare'
    and recorded_by = (select auth.uid())
  );

-- welfare_categories
create policy welfare_categories_select on public.welfare_categories for select to authenticated
  using (public.is_org_member(organization_id));
create policy welfare_categories_insert on public.welfare_categories for insert to authenticated
  with check (public.has_org_permission(organization_id, 'welfare.review'));
create policy welfare_categories_update on public.welfare_categories for update to authenticated
  using (public.has_org_permission(organization_id, 'welfare.review'))
  with check (public.has_org_permission(organization_id, 'welfare.review'));

-- welfare_applications: confidential to welfare officers and the applicant.
create policy welfare_applications_select on public.welfare_applications for select to authenticated
  using (
    public.has_org_permission(organization_id, 'welfare.read')
    or public.has_org_permission(organization_id, 'welfare.review')
    or (public.is_org_member(organization_id) and public.is_welfare_applicant(id))
  );

create policy welfare_approvals_select on public.welfare_approvals for select to authenticated
  using (
    public.has_org_permission(organization_id, 'welfare.read')
    or public.has_org_permission(organization_id, 'welfare.review')
    or (public.is_org_member(organization_id) and public.is_welfare_applicant(application_id))
  );

-- events and RSVPs
create policy events_select on public.events for select to authenticated
  using (public.is_org_member(organization_id));
create policy events_insert on public.events for insert to authenticated
  with check (public.has_org_permission(organization_id, 'events.manage') and created_by = (select auth.uid()));
create policy events_update on public.events for update to authenticated
  using (public.has_org_permission(organization_id, 'events.manage'))
  with check (public.has_org_permission(organization_id, 'events.manage'));

create policy event_rsvps_select on public.event_rsvps for select to authenticated
  using (public.is_org_member(organization_id));
create policy event_rsvps_insert on public.event_rsvps for insert to authenticated
  with check (
    profile_id = (select auth.uid())
    and public.is_org_member(organization_id)
    and exists (select 1 from public.events e where e.id = event_id and e.organization_id = event_rsvps.organization_id and e.status = 'scheduled')
  );
create policy event_rsvps_update on public.event_rsvps for update to authenticated
  using (profile_id = (select auth.uid()) and public.is_org_member(organization_id))
  with check (profile_id = (select auth.uid()));

-- tasks: leaders with tasks.manage see and manage all; assignees see their own.
create policy tasks_select on public.tasks for select to authenticated
  using (
    public.has_org_permission(organization_id, 'tasks.manage')
    or (assigned_to = (select auth.uid()) and public.is_org_member(organization_id))
    or public.is_org_leader(organization_id)
  );
create policy tasks_insert on public.tasks for insert to authenticated
  with check (
    public.has_org_permission(organization_id, 'tasks.manage')
    and created_by = (select auth.uid())
    and (assigned_to is null or exists (
      select 1 from public.organization_memberships m
      where m.organization_id = tasks.organization_id and m.profile_id = tasks.assigned_to and m.status = 'active'
    ))
  );
create policy tasks_update on public.tasks for update to authenticated
  using (public.has_org_permission(organization_id, 'tasks.manage'))
  with check (
    public.has_org_permission(organization_id, 'tasks.manage')
    and (assigned_to is null or exists (
      select 1 from public.organization_memberships m
      where m.organization_id = tasks.organization_id and m.profile_id = tasks.assigned_to and m.status = 'active'
    ))
  );
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.has_org_permission(organization_id, 'tasks.manage'));

-- documents
create policy documents_select on public.documents for select to authenticated
  using (
    (visibility = 'members' and public.is_org_member(organization_id))
    or (visibility = 'leaders' and public.is_org_leader(organization_id))
  );
create policy documents_insert on public.documents for insert to authenticated
  with check (public.has_org_permission(organization_id, 'documents.manage') and uploaded_by = (select auth.uid()));
create policy documents_update on public.documents for update to authenticated
  using (public.has_org_permission(organization_id, 'documents.manage'))
  with check (public.has_org_permission(organization_id, 'documents.manage'));
create policy documents_delete on public.documents for delete to authenticated
  using (public.has_org_permission(organization_id, 'documents.manage'));

-- announcements
create policy announcements_select on public.announcements for select to authenticated
  using (
    public.has_org_permission(organization_id, 'governance.manage')
    or (status = 'published' and audience = 'all' and public.is_org_member(organization_id))
    or (status = 'published' and audience = 'leaders' and public.is_org_leader(organization_id))
  );
create policy announcements_insert on public.announcements for insert to authenticated
  with check (public.has_org_permission(organization_id, 'governance.manage') and created_by = (select auth.uid()));
create policy announcements_update on public.announcements for update to authenticated
  using (public.has_org_permission(organization_id, 'governance.manage'))
  with check (public.has_org_permission(organization_id, 'governance.manage'));
create policy announcements_delete on public.announcements for delete to authenticated
  using (public.has_org_permission(organization_id, 'governance.manage') and status = 'draft');

-- polls (created through create_poll; votes through cast_vote)
create policy polls_select on public.polls for select to authenticated
  using (public.is_org_member(organization_id));
create policy polls_update on public.polls for update to authenticated
  using (public.has_org_permission(organization_id, 'governance.manage'))
  with check (public.has_org_permission(organization_id, 'governance.manage'));
create policy poll_options_select on public.poll_options for select to authenticated
  using (public.is_org_member(organization_id));
-- Ballots are secret: a member can see only their own vote. Totals come from get_poll_results.
create policy poll_votes_select on public.poll_votes for select to authenticated
  using (profile_id = (select auth.uid()));

-- invitations
create policy invitations_select on public.invitations for select to authenticated
  using (public.has_org_permission(organization_id, 'settings.manage'));
create policy invitations_update on public.invitations for update to authenticated
  using (public.has_org_permission(organization_id, 'settings.manage') and status = 'pending')
  with check (public.has_org_permission(organization_id, 'settings.manage') and status in ('pending', 'revoked'));

-- notifications
create policy notifications_select on public.notifications for select to authenticated
  using (recipient_profile_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated
  using (recipient_profile_id = (select auth.uid()))
  with check (recipient_profile_id = (select auth.uid()));

-- audit_logs
create policy audit_logs_select on public.audit_logs for select to authenticated
  using (public.has_org_permission(organization_id, 'audit.read'));
