begin;

alter table public.project_review_batches add column email_approval_next_file_id uuid;

create function public.csworks_advance_email_approved_review(
  p_project_id uuid, p_batch_id uuid, p_request_id uuid,
  p_name text, p_path text, p_mime text, p_size bigint
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  project public.projects%rowtype;
  previous public.project_review_batches%rowtype;
  existing public.project_files%rowtype;
  approval_message_id uuid;
  result jsonb;
  prefix text;
  mime text := nullif(p_mime, '');
begin
  if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='admin') then
    raise exception 'Admin required' using errcode='42501';
  end if;
  select * into project from public.projects where id=p_project_id for update;
  if not found then raise exception 'Wrong project' using errcode='42501'; end if;
  select * into previous from public.project_review_batches
    where id=p_batch_id and project_id=p_project_id for update;
  if not found then raise exception 'Review changed' using errcode='40001'; end if;

  if previous.email_approval_next_file_id=p_request_id then
    select * into existing from public.project_files where id=p_request_id and project_id=p_project_id;
    if not found or existing.uploaded_by is distinct from auth.uid()
      or existing.file_name is distinct from p_name or existing.storage_path is distinct from p_path
      or existing.mime_type is distinct from mime or existing.file_size is distinct from p_size then
      raise exception 'Request changed' using errcode='40001';
    end if;
    return jsonb_build_object('project',to_jsonb(project),'operationId',p_request_id,
      'notificationType','review_requested','replayed',true);
  end if;

  if project.status<>'customer_review' or previous.state<>'open' then
    raise exception 'Review changed' using errcode='40001';
  end if;
  prefix := p_project_id::text || '/' || p_request_id::text || '-';
  if p_request_id is null or p_name is null or length(p_name) not between 1 and 255
    or p_size is null or p_size not between 1 and 52428800 or p_path is null or length(p_path)>400
    or (coalesce(to_jsonb(project)->>'illustration_workflow','false')<>'true' and
      (left(p_path,length(prefix))<>prefix or substring(p_path from length(prefix)+1) !~ '^[A-Za-z0-9._-]+$'))
    or not exists(select 1 from storage.objects where bucket_id='project-files' and name=p_path) then
    raise exception 'Invalid file' using errcode='22023';
  end if;

  insert into public.project_messages(project_id,user_id,message,message_type,sender_type)
    values(p_project_id,auth.uid(),
      format('確認ラウンド %s%sをお客様がメールで承認したため、管理者が記録しました。',
        previous.round_number,coalesce('（'||(to_jsonb(previous)->>'illustration_label')||'）','')),
      'system','admin') returning id into approval_message_id;
  update public.project_file_annotations set finalized_at=now() where batch_id=previous.id;
  update public.project_review_batches set state='approval',finalized_at=now(),
    message_id=approval_message_id,email_approval_next_file_id=p_request_id
    where id=previous.id;

  if to_jsonb(project)->>'illustration_workflow'='true' then
    update public.project_illustrations i set state='in_production',approved_at=null
      where i.id=previous.illustration_id and i.project_id=p_project_id and i.state='customer_review'
        and exists(select 1 from public.project_illustration_versions v
          where v.id=i.current_version_id and v.review_batch_id=previous.id);
    if not found then raise exception 'Review changed' using errcode='40001'; end if;
    perform public.csworks_attach_illustration_file(p_project_id,previous.illustration_id,
      p_request_id,p_name,p_path,mime,p_size);
    result := public.csworks_start_illustration_review(p_project_id,array[previous.illustration_id],p_request_id);
  else
    insert into public.project_files(id,project_id,uploaded_by,file_name,storage_path,mime_type,file_size,file_type)
      values(p_request_id,p_project_id,auth.uid(),p_name,p_path,mime,p_size,'review');
    result := public.csworks_start_review(p_project_id,array[p_request_id]);
  end if;
  return result;
end $$;

revoke all on function public.csworks_advance_email_approved_review(uuid,uuid,uuid,text,text,text,bigint)
  from public,anon,authenticated,service_role;
grant execute on function public.csworks_advance_email_approved_review(uuid,uuid,uuid,text,text,text,bigint)
  to authenticated;

commit;
