create schema csworks_invitation_private;
revoke all on schema csworks_invitation_private from public, anon, authenticated, service_role;

alter table public.project_invitations add column linked_by_admin uuid;

create table csworks_invitation_private.signup_invites (
 user_id uuid primary key references auth.users(id) on delete cascade deferrable initially deferred,
 invitation_id uuid not null references public.project_invitations(id) on delete cascade
);
alter table csworks_invitation_private.signup_invites enable row level security;

-- Retain proof of possession from signup without keeping the hash in user metadata or JWTs.
create function csworks_invitation_private.capture_signup_invite() returns trigger
language plpgsql security definer set search_path='' as $$
declare invite_hash text := new.raw_user_meta_data->>'csworks_invitation_hash';
begin
 if invite_hash is null then return new; end if;
 new.raw_user_meta_data := new.raw_user_meta_data - 'csworks_invitation_hash';
 if invite_hash ~ '^[a-f0-9]{64}$' and not new.is_sso_user and not new.is_anonymous then
  insert into csworks_invitation_private.signup_invites(user_id,invitation_id)
  select new.id,v.id from public.project_invitations v
  join public.project_intakes i on i.id=v.intake_id
  where v.token_hash=invite_hash and v.email=lower(btrim(new.email)) and v.email=i.email
    and i.version=v.intake_version and i.accepted_at is null and v.accepted_at is null
    and v.revoked_at is null and v.expires_at>now() and v.send_state in ('sent','captured');
 end if;
 return new;
end $$;

create trigger csworks_capture_signup_invite before insert on auth.users
for each row execute function csworks_invitation_private.capture_signup_invite();

-- Shared transaction for token, resumed signup, and explicit administrator approval.
create function csworks_invitation_private.link(p_invite uuid, who uuid, p_admin uuid)
returns jsonb language plpgsql set search_path='' as $$
declare
 i public.project_intakes%rowtype;
 v public.project_invitations%rowtype;
 mail text;
 confirmed timestamptz;
 totals jsonb;
 qid uuid;
 x jsonb;
 pos integer := 0;
begin
 select t.* into i from public.project_intakes t
 join public.project_invitations j on j.intake_id=t.id where j.id=p_invite for update of t;
 if not found then return jsonb_build_object('error','invalid_invitation'); end if;
 select * into v from public.project_invitations where id=p_invite for update;
 if not found then return jsonb_build_object('error','invalid_invitation'); end if;

 select lower(btrim(email)),email_confirmed_at into mail,confirmed from auth.users
 where id=who and not is_sso_user and not is_anonymous for share;
 if confirmed is null then return jsonb_build_object('error','email_confirmation_required'); end if;
 if v.email is distinct from mail or v.email is distinct from i.email then
  return jsonb_build_object('error','invalid_invitation');
 end if;
 if v.accepted_at is not null and v.accepted_by=who and i.accepted_by=who
    and exists(select from public.projects where id=i.project_id and user_id=who) then
  return jsonb_build_object('projectId',i.project_id);
 end if;
 if v.accepted_at is not null or v.revoked_at is not null or v.expires_at<=now()
    or i.version<>v.intake_version or i.accepted_at is not null
    or v.send_state not in ('sent','captured') then
  return jsonb_build_object('error','invalid_invitation');
 end if;
 if p_admin is not null and (v.send_state<>'sent' or not exists(
   select from public.profiles where id=who and role='customer'
 )) then return jsonb_build_object('error','invalid_invitation'); end if;
 -- Only stored admin-authored content is copied. No owner/price/status input exists.
 insert into public.projects(id,user_id,project_code,title,description,desired_deadline,status)
 values(i.project_id,who,'PRJ-'||to_char(now() at time zone 'Asia/Tokyo','YYYYMMDD')||'-'||upper(replace(i.project_id::text,'-','')),i.title,i.description,i.desired_deadline,'quote_requested');
 if i.quote_items is not null then
  totals:=public.csworks_intake_totals(i.quote_items);
  insert into public.project_quotes(project_id,revision,state,title,description,deadline,customer,subtotal,hours,created_by,presented_at)
  values(i.project_id,1,'presented',i.title,i.description,i.quote_deadline,jsonb_build_object('company_name',i.company_name,'contact_name',i.contact_name,'email',mail),(totals->>'subtotal')::integer,(totals->>'hours')::numeric,i.created_by,now()) returning id into qid;
  for x in select value from jsonb_array_elements(i.quote_items) loop
   pos:=pos+1;
   insert into public.project_quote_items(quote_id,item_key,position,number,name,description,amount,hours) values(qid,(x->>'item_key')::uuid,pos,btrim(x->>'number'),btrim(x->>'name'),x->>'description',(x->>'amount')::integer,(x->>'hours')::numeric);
  end loop;
  update public.projects set formal_quote_id=qid,quoted_amount=(totals->>'subtotal')::integer,quoted_hours=(totals->>'hours')::numeric,confirmed_deadline=i.quote_deadline,quote_presented_at=now(),status='quote_presented' where id=i.project_id;
 end if;
 insert into public.project_files(id,project_id,uploaded_by,file_name,storage_path,file_size,mime_type,file_type)
 select id,i.project_id,uploaded_by,file_name,storage_path,file_size,mime_type,'reference' from public.project_intake_files where intake_id=i.id;
 update public.project_intakes set accepted_at=now(),accepted_by=who,updated_at=now() where id=i.id;
 update public.project_invitations set accepted_at=now(),accepted_by=who,linked_by_admin=p_admin where id=v.id;
 -- Do not overwrite an existing customer's profile. Ensure signup profile exists.
 insert into public.profiles(id,role,email,company_name,contact_name) values(who,'customer',mail,i.company_name,i.contact_name) on conflict(id) do update set company_name=coalesce(nullif(public.profiles.company_name,''),excluded.company_name),contact_name=coalesce(nullif(public.profiles.contact_name,''),excluded.contact_name),email=coalesce(nullif(public.profiles.email,''),excluded.email);
 return jsonb_build_object('projectId',i.project_id);
