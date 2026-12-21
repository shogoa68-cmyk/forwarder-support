-- 🔗 進行管理：マイルストーンを社外の関係者にリンクで見せる（2026-12）
-- 実行方法: Supabase ダッシュボード → SQL Editor に貼り付けて Run（何度実行しても同じ結果になる）
-- 前提: is_team_member()（チームメンバー判定・allowed_emails を見る）が作成済みであること
--
-- ops_ms_shares：リンク 1 本＝1 行。token（URL の # の後ろに入れる合言葉）を知っている人だけが、
--   公開ページ（フォワーダー支援/ms.html）から ops_ms_share_view(token) で「写し」（snap）を読める。
--   snap はアプリ（js/quote/ops-share.js）が保存のたびに「見せてよい分だけ」を入れ直す（社内メモ・料金・担当者名・ほかの会社の名前は入れない）。
--   表そのものはチームのメンバーだけ（anon は読めない）。止める＝revoked_at、期限＝expires_at（過ぎると読めない）。
--   target：'q:<見積の案件 id>'／'j:<進行 id>'／'j:<進行 id>:<便 id>'（ops_notes と同じ形）

create extension if not exists pgcrypto;

create table if not exists public.ops_ms_shares (
  id            uuid        primary key default gen_random_uuid(),
  token         text        not null unique default translate(encode(gen_random_bytes(18), 'base64'), '+/=', '-_'),
  target        text        not null check (length(target) between 3 and 200),
  label         text        not null default '' check (length(label) <= 60),
  opts          jsonb       not null default '{}'::jsonb,
  snap          jsonb,
  snap_hash     text,
  snap_at       timestamptz,
  expires_at    timestamptz,
  revoked_at    timestamptz,
  revoked_by    text,
  views         integer     not null default 0,
  last_view_at  timestamptz,
  created_by    text,
  created_at    timestamptz not null default now()
);
create index if not exists idx_ops_ms_shares_target on public.ops_ms_shares (target, created_at);

-- 作った人・日時・合言葉はサーバーが決める（他人の名前で作れない・合言葉を自分で決めさせない）。見られた回数は画面から変えられない
create or replace function public.ops_ms_shares_touch() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.jwt() ->> 'email';
    new.created_at := now();
    new.token := translate(encode(gen_random_bytes(18), 'base64'), '+/=', '-_');
    new.views := 0; new.last_view_at := null; new.revoked_at := null; new.revoked_by := null;
  else
    if coalesce(current_setting('app.ops_ms_view', true), '') = '1' then return new; end if;   -- 公開ページの読み出し口（回数を足すだけ）
    new.token := old.token; new.target := old.target; new.created_by := old.created_by; new.created_at := old.created_at;
    new.views := old.views; new.last_view_at := old.last_view_at;
    if new.revoked_at is not null and old.revoked_at is null then new.revoked_at := now(); new.revoked_by := auth.jwt() ->> 'email'; end if;
    if old.revoked_at is not null then new.revoked_at := old.revoked_at; new.revoked_by := old.revoked_by; end if;   -- 一度止めたリンクは戻さない（作り直す）
  end if;
  return new;
end $$;
drop trigger if exists trg_ops_ms_shares_touch on public.ops_ms_shares;
create trigger trg_ops_ms_shares_touch before insert or update on public.ops_ms_shares
  for each row execute function public.ops_ms_shares_touch();

alter table public.ops_ms_shares enable row level security;
revoke all on public.ops_ms_shares from anon;
revoke delete on public.ops_ms_shares from authenticated;   -- 消さずに止める（いつ・だれが止めたかを残す）
grant select, insert, update on public.ops_ms_shares to authenticated;

drop policy if exists "oss select" on public.ops_ms_shares;
create policy "oss select" on public.ops_ms_shares for select to authenticated using (public.is_team_member());
drop policy if exists "oss insert" on public.ops_ms_shares;
create policy "oss insert" on public.ops_ms_shares for insert to authenticated with check (public.is_team_member());
drop policy if exists "oss update" on public.ops_ms_shares;
create policy "oss update" on public.ops_ms_shares for update to authenticated using (public.is_team_member()) with check (public.is_team_member());

-- 公開ページの読み出し口：合言葉が合い、止めておらず、期限内のときだけ写しを返す（ほかの列・ほかの行は返さない）。開かれた回数を 1 足す
create or replace function public.ops_ms_share_view(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.ops_ms_shares%rowtype;
begin
  if p_token is null or length(p_token) < 20 or length(p_token) > 64 then return jsonb_build_object('ok', false); end if;
  select * into r from public.ops_ms_shares where token = p_token;
  if not found or r.revoked_at is not null or (r.expires_at is not null and r.expires_at < now()) or r.snap is null then
    return jsonb_build_object('ok', false);
  end if;
  perform set_config('app.ops_ms_view', '1', true);
  update public.ops_ms_shares set views = views + 1, last_view_at = now() where id = r.id;
  perform set_config('app.ops_ms_view', '', true);
  return jsonb_build_object('ok', true, 'snap', r.snap, 'snap_at', r.snap_at, 'expires_at', r.expires_at);
end $$;
revoke all on function public.ops_ms_share_view(text) from public;
grant execute on function public.ops_ms_share_view(text) to anon, authenticated;
