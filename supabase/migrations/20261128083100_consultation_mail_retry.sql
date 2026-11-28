begin;
alter table public.consultation_mail_queue add column attempts integer not null default 0, add column locked_at timestamptz, add column sent_at timestamptz;
create index consultation_mail_pending on public.consultation_mail_queue(state,created_at) where state in ('pending','failed','sending');
commit;
