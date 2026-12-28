#!/usr/bin/env bash
# 🧪 テスト運用の表と関数（docs/sql/ops-test-run.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/ops-test-run-sql-test.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
DB="opstest_test_$$"
createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
export PGDATABASE="$DB"
TMPE="$(mktemp)"
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); }
ng()  { FAIL=$((FAIL+1)); echo "✗ NG: $1"; }
check() { if [ "$2" = "$3" ]; then ok; else ng "$1（期待=$2 実際=$3）"; fi; }

$PSQL <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
create extension if not exists pgcrypto;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $f$ select nullif(current_setting('request.jwt.claims', true),'')::jsonb $f$;
create table public.allowed_emails (email text primary key, role text);
create function public.is_team_member() returns boolean language sql security definer stable as
  $f$ select exists (select 1 from public.allowed_emails where email = lower(coalesce(auth.jwt() ->> 'email',''))) $f$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.jwt() to anon, authenticated;
grant execute on function public.is_team_member() to anon, authenticated;
insert into public.allowed_emails values ('a@example.com','member'), ('b@example.com','member');
create table public.ops_chat (id uuid primary key default gen_random_uuid(), target text, kind text, body text default '', mail jsonb, ai jsonb, created_at timestamptz default now());
create table public.ops_change_log (id uuid primary key default gen_random_uuid(), target text, kind text, item text, v_from text default '', v_to text default '', q text default '', created_at timestamptz default now());
create table public.ops_mailboxes (token text, target text unique, summary jsonb);
create table public.ai_usage_log (id uuid primary key default gen_random_uuid(), fn text, action text, result text default 'ok', used_by text default '', model text default '',
  input_tokens int default 0, output_tokens int default 0, cache_read int default 0, cache_write int default 0, cost_usd numeric(12,6), rows int default 0, created_at timestamptz default now());
alter default privileges in schema public grant all on tables to anon, authenticated;
SQL

for i in 1 2; do $PSQL -f "$ROOT/docs/sql/ops-test-run.sql" >/dev/null 2>"$TMPE" || { cat "$TMPE"; exit 1; }; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"

as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | grep -v "^CONTEXT\|^LINE\|^ *\^\|^PL/pgSQL" | tail -1; }
okq() { if grep -q 'ERROR'; then echo "ERR"; else echo "OK"; fi; }
K='q:11111111-1111-1111-1111-111111111111'
J='j:22222222-2222-2222-2222-222222222222'

check "メンバーは札を付けられる" "OK" "$(as authenticated a@example.com "insert into public.ops_test_cases (key,title,on_by) values ('$K','案件1','x@evil.com')" | okq)"
check "付けた人はサーバーが決める" "a@example.com" "$(as authenticated b@example.com "select on_by from public.ops_test_cases where key='$K'")"
check "キーの形が違うものは入れられない" "ERR" "$(as authenticated a@example.com "insert into public.ops_test_cases (key) values ('zz:1')" | okq)"
check "メンバーでない人は読めない" "0" "$(as authenticated m@example.com "select count(*) from public.ops_test_cases")"
check "anon は読めない" "ERR" "$(as anon a@example.com "select count(*) from public.ops_test_cases" | okq)"
check "レポートを残すと作った人と日時が入る" "b@example.com|t" "$(as authenticated b@example.com "update public.ops_test_cases set report='{\"v\":1}' where key='$K' returning report_by||'|'||(case when report_at is not null then 't' else 'f' end)")"
check "キー・付けた人は直せない" "$K|a@example.com" "$(as authenticated b@example.com "update public.ops_test_cases set key='$J', on_by='b@example.com' where key='$K' returning key||'|'||on_by")"

check "まとめに 👎＋ひとこと" "OK" "$(as authenticated a@example.com "insert into public.ops_summary_votes (target,sum_at,vote,note) values ('$K','v1',-1,'ETA が古い')" | okq)"
check "同じ版にもう 1 回は upsert で上書き" "1|1" "$(as authenticated a@example.com "insert into public.ops_summary_votes (target,sum_at,vote) values ('$K','v1',1) on conflict (target,sum_at,created_by) do update set vote=excluded.vote, note=excluded.note returning vote; " )|$(as authenticated a@example.com "select count(*) from public.ops_summary_votes")"
check "票は 1 と -1 だけ" "ERR" "$(as authenticated a@example.com "insert into public.ops_summary_votes (target,sum_at,vote) values ('$K','v2',5)" | okq)"
as authenticated b@example.com "insert into public.ops_summary_votes (target,sum_at,vote,note) values ('$K','v1',-1,'ずれ')" >/dev/null
check "ほかの人の票は消せない" "0" "$(as authenticated b@example.com "with d as (delete from public.ops_summary_votes where created_by='a@example.com' returning 1) select count(*) from d")"

