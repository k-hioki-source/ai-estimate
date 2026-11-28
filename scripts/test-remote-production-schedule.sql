begin;
do $$
declare a uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); other_user uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); other_project uuid:=gen_random_uuid(); ph uuid:=gen_random_uuid(); request uuid:=gen_random_uuid(); result jsonb; phases jsonb;
begin
perform set_config('request.jwt.claim.role','service_role',true);
insert into auth.users(id,email) values(a,'schedule-admin-'||a||'@example.invalid'),(c,'schedule-customer-'||c||'@example.invalid'),(other_user,'schedule-other-'||other_user||'@example.invalid');
insert into public.profiles(id,role) values(a,'admin'),(c,'customer'),(other_user,'customer') on conflict(id) do update set role=excluded.role;
insert into public.projects(id,project_code,user_id,title,status,confirmed_deadline) values(p,'TEST-'||p,c,'Schedule integration test','in_production','2026-12-31'),(other_project,'TEST-'||other_project,other_user,'Other customer test','in_production','2026-12-31');
phases:=jsonb_build_array(jsonb_build_object('id',ph,'name','制作','starts_on','2026-12-01','ends_on','2026-12-04','position',0,'status','active','planned',10,'completed',3,'progress',0,'is_public',true,'notes','公開','internal_notes','INTEGRATION_SECRET'),jsonb_build_object('id',gen_random_uuid(),'name','社内工程','starts_on','2026-12-01','ends_on','2026-12-04','position',1,'status','active','planned',0,'completed',0,'progress',0,'is_public',false,'notes','','internal_notes','INTEGRATION_SECRET'));
perform set_config('request.jwt.claim.sub',a::text,true);
perform set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
perform public.csworks_save_schedule(p,0,request,phases,'{"mode":"counts","total":10,"unstarted":2,"producing":2,"proofing":3,"finished":3,"approved":2,"delivered":1}',true,'[]');
result:=public.csworks_get_schedule(p);
if (result#>>'{projects,0,progress,productionPercent}')::int<>30 then raise exception 'progress failed'; end if;
begin
perform public.csworks_save_schedule(p,0,gen_random_uuid(),phases,'{"mode":"counts","total":10,"unstarted":2,"producing":2,"proofing":3,"finished":3,"approved":2,"delivered":1}',true,'[]');
raise exception 'stale update allowed';
exception when serialization_failure then null; end;
perform set_config('request.jwt.claim.sub',c::text,true);
result:=public.csworks_get_schedule(p);
if jsonb_array_length(result#>'{projects,0,phases}')<>1 or result::text like '%INTEGRATION_SECRET%' or (result#>'{projects,0,progress}') ? 'proofing' then raise exception 'privacy failed'; end if;
begin perform public.csworks_get_schedule(other_project);raise exception 'other company visible';exception when insufficient_privilege then null;end;
begin perform public.csworks_save_schedule(p,1,gen_random_uuid(),phases,'{}',true,'[]');raise exception 'customer edit allowed';exception when insufficient_privilege then null;end;
reset role;
if (select confirmed_deadline from public.projects where id=p)<>'2026-12-31'::date then raise exception 'deadline modified';end if;
if (select count(*) from public.project_schedule_history where project_id=p)<>1 or (select count(*) from public.project_schedule_notifications where project_id=p)<>1 then raise exception 'history/queue failed';end if;
end $$;
rollback;
select 'PASS: save, progress, version conflict, customer privacy, cross-company denial, edit denial, deadline, history and notification; fixtures rolled back' as result;
