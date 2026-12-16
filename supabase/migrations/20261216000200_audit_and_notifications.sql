-- Audit trail and in-app notifications, driven by triggers so no write path can skip them.

-- ---------------------------------------------------------------------------------------
-- Audit
-- ---------------------------------------------------------------------------------------
create or replace function public.write_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  _row jsonb;
  _old jsonb;
  _changed text[];
  _details jsonb := '{}'::jsonb;
  _action text;
  _org uuid;
begin
  -- Rows removed by a cascading organization delete are not audited (the tenant is gone).
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return null;
  end if;

  _row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  _org := case when tg_table_name = 'organizations' then (_row ->> 'id')::uuid else (_row ->> 'organization_id')::uuid end;

  if tg_op = 'UPDATE' then
    _old := to_jsonb(old);
    select array_agg(n.key order by n.key) into _changed
      from jsonb_each(_row) n
      where n.value is distinct from (_old -> n.key)
        and n.key not in ('updated_at', 'member_seq', 'welfare_seq', 'receipt_seq', 'token_hash', 'amount_paid');
    if _changed is null then
      return null;
    end if;
    _details := jsonb_build_object('changed', to_jsonb(_changed));
    if (_row ? 'status') and (_row -> 'status') is distinct from (_old -> 'status') then
      _details := _details || jsonb_build_object('from', _old -> 'status', 'to', _row -> 'status');
      _action := _row ->> 'status';
    else
      _action := 'updated';
    end if;
  elsif tg_op = 'INSERT' then
    _action := 'created';
    if _row ? 'status' then
      _details := jsonb_build_object('status', _row -> 'status');
    end if;
  else
    _action := 'removed';
  end if;

  _details := _details || jsonb_strip_nulls(jsonb_build_object(
    'amount', _row -> 'amount',
    'label', coalesce(
      _row ->> 'reference_number', _row ->> 'receipt_reference', _row ->> 'membership_number',
      _row ->> 'title', _row ->> 'name', _row ->> 'email', _row ->> 'description'
    )
  ));

  insert into public.audit_logs (organization_id, actor_profile_id, action, entity_type, entity_id, details)
  values (_org, auth.uid(), _action, tg_table_name, (_row ->> 'id')::uuid, _details);
  return null;
end;
$$;

do $$
declare
  _table text;
