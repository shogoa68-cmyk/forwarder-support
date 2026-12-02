-- ============================================================
-- 🤖 名寄せ（表記ゆれ）を「AI が案を出し、人が採用する」ための仕組み
-- Supabase の SQL Editor で実行（何度実行しても安全＝冪等）
-- 前提：is_team_member()・get_my_role()・master_votes・synonym_groups・master_details・quote_presets が作成済みであること。
--       drift_log（docs/sql/drift-log.sql）はあれば使う（「別物」と決めた組を AI に渡し、同じ案を出させない）。
-- 未実行でもアプリは動く（マスター管理の「表記ゆれチェック」に AI の案の欄が出ないだけ）。
--
-- 流れ：
--   ① 週 1 回の作業（AI）が、合言葉つきの読み取り口 name_merge_export でマスター・別名・使われている表記を読む
--   ② AI は「同じ会社・同じものらしい」組を、name_merge_propose(合言葉, 案) で案の表にだけ書く
--      （マスター・別名そのものは書き換えない）
--   ③ 管理者がマスター管理の「表記ゆれチェック」で［採用］すると別名になる／［却下］すると同じ案は二度と出ない
--
-- ⚠️ 下の '<長いランダム文字列>' を、32 文字以上のランダムな文字列に置き換えてから実行すること。
--    その文字列を、Claude の作業環境の環境変数 NAME_EXPORT_TOKEN に登録する（リポジトリには書かない）。
--    置き換えないまま実行した場合、読み取り口・書き込み口は何も返さない（安全側）。
-- ============================================================

-- ---- 合言葉（誰も直接は読めない） ----
create table if not exists public.name_export_keys (
  id     int primary key check (id = 1),
  token  text not null
);
alter table public.name_export_keys enable row level security;
revoke all on public.name_export_keys from public, anon, authenticated;
insert into public.name_export_keys (id, token) values (1, '<長いランダム文字列>')
  on conflict (id) do update set token = excluded.token
  where excluded.token not like '<%';   -- 置き換え忘れのまま流し直しても、登録済みの合言葉を消さない

create or replace function public.name_token_ok(p_token text)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select coalesce((select token = p_token and length(token) >= 32 and token not like '<%' from public.name_export_keys where id = 1), false)
$$;
revoke all on function public.name_token_ok(text) from public, anon, authenticated;

-- ---- 案の置き場所 ----
create table if not exists public.name_merge_proposals (
  id          bigserial primary key,
  field       text not null check (field in ('customer', 'sv', 'port', 'nm')),
  canonical   text not null,                          -- まとめる先の名前（マスター名）
  aliases     jsonb not null,                         -- 別名にする表記の配列
  key         text not null,                          -- 同じ案を二度出さないための目印（名前を並べ替えてつないだもの）
  reason      text not null default '',               -- AI の理由（例：「NYK は日本郵船の英語の略称」）
  confidence  text not null default 'medium' check (confidence in ('high', 'medium', 'low')),
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at  timestamptz not null default now(),
  decided_by  text,
  decided_at  timestamptz,
  unique (field, key)
);
create index if not exists name_merge_proposals_status_idx on public.name_merge_proposals (status, created_at desc);
alter table public.name_merge_proposals enable row level security;
revoke all on public.name_merge_proposals from anon;
revoke insert, update, delete on public.name_merge_proposals from authenticated;
grant select on public.name_merge_proposals to authenticated;
drop policy if exists "nmp select" on public.name_merge_proposals;
create policy "nmp select" on public.name_merge_proposals for select to authenticated using (is_team_member());

-- 名前をそろえた目印（大文字小文字・空白を無視）
create or replace function public.name_norm(p text)
returns text language sql immutable as $$ select lower(regexp_replace(coalesce(p, ''), '\s', '', 'g')) $$;

