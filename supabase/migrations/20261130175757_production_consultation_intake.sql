begin;

create schema if not exists csworks_consultation_private;
revoke all on schema csworks_consultation_private from public, anon, authenticated;
grant usage on schema csworks_consultation_private to authenticated;

create table public.production_consultations (
  thread_id uuid primary key references public.support_threads(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'converted', 'spam')),
  project_id uuid references public.projects(id) on delete set null,
  conversion_message_id uuid references public.support_messages(id) on delete set null,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null
);

create table public.production_consultation_blocks (
  user_id uuid primary key references auth.users(id) on delete cascade,
  blocked_at timestamptz not null default now(),
  blocked_by uuid references auth.users(id) on delete set null
);

alter table public.production_consultations enable row level security;
alter table public.production_consultation_blocks enable row level security;
revoke all on public.production_consultations, public.production_consultation_blocks
  from public, anon, authenticated;
grant select on public.production_consultations, public.production_consultation_blocks to authenticated;

create policy production_consultations_read on public.production_consultations
  for select to authenticated using (
    (select public.is_admin()) or exists (
      select 1 from public.support_threads t where t.id = thread_id and t.user_id = (select auth.uid())
    )
  );

create policy production_consultation_blocks_read on public.production_consultation_blocks
  for select to authenticated using ((select public.is_admin()));

create function csworks_consultation_private.submit(
  request_id uuid, subject text, message text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  sender uuid := auth.uid();
  message_id uuid;
begin
  if sender is null or not exists (
    select 1 from auth.users where id = sender and email_confirmed_at is not null
  ) then
    raise exception 'Verified account required' using errcode = '42501';
  end if;
  if request_id is null or subject is null or message is null
    or char_length(btrim(subject)) not between 1 and 120
    or char_length(btrim(message)) not between 1 and 10000 then
    raise exception 'Invalid consultation' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('production-consultation:' || sender::text, 0));
  -- A retry after a committed request returns the original receipt.
  select m.id into message_id
    from public.production_consultations c
    join public.support_threads t on t.id = c.thread_id
    join public.support_messages m on m.thread_id = t.id
    where t.id = request_id and t.user_id = sender
      and m.user_id = sender and m.sender_type = 'customer'
    order by m.created_at, m.id limit 1;
  if found then
    return jsonb_build_object('threadId', request_id, 'messageId', message_id);
  end if;
  if exists (select 1 from public.production_consultation_blocks where user_id = sender) then
    raise exception 'New production consultations are blocked' using errcode = 'P0403';
  end if;

  insert into public.support_threads(id, user_id, subject, status)
    values (request_id, sender, btrim(subject), 'open');
  insert into public.production_consultations(thread_id) values (request_id);
  insert into public.support_messages(thread_id, user_id, sender_type, message)
    values (request_id, sender, 'customer', btrim(message)) returning id into message_id;
  return jsonb_build_object('threadId', request_id, 'messageId', message_id);
end;
$$;

create function csworks_consultation_private.set_block(
  account_id uuid, blocked boolean
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(public.is_admin(), false) then
    raise exception 'Administrator required' using errcode = '42501';
  end if;
  if account_id is null or blocked is null then
    raise exception 'Invalid account or operation' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('production-consultation:' || account_id::text, 0));
  if blocked then
    insert into public.production_consultation_blocks(user_id, blocked_by)
      values (account_id, auth.uid()) on conflict (user_id) do nothing;
  else
    delete from public.production_consultation_blocks where user_id = account_id;
  end if;
end;
$$;

