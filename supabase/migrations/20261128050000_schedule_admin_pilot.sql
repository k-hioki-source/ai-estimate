begin;
-- Admin-only production pilot; customer access denied even via direct RPC.
alter policy schedule_phases_read on public.project_schedule_phases using(public.is_admin());
create or replace function public.csworks_get_schedule(p_project_id uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; admin boolean; p record; settings public.project_schedule_settings; phases jsonb; counts jsonb; bookings jsonb; total integer; unstarted integer; producing integer; proofing integer; finished integer; approved integer; delivered integer; updated timestamptz;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 admin:=public.is_admin(); if not admin then raise exception 'Admin pilot only' using errcode='42501'; end if; result:='[]'::jsonb;
 for p in select pr.id,pr.title,pr.project_code,pr.status,pr.user_id,pr.confirmed_deadline,pr.illustration_workflow,pr.updated_at,case when admin then pf.company_name else null end company_name from public.projects pr left join public.profiles pf on pf.id=pr.user_id where (admin or pr.user_id=auth.uid()) and (p_project_id is null or pr.id=p_project_id) order by pr.created_at desc loop
  select * into settings from public.project_schedule_settings where project_id=p.id;
  total:=coalesce(settings.total,0); unstarted:=coalesce(settings.unstarted,0); producing:=coalesce(settings.producing,0); proofing:=coalesce(settings.proofing,0); finished:=coalesce(settings.finished,0); approved:=coalesce(settings.approved,0); delivered:=coalesce(settings.delivered,0); updated:=settings.updated_at;
  if settings.mode='items' then
   select count(*),count(*) filter(where i.state in ('in_production','revision') and coalesce(ip.stage,'producing')='not_started'),
    count(*) filter(where i.state in ('in_production','revision') and coalesce(ip.stage,'producing')='producing'),
    count(*) filter(where i.state in ('in_production','revision') and ip.stage='proofing'),
    count(*) filter(where i.state in ('customer_review','approved') or (i.state in ('in_production','revision') and ip.stage='ready')),
    count(*) filter(where i.state='approved'),
    count(*) filter(where i.state='approved' and p.status in ('delivered','invoice_requested','invoiced','completed') and exists(select 1 from public.project_delivery_assets a where a.illustration_id=i.id)),
    greatest(max(ip.updated_at),max(i.approved_at),p.updated_at,settings.updated_at)
   into total,unstarted,producing,proofing,finished,approved,delivered,updated
   from public.project_illustrations i left join public.project_schedule_item_progress ip on ip.illustration_id=i.id where i.project_id=p.id;
  end if;
  select coalesce(jsonb_agg(to_jsonb(s)||case when admin then jsonb_build_object('internal_notes',coalesce(n.notes,'')) else '{}'::jsonb end order by s.position,s.starts_on,s.id),'[]'::jsonb) into phases from public.project_schedule_phases s left join public.project_schedule_private n on n.phase_id=s.id where s.project_id=p.id and (admin or s.is_public);
  counts:=jsonb_build_object('mode',coalesce(settings.mode,'counts'),'total',total,'unstarted',unstarted,'producing',producing,'finished',finished,'approved',approved,'delivered',delivered,'isProofing',proofing>0,'productionPercent',case when total>0 and coalesce(settings.mode,'counts')<>'phases' then round(finished*100.0/total) else null end,'deliveryPercent',case when total>0 and coalesce(settings.mode,'counts')<>'phases' then round(delivered*100.0/total) else null end,'updatedAt',updated);
  if admin then counts:=counts||jsonb_build_object('proofing',proofing); end if;
  result:=result||jsonb_build_array(to_jsonb(p)||jsonb_build_object('version',coalesce(settings.version,0),'phases',phases,'progress',counts,'items',case when admin then (select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'number',i.number,'state',i.state,'stage',coalesce(ip.stage,'producing')) order by i.position),'[]') from public.project_illustrations i left join public.project_schedule_item_progress ip on ip.illustration_id=i.id where i.project_id=p.id) else '[]'::jsonb end));
 end loop;
 if p_project_id is not null and jsonb_array_length(result)=0 then raise exception 'Access denied' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'project_id',b.project_id,'title',b.title,'starts_at',b.starts_at,'ends_at',b.ends_at,'status',b.status,'meet_url',b.google_meet_url)),'[]') into bookings from public.consultation_bookings b where (admin or b.customer_id=auth.uid()) and (p_project_id is null or b.project_id=p_project_id) and b.status='confirmed';
 return jsonb_build_object('admin',admin,'projects',result,'bookings',bookings);
end $$;

