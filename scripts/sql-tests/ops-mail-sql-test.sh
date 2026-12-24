#!/usr/bin/env bash
# メール連携の表（docs/sql/ops-mail.sql）を、使い捨ての PostgreSQL に「Supabase の仕組みの簡易な再現」を作って流して確かめる。
#   使い方：PGHOST/PGPORT/PGUSER を設定した psql が使える状態で  bash scripts/sql-tests/ops-mail-sql-test.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
DB="opsmail_test_$$"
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
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $f$ select nullif(current_setting('request.jwt.claims', true),'')::jsonb $f$;
create table public.allowed_emails (email text primary key, role text);
create function public.is_team_member() returns boolean language sql security definer stable as
  $f$ select exists (select 1 from public.allowed_emails where email = lower(coalesce(auth.jwt() ->> 'email',''))) $f$;
create function public.get_my_role() returns text language sql security definer stable as
  $f$ select role from public.allowed_emails where email = lower(coalesce(auth.jwt() ->> 'email','')) $f$;
create function public.can_write_team_data() returns boolean language sql security definer stable as
  $f$ select coalesce((select role from public.allowed_emails where email = lower(coalesce(auth.jwt() ->> 'email',''))), '') in ('admin','member') $f$;
grant execute on function public.can_write_team_data() to anon, authenticated, service_role;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
create table storage.objects (id serial primary key, bucket_id text, name text, metadata jsonb, owner_id text default (auth.jwt() ->> 'sub'));
alter table storage.objects enable row level security;
grant usage on schema auth, public, storage to anon, authenticated, service_role;
grant select, insert, delete on storage.objects to authenticated;
grant usage, select on sequence storage.objects_id_seq to authenticated;
create function auth.uid() returns uuid language sql stable as $f$ select nullif(auth.jwt() ->> 'sub','')::uuid $f$;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant execute on function auth.jwt() to anon, authenticated, service_role;
grant execute on function public.is_team_member(), public.get_my_role() to anon, authenticated, service_role;
insert into public.allowed_emails values ('admin@example.com','admin'), ('member@example.com','member');
alter default privileges in schema public grant all on tables to anon, authenticated;
create publication supabase_realtime;
create table public.app_settings (key text primary key, value jsonb not null default '{}'::jsonb);
create table public.quote_presets (id uuid primary key, name text, ref text, status text, data jsonb);
create table public.ops_jobs (id uuid primary key, title text, status text, preset_id uuid, data jsonb);
revoke all on public.app_settings from anon, authenticated;
insert into public.app_settings values ('mail_brand', '{"company":"JCT"}');
SQL

for i in 1 2; do $PSQL -f "$ROOT/docs/sql/ops-mail.sql" >/dev/null; done
ok; echo "PASS SQL を 2 回流してもエラーなし（冪等）"

as() { $PSQL -At -c "set role $1; select set_config('request.jwt.claims', '{\"email\":\"$2\",\"role\":\"$1\"}', false); $3" 2>&1 | { o=$(cat); if printf '%s\n' "$o" | grep -q '^ERROR'; then printf '%s\n' "$o" | grep -m1 '^ERROR'; else printf '%s\n' "$o" | tail -1; fi; }; }
err() { sed -E 's/^ERROR:  (permission denied|new row violates row-level security policy|duplicate key value|ops_chat: [a-z ]+|new row for relation "ops_[a-z]+" violates check constraint).*/\1/'; }

