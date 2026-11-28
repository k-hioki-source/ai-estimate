begin;
alter table public.consultation_bookings alter column customer_id drop not null;
create table public.consultation_guest_contacts(
 booking_id uuid primary key references public.consultation_bookings(id) on delete restrict,
 company_name text not null check(length(company_name) between 1 and 200),contact_name text not null check(length(contact_name) between 1 and 100),email text not null check(length(email)<=254),
 token_hash text not null unique check(length(token_hash)=64),expires_at timestamptz not null,created_at timestamptz not null default now()
);
create table public.consultation_requests(
 id uuid primary key default gen_random_uuid(),token_hash text not null unique check(length(token_hash)=64),
 email text not null,company_name text not null,contact_name text not null,notes text not null,
 starts_at timestamptz not null,ends_at timestamptz not null,expires_at timestamptz not null default(now()+interval '1 hour'),
 booking_id uuid references public.consultation_bookings(id),created_at timestamptz not null default now()
);
create table public.consultation_availability_rules(
 id uuid primary key default gen_random_uuid(), weekday integer check(weekday between 0 and 6),on_date date,
 starts_minute integer not null check(starts_minute between 0 and 1439),ends_minute integer not null check(ends_minute between 1 and 1440),
 kind text not null check(kind in ('open','closed')),check(ends_minute>starts_minute),check((weekday is null)<>(on_date is null))
);
create table public.consultation_rate_limits(key text primary key,window_at timestamptz not null default now(),attempts integer not null default 1);
create table public.consultation_mail_queue(id uuid primary key default gen_random_uuid(),booking_id uuid references public.consultation_bookings(id),dedupe_key text not null unique,recipient text not null,subject text not null,body text not null,state text not null default 'pending',created_at timestamptz not null default now());
alter table public.consultation_guest_contacts enable row level security;
alter table public.consultation_requests enable row level security;
alter table public.consultation_availability_rules enable row level security;
alter table public.consultation_rate_limits enable row level security;
alter table public.consultation_mail_queue enable row level security;
revoke all on public.consultation_guest_contacts,public.consultation_requests,public.consultation_availability_rules,public.consultation_rate_limits,public.consultation_mail_queue from public,anon,authenticated;
grant all on public.consultation_guest_contacts,public.consultation_requests,public.consultation_availability_rules,public.consultation_rate_limits,public.consultation_mail_queue to service_role;
create function public.csworks_consultation_throttle(p_key text,p_limit integer) returns boolean language plpgsql security definer set search_path='' as $$
declare hits integer;
begin
 insert into public.consultation_rate_limits(key) values(p_key) on conflict(key) do update set attempts=case when consultation_rate_limits.window_at<now()-interval '1 hour' then 1 else consultation_rate_limits.attempts+1 end,window_at=case when consultation_rate_limits.window_at<now()-interval '1 hour' then now() else consultation_rate_limits.window_at end returning attempts into hits;
 return hits<=p_limit;
end $$;
-- Service-only: identity and verified email are checked by the server before reservation.
create function public.csworks_reserve_guest(p_request_id uuid,p_hash text,p_staff uuid,p_manage_hash text) returns uuid language plpgsql security definer set search_path='' as $$
declare r public.consultation_requests;bid uuid;
begin
 select * into r from public.consultation_requests where id=p_request_id and token_hash=p_hash and expires_at>now() for update;
 if not found then raise exception 'Invalid verification' using errcode='42501';end if;
 if r.booking_id is not null then return r.booking_id;end if;
 if r.starts_at<now()+interval '24 hours' or r.ends_at-r.starts_at<>interval '30 minutes' then raise exception 'Invalid time' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_staff::text,0));
 if exists(select 1 from public.consultation_bookings b where b.staff_id=p_staff and b.status in ('pending','confirmed') and b.starts_at<r.ends_at+interval '15 minutes' and b.ends_at>r.starts_at-interval '15 minutes') then raise exception 'Slot unavailable' using errcode='23P01';end if;
 insert into public.consultation_bookings(customer_id,staff_id,title,notes,starts_at,ends_at,status) values(null,p_staff,'無料オンライン相談',r.notes,r.starts_at,r.ends_at,'pending') returning id into bid;
 insert into public.consultation_guest_contacts(booking_id,company_name,contact_name,email,token_hash,expires_at) values(bid,r.company_name,r.contact_name,r.email,p_manage_hash,r.ends_at+interval '7 days');
 update public.consultation_requests set booking_id=bid where id=r.id;return bid;
