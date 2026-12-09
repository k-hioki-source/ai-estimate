begin;

create function public.csworks_advance_email_approved_illustrations(
  p_project_id uuid, p_request_id uuid, p_items jsonb
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  project public.projects%rowtype;
  previous public.project_review_batches%rowtype;
  operation public.project_illustration_operations%rowtype;
  item jsonb;
  illustration_ids uuid[];
  selected_count integer;
  approval_message_id uuid;
  description text := '';
  target_batch_id uuid;
  target_file_id uuid;
  target_illustration_id uuid;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='admin') then
    raise exception 'Admin required' using errcode='42501';
  end if;
  select * into project from public.projects where id=p_project_id for update;
  if not found or not project.illustration_workflow then
    raise exception 'Wrong project' using errcode='42501';
  end if;
  if p_request_id is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Invalid selection' using errcode='22023';
  end if;
  selected_count := jsonb_array_length(p_items);
  if selected_count not between 1 and 200 or octet_length(p_items::text)>200000 then
    raise exception 'Invalid selection' using errcode='22023';
  end if;

  select array_agg((value->>'illustrationId')::uuid order by ordinality)
    into illustration_ids from jsonb_array_elements(p_items) with ordinality;
  if (select count(distinct id) from unnest(illustration_ids) id)<>selected_count then
    raise exception 'Invalid selection' using errcode='22023';
  end if;

  select * into operation from public.project_illustration_operations where id=p_request_id;
  if found then
    if operation.project_id<>p_project_id or operation.actor_id<>auth.uid()
      or operation.kind<>'start' or operation.payload is distinct from to_jsonb(illustration_ids)
      or exists (
        select 1 from jsonb_array_elements(p_items) x
        where not exists (
          select 1 from public.project_review_batches b
          join public.project_files f on f.id=b.email_approval_next_file_id and f.project_id=b.project_id
          join public.project_illustration_versions v on v.file_id=f.id and v.illustration_id=b.illustration_id
          join public.project_review_batches next_batch on next_batch.id=v.review_batch_id
            and next_batch.created_at=operation.created_at and next_batch.created_by=operation.actor_id
          where b.project_id=p_project_id and b.id=(x->>'batchId')::uuid
            and b.illustration_id=(x->>'illustrationId')::uuid and f.id=(x->>'fileId')::uuid
            and f.file_name=x->>'name' and f.storage_path=x->>'path'
            and f.mime_type=x->>'mime' and f.file_size=(x->>'size')::bigint
        )
      ) then raise exception 'Request changed' using errcode='40001';
    end if;
    return public.csworks_start_illustration_review(p_project_id,illustration_ids,p_request_id);
  end if;
  if project.status<>'customer_review' then
    raise exception 'Review changed' using errcode='40001';
  end if;

  for item in select value from jsonb_array_elements(p_items) loop
    target_illustration_id := (item->>'illustrationId')::uuid;
    target_batch_id := (item->>'batchId')::uuid;
    target_file_id := (item->>'fileId')::uuid;
    select b.* into previous
      from public.project_review_batches b
      join public.project_illustrations i on i.id=b.illustration_id and i.project_id=b.project_id
      join public.project_illustration_versions v on v.id=i.current_version_id and v.review_batch_id=b.id
      where b.id=target_batch_id and b.project_id=p_project_id and i.id=target_illustration_id
        and b.state='open' and i.state='customer_review'
      for update of b;
    if not found then raise exception 'Review changed' using errcode='40001'; end if;

    update public.project_file_annotations a set finalized_at=now() where a.batch_id=previous.id;
    update public.project_review_batches set state='approval',finalized_at=now(),
      email_approval_next_file_id=target_file_id where id=previous.id;
    update public.project_illustrations set state='in_production',approved_at=null where id=previous.illustration_id;
    perform public.csworks_attach_illustration_file(p_project_id,previous.illustration_id,
      target_file_id,item->>'name',item->>'path',item->>'mime',(item->>'size')::bigint);
    description := concat_ws(E'\n',nullif(description,''),
      format('%s 第%s稿',previous.illustration_label,previous.illustration_revision));
  end loop;

  insert into public.project_messages(project_id,user_id,message,message_type,sender_type)
    values(p_project_id,auth.uid(),'以下の稿のメール承認を管理者が記録しました。'||E'\n'||description,
      'system','admin') returning id into approval_message_id;
  update public.project_review_batches b set message_id=approval_message_id
    where b.project_id=p_project_id and b.id in (
      select (value->>'batchId')::uuid from jsonb_array_elements(p_items)
    );
  return public.csworks_start_illustration_review(p_project_id,illustration_ids,p_request_id);
end $$;

revoke all on function public.csworks_advance_email_approved_illustrations(uuid,uuid,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.csworks_advance_email_approved_illustrations(uuid,uuid,jsonb)
  to authenticated;

commit;
