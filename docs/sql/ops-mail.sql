-- ✉️ 進行管理：案件ごとのメールアドレスと「💬 案件のチャット」（メール連携・第 1 段）
-- 実行方法: Supabase ダッシュボード → SQL Editor に貼り付けて Run（何度実行しても同じ結果になる）
-- 前提: is_team_member()（チームメンバー判定・allowed_emails を見る）が作成済みであること
--
-- しくみ（docs/メール連携-案件チャット.md）
--   ① ops_mailboxes：案件（target＝'q:<見積の案件 id>'／'j:<進行 id>'）ごとに 1 つ、推測されにくい合言葉（token）を発行する。
--      アドレスは c-<token>@<受け取り用ドメイン>。どの案件のアドレスかは、この表で引く。
--   ② ops_chat：案件のチャット。メール（kind='mail'）は受け取り口の Edge Function（ops-mail-in・service_role）だけが書く。
--      チームのメンバーは書き込み（kind='note'）だけできる。直せない（追記だけ）。消せるのは自分の書き込みだけ。
--   ⑤ まとめ（ops_mailboxes.summary）と変更履歴（ops_change_log）：2026-12 追加。
--   ⑦ 新着メールの読んだ記録（ops_mail_reads）：2026-12 追加。
--   ⑧ 「対応した」の記録（ops_chat.handled）：2026-12 追加。⑥ のあとに実行する。
--   ⑨ チャットから送るメールの添付（保存領域の out/ に置く・消す許可）：2026-12 追加。③ のあとに実行する。
--   ⑩ 送ったメールを受け取った人が不審に思わないように（本人の会社アドレス cc_addr・チームの設定 mail_brand を関数が読む）：2026-12 追加。④ のあとに実行する。
--   ⑫ 届いたメールアドレスの管理（チーム全体の信頼・無視の表 ops_mail_addr_rules と、アドレスを数える ops_mail_addr_stats）：2026-12 追加。② のあとに実行する。
--   ⑬ 案件ごとの差出人の役（ops_mailboxes.roles）：2026-12 追加。① のあとに実行する。
--   ⑭ 差出人のラベル（チームで共有する自由な札・ops_mail_labels）：2026-12 追加。いつ実行してもよい。
--   ⑮ 書きかけのメール（下書き・人ごと・案件ごとに 1 通・ops_mail_drafts）：2026-12 追加。いつ実行してもよい。
--   ⑯ Outlook で返信中（ほかのメンバーに知らせる札・ops_mail_replying）：2026-12 追加。いつ実行してもよい。
--   ⑰ 添付の書類の札（後から探す・版で並べる・札を付けた書類は 7 日で消さない・移し替えた／まだ・ops_mail_docs）：2026-12 追加。② のあとに実行する。
--   ③ 保存領域 ops-mail（非公開）：メールの添付ファイル。Edge Function だけが置き、チームのメンバーが読む。

create extension if not exists pgcrypto;

-- ---------- ① 案件ごとのアドレス ----------
create table if not exists public.ops_mailboxes (
  token       text        primary key check (token ~ '^[a-z0-9]{10}$'),
  target      text        not null unique check (length(target) between 3 and 200),
  active      boolean     not null default true,
  trusted     text[]      not null default '{}',     -- 「この差出人を信頼する」にしたアドレス（小文字）
  created_by  text,
  created_at  timestamptz not null default now()
);

-- 合言葉と作った人・日時はサーバーが決める（画面からは選べない）
create or replace function public.ops_mailboxes_touch() returns trigger language plpgsql as $$
declare t text;
begin
  if tg_op = 'INSERT' then
    loop
      t := lower(substr(regexp_replace(encode(gen_random_bytes(16), 'base64'), '[^A-Za-z0-9]', '', 'g'), 1, 10));
      exit when length(t) = 10 and not exists (select 1 from public.ops_mailboxes where token = t);
    end loop;
    new.token := t;
    new.created_by := auth.jwt() ->> 'email';
    new.created_at := now();
  else
    new.token := old.token; new.target := old.target; new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  new.trusted := coalesce((select array_agg(distinct lower(btrim(x))) from unnest(new.trusted) x where btrim(x) <> ''), '{}');
  if cardinality(new.trusted) > 200 then raise exception 'trusted: too many'; end if;
  return new;
end $$;
drop trigger if exists trg_ops_mailboxes_touch on public.ops_mailboxes;
create trigger trg_ops_mailboxes_touch before insert or update on public.ops_mailboxes
  for each row execute function public.ops_mailboxes_touch();

alter table public.ops_mailboxes enable row level security;
revoke all on public.ops_mailboxes from anon;
grant select, insert, update on public.ops_mailboxes to authenticated;
drop policy if exists "omb select" on public.ops_mailboxes;
create policy "omb select" on public.ops_mailboxes for select to authenticated using (public.is_team_member());
drop policy if exists "omb insert" on public.ops_mailboxes;
create policy "omb insert" on public.ops_mailboxes for insert to authenticated with check (public.is_team_member());
drop policy if exists "omb update" on public.ops_mailboxes;
create policy "omb update" on public.ops_mailboxes for update to authenticated using (public.is_team_member()) with check (public.is_team_member());

