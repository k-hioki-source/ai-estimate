create schema csworks_participants;
revoke all on schema csworks_participants from public, anon, authenticated, service_role;

create table csworks_participants.invitations (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references public.projects(id) on delete cascade,
 email text not null,
 token_hash text not null unique,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now() + interval '7 days'),
 accepted_by uuid references auth.users(id) on delete cascade,
 accepted_at timestamptz,
 revoked_at timestamptz,
 revoked_by uuid references auth.users(id) on delete set null,
 check ((accepted_by is null) = (accepted_at is null))
);
create unique index one_active_participant_invitation
 on csworks_participants.invitations(project_id,email) where revoked_at is null;
create index participant_memberships on csworks_participants.invitations(accepted_by,project_id)
 where revoked_at is null;
alter table csworks_participants.invitations enable row level security;

create table csworks_participants.annotations (
 project_id uuid not null references public.projects(id) on delete cascade,
 batch_id uuid not null,
 file_id uuid not null,
 author_id uuid not null references auth.users(id) on delete cascade,
 document jsonb not null,
 version integer not null default 1,
 updated_at timestamptz not null default now(),
 primary key(batch_id,file_id,author_id),
 foreign key(batch_id,file_id) references public.project_review_batch_files(batch_id,file_id) on delete cascade
);
alter table csworks_participants.annotations enable row level security;

create function csworks_participants.is_member(p_project uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(select from csworks_participants.invitations i
  join auth.users u on u.id=i.accepted_by
  join public.profiles p on p.id=u.id and p.role='customer'
  where i.project_id=p_project and i.accepted_by=auth.uid() and i.revoked_at is null
    and u.email_confirmed_at is not null and lower(btrim(u.email))=i.email
    and not u.is_sso_user and not u.is_anonymous)
$$;

create function csworks_participants.can_view(p_project uuid) returns boolean
language sql stable set search_path='' as $$
 select auth.uid() is not null and
  (public.is_admin() or exists(select from public.projects p where p.id=p_project and p.user_id=auth.uid())
   or csworks_participants.is_member(p_project))
$$;

create function public.csworks_manage_project_participants(p_project uuid,p_action text,p_email text default null,p_hash text default null,p_invite uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v csworks_participants.invitations%rowtype; owner_id uuid;
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
 if p_action='list' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'email',i.email,'expires_at',i.expires_at,
   'accepted_at',i.accepted_at,'revoked_at',i.revoked_at) order by i.created_at desc)
   from csworks_participants.invitations i where i.project_id=p_project),'[]'::jsonb);
 end if;
 select user_id into owner_id from public.projects where id=p_project for update;
 if owner_id is null then raise exception 'Project has no customer' using errcode='22023'; end if;
 if p_action='revoke' then
  update csworks_participants.invitations set revoked_at=now(),revoked_by=auth.uid()
  where id=p_invite and project_id=p_project and revoked_at is null;
  return jsonb_build_object('ok',true);
 end if;
 p_email:=lower(btrim(p_email));
 if p_action is distinct from 'issue' or p_email is null or length(p_email)>254
  or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  or p_hash is null or p_hash !~ '^[a-f0-9]{64}$'
  or exists(select from auth.users where id=owner_id and lower(btrim(email))=p_email)
 then raise exception 'Invalid invitation' using errcode='22023'; end if;
 select * into v from csworks_participants.invitations
  where project_id=p_project and email=p_email and revoked_at is null for update;
 if v.accepted_at is not null then raise exception 'Participant already active' using errcode='23505'; end if;
 if v.id is not null then update csworks_participants.invitations set revoked_at=now(),revoked_by=auth.uid() where id=v.id; end if;
 insert into csworks_participants.invitations(project_id,email,token_hash,created_by)
 values(p_project,p_email,p_hash,auth.uid()) returning * into v;
 return jsonb_build_object('id',v.id,'expires_at',v.expires_at);
end $$;