# ① アドレス
check "メンバーはアドレスを発行できる（合言葉は 10 文字・作った人はサーバーが決める）" "OK" "$(as authenticated member@example.com "insert into ops_mailboxes(token,target,created_by) values ('xxxxxxxxxx','q:1','evil@x') returning case when token ~ '^[a-z0-9]{10}\$' and token<>'xxxxxxxxxx' and created_by='member@example.com' then 'OK' else 'NG' end;")"
check "同じ案件に 2 つ目は作れない" "duplicate key value" "$(as authenticated member@example.com "insert into ops_mailboxes(target) values ('q:1');" | err)"
check "チーム外は発行できない" "new row violates row-level security policy" "$(as authenticated stranger@example.com "insert into ops_mailboxes(target) values ('q:2');" | err)"
check "チーム外は読めない" "0" "$(as authenticated stranger@example.com "select count(*) from ops_mailboxes;")"
check "anon は読めない" "permission denied" "$(as anon x@x "select count(*) from ops_mailboxes;" | err)"
TOK=$(as authenticated member@example.com "select token from ops_mailboxes where target='q:1';")
check "止める・信頼するは直せる（小文字・重なりなし）、合言葉・案件は変えられない" "false|{@cust2.jp,a@cust.jp}|$TOK|q:1" "$(as authenticated admin@example.com "update ops_mailboxes set active=false, trusted=array['A@Cust.jp','a@cust.jp',' ','@cust2.jp'], token='zzzzzzzzzz', target='q:9' where target='q:1' returning active||'|'||trusted::text||'|'||token||'|'||target;")"

# ② チャット
check "メンバーは書き込める（書いた人はサーバーが決める）" "member@example.com|note" "$(as authenticated member@example.com "insert into ops_chat(target,kind,body,created_by) values ('q:1','note','お客様に電話しました','evil@x') returning created_by||'|'||kind;")"
check "画面からメールの行は作れない" "ops_chat: only notes can be written from the app" "$(as authenticated member@example.com "insert into ops_chat(target,kind,body) values ('q:1','mail','偽のメール');" | err)"
check "空の書き込みは不可" "ops_chat: note must be " "$(as authenticated member@example.com "insert into ops_chat(target,kind,body) values ('q:1','note','  ');" | err)"
check "画面からの書き込みに mail・mid は付けられない" "|" "$(as authenticated member@example.com "insert into ops_chat(target,kind,body,mail,mid) values ('q:1','note','x','{\"known\":true}','<m>') returning coalesce(mail::text,'')||'|'||coalesce(mid,'');")"
check "チーム外は書けない" "new row violates row-level security policy" "$(as authenticated stranger@example.com "insert into ops_chat(target,kind,body) values ('q:1','note','x');" | err)"
check "受け口（service_role）はメールを書ける" "yamada@cust.jp|mail" "$(as service_role '' "insert into ops_chat(target,kind,body,mail,mid,created_by) values ('q:1','mail','確定しました','{\"from\":\"yamada@cust.jp\"}','<m1>','yamada@cust.jp') returning created_by||'|'||kind;")"
check "受け口（service_role）は案件のアドレスとチームの名簿を読める" "1|2" "$(as service_role "" "select (select count(*) from ops_mailboxes)||'|'||(select count(*) from allowed_emails);")"
check "同じメール（Message-ID）は 2 件目を入れない" "duplicate key value" "$(as service_role '' "insert into ops_chat(target,kind,body,mid) values ('q:1','mail','x','<m1>');" | err)"
check "新しいメールは「添付を消した」印が無い" "f" "$(as service_role '' "select files_gone from ops_chat where mid='<m1>';")"
check "受け口（service_role）は「添付を消した」印だけ付けられる" "1" "$(as service_role '' "with u as (update ops_chat set files_gone=true where mid='<m1>' returning 1) select count(*) from u;")"
check "受け口（service_role）は本文を書き換えられない" "permission denied" "$(as service_role '' "update ops_chat set body='x';" | err)"
check "メンバーは「添付を消した」印を付けられない" "permission denied" "$(as authenticated member@example.com "update ops_chat set files_gone=false;" | err)"
check "受け口（service_role）は AI が読んだことを書ける" "1" "$(as service_role '' "with u as (update ops_chat set ai='{\"v\":1}' where mid='<m1>' returning 1) select count(*) from u;")"
check "メンバーは AI の欄を書き換えられない" "permission denied" "$(as authenticated member@example.com "update ops_chat set ai=null;" | err)"
check "直せない（追記だけ）" "permission denied" "$(as authenticated member@example.com "update ops_chat set body='y';" | err)"
check "メンバーは読める" "3" "$(as authenticated member@example.com "select count(*) from ops_chat;")"
check "チーム外は読めない" "0" "$(as authenticated stranger@example.com "select count(*) from ops_chat;")"
check "他人の書き込み・メールは消せない" "0" "$(as authenticated admin@example.com "with d as (delete from ops_chat returning 1) select count(*) from d;")"
check "自分の書き込みは消せる（メールは消えない）" "2" "$(as authenticated member@example.com "with d as (delete from ops_chat returning 1) select count(*) from d;")"
check "Realtime の配信に入っている" "1" "$($PSQL -At -c "select count(*) from pg_publication_tables where pubname='supabase_realtime' and tablename='ops_chat';")"

