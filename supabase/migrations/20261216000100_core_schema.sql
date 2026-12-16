-- Mizizi family welfare platform: core schema.
--
-- Tenancy model: every family association is an `organization`. A signed-in person is a
-- `profile` (1:1 with auth.users). People join an organization through an
-- `organization_membership` that carries a role; roles hold a list of permission strings.
-- A `member` is the association's register entry for a person; it may exist without a login
-- (for example an elder who never signs in) and is linked to a profile when they join.
--
-- Security model: Row Level Security is enabled on every table. Browser code and server
-- functions both talk to PostgREST with the user's JWT, so these policies are the boundary.
-- Workflow state changes (payments, welfare decisions, invitations, votes) go through
-- SECURITY DEFINER functions that check permissions explicitly and are the only write path.

-- ---------------------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------------------
do $$ begin
  create type public.app_role as enum ('platform_admin', 'support_agent');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------------------
-- Shared trigger helpers
-- ---------------------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.prevent_organization_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id then
    raise exception 'Records cannot be moved between organizations.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Profiles (one per auth user)
-- ---------------------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 120),
  phone text check (phone is null or char_length(phone) <= 40),
  emergency_contact_name text check (emergency_contact_name is null or char_length(emergency_contact_name) <= 120),
  emergency_contact_phone text check (emergency_contact_phone is null or char_length(emergency_contact_phone) <= 40),
  avatar_url text check (avatar_url is null or char_length(avatar_url) <= 1024),
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, phone)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(new.email, ''), '@', 1), ''), 120),
    nullif(left(trim(coalesce(new.raw_user_meta_data ->> 'phone', '')), 40), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Platform staff roles (separate from organization roles).
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);

-- ---------------------------------------------------------------------------------------
-- Organizations, roles and memberships
-- ---------------------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 60),
  status text not null default 'active' check (status in ('active', 'suspended', 'archived')),
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  member_seq integer not null default 0,
  welfare_seq integer not null default 0,
  receipt_seq integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger organizations_touch before update on public.organizations
  for each row execute function public.touch_updated_at();

create table public.organization_roles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 60),
  slug text not null check (slug ~ '^[a-z0-9]+(_[a-z0-9]+)*$' and char_length(slug) <= 60),
  permissions text[] not null default '{}',
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  unique (organization_id, slug),
  unique (organization_id, id),
  constraint organization_roles_known_permissions check (
    permissions <@ array[
      'members.manage', 'contributions.manage', 'payments.record', 'payments.verify',
      'welfare.read', 'welfare.review', 'welfare.disburse', 'finance.read', 'finance.manage',
      'events.manage', 'tasks.manage', 'governance.manage', 'documents.manage',
      'settings.manage', 'audit.read'
    ]::text[]
  )
);

create trigger organization_roles_org_guard before update on public.organization_roles
  for each row execute function public.prevent_organization_change();

create table public.organization_memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role_id uuid not null,
  status text not null default 'active' check (status in ('active', 'suspended', 'left')),
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (organization_id, profile_id),
  foreign key (organization_id, role_id) references public.organization_roles (organization_id, id)
);

create index organization_memberships_profile_idx on public.organization_memberships (profile_id) where status = 'active';

create trigger organization_memberships_org_guard before update on public.organization_memberships
  for each row execute function public.prevent_organization_change();

-- ---------------------------------------------------------------------------------------
-- Authorization helpers (SECURITY DEFINER so policies do not recurse through RLS)
-- ---------------------------------------------------------------------------------------
create or replace function public.is_org_member(_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_memberships m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = _organization_id
      and m.profile_id = auth.uid()
      and m.status = 'active'
      and o.status = 'active'
  );
$$;

create or replace function public.has_org_permission(_organization_id uuid, _permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_memberships m
    join public.organization_roles r on r.id = m.role_id and r.organization_id = m.organization_id
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = _organization_id
      and m.profile_id = auth.uid()
      and m.status = 'active'
      and o.status = 'active'
      and _permission = any (r.permissions)
  );
$$;

-- A leader is anyone whose role carries at least one permission.
create or replace function public.is_org_leader(_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_memberships m
    join public.organization_roles r on r.id = m.role_id and r.organization_id = m.organization_id
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = _organization_id
      and m.profile_id = auth.uid()
      and m.status = 'active'
      and o.status = 'active'
      and cardinality(r.permissions) > 0
  );
$$;

create or replace function public.has_platform_role(_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role = _role);
$$;