$PSQL <<SQL
insert into public.ops_chat (target,kind,ai,created_at) values
  ('$K','mail','{"tsk":[{"l":"a"},{"l":"b"}]}', now() - interval '3 days'),
  ('$K','mail', null, now() - interval '2 days'),
  ('$J:s1','mail','{}', now() - interval '1 day'),
  ('$K','sent', null, now()),
  ('q:99999999-9999-9999-9999-999999999999','mail','{}', now());
insert into public.ops_change_log (target,kind,item,v_to,q,created_at) values
  ('$K','ai','📅 ETD','12/25','ETD 12/25', now() - interval '3 days'),
  ('$K','undo','📅 ETD','', '', now() - interval '2 days'),
  ('$K','ai','☑ SI','済み','SI 送付', now() - interval '3 days'),
  ('$K','edit','☑ SI','未','', now() - interval '1 day'),
  ('$K','ai','📅 ETA','1/10','', now() - interval '3 days'),
  ('$K','edit','📅 搬入','12/20','', now() - interval '1 day');
insert into public.ops_mailboxes values ('t1','$K','{"by":"auto","n":3,"at":"v1","headline":"h","human":{"by":"a"}}');
insert into public.ai_usage_log (fn,action,cost_usd,target,created_at) values
  ('ops-mail-in','mailAi',0.001,'$K', now()), ('ops-mail-in','mailSummary',0.002,'$K', now()), ('ops-mail-in','mailAi',0.5,'q:99999999-9999-9999-9999-999999999999', now());
insert into public.ai_usage_log (fn,action,cost_usd,created_at) values ('ops-mail-in','mailAi',0.0007, now() - interval '2 days' + interval '30 seconds'), ('ops-mail-in','mailAi',0.9, now() - interval '10 days');
SQL
R="$(as authenticated b@example.com "select public.ops_test_report(array['$K','$J','$J:s1'])")"
q() { echo "$R" | python3 -c "import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1]))" "$1"; }
check "メール 3 通・送った 1・AI が読んだ 2" "3|1|2" "$(q "'%s|%s|%s'%(d['mails']['mail'],d['mails']['sent'],d['mails']['ai'])")"
check "新しい作業の候補 2" "2" "$(q "d['tsk']")"
check "AI の書き込み 3（予定 2・作業 1）・元に戻した 1・人が直した 1" "3|2|1|1|1" "$(q "'%s|%s|%s|%s|%s'%(d['chg']['ai'],d['chg']['ai_date'],d['chg']['ai_task'],d['chg']['undone'],d['chg']['edited'])")"
check "人だけで入れた変更 1（搬入）" "1" "$(q "d['chg']['human_only']")"
check "直された書き込みの一覧 2 件" "2" "$(q "len(d['items'])")"
check "まとめ：人の手直しあり" "True" "$(q "d['sums'][0]['human']")"
check "👍／👎 とひとこと" "1|1|ずれ" "$(q "'%s|%s|%s'%(d['votes']['up'],d['votes']['down'],'/'.join(d['votes']['notes']))")"
check "使った量：名札の分だけ（ほかの案件の 0.5 は入らない）" "0.001|0.002" "$(q "'%s|%s'%(float(d['usage']['mailAi']['usd']),float(d['usage']['mailSummary']['usd']))")"
check "名札の無い古い記録は、メールの 90 秒以内だけ推定に入る" "1|0.0007" "$(q "'%s|%s'%(d['usage_est']['mailAi']['n'],float(d['usage_est']['mailAi']['usd']))")"
check "メンバーでない人は数字を見られない" "member" "$(as authenticated m@example.com "select public.ops_test_report(array['$K'])->>'error'")"
check "anon は呼べない" "ERR" "$(as anon a@example.com "select public.ops_test_report(array['$K'])" | okq)"
check "宛先なしは断る" "targets" "$(as authenticated a@example.com "select public.ops_test_report(array[]::text[])->>'error'")"
check "札を外せる" "1" "$(as authenticated b@example.com "with d as (delete from public.ops_test_cases where key='$K' returning 1) select count(*) from d")"

echo "PASS $PASS 件 / NG $FAIL 件"
[ "$FAIL" = 0 ]