-- ---------- ② 案件のチャット ----------
create table if not exists public.ops_chat (
  id          uuid        primary key default gen_random_uuid(),
  target      text        not null check (length(target) between 3 and 200),
  kind        text        not null check (kind in ('mail', 'note', 'sent')),   -- sent＝チャットから送ったメール（2026-12）
  body        text        not null default '' check (length(body) <= 20000),
  mail        jsonb,       -- メールのとき：{from, name, to[], cc[], subject, date, quoted, files[{n,s,t,p}], known, trunc}
  mid         text        check (mid is null or length(mid) <= 300),   -- メールの Message-ID（同じメールは 1 件だけ）
  created_by  text,
  created_at  timestamptz not null default now()
);
-- 保存期間（7 日）を過ぎて、添付ファイルを保存領域から消したメール（名前・大きさの記録は残す）
alter table public.ops_chat add column if not exists files_gone boolean not null default false;
-- 🤖 第 2 段：AI がメールから読んだこと（受け口 ops-mail-in が書く。作業カードへ入れるのは画面）
alter table public.ops_chat add column if not exists ai jsonb;
-- 🔒 案件ごとに「AI に読ませない」（2026-12）。true のアドレスに届いたメールは、受け口が AI に渡さない
alter table public.ops_mailboxes add column if not exists ai_off boolean not null default false;
create index if not exists idx_ops_chat_target on public.ops_chat (target, created_at);
create unique index if not exists uq_ops_chat_mid on public.ops_chat (target, mid) where mid is not null;

-- 画面（authenticated）からの書き込みは「書き込み（note）」だけ。書いた人と日時はサーバーが決める
create or replace function public.ops_chat_touch() returns trigger language plpgsql as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    if new.kind <> 'note' then raise exception 'ops_chat: only notes can be written from the app'; end if;
    if length(btrim(new.body)) = 0 or length(new.body) > 2000 then raise exception 'ops_chat: note must be 1-2000 chars'; end if;
    new.mail := null; new.mid := null;
    new.created_by := auth.jwt() ->> 'email';
    new.created_at := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_ops_chat_touch on public.ops_chat;
create trigger trg_ops_chat_touch before insert on public.ops_chat
  for each row execute function public.ops_chat_touch();

alter table public.ops_chat enable row level security;
revoke all on public.ops_chat from anon;
revoke update on public.ops_chat from authenticated;     -- 直さない（追記だけ）
grant select, insert, delete on public.ops_chat to authenticated;
drop policy if exists "ocv select" on public.ops_chat;
create policy "ocv select" on public.ops_chat for select to authenticated using (public.is_team_member());
drop policy if exists "ocv insert" on public.ops_chat;
create policy "ocv insert" on public.ops_chat for insert to authenticated with check (public.is_team_member() and kind = 'note');
drop policy if exists "ocv delete" on public.ops_chat;
create policy "ocv delete" on public.ops_chat for delete to authenticated
  using (public.is_team_member() and kind = 'note' and created_by = (auth.jwt() ->> 'email'));

-- 新しいメール・書き込みを、開いている画面へすぐ届ける（Realtime）
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ops_chat') then
    alter publication supabase_realtime add table public.ops_chat;
  end if;
end $$;

-- 受け口の Edge Function（service_role）が読み書きできるように（このプロジェクトは service_role への既定の権限が外れているため、明示する）
grant select, update on public.ops_mailboxes to service_role;
grant select, insert, delete on public.ops_chat to service_role;
grant update (files_gone) on public.ops_chat to service_role;   -- 古い添付を消したしるしだけ
grant update (ai) on public.ops_chat to service_role;           -- AI が読んだことだけ
-- AI に案件のまだ済んでいない作業の名前を見せるため、案件（見積・進行）を読むだけ
do $$
begin
  if to_regclass('public.quote_presets') is not null then execute 'grant select on public.quote_presets to service_role'; end if;
  if to_regclass('public.ops_jobs') is not null then execute 'grant select on public.ops_jobs to service_role'; end if;
end $$;
grant select on public.allowed_emails to service_role;

-- ---------- ④ チャットからメールを送る（2026-12） ----------
-- 送るのは Edge Function ops-mail-send（service_role）だけ。送ったメールは ops_chat に kind='sent' で残す（直せない・消せない）
alter table public.ops_chat drop constraint if exists ops_chat_kind_check;
alter table public.ops_chat add constraint ops_chat_kind_check check (kind in ('mail', 'note', 'sent'));
-- メンバーごとの「送信用の名前」：送信元は "name" <local@受け取り用ドメイン>
create table if not exists public.ops_mail_senders (
  email       text        primary key,           -- ログインのメール（小文字）
  local       text        not null unique,       -- アドレスの @ の前（例 yamada）
  name        text        not null,              -- 相手に見える名前（例 山田（JCT））
  updated_by  text,
  updated_at  timestamptz not null default now()
);
create or replace function public.ops_mail_senders_touch() returns trigger language plpgsql as $$
begin
  new.email := lower(btrim(new.email));
  new.local := lower(btrim(new.local));
  new.name := btrim(regexp_replace(new.name, '[\r\n"<>\\]+', ' ', 'g'));
  if new.local !~ '^[a-z0-9][a-z0-9._-]{1,30}$' or new.local ~ '^c-' or new.local ~ '[._-]$' or new.local ~ '\.\.'
     or new.local in ('postmaster','abuse','admin','root','noreply','no-reply','mailer-daemon','info','support','hostmaster','webmaster','security') then
    raise exception 'ops_mail_senders: bad local';
  end if;
  if length(new.name) not between 1 and 60 then raise exception 'ops_mail_senders: bad name'; end if;
  new.updated_by := lower(coalesce(auth.jwt() ->> 'email', ''));
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_ops_mail_senders_touch on public.ops_mail_senders;
create trigger trg_ops_mail_senders_touch before insert or update on public.ops_mail_senders
  for each row execute function public.ops_mail_senders_touch();
