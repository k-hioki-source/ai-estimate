alter table public.projects add column review_email_attachments_allowed boolean not null default false;
grant update (review_email_attachments_allowed) on table public.projects to service_role;

create function public.csworks_guard_outbound_review_attachments() returns trigger
language plpgsql set search_path='' as $$
begin
  if current_user in ('anon','authenticated') then
    if tg_op='INSERT' and new.review_email_attachments_allowed then
      raise exception 'Email attachment settings require server access' using errcode='42501';
    elsif tg_op='UPDATE' and new.review_email_attachments_allowed is distinct from old.review_email_attachments_allowed then
      raise exception 'Email attachment settings require server access' using errcode='42501';
    end if;
  end if;
  return new;
end $$;

create trigger csworks_guard_outbound_review_attachments before insert or update on public.projects
  for each row execute function public.csworks_guard_outbound_review_attachments();
