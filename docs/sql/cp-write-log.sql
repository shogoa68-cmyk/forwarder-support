-- ============================================================
-- サイバーポートへの書き込みの記録（だれが・いつ・何を作ったか）
--   書くのは Edge Function「cp-proxy」だけ（サーバーの鍵＝service_role）。画面からは書けない・直せない・消せない。
--   読めるのは管理者だけ（チームメンバーの管理者＝get_my_role()='admin'）。
--   何度流しても安全（冪等）。Supabase の SQL Editor で実行する。
-- ============================================================
create table if not exists public.cp_write_log (
  id              bigint generated always as identity primary key,
  at              timestamptz not null default now(),
  who             text not null,               -- 書き込みを行った人（ログイン中のメール）
  op              text not null,               -- 操作（trade_create／report_keys）
  trade_name      text,                        -- 取引名（基幹 REF#）
  trade_type      text,                        -- Export／Import
  trade_no        text,                        -- サイバーポートが振った取引番号（作れたとき・同じ取引があったとき）
  organization_id text,                        -- 取引を作った組織
  ok              boolean not null default false,
  status          int,                         -- サイバーポートの応答コード
  error           text                         -- 失敗の種類（exists／write_unknown など。秘密は入れない）
);
create index if not exists cp_write_log_at_idx on public.cp_write_log (at desc);

alter table public.cp_write_log enable row level security;
revoke all on public.cp_write_log from anon, authenticated;
grant select on public.cp_write_log to authenticated;
-- 書くのは Edge Function（service_role）。新しい Supabase では表を作っても自動で権限が付かないことがあるため、はっきり付ける
grant select, insert on public.cp_write_log to service_role;
grant usage, select on all sequences in schema public to service_role;

drop policy if exists cp_write_log_admin_read on public.cp_write_log;
create policy cp_write_log_admin_read on public.cp_write_log for select to authenticated
  using (public.is_team_member() and coalesce(public.get_my_role(), 'member') = 'admin');