end $$;

create or replace function public.csworks_accept_invitation(p_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare who uuid := auth.uid(); tries integer;
begin
 if who is null or public.is_admin() then raise exception 'Customer required' using errcode='42501'; end if;
 insert into public.project_invitation_attempts values(who,now(),1)
 on conflict(user_id) do update set
 attempts=case when project_invitation_attempts.window_start<now()-interval '15 minutes' then 1 else project_invitation_attempts.attempts+1 end,
 window_start=case when project_invitation_attempts.window_start<now()-interval '15 minutes' then now() else project_invitation_attempts.window_start end
 returning attempts into tries;
 if tries>20 then return jsonb_build_object('error','rate_limited'); end if;
 if not exists(select from auth.users where id=who and email_confirmed_at is not null) then
  return jsonb_build_object('error','email_confirmation_required');
 end if;
 return csworks_invitation_private.link((select id from public.project_invitations where token_hash=p_hash),who,null);
end $$;

create function public.csworks_resume_signup_invitation() returns jsonb
language plpgsql security definer set search_path='' as $$
declare who uuid := auth.uid(); invite uuid; result jsonb;
begin
 if who is null then raise exception 'Customer required' using errcode='42501'; end if;
 if public.is_admin() then return null; end if;
 select invitation_id into invite from csworks_invitation_private.signup_invites where user_id=who;
 if not found then return null; end if;
 result := csworks_invitation_private.link(invite,who,null);
 if result->>'error' is distinct from 'email_confirmation_required' then
  delete from csworks_invitation_private.signup_invites where user_id=who;
 end if;
 return result;
end $$;

create function public.csworks_admin_link_invitation(p_intake uuid,p_invite uuid,p_customer uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare administrator uuid := auth.uid();
begin
 if administrator is null or not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
 if not exists(select from public.project_invitations where id=p_invite and intake_id=p_intake) then
  return jsonb_build_object('error','invalid_invitation');
 end if;
 return csworks_invitation_private.link(p_invite,p_customer,administrator);
end $$;

revoke all on all functions in schema csworks_invitation_private from public,anon,authenticated,service_role;
revoke all on function public.csworks_resume_signup_invitation(),public.csworks_admin_link_invitation(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.csworks_resume_signup_invitation(),public.csworks_admin_link_invitation(uuid,uuid,uuid) to authenticated;

create or replace function public.csworks_list_intakes() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(i)||jsonb_build_object(
 'registered_customer', (select jsonb_build_object('id',u.id,'email',u.email,'confirmed',u.email_confirmed_at is not null)
  from auth.users u join public.profiles p on p.id=u.id and p.role='customer'
  where lower(btrim(u.email))=i.email and not u.is_sso_user and not u.is_anonymous
  limit 1),
 'files',coalesce((select jsonb_agg(to_jsonb(f) order by f.created_at) from public.project_intake_files f where f.intake_id=i.id),'[]'::jsonb),'invitations',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'intake_version',v.intake_version,'linked_by_admin',v.linked_by_admin,'created_at',v.created_at,'expires_at',v.expires_at,'revoked_at',v.revoked_at,'accepted_at',v.accepted_at,'send_state',v.send_state) order by v.created_at desc) from public.project_invitations v where v.intake_id=i.id),'[]'::jsonb)) order by i.updated_at desc) from public.project_intakes i),'[]'::jsonb);
end $$;