end $$;
revoke all on function public.csworks_consultation_throttle(text,integer),public.csworks_reserve_guest(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.csworks_consultation_throttle(text,integer),public.csworks_reserve_guest(uuid,text,uuid,text) to service_role;
create table public.consultation_replacements(old_id uuid primary key references public.consultation_bookings(id),new_id uuid not null unique references public.consultation_bookings(id),created_at timestamptz not null default now());
alter table public.consultation_replacements enable row level security;
revoke all on public.consultation_replacements from public,anon,authenticated;
grant all on public.consultation_replacements to service_role;
create function public.csworks_reserve_replacement(p_old uuid,p_start timestamptz) returns uuid language plpgsql security definer set search_path='' as $$
declare old public.consultation_bookings;next_id uuid;next_start timestamptz;next_end timestamptz;
begin
 select * into old from public.consultation_bookings where id=p_old for update;
 if not found or old.status<>'confirmed' or old.starts_at<=now() then raise exception 'Booking changed' using errcode='40001';end if;
 select r.new_id,b.starts_at into next_id,next_start from public.consultation_replacements r join public.consultation_bookings b on b.id=r.new_id where r.old_id=p_old;
 if found then if next_start=p_start then return next_id;else raise exception 'Replacement pending' using errcode='40001';end if;end if;
 next_end:=p_start+(old.ends_at-old.starts_at);
 if p_start<now()+interval '24 hours' then raise exception 'Invalid time' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(old.staff_id::text,0));
 if exists(select 1 from public.consultation_bookings b where b.staff_id=old.staff_id and b.status in ('pending','confirmed') and b.starts_at<next_end+interval '15 minutes' and b.ends_at>p_start-interval '15 minutes') then raise exception 'Slot unavailable' using errcode='23P01';end if;
 insert into public.consultation_bookings(customer_id,staff_id,project_id,title,notes,starts_at,ends_at,status) values(old.customer_id,old.staff_id,old.project_id,old.title,old.notes,p_start,next_end,'pending') returning id into next_id;
 insert into public.consultation_replacements(old_id,new_id) values(old.id,next_id);
 return next_id;
end $$;
create function public.csworks_finish_replacement(p_old uuid,p_new uuid,p_event text,p_url text) returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.consultation_bookings where id=p_old for update;
 if not exists(select 1 from public.consultation_replacements where old_id=p_old and new_id=p_new) then raise exception 'Invalid replacement' using errcode='42501';end if;
 if exists(select 1 from public.consultation_bookings where id=p_new and status='confirmed') then return;end if;
 if not exists(select 1 from public.consultation_bookings where id=p_old and status='confirmed') then raise exception 'Original booking changed' using errcode='40001';end if;
 if not exists(select 1 from public.consultation_bookings where id=p_new and status='pending') then raise exception 'Booking changed' using errcode='40001';end if;
 update public.consultation_bookings set status='cancelled',updated_at=now() where id=p_old;
 update public.consultation_bookings set status='confirmed',google_event_id=p_event,google_meet_url=p_url,updated_at=now() where id=p_new;
 insert into public.consultation_guest_contacts(booking_id,company_name,contact_name,email,token_hash,expires_at) select p_new,company_name,contact_name,email,token_hash,(select ends_at+interval '7 days' from public.consultation_bookings where id=p_new) from public.consultation_guest_contacts where booking_id=p_old;
end $$;
-- The token is scoped by booking ID; a replacement keeps the verified holder's token.
alter table public.consultation_guest_contacts drop constraint consultation_guest_contacts_token_hash_key;
revoke all on function public.csworks_reserve_replacement(uuid,timestamptz),public.csworks_finish_replacement(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.csworks_reserve_replacement(uuid,timestamptz),public.csworks_finish_replacement(uuid,uuid,text,text) to service_role;
commit;