-- Two profiles can see each other's names when they share an active organization.
create or replace function public.shares_organization_with(_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_memberships mine
    join public.organization_memberships theirs on theirs.organization_id = mine.organization_id
    where mine.profile_id = auth.uid() and mine.status = 'active'
      and theirs.profile_id = _profile_id
  );
$$;

-- Guard: an organization must always keep at least one active member who can manage settings.
create or replace function public.ensure_settings_manager_remains()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  _org uuid := coalesce(old.organization_id, new.organization_id);
begin
  if not exists (
    select 1
    from public.organization_memberships m
    join public.organization_roles r on r.id = m.role_id
    where m.organization_id = _org
      and m.status = 'active'
      and 'settings.manage' = any (r.permissions)
  ) and exists (select 1 from public.organizations where id = _org) then
    raise exception 'At least one active member must keep the ability to manage this workspace.'
      using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger organization_memberships_keep_manager
  after update or delete on public.organization_memberships
  deferrable initially deferred
  for each row execute function public.ensure_settings_manager_remains();

create constraint trigger organization_roles_keep_manager
  after update on public.organization_roles
  deferrable initially deferred
  for each row execute function public.ensure_settings_manager_remains();

-- ---------------------------------------------------------------------------------------
-- Member register
-- ---------------------------------------------------------------------------------------
create table public.members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete set null,
  membership_number text not null default '', -- assigned by assign_membership_number()
  full_name text not null check (char_length(trim(full_name)) between 1 and 160),
  email text check (email is null or (char_length(email) <= 255 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone text check (phone is null or char_length(phone) <= 40),
  family_branch text check (family_branch is null or char_length(family_branch) <= 120),
  relationship text check (relationship is null or char_length(relationship) <= 120),
  status text not null default 'pending' check (status in ('pending', 'active', 'suspended', 'archived', 'deceased')),
  joined_on date not null default current_date,
  added_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, membership_number),
  unique (organization_id, id)
);

create unique index members_org_profile_unique on public.members (organization_id, profile_id) where profile_id is not null;
create index members_org_status_idx on public.members (organization_id, status);

create or replace function public.assign_membership_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  _prefix text;
  _next integer;
begin
  if new.membership_number is null or new.membership_number = '' then
    update public.organizations
      set member_seq = member_seq + 1
      where id = new.organization_id
      returning member_seq, coalesce(nullif(settings ->> 'member_prefix', ''), 'MZ') into _next, _prefix;
    new.membership_number := upper(_prefix) || '-' || lpad(_next::text, 4, '0');
  end if;
  return new;
end;
$$;

create trigger members_assign_number before insert on public.members
  for each row execute function public.assign_membership_number();
create trigger members_touch before update on public.members
  for each row execute function public.touch_updated_at();
create trigger members_org_guard before update on public.members
  for each row execute function public.prevent_organization_change();

create or replace function public.current_member_id(_organization_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.members where organization_id = _organization_id and profile_id = auth.uid() limit 1;
$$;

create or replace function public.is_own_member(_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.members where id = _member_id and profile_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------------------
-- Contributions
-- ---------------------------------------------------------------------------------------
create table public.contribution_plans (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 120),
  category text not null default 'general' check (char_length(category) between 1 and 80),
  frequency text not null check (frequency in ('monthly', 'quarterly', 'annual', 'one_time', 'special')),
  amount numeric(14, 2) not null check (amount >= 0),
  currency text not null default 'KES' check (currency ~ '^[A-Z]{3}$'),
  due_day smallint check (due_day between 1 and 31),
  is_active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);

create trigger contribution_plans_touch before update on public.contribution_plans
  for each row execute function public.touch_updated_at();
create trigger contribution_plans_org_guard before update on public.contribution_plans
  for each row execute function public.prevent_organization_change();

create table public.contribution_obligations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  member_id uuid not null,
  plan_id uuid,
  description text not null check (char_length(trim(description)) between 2 and 180),
  due_on date not null,
  period_start date,
  period_end date,
  amount_due numeric(14, 2) not null check (amount_due >= 0),
  amount_paid numeric(14, 2) not null default 0 check (amount_paid >= 0),
  status text not null default 'pending' check (status in ('pending', 'partial', 'paid', 'waived')),
  waiver_reason text check (waiver_reason is null or char_length(waiver_reason) <= 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, member_id) references public.members (organization_id, id) on delete restrict,
  foreign key (organization_id, plan_id) references public.contribution_plans (organization_id, id),
  check (period_end is null or period_start is null or period_end >= period_start)
);