create function csworks_consultation_private.review(
  consultation_id uuid, decision text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  thread public.support_threads%rowtype;
  intake public.production_consultations%rowtype;
  new_project uuid;
  conversion_message uuid;
  initial_message text;
begin
  if auth.uid() is null or not coalesce(public.is_admin(), false) then
    raise exception 'Administrator required' using errcode = '42501';
  end if;
  if decision is null or decision not in ('converted', 'spam') then
    raise exception 'Invalid decision' using errcode = '22023';
  end if;
  select * into thread from public.support_threads where id = consultation_id for update;
  select * into intake from public.production_consultations where thread_id = consultation_id for update;
  if not found then
    raise exception 'Consultation not found' using errcode = '22023';
  end if;
  if intake.status = decision then
    return jsonb_build_object('projectId', intake.project_id, 'messageId', intake.conversion_message_id);
  end if;
  if intake.status <> 'pending' then
    raise exception 'Consultation already reviewed' using errcode = '40001';
  end if;

  if decision = 'converted' then
    select message into strict initial_message from public.support_messages
      where thread_id = consultation_id and user_id = thread.user_id and sender_type = 'customer'
      order by created_at, id limit 1;
    new_project := gen_random_uuid();
    insert into public.projects(id, user_id, project_code, title, description, status)
      values (new_project, thread.user_id,
        'PRJ-' || to_char(now() at time zone 'Asia/Tokyo', 'YYYYMMDD') || '-' ||
          upper(replace(new_project::text, '-', '')),
        thread.subject, initial_message, 'quote_requested');
    insert into public.support_messages(thread_id, user_id, sender_type, message)
      values (consultation_id, auth.uid(), 'admin',
        '制作相談を案件として受け付けました。詳しい内容の確認と今後のやり取りは案件ページからお願いします。')
      returning id into conversion_message;
  end if;

  update public.production_consultations
    set status = decision, project_id = new_project, conversion_message_id = conversion_message,
        reviewed_by = auth.uid(), reviewed_at = now()
    where thread_id = consultation_id;
  update public.support_threads
    set status = 'closed', closed_at = now(), updated_at = now() where id = consultation_id;
  update public.support_messages set read_by_admin_at = now()
    where thread_id = consultation_id and sender_type = 'customer' and read_by_admin_at is null;
  return jsonb_build_object('projectId', new_project, 'messageId', conversion_message);
end;
$$;

create function csworks_consultation_private.check_reply()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.production_consultations where thread_id = new.thread_id) then
    perform 1 from public.support_threads where id = new.thread_id for update;
    if exists (
      select 1 from public.production_consultations where thread_id = new.thread_id and status <> 'pending'
    ) then
      raise exception 'Consultation already reviewed' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger production_consultation_check_reply before insert on public.support_messages
  for each row execute function csworks_consultation_private.check_reply();

create function public.csworks_submit_production_consultation(
  p_request_id uuid, p_subject text, p_message text
) returns jsonb language sql security invoker set search_path = '' as $$
  select csworks_consultation_private.submit(p_request_id, p_subject, p_message);
$$;

create function public.csworks_set_production_consultation_block(
  p_user_id uuid, p_blocked boolean
) returns void language sql security invoker set search_path = '' as $$
  select csworks_consultation_private.set_block(p_user_id, p_blocked);
$$;

create function public.csworks_review_production_consultation(
  p_thread_id uuid, p_decision text
) returns jsonb language sql security invoker set search_path = '' as $$
  select csworks_consultation_private.review(p_thread_id, p_decision);
$$;

revoke execute on all functions in schema csworks_consultation_private from public, anon, authenticated;
revoke execute on function public.csworks_submit_production_consultation(uuid, text, text),
  public.csworks_set_production_consultation_block(uuid, boolean),
  public.csworks_review_production_consultation(uuid, text) from public, anon, authenticated;
grant execute on function csworks_consultation_private.submit(uuid, text, text),
  csworks_consultation_private.set_block(uuid, boolean),
  csworks_consultation_private.review(uuid, text),
  public.csworks_submit_production_consultation(uuid, text, text),
  public.csworks_set_production_consultation_block(uuid, boolean),
  public.csworks_review_production_consultation(uuid, text) to authenticated;

commit;
