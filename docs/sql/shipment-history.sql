-- 🚢 過去の出荷記録（基幹システムの CSV から取り込む・2026-12）
-- 実行方法: Supabase ダッシュボード → SQL Editor に貼り付けて Run（何度実行しても同じ結果になる）
-- 前提: is_team_member()・can_write_team_data() が作成済み
--
-- 見積（quote_presets）とは別に、基幹システムで手配した過去の出荷を 1 件＝1 つの job# で持つ。料金は持たない（後回し）。
--   ・取り込み画面：マスター管理のタブ「📥 過去の出荷記録」（js/shipment-history.js）
--   ・マスター詳細の「📂 案件」タブに、その会社の過去の出荷を並べる（名前・別名で見るときに照らし合わせる＝あとから名寄せしてもつながる）
--   ・同じ job# をもう一度取り込むと上書き（基幹が正）。取り込んだ回ごとに shipment_import_batches に記録し、最後の回は取り消せる。

create table if not exists public.shipment_history (
  id            uuid        primary key default gen_random_uuid(),
  job_no        text        not null,                 -- 基幹の job#（例 EXP2502176）
  dir           text        check (dir in ('export', 'import')),
  service       text,                                 -- CY/CY など
  customer      text,                                 -- お客
  agent         text,                                 -- 代理店（NIL は空）
  shipper       text,
  consignee     text,
  carrier       text,                                 -- 船会社（「SITC（ダイトーコーポレーション）」→ SITC）
  carrier_agent text,                                 -- 船会社の日本の代理店（同 → ダイトーコーポレーション）
  por           text,                                 -- 受け地
  pol           text,                                 -- 積地
  pod           text,                                 -- 荷おろし地
  del           text,                                 -- 配送地
  etd           date,                                 -- 出港日
  staff         text,                                 -- 業務担当
  incoterms     text,
  containers    jsonb       not null default '[]',    -- [{ "size": "40", "type": "HC", "n": 2 }]
  ctn_count     int,                                  -- コンテナの本数の合計
  teu           numeric,                              -- 20' ＝ 1・40'/45' ＝ 2
  cargo_kind    text        check (cargo_kind in ('normal', 'dg', 'fire')),   -- 普通品／危険品／消防法
  goods         text[]      not null default '{}',    -- 品物１・品物２ …
  gw            numeric,                              -- kg（0 は空＝不明）
  m3            numeric,
  cw            numeric,
  note          text,                                 -- 備考
  raw           jsonb,                                -- 元の行（見出し → 値）。読み方を変えたときに取り込み直さずに済むように
  batch_id      uuid,                                 -- 最後に書いた取り込みの回
  imported_by   text,
  imported_at   timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists uq_shipment_history_job on public.shipment_history (job_no);
create index if not exists idx_shipment_history_etd      on public.shipment_history (etd desc);
create index if not exists idx_shipment_history_customer on public.shipment_history (customer);

create table if not exists public.shipment_import_batches (
  id          uuid        primary key default gen_random_uuid(),
  file_name   text,
  dir         text,
  n_new       int         not null default 0,
  n_upd       int         not null default 0,
  n_skip      int         not null default 0,
  new_jobs    text[]      not null default '{}',     -- この回で新しく入った job#（取り消すときに消す）
  prev        jsonb       not null default '[]',     -- この回で上書きした行の、上書き前の中身（取り消すときに戻す）
  undone_at   timestamptz,
  created_by  text,
  created_at  timestamptz not null default now()
);
create index if not exists idx_shipment_batches_created on public.shipment_import_batches (created_at desc);

alter table public.shipment_history        enable row level security;
alter table public.shipment_import_batches enable row level security;
-- この本番は、新しい表にログインした人（authenticated）の許可が自動で付かないため明記する（中身の制限は下の RLS）
grant select, insert, update, delete on public.shipment_history        to authenticated;
grant select, insert, update, delete on public.shipment_import_batches to authenticated;
grant all on public.shipment_history        to service_role;
grant all on public.shipment_import_batches to service_role;

do $$
declare t text;
begin
  foreach t in array array['shipment_history', 'shipment_import_batches'] loop
    execute format('drop policy if exists "team members can read %1$s"   on public.%1$I', t);
    execute format('drop policy if exists "team members can insert %1$s" on public.%1$I', t);
    execute format('drop policy if exists "team members can update %1$s" on public.%1$I', t);
    execute format('drop policy if exists "team members can delete %1$s" on public.%1$I', t);
    execute format('create policy "team members can read %1$s"   on public.%1$I for select using (public.is_team_member())', t);
    execute format('create policy "team members can insert %1$s" on public.%1$I for insert with check (public.is_team_member() and public.can_write_team_data())', t);
    execute format('create policy "team members can update %1$s" on public.%1$I for update using (public.is_team_member() and public.can_write_team_data()) with check (public.is_team_member() and public.can_write_team_data())', t);
    execute format('create policy "team members can delete %1$s" on public.%1$I for delete using (public.is_team_member() and public.can_write_team_data())', t);
  end loop;
end $$;

-- 取り込んだ人・時刻はサーバーで決める
create or replace function public.shp_touch() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'shipment_history' then
    if tg_op = 'INSERT' then new.imported_at := now(); end if;
    new.imported_by := coalesce(auth.jwt() ->> 'email', new.imported_by);
    new.updated_at := now();
  else
    if tg_op = 'INSERT' then new.created_by := coalesce(auth.jwt() ->> 'email', new.created_by); new.created_at := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_shp_touch on public.shipment_history;
create trigger trg_shp_touch before insert or update on public.shipment_history for each row execute function public.shp_touch();
drop trigger if exists trg_shp_batch_touch on public.shipment_import_batches;
create trigger trg_shp_batch_touch before insert on public.shipment_import_batches for each row execute function public.shp_touch();

-- ⑵ 見積とつなぐ（2026-12）：手で選んだ見積を覚える欄。基幹 REF#（見積の qf-core-ref・末尾の -00 は外す）と job# が同じものは、
--    画面が自動でつながったと見なすので、ここには入れない（手でつないだときだけ入る・手が自動より優先）。
alter table public.shipment_history add column if not exists quote_id      uuid;
alter table public.shipment_history add column if not exists quote_link_by text;
alter table public.shipment_history add column if not exists quote_link_at timestamptz;
create index if not exists idx_shipment_history_quote on public.shipment_history (quote_id) where quote_id is not null;

-- 見積をつないだだけでは「取り込んだ人」を変えない（取り込みは毎回 batch_id が変わる）。つないだ人・時刻はサーバーで決める
create or replace function public.shp_touch() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'shipment_history' then
    if tg_op = 'INSERT' then new.imported_at := now(); end if;
    if tg_op = 'UPDATE' and new.batch_id is not distinct from old.batch_id then
      new.imported_by := old.imported_by;
    else
      new.imported_by := coalesce(auth.jwt() ->> 'email', new.imported_by);
    end if;
    if tg_op = 'UPDATE' and new.quote_id is distinct from old.quote_id then
      new.quote_link_by := case when new.quote_id is null then null else coalesce(auth.jwt() ->> 'email', new.quote_link_by) end;
      new.quote_link_at := case when new.quote_id is null then null else now() end;
    end if;
    new.updated_at := now();
  else
    if tg_op = 'INSERT' then new.created_by := coalesce(auth.jwt() ->> 'email', new.created_by); new.created_at := now(); end if;
  end if;
  return new;
end $$;

-- ⑶ 輸入の欄（2026-12）：入港日（ETA）・本船名・HBL#・MBL#・搬入確認番号・SCAC（搬入確認番号／MBL# の頭 4 文字・FCL のときだけ）
--    輸入には出港日が無いことが多いので、画面は「出港日、なければ入港日」で並べ・年で絞る。
alter table public.shipment_history add column if not exists eta          date;
alter table public.shipment_history add column if not exists vessel       text;
alter table public.shipment_history add column if not exists hbl          text;
alter table public.shipment_history add column if not exists mbl          text;
alter table public.shipment_history add column if not exists entry_no     text;
alter table public.shipment_history add column if not exists carrier_code text;