create index contribution_obligations_member_idx on public.contribution_obligations (organization_id, member_id);
create index contribution_obligations_due_idx on public.contribution_obligations (organization_id, due_on);
create unique index contribution_obligations_plan_period_unique
  on public.contribution_obligations (member_id, plan_id, due_on) where plan_id is not null;

create trigger contribution_obligations_touch before update on public.contribution_obligations
  for each row execute function public.touch_updated_at();
create trigger contribution_obligations_org_guard before update on public.contribution_obligations
  for each row execute function public.prevent_organization_change();

-- ---------------------------------------------------------------------------------------
-- Payments (money in). Rows are never deleted; corrections are reversals.
-- ---------------------------------------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  member_id uuid not null,
  obligation_id uuid,
  amount numeric(14, 2) not null check (amount > 0 and amount <= 100000000),
  currency text not null default 'KES' check (currency ~ '^[A-Z]{3}$'),
  method text not null check (method in ('mpesa', 'bank', 'cash', 'cheque', 'other')),
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected', 'reversed')),
  provider_reference text check (provider_reference is null or char_length(provider_reference) between 3 and 64),
  receipt_reference text,
  paid_on date not null default current_date,
  notes text check (notes is null or char_length(notes) <= 1000),
  status_reason text check (status_reason is null or char_length(status_reason) <= 1000),
  recorded_by uuid references public.profiles (id) on delete set null,
  verified_by uuid references public.profiles (id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, member_id) references public.members (organization_id, id) on delete restrict,
  foreign key (organization_id, obligation_id) references public.contribution_obligations (organization_id, id),
  check ((status = 'verified') = (verified_at is not null) or status = 'reversed')
);

create unique index payments_provider_reference_unique
  on public.payments (organization_id, upper(provider_reference))
  where provider_reference is not null and status in ('pending', 'verified');
create unique index payments_receipt_unique on public.payments (organization_id, receipt_reference) where receipt_reference is not null;
create index payments_org_created_idx on public.payments (organization_id, created_at desc);
create index payments_member_idx on public.payments (member_id);
create index payments_obligation_idx on public.payments (obligation_id) where obligation_id is not null;

create trigger payments_touch before update on public.payments
  for each row execute function public.touch_updated_at();
create trigger payments_org_guard before update on public.payments
  for each row execute function public.prevent_organization_change();

-- Keep obligation balances derived from verified payments only.
create or replace function public.refresh_obligation_balance(_obligation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _paid numeric(14, 2);
begin
  if _obligation_id is null then return; end if;
  select coalesce(sum(amount), 0) into _paid
    from public.payments where obligation_id = _obligation_id and status = 'verified';
  update public.contribution_obligations
    set amount_paid = _paid,
        status = case
          when status = 'waived' then 'waived'
          when _paid >= amount_due then 'paid'
          when _paid > 0 then 'partial'
          else 'pending'
        end
    where id = _obligation_id;
end;
$$;

create or replace function public.payments_sync_obligation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.obligation_id is distinct from new.obligation_id then
    perform public.refresh_obligation_balance(old.obligation_id);
  end if;
  perform public.refresh_obligation_balance(new.obligation_id);
  return null;
end;
$$;

create trigger payments_sync_obligation after insert or update on public.payments
  for each row execute function public.payments_sync_obligation();

-- ---------------------------------------------------------------------------------------
-- Welfare
-- ---------------------------------------------------------------------------------------
create table public.welfare_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 80),
  description text check (description is null or char_length(description) <= 500),
  max_amount numeric(14, 2) check (max_amount is null or max_amount > 0),
  requires_documents boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id, name),
  unique (organization_id, id)
);

create trigger welfare_categories_org_guard before update on public.welfare_categories
  for each row execute function public.prevent_organization_change();

create table public.welfare_applications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  reference_number text not null,
  applicant_member_id uuid not null,
  category_id uuid,
  title text not null check (char_length(trim(title)) between 3 and 160),
  description text not null check (char_length(trim(description)) between 10 and 5000),
  amount_requested numeric(14, 2) check (amount_requested is null or (amount_requested > 0 and amount_requested <= 100000000)),
  amount_approved numeric(14, 2) check (amount_approved is null or amount_approved > 0),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'submitted'
    check (status in ('submitted', 'under_review', 'info_requested', 'approved', 'rejected', 'disbursed', 'closed')),
  submitted_by uuid references public.profiles (id) on delete set null,
  assigned_to uuid references public.profiles (id) on delete set null,
  submitted_at timestamptz not null default now(),
  last_submitted_at timestamptz not null default now(),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, reference_number),
  unique (organization_id, id),
  foreign key (organization_id, applicant_member_id) references public.members (organization_id, id) on delete restrict,
  foreign key (organization_id, category_id) references public.welfare_categories (organization_id, id)
);

