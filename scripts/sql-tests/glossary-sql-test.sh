#!/usr/bin/env bash
# 用語集（docs/sql/glossary.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って実際に流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/glossary-sql-test.sh
#   ※ 本物の Supabase ではない。RLS・権限・合言葉・冪等の論理を確かめるもの。記事は架空の文。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
DB="gloss_test_$$"
createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
export PGDATABASE="$DB"
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); }
ng()  { FAIL=$((FAIL+1)); echo "✗ NG: $1"; }
check() { if [ "$2" = "$3" ]; then ok; else ng "$1（期待=$2 実際=$3）"; fi; }

$PSQL <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $f$ select nullif(current_setting('request.jwt.claims', true),'')::jsonb $f$;
create table public.allowed_emails (email text primary key, role text);
create function public.is_team_member() returns boolean language sql security definer stable as
  $f$ select exists (select 1 from public.allowed_emails where email = lower(coalesce(auth.jwt() ->> 'email',''))) $f$;
create function public.get_my_role() returns text language sql security definer stable as
  $f$ select role from public.allowed_emails where email = lower(coalesce(auth.jwt() ->> 'email','')) $f$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.jwt() to anon, authenticated;
grant execute on function public.is_team_member(), public.get_my_role() to anon, authenticated;
insert into public.allowed_emails values ('admin@example.com','admin'), ('member@example.com','member'), ('b@example.com','member'), ('viewer@example.com','viewer');
alter default privileges in schema public grant all on tables to anon, authenticated;
do $$ begin if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if; end $$;
grant usage on schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
SQL

for i in 1 2; do $PSQL -f "$ROOT/docs/sql/glossary.sql" >/dev/null; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"
as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | tail -1; }
err() { sed -E 's/^ERROR:  (permission denied|new row violates row-level security).*/\1/;s/^ERROR:  duplicate key.*/duplicate/'; }
G1="$(as authenticated member@example.com "insert into public.glossary_terms (term,reading,aliases,category,short,created_by) values (' TEU ','ティーイーユー','[\"teu\"]','コンテナ','20フィートのコンテナ 1 本分','someone@else') returning id")"
check "メンバーは足せる" "36" "${#G1}"
check "作った人はサーバーが決める（ごまかせない）" "member@example.com|TEU" "$(as authenticated member@example.com "select created_by||'|'||term from public.glossary_terms where id='$G1'")"
check "同じ名前（大小・空白違い）は入らない" "duplicate" "$(as authenticated b@example.com "insert into public.glossary_terms (term,short) values ('teu','x')" | err)"
check "ほかのメンバーも直せる・直した人が残る" "member@example.com|b@example.com" "$(as authenticated b@example.com "update public.glossary_terms set short='直した', created_by='b@example.com' where id='$G1' returning created_by||'|'||updated_by")"
check "閲覧のみの人は足せない" "new row violates row-level security" "$(as authenticated viewer@example.com "insert into public.glossary_terms (term,short) values ('FEU','x')" | err)"
check "閲覧のみの人は直せない（0 行）" "0" "$(as authenticated viewer@example.com "with u as (update public.glossary_terms set short='z' returning 1) select count(*) from u")"
check "閲覧のみの人も読める" "1" "$(as authenticated viewer@example.com "select count(*) from public.glossary_terms")"
check "メンバーでない人は読めない" "0" "$(as authenticated mallory@example.com "select count(*) from public.glossary_terms")"
check "メンバーでない人は足せない" "new row violates row-level security" "$(as authenticated mallory@example.com "insert into public.glossary_terms (term,short) values ('X','x')" | err)"
check "未ログイン(anon)は触れない" "permission denied" "$(as anon x "select count(*) from public.glossary_terms" | err)"
check "別名が配列でないときは空の配列に" "[]" "$(as authenticated b@example.com "insert into public.glossary_terms (term,short,aliases) values ('FEU','40フィート','\"x\"') returning aliases")"
check "作っていない人は消せない（0 行）" "0" "$(as authenticated b@example.com "with d as (delete from public.glossary_terms where id='$G1' returning 1) select count(*) from d")"
check "作った人は消せる" "1" "$(as authenticated b@example.com "with d as (delete from public.glossary_terms where term='FEU' returning 1) select count(*) from d")"
check "管理者は誰の用語も消せる" "1" "$(as authenticated admin@example.com "with d as (delete from public.glossary_terms where id='$G1' returning 1) select count(*) from d")"
check "説明が空は入らない" "check" "$($PSQL -At -c "insert into public.glossary_terms (term,short) values ('A','  ')" 2>&1 | grep -o 'check' | head -1)"

echo "$PASS 項目 OK / $FAIL 件 NG"; [ "$FAIL" = 0 ]