# ④ チャットからメールを送る
check "画面から送信（sent）の行は作れない" "ops_chat: only notes can be written from the app" "$(as authenticated member@example.com "insert into ops_chat(target,kind,body) values ('q:1','sent','偽の送信');" | err)"
check "送信の関数（service_role）は sent を書ける" "sent" "$(as service_role '' "insert into ops_chat(target,kind,body,mail,mid,created_by) values ('q:1','sent','送りました','{\"n\":2}','<s1>','member@example.com') returning kind;")"
check "送ったメールは本人でも消せない" "0" "$(as authenticated member@example.com "with d as (delete from ops_chat where kind='sent' returning 1) select count(*) from d;")"
check "kind は mail・note・sent だけ" "new row for relation \"ops_chat\" violates check constraint" "$(as service_role '' "insert into ops_chat(target,kind,body) values ('q:1','x','y');" | err)"
check "自分の送信用の名前を決められる（小文字にそろう）" "member@example.com|yamada|山田（JCT）" "$(as authenticated member@example.com "insert into ops_mail_senders(email,local,name) values ('Member@Example.com','Yamada','山田（JCT）') returning email||'|'||local||'|'||name;")"
check "同じ名前（local）は 2 人で使えない" "duplicate key value" "$(as authenticated admin@example.com "insert into ops_mail_senders(email,local,name) values ('admin@example.com','yamada','x');" | err)"
check "c- で始まる名前は使えない（案件のアドレスと重なる）" "ops_mail_senders: bad local" "$(as authenticated admin@example.com "insert into ops_mail_senders(email,local,name) values ('admin@example.com','c-abc','x');" | sed -E 's/^ERROR:  //')"
check "予約の名前（postmaster など）は使えない" "ops_mail_senders: bad local" "$(as authenticated admin@example.com "insert into ops_mail_senders(email,local,name) values ('admin@example.com','postmaster','x');" | sed -E 's/^ERROR:  //')"
check "表示名から見出しを壊す文字を除く" "A B" "$(as authenticated admin@example.com "insert into ops_mail_senders(email,local,name) values ('admin@example.com','boss','A\"<B>') returning name;")"
check "メンバーは他人の送信用の名前を作れない" "new row violates row-level security policy" "$(as authenticated member@example.com "insert into ops_mail_senders(email,local,name) values ('b@example.com','bbb','x');" | err)"
check "メンバーは他人の送信用の名前を直せない" "0" "$(as authenticated member@example.com "with u as (update ops_mail_senders set name='乗っ取り' where email='admin@example.com' returning 1) select count(*) from u;")"
check "管理者は他人の送信用の名前を直せる" "1" "$(as authenticated admin@example.com "with u as (update ops_mail_senders set name='山田 太郎' where email='member@example.com' returning 1) select count(*) from u;")"
check "チーム外は読めない" "0" "$(as authenticated stranger@example.com "select count(*) from ops_mail_senders;")"
check "送信の関数（service_role）は読める" "2" "$(as service_role '' "select count(*) from ops_mail_senders;")"
check "anon は読めない" "permission denied" "$(as anon x@x "select count(*) from ops_mail_senders;" | err)"

