#!/usr/bin/env bash
# 古いファイルのお掃除（docs/sql/storage-purge.sql）を、使い捨ての PostgreSQL に Supabase の簡易な再現を作って流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/storage-purge-sql-test.sh
#   ※ 本物の Supabase ではない。候補の選び方・行の掃除・権限・予約の入れ替えを確かめるもので、Storage の API・pg_net 自体は確かめない。
#   ※ 本物と同じく「SQL から storage.objects を消すとエラー」になる仕掛けを入れ、候補探しが消そうとしないことも確かめる。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
DB="spg_test_$$"
createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
export PGDATABASE="$DB"

$PSQL >/dev/null <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $$;
create schema storage;
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb, created_at timestamptz default now());
-- 本物の決まり：SQL から直接は消せない
create function storage.protect_delete() returns trigger language plpgsql as $f$
begin raise exception 'Direct deletion from storage tables is not allowed. Use the Storage API instead.'; end $f$;
create trigger protect_objects_delete before delete on storage.objects for each statement execute function storage.protect_delete();
create table public.quote_attachments (id uuid primary key default gen_random_uuid(), preset_id text, storage_path text, file_name text, created_at timestamptz default now());
create table public.quote_temp_files (id uuid primary key default gen_random_uuid(), storage_path text unique, expires_at timestamptz not null);
create table public.ops_files (id uuid primary key default gen_random_uuid(), storage_path text unique);
-- pg_cron・Vault・pg_net の簡易な再現
create schema cron;
create table cron.job (jobid serial primary key, jobname text unique, schedule text, command text, active boolean default true);
create function cron.schedule(p_name text, p_sched text, p_cmd text) returns bigint language sql as $f$
  insert into cron.job (jobname, schedule, command) values (p_name, p_sched, p_cmd)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $f$;
create function cron.unschedule(p_id integer) returns boolean language sql as $f$ delete from cron.job where jobid = p_id returning true $f$;
create schema vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
create schema net;
create table net.calls (url text, headers jsonb, body jsonb);
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer) returns bigint language sql as $f$
  insert into net.calls values (url, headers, body); select 1::bigint $f$;
-- 失敗していた古い予約 4 つ（入れ替えで外れるはず）
select count(cron.schedule(n, '0 * * * *', 'select 1')) from unnest(array['purge-quote-attachments','purge-feedback-attachments','purge-ops-files','purge-quote-temp-files','keep-me']) n;
SQL

for i in 1 2; do $PSQL -f "$ROOT/docs/sql/storage-purge.sql" >/dev/null 2>&1; done
echo "PASS SQL を 2 回流してもエラーなし（冪等）"

$PSQL <<'SQL' 2>&1 | sed -n 's/^psql:.*NOTICE:  //p; s/^NOTICE:  //p; /ERROR/p; /DETAIL/p; /CONTEXT/p'
create schema t;
grant usage on schema t to authenticated, anon, service_role;
create function t.ok(p_name text, p_cond boolean) returns void language plpgsql as $f$
begin
  if coalesce(p_cond, false) then raise notice 'PASS %', p_name; else raise exception 'FAIL %', p_name; end if;
end $f$;
create function t.err(p_name text, p_sql text, p_like text) returns void language plpgsql as $f$
declare m text;
begin
  begin execute p_sql; exception when others then m := sqlerrm; end;
  if m is null then raise exception 'FAIL %（エラーになるはずが成功した）', p_name; end if;
  if m not like '%' || p_like || '%' then raise exception 'FAIL %（別のエラー：%）', p_name, m; end if;
  raise notice 'PASS %', p_name;
end $f$;
grant execute on all functions in schema t to authenticated, anon, service_role;

