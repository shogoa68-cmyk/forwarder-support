-- 📂 マスター ⇔ 見積・進行のつなぎ（2026-12）
-- 実行方法: Supabase ダッシュボード → SQL Editor に貼り付けて Run（何度実行しても同じ結果になる）
-- 前提: is_team_member()・can_write_team_data()、master_details・synonym_groups・master_votes・quote_presets・ops_jobs が作成済み
--
-- 1 行＝「どのマスター（master_details.id）が、どの見積（preset_id）／進行（job_id）に、どの役で出てくるか」。
--   role     : customer＝お客様の欄に出てくる／sv＝明細のサブコン欄に出てくる
--   sv_roles : サブコンとしての役（海上・輸出ローカル・通関 など。quote_presets.subcons の role）
--   how      : auto＝名前と別名から自動でつないだ／manual＝人が手でつないだ／off＝人が「この案件とはつながない」と決めた
-- 自動でつなぐのはサーバー（このファイルの関数とトリガー）：
--   ・見積の お客様／サブコン、進行の お客様 が変わったとき → その案件だけつなぎ直す
--   ・マスター（master_details）の追加・名前／種類の変更・削除、別名（synonym_groups）の変更 → 全部つなぎ直す
--     （名称変更は新しい名前の行を作るので番号が変わる。人がつないだ分も新しい番号へ移す）
--   ・マスター登録（master_votes）だけで詳細の行が無い会社には、空の詳細の行を作る（番号を持たせるため）
-- 画面は js/master-cases.js（マスター詳細の「📂 案件」タブ・つながっていない案件）。

create table if not exists public.master_case_links (
  id          uuid        primary key default gen_random_uuid(),
  master_id   uuid        not null references public.master_details(id) on delete cascade,
  preset_id   uuid        references public.quote_presets(id) on delete cascade,
  job_id      uuid        references public.ops_jobs(id) on delete cascade,
  role        text        not null check (role in ('customer', 'sv')),
  sv_roles    text[]      not null default '{}',
  how         text        not null default 'auto' check (how in ('auto', 'manual', 'off')),
  src_name    text,       -- 「つながっていない案件」から手でつないだときの、案件に書いてあった名前
  created_by  text,
  created_at  timestamptz not null default now(),
  check ((preset_id is null) <> (job_id is null))
);
alter table public.master_case_links add column if not exists src_name text;
create unique index if not exists uq_master_case_links on public.master_case_links (master_id, (coalesce(preset_id, job_id)), role);
create index if not exists idx_mcl_master on public.master_case_links (master_id);
create index if not exists idx_mcl_preset on public.master_case_links (preset_id) where preset_id is not null;
create index if not exists idx_mcl_job    on public.master_case_links (job_id)    where job_id    is not null;

alter table public.master_case_links enable row level security;
-- 2026-12-19：表を作っただけでは、ログインした人（authenticated）に読む・書く許可が付かない設定の本番だったため明記する
-- （付けないと画面で「permission denied for table master_case_links」になる。中身の制限は下の RLS が受け持つ）
grant select, insert, update, delete on public.master_case_links to authenticated;
grant all on public.master_case_links to service_role;
drop policy if exists "team members can read master_case_links"   on public.master_case_links;
drop policy if exists "team members can insert master_case_links" on public.master_case_links;
drop policy if exists "team members can update master_case_links" on public.master_case_links;
drop policy if exists "team members can delete master_case_links" on public.master_case_links;
create policy "team members can read master_case_links"   on public.master_case_links for select using (public.is_team_member());
create policy "team members can insert master_case_links" on public.master_case_links for insert with check (public.is_team_member() and public.can_write_team_data());
create policy "team members can update master_case_links" on public.master_case_links for update using (public.is_team_member() and public.can_write_team_data()) with check (public.is_team_member() and public.can_write_team_data());
create policy "team members can delete master_case_links" on public.master_case_links for delete using (public.is_team_member() and public.can_write_team_data());

