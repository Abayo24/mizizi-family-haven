-- Workflow functions. Each one authenticates the caller, checks permissions explicitly,
-- validates input and performs the state change atomically. Errors raised with SQLSTATE
-- P0001 carry a message that is safe to show to the user.

create or replace function public.require_user()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
begin
  if _uid is null then
    raise exception 'You need to be signed in.' using errcode = '42501';
  end if;
  return _uid;
end;
$$;

create or replace function public.require_permission(_organization_id uuid, _permission text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _uid uuid := public.require_user();
begin
  if not public.has_org_permission(_organization_id, _permission) then
    raise exception 'Your role does not allow this action.' using errcode = '42501';
  end if;
  return _uid;
end;
$$;

create or replace function public.require_member(_organization_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _uid uuid := public.require_user();
begin
  if not public.is_org_member(_organization_id) then
    raise exception 'You are not a member of this family workspace.' using errcode = '42501';
  end if;
  return _uid;
end;
$$;

create or replace function public.next_receipt_reference(_organization_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  _next integer;
begin
  update public.organizations set receipt_seq = receipt_seq + 1
    where id = _organization_id returning receipt_seq into _next;
  return 'RCT-' || to_char(now() at time zone 'Africa/Nairobi', 'YYYY') || '-' || lpad(_next::text, 5, '0');
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Organizations
-- ---------------------------------------------------------------------------------------
create or replace function public.create_organization(org_name text, org_slug text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := public.require_user();
  _org uuid;
  _chair uuid;
  _name text := trim(org_name);
  _slug text := lower(trim(org_slug));
  _display text;
begin
  if char_length(_name) not between 2 and 120 then
    raise exception 'Enter a family association name between 2 and 120 characters.';
  end if;
  if _slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(_slug) > 60 then
    raise exception 'The workspace address can use lowercase letters, numbers and single hyphens.';
  end if;
  if (select count(*) from public.organizations where created_by = _uid) >= 10 then
    raise exception 'You have reached the limit of family workspaces you can create.';
  end if;
  if exists (select 1 from public.organizations where slug = _slug) then
    raise exception 'That workspace address is already taken. Try another one.';
  end if;

  insert into public.organizations (name, slug, created_by, settings)
  values (_name, _slug, _uid, jsonb_build_object('currency', 'KES', 'member_prefix', 'MZ', 'welfare_required_approvals', 1))
  returning id into _org;

  insert into public.organization_roles (organization_id, name, slug, permissions, is_system) values
    (_org, 'Chairperson', 'chairperson', array[
      'members.manage', 'contributions.manage', 'payments.record', 'payments.verify',
      'welfare.read', 'welfare.review', 'welfare.disburse', 'finance.read', 'finance.manage',
      'events.manage', 'tasks.manage', 'governance.manage', 'documents.manage',
      'settings.manage', 'audit.read'], true),
    (_org, 'Secretary', 'secretary', array[
      'members.manage', 'events.manage', 'tasks.manage', 'governance.manage',
      'documents.manage', 'audit.read'], true),
    (_org, 'Treasurer', 'treasurer', array[
      'contributions.manage', 'payments.record', 'payments.verify', 'finance.read',
      'finance.manage', 'welfare.read', 'welfare.disburse', 'audit.read'], true),
    (_org, 'Welfare officer', 'welfare_officer', array['welfare.read', 'welfare.review'], true),
    (_org, 'Member', 'member', array[]::text[], true);

  select id into _chair from public.organization_roles where organization_id = _org and slug = 'chairperson';

  insert into public.organization_memberships (organization_id, profile_id, role_id)
  values (_org, _uid, _chair);

  select coalesce(nullif(trim(p.display_name), ''), split_part(coalesce(u.email, ''), '@', 1), 'Founding member')
    into _display
    from public.profiles p join auth.users u on u.id = p.id where p.id = _uid;

  insert into public.members (organization_id, profile_id, full_name, email, status, added_by)
  select _org, _uid, left(coalesce(nullif(_display, ''), 'Founding member'), 160),
         case when u.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then lower(u.email) end, 'active', _uid
    from auth.users u where u.id = _uid;

  insert into public.welfare_categories (organization_id, name, description, requires_documents) values
    (_org, 'Bereavement', 'Support to a member''s household after a death in the family.', true),
    (_org, 'Medical', 'Hospital bills and urgent medical costs.', true),
    (_org, 'Education', 'School fees and education support.', false),
    (_org, 'Emergency', 'Other urgent hardship such as fire, flood or job loss.', false);

  return jsonb_build_object('organization_id', _org);
end;
$$;

create or replace function public.get_org_people(_organization_id uuid)
returns table (
  membership_id uuid,
  profile_id uuid,
  display_name text,
  email text,
  role_id uuid,
  role_name text,
  role_slug text,
  status text,
  joined_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _can_manage boolean;
begin
  perform public.require_member(_organization_id);
  _can_manage := public.has_org_permission(_organization_id, 'settings.manage');
  return query
    select m.id, m.profile_id, coalesce(nullif(p.display_name, ''), 'Member'),
           case when _can_manage or m.profile_id = auth.uid() then u.email::text end,
           r.id, r.name, r.slug, m.status, m.joined_at
    from public.organization_memberships m
    join public.profiles p on p.id = m.profile_id
    join public.organization_roles r on r.id = m.role_id
    left join auth.users u on u.id = m.profile_id
    where m.organization_id = _organization_id
      and (_can_manage or m.status = 'active')
    order by r.slug = 'member', p.display_name;
end;
$$;

create or replace function public.leave_organization(_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := public.require_member(_organization_id);
begin
  update public.organization_memberships set status = 'left'
    where organization_id = _organization_id and profile_id = _uid;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------------------------
create or replace function public.create_invitation(_organization_id uuid, _email text, _role_id uuid, _member_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := public.require_permission(_organization_id, 'settings.manage');
  _clean text := lower(trim(_email));
  _token text;
  _invitation uuid;
  _expires timestamptz;
begin
  if _clean !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(_clean) > 255 then
    raise exception 'Enter a valid email address.';
  end if;
  if not exists (select 1 from public.organization_roles where id = _role_id and organization_id = _organization_id) then
    raise exception 'Choose a role from this family workspace.';
  end if;
  if _member_id is not null and not exists (
    select 1 from public.members where id = _member_id and organization_id = _organization_id and profile_id is null
  ) then
    raise exception 'That member record is already linked to an account or does not belong to this workspace.';
  end if;
  if exists (
    select 1 from public.organization_memberships m join auth.users u on u.id = m.profile_id
    where m.organization_id = _organization_id and m.status = 'active' and lower(u.email) = _clean
  ) then
    raise exception 'Someone with that email address is already an active member.';
  end if;

  update public.invitations set status = 'revoked'
    where organization_id = _organization_id and email = _clean and status = 'pending';

  _token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  insert into public.invitations (organization_id, email, role_id, member_id, token_hash, invited_by)
  values (_organization_id, _clean, _role_id, _member_id, sha256(convert_to(_token, 'UTF8')), _uid)
  returning id, expires_at into _invitation, _expires;

  return jsonb_build_object('invitation_id', _invitation, 'token', _token, 'expires_at', _expires);
end;
$$;

create or replace function public.get_invitation(_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _inv record;
begin
  perform public.require_user();
  if _token is null or _token !~ '^[a-f0-9]{64}$' then
    return null;
  end if;
  select i.status, i.expires_at, i.email, o.name as organization_name, r.name as role_name, o.status as org_status
    into _inv
    from public.invitations i
    join public.organizations o on o.id = i.organization_id
    join public.organization_roles r on r.id = i.role_id
    where i.token_hash = sha256(convert_to(_token, 'UTF8'));
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'organization_name', _inv.organization_name,
    'role_name', _inv.role_name,
    'email_hint', left(_inv.email, 2) || '***@' || split_part(_inv.email, '@', 2),
    'status', case when _inv.status = 'pending' and _inv.expires_at < now() then 'expired' else _inv.status end
  );
end;
$$;

create or replace function public.accept_invitation(_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := public.require_user();
  _inv public.invitations%rowtype;
  _user_email text;
  _confirmed timestamptz;
  _existing public.organization_memberships%rowtype;
  _member uuid;
  _display text;
begin
  if _token is null or _token !~ '^[a-f0-9]{64}$' then
    raise exception 'This invitation link is not valid.';
  end if;
  select * into _inv from public.invitations where token_hash = sha256(convert_to(_token, 'UTF8')) for update;
  if not found or _inv.status = 'revoked' then
    raise exception 'This invitation link is not valid or has been withdrawn.';
  end if;
  if _inv.status = 'accepted' then
    if _inv.accepted_by = _uid then
      return jsonb_build_object('organization_id', _inv.organization_id);
    end if;
    raise exception 'This invitation has already been used.';
  end if;
  if _inv.expires_at < now() then
    raise exception 'This invitation has expired. Ask a family leader to send a new one.';
  end if;

  select lower(email), email_confirmed_at into _user_email, _confirmed from auth.users where id = _uid;
  if _user_email is distinct from _inv.email then
    raise exception 'This invitation was sent to a different email address. Sign in with that address to accept it.';
  end if;
  if _confirmed is null then
    raise exception 'Confirm your email address before accepting the invitation.';
  end if;

  select coalesce(nullif(trim(display_name), ''), split_part(_user_email, '@', 1)) into _display
    from public.profiles where id = _uid;

  select * into _existing from public.organization_memberships
    where organization_id = _inv.organization_id and profile_id = _uid;
  if found then
    if _existing.status = 'suspended' then
      raise exception 'Your membership in this workspace is suspended. Contact a family leader.';
    end if;
    update public.organization_memberships set status = 'active', role_id = _inv.role_id
      where id = _existing.id;
  else
    insert into public.organization_memberships (organization_id, profile_id, role_id)
    values (_inv.organization_id, _uid, _inv.role_id);
  end if;

  -- Link or create the member register entry.
  select id into _member from public.members where organization_id = _inv.organization_id and profile_id = _uid;
  if _member is null and _inv.member_id is not null then
    update public.members set profile_id = _uid, status = case when status = 'pending' then 'active' else status end
      where id = _inv.member_id and profile_id is null
      returning id into _member;
  end if;
  if _member is null then
    update public.members set profile_id = _uid, status = case when status = 'pending' then 'active' else status end
      where id = (
        select id from public.members
        where organization_id = _inv.organization_id and profile_id is null and lower(email) = _inv.email
        order by created_at limit 1
      )
      returning id into _member;
  end if;
  if _member is null then
    insert into public.members (organization_id, profile_id, full_name, email, status, added_by)
    values (_inv.organization_id, _uid, left(coalesce(nullif(_display, ''), 'Member'), 160), _user_email, 'active', _inv.invited_by);
  end if;

  update public.invitations set status = 'accepted', accepted_by = _uid, accepted_at = now() where id = _inv.id;

  perform public.notify_permission_holders(_inv.organization_id, 'settings.manage',
    'Invitation accepted', coalesce(_display, _user_email) || ' joined the family workspace.', 'membership', '/settings');

  return jsonb_build_object('organization_id', _inv.organization_id);
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Contributions
-- ---------------------------------------------------------------------------------------
create or replace function public.generate_plan_obligations(
  _plan_id uuid, _due_on date, _description text, _period_start date default null, _period_end date default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  _plan public.contribution_plans%rowtype;
  _uid uuid;
  _count integer;
begin
  select * into _plan from public.contribution_plans where id = _plan_id;
  if not found then
    raise exception 'Contribution plan not found.';
  end if;
  _uid := public.require_permission(_plan.organization_id, 'contributions.manage');
  if not _plan.is_active then
    raise exception 'This contribution plan is not active.';
  end if;
  if _due_on is null then
    raise exception 'Choose a due date.';
  end if;
  if char_length(trim(coalesce(_description, ''))) not between 2 and 180 then
    raise exception 'Enter a description between 2 and 180 characters.';
  end if;

  insert into public.contribution_obligations
    (organization_id, member_id, plan_id, description, due_on, period_start, period_end, amount_due, created_by)
  select _plan.organization_id, m.id, _plan.id, trim(_description), _due_on, _period_start, _period_end, _plan.amount, _uid
  from public.members m
  where m.organization_id = _plan.organization_id and m.status = 'active'
  on conflict (member_id, plan_id, due_on) where plan_id is not null do nothing;

  get diagnostics _count = row_count;
  return _count;
end;
$$;

create or replace function public.waive_obligation(_obligation_id uuid, _reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _ob public.contribution_obligations%rowtype;
begin
  select * into _ob from public.contribution_obligations where id = _obligation_id for update;
  if not found then
    raise exception 'Contribution not found.';
  end if;
  perform public.require_permission(_ob.organization_id, 'contributions.manage');
  if _ob.status in ('paid', 'waived') then
    raise exception 'Only unpaid contributions can be waived.';
  end if;
  if char_length(trim(coalesce(_reason, ''))) < 3 then
    raise exception 'Give a reason for the waiver.';
  end if;
  update public.contribution_obligations set status = 'waived', waiver_reason = left(trim(_reason), 500)
    where id = _obligation_id;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------------------------
create or replace function public.validate_payment_input(
  _organization_id uuid, _member_id uuid, _amount numeric, _method text, _reference text, _obligation_id uuid, _paid_on date
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _clean text := nullif(upper(regexp_replace(coalesce(_reference, ''), '\s', '', 'g')), '');
begin
  if _amount is null or _amount <= 0 or _amount > 100000000 then
    raise exception 'Enter an amount greater than zero.';
  end if;
  if _method not in ('mpesa', 'bank', 'cash', 'cheque', 'other') then
    raise exception 'Choose a payment method.';
  end if;
  if _method = 'mpesa' and (_clean is null or _clean !~ '^[A-Z0-9]{8,12}$') then
    raise exception 'Enter the M-Pesa transaction code from the confirmation message (for example QJK3XY7ABC).';
  end if;
  if _clean is not null and char_length(_clean) not between 3 and 64 then
    raise exception 'The payment reference must be between 3 and 64 characters.';
  end if;
  if _paid_on is null or _paid_on > (now() at time zone 'Africa/Nairobi')::date + 1 or _paid_on < date '2000-01-01' then
    raise exception 'Enter the date the payment was made.';
  end if;
  if not exists (select 1 from public.members where id = _member_id and organization_id = _organization_id) then
    raise exception 'Choose a member from this family workspace.';
  end if;
  if _obligation_id is not null and not exists (
    select 1 from public.contribution_obligations
    where id = _obligation_id and organization_id = _organization_id and member_id = _member_id and status <> 'waived'
  ) then
    raise exception 'That contribution does not belong to this member.';
  end if;
  if _clean is not null and exists (
    select 1 from public.payments
    where organization_id = _organization_id and upper(provider_reference) = _clean and status in ('pending', 'verified')
  ) then
    raise exception 'A payment with reference % has already been recorded.', _clean;
  end if;
  return _clean;
end;
$$;

create or replace function public.record_payment(
  _organization_id uuid,
  _member_id uuid,
  _amount numeric,
  _method text,
  _paid_on date,
  _provider_reference text default null,
  _obligation_id uuid default null,
  _notes text default null,
  _mark_verified boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := public.require_permission(_organization_id, 'payments.record');
  _ref text;
  _id uuid;
  _receipt text;
begin
  if _mark_verified then
    perform public.require_permission(_organization_id, 'payments.verify');
  end if;
  _ref := public.validate_payment_input(_organization_id, _member_id, _amount, _method, _provider_reference, _obligation_id, _paid_on);
  if _mark_verified then
    _receipt := public.next_receipt_reference(_organization_id);
  end if;

  insert into public.payments (
    organization_id, member_id, obligation_id, amount, method, provider_reference, paid_on, notes,
    recorded_by, status, verified_by, verified_at, receipt_reference
  ) values (
    _organization_id, _member_id, _obligation_id, round(_amount, 2), _method, _ref, _paid_on,
    nullif(left(trim(coalesce(_notes, '')), 1000), ''), _uid,
    case when _mark_verified then 'verified' else 'pending' end,
    case when _mark_verified then _uid end,
    case when _mark_verified then now() end,
    _receipt
  ) returning id into _id;

  return jsonb_build_object('id', _id, 'status', case when _mark_verified then 'verified' else 'pending' end, 'receipt_reference', _receipt);
end;
$$;

create or replace function public.submit_my_payment(
  _organization_id uuid,
  _amount numeric,
  _method text,
  _paid_on date,
  _provider_reference text,
  _obligation_id uuid default null,
  _notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := public.require_member(_organization_id);
  _member uuid := public.current_member_id(_organization_id);
  _ref text;
  _id uuid;
begin
  if _member is null then
    raise exception 'Your account is not linked to a member record yet. Ask the secretary to link it.';
  end if;
  if _method not in ('mpesa', 'bank', 'other') then
    raise exception 'Cash and cheque payments are recorded by the treasurer.';
  end if;
  if nullif(trim(coalesce(_provider_reference, '')), '') is null then
    raise exception 'Enter the transaction reference so the treasurer can verify the payment.';
  end if;
  _ref := public.validate_payment_input(_organization_id, _member, _amount, _method, _provider_reference, _obligation_id, _paid_on);

  insert into public.payments (organization_id, member_id, obligation_id, amount, method, provider_reference, paid_on, notes, recorded_by, status)
  values (_organization_id, _member, _obligation_id, round(_amount, 2), _method, _ref, _paid_on,
          nullif(left(trim(coalesce(_notes, '')), 1000), ''), _uid, 'pending')
  returning id into _id;

  return jsonb_build_object('id', _id, 'status', 'pending');
end;
$$;

create or replace function public.verify_payment(_payment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _p public.payments%rowtype;
  _uid uuid;
  _receipt text;
begin
  select * into _p from public.payments where id = _payment_id for update;
  if not found then
    raise exception 'Payment not found.';
  end if;
  _uid := public.require_permission(_p.organization_id, 'payments.verify');
  if _p.status <> 'pending' then
    raise exception 'Only pending payments can be verified.';
  end if;
  _receipt := public.next_receipt_reference(_p.organization_id);
  update public.payments
    set status = 'verified', verified_by = _uid, verified_at = now(), receipt_reference = _receipt, status_reason = null
    where id = _payment_id;
  return jsonb_build_object('id', _payment_id, 'status', 'verified', 'receipt_reference', _receipt);
end;
$$;

create or replace function public.reject_payment(_payment_id uuid, _reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _p public.payments%rowtype;
begin
  select * into _p from public.payments where id = _payment_id for update;
  if not found then
    raise exception 'Payment not found.';
  end if;
  perform public.require_permission(_p.organization_id, 'payments.verify');
  if _p.status <> 'pending' then
    raise exception 'Only pending payments can be rejected.';
  end if;
  if char_length(trim(coalesce(_reason, ''))) < 3 then
    raise exception 'Give a reason so the member knows what to correct.';
  end if;
  update public.payments set status = 'rejected', status_reason = left(trim(_reason), 1000) where id = _payment_id;
end;
$$;

create or replace function public.reverse_payment(_payment_id uuid, _reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _p public.payments%rowtype;
begin
  select * into _p from public.payments where id = _payment_id for update;
  if not found then
    raise exception 'Payment not found.';
  end if;
  perform public.require_permission(_p.organization_id, 'payments.verify');
  if _p.status <> 'verified' then
    raise exception 'Only verified payments can be reversed.';
  end if;
  if char_length(trim(coalesce(_reason, ''))) < 3 then
    raise exception 'Give a reason for the reversal.';
  end if;
  update public.payments set status = 'reversed', status_reason = left(trim(_reason), 1000) where id = _payment_id;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------------------------
create or replace function public.reverse_expense(_expense_id uuid, _reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _e public.expenses%rowtype;
begin
  select * into _e from public.expenses where id = _expense_id for update;
  if not found then
    raise exception 'Expense not found.';
  end if;
  perform public.require_permission(_e.organization_id, 'finance.manage');
  if _e.status <> 'recorded' then
    raise exception 'This expense has already been reversed.';
  end if;
  if char_length(trim(coalesce(_reason, ''))) < 3 then
    raise exception 'Give a reason for the reversal.';
  end if;
  update public.expenses set status = 'reversed', status_reason = left(trim(_reason), 1000) where id = _expense_id;
  if _e.welfare_application_id is not null then
    update public.welfare_applications set status = 'approved'
      where id = _e.welfare_application_id and status = 'disbursed';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Welfare
-- ---------------------------------------------------------------------------------------
create or replace function public.submit_welfare_application(
  _organization_id uuid,
  _title text,
  _description text,
  _amount_requested numeric default null,
  _category_id uuid default null,
  _priority text default 'normal',
  _applicant_member_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := public.require_member(_organization_id);
  _own uuid := public.current_member_id(_organization_id);
  _applicant uuid := coalesce(_applicant_member_id, _own);
  _seq integer;
  _ref text;
  _id uuid;
begin
  if _applicant is null then
    raise exception 'Your account is not linked to a member record yet. Ask the secretary to link it.';
  end if;
  if _applicant is distinct from _own
     and not (public.has_org_permission(_organization_id, 'welfare.review') or public.has_org_permission(_organization_id, 'members.manage')) then
    raise exception 'Only welfare officers can submit a request on behalf of another member.';
  end if;
  if not exists (select 1 from public.members where id = _applicant and organization_id = _organization_id and status = 'active') then
    raise exception 'Welfare requests can only be made for active members.';
  end if;
  if _category_id is not null and not exists (
    select 1 from public.welfare_categories where id = _category_id and organization_id = _organization_id and is_active
  ) then
    raise exception 'Choose an available welfare category.';
  end if;
  if _priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'Choose a priority.';
  end if;
  if char_length(trim(coalesce(_title, ''))) not between 3 and 160 then
    raise exception 'Enter a short title between 3 and 160 characters.';
  end if;
  if char_length(trim(coalesce(_description, ''))) not between 10 and 5000 then
    raise exception 'Describe the situation in at least 10 characters.';
  end if;
  if _amount_requested is not null and (_amount_requested <= 0 or _amount_requested > 100000000) then
    raise exception 'Enter a requested amount greater than zero.';
  end if;

  update public.organizations set welfare_seq = welfare_seq + 1 where id = _organization_id returning welfare_seq into _seq;
  _ref := 'WF-' || to_char(now() at time zone 'Africa/Nairobi', 'YYYY') || '-' || lpad(_seq::text, 4, '0');

  insert into public.welfare_applications
    (organization_id, reference_number, applicant_member_id, category_id, title, description, amount_requested, priority, submitted_by)
  values
    (_organization_id, _ref, _applicant, _category_id, trim(_title), trim(_description),
     round(_amount_requested, 2), _priority, _uid)
  returning id into _id;

  return jsonb_build_object('id', _id, 'reference_number', _ref);
end;
$$;

create or replace function public.review_welfare_application(
  application_id uuid, decision text, decision_reason text, approved_amount numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _app public.welfare_applications%rowtype;
  _uid uuid;
  _max numeric;
  _required integer;
  _approvals integer;
  _final_amount numeric;
  _new_status text;
begin
  select * into _app from public.welfare_applications where id = application_id for update;
  if not found then
    raise exception 'Welfare request not found.';
  end if;
  _uid := public.require_permission(_app.organization_id, 'welfare.review');

  if _app.status not in ('submitted', 'under_review') then
    raise exception 'This request is not waiting for a decision.';
  end if;
  if public.is_welfare_applicant(_app.id) then
    raise exception 'You cannot decide on a request you made or submitted. Another officer must review it.';
  end if;
  if decision not in ('approved', 'rejected', 'request_info') then
    raise exception 'Choose a decision.';
  end if;
  if char_length(trim(coalesce(decision_reason, ''))) not between 3 and 2000 then
    raise exception 'Record a reason for the decision.';
  end if;
  if decision = 'approved' then
    if approved_amount is null or approved_amount <= 0 or approved_amount > 100000000 then
      raise exception 'Enter the amount to approve.';
    end if;
    select max_amount into _max from public.welfare_categories where id = _app.category_id;
    if _max is not null and approved_amount > _max then
      raise exception 'The approved amount is above this category''s limit of %.', to_char(_max, 'FM999,999,999,990.00');
    end if;
    if exists (
      select 1 from public.welfare_approvals
      where welfare_approvals.application_id = _app.id and decided_by = _uid
        and welfare_approvals.decision = 'approved' and created_at >= _app.last_submitted_at
    ) then
      raise exception 'You have already approved this request. Another officer needs to add their approval.';
    end if;
  elsif approved_amount is not null then
    raise exception 'An amount is only used for approval.';
  end if;

  insert into public.welfare_approvals (organization_id, application_id, decided_by, decision, reason, amount_approved)
  values (_app.organization_id, _app.id, _uid, decision, trim(decision_reason),
          case when decision = 'approved' then round(approved_amount, 2) end);

  if decision = 'rejected' then
    _new_status := 'rejected';
    update public.welfare_applications set status = 'rejected', decided_at = now() where id = _app.id;
  elsif decision = 'request_info' then
    _new_status := 'info_requested';
    update public.welfare_applications set status = 'info_requested' where id = _app.id;
  else
    select least(greatest(coalesce((settings ->> 'welfare_required_approvals')::integer, 1), 1), 5)
      into _required from public.organizations where id = _app.organization_id;
    select count(distinct decided_by), min(amount_approved) into _approvals, _final_amount
      from public.welfare_approvals
      where welfare_approvals.application_id = _app.id and welfare_approvals.decision = 'approved'
        and created_at >= _app.last_submitted_at;
    if _approvals >= _required then
      _new_status := 'approved';
      update public.welfare_applications
        set status = 'approved', amount_approved = _final_amount, decided_at = now() where id = _app.id;
    else
      _new_status := 'under_review';
      update public.welfare_applications set status = 'under_review' where id = _app.id;
    end if;
  end if;

  return jsonb_build_object('status', _new_status, 'approvals', coalesce(_approvals, 0), 'required', coalesce(_required, 1));
end;
$$;

create or replace function public.resubmit_welfare_application(_application_id uuid, _additional_information text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _app public.welfare_applications%rowtype;
begin
  select * into _app from public.welfare_applications where id = _application_id for update;
  if not found or not public.is_welfare_applicant(_application_id) then
    raise exception 'Welfare request not found.';
  end if;
  perform public.require_member(_app.organization_id);
  if _app.status <> 'info_requested' then
    raise exception 'This request is not waiting for more information.';
  end if;
  if char_length(trim(coalesce(_additional_information, ''))) not between 3 and 3000 then
    raise exception 'Add the information the reviewers asked for.';
  end if;
  update public.welfare_applications
    set description = left(description || E'\n\n— Additional information (' ||
          to_char(now() at time zone 'Africa/Nairobi', 'DD Mon YYYY') || E') —\n' || trim(_additional_information), 10000),
        status = 'submitted',
        last_submitted_at = now()
    where id = _application_id;
end;
$$;

create or replace function public.withdraw_welfare_application(_application_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _app public.welfare_applications%rowtype;
begin
  select * into _app from public.welfare_applications where id = _application_id for update;
  if not found or not public.is_welfare_applicant(_application_id) then
    raise exception 'Welfare request not found.';
  end if;
  if _app.status not in ('submitted', 'under_review', 'info_requested') then
    raise exception 'This request can no longer be withdrawn.';
  end if;
  update public.welfare_applications set status = 'closed', decided_at = now() where id = _application_id;
end;
$$;

create or replace function public.disburse_welfare(
  _application_id uuid, _amount numeric, _method text, _paid_on date, _reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _app public.welfare_applications%rowtype;
  _uid uuid;
  _already numeric;
  _expense uuid;
  _status text;
begin
  select * into _app from public.welfare_applications where id = _application_id for update;
  if not found then
    raise exception 'Welfare request not found.';
  end if;
  _uid := public.require_permission(_app.organization_id, 'welfare.disburse');
  if _app.status <> 'approved' then
    raise exception 'Only approved requests can be disbursed.';
  end if;
  if public.is_welfare_applicant(_app.id) then
    raise exception 'You cannot disburse support for a request you made or submitted.';
  end if;
  if _amount is null or _amount <= 0 then
    raise exception 'Enter an amount greater than zero.';
  end if;
  if _method not in ('mpesa', 'bank', 'cash', 'cheque', 'other') then
    raise exception 'Choose a payment method.';
  end if;
  if _paid_on is null or _paid_on > (now() at time zone 'Africa/Nairobi')::date + 1 then
    raise exception 'Enter the date the support was paid.';
  end if;

  select coalesce(sum(amount), 0) into _already
    from public.expenses where welfare_application_id = _app.id and status = 'recorded';
  if _already + _amount > _app.amount_approved then
    raise exception 'This would pay out more than the approved amount (% remaining).',
      to_char(_app.amount_approved - _already, 'FM999,999,999,990.00');
  end if;

  insert into public.expenses (organization_id, category, description, amount, method, reference, paid_on, welfare_application_id, recorded_by)
  values (_app.organization_id, 'welfare', 'Welfare support ' || _app.reference_number, round(_amount, 2), _method,
          nullif(left(upper(trim(coalesce(_reference, ''))), 64), ''), _paid_on, _app.id, _uid)
  returning id into _expense;

  if _already + _amount >= _app.amount_approved then
    update public.welfare_applications set status = 'disbursed' where id = _app.id;
    _status := 'disbursed';
  else
    _status := 'approved';
  end if;

  return jsonb_build_object('expense_id', _expense, 'total_disbursed', _already + _amount, 'status', _status);
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------------------
create or replace function public.set_task_status(_task_id uuid, _status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _t public.tasks%rowtype;
begin
  select * into _t from public.tasks where id = _task_id for update;
  if not found then
    raise exception 'Task not found.';
  end if;
  perform public.require_member(_t.organization_id);
  if not (public.has_org_permission(_t.organization_id, 'tasks.manage') or _t.assigned_to = auth.uid()) then
    raise exception 'Only the person assigned or a task manager can update this task.' using errcode = '42501';
  end if;
  if _status not in ('open', 'in_progress', 'done', 'cancelled') then
    raise exception 'Choose a task status.';
  end if;
  update public.tasks set status = _status where id = _task_id;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Event RSVPs
-- ---------------------------------------------------------------------------------------
create or replace function public.respond_to_event(_event_id uuid, _response text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _event public.events%rowtype;
  _uid uuid;
begin
  select * into _event from public.events where id = _event_id;
  if not found then
    raise exception 'Event not found.';
  end if;
  _uid := public.require_member(_event.organization_id);
  if _event.status <> 'scheduled' then
    raise exception 'This event is no longer taking responses.';
  end if;
  if _response not in ('yes', 'no', 'maybe') then
    raise exception 'Choose yes, no or maybe.';
  end if;
  insert into public.event_rsvps (organization_id, event_id, profile_id, response)
  values (_event.organization_id, _event_id, _uid, _response)
  on conflict (event_id, profile_id) do update set response = excluded.response;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Polls
-- ---------------------------------------------------------------------------------------
create or replace function public.create_poll(
  _organization_id uuid, _title text, _description text, _options text[], _closes_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := public.require_permission(_organization_id, 'governance.manage');
  _poll uuid;
  _clean text[];
begin
  select array_agg(distinct trim(o)) into _clean from unnest(_options) o where trim(o) <> '';
  if _clean is null or cardinality(_clean) < 2 or cardinality(_clean) > 10 then
    raise exception 'A vote needs between 2 and 10 different options.';
  end if;
  if exists (select 1 from unnest(_clean) o where char_length(o) > 200) then
    raise exception 'Each option must be 200 characters or fewer.';
  end if;
  if char_length(trim(coalesce(_title, ''))) not between 3 and 200 then
    raise exception 'Enter a question between 3 and 200 characters.';
  end if;
  if _closes_at is not null and _closes_at <= now() then
    raise exception 'The closing time must be in the future.';
  end if;

  insert into public.polls (organization_id, title, description, closes_at, created_by)
  values (_organization_id, trim(_title), nullif(left(trim(coalesce(_description, '')), 3000), ''), _closes_at, _uid)
  returning id into _poll;

  insert into public.poll_options (organization_id, poll_id, label, position)
  select _organization_id, _poll, trim(o.label), o.ord - 1
  from unnest(_options) with ordinality as o(label, ord)
  where trim(o.label) <> ''
  on conflict (poll_id, label) do nothing;
  return _poll;
end;
$$;

create or replace function public.cast_vote(_poll_id uuid, _option_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _poll public.polls%rowtype;
  _uid uuid;
begin
  select * into _poll from public.polls where id = _poll_id;
  if not found then
    raise exception 'Vote not found.';
  end if;
  _uid := public.require_member(_poll.organization_id);
  if _poll.status <> 'open' or (_poll.closes_at is not null and _poll.closes_at <= now()) then
    raise exception 'This vote is closed.';
  end if;
  if not exists (select 1 from public.poll_options where id = _option_id and poll_id = _poll_id) then
    raise exception 'Choose one of the options.';
  end if;
  insert into public.poll_votes (organization_id, poll_id, option_id, profile_id)
  values (_poll.organization_id, _poll_id, _option_id, _uid)
  on conflict (poll_id, profile_id) do nothing;
  if not found then
    raise exception 'You have already voted.';
  end if;
end;
$$;

create or replace function public.get_poll_results(_poll_id uuid)
returns table (option_id uuid, label text, votes bigint, total_votes bigint, my_option_id uuid, results_visible boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _poll public.polls%rowtype;
  _mine uuid;
  _visible boolean;
  _total bigint;
begin
  select * into _poll from public.polls where id = _poll_id;
  if not found then
    raise exception 'Vote not found.';
  end if;
  perform public.require_member(_poll.organization_id);
  select pv.option_id into _mine from public.poll_votes pv where pv.poll_id = _poll_id and pv.profile_id = auth.uid();
  _visible := _mine is not null
    or _poll.status = 'closed'
    or (_poll.closes_at is not null and _poll.closes_at <= now())
    or public.has_org_permission(_poll.organization_id, 'governance.manage');
  select count(*) into _total from public.poll_votes pv where pv.poll_id = _poll_id;
  return query
    select o.id, o.label,
           case when _visible then (select count(*) from public.poll_votes v where v.option_id = o.id) end,
           _total, _mine, _visible
    from public.poll_options o
    where o.poll_id = _poll_id
    order by o.position, o.label;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Reporting
-- ---------------------------------------------------------------------------------------
create or replace function public.get_org_dashboard_summary(_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _today date := (now() at time zone 'Africa/Nairobi')::date;
  _month_start date := date_trunc('month', _today)::date;
  _money boolean;
  _welfare boolean;
  _result jsonb;
begin
  perform public.require_member(_organization_id);
  _money := public.has_org_permission(_organization_id, 'finance.read')
         or public.has_org_permission(_organization_id, 'contributions.manage')
         or public.has_org_permission(_organization_id, 'payments.record');
  _welfare := public.has_org_permission(_organization_id, 'welfare.read')
           or public.has_org_permission(_organization_id, 'welfare.review');

  select jsonb_build_object(
    'activeMembers', (select count(*) from public.members where organization_id = _organization_id and status = 'active'),
    'pendingMembers', (select count(*) from public.members where organization_id = _organization_id and status = 'pending'),
    'upcomingEvents', (select count(*) from public.events where organization_id = _organization_id and status = 'scheduled' and starts_at >= now()),
    'openTasks', (select count(*) from public.tasks where organization_id = _organization_id and status in ('open', 'in_progress')),
    'outstandingContributions', case when _money then (
      select coalesce(sum(amount_due - amount_paid), 0) from public.contribution_obligations
      where organization_id = _organization_id and status in ('pending', 'partial')) end,
    'overdueContributions', case when _money then (
      select coalesce(sum(amount_due - amount_paid), 0) from public.contribution_obligations
      where organization_id = _organization_id and status in ('pending', 'partial') and due_on < _today) end,
    'receivedThisMonthKes', case when _money then (
      select coalesce(sum(amount), 0) from public.payments
      where organization_id = _organization_id and status = 'verified' and paid_on >= _month_start) end,
    'spentThisMonthKes', case when _money then (
      select coalesce(sum(amount), 0) from public.expenses
      where organization_id = _organization_id and status = 'recorded' and paid_on >= _month_start) end,
    'balanceKes', case when _money then (
      (select coalesce(sum(amount), 0) from public.payments where organization_id = _organization_id and status = 'verified')
      - (select coalesce(sum(amount), 0) from public.expenses where organization_id = _organization_id and status = 'recorded')) end,
    'pendingPayments', case when _money then (
      select count(*) from public.payments where organization_id = _organization_id and status = 'pending') end,
    'openWelfareCases', case when _welfare then (
      select count(*) from public.welfare_applications
      where organization_id = _organization_id and status in ('submitted', 'under_review', 'info_requested', 'approved')) end
  ) into _result;
  return _result;
end;
$$;

create or replace function public.get_finance_overview(_organization_id uuid, _months integer default 12)
returns table (month date, income numeric, expenses numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _span integer := least(greatest(coalesce(_months, 12), 1), 36);
  _start date := (date_trunc('month', (now() at time zone 'Africa/Nairobi')::date) - make_interval(months => _span - 1))::date;
begin
  if not (public.has_org_permission(_organization_id, 'finance.read') or public.has_org_permission(_organization_id, 'finance.manage')) then
    raise exception 'Your role does not allow viewing family finances.' using errcode = '42501';
  end if;
  return query
    with months as (
      select generate_series(_start, _start + make_interval(months => _span - 1), interval '1 month')::date as m
    )
    select months.m,
      coalesce((select sum(p.amount) from public.payments p
        where p.organization_id = _organization_id and p.status = 'verified'
          and p.paid_on >= months.m and p.paid_on < (months.m + interval '1 month')::date), 0)::numeric,
      coalesce((select sum(e.amount) from public.expenses e
        where e.organization_id = _organization_id and e.status = 'recorded'
          and e.paid_on >= months.m and e.paid_on < (months.m + interval '1 month')::date), 0)::numeric
    from months
    order by months.m;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Function privileges for the RPC surface
-- ---------------------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.create_organization(text, text),
  public.get_org_people(uuid),
  public.leave_organization(uuid),
  public.create_invitation(uuid, text, uuid, uuid),
  public.get_invitation(text),
  public.accept_invitation(text),
  public.generate_plan_obligations(uuid, date, text, date, date),
  public.waive_obligation(uuid, text),
  public.record_payment(uuid, uuid, numeric, text, date, text, uuid, text, boolean),
  public.submit_my_payment(uuid, numeric, text, date, text, uuid, text),
  public.verify_payment(uuid),
  public.reject_payment(uuid, text),
  public.reverse_payment(uuid, text),
  public.reverse_expense(uuid, text),
  public.submit_welfare_application(uuid, text, text, numeric, uuid, text, uuid),
  public.review_welfare_application(uuid, text, text, numeric),
  public.resubmit_welfare_application(uuid, text),
  public.withdraw_welfare_application(uuid),
  public.disburse_welfare(uuid, numeric, text, date, text),
  public.set_task_status(uuid, text),
  public.respond_to_event(uuid, text),
  public.create_poll(uuid, text, text, text[], timestamptz),
  public.cast_vote(uuid, uuid),
  public.get_poll_results(uuid),
  public.get_org_dashboard_summary(uuid),
  public.get_finance_overview(uuid, integer)
to authenticated;
grant execute on all functions in schema public to service_role;