# ⑤ まとめ・変更履歴
check "受け口（service_role）はまとめを書ける" "1" "$(as service_role '' "with u as (update ops_mailboxes set summary='{\"v\":1}' where target=(select min(target) from ops_mailboxes) returning 1) select count(*) from u;")"
check "メンバーは変更履歴を書ける（書いた人は自分・時刻は今）" "member@example.com|ai" "$(as authenticated member@example.com "insert into ops_change_log(target,kind,item,v_from,v_to,created_by,created_at) values ('q:1','ai','📅 ETD','12/18','12/20','admin@example.com','2000-01-01') returning created_by||'|'||kind;")"
check "書いた時刻はサーバーが決める" "t" "$(as authenticated member@example.com "select created_at > now() - interval '1 minute' from ops_change_log limit 1;")"
check "kind は ai・undo・edit だけ" "violates check constraint" "$(as authenticated member@example.com "insert into ops_change_log(target,kind,item) values ('q:1','x','y');" | err | grep -o 'violates check constraint')"
check "変更履歴は直せない" "permission denied" "$(as authenticated member@example.com "update ops_change_log set v_to='x';" | err)"
check "変更履歴は消せない" "permission denied" "$(as authenticated admin@example.com "delete from ops_change_log;" | err)"
check "チーム外は変更履歴を書けない" "new row violates row-level security policy" "$(as authenticated stranger@example.com "insert into ops_change_log(target,kind,item) values ('q:1','edit','y');" | err)"
check "チーム外は変更履歴を読めない" "0" "$(as authenticated stranger@example.com "select count(*) from ops_change_log;")"
check "anon は変更履歴を読めない" "permission denied" "$(as anon x@x "select count(*) from ops_change_log;" | err)"

# ⑥ 急ぎのメールの「対応した」
MID=$(as service_role '' "insert into ops_chat(target,kind,body,mail) values ('q:9','mail','至急お願いします','{\"urg\":{\"w\":\"至急\"}}') returning id;" | head -1)
check "メンバーは［対応した］を押せる（押した人はサーバーが決める）" "member@example.com" "$(as authenticated member@example.com "select ops_chat_urgent_ack('$MID')->>'by';")"
check "押した記録が残る" "member@example.com" "$($PSQL -At -c "select urgent_ack->>'by' from ops_chat where id='$MID';")"
check "戻せる" "t" "$(as authenticated member@example.com "select ops_chat_urgent_ack('$MID', true) is null;")"
check "戻すと記録が消える" "t" "$($PSQL -At -c "select urgent_ack is null from ops_chat where id='$MID';")"
check "チーム外は押せない" "ops_chat_urgent_ack: not a team member" "$(as authenticated stranger@example.com "select ops_chat_urgent_ack('$MID');" | sed -E 's/^ERROR:  //')"
check "anon は押せない" "permission denied" "$(as anon x@x "select ops_chat_urgent_ack('$MID');" | err)"
check "画面からは urgent_ack を直接直せない" "permission denied" "$(as authenticated member@example.com "update ops_chat set urgent_ack='{}' where id='$MID';" | err)"

# ⑦ 新着メールの「読んだ」記録
check "メンバーは自分の読んだ記録を書ける" "1" "$(as authenticated member@example.com "insert into ops_mail_reads(email,target,seen_at) values ('member@example.com','q:9',now()) on conflict (email,target) do update set seen_at=excluded.seen_at returning 1;")"
check "同じ案件は 1 行（上書き）" "1" "$(as authenticated member@example.com "insert into ops_mail_reads(email,target,seen_at) values ('member@example.com','q:9',now()) on conflict (email,target) do update set seen_at=excluded.seen_at returning 1;")"
check "ほかの人の名前では書けない" "new row violates row-level security policy" "$(as authenticated member@example.com "insert into ops_mail_reads(email,target) values ('admin@example.com','q:9');" | err)"
$PSQL -c "insert into ops_mail_reads(email,target) values ('admin@example.com','q:9');" >/dev/null
check "見えるのは自分の行だけ" "1" "$(as authenticated member@example.com "select count(*) from ops_mail_reads;")"
check "ほかの人の行は直せない" "0" "$(as authenticated member@example.com "with u as (update ops_mail_reads set seen_at=now() where email='admin@example.com' returning 1) select count(*) from u;")"
check "消せない" "permission denied" "$(as authenticated member@example.com "delete from ops_mail_reads;" | err)"
check "チーム外は書けない" "new row violates row-level security policy" "$(as authenticated stranger@example.com "insert into ops_mail_reads(email,target) values ('stranger@example.com','q:9');" | err)"
check "anon は読めない" "permission denied" "$(as anon x@x "select count(*) from ops_mail_reads;" | err)"

