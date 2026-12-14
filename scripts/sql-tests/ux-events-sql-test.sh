#!/usr/bin/env bash
# 📈 使われ方の記録（docs/sql/ux-events.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って実際に流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/ux-events-sql-test.sh
#   ※ 本物の Supabase ではない。名前なし・書き込みの制限・管理者だけの集計・冪等の論理を確かめるもの。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
DB="ux_test_$$"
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
insert into public.allowed_emails values ('admin@example.com','admin'), ('member@example.com','member');
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
SQL

# だれの操作か（actor）の列を足す前の形（2026-12-13 より前）を作っておき、上から流して移れるかを見る
$PSQL <<'SQL'
create table public.ux_events (
  id bigserial primary key, at timestamptz not null default now(), sid text not null, dev text not null default 'pc',
  visit int not null default 0, t_ms int not null default 0, kind text not null, screen text not null default '',
  area text not null default '', ekey text not null default '', label text not null default '');
insert into public.ux_events (sid, kind, screen) values ('oldrow0001', 'view', 'home');
create function public.ux_record(p_sid text, p_dev text, p_events jsonb) returns int language sql as $f$ select 0 $f$;
create function public.ux_summary(p_since timestamptz default now(), p_screen text default '') returns jsonb language sql as $f$ select '{}'::jsonb $f$;
SQL

for i in 1 2; do $PSQL -f "$ROOT/docs/sql/ux-events.sql" >/dev/null 2>&1 || $PSQL -f "$ROOT/docs/sql/ux-events.sql" >/dev/null; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"
as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | grep -v '^CONTEXT' | tail -1; }
err() { sed -E 's/^ERROR:  (permission denied|not a team member|admin only|too many events|bad sid).*/\1/'; }

EV1='[{"k":"view","s":"quote-make:edit","v":1,"t":0},
      {"k":"click","s":"quote-make:edit","v":1,"t":500,"x":"#qadMode","l":"保存","a":"#saveToolbar"},
      {"k":"input","s":"quote-make:edit","v":1,"t":900,"x":"#qf-customer","l":"お客様名称"},
      {"k":"input","s":"quote-make:edit","v":1,"t":1900,"x":"#qf-customer","l":"お客様名称"},
      {"k":"step","s":"quote-make:edit","v":1,"t":2000,"x":"2"},
      {"k":"view","s":"ops","v":2,"t":5000},
      {"k":"click","s":"ops","v":2,"t":5200,"x":"#opsNew","l":"進行を作る 12件"},
      {"k":"bogus","s":"x","v":2,"t":1}]'
check "前からある記録は「分からない」になる" "unknown" "$($PSQL -At -c "select actor from public.ux_events where sid='oldrow0001'")"
check "引数の古い関数は残らない（呼び先が 1 つに決まる）" "1|1" "$($PSQL -At -c "select (select count(*) from pg_proc where proname='ux_record')||'|'||(select count(*) from pg_proc where proname='ux_summary')")"
$PSQL -c "delete from public.ux_events where sid='oldrow0001'" >/dev/null
check "メンバーは書ける（知らない種類は捨てる）" "7" "$(as authenticated member@example.com "select public.ux_record('abcdefgh12', 'pc', '$EV1'::jsonb)")"
check "人の名前（メール）の列は無い" "0" "$($PSQL -At -c "select count(*) from information_schema.columns where table_name='ux_events' and column_name ~ '(email|user)'")"
check "数字は 9 に置き換える" "進行を作る 99件" "$($PSQL -At -c "select label from public.ux_events where ekey='#opsNew'")"
check "メール・URL らしい文字は捨てる" "|" "$(as authenticated member@example.com "select public.ux_record('abcdefgh13','pc','[{\"k\":\"click\",\"s\":\"x\",\"l\":\"a@b.com\",\"x\":\"https://x\"}]'::jsonb)" >/dev/null; $PSQL -At -c "select label||'|'||ekey from public.ux_events where sid='abcdefgh13'")"
check "長い文字は切る（60 字）" "60" "$(as authenticated member@example.com "select public.ux_record('abcdefgh14','pc',jsonb_build_array(jsonb_build_object('k','click','s','x','l',repeat('あ',200))))" >/dev/null; $PSQL -At -c "select length(label) from public.ux_events where sid='abcdefgh14'")"
check "メンバーでない人は書けない" "not a team member" "$(as authenticated mallory@example.com "select public.ux_record('abcdefgh15','pc','[]'::jsonb)" | err)"
check "未ログインは呼べない" "permission denied" "$(as anon x "select public.ux_record('abcdefgh16','pc','[]'::jsonb)" | err)"
check "1 回 200 件まで" "too many events" "$(as authenticated member@example.com "select public.ux_record('abcdefgh17','pc',(select jsonb_agg(jsonb_build_object('k','click')) from generate_series(1,201)))" | err)"
check "おかしな sid は断る" "bad sid" "$(as authenticated member@example.com "select public.ux_record('x', 'pc', '[]'::jsonb)" | err)"
check "表を直接読めない（メンバー）" "permission denied" "$(as authenticated member@example.com "select count(*) from public.ux_events" | err)"
check "表を直接読めない（管理者でも）" "permission denied" "$(as authenticated admin@example.com "select count(*) from public.ux_events" | err)"
check "表へ直接書けない" "permission denied" "$(as authenticated member@example.com "insert into public.ux_events (sid,kind) values ('abcdefgh18','click')" | err)"
check "集計は管理者だけ" "admin only" "$(as authenticated member@example.com "select public.ux_summary()" | err)"