alter table public.ops_mail_senders enable row level security;
revoke all on public.ops_mail_senders from anon;
grant select, insert, update, delete on public.ops_mail_senders to authenticated;
-- 読むのはチーム全員。決める・直す・消すのは本人か管理者
drop policy if exists "oms select" on public.ops_mail_senders;
create policy "oms select" on public.ops_mail_senders for select to authenticated using (public.is_team_member());
drop policy if exists "oms insert" on public.ops_mail_senders;
create policy "oms insert" on public.ops_mail_senders for insert to authenticated with check (public.is_team_member()
  and (lower(email) = lower(auth.jwt() ->> 'email') or coalesce(public.get_my_role(), 'member') = 'admin'));
drop policy if exists "oms update" on public.ops_mail_senders;
create policy "oms update" on public.ops_mail_senders for update to authenticated
  using (public.is_team_member() and (email = lower(auth.jwt() ->> 'email') or coalesce(public.get_my_role(), 'member') = 'admin'))
  with check (public.is_team_member() and (lower(email) = lower(auth.jwt() ->> 'email') or coalesce(public.get_my_role(), 'member') = 'admin'));
drop policy if exists "oms delete" on public.ops_mail_senders;
create policy "oms delete" on public.ops_mail_senders for delete to authenticated
  using (public.is_team_member() and (email = lower(auth.jwt() ->> 'email') or coalesce(public.get_my_role(), 'member') = 'admin'));
grant select on public.ops_mail_senders to service_role;

-- ---------- ⑤ 📝 まとめ（サマリー）と 🕘 変更履歴（2026-12） ----------
-- まとめ：案件のメールのやりとり全体を AI が短くまとめたもの。受け口の Edge Function（ops-mail-in）が、メールが届くたびに書き直す
--   ＝ {v, at, done[], wait[], next[], n(使ったメールの数), by('auto'|メール)}。見積の段階は［まとめを作る］を押したときだけ
alter table public.ops_mailboxes add column if not exists summary jsonb;
-- 変更履歴：作業カード（締め切り・作業）が、いつ・だれ（AI／人）に・何から何へ変えられたか。追記だけ（直さない・消さない）
create table if not exists public.ops_change_log (
  id          uuid        primary key default gen_random_uuid(),
  target      text        not null check (length(target) between 3 and 200),
  kind        text        not null check (kind in ('ai', 'undo', 'edit')),   -- ai＝AI がメールから／undo＝元に戻した／edit＝人が直した
  item        text        not null check (length(item) between 1 and 80),     -- 例「📅 出港予定日」「☑ ブッキング」
  v_from      text        not null default '' check (length(v_from) <= 120),
  v_to        text        not null default '' check (length(v_to) <= 120),
  chat_id     uuid,        -- 根拠のメール（ops_chat の id・AI のとき）
  q           text        not null default '' check (length(q) <= 200),       -- 根拠の文
  src         text        not null default '' check (length(src) <= 80),      -- 差出人の名前
  created_by  text,
  created_at  timestamptz not null default now()
);
create index if not exists idx_ops_change_log_target on public.ops_change_log (target, created_at);
create or replace function public.ops_change_log_touch() returns trigger language plpgsql as $$
begin
  new.created_by := lower(coalesce(auth.jwt() ->> 'email', ''));
  new.created_at := now();
  return new;
end $$;
drop trigger if exists trg_ops_change_log_touch on public.ops_change_log;
create trigger trg_ops_change_log_touch before insert on public.ops_change_log
  for each row execute function public.ops_change_log_touch();
alter table public.ops_change_log enable row level security;
revoke all on public.ops_change_log from anon;
revoke update, delete, truncate on public.ops_change_log from authenticated;   -- 追記だけ（直さない・消さない）
grant select, insert on public.ops_change_log to authenticated;
drop policy if exists "ocl select" on public.ops_change_log;
create policy "ocl select" on public.ops_change_log for select to authenticated using (public.is_team_member());
drop policy if exists "ocl insert" on public.ops_change_log;
create policy "ocl insert" on public.ops_change_log for insert to authenticated with check (public.is_team_member());