create index welfare_applications_org_status_idx on public.welfare_applications (organization_id, status);
create index welfare_applications_applicant_idx on public.welfare_applications (applicant_member_id);

create trigger welfare_applications_touch before update on public.welfare_applications
  for each row execute function public.touch_updated_at();
create trigger welfare_applications_org_guard before update on public.welfare_applications
  for each row execute function public.prevent_organization_change();

create or replace function public.is_welfare_applicant(_application_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.welfare_applications a
    join public.members m on m.id = a.applicant_member_id
    where a.id = _application_id and (m.profile_id = auth.uid() or a.submitted_by = auth.uid())
  );
$$;

create table public.welfare_approvals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  application_id uuid not null references public.welfare_applications (id) on delete cascade,
  decided_by uuid not null references public.profiles (id),
  decision text not null check (decision in ('approved', 'rejected', 'request_info')),
  reason text not null check (char_length(trim(reason)) between 3 and 2000),
  amount_approved numeric(14, 2) check (amount_approved is null or amount_approved > 0),
  created_at timestamptz not null default now(),
  check ((decision = 'approved') = (amount_approved is not null))
);

create index welfare_approvals_application_idx on public.welfare_approvals (application_id, created_at);

-- ---------------------------------------------------------------------------------------
-- Expenses (money out). Welfare disbursements are expenses linked to an application.
-- ---------------------------------------------------------------------------------------
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  category text not null check (category in ('welfare', 'event', 'administration', 'investment', 'other')),
  description text not null check (char_length(trim(description)) between 2 and 240),
  amount numeric(14, 2) not null check (amount > 0 and amount <= 100000000),
  currency text not null default 'KES' check (currency ~ '^[A-Z]{3}$'),
  method text not null check (method in ('mpesa', 'bank', 'cash', 'cheque', 'other')),
  reference text check (reference is null or char_length(reference) <= 64),
  paid_on date not null default current_date,
  welfare_application_id uuid,
  status text not null default 'recorded' check (status in ('recorded', 'reversed')),
  status_reason text check (status_reason is null or char_length(status_reason) <= 1000),
  recorded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, welfare_application_id) references public.welfare_applications (organization_id, id),
  check ((category = 'welfare') = (welfare_application_id is not null))
);

create index expenses_org_paid_idx on public.expenses (organization_id, paid_on desc);
create index expenses_welfare_idx on public.expenses (welfare_application_id) where welfare_application_id is not null;

create trigger expenses_touch before update on public.expenses
  for each row execute function public.touch_updated_at();
create trigger expenses_org_guard before update on public.expenses
  for each row execute function public.prevent_organization_change();

-- Expenses are append-only: once recorded, only the status (to reversed) and reason may change.
create or replace function public.expenses_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.amount, new.category, new.description, new.method, new.reference, new.paid_on, new.welfare_application_id, new.recorded_by)
     is distinct from
     (old.amount, old.category, old.description, old.method, old.reference, old.paid_on, old.welfare_application_id, old.recorded_by) then
    raise exception 'Recorded expenses cannot be edited. Reverse the expense and record a new one.' using errcode = '42501';
  end if;
  if old.status = 'reversed' then
    raise exception 'This expense has already been reversed.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger expenses_append_only before update on public.expenses
  for each row execute function public.expenses_append_only();

-- ---------------------------------------------------------------------------------------
-- Events, tasks
-- ---------------------------------------------------------------------------------------
create table public.events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 3 and 160),
  event_type text not null default 'family_event' check (event_type in ('meeting', 'family_event', 'fundraiser', 'other')),
  details text check (details is null or char_length(details) <= 3000),
  location text check (location is null or char_length(location) <= 240),
  starts_at timestamptz not null,
  ends_at timestamptz,
  status text not null default 'scheduled' check (status in ('scheduled', 'cancelled', 'completed')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);

create index events_org_starts_idx on public.events (organization_id, starts_at);

create trigger events_touch before update on public.events
  for each row execute function public.touch_updated_at();
create trigger events_org_guard before update on public.events
  for each row execute function public.prevent_organization_change();

create table public.event_rsvps (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  response text not null check (response in ('yes', 'no', 'maybe')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, profile_id)
);

create trigger event_rsvps_touch before update on public.event_rsvps
  for each row execute function public.touch_updated_at();
