const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { PGlite } = require(process.env.CSWORKS_PGLITE_PATH || '@electric-sql/pglite');

const customer = '10000000-0000-0000-0000-000000000001';
const other = '10000000-0000-0000-0000-000000000002';
const admin = '10000000-0000-0000-0000-000000000003';
const unconfirmed = '10000000-0000-0000-0000-000000000004';
const first = '20000000-0000-0000-0000-000000000001';
const second = '20000000-0000-0000-0000-000000000002';

async function main() {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      grant usage on schema auth to authenticated, anon;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table auth.users(id uuid primary key, email_confirmed_at timestamptz);
      insert into auth.users values
        ('${customer}', now()), ('${other}', now()), ('${admin}', now()), ('${unconfirmed}', null);
      create function public.is_admin() returns boolean language sql stable as
        $$ select auth.uid() = '${admin}'::uuid $$;
      create table public.projects(
        id uuid primary key, user_id uuid not null references auth.users, project_code text unique,
        title text not null, description text, status text not null
      );
      create table public.support_threads(
        id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users,
        subject text not null, status text not null check(status in ('open', 'closed')),
        created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
        closed_at timestamptz
      );
      create table public.support_messages(
        id uuid primary key default gen_random_uuid(), thread_id uuid not null references public.support_threads,
        user_id uuid not null references auth.users, sender_type text not null, message text not null,
        created_at timestamptz not null default now(), read_by_admin_at timestamptz
      );
      alter table public.support_threads enable row level security;
      grant select, insert on public.support_threads, public.support_messages to authenticated;
      create policy test_thread_read on public.support_threads for select to authenticated
        using (user_id = auth.uid() or public.is_admin());
      create policy test_thread_insert on public.support_threads for insert to authenticated
        with check(user_id = auth.uid());
    `);
    await db.exec(readFileSync('supabase/migrations/20261130175757_production_consultation_intake.sql', 'utf8'));

    async function as(user) {
      await db.exec(`reset role; set role ${user ? 'authenticated' : 'anon'};
        select set_config('request.jwt.claim.sub', '${user || ''}', false);`);
    }
    async function scalar(sql, params = []) {
      return (await db.query(sql, params)).rows[0]?.value;
    }
    const submit = id => scalar('select csworks_submit_production_consultation($1, $2, $3) as value',
      [id, ' 製品イラスト ', ' 製品の説明図を3点希望します。 ']);
    const block = blocked => scalar('select csworks_set_production_consultation_block($1, $2) as value', [customer, blocked]);
    const review = (id, decision) => scalar('select csworks_review_production_consultation($1, $2) as value', [id, decision]);

    await as();
    await assert.rejects(submit(first), { code: '42501' });
    await as(unconfirmed);
    await assert.rejects(submit(first), { code: '42501' });
    await as(customer);
    const firstReceipt = await submit(first);
    assert.equal(firstReceipt.threadId, first);
    assert.deepEqual(await submit(first), firstReceipt);
    await assert.rejects(review(first, 'converted'), { code: '42501' });
    await assert.rejects(block(true), { code: '42501' });
    await assert.rejects(db.query("update production_consultations set status = 'spam'"), { code: '42501' });
    assert.equal(await scalar('select count(*)::int as value from production_consultations'), 1);

    await as(other);
    assert.equal(await scalar('select count(*)::int as value from production_consultations'), 0);
    await as(admin);
    await block(true);
    assert.equal(await scalar('select count(*)::int as value from production_consultation_blocks'), 1);
    await as(customer);
    await assert.rejects(submit(second), { code: 'P0403' });
    // A block applies to new production consultations. Existing replies and general support remain usable.
    await db.query("insert into support_messages(thread_id,user_id,sender_type,message) values ($1,$2,'customer','補足')", [first, customer]);
    await db.query("insert into support_threads(user_id,subject,status) values ($1,'一般のお問い合わせ','open')", [customer]);

    await as(admin);
    const converted = await review(first, 'converted');
    assert.ok(converted.projectId && converted.messageId);
    assert.deepEqual(await review(first, 'converted'), converted);
    await assert.rejects(review(first, 'spam'), { code: '40001' });
    await block(false);
    await as(customer);
    await assert.rejects(
      db.query("insert into support_messages(thread_id,user_id,sender_type,message) values ($1,$2,'customer','補足')", [first, customer]),
      { code: '42501' }
    );
    await submit(second);
    await as(admin);
    assert.deepEqual(await review(second, 'spam'), { projectId: null, messageId: null });
    await assert.rejects(review(second, 'converted'), { code: '40001' });

    await db.exec('reset role');
    assert.deepEqual((await db.query('select id, user_id, title, description, status from projects')).rows, [{
      id: converted.projectId, user_id: customer, title: '製品イラスト',
      description: '製品の説明図を3点希望します。', status: 'quote_requested',
    }]);
    assert.equal(await scalar("select count(*)::int as value from support_threads where status = 'closed'"), 2);
    assert.equal(await scalar('select count(*)::int as value from production_consultation_blocks'), 0);
    console.log('PASS consultation intake, role and account restrictions, review, and duplicate conversion protection');
  } finally {
    await db.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