begin
  foreach _table in array array[
    'organizations', 'organization_roles', 'organization_memberships', 'members',
    'contribution_plans', 'contribution_obligations', 'payments', 'expenses',
    'welfare_categories', 'welfare_applications', 'welfare_approvals',
    'events', 'tasks', 'documents', 'announcements', 'polls', 'invitations'
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.write_audit()',
      _table || '_audit', _table
    );
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------
-- Notification helpers
-- ---------------------------------------------------------------------------------------
create or replace function public.notify_profile(
  _organization_id uuid, _profile_id uuid, _title text, _body text, _type text, _link text
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (organization_id, recipient_profile_id, title, body, notification_type, link)
  select _organization_id, _profile_id, left(_title, 200), left(_body, 2000), _type, _link
  where _profile_id is not null and _profile_id is distinct from auth.uid();
$$;

create or replace function public.notify_permission_holders(
  _organization_id uuid, _permission text, _title text, _body text, _type text, _link text
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (organization_id, recipient_profile_id, title, body, notification_type, link)
  select _organization_id, m.profile_id, left(_title, 200), left(_body, 2000), _type, _link
  from public.organization_memberships m
  join public.organization_roles r on r.id = m.role_id
  where m.organization_id = _organization_id
    and m.status = 'active'
    and _permission = any (r.permissions)
    and m.profile_id is distinct from auth.uid();
$$;

create or replace function public.notify_organization(
  _organization_id uuid, _leaders_only boolean, _title text, _body text, _type text, _link text
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (organization_id, recipient_profile_id, title, body, notification_type, link)
  select _organization_id, m.profile_id, left(_title, 200), left(_body, 2000), _type, _link
  from public.organization_memberships m
  join public.organization_roles r on r.id = m.role_id
  where m.organization_id = _organization_id
    and m.status = 'active'
    and (not _leaders_only or cardinality(r.permissions) > 0)
    and m.profile_id is distinct from auth.uid();
$$;

create or replace function public.member_profile(_member_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select profile_id from public.members where id = _member_id;
$$;

-- ---------------------------------------------------------------------------------------
-- Notification triggers
-- ---------------------------------------------------------------------------------------
create or replace function public.notify_on_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  _amount text := to_char(new.amount, 'FM999,999,999,990.00');
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    perform public.notify_permission_holders(new.organization_id, 'payments.verify',
      'Payment awaiting verification',
      new.currency || ' ' || _amount || ' via ' || new.method || coalesce(' (ref ' || new.provider_reference || ')', '') || ' needs to be checked.',
      'payment', '/finance');
  elsif tg_op = 'INSERT' and new.status = 'verified' then
    perform public.notify_profile(new.organization_id, public.member_profile(new.member_id),
      'Payment received', 'Your payment of ' || new.currency || ' ' || _amount || ' was recorded. Receipt ' || coalesce(new.receipt_reference, '') || '.',
      'payment', '/my');
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    perform public.notify_profile(new.organization_id, public.member_profile(new.member_id),
      case new.status when 'verified' then 'Payment verified' when 'rejected' then 'Payment could not be verified' else 'Payment reversed' end,
      'Your payment of ' || new.currency || ' ' || _amount || case new.status
        when 'verified' then ' was verified. Receipt ' || coalesce(new.receipt_reference, '') || '.'
        else ' was marked ' || new.status || coalesce(': ' || new.status_reason, '.') end,
      'payment', '/my');
  end if;
  return null;
end;
$$;

create trigger payments_notify after insert or update of status on public.payments
  for each row execute function public.notify_on_payment();

create or replace function public.notify_on_welfare()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  _applicant uuid := public.member_profile(new.applicant_member_id);
begin
  if tg_op = 'INSERT' then
    perform public.notify_permission_holders(new.organization_id, 'welfare.review',
      'New welfare request', new.reference_number || ' was submitted and is waiting for review.', 'welfare', '/welfare');
  elsif new.status is distinct from old.status then
    if new.status = 'submitted' then
      perform public.notify_permission_holders(new.organization_id, 'welfare.review',
        'Welfare request updated', new.reference_number || ' was updated by the applicant and is ready for review.', 'welfare', '/welfare');
    else
      perform public.notify_profile(new.organization_id, _applicant,
        'Welfare request ' || replace(new.status, '_', ' '),
        'Your request ' || new.reference_number || ' is now ' || replace(new.status, '_', ' ') || '.', 'welfare', '/my');
      if new.submitted_by is distinct from _applicant then
        perform public.notify_profile(new.organization_id, new.submitted_by,
          'Welfare request ' || replace(new.status, '_', ' '),
          'The request ' || new.reference_number || ' you submitted is now ' || replace(new.status, '_', ' ') || '.', 'welfare', '/my');
      end if;
      if new.status = 'approved' then
        perform public.notify_permission_holders(new.organization_id, 'welfare.disburse',
          'Welfare support ready to disburse', new.reference_number || ' was approved and is ready for disbursement.', 'welfare', '/welfare');
      end if;
    end if;
  end if;
  return null;
end;
$$;

create trigger welfare_applications_notify after insert or update of status on public.welfare_applications
  for each row execute function public.notify_on_welfare();

create or replace function public.notify_on_announcement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    perform public.notify_organization(new.organization_id, new.audience = 'leaders',
      new.title, left(new.body, 280), 'announcement', '/governance');
  end if;
  return null;
end;
$$;

create trigger announcements_notify after insert or update of status on public.announcements
  for each row execute function public.notify_on_announcement();

create or replace function public.notify_on_poll()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.notify_organization(new.organization_id, false,
    'New family vote: ' || new.title, 'Cast your vote in the governance area.', 'poll', '/governance');
  return null;
end;
$$;

create trigger polls_notify after insert on public.polls
  for each row execute function public.notify_on_poll();

create or replace function public.notify_on_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.status = 'scheduled' then
    perform public.notify_organization(new.organization_id, false,
      'New event: ' || new.title,
      to_char(new.starts_at at time zone 'Africa/Nairobi', 'Dy DD Mon YYYY, HH24:MI') || coalesce(' · ' || new.location, ''),
      'event', '/events');
  elsif tg_op = 'UPDATE' and new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    perform public.notify_organization(new.organization_id, false,
      'Event cancelled: ' || new.title, 'This event will no longer take place.', 'event', '/events');
  end if;
  return null;
end;
$$;

create trigger events_notify after insert or update of status on public.events
  for each row execute function public.notify_on_event();

create or replace function public.notify_on_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assigned_to is not null and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    perform public.notify_profile(new.organization_id, new.assigned_to,
      'Task assigned to you', new.title || coalesce(' · due ' || to_char(new.due_on, 'DD Mon YYYY'), ''), 'task', '/tasks');
  end if;
  return null;
end;
$$;

create trigger tasks_notify after insert or update of assigned_to on public.tasks
  for each row execute function public.notify_on_task();

create or replace function public.notify_on_obligation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.notify_profile(new.organization_id, public.member_profile(new.member_id),
    'New contribution due',
    new.description || ': KES ' || to_char(new.amount_due, 'FM999,999,999,990.00') || ' due ' || to_char(new.due_on, 'DD Mon YYYY') || '.',
    'contribution', '/my');
  return null;
end;
$$;

create trigger contribution_obligations_notify after insert on public.contribution_obligations
  for each row execute function public.notify_on_obligation();