# ⑧ 「対応した」の記録
HID=$(as service_role '' "insert into ops_chat(target,kind,body,mail) values ('q:8','mail','見積をお願いします','{}') returning id;" | head -1)
check "メンバーは［対応した］を押せる（だれ・どうやってはサーバーが決める）" "member@example.com|button" "$(as authenticated member@example.com "select (r->>'by')||'|'||(r->>'how') from (select ops_chat_handled('$HID') r) x;")"
check "急ぎの記録（urgent_ack）にもそろえる" "member@example.com|member@example.com" "$($PSQL -At -c "select (handled->>'by')||'|'||(urgent_ack->>'by') from ops_chat where id='$HID';")"
check "取り消せる（両方消える）" "t" "$(as authenticated member@example.com "select ops_chat_handled('$HID', true) is null;")$($PSQL -At -c "select '' from ops_chat where id='$HID' and (handled is not null or urgent_ack is not null);")"
check "チーム外は押せない" "ops_chat_handled: not a team member" "$(as authenticated stranger@example.com "select ops_chat_handled('$HID');" | sed -E 's/^ERROR:  //')"
check "anon は押せない" "permission denied" "$(as anon x@x "select ops_chat_handled('$HID');" | err)"
check "画面からは handled を直接直せない" "permission denied" "$(as authenticated member@example.com "update ops_chat set handled='{}' where id='$HID';" | err)"
check "受け口（service_role）は返信で記録できる" "1" "$(as service_role '' "with u as (update ops_chat set handled='{\"by\":\"tanaka@x.com\",\"how\":\"mail\"}' where id='$HID' and handled is null returning 1) select count(*) from u;")"

# ③ 添付の保存領域
check "保存領域 ops-mail は非公開・10MB" "false|10485760" "$($PSQL -At -c "select public||'|'||file_size_limit from storage.buckets where id='ops-mail';")"
$PSQL -c "insert into storage.objects(bucket_id,name) values ('ops-mail','q_1/a.pdf'), ('other','b.pdf');"
check "メンバーは ops-mail の添付を読める（ほかの保存領域は対象外）" "1" "$(as authenticated member@example.com "select count(*) from storage.objects;")"
check "チーム外は読めない" "0" "$(as authenticated stranger@example.com "select count(*) from storage.objects;")"

# ⑨ 送るメールの添付（out/ の下だけ置ける・置いた本人だけ消せる）
U1=11111111-1111-1111-1111-111111111111; U2=22222222-2222-2222-2222-222222222222
asu() { $PSQL -At -c "set role authenticated; select set_config('request.jwt.claims', '{\"email\":\"$1\",\"sub\":\"$2\",\"role\":\"authenticated\"}', false); $3" 2>&1 | { o=$(cat); if printf '%s\n' "$o" | grep -q '^ERROR'; then printf '%s\n' "$o" | grep -m1 '^ERROR'; else printf '%s\n' "$o" | tail -1; fi; }; }
check "メンバーは out/ に置ける" "1" "$(asu member@example.com $U1 "with i as (insert into storage.objects(bucket_id,name) values ('ops-mail','out/q_1/u1/1_a.pdf') returning 1) select count(*) from i;")"
check "受け取ったメールの添付の場所には置けない" "new row violates row-level security policy" "$(asu member@example.com $U1 "insert into storage.objects(bucket_id,name) values ('ops-mail','q_1/x.pdf');" | err)"
check "ほかの保存領域には置けない" "new row violates row-level security policy" "$(asu member@example.com $U1 "insert into storage.objects(bucket_id,name) values ('other','out/x.pdf');" | err)"
check "チーム外は置けない" "new row violates row-level security policy" "$(asu stranger@example.com $U2 "insert into storage.objects(bucket_id,name) values ('ops-mail','out/q_1/u9/1_a.pdf');" | err)"
check "ほかの人が置いたものは消せない" "0" "$(asu admin@example.com $U2 "with d as (delete from storage.objects where name='out/q_1/u1/1_a.pdf' returning 1) select count(*) from d;")"
check "受け取ったメールの添付は消せない" "0" "$(asu member@example.com $U1 "with d as (delete from storage.objects where name='q_1/a.pdf' returning 1) select count(*) from d;")"
check "置いた本人は消せる" "1" "$(asu member@example.com $U1 "with d as (delete from storage.objects where name='out/q_1/u1/1_a.pdf' returning 1) select count(*) from d;")"