# 2 人目（別のページの開き直し）：最初に押すのは別のボタン
as authenticated member@example.com "select public.ux_record('zzzzzzzz01','phone','[{\"k\":\"view\",\"s\":\"quote-make:edit\",\"v\":1,\"t\":0},{\"k\":\"click\",\"s\":\"quote-make:edit\",\"v\":1,\"t\":300,\"x\":\"#e2Next\",\"l\":\"次へ\"},{\"k\":\"click\",\"s\":\"quote-make:edit\",\"v\":1,\"t\":800,\"x\":\"#qadMode\",\"l\":\"保存\"},{\"k\":\"step\",\"s\":\"quote-make:edit\",\"v\":1,\"t\":900,\"x\":\"2\"},{\"k\":\"step\",\"s\":\"quote-make:edit\",\"v\":1,\"t\":950,\"x\":\"3\"}]'::jsonb)" >/dev/null
S="select public.ux_summary(now() - interval '1 day', 'quote-make:edit')"
check "最初に押したもの（上位 2 つ・1 回ずつ）" "#e2Next:1,#qadMode:1" "$(as authenticated admin@example.com "select string_agg((x->>'key')||':'||(x->>'n'), ',' order by x->>'key') from jsonb_array_elements(($S)->'firstClicks') x")"
check "よく押すもの：保存は 2 回・2 ページ" "2|2" "$(as authenticated admin@example.com "select (x->>'n')||'|'||(x->>'sessions') from jsonb_array_elements(($S)->'topClicks') x where x->>'key'='#qadMode'")"
check "入れ直しの多い欄（お客様名称・2 回のうち 1 回が入れ直し）" "2|1" "$(as authenticated admin@example.com "select (x->>'n')||'|'||(x->>'redo') from jsonb_array_elements(($S)->'inputs') x where x->>'key'='#qf-customer'")"
check "画面の移り方（見積→進行管理）" "quote-make:edit>ops:1" "$(as authenticated admin@example.com "select (x->>'from')||'>'||(x->>'to')||':'||(x->>'n') from jsonb_array_elements(public.ux_summary(now() - interval '1 day','')->'flows') x")"
check "ステップの到達（②は 2 ページ・③は 1 ページ）" "2|1" "$(as authenticated admin@example.com "select (($S)->'steps'->>'2')||'|'||(($S)->'steps'->>'3')")"
check "画面ごとの滞在（見積は 2 回来た・スマホ 1）" "2|1" "$(as authenticated admin@example.com "select (x->>'views')||'|'||(x->>'phone') from jsonb_array_elements(public.ux_summary(now() - interval '1 day','')->'screens') x where x->>'screen'='quote-make:edit'")"
check "名乗らない（古い画面）の記録は「分からない」" "unknown" "$($PSQL -At -c "select string_agg(distinct actor, ',') from public.ux_events where sid in ('abcdefgh12','zzzzzzzz01')")"
# AI（agent）とテスト（test）の記録：見積の入力で「保存」を 5 回押す
AG='[{"k":"view","s":"quote-make:edit","v":1,"t":0},{"k":"click","s":"quote-make:edit","v":1,"t":100,"x":"#qadMode","l":"保存"},{"k":"click","s":"quote-make:edit","v":1,"t":200,"x":"#qadMode","l":"保存"},{"k":"click","s":"quote-make:edit","v":1,"t":300,"x":"#qadMode","l":"保存"},{"k":"click","s":"quote-make:edit","v":1,"t":400,"x":"#qadMode","l":"保存"},{"k":"click","s":"quote-make:edit","v":1,"t":500,"x":"#qadMode","l":"保存"}]'
as authenticated member@example.com "select public.ux_record('agentsid01','pc','$AG'::jsonb,'agent')" >/dev/null
as authenticated member@example.com "select public.ux_record('testsid001','pc','$AG'::jsonb,'test')" >/dev/null
as authenticated member@example.com "select public.ux_record('humansid01','pc','[{\"k\":\"view\",\"s\":\"home\",\"v\":1,\"t\":0}]'::jsonb,'human')" >/dev/null
check "名乗った記録はそのとおり（agent／test／human）" "agentsid01:agent,humansid01:human,testsid001:test" "$($PSQL -At -c "select string_agg(distinct sid||':'||actor, ',' order by sid||':'||actor) from public.ux_events where sid in ('agentsid01','testsid001','humansid01')")"
check "知らない名乗りは「分からない」" "unknown" "$(as authenticated member@example.com "select public.ux_record('bogussid01','pc','[{\"k\":\"view\",\"s\":\"home\"}]'::jsonb,'admin')" >/dev/null; $PSQL -At -c "select actor from public.ux_events where sid='bogussid01'")"
check "集計の既定は AI・テストを混ぜない（保存は人の 2 回だけ）" "2" "$(as authenticated admin@example.com "select x->>'n' from jsonb_array_elements(($S)->'topClicks') x where x->>'key'='#qadMode'")"
check "AI だけを見る（保存 5 回・1 ページ）" "5|1" "$(as authenticated admin@example.com "select (x->>'n')||'|'||(x->>'sessions') from jsonb_array_elements(public.ux_summary(now() - interval '1 day','quote-make:edit',array['agent'])->'topClicks') x where x->>'key'='#qadMode'")"
check "ぜんぶを見る（空の指定＝人 2＋AI 5＋テスト 5）" "12" "$(as authenticated admin@example.com "select x->>'n' from jsonb_array_elements(public.ux_summary(now() - interval '1 day','quote-make:edit','{}')->'topClicks') x where x->>'key'='#qadMode'")"
check "人だけ（印の無い記録を外す）は保存 0 回" "0" "$(as authenticated admin@example.com "select coalesce((select x->>'n' from jsonb_array_elements(public.ux_summary(now() - interval '1 day','quote-make:edit',array['human'])->'topClicks') x where x->>'key'='#qadMode'), '0')")"
check "だれの操作かの件数を返す（AI 6・テスト 6・人 1・分からない あり）" "6|6|1|1" "$(as authenticated admin@example.com "select (r->>'agent')||'|'||(r->>'test')||'|'||(r->>'human')||'|'||(r->>'unknown' is not null)::int from (select public.ux_summary(now() - interval '1 day','')->'actorCounts' r) q")"
check "集計に人の名前（メール）は入らない" "f" "$(as authenticated admin@example.com "select public.ux_summary(now() - interval '1 day','')::text like '%example.com%'")"
$PSQL -c "update public.ux_events set at = now() - interval '91 days' where sid='abcdefgh12'" >/dev/null
check "90 日より古い記録を消す" "7" "$($PSQL -At -c "select public.ux_purge()")"
check "掃除は画面から呼べない" "permission denied" "$(as authenticated admin@example.com "select public.ux_purge()" | err)"

echo "$PASS 項目 OK / $FAIL 件 NG"; [ "$FAIL" = 0 ]
