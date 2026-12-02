#!/usr/bin/env bash
# 名寄せの AI の案（docs/sql/name-proposals.sql）を、使い捨ての PostgreSQL に
# 「Supabase の仕組みの簡易な再現」を作って実際に流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/name-proposals-sql-test.sh
#   ※ 本物の Supabase ではない。合言葉・権限・案の検査・重複・冪等の論理を確かめるもの。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
DB="name_prop_test_$$"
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
create table public.master_votes (field text, value text, voter_email text);
create table public.synonym_groups (field text, canonical text, aliases jsonb);
create table public.master_details (field text, value text, details jsonb);
create table public.quote_presets (id text, customer text, pol text, pod text, carrier text, data jsonb);
insert into public.master_votes values ('customer','日本郵船','admin@example.com'), ('sv','ONE','admin@example.com'), ('un','CBM','admin@example.com');
insert into public.synonym_groups values ('sv','ONE','["OCEAN NETWORK EXPRESS"]');
insert into public.master_details values ('customer','日本郵船','{"furigana":"にっぽんゆうせん","enName":"NYK LINE","memo":"秘密"}'), ('customer','空の詳細','{}');
insert into public.quote_presets values
  ('a','NYK','TOKYO, YOKOHAMA','HCM','ONE','{"_rowFormat":"v3-mixed-rows","rows":[{"_type":"data","cells":[false,"ocean","ONE LINE",false,"*O/F","1","40HC"]},{"_type":"remark","text":"x"}]}'),
  ('b','NYK','TOKYO','HAIPHONG',null,'{"_rowFormat":"v3-mixed-rows","rows":[{"_type":"data","cells":[false,"ocean","ONE LINE",false,"O/F"]}]}'),
  ('c',null,null,null,null,'{"rows":[["old","format"]]}');
create table public.drift_log (field text, alias text, canonical text, kind text, note text);
insert into public.drift_log values ('customer','A社','B社','dismiss',null), ('customer','C社','D社','dismiss','snooze:2099-01-01');
SQL

TOKEN='0123456789abcdef0123456789abcdef-test'
# 置き換えずに流す → 合言葉は使えない
$PSQL -f "$ROOT/docs/sql/name-proposals.sql" >/dev/null
as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\"}', false); $3" 2>&1 | tail -1; }
check "置き換え前は、読み取り口が何も返さない" "{}" "$(as anon '' "select public.name_merge_export('<長いランダム文字列>')")"
for i in 1 2; do sed "s/<長いランダム文字列>/$TOKEN/" "$ROOT/docs/sql/name-proposals.sql" | $PSQL >/dev/null; done
$PSQL -f "$ROOT/docs/sql/name-proposals.sql" >/dev/null   # 置き換え忘れで流し直しても合言葉は消えない
ok; echo "PASS SQL を何度流してもエラーなし（冪等）"

exp() { as anon '' "select public.name_merge_export('$TOKEN')$1"; }
check "合言葉が違うと空" "{}" "$(as anon '' "select public.name_merge_export('wrong-token-wrong-token-wrong-token')")"
check "置き換え忘れで流し直しても合言葉は生きている" "1" "$(exp " -> 'masters' ->> 'dummy' is null and jsonb_array_length(public.name_merge_export('$TOKEN') -> 'masters') > 0" | sed 's/t/1/')"
check "マスターは対象の種別だけ（単位は出さない）" "2" "$(exp " -> 'masters'" | python3 -c 'import json,sys;print(len(json.load(sys.stdin)))')"
check "別名グループが出る" "OCEAN NETWORK EXPRESS" "$(exp " -> 'groups' -> 0 -> 'aliases' ->> 0")"
check "詳細はふりがな・英語名だけ（メモは出さない）" "NYK LINE|False" "$(exp " -> 'details'" | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d[0]["enName"]+"|"+str("memo" in json.dumps(d,ensure_ascii=False) or "秘密" in json.dumps(d,ensure_ascii=False)))')"
check "空の詳細は出さない" "1" "$(exp " -> 'details'" | python3 -c 'import json,sys;print(len(json.load(sys.stdin)))')"
USED="$(exp " -> 'used'")"
cnt() { echo "$USED" | python3 -c "import json,sys;u=json.load(sys.stdin);print(next((x['count'] for x in u if x['field']=='$1' and x['value']=='$2'),0))"; }
check "使われているお客様の件数" "2" "$(cnt customer NYK)"
check "港は積み地・揚げ地をカンマで分けて数える" "2" "$(cnt port TOKYO)"
check "港（YOKOHAMA）" "1" "$(cnt port YOKOHAMA)"
check "キャリアの列はサブコンとして数える" "1" "$(cnt sv ONE)"
check "明細のサブコン" "2" "$(cnt sv 'ONE LINE')"
check "明細の品名（先頭の * は外す）" "2" "$(cnt nm 'O/F')"
check "別物と決めた組は渡す（保留は渡さない）" "1" "$(exp " -> 'dismissed'" | python3 -c 'import json,sys;print(len(json.load(sys.stdin)))')"