# ⑩ 本人の会社アドレス（cc_addr）・チームの設定を関数が読める
check "本人の会社アドレスを決められる（小文字・空白を除く）" "yamada@jctyo.co.jp" "$(as authenticated member@example.com "update ops_mail_senders set cc_addr=' Yamada@JCTYO.co.jp ' where email='member@example.com' returning cc_addr;")"
check "空にすると無し（null）" "t" "$(as authenticated member@example.com "update ops_mail_senders set cc_addr='' where email='member@example.com' returning cc_addr is null;")"
check "形のおかしいアドレスは入れられない" "ops_mail_senders: bad cc_addr" "$(as authenticated member@example.com "update ops_mail_senders set cc_addr='yamada@' where email='member@example.com';" | sed -E 's/^ERROR:  //')"
check "改行を混ぜたアドレスは入れられない" "ops_mail_senders: bad cc_addr" "$(as authenticated member@example.com "update ops_mail_senders set cc_addr=E'a@x.jp\\nBcc: b@y.jp' where email='member@example.com';" | sed -E 's/^ERROR:  //')"
check "送信の関数（service_role）はチームの設定を読める" "1" "$(as service_role '' "select count(*) from app_settings where key='mail_brand';")"
check "送信の関数（service_role）はチームの設定を書けない" "permission denied" "$(as service_role '' "update app_settings set value='{}';" | err)"

# ⑪ 🔀 別の案件のメールかもしれない（番号の照らし合わせ・service_role だけ）
P1=aaaaaaaa-0000-4000-8000-000000000001; P2=aaaaaaaa-0000-4000-8000-000000000002; J1=bbbbbbbb-0000-4000-8000-000000000001
$PSQL -c "insert into quote_presets values ('$P1','上海 FCL','10-261022-008','受注','{\"fields\":{\"qf-core-ref\":\"EXP2611303-00\"}}'), ('$P2','釜山','99-261125-006','失注','{}'); insert into ops_jobs values ('$J1','GIQ263926 輸入','active','$P1','{\"coreId\":\"IMP2608139-00\"}');;" >/dev/null
as service_role '' "insert into ops_chat(target,kind,body,mail,created_by) values ('j:$J1:s1','mail','BK ONEY12345678 確定','{\"subject\":\"x\"}','a@b.jp');" >/dev/null
check "番号：見積番号・基幹 REF で見積が見つかる" "10-261022-008|q:$P1,EXP2611303-00|q:$P1" "$(as service_role '' "select string_agg(no||'|'||t, ',' order by no) from ops_mail_ref_hits(array['10-261022-008','exp2611303-00']);")"
check "番号：進行の件名・REF（元の見積も返す）" "GIQ263926|j:$J1|q:$P1,IMP2608139-00|j:$J1|q:$P1" "$(as service_role '' "select string_agg(no||'|'||t||'|'||coalesce(alt,''), ',' order by no) from ops_mail_ref_hits(array['GIQ263926','IMP2608139-00']);")"
check "番号：チャットの本文（便は案件にまとめる・元の見積も）" "ONEY12345678|j:$J1|q:$P1" "$(as service_role '' "select string_agg(no||'|'||t||'|'||coalesce(alt,''), ',') from ops_mail_ref_hits(array['ONEY12345678']);")"
check "番号：形の違う文字（%・短い）は使わない" "0" "$(as service_role '' "select count(*) from ops_mail_ref_hits(array['%','AB1','10-26%']);")"
check "番号：メンバーは直接呼べない" "permission denied" "$(as authenticated member@example.com "select * from ops_mail_ref_hits(array['GIQ263926']);" | err)"
check "移す：関数（service_role）は target・mail を書ける" "1" "$(as service_role '' "with u as (update ops_chat set target='q:$P2', mail=mail||'{\"moved\":{}}' where target='j:$J1:s1' returning 1) select count(*) from u;")"
check "移す：メンバーは target を直接書けない" "permission denied" "$(as authenticated member@example.com "update ops_chat set target='q:x';" | err)"