-- 作成者はサーバーで決める
create or replace function public.mcl_touch() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.created_by := coalesce(auth.jwt() ->> 'email', new.created_by); new.created_at := now(); end if;
  return new;
end $$;
drop trigger if exists trg_mcl_touch on public.master_case_links;
create trigger trg_mcl_touch before insert on public.master_case_links for each row execute function public.mcl_touch();

-- 名前の比べ方：全角半角をそろえ（NFKC）、空白を 1 つにして、大文字小文字を区別しない
create or replace function public.mcl_norm(t text) returns text language sql immutable as $$
  select lower(btrim(regexp_replace(normalize(coalesce(t, ''), NFKC), '\s+', ' ', 'g')))
$$;

-- 名前 → マスターの番号の表（rank 0＝別名から代表へ・1＝そのままの名前。別名を先に使う＝名称変更で残った古い行より新しい代表を選ぶ）
create or replace function public.mcl_name_map() returns table (field text, k text, master_id uuid, rank int)
language sql stable security definer set search_path = public as $$
  select d.field, public.mcl_norm(d.value), d.id, 1
    from public.master_details d where d.field in ('customer', 'sv', 'agent')
  union all
  select d.field, public.mcl_norm(a.v), d.id, 0
    from public.synonym_groups g
    cross join lateral jsonb_array_elements_text(case when jsonb_typeof(g.aliases) = 'array' then g.aliases else '[]'::jsonb end) as a(v)
    join public.master_details d on d.field = g.field and public.mcl_norm(d.value) = public.mcl_norm(g.canonical)
   where g.field in ('customer', 'sv', 'agent')
$$;

-- 案件に書いてある名前の一覧（role＝customer：お客様の欄／sv：明細のサブコン欄、svr＝サブコンの役、raw＝書いてあるままの名前）
create or replace function public.mcl_src(p_preset uuid default null, p_job uuid default null, p_all boolean default false)
returns table (preset_id uuid, job_id uuid, role text, k text, svr text, raw text)
language sql stable security definer set search_path = public as $$
  select q.id, null::uuid, 'customer'::text, public.mcl_norm(q.customer), null::text, btrim(q.customer)
    from public.quote_presets q
   where (p_all or q.id = p_preset) and btrim(coalesce(q.customer, '')) <> ''
  union all
  select q.id, null::uuid, 'sv', public.mcl_norm(e ->> 'name'), nullif(btrim(coalesce(e ->> 'role', '')), ''), btrim(e ->> 'name')
    from public.quote_presets q
    cross join lateral jsonb_array_elements(case when jsonb_typeof(q.subcons) = 'array' then q.subcons else '[]'::jsonb end) as e
   where (p_all or q.id = p_preset) and jsonb_typeof(e) = 'object' and btrim(coalesce(e ->> 'name', '')) <> ''
  union all
  select null::uuid, j.id, 'customer', public.mcl_norm(j.customer), null::text, btrim(j.customer)
    from public.ops_jobs j
   where (p_all or j.id = p_job) and btrim(coalesce(j.customer, '')) <> ''
$$;

