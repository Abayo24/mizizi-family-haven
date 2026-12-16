-- Private file storage.
--   documents/<organization_id>/<leaders|members>/<uuid>-<file name>
--   welfare-attachments/<organization_id>/<application_id>/<uuid>-<file name>
-- Files are never public; the app hands out short-lived signed URLs after these policies pass.

create or replace function public.try_uuid(_value text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return _value::uuid;
exception when invalid_text_representation then
  return null;
end;
$$;

grant execute on function public.try_uuid(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('documents', 'documents', false, 20971520, array[
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]),
  ('welfare-attachments', 'welfare-attachments', false, 10485760, array[
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp'
  ])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- documents bucket
create policy documents_bucket_select on storage.objects for select to authenticated
  using (
    bucket_id = 'documents' and (
      ((storage.foldername(name))[2] = 'members' and public.is_org_member(public.try_uuid((storage.foldername(name))[1])))
      or ((storage.foldername(name))[2] = 'leaders' and public.is_org_leader(public.try_uuid((storage.foldername(name))[1])))
    )
  );

create policy documents_bucket_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'documents'
    and (storage.foldername(name))[2] in ('members', 'leaders')
    and public.has_org_permission(public.try_uuid((storage.foldername(name))[1]), 'documents.manage')
  );

create policy documents_bucket_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'documents'
    and public.has_org_permission(public.try_uuid((storage.foldername(name))[1]), 'documents.manage')
  );

-- welfare-attachments bucket
create or replace function public.can_access_welfare_file(_organization_id uuid, _application_id uuid, _write boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.welfare_applications a
    where a.id = _application_id
      and a.organization_id = _organization_id
      and public.is_org_member(_organization_id)
      and (
        public.is_welfare_applicant(a.id)
        or public.has_org_permission(_organization_id, 'welfare.review')
        or (not _write and public.has_org_permission(_organization_id, 'welfare.read'))
      )
      and (not _write or a.status in ('submitted', 'under_review', 'info_requested'))
  );
$$;

grant execute on function public.can_access_welfare_file(uuid, uuid, boolean) to authenticated;

create policy welfare_files_select on storage.objects for select to authenticated
  using (
    bucket_id = 'welfare-attachments'
    and public.can_access_welfare_file(
      public.try_uuid((storage.foldername(name))[1]), public.try_uuid((storage.foldername(name))[2]), false)
  );

create policy welfare_files_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'welfare-attachments'
    and public.can_access_welfare_file(
      public.try_uuid((storage.foldername(name))[1]), public.try_uuid((storage.foldername(name))[2]), true)
  );
