alter table public.projects add column email_mode text not null default 'off'
  check (email_mode in ('off','text','attachments'));
alter table public.project_messages
  add column email_source text check (email_source in ('incoming','outgoing')),
  add column email_sender text,
  add column email_attachments jsonb not null default '[]'::jsonb;

create schema csworks_mail;
revoke all on schema csworks_mail from public, anon, authenticated, service_role;
create table csworks_mail.receipts (
  provider_id uuid primary key,
  project_id uuid not null references public.projects(id) on delete cascade,
  sender_id uuid not null,
  message_id text,
  unique (project_id, sender_id, message_id)
);
alter table csworks_mail.receipts enable row level security;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('csworks-email','csworks-email',false,5242880,array['image/png','image/jpeg']);
create policy csworks_email_storage_service_only on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id<>'csworks-email') with check (bucket_id<>'csworks-email');

create function public.csworks_email_members(p_project uuid)
returns table (id uuid,email text,is_owner boolean)
language sql stable security definer set search_path='' as $$
  select u.id, lower(btrim(u.email)), u.id=p.user_id
  from public.projects p
  join auth.users u on (u.id=p.user_id or exists (
    select from csworks_participants.invitations i
    where i.project_id=p.id and i.accepted_by=u.id and i.revoked_at is null
      and i.email=lower(btrim(u.email)) and not u.is_sso_user
  ))
  join public.profiles pr on pr.id=u.id and pr.role='customer'
  where p.id=p_project and u.email_confirmed_at is not null and not u.is_anonymous;
$$;

create function public.csworks_receive_project_email(
  p_project uuid, p_member uuid, p_sender text, p_provider uuid,
  p_message_id text, p_body text, p_attachments jsonb
) returns boolean language plpgsql security definer set search_path='' as $$
declare mode text;
begin
  select email_mode into mode from public.projects where id=p_project and status<>'cancelled' for update;
  if mode is null or mode='off'
    or (mode<>'attachments' and p_attachments<>'[]'::jsonb)
    or not exists(select from public.csworks_email_members(p_project) m where m.id=p_member and m.email=p_sender)
  then return false; end if;
  insert into csworks_mail.receipts values (p_provider,p_project,p_member,p_message_id)
    on conflict do nothing;
  if not found then return false; end if;
  insert into public.project_messages(project_id,user_id,message,message_type,sender_type,email_source,email_sender,email_attachments)
    values (p_project,p_member,p_body,'message','customer','incoming',p_sender,p_attachments);
  return true;
end $$;

create function public.csworks_project_email_history(p_project uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not csworks_participants.can_view(p_project) then raise exception 'Access denied' using errcode='42501'; end if;
  if not exists(select from public.projects where id=p_project and email_mode<>'off')
     and not public.is_admin()
     and not exists(select from public.projects where id=p_project and user_id=auth.uid())
  then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id', id,'message',message,'sender_type',sender_type,'created_at',created_at,
    'email_source',email_source,'email_sender',email_sender,'email_attachments',email_attachments) order by created_at,id)
    from public.project_messages where project_id=p_project and message_type='message'),'[]'::jsonb);
end $$;

create function public.csworks_project_email_attachment(p_message uuid,p_project uuid,p_attachment uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if not csworks_participants.can_view(p_project) then raise exception 'Access denied' using errcode='42501'; end if;
  if not exists(select from public.projects where id=p_project and email_mode<>'off')
     and not public.is_admin()
     and not exists(select from public.projects where id=p_project and user_id=auth.uid())
  then return null; end if;
  select a.value into result from public.project_messages m cross join lateral jsonb_array_elements(m.email_attachments) as a(value)
    where m.id=p_message and m.project_id=p_project and m.email_source='incoming' and a.value->>'id'=p_attachment::text;
  return result;
end $$;

create function public.csworks_guard_email_fields() returns trigger language plpgsql set search_path='' as $$
begin
  if current_user in ('anon','authenticated') then
    if tg_table_name='projects' then
      if tg_op='INSERT' and new.email_mode<>'off' then raise exception 'Email settings require server access' using errcode='42501'; end if;
      if tg_op='UPDATE' and new.email_mode is distinct from old.email_mode then raise exception 'Email settings require server access' using errcode='42501'; end if;
    elsif tg_op='INSERT' then
      if new.email_source is not null or new.email_sender is not null or new.email_attachments<>'[]'::jsonb then raise exception 'Email fields require server access' using errcode='42501'; end if;
    elsif new.email_source is distinct from old.email_source or new.email_sender is distinct from old.email_sender or new.email_attachments is distinct from old.email_attachments then
      raise exception 'Email fields require server access' using errcode='42501';
    end if;
  end if;
  return new;
end $$;
create trigger csworks_guard_email_mode before insert or update on public.projects
  for each row execute function public.csworks_guard_email_fields();
create trigger csworks_guard_email_metadata before insert or update on public.project_messages
  for each row execute function public.csworks_guard_email_fields();

revoke all on function public.csworks_email_members(uuid), public.csworks_receive_project_email(uuid,uuid,text,uuid,text,text,jsonb),
  public.csworks_project_email_history(uuid), public.csworks_project_email_attachment(uuid,uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.csworks_email_members(uuid), public.csworks_receive_project_email(uuid,uuid,text,uuid,text,text,jsonb) to service_role;
grant execute on function public.csworks_project_email_history(uuid), public.csworks_project_email_attachment(uuid,uuid,uuid) to authenticated;