-- つなぎ直す。p_all＝全部／p_preset＝その見積だけ／p_job＝その進行だけ。人がつないだ（manual）・つながないと決めた（off）行は消さない
create or replace function public.mcl_relink(p_preset uuid default null, p_job uuid default null, p_all boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  if p_all then
    -- 名称変更・統合で古い名前が別名になったら、人がつないだ行も新しい代表の番号へ移す
    update public.master_case_links l set master_id = d2.id
      from public.master_details d1, public.synonym_groups g,
           lateral jsonb_array_elements_text(case when jsonb_typeof(g.aliases) = 'array' then g.aliases else '[]'::jsonb end) as a(v),
           public.master_details d2
     where l.how <> 'auto' and l.master_id = d1.id
       and g.field = d1.field and public.mcl_norm(a.v) = public.mcl_norm(d1.value)
       and d2.field = g.field and public.mcl_norm(d2.value) = public.mcl_norm(g.canonical) and d2.id <> d1.id
       and not exists (select 1 from public.master_case_links x where x.master_id = d2.id and coalesce(x.preset_id, x.job_id) = coalesce(l.preset_id, l.job_id) and x.role = l.role);
  end if;

  with m as materialized (select * from public.mcl_name_map()),
  src as materialized (select * from public.mcl_src(p_preset, p_job, p_all)),
  -- 同じ名前が複数の種類にあるときは、お客様の欄＝お客様→代理店→サブコン、サブコンの欄＝サブコン→代理店→お客様 の順で選ぶ
  hit as materialized (
    select distinct on (s.preset_id, s.job_id, s.role, s.k, s.svr) s.preset_id, s.job_id, s.role, s.svr, m.master_id
      from src s join m on m.k = s.k
     order by s.preset_id, s.job_id, s.role, s.k, s.svr,
              array_position(case when s.role = 'customer' then array['customer','agent','sv'] else array['sv','agent','customer'] end, m.field), m.rank
  ),
  want as (
    select master_id, preset_id, job_id, role,
           coalesce(array_agg(distinct svr order by svr) filter (where svr is not null), '{}'::text[]) as sv_roles
      from hit group by master_id, preset_id, job_id, role
  ),
  del as (
    delete from public.master_case_links l
     where l.how = 'auto'
       and (p_all or (p_preset is not null and l.preset_id = p_preset) or (p_job is not null and l.job_id = p_job))
       and not exists (select 1 from want w where w.master_id = l.master_id and w.role = l.role
                         and w.preset_id is not distinct from l.preset_id and w.job_id is not distinct from l.job_id)
    returning 1
  ),
  ins as (
    insert into public.master_case_links (master_id, preset_id, job_id, role, sv_roles, how, created_by)
    select w.master_id, w.preset_id, w.job_id, w.role, w.sv_roles, 'auto', 'auto' from want w
    on conflict (master_id, (coalesce(preset_id, job_id)), role)
      do update set sv_roles = excluded.sv_roles
      where public.master_case_links.how <> 'off' and public.master_case_links.sv_roles is distinct from excluded.sv_roles
    returning 1
  )
  select (select count(*) from ins) into n;
  return n;
end $$;
-- 中で使うだけの関数は、画面から直接は呼べないようにする（見積の中身を権限の外から読めないように）
revoke all on function public.mcl_name_map() from public, anon, authenticated;
revoke all on function public.mcl_src(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.mcl_relink(uuid, uuid, boolean) from public, anon;
grant execute on function public.mcl_relink(uuid, uuid, boolean) to authenticated;

-- つながっていない名前（マスターにも別名にも無い名前）の一覧。人が「つなぐ先」を選んだ案件（src_name）は除く
create or replace function public.mcl_unlinked()
returns table (role text, name text, n bigint, preset_ids uuid[], job_ids uuid[])
language sql stable security definer set search_path = public as $$
  with m as materialized (select distinct k from public.mcl_name_map()),
  s as materialized (select * from public.mcl_src(null, null, true)),
  done as (select coalesce(preset_id, job_id) as t, role, public.mcl_norm(src_name) as k from public.master_case_links where src_name is not null)
  select s.role, min(s.raw), count(distinct coalesce(s.preset_id, s.job_id)),
         coalesce(array_agg(distinct s.preset_id) filter (where s.preset_id is not null), '{}'::uuid[]),
         coalesce(array_agg(distinct s.job_id) filter (where s.job_id is not null), '{}'::uuid[])
    from s
   where public.is_team_member()
     and not exists (select 1 from m where m.k = s.k)
     and not exists (select 1 from done d where d.t = coalesce(s.preset_id, s.job_id) and d.role = s.role and d.k = s.k)
   group by s.role, s.k
   order by 3 desc, 2
$$;
revoke all on function public.mcl_unlinked() from public, anon;
grant execute on function public.mcl_unlinked() to authenticated;

-- 見積：お客様・サブコンが変わったら、その見積だけつなぎ直す
create or replace function public.mcl_on_preset() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.customer is distinct from old.customer or new.subcons is distinct from old.subcons then
    perform public.mcl_relink(new.id, null, false);
  end if;
  return null;
end $$;
drop trigger if exists trg_mcl_preset on public.quote_presets;
create trigger trg_mcl_preset after insert or update on public.quote_presets for each row execute function public.mcl_on_preset();

-- 進行：お客様が変わったら、その進行だけつなぎ直す
create or replace function public.mcl_on_job() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.customer is distinct from old.customer then
    perform public.mcl_relink(null, new.id, false);
  end if;
  return null;
end $$;
drop trigger if exists trg_mcl_job on public.ops_jobs;
create trigger trg_mcl_job after insert or update on public.ops_jobs for each row execute function public.mcl_on_job();

-- マスター・別名が変わったら全部つなぎ直す（1 回の書き込みにつき 1 回）
create or replace function public.mcl_on_master_ins() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from nt where nt.field in ('customer', 'sv', 'agent')) then perform public.mcl_relink(null, null, true); end if;
  return null;
end $$;
create or replace function public.mcl_on_master_upd() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from nt join ot on ot.id = nt.id
              where (nt.field is distinct from ot.field or nt.value is distinct from ot.value)
                and (nt.field in ('customer', 'sv', 'agent') or ot.field in ('customer', 'sv', 'agent'))) then
    perform public.mcl_relink(null, null, true);
  end if;
  return null;
