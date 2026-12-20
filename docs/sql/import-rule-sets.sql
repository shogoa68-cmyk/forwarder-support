-- 🧠 取込の読み取りルール（サブコン以外の入口のもの）を置く表（2026-12）
--   いまの使い道：key='oldquote'＝「📄 旧フォーマットの見積書から作成」の読み取りルール
--   中身（rules）はサブコンのマスター詳細 details.importRules と同じ形
--     { v:2, aliases:[{from,to,cat,unit,n,last,by,at}], ignore:[{key,shape,n,last,by,at}], ok:[…], ccy, unit, qtyAsUnit, by, at }
--   チームのメンバー（閲覧だけの人を除く）が読み書きできる。共有設定の app_settings は管理者しか書けないため別の表にした。
--   何度流しても同じ結果になる（if not exists／drop policy if exists）。

create table if not exists public.import_rule_sets (
  key         text        primary key check (key ~ '^[a-z0-9_-]{1,40}$'),
  rules       jsonb       not null default '{}'::jsonb check (pg_column_size(rules) < 300000),
  updated_by  text        not null default '',
  updated_at  timestamptz not null default now()
);

alter table public.import_rule_sets enable row level security;
revoke all on public.import_rule_sets from anon, authenticated;
grant select, insert, update on public.import_rule_sets to authenticated;
grant all on public.import_rule_sets to service_role;

drop policy if exists "team members can read import_rule_sets"   on public.import_rule_sets;
drop policy if exists "team members can insert import_rule_sets" on public.import_rule_sets;
drop policy if exists "team members can update import_rule_sets" on public.import_rule_sets;
create policy "team members can read import_rule_sets"   on public.import_rule_sets for select using (public.is_team_member());
create policy "team members can insert import_rule_sets" on public.import_rule_sets for insert with check (public.is_team_member() and public.can_write_team_data());
create policy "team members can update import_rule_sets" on public.import_rule_sets for update using (public.is_team_member() and public.can_write_team_data()) with check (public.is_team_member() and public.can_write_team_data());

-- 最後に直した人・日時はサーバーが決める
create or replace function public.import_rule_sets_stamp() returns trigger language plpgsql as $$
begin
  new.updated_by := lower(coalesce(auth.jwt() ->> 'email', ''));
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_import_rule_sets_stamp on public.import_rule_sets;
create trigger trg_import_rule_sets_stamp before insert or update on public.import_rule_sets
  for each row execute function public.import_rule_sets_stamp();
