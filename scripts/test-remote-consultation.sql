begin;
do $$
declare staff uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); req2 uuid:=gen_random_uuid(); bid uuid; next_id uuid; start_time timestamptz:=now()+interval '3 days'; hash text:=repeat('a',64); manage text:=repeat('b',64);
begin
insert into auth.users(id,email) values(staff,'booking-test-'||staff||'@example.invalid');
insert into public.consultation_requests(id,token_hash,email,company_name,contact_name,notes,starts_at,ends_at) values(req,hash,'test@example.invalid','TEST','TEST','integration',start_time,start_time+interval '30 minutes'),(req2,repeat('c',64),'other@example.invalid','TEST','TEST','integration',start_time,start_time+interval '30 minutes');
set local role service_role;
bid:=public.csworks_reserve_guest(req,hash,staff,manage);
if public.csworks_reserve_guest(req,hash,staff,manage)<>bid then raise exception 'idempotency failed';end if;
begin perform public.csworks_reserve_guest(req2,repeat('c',64),staff,repeat('d',64));raise exception 'double booking allowed';exception when exclusion_violation then null;end;
begin perform public.csworks_reserve_guest(req2,repeat('z',64),staff,manage);raise exception 'wrong token allowed';exception when insufficient_privilege then null;end;
reset role;
update public.consultation_bookings set status='confirmed' where id=bid;
set local role service_role;
next_id:=public.csworks_reserve_replacement(bid,start_time+interval '1 day');
perform public.csworks_finish_replacement(bid,next_id,'test-no-real-google-event','https://meet.google.com/test-only-url');
perform public.csworks_finish_replacement(bid,next_id,'test-no-real-google-event','https://meet.google.com/test-only-url');
if not exists(select 1 from public.consultation_guest_contacts where booking_id=next_id and token_hash=manage) then raise exception 'guest access not transferred';end if;
if (select status from public.consultation_bookings where id=bid)<>'cancelled' or (select status from public.consultation_bookings where id=next_id)<>'confirmed' then raise exception 'replacement failed';end if;
if not public.csworks_consultation_throttle('integration-'||req,1) or public.csworks_consultation_throttle('integration-'||req,1) then raise exception 'throttle failed';end if;
reset role;set local role anon;
begin perform public.csworks_reserve_guest(req,hash,staff,manage);raise exception 'anonymous RPC allowed';exception when insufficient_privilege then null;end;
reset role;set local role authenticated;
begin perform 1 from public.consultation_guest_contacts;raise exception 'guest details exposed';exception when insufficient_privilege then null;end;
reset role;
end $$;
rollback;
select 'PASS: guest reservation, replay, double booking denial, invalid token denial, replacement, guest access transfer, throttle, RPC and contact permissions; fixtures rolled back' as result;