do $$
declare picked text[]; n int;
begin
  insert into storage.objects (bucket_id, name, created_at) values
    ('quote-attachments', 'qa/old.pdf',   now() - interval '15 days'),
    ('quote-attachments', 'qa/new.pdf',   now() - interval '13 days'),
    ('feedback-attachments', 'fb/old.png', now() - interval '91 days'),
    ('feedback-attachments', 'fb/new.png', now() - interval '30 days'),
    ('ops-files', 'of/orphan.pdf',  now() - interval '20 minutes'),
    ('ops-files', 'of/kept.pdf',    now() - interval '30 days'),
    ('ops-files', 'of/fresh.pdf',   now() - interval '5 minutes'),
    ('quote-temp', 'qt/expired.pdf', now() - interval '1 hour'),
    ('quote-temp', 'qt/live.pdf',    now() - interval '1 hour'),
    ('quote-temp', 'qt/ancient.pdf', now() - interval '4 hours'),
    ('quote-temp', 'qt/orphan.pdf',  now() - interval '20 minutes'),
    ('work-folders', 'u1/old.pdf',   now() - interval '400 days'),
    ('ops-mail', 'q_B1/old.pdf',     now() - interval '400 days');
  insert into public.ops_files (storage_path) values ('of/kept.pdf');
  insert into public.quote_temp_files (storage_path, expires_at) values
    ('qt/expired.pdf', now() - interval '1 minute'), ('qt/live.pdf', now() + interval '2 hours'), ('qt/ancient.pdf', now() + interval '1 hour');

  select array_agg(bucket_id || ':' || name order by name) into picked from public.storage_purge_pick(100);
  perform t.ok('候補：期限切れ・行の無い残りだけを選ぶ（' || array_to_string(picked, ', ') || '）',
    picked = array['feedback-attachments:fb/old.png','ops-files:of/orphan.pdf','quote-attachments:qa/old.pdf','quote-temp:qt/ancient.pdf','quote-temp:qt/expired.pdf','quote-temp:qt/orphan.pdf']);
  perform t.ok('候補：作業フォルダ・メール添付は選ばない', not exists (select 1 from unnest(picked) p where p like 'work-folders:%' or p like 'ops-mail:%'));
  perform t.ok('候補：数の上限が効く・古い順', (select array_agg(name) from public.storage_purge_pick(2)) = array['fb/old.png','qa/old.pdf']);
  perform t.ok('候補探しは何も消さない', (select count(*) from storage.objects) = 13);
  perform t.err('（再現の確認）SQL から storage.objects は消せない', 'delete from storage.objects', 'Storage API');

  insert into public.quote_attachments (preset_id, storage_path, file_name, created_at) values
    ('p1', 'qa/old.pdf', 'old.pdf', now() - interval '15 days'), ('p1', 'qa/new.pdf', 'new.pdf', now() - interval '13 days');
  n := public.storage_purge_rows();
  perform t.ok('行の掃除：14 日を過ぎた添付の記録と期限切れの一時ファイルの記録だけ消す（' || n || ' 件）',
    n = 2 and (select array_agg(file_name) from public.quote_attachments) = array['new.pdf']
    and (select array_agg(storage_path order by storage_path) from public.quote_temp_files) = array['qt/ancient.pdf','qt/live.pdf']);
end $$;

do $$ begin
  perform t.ok('予約：失敗していた 4 つは外れ、お掃除係が 1 つ（ほかの予約は残る）',
    (select array_agg(jobname order by jobname) from cron.job) = array['keep-me','storage-purge']
    and (select schedule from cron.job where jobname = 'storage-purge') = '23 * * * *');
  perform public.storage_purge_call();
  perform t.ok('呼び出し：Vault が空なら何もしない', not exists (select 1 from net.calls));
  perform t.ok('合言葉の確かめ：Vault が空なら null', public.storage_purge_check('anything') is null);
  insert into vault.decrypted_secrets values ('storage_purge_url', 'https://abc.supabase.co/'), ('storage_purge_secret', 'S3cret-0123456789abcdefghij');
  perform public.storage_purge_call();
  perform t.ok('合言葉の確かめ：同じなら true・違えば false', public.storage_purge_check('S3cret-0123456789abcdefghij') and not public.storage_purge_check('x'));
  perform t.ok('呼び出し：関数の URL へ合言葉つきで送る',
    (select count(*) from net.calls) = 1
    and (select url from net.calls) = 'https://abc.supabase.co/functions/v1/storage-purge'
    and (select headers ->> 'x-purge-secret' from net.calls) = 'S3cret-0123456789abcdefghij');
end $$;

do $$ begin
  perform t.err('画面（authenticated）からは候補探しを呼べない', 'set local role authenticated; select * from public.storage_purge_pick(1)', 'permission denied for function');
  perform t.err('画面（authenticated）からは行の掃除を呼べない', 'set local role authenticated; select public.storage_purge_rows()', 'permission denied for function');
  perform t.err('画面（authenticated）からは合言葉の確かめを呼べない', 'set local role authenticated; select public.storage_purge_check(''x'')', 'permission denied for function');
  perform t.err('画面（anon）からは呼び出しを呼べない', 'set local role anon; select public.storage_purge_call()', 'permission denied for function');
end $$;
do $$ begin
  set local role service_role;
  perform t.ok('service_role（お掃除係）は候補探しを呼べる', (select count(*) from public.storage_purge_pick(100)) = 6);
end $$;
SQL
echo "(完了)"