-- ---- AI が案を書く入口（合言葉が必要・案の表にだけ書ける・1 回 50 件まで・同じ案は重ねない＝却下済みも復活しない） ----
-- items = [{"field":"customer|sv|port|nm","canonical":"まとめる先","aliases":["表記A","表記B"],"reason":"…","confidence":"high|medium|low"}]
create or replace function public.name_merge_propose(p_token text, items jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  it jsonb; f text; c text; al jsonb; a text; arr text[]; r text; cf text; k text; n integer := 0; bad boolean;
begin
  if not name_token_ok(p_token) then return 0; end if;
  if jsonb_typeof(coalesce(items, 'null'::jsonb)) <> 'array' then return 0; end if;
  for it in select * from jsonb_array_elements(items) loop
    exit when n >= 50;
    if jsonb_typeof(it) <> 'object' then continue; end if;
    f  := it ->> 'field';
    c  := btrim(regexp_replace(coalesce(it ->> 'canonical', ''), '\s+', ' ', 'g'));
    al := it -> 'aliases';
    r  := left(btrim(coalesce(it ->> 'reason', '')), 300);
    cf := coalesce(nullif(it ->> 'confidence', ''), 'medium');
    if f not in ('customer', 'sv', 'port', 'nm') or cf not in ('high', 'medium', 'low') then continue; end if;
    if length(c) not between 1 and 120 then continue; end if;
    if jsonb_typeof(coalesce(al, 'null'::jsonb)) <> 'array' or jsonb_array_length(al) not between 1 and 10 then continue; end if;
    arr := '{}'; bad := false;
    for a in select btrim(regexp_replace(x, '\s+', ' ', 'g')) from jsonb_array_elements_text(al) x loop
      if length(a) not between 1 and 120 then bad := true; exit; end if;
      if name_norm(a) = name_norm(c) or name_norm(a) = any (select name_norm(y) from unnest(arr) y) then continue; end if;
      arr := arr || a;
    end loop;
    if bad or coalesce(array_length(arr, 1), 0) = 0 then continue; end if;
    if (c || r || array_to_string(arr, ' ')) ~ '@' or (c || r || array_to_string(arr, ' ')) ~* 'https?://' then continue; end if;
    select string_agg(x, '|' order by x) into k from (select name_norm(y) x from unnest(arr || c) y) s;
    insert into public.name_merge_proposals (field, canonical, aliases, key, reason, confidence)
      values (f, c, to_jsonb(arr), k, r, cf)
      on conflict (field, key) do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.name_merge_propose(text, jsonb) from public;
grant execute on function public.name_merge_propose(text, jsonb) to anon, authenticated;

-- ---- 管理者が採用／却下する入口（決めた人と日時は自動で記録） ----
create or replace function public.name_merge_decide(p_id bigint, p_status text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_team_member() or coalesce(get_my_role(), 'member') <> 'admin' then return false; end if;
  if p_status not in ('accepted', 'rejected') then return false; end if;
  update public.name_merge_proposals
     set status = p_status, decided_by = lower(coalesce(auth.jwt() ->> 'email', '')), decided_at = now()
   where id = p_id and status = 'pending';
  return found;
end $$;
revoke all on function public.name_merge_decide(bigint, text) from public, anon;
grant execute on function public.name_merge_decide(bigint, text) to authenticated;

-- ---- 読み取り口（合言葉が必要） ----
-- マスター・別名・詳細（ふりがな・英語名・所属グループ）・案件で使われている表記と件数・これまでの案・「別物」と決めた組を返す。
-- 担当者の名前・メールアドレス・金額などは返さない。
create or replace function public.name_merge_export(p_token text, p_limit int default 800)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  lim int := greatest(least(coalesce(p_limit, 800), 2000), 1);
  dis jsonb := '[]'::jsonb;
begin
  if not name_token_ok(p_token) then return '{}'::jsonb; end if;
  if to_regclass('public.drift_log') is not null then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object('field', field, 'a', alias, 'b', canonical, 'kind', kind)), '[]'::jsonb)
        from public.drift_log
       where kind in ('dismiss', 'undo') and field in ('customer', 'sv', 'port', 'nm')
         and coalesce(note, '') not like 'snooze:%'
    $q$ into dis;
  end if;
  return jsonb_build_object(
    'masters', coalesce((select jsonb_agg(jsonb_build_object('field', field, 'value', value) order by field, value)
                         from (select distinct field, value from public.master_votes
                               where field in ('customer', 'sv', 'port', 'nm')) m), '[]'::jsonb),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('field', field, 'canonical', canonical, 'aliases', aliases) order by field, canonical)
                        from public.synonym_groups where field in ('customer', 'sv', 'port', 'nm')), '[]'::jsonb),
    'details', coalesce((select jsonb_agg(jsonb_build_object('field', field, 'value', value,
                           'furigana', coalesce(details ->> 'furigana', ''), 'enName', coalesce(details ->> 'enName', ''),
                           'group', coalesce(details ->> 'group', ''), 'country', coalesce(details ->> 'country', '')))
                         from public.master_details
                         where field in ('customer', 'sv', 'port', 'nm')
                           and (coalesce(details ->> 'furigana', '') <> '' or coalesce(details ->> 'enName', '') <> ''
                                or coalesce(details ->> 'group', '') <> '' or coalesce(details ->> 'country', '') <> '')), '[]'::jsonb),
    'used', coalesce((select jsonb_agg(jsonb_build_object('field', field, 'value', value, 'count', cnt) order by field, cnt desc)
                      from (select field, value, cnt, row_number() over (partition by field order by cnt desc, value) rn
                              from (select field, value, count(*) cnt from (
                                      select 'customer' field, btrim(customer) value from public.quote_presets
                                      union all
                                      select 'port', btrim(x) from public.quote_presets, unnest(string_to_array(coalesce(pol, '') || ',' || coalesce(pod, ''), ',')) x
                                      union all
                                      select 'sv', btrim(x) from public.quote_presets, unnest(string_to_array(coalesce(carrier, ''), ',')) x
                                      union all
                                      select 'sv', btrim(r -> 'cells' ->> 2) from public.quote_presets q,
                                             jsonb_array_elements(case when jsonb_typeof(q.data -> 'rows') = 'array' then q.data -> 'rows' else '[]'::jsonb end) r
                                       where q.data ->> '_rowFormat' = 'v3-mixed-rows' and r ->> '_type' = 'data'
                                      union all
                                      select 'nm', btrim(regexp_replace(r -> 'cells' ->> 4, '^\*+', '')) from public.quote_presets q,
                                             jsonb_array_elements(case when jsonb_typeof(q.data -> 'rows') = 'array' then q.data -> 'rows' else '[]'::jsonb end) r
                                       where q.data ->> '_rowFormat' = 'v3-mixed-rows' and r ->> '_type' = 'data'
                                    ) u
                                    where coalesce(value, '') <> '' and length(value) <= 120
                                    group by field, value) g) t
                      where rn <= lim), '[]'::jsonb),
    'proposals', coalesce((select jsonb_agg(jsonb_build_object('field', field, 'canonical', canonical, 'aliases', aliases, 'status', status) order by created_at desc)
                           from public.name_merge_proposals), '[]'::jsonb),
    'dismissed', dis
  );
end $$;
revoke all on function public.name_merge_export(text, int) from public;
grant execute on function public.name_merge_export(text, int) to anon, authenticated;