create or replace function public.csworks_save_schedule(p_project_id uuid,p_version integer,p_request_id uuid,p_phases jsonb,p_progress jsonb,p_confirm_public boolean default false,p_items jsonb default '[]') returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.project_schedule_settings; old_data jsonb; new_data jsonb; old_public jsonb; new_public jsonb; item jsonb; v_phase_id uuid; seen uuid[]:='{}'; old_request public.project_schedule_history;
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
 perform 1 from public.projects where id=p_project_id for update;
 if not found then raise exception 'Project missing' using errcode='22023'; end if;
 select * into old_request from public.project_schedule_history where request_id=p_request_id;
 if found then
  if old_request.project_id<>p_project_id then raise exception 'Request conflict' using errcode='40001'; end if;
  return public.csworks_get_schedule(p_project_id);
 end if;
 if p_request_id is null or jsonb_typeof(p_phases) is distinct from 'array' or jsonb_array_length(p_phases)>200 or jsonb_typeof(p_progress) is distinct from 'object' or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)>10000 then raise exception 'Invalid payload' using errcode='22023'; end if;
 insert into public.project_schedule_settings(project_id) values(p_project_id) on conflict do nothing;
 select * into s from public.project_schedule_settings where project_id=p_project_id for update;
 if p_version is distinct from s.version then raise exception 'Schedule changed' using errcode='40001'; end if;
 old_data:=public.csworks_get_schedule(p_project_id);
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'start',starts_on,'end',ends_on) order by id),'[]') into old_public from public.project_schedule_phases where project_id=p_project_id and is_public;
 for item in select value from jsonb_array_elements(p_phases) loop
  v_phase_id:=(item->>'id')::uuid;
  if v_phase_id is null or v_phase_id=any(seen) or exists(select 1 from public.project_schedule_phases where id=v_phase_id and project_id<>p_project_id) then raise exception 'Invalid phase' using errcode='22023'; end if;
  seen:=array_append(seen,v_phase_id);
  insert into public.project_schedule_phases(id,project_id,name,starts_on,ends_on,position,status,planned,completed,progress,is_public,notes)
  values(v_phase_id,p_project_id,item->>'name',(item->>'starts_on')::date,(item->>'ends_on')::date,coalesce((item->>'position')::integer,0),item->>'status',(item->>'planned')::integer,(item->>'completed')::integer,(item->>'progress')::integer,(item->>'is_public')::boolean,coalesce(item->>'notes',''))
  on conflict(id) do update set name=excluded.name,starts_on=excluded.starts_on,ends_on=excluded.ends_on,position=excluded.position,status=excluded.status,planned=excluded.planned,completed=excluded.completed,progress=excluded.progress,is_public=excluded.is_public,notes=excluded.notes,updated_at=now();
  insert into public.project_schedule_private(phase_id,notes) values(v_phase_id,coalesce(item->>'internal_notes','')) on conflict(phase_id) do update set notes=excluded.notes;
 end loop;
 delete from public.project_schedule_phases where project_id=p_project_id and not(id=any(seen));
 if p_progress->>'mode'='items' and not exists(select 1 from public.project_illustrations where project_id=p_project_id) then raise exception 'No illustration items' using errcode='22023'; end if;
 for item in select value from jsonb_array_elements(p_items) loop
  if not exists(select 1 from public.project_illustrations where id=(item->>'id')::uuid and project_id=p_project_id) then raise exception 'Invalid illustration' using errcode='22023'; end if;
  insert into public.project_schedule_item_progress(illustration_id,stage) values((item->>'id')::uuid,item->>'stage') on conflict(illustration_id) do update set stage=excluded.stage,updated_at=now();
 end loop;
 update public.project_schedule_settings set mode=p_progress->>'mode',total=(p_progress->>'total')::integer,unstarted=(p_progress->>'unstarted')::integer,producing=(p_progress->>'producing')::integer,proofing=(p_progress->>'proofing')::integer,finished=(p_progress->>'finished')::integer,approved=(p_progress->>'approved')::integer,delivered=(p_progress->>'delivered')::integer,version=version+1,updated_at=now() where project_id=p_project_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'start',starts_on,'end',ends_on) order by id),'[]') into new_public from public.project_schedule_phases where project_id=p_project_id and is_public;
 if old_public is distinct from new_public and not p_confirm_public then raise exception 'Public confirmation required' using errcode='22023'; end if;
 new_data:=public.csworks_get_schedule(p_project_id);
 insert into public.project_schedule_history(project_id,request_id,actor_id,before_data,after_data) values(p_project_id,p_request_id,auth.uid(),old_data,new_data);
 if false then -- Pilot: do not queue notifications for later delivery.
  insert into public.project_schedule_notifications(project_id,request_id,changes) values(p_project_id,p_request_id,jsonb_build_object('before',old_public,'after',new_public));
 end if;
 return new_data;
end $$;

commit;