-- ---------- ⑥ 急ぎのメールの「対応した」（2026-12） ----------
-- 急ぎの印（受け口が mail.urg／ai.urg に書く）を見たメンバーが［対応した］を押すと、urgent_ack に {by, at} を残す（戻すと null）。
-- ops_chat は画面から直せない表なので、この列だけを直す関数を通す（だれが押したかはサーバーが決める）
alter table public.ops_chat add column if not exists urgent_ack jsonb;
create or replace function public.ops_chat_urgent_ack(p_id uuid, p_undo boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_team_member() then raise exception 'ops_chat_urgent_ack: not a team member' using errcode = '42501'; end if;
  v := case when p_undo then null else jsonb_build_object('by', lower(coalesce(auth.jwt() ->> 'email', '')), 'at', now()) end;
  update public.ops_chat set urgent_ack = v where id = p_id and kind = 'mail';
  return v;
end $$;
revoke all on function public.ops_chat_urgent_ack(uuid, boolean) from public, anon;
grant execute on function public.ops_chat_urgent_ack(uuid, boolean) to authenticated;

-- ---------- ⑦ 新着メールの「読んだ」記録（人ごと・2026-12） ----------
-- 案件のチャットを開いた時刻を、メンバーごと・案件ごとに 1 行で残す。これより新しいメールが「新着」。
-- パソコンとスマホのどちらで読んでも既読になる。見られる・書けるのは自分の行だけ
create table if not exists public.ops_mail_reads (
  email   text not null,
  target  text not null check (char_length(target) between 3 and 200),
  seen_at timestamptz not null default now(),
  primary key (email, target)
);
alter table public.ops_mail_reads enable row level security;
drop policy if exists "omr select" on public.ops_mail_reads;
create policy "omr select" on public.ops_mail_reads for select to authenticated
  using (public.is_team_member() and email = lower(auth.jwt() ->> 'email'));
drop policy if exists "omr insert" on public.ops_mail_reads;
create policy "omr insert" on public.ops_mail_reads for insert to authenticated
  with check (public.is_team_member() and email = lower(auth.jwt() ->> 'email'));
drop policy if exists "omr update" on public.ops_mail_reads;
create policy "omr update" on public.ops_mail_reads for update to authenticated
  using (public.is_team_member() and email = lower(auth.jwt() ->> 'email'))
  with check (public.is_team_member() and email = lower(auth.jwt() ->> 'email'));
revoke all on public.ops_mail_reads from anon, authenticated;
grant select, insert, update on public.ops_mail_reads to authenticated;

-- ---------- ⑧ 「対応した」の記録（だれが・いつ・どうやって・2026-12） ----------
-- handled＝{by, at, how}。how＝'reply'（チャットから返信）／'mail'（自分のメールソフトから案件のアドレスを CC に入れて返信）／'button'（［✓ 対応した］）。
-- 返信の 2 つは関数（ops-mail-send・ops-mail-in）が書く。ボタンはこの関数を通す（だれが押したかはサーバーが決める）。
-- 急ぎの［対応した］（urgent_ack）も同じ値にそろえる＝急ぎの一覧からも外れる
alter table public.ops_chat add column if not exists handled jsonb;
create or replace function public.ops_chat_handled(p_id uuid, p_undo boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_team_member() then raise exception 'ops_chat_handled: not a team member' using errcode = '42501'; end if;
  v := case when p_undo then null else jsonb_build_object('by', lower(coalesce(auth.jwt() ->> 'email', '')), 'at', now(), 'how', 'button') end;
  update public.ops_chat set handled = v, urgent_ack = v where id = p_id and kind = 'mail';
  return v;
end $$;
revoke all on function public.ops_chat_handled(uuid, boolean) from public, anon;
grant execute on function public.ops_chat_handled(uuid, boolean) to authenticated;
grant update (handled, urgent_ack) on public.ops_chat to service_role;   -- 返信したことの記録だけ（ops-mail-send・ops-mail-in）

-- ---------- ③ 添付ファイルの保存領域（非公開・1 つ 10MB まで・7 日で消す） ----------
-- 消すのは Edge Function ops-mail-in（Storage の API で消す。このプロジェクトは SQL から storage.objects を消せないため、pg_cron は使わない）
insert into storage.buckets (id, name, public, file_size_limit)
  values ('ops-mail', 'ops-mail', false, 10485760)
  on conflict (id) do nothing;
-- 置くのは Edge Function（service_role）だけ。チームのメンバーは読むだけ
drop policy if exists "omail obj select" on storage.objects;
create policy "omail obj select" on storage.objects for select to authenticated
  using (bucket_id = 'ops-mail' and public.is_team_member());

-- ---------- ⑨ チャットから送るメールの添付（2026-12） ----------
-- メンバーは、送るメールに付けるファイルを out/ の下にだけ置ける（受け取ったメールの添付の場所には置けない）。
-- 外したファイルは、置いた本人だけが消せる。送ったあとは、ほかの添付と同じく 7 日で ops-mail-in が消す
drop policy if exists "omail obj out insert" on storage.objects;
create policy "omail obj out insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'ops-mail' and name like 'out/%' and public.is_team_member());
drop policy if exists "omail obj out delete" on storage.objects;
create policy "omail obj out delete" on storage.objects for delete to authenticated
  using (bucket_id = 'ops-mail' and name like 'out/%' and owner_id = (auth.uid())::text and public.is_team_member());

-- ---------- ⑩ 送ったメールを受け取った人が不審に思わないように（2026-12） ----------
-- ・メンバーごとに「本人の会社のアドレス」（例 yamada@jctyo.co.jp）を持つ＝送るメールの CC に入れ、署名に書く
-- ・チームの設定 app_settings の key='mail_brand'＝{company:会社名, sig:署名と案内文を付けるか, footer:ひな形, cc:本人の会社アドレスを CC に入れるか}
--   （書けるのは管理者だけ＝docs/sql/app-settings.sql の決まり）を、送信の関数（service_role）が読めるようにする
alter table public.ops_mail_senders add column if not exists cc_addr text;
create or replace function public.ops_mail_senders_cc() returns trigger language plpgsql as $$
begin
  new.cc_addr := nullif(lower(btrim(coalesce(new.cc_addr, ''))), '');
  if new.cc_addr is not null and (length(new.cc_addr) > 254 or new.cc_addr !~ '^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$' or new.cc_addr ~ '\.\.') then
    raise exception 'ops_mail_senders: bad cc_addr';
  end if;
  return new;
end $$;
drop trigger if exists trg_ops_mail_senders_cc on public.ops_mail_senders;
create trigger trg_ops_mail_senders_cc before insert or update on public.ops_mail_senders
  for each row execute function public.ops_mail_senders_cc();
do $$ begin
  if to_regclass('public.app_settings') is not null then grant select on public.app_settings to service_role; end if;
end $$;

-- ---------- ⑪ 別の案件のメールかもしれない（🔀・2026-12） ----------
-- 社外の人が、前の案件のメールに返信する形で別の話（新しい依頼・別の船積み）を送ってくることがある。
-- 受け口（ops-mail-in）が本文・件名の番号（見積番号・REF・B/L など）を、ほかの案件の番号・ほかの案件のチャットと照らし合わせる。
-- ・ops_mail_ref_hits：番号が見つかった案件を返す（中身は返さない・service_role だけ）
-- ・［○○へ移す］［この案件で合っている］は画面から ops-mail-in（ログイン中のチームのメンバーだけ）へ頼み、関数が target・mail を書き直す
create or replace function public.ops_mail_ref_hits(p_tokens text[]) returns table(no text, t text, alt text)
language plpgsql stable security definer set search_path = public as $$
begin
  return query
  with tk as (
    select distinct upper(x) as x from unnest(coalesce(p_tokens, '{}'::text[])) as x
    where upper(x) ~ '^[A-Z0-9][A-Z0-9/-]{4,24}$' limit 8
  ), hits as (
    select tk.x as no, 'q:' || q.id::text as t, null::text as alt
      from tk join public.quote_presets q
        on upper(coalesce(q.ref, '') || ' ' || coalesce(q.data -> 'fields' ->> 'qf-core-ref', '') || ' ' || coalesce(q.name, '')) like '%' || tk.x || '%'
    union
    select tk.x, 'j:' || j.id::text, case when j.preset_id is not null then 'q:' || j.preset_id::text end
      from tk join public.ops_jobs j
        on upper(coalesce(j.title, '') || ' ' || coalesce(j.data ->> 'coreId', '')) like '%' || tk.x || '%'
    union
    select tk.x, split_part(c.target, ':', 1) || ':' || split_part(c.target, ':', 2), null::text
      from tk join public.ops_chat c
        on c.kind in ('mail', 'sent') and c.created_at > now() - interval '365 days'
       and (upper(coalesce(c.mail ->> 'subject', '')) like '%' || tk.x || '%' or upper(coalesce(c.body, '')) like '%' || tk.x || '%')
  )
  select h.no, h.t, coalesce(h.alt, (select 'q:' || j2.preset_id::text from public.ops_jobs j2
           where h.t like 'j:%' and j2.id::text = split_part(h.t, ':', 2) and j2.preset_id is not null limit 1))
    from hits h limit 60;
end $$;
revoke all on function public.ops_mail_ref_hits(text[]) from public, anon, authenticated;
grant execute on function public.ops_mail_ref_hits(text[]) to service_role;
grant update (target, mail) on public.ops_chat to service_role;   -- 🔀 別の案件へ移す・この案件で合っている（ops-mail-in だけ）

-- ---------- ⑫ 届いたメールアドレスの管理（マスター管理の「✉ メールアドレス」・2026-12） ----------
-- ・ops_mail_addr_rules：チーム全体の決まり。addr はアドレス（小文字）か '@ドメイン'
--     kind='trust'  … 信頼（どの案件に届いても「知っている人」。関数 ops-mail-in も読む）
--     kind='ignore' … 無視（「未登録」の一覧から外すだけ。メールはこれまでどおり届く）
--   読む・足す・外すのはチームのメンバー（見るだけの人は書けない）
create table if not exists public.ops_mail_addr_rules (
  addr        text        primary key check (addr = lower(addr) and char_length(addr) between 3 and 254 and addr like '%@%'),
  kind        text        not null check (kind in ('trust', 'ignore')),
  note        text        check (note is null or char_length(note) <= 200),
  created_by  text        default (auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now()
);
alter table public.ops_mail_addr_rules enable row level security;
drop policy if exists "omar select" on public.ops_mail_addr_rules;
create policy "omar select" on public.ops_mail_addr_rules for select to authenticated using (public.is_team_member());
drop policy if exists "omar insert" on public.ops_mail_addr_rules;
create policy "omar insert" on public.ops_mail_addr_rules for insert to authenticated
  with check (public.is_team_member() and public.can_write_team_data());
drop policy if exists "omar update" on public.ops_mail_addr_rules;
create policy "omar update" on public.ops_mail_addr_rules for update to authenticated
  using (public.is_team_member() and public.can_write_team_data())
  with check (public.is_team_member() and public.can_write_team_data());
drop policy if exists "omar delete" on public.ops_mail_addr_rules;
create policy "omar delete" on public.ops_mail_addr_rules for delete to authenticated
  using (public.is_team_member() and public.can_write_team_data());
revoke all on public.ops_mail_addr_rules from anon, authenticated;
grant select, insert, update, delete on public.ops_mail_addr_rules to authenticated;
grant select on public.ops_mail_addr_rules to service_role;

-- ・ops_mail_addr_stats：全部の案件のチャットに出てきたアドレスを数える（差出人＝届いたメール、宛先・CC＝届いた／送ったメール）
--   呼んだ人の権限で読む（security invoker＝チームのメンバーだけ ops_chat が見える）。案件のアドレス（c-…@）は数えない
create or replace function public.ops_mail_addr_stats()
returns table(addr text, name text, n_from int, n_to int, last_at timestamptz, targets text[])
language sql stable security invoker set search_path = public as $$
  with x as (
    select lower(trim(c.mail ->> 'from')) as a, nullif(trim(c.mail ->> 'name'), '') as nm, 1 as f, 0 as t, c.created_at as at, c.target as tg
      from public.ops_chat c
     where c.kind = 'mail' and coalesce(c.mail ->> 'from', '') <> ''
    union all
    select lower(trim(r.v)), null, 0, 1, c.created_at, c.target
      from public.ops_chat c
      cross join lateral (
        select jsonb_array_elements_text(case when jsonb_typeof(c.mail -> 'to') = 'array' then c.mail -> 'to' else '[]'::jsonb end) as v
        union all
        select jsonb_array_elements_text(case when jsonb_typeof(c.mail -> 'cc') = 'array' then c.mail -> 'cc' else '[]'::jsonb end)
      ) r
     where c.kind in ('mail', 'sent')
  )
  select x.a,
         (array_agg(x.nm order by x.at desc) filter (where x.nm is not null))[1],
         sum(x.f)::int, sum(x.t)::int, max(x.at),
         array_agg(distinct x.tg)
    from x
   where x.a ~ '^[^@\s]+@[^@\s]+$' and x.a !~ '^c-[a-z0-9]{10}(\+[^@]*)?@'
   group by x.a
$$;
revoke all on function public.ops_mail_addr_stats() from public, anon;
grant execute on function public.ops_mail_addr_stats() to authenticated;

-- ================================================================
-- ⑬ 案件ごとの差出人の役（2026-12）
--   案件によってお客様になったりサブコン・代理店になったりする会社のため、チャットで「この案件では○○」と決めた役を控える。
--   roles＝{ 'アドレス' または '@ドメイン': 'customer' | 'agent' | 'sv' }（お客様は 'customer:shipper' のように立場を添えてもよい）
--   書き込みは画面（authenticated・既存の update の権限と RLS「omb update」）。受け口の関数は読まない。
-- ================================================================
alter table public.ops_mailboxes add column if not exists roles jsonb not null default '{}'::jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ops_mailboxes_roles_obj') then
    alter table public.ops_mailboxes add constraint ops_mailboxes_roles_obj check (jsonb_typeof(roles) = 'object');
  end if;
end $$;

-- ================================================================
-- ⑭ 差出人のラベル（2026-12・チームで共有）
--   マスターとは別に、アドレスか @ドメインに自由な言葉の札（「決裁者」「経理」「通関担当」など。相手を評価・否定する言葉は付けない）を付ける。
--   チャットの一覧・読む欄の差出人の横と、マスター管理の「✉ メールアドレス」に出る。画面の表示だけで、AI・受け口の関数は読まない。
--   読む＝チームのメンバー、付ける・外す・色を変える＝書けるメンバー（見るだけの人は書けない）
-- ================================================================
create table if not exists public.ops_mail_labels (
  id          uuid        primary key default gen_random_uuid(),
  addr        text        not null check (addr = lower(addr) and char_length(addr) between 3 and 254 and addr like '%@%'),
  label       text        not null check (char_length(btrim(label)) between 1 and 20 and label = btrim(label)),
  color       text        not null default 'gray' check (color in ('gray', 'red', 'orange', 'green', 'blue', 'purple')),
  created_by  text        default (auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now(),
  unique (addr, label)
);
alter table public.ops_mail_labels enable row level security;
drop policy if exists "oml select" on public.ops_mail_labels;
create policy "oml select" on public.ops_mail_labels for select to authenticated using (public.is_team_member());
drop policy if exists "oml insert" on public.ops_mail_labels;
create policy "oml insert" on public.ops_mail_labels for insert to authenticated
  with check (public.is_team_member() and public.can_write_team_data());
drop policy if exists "oml update" on public.ops_mail_labels;
create policy "oml update" on public.ops_mail_labels for update to authenticated
  using (public.is_team_member() and public.can_write_team_data())
  with check (public.is_team_member() and public.can_write_team_data());
drop policy if exists "oml delete" on public.ops_mail_labels;
create policy "oml delete" on public.ops_mail_labels for delete to authenticated
  using (public.is_team_member() and public.can_write_team_data());
revoke all on public.ops_mail_labels from anon, authenticated;
grant select, insert, update, delete on public.ops_mail_labels to authenticated;

-- ================================================================
-- ⑮ 書きかけのメール（下書き）を、ほかの端末でも続きから（2026-12）
--   案件チャットの「下書き」を人ごと・案件ごとに 1 通だけ残す（画面 js/quote/ops-mail-drafts.js）。
--   見られる・書ける・消せるのは自分の行だけ（ほかのメンバーの下書きは見えない）。添付ファイルは残さない。
--   送った・捨てた下書きは画面が消す。14 日より古い下書きは画面が読んだときに消す。いつ実行してもよい。
-- ================================================================
create table if not exists public.ops_mail_drafts (
  email      text        not null default lower(auth.jwt() ->> 'email'),
  target     text        not null check (char_length(target) between 3 and 200),
  draft      jsonb       not null check (jsonb_typeof(draft) = 'object' and octet_length(draft::text) <= 300000),
  updated_at timestamptz not null default now(),
  primary key (email, target)
);
alter table public.ops_mail_drafts enable row level security;
drop policy if exists "omd select" on public.ops_mail_drafts;
create policy "omd select" on public.ops_mail_drafts for select to authenticated
  using (public.is_team_member() and email = lower(auth.jwt() ->> 'email'));
drop policy if exists "omd insert" on public.ops_mail_drafts;
create policy "omd insert" on public.ops_mail_drafts for insert to authenticated
  with check (public.is_team_member() and email = lower(auth.jwt() ->> 'email'));
drop policy if exists "omd update" on public.ops_mail_drafts;
create policy "omd update" on public.ops_mail_drafts for update to authenticated
  using (public.is_team_member() and email = lower(auth.jwt() ->> 'email'))
  with check (public.is_team_member() and email = lower(auth.jwt() ->> 'email'));
drop policy if exists "omd delete" on public.ops_mail_drafts;
create policy "omd delete" on public.ops_mail_drafts for delete to authenticated
  using (public.is_team_member() and email = lower(auth.jwt() ->> 'email'));
revoke all on public.ops_mail_drafts from anon, authenticated;
grant select, insert, update, delete on public.ops_mail_drafts to authenticated;

-- ================================================================
-- ⑯ Outlook で返信中を、ほかのメンバーにも知らせる（2026-12）
--   案件チャットで［Outlook を開く］を押したとき、「✉ 田中さんが Outlook で返信中（22:15〜）」を
--   同じチャットを開いているほかのメンバーにも出す（画面 js/quote/ops-replying.js）。
--   1 行＝だれが・どの案件の・どのメールに。チームのメンバーはみんな見られる。書ける・消せるのは自分の行だけ。
--   消えるのは：送ったメールが案件のアドレスに届いて「✓ 対応した」になったとき・［やめた］・30 分たったとき（画面が古い行を出さず、本人の画面が消す）。
--   アプリで書いている「✍ 返信を書いています」は Realtime の Presence だけで、この表は使わない。いつ実行してもよい。
-- ================================================================
create table if not exists public.ops_mail_replying (
  target  text        not null check (char_length(target) between 3 and 200),
  msg_id  text        not null check (char_length(msg_id) between 1 and 100),
  email   text        not null default lower(auth.jwt() ->> 'email'),
  name    text        check (name is null or char_length(name) <= 100),
  subj    text        check (subj is null or char_length(subj) <= 300),
  at      timestamptz not null default now(),
  primary key (target, msg_id, email)
);
create index if not exists ops_mail_replying_at on public.ops_mail_replying (at);
alter table public.ops_mail_replying enable row level security;
drop policy if exists "omy select" on public.ops_mail_replying;
create policy "omy select" on public.ops_mail_replying for select to authenticated
  using (public.is_team_member());
drop policy if exists "omy insert" on public.ops_mail_replying;
create policy "omy insert" on public.ops_mail_replying for insert to authenticated
  with check (public.is_team_member() and email = lower(auth.jwt() ->> 'email'));
drop policy if exists "omy update" on public.ops_mail_replying;
create policy "omy update" on public.ops_mail_replying for update to authenticated
  using (public.is_team_member() and email = lower(auth.jwt() ->> 'email'))
  with check (public.is_team_member() and email = lower(auth.jwt() ->> 'email'));
drop policy if exists "omy delete" on public.ops_mail_replying;
create policy "omy delete" on public.ops_mail_replying for delete to authenticated
  using (public.is_team_member() and email = lower(auth.jwt() ->> 'email'));
revoke all on public.ops_mail_replying from anon, authenticated;
grant select, insert, update, delete on public.ops_mail_replying to authenticated;
-- 1 日より古い行は、だれかが書いたときに片づける（消し忘れの行が溜まらないように）
create or replace function public.ops_mail_replying_sweep() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.ops_mail_replying where at < now() - interval '1 day';
  return new;
end $$;
revoke all on function public.ops_mail_replying_sweep() from public, anon, authenticated;
drop trigger if exists ops_mail_replying_sweep on public.ops_mail_replying;
create trigger ops_mail_replying_sweep after insert on public.ops_mail_replying
  for each statement execute function public.ops_mail_replying_sweep();

-- ================================================================
-- ⑰ 届いた添付・送った添付に「書類の札」を付けて、後から探せるようにする（2026-12）
--   画面 js/quote/ops-docs.js：添付ごとに札（インボイス・B/L・A/N など）・書類番号・メモを付ける。
--   1 行＝メール 1 通（ops_chat の id）の何番目の添付か（fidx＝mail.files の位置）。札は 1 つの添付に 1 つ。
--   同じ案件・同じ札・同じ書類番号の書類を、届いた順に「第 1 版・第 2 版…」と並べる（版は画面が数える）。
--   ★ 札を付けた添付は、7 日たっても消さない（受け口 ops-mail-in の purgeOldFiles がこの表を見て残す）。
--     札を外すとき、もう 7 日を過ぎていれば行は消さずに removed_at を入れる → 受け口が次の片付けでファイルを消し、行も消す。
--   名前・大きさ・置き場・差出人・件名は、全部の案件をまたいで探すときに速く出すための写し（元は ops_chat.mail.files）。
--   読む＝チームのメンバー、付ける・直す・外す＝書けるメンバー（見るだけの人は書けない）。② のあとに実行する。
-- ================================================================
create table if not exists public.ops_mail_docs (
  id          uuid        primary key default gen_random_uuid(),
  chat_id     uuid        not null references public.ops_chat (id) on delete cascade,
  fidx        int         not null check (fidx between 0 and 99),
  label       text        not null check (char_length(btrim(label)) between 1 and 20 and label = btrim(label)),
  ref         text        not null default '' check (char_length(ref) <= 40),     -- 書類番号など（同じ札でも別の書類を分ける）
  note        text        not null default '' check (char_length(note) <= 100),   -- メモ（「訂正版」など）
  name        text        not null default '' check (char_length(name) <= 200),
  size        bigint      not null default 0,
  ftype       text        not null default '' check (char_length(ftype) <= 100),
  path        text        not null default '' check (char_length(path) <= 500),
  sender      text        not null default '' check (char_length(sender) <= 300),
  subject     text        not null default '' check (char_length(subject) <= 300),
  mail_at     timestamptz,
  removed_at  timestamptz,                                                         -- 札を外した（7 日を過ぎたファイルを受け口が消すしるし）
  created_by  text        default (auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (chat_id, fidx)
);
-- 🚚 移し替え（2026-12）：札つきの書類はずっとは残さない。社内サーバーなど所定の場所へ移したら「移し替えた」にする。
--   moved_at／moved_by（移した人・サーバーが決める）／moved_to（移し先・自由な文）。移し替えてから決めた日数（ops-mail-in の MOVED_DAYS）で
--   受け口がアプリのファイルを消し、purged_at を入れる（札・移し先・移した人の記録は残る）
alter table public.ops_mail_docs add column if not exists moved_at  timestamptz;
alter table public.ops_mail_docs add column if not exists moved_by  text;
alter table public.ops_mail_docs add column if not exists moved_to  text not null default '' check (char_length(moved_to) <= 300);
alter table public.ops_mail_docs add column if not exists purged_at timestamptz;
create index if not exists idx_ops_mail_docs_label on public.ops_mail_docs (label, mail_at);
create index if not exists idx_ops_mail_docs_moved on public.ops_mail_docs (moved_at) where moved_at is not null and purged_at is null;
create index if not exists idx_ops_mail_docs_removed on public.ops_mail_docs (removed_at) where removed_at is not null;
-- 付けた人・日時はサーバーが決める（直したときは updated_at だけ変わる）
create or replace function public.ops_mail_docs_touch() returns trigger language plpgsql as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role' then return new; end if;   -- 受け口は purged_at だけを書く
  if tg_op = 'INSERT' then
    new.created_by := auth.jwt() ->> 'email'; new.created_at := now();
    new.purged_at := null;
    if new.moved_at is not null then new.moved_at := now(); new.moved_by := auth.jwt() ->> 'email'; else new.moved_by := null; end if;
  else
    new.chat_id := old.chat_id; new.fidx := old.fidx; new.created_by := old.created_by; new.created_at := old.created_at;
    new.purged_at := old.purged_at;
    -- 移し替えた／まだ：日時と移した人はサーバーが決める（画面からは選べない）
    if new.moved_at is null then new.moved_by := null;
    elsif old.moved_at is null then new.moved_at := now(); new.moved_by := auth.jwt() ->> 'email';
    else new.moved_at := old.moved_at; new.moved_by := old.moved_by; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists ops_mail_docs_touch on public.ops_mail_docs;
create trigger ops_mail_docs_touch before insert or update on public.ops_mail_docs
  for each row execute function public.ops_mail_docs_touch();
alter table public.ops_mail_docs enable row level security;
do $$
declare w text := case when to_regprocedure('public.can_write_team_data()') is not null then ' and public.can_write_team_data()' else '' end;
begin
  execute 'drop policy if exists "omd select" on public.ops_mail_docs';
  execute 'create policy "omd select" on public.ops_mail_docs for select to authenticated using (public.is_team_member())';
  execute 'drop policy if exists "omd insert" on public.ops_mail_docs';
  execute 'create policy "omd insert" on public.ops_mail_docs for insert to authenticated with check (public.is_team_member()' || w || ')';
  execute 'drop policy if exists "omd update" on public.ops_mail_docs';
  execute 'create policy "omd update" on public.ops_mail_docs for update to authenticated using (public.is_team_member()' || w || ') with check (public.is_team_member()' || w || ')';
  execute 'drop policy if exists "omd delete" on public.ops_mail_docs';
  execute 'create policy "omd delete" on public.ops_mail_docs for delete to authenticated using (public.is_team_member()' || w || ')';
end $$;
revoke all on public.ops_mail_docs from anon, authenticated;
grant select, insert, update, delete on public.ops_mail_docs to authenticated;
-- 受け口（ops-mail-in）は残す添付を調べ、外した札のファイルを消して行も消す。送信（ops-mail-send）は残した添付を付けられる
grant select, delete on public.ops_mail_docs to service_role;
grant update (purged_at) on public.ops_mail_docs to service_role;   -- 移し替え済みのファイルを消した印だけ

-- ================================================================
-- ⑱ 届いたメールの文字飾り（太字・色・表）を残す（2026-12・Outlook に貼る引用で文字飾りを維持する）
--   受け口 ops-mail-in が、届いたメールの「返事の部分」（前のメールの引用より前）を、危ない書き込みを取り除いた HTML にして 1 通 1 行で置く。
--   ★ ops_chat に列を足さないのは、チャットの読み込み・Realtime（届いた行を全員に配る）で毎回いっしょに流れて通信量が増えるため。
--     画面が読むのは［✉ Outlook で返信］の窓を開いたときの、その引用に入れる数通（最大 6 通）だけ。
--   メールの行が消えれば一緒に消える。120 日より古いものは ops_mail_html_purge() が消す（pg_cron で毎日）＝古いメールは文字だけの引用になる。
--   読む＝チームのメンバー、書く＝受け口（service_role）だけ。② のあとに実行する。
-- ================================================================
create table if not exists public.ops_mail_html (
  chat_id     uuid        primary key references public.ops_chat (id) on delete cascade,
  html        text        not null check (char_length(html) <= 100000),
  created_at  timestamptz not null default now()
);
create index if not exists idx_ops_mail_html_created on public.ops_mail_html (created_at);
alter table public.ops_mail_html enable row level security;
drop policy if exists "omh select" on public.ops_mail_html;
create policy "omh select" on public.ops_mail_html for select to authenticated using (public.is_team_member());
revoke all on public.ops_mail_html from anon, authenticated;
grant select on public.ops_mail_html to authenticated;
grant select, insert, delete on public.ops_mail_html to service_role;
create or replace function public.ops_mail_html_purge() returns integer
language sql security definer set search_path = public as $$
  with d as (delete from public.ops_mail_html where created_at < now() - interval '120 days' returning 1)
  select count(*)::int from d
$$;
revoke all on function public.ops_mail_html_purge() from public, anon, authenticated;
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'purge-ops-mail-html';
  perform cron.schedule('purge-ops-mail-html', '45 3 * * *', $c$select public.ops_mail_html_purge();$c$);
exception when others then
  raise notice '掃除の予約は未設定です（pg_cron が無い）：%', sqlerrm;
end $$;
-- 元に戻す（やめるとき）：
--   select cron.unschedule('purge-ops-mail-html');
--   drop function if exists public.ops_mail_html_purge();
--   drop table if exists public.ops_mail_html;