end $$;
create or replace function public.mcl_on_master_del() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from ot where ot.field in ('customer', 'sv', 'agent')) then perform public.mcl_relink(null, null, true); end if;
  return null;
end $$;
drop trigger if exists trg_mcl_md_ins on public.master_details;
drop trigger if exists trg_mcl_md_upd on public.master_details;
drop trigger if exists trg_mcl_md_del on public.master_details;
create trigger trg_mcl_md_ins after insert on public.master_details referencing new table as nt for each statement execute function public.mcl_on_master_ins();
create trigger trg_mcl_md_upd after update on public.master_details referencing old table as ot new table as nt for each statement execute function public.mcl_on_master_upd();
create trigger trg_mcl_md_del after delete on public.master_details referencing old table as ot for each statement execute function public.mcl_on_master_del();

create or replace function public.mcl_on_syn() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.mcl_relink(null, null, true);
  return null;
end $$;
drop trigger if exists trg_mcl_syn on public.synonym_groups;
create trigger trg_mcl_syn after insert or update or delete on public.synonym_groups for each statement execute function public.mcl_on_syn();

-- マスター登録だけで詳細の行が無い会社に、空の詳細の行を作る（番号を持たせる）
create or replace function public.mcl_on_vote() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.field in ('customer', 'sv', 'agent') and btrim(coalesce(new.value, '')) <> '' then
    insert into public.master_details (field, value, details, updated_at) values (new.field, new.value, '{}'::jsonb, now())
      on conflict (field, value) do nothing;
  end if;
  return null;
end $$;
drop trigger if exists trg_mcl_vote on public.master_votes;
create trigger trg_mcl_vote after insert on public.master_votes for each row execute function public.mcl_on_vote();

-- 過去の分：登録だけの会社に詳細の行を作り、全部つなぐ
insert into public.master_details (field, value, details, updated_at)
  select distinct v.field, v.value, '{}'::jsonb, now() from public.master_votes v
   where v.field in ('customer', 'sv', 'agent') and btrim(coalesce(v.value, '')) <> ''
on conflict (field, value) do nothing;
select public.mcl_relink(null, null, true);