create function public.csworks_accept_project_participant(p_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v csworks_participants.invitations%rowtype;
begin
 if auth.uid() is null or public.is_admin() then raise exception 'Customer required' using errcode='42501'; end if;
 select * into v from csworks_participants.invitations where token_hash=p_hash for update;
 if not found or v.revoked_at is not null
  or not exists(select from auth.users u join public.profiles p on p.id=u.id and p.role='customer'
   where u.id=auth.uid() and lower(btrim(u.email))=v.email and u.email_confirmed_at is not null
    and not u.is_sso_user and not u.is_anonymous)
 then raise exception 'Invalid invitation' using errcode='42501'; end if;
 if v.accepted_by=auth.uid() then return jsonb_build_object('projectId',v.project_id); end if;
 if v.accepted_by is not null or v.expires_at<=now() then raise exception 'Invalid invitation' using errcode='42501'; end if;
 update csworks_participants.invitations set accepted_at=now(),accepted_by=auth.uid() where id=v.id;
 return jsonb_build_object('projectId',v.project_id);
end $$;

create function public.csworks_shared_projects(p_project uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_project is null then
  return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'title',p.title,
   'project_code',p.project_code,'status',p.status) order by p.created_at desc)
   from public.projects p where p.id in (select i.project_id from csworks_participants.invitations i
    where i.accepted_by=auth.uid() and i.revoked_at is null) and csworks_participants.is_member(p.id)),'[]'::jsonb);
 end if;
 if not csworks_participants.can_view(p_project) then raise exception 'Access denied' using errcode='42501'; end if;
 select jsonb_build_object('id',p.id,'title',p.title,'project_code',p.project_code,'status',p.status,
  'canAnnotate',csworks_participants.is_member(p.id),
  'phases', coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'starts_on',s.starts_on,
   'ends_on',s.ends_on,'progress',s.progress) order by s.position,s.starts_on)
   from public.project_schedule_phases s where s.project_id=p.id and s.is_public),'[]'::jsonb),
  'files', coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'name',f.file_name,'mime',f.mime_type,
   'batchId',b.id,'round',b.round_number,'open',b.state='open' and p.status='customer_review',
   'annotations',coalesce((select jsonb_agg(jsonb_build_object('batch_id',a.batch_id,'file_id',a.file_id,
    'document',a.document,'version',a.version,'finalized_at',null,'mine',a.author_id=auth.uid(),
    'author',coalesce(nullif(pr.contact_name,''),'確認担当者'),'updated_at',a.updated_at) order by a.updated_at)
    from csworks_participants.annotations a left join public.profiles pr on pr.id=a.author_id
    where a.batch_id=b.id and a.file_id=f.id),'[]'::jsonb)) order by b.round_number desc,f.file_name)
   from public.project_review_batches b join public.project_review_batch_files bf on bf.batch_id=b.id
   join public.project_files f on f.id=bf.file_id and f.project_id=b.project_id
   where b.project_id=p.id and f.file_type::text in ('review','revision')),'[]'::jsonb))
 into result from public.projects p where p.id=p_project;
 if result is null then raise exception 'Access denied' using errcode='42501'; end if;
 return result;
end $$;

create function public.csworks_shared_project_file(p_project uuid,p_batch uuid,p_file uuid)
returns text language plpgsql stable security definer set search_path='' as $$
declare result text;
begin
 if not csworks_participants.can_view(p_project) then raise exception 'Access denied' using errcode='42501'; end if;
 select f.storage_path into result from public.project_review_batches b join public.project_review_batch_files bf on bf.batch_id=b.id
 join public.project_files f on f.id=bf.file_id and f.project_id=b.project_id
 where b.project_id=p_project and b.id=p_batch and f.id=p_file and f.file_type::text in ('review','revision')
  and split_part(f.storage_path,'/',1)=p_project::text;
 if result is null then raise exception 'Access denied' using errcode='42501'; end if;
 return result;
end $$;

create function public.csworks_save_participant_annotations(p_project uuid,p_batch uuid,p_file uuid,p_version integer,p_document jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare next_version integer;
begin
 if not csworks_participants.is_member(p_project) then raise exception 'Access denied' using errcode='42501'; end if;
 if p_version is null or p_version<0 or public.csworks_valid_annotation_document(p_document) is distinct from true
 then raise exception 'Invalid annotations' using errcode='22023'; end if;
 perform 1 from public.projects p join public.project_review_batches b on b.project_id=p.id
  join public.project_review_batch_files bf on bf.batch_id=b.id
  join public.project_files f on f.id=bf.file_id and f.project_id=p.id
  where p.id=p_project and b.id=p_batch and f.id=p_file and p.status='customer_review'
    and b.state='open' and f.file_type::text in ('review','revision') for share of p,b;
 if not found then raise exception 'Review closed' using errcode='40001'; end if;
 perform 1 from csworks_participants.invitations where project_id=p_project and accepted_by=auth.uid() and revoked_at is null for share;
 if not found then raise exception 'Access denied' using errcode='42501'; end if;
 if p_version=0 then
  insert into csworks_participants.annotations(project_id,batch_id,file_id,author_id,document)
   values(p_project,p_batch,p_file,auth.uid(),p_document) on conflict do nothing returning version into next_version;
 else
  update csworks_participants.annotations set document=p_document,version=version+1,updated_at=now()
   where batch_id=p_batch and file_id=p_file and author_id=auth.uid() and version=p_version returning version into next_version;
 end if;
 if next_version is null then raise exception 'Annotations changed' using errcode='40001'; end if;
 return jsonb_build_object('version',next_version);
end $$;

revoke all on all functions in schema csworks_participants from public,anon,authenticated,service_role;
revoke all on function public.csworks_manage_project_participants(uuid,text,text,text,uuid),
 public.csworks_accept_project_participant(text),public.csworks_shared_projects(uuid),
 public.csworks_shared_project_file(uuid,uuid,uuid),public.csworks_save_participant_annotations(uuid,uuid,uuid,integer,jsonb)
 from public,anon,authenticated,service_role;
grant execute on function public.csworks_manage_project_participants(uuid,text,text,text,uuid),
 public.csworks_accept_project_participant(text),public.csworks_shared_projects(uuid),
 public.csworks_shared_project_file(uuid,uuid,uuid),public.csworks_save_participant_annotations(uuid,uuid,uuid,integer,jsonb)
 to authenticated;