prop() { as anon '' "select public.name_merge_propose('$1', '$2'::jsonb)"; }
check "合言葉が違うと書けない" "0" "$(prop wrong-token-wrong-token-wrong-token '[{"field":"customer","canonical":"日本郵船","aliases":["NYK"]}]')"
check "案を書ける" "1" "$(prop "$TOKEN" '[{"field":"customer","canonical":"日本郵船","aliases":["NYK","nyk"],"reason":"英語の略称","confidence":"high"}]')"
check "大文字小文字だけ違う別名は 1 つにまとめる" "1" "$(as postgres '' "select jsonb_array_length(aliases) from public.name_merge_proposals where canonical='日本郵船'")"
check "同じ案（並び・大文字小文字違い）は重ねない" "0" "$(prop "$TOKEN" '[{"field":"customer","canonical":"NYK","aliases":["日本郵船"]}]')"
check "種別が違うと書けない" "0" "$(prop "$TOKEN" '[{"field":"un","canonical":"CBM","aliases":["M3"]}]')"
check "別名が空・自分自身だけなら書けない" "0" "$(prop "$TOKEN" '[{"field":"sv","canonical":"ONE","aliases":["one"]}]')"
check "メールアドレス入りは書けない" "0" "$(prop "$TOKEN" '[{"field":"sv","canonical":"A","aliases":["B"],"reason":"x@example.com より"}]')"
check "URL 入りは書けない" "0" "$(prop "$TOKEN" '[{"field":"sv","canonical":"A","aliases":["B"],"reason":"https://example.com"}]')"
check "自信の値が不正なら書けない" "0" "$(prop "$TOKEN" '[{"field":"sv","canonical":"A","aliases":["B"],"confidence":"sure"}]')"
check "別名が 11 個以上なら書けない" "0" "$(prop "$TOKEN" '[{"field":"sv","canonical":"A","aliases":["1","2","3","4","5","6","7","8","9","10","11"]}]')"
check "配列でない入力は 0 件" "0" "$(prop "$TOKEN" '{"field":"sv"}')"
check "1 回の上限は 50 件" "50" "$(prop "$TOKEN" "$(python3 -c 'import json;print(json.dumps([{"field":"nm","canonical":"品%d"%i,"aliases":["ひん%d"%i]} for i in range(60)],ensure_ascii=False))')")"

check "メンバーは案の表を読める" "51" "$(as authenticated member@example.com "select count(*) from public.name_merge_proposals")"
check "チーム外の人は読めない" "0" "$(as authenticated mallory@example.com "select count(*) from public.name_merge_proposals")"
check "画面から直接は書けない" "permission denied" "$(as authenticated admin@example.com "insert into public.name_merge_proposals (field,canonical,aliases,key) values ('sv','x','[\"y\"]','k')" | sed -E 's/^ERROR:  (permission denied).*/\1/')"
check "合言葉の表は誰も読めない" "permission denied" "$(as authenticated admin@example.com "select token from public.name_export_keys" | sed -E 's/^ERROR:  (permission denied).*/\1/')"
ID="$(as postgres '' "select id from public.name_merge_proposals where canonical='日本郵船'")"
check "メンバーは採用できない" "f" "$(as authenticated member@example.com "select public.name_merge_decide($ID,'accepted')")"
check "管理者は採用できる" "t" "$(as authenticated admin@example.com "select public.name_merge_decide($ID,'accepted')")"
check "採用した人と日時が残る" "admin@example.com" "$(as postgres '' "select decided_by from public.name_merge_proposals where id=$ID and decided_at is not null")"
check "決めた案はもう一度決められない" "f" "$(as authenticated admin@example.com "select public.name_merge_decide($ID,'rejected')")"
check "状態の値が不正なら変えられない" "f" "$(as authenticated admin@example.com "select public.name_merge_decide($ID+1,'maybe')")"
check "これまでの案が読み取り口に出る" "accepted" "$(exp " -> 'proposals'" | python3 -c 'import json,sys;print(next(x["status"] for x in json.load(sys.stdin) if x["canonical"]=="日本郵船"))')"
check "却下・採用済みの案は書き直しても復活しない" "0" "$(prop "$TOKEN" '[{"field":"customer","canonical":"日本郵船","aliases":["NYK"]}]')"

echo "PASS $PASS / FAIL $FAIL"
[ "$FAIL" -eq 0 ]
