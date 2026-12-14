-- Record off-platform approval of the exact current batches. No upload or delivery.
create function public.csworks_admin_finalize_email_approval(p_project_id uuid, p_batch_ids uuid[])
returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
  actor uuid := auth.uid();
  p public.projects%rowtype;
  item record;
  n integer := 0;
  mid uuid;
  body text := '【管理者による代理承認】お客様からメールで最終OKを受領し、以下の稿を承認済みにしました。';
begin
  if actor is null or not exists (select 1 from public.profiles where id=actor and role='admin') then
    raise exception 'Admin required' using errcode='42501';
  end if;
  if coalesce(cardinality(p_batch_ids),0) not between 1 and 200 then
    raise exception 'Invalid batch count' using errcode='22023';
  end if;
  select * into p from public.projects where id=p_project_id for update;
  if not found or p.illustration_workflow is not true or p.status is distinct from 'customer_review' then
    raise exception 'Review changed' using errcode='40001';
  end if;
  for item in
    select i.id, i.number, i.name, b.id as bid, v.revision
    from public.project_illustrations i
    join public.project_illustration_versions v on v.id=i.current_version_id and v.illustration_id=i.id and v.project_id=i.project_id
    join public.project_review_batches b on b.id=v.review_batch_id and b.illustration_id=i.id and b.project_id=i.project_id
    where i.project_id=p.id and i.state='customer_review' and b.state='open'
      and b.illustration_revision=v.revision and b.id=any(p_batch_ids)
    order by i.position, i.id for update of i,b
  loop
    if exists(select 1 from public.project_file_annotations a where a.batch_id=item.bid
      and (jsonb_array_length(a.document->'pins')>0 or jsonb_array_length(a.document->'strokes')>0)) then
      raise exception 'Annotation draft exists' using errcode='22023';
    end if;
    n := n+1;
    body := body || E'\n' || concat(item.number,' ',left(item.name,100),' 第',item.revision,'稿');
    update public.project_file_annotations set finalized_at=now() where batch_id=item.bid;
    update public.project_review_batches set state='approval', finalized_at=now() where id=item.bid;
    update public.project_illustrations set state='approved', approved_at=now() where id=item.id;
  end loop;
  -- Any missing, duplicate or stale ID aborts the entire operation.
  if n<>cardinality(p_batch_ids) then
    raise exception 'Review changed' using errcode='40001';
  end if;
  insert into public.project_messages(project_id,user_id,message,message_type,sender_type)
    values(p.id,actor,body,'system','admin') returning id into mid;
  update public.project_review_batches set message_id=mid where project_id=p.id and id=any(p_batch_ids);
  update public.projects set status=public.csworks_illustration_state(p.id) where id=p.id returning * into p;
  return jsonb_build_object('id',p.id,'status',p.status,'count',n);
end
$fn$;
revoke all on function public.csworks_admin_finalize_email_approval(uuid,uuid[]) from public, anon, authenticated;
grant execute on function public.csworks_admin_finalize_email_approval(uuid,uuid[]) to authenticated;
