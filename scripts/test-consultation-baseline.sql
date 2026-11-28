-- TEST DATABASE ONLY: legacy fixture alignment; do not apply to production.
begin;
create extension if not exists btree_gist with schema extensions;
alter table public.consultation_bookings
add column staff_id uuid not null references auth.users(id),
add column google_event_id text,
add column updated_at timestamptz not null default now(),
alter column customer_id set not null,
alter column title set not null,
alter column title set default 'オンライン相談',
alter column starts_at set not null,
alter column ends_at set not null,
alter column status set not null,
alter column status set default 'confirmed',
alter column created_at set not null,
add constraint consultation_bookings_status_check check(status in ('pending','confirmed','cancelled','completed')),
add constraint consultation_bookings_time_check check(ends_at>starts_at);
alter table public.consultation_bookings add constraint consultation_bookings_no_staff_overlap exclude using gist(staff_id with =,tstzrange(starts_at,ends_at,'[)') with &&) where(status in ('pending','confirmed'));
create index consultation_bookings_staff_time_idx on public.consultation_bookings(staff_id,starts_at,ends_at);
create index consultation_bookings_customer_idx on public.consultation_bookings(customer_id,starts_at desc);
commit;
