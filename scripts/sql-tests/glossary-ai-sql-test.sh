#!/usr/bin/env bash
# 用語集の AI の印とファクトチェック（docs/sql/glossary-ai.sql）を、使い捨ての PostgreSQL で確かめる。
#   使い方：bash scripts/sql-tests/glossary-ai-sql-test.sh（psql が使える状態で）。本物の Supabase ではない。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
DB="glossai_test_$$"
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
SQL
$PSQL -f "$ROOT/docs/sql/glossary.sql" >/dev/null
$PSQL -f "$ROOT/docs/sql/ai-usage.sql" >/dev/null 2>&1 || true
for i in 1 2; do $PSQL -f "$ROOT/docs/sql/glossary-ai.sql" >/dev/null; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"
as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | tail -1; }
err() { sed -E 's/^ERROR:  (permission denied|new row violates row-level security).*/\1/;s/^ERROR:  duplicate key.*/duplicate/'; }
G="$(as authenticated member@example.com "insert into public.glossary_terms (term,short,ai_draft,ai_model) values ('架空語','AI の下書き',true,'claude-opus-5-5') returning id")"
check "AI の印つきで足せる" "true|claude-opus-5-5" "$(as authenticated member@example.com "select ai_draft||'|'||ai_model from public.glossary_terms where id='$G'")"
check "直しても AI の印は外れない" "true|claude-opus-5-5" "$(as authenticated b@example.com "update public.glossary_terms set short='人が直した', ai_draft=false, ai_model='' where id='$G' returning ai_draft||'|'||ai_model")"
check "印の無い用語は false のまま" "f" "$(as authenticated b@example.com "insert into public.glossary_terms (term,short) values ('人の語','x') returning ai_draft")"
C="$(as authenticated b@example.com "insert into public.glossary_checks (term_id,verdict,note,user_email) values ('$G','ok','','someone@else') returning id")"
check "メンバーは ⭕ を付けられる" "36" "${#C}"
check "だれの確認かはサーバーが決める" "b@example.com" "$(as authenticated b@example.com "select user_email from public.glossary_checks where id='$C'")"
check "同じ人は 1 用語に 1 つ" "duplicate" "$(as authenticated b@example.com "insert into public.glossary_checks (term_id,verdict) values ('$G','ng')" | err)"
check "本人は ❌ に変えてメモを付けられる" "ng|日付が古い" "$(as authenticated b@example.com "update public.glossary_checks set verdict='ng', note=' 日付が古い ' where id='$C' returning verdict||'|'||note")"
check "ほかの人の確認は直せない（0 行）" "0" "$(as authenticated member@example.com "with u as (update public.glossary_checks set verdict='ok' where id='$C' returning 1) select count(*) from u")"
check "だれの確認か・用語は変えられない" "permission denied" "$(as authenticated b@example.com "update public.glossary_checks set user_email='x@x' where id='$C'" | err)"
check "ほかの人の確認は消せない（0 行）" "0" "$(as authenticated admin@example.com "with d as (delete from public.glossary_checks where id='$C' returning 1) select count(*) from d")"
check "⭕・❌ 以外は入らない" "check" "$($PSQL -At -c "insert into public.glossary_checks (term_id,verdict) values ('$G','maybe')" 2>&1 | grep -o 'check' | head -1)"
check "閲覧のみの人は付けられない" "new row violates row-level security" "$(as authenticated viewer@example.com "insert into public.glossary_checks (term_id,verdict) values ('$G','ok')" | err)"
check "閲覧のみの人も読める" "1" "$(as authenticated viewer@example.com "select count(*) from public.glossary_checks")"
check "メンバーでない人は読めない" "0" "$(as authenticated mallory@example.com "select count(*) from public.glossary_checks")"
check "未ログイン(anon)は触れない" "permission denied" "$(as anon x "select count(*) from public.glossary_checks" | err)"
check "本人は消せる" "1" "$(as authenticated b@example.com "with d as (delete from public.glossary_checks where id='$C' returning 1) select count(*) from d")"
as authenticated member@example.com "insert into public.glossary_checks (term_id,verdict) values ('$G','ok')" >/dev/null
check "用語を消すと確認も消える" "0" "$(as authenticated admin@example.com "delete from public.glossary_terms where id='$G'; select count(*) from public.glossary_checks")"
if $PSQL -At -c "select 1 from pg_class where relname='ai_usage_log'" | grep -q 1; then
  check "使った量の記録に term を入れられる" "1" "$($PSQL -At -c "with i as (insert into public.ai_usage_log (fn,action) values ('news-ask','term') returning 1) select count(*) from i")"
fi
echo "glossary-ai-sql: $PASS PASS / $FAIL FAIL"
[ "$FAIL" = 0 ]
