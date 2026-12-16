-- ============================================================
-- 🌏 代理店（2026-12）：マスターに「お客様・サブコン」と並ぶ 3 つ目の種類 'agent' を足す
--   ・マスターの種類（field）を決まった値だけに絞っている 6 つの表の決まり（CHECK）に 'agent' を足す
--     （マスターの登録そのもの＝master_votes・申請＝master_requests には決まりが無いので、そのままで入る）
--   ・サブコンから代理店へ移すとき（js/master-agent.js［🌏 代理店へ移す］）に、
--     添付ファイルとニュースの種類も移す関数 master_move_kind（管理者だけ）
--   何度流しても同じ結果になる（drop constraint if exists → add）
-- ============================================================

alter table public.master_attachments drop constraint if exists master_attachments_field_check;
alter table public.master_attachments add constraint master_attachments_field_check
  check (field = any (array['customer','nm','sv','carrier','port','agent']));

alter table public.synonym_groups drop constraint if exists synonym_groups_field_check;
alter table public.synonym_groups add constraint synonym_groups_field_check
  check (field = any (array['sv','nm','customer','port','un','carrier','agent']));

alter table public.alias_rules drop constraint if exists alias_rules_field_check;
alter table public.alias_rules add constraint alias_rules_field_check
  check (field = any (array['sv','nm','un','port','carrier','customer','agent']));

alter table public.master_details drop constraint if exists master_details_field_check;
alter table public.master_details add constraint master_details_field_check
  check (field = any (array['customer','nm','sv','carrier','port','agent']));

alter table public.name_merge_proposals drop constraint if exists name_merge_proposals_field_check;
alter table public.name_merge_proposals add constraint name_merge_proposals_field_check
  check (field = any (array['customer','sv','port','nm','agent']));

alter table public.master_news drop constraint if exists master_news_field_check;
alter table public.master_news add constraint master_news_field_check
  check (field = any (array['sv','customer','other','agent']));

-- マスターの種類の付け替え（添付ファイル・ニュース）。お客様・サブコン・代理店のどの向きにも（2026-12 にお客様も足した）。管理者だけ。動かした件数を返す
create or replace function public.master_move_kind(p_from text, p_to text, p_value text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare n_att int := 0; n_news int := 0;
begin
  if not (public.is_team_member() and public.get_my_role() = 'admin') then
    raise exception 'admin only';
  end if;
  if p_from not in ('sv','agent','customer') or p_to not in ('sv','agent','customer') or p_from = p_to or coalesce(trim(p_value), '') = '' then
    raise exception 'bad args';
  end if;
  update public.master_attachments set field = p_to where field = p_from and value = p_value;
  get diagnostics n_att = row_count;
  update public.master_news set field = p_to where field = p_from and name = p_value;
  get diagnostics n_news = row_count;
  return jsonb_build_object('attachments', n_att, 'news', n_news);
end;
$$;

revoke all on function public.master_move_kind(text, text, text) from public, anon;
grant execute on function public.master_move_kind(text, text, text) to authenticated;