create trigger event_rsvps_org_guard before update on public.event_rsvps
  for each row execute function public.prevent_organization_change();

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 3 and 180),
  description text check (description is null or char_length(description) <= 3000),
  assigned_to uuid references public.profiles (id) on delete set null,
  due_on date,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'done', 'cancelled')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index tasks_org_status_idx on public.tasks (organization_id, status);
create index tasks_assigned_idx on public.tasks (assigned_to) where assigned_to is not null;

create trigger tasks_touch before update on public.tasks
  for each row execute function public.touch_updated_at();
create trigger tasks_org_guard before update on public.tasks
  for each row execute function public.prevent_organization_change();

-- ---------------------------------------------------------------------------------------
-- Documents (metadata; files live in the private `documents` storage bucket)
-- ---------------------------------------------------------------------------------------
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 180),
  category text not null default 'general' check (char_length(category) between 1 and 80),
  storage_path text not null unique check (char_length(storage_path) <= 512 and storage_path not like '%..%'),
  mime_type text not null,
  size_bytes bigint check (size_bytes is null or (size_bytes > 0 and size_bytes <= 20971520)),
  version_number integer not null default 1 check (version_number >= 1),
  visibility text not null default 'members' check (visibility in ('leaders', 'members')),
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (storage_path like organization_id::text || '/' || visibility || '/%')
);

create index documents_org_created_idx on public.documents (organization_id, created_at desc);

create trigger documents_org_guard before update on public.documents
  for each row execute function public.prevent_organization_change();

-- ---------------------------------------------------------------------------------------
-- Governance: announcements and polls
-- ---------------------------------------------------------------------------------------
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 3 and 160),
  body text not null check (char_length(trim(body)) between 3 and 5000),
  audience text not null default 'all' check (audience in ('all', 'leaders')),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index announcements_org_idx on public.announcements (organization_id, status, published_at desc);

create trigger announcements_touch before update on public.announcements
  for each row execute function public.touch_updated_at();
create trigger announcements_org_guard before update on public.announcements
  for each row execute function public.prevent_organization_change();

create or replace function public.announcements_set_published_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    new.published_at := now();
  end if;
  return new;
end;
$$;

create trigger announcements_published_at before insert or update on public.announcements
  for each row execute function public.announcements_set_published_at();

create table public.polls (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 3 and 200),
  description text check (description is null or char_length(description) <= 3000),
  status text not null default 'open' check (status in ('open', 'closed')),
  closes_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index polls_org_idx on public.polls (organization_id, created_at desc);

create trigger polls_touch before update on public.polls
  for each row execute function public.touch_updated_at();
create trigger polls_org_guard before update on public.polls
  for each row execute function public.prevent_organization_change();

create table public.poll_options (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  poll_id uuid not null references public.polls (id) on delete cascade,
  label text not null check (char_length(trim(label)) between 1 and 200),
  position smallint not null default 0,
  unique (poll_id, label)
);

create table public.poll_votes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  poll_id uuid not null references public.polls (id) on delete cascade,
  option_id uuid not null references public.poll_options (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (poll_id, profile_id)
);

-- ---------------------------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------------------------
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 255),
  role_id uuid not null,
  member_id uuid,
  token_hash bytea not null unique,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  expires_at timestamptz not null default (now() + interval '14 days'),
  invited_by uuid references public.profiles (id) on delete set null,
  accepted_by uuid references public.profiles (id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (organization_id, role_id) references public.organization_roles (organization_id, id) on delete cascade,
  foreign key (organization_id, member_id) references public.members (organization_id, id) on delete set null (member_id)
);

create unique index invitations_pending_email_unique on public.invitations (organization_id, email) where status = 'pending';

-- ---------------------------------------------------------------------------------------
-- Notifications and audit log
-- ---------------------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  recipient_profile_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) <= 200),
  body text not null check (char_length(body) <= 2000),
  notification_type text not null default 'general',
  link text check (link is null or (link like '/%' and char_length(link) <= 300)),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_recipient_idx on public.notifications (recipient_profile_id, organization_id, created_at desc);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor_profile_id uuid references public.profiles (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_logs_org_created_idx on public.audit_logs (organization_id, created_at desc);

create or replace function public.audit_logs_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Audit records cannot be changed or removed.' using errcode = '42501';
end;
$$;

create trigger audit_logs_immutable before update or delete on public.audit_logs
  -- Cascading deletes from a removed organization run inside the FK trigger (depth > 0).
  for each row when (pg_trigger_depth() = 0)
  execute function public.audit_logs_immutable();