# ⑰ 📌 添付の書類の札（ops_mail_docs）
CID=$(as service_role '' "insert into ops_chat(target,kind,body,mail,created_by) values ('q:doc','mail','x','{\"files\":[{\"n\":\"inv.pdf\",\"p\":\"q_doc/1_inv.pdf\"}]}','a@b.jp') returning id;")
check "札：メンバーは付けられる（付けた人はサーバーが決める）" "member@example.com" "$(as authenticated member@example.com "insert into ops_mail_docs(chat_id,fidx,label,name,created_by) values ('$CID',0,'インボイス','inv.pdf','evil@x.jp') returning created_by;")"
check "札：同じ添付に 2 つ目は付けられない（1 つの添付に札は 1 つ）" "duplicate key value" "$(as authenticated member@example.com "insert into ops_mail_docs(chat_id,fidx,label) values ('$CID',0,'B/L');" | err)"
check "札：直せる（書類番号・メモ）・chat_id は変えられない" "INV-1|$CID" "$(as authenticated member@example.com "update ops_mail_docs set ref='INV-1', chat_id=gen_random_uuid() where fidx=0 returning ref||'|'||chat_id;")"
check "札：長すぎる札は入れられない" "violates check constraint" "$(as authenticated member@example.com "insert into ops_mail_docs(chat_id,fidx,label) values ('$CID',1,'あいうえおかきくけこさしすせそたちつてとな');" | sed -E 's/.*(violates check constraint).*/\1/')"
check "札：チーム外は読めない" "0" "$(as authenticated stranger@example.com "select count(*) from ops_mail_docs;")"
check "札：チーム外は付けられない" "new row violates row-level security policy" "$(as authenticated stranger@example.com "insert into ops_mail_docs(chat_id,fidx,label) values ('$CID',2,'B/L');" | err)"
check "札：関数（service_role）は読める・消せる" "1" "$(as service_role '' "with d as (delete from ops_mail_docs where removed_at is null and fidx=0 returning 1) select count(*) from d;")"
check "札：関数（service_role）は書き換えられない" "permission denied" "$(as service_role '' "insert into ops_mail_docs(chat_id,fidx,label) values ('$CID',3,'B/L');" | err)"
as authenticated member@example.com "insert into ops_mail_docs(chat_id,fidx,label) values ('$CID',0,'インボイス');" >/dev/null
check "移し替え：移した人と日時はサーバーが決める（画面の値は使わない）" "member@example.com|1" "$(as authenticated member@example.com "update ops_mail_docs set moved_at='2000-01-01', moved_by='evil@x.jp', moved_to='\\\\fs01\\a' where fidx=0 returning moved_by||'|'||(moved_at > now() - interval '1 minute')::int;")"
check "移し替え：ほかの人が直しても移した人は変わらない" "member@example.com" "$(as authenticated admin@example.com "update ops_mail_docs set moved_at=now(), note='x' where fidx=0 returning moved_by;")"
check "移し替え：まだに戻すと移した人も消える" "t" "$(as authenticated admin@example.com "update ops_mail_docs set moved_at=null where fidx=0 returning moved_by is null;")"
check "移し替え：画面から purged_at は入れられない" "t" "$(as authenticated admin@example.com "update ops_mail_docs set purged_at=now() where fidx=0 returning purged_at is null;")"
check "移し替え：関数（service_role）は purged_at を入れられる" "1" "$(as service_role '' "with u as (update ops_mail_docs set purged_at=now() where fidx=0 returning 1) select count(*) from u;")"
check "移し替え：関数（service_role）は移した人を書き換えられない" "permission denied" "$(as service_role '' "update ops_mail_docs set moved_by='x';" | err)"
check "札：メールが消えたら札も消える" "0" "$(as service_role '' "delete from ops_chat where id='$CID'; select count(*) from ops_mail_docs;")"

echo "ops-mail SQL：$PASS 件 OK / $FAIL 件 NG"
[ "$FAIL" = 0 ]
