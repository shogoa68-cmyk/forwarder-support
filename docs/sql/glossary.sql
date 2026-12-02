-- ============================================================
-- 📖 用語集（チームで育てる用語の説明）
--
-- ・Supabase の SQL Editor で実行する（何度流しても安全）。
-- ・画面は「📂 その他 → 📖 用語集」と、業界ニュースの記事の中の言葉のリンク（押すと説明が出る）。
-- ・アプリに最初から入っている標準の用語（js/glossary.js の BUILTIN）は表に入れない。
--   この表には、チームで足した用語と、標準の用語を直したもの（同じ名前で上書き）が入る。
-- ・読める＝チームメンバー全員／足す・直す＝メンバー（閲覧のみの人は不可）／消す＝作った本人と管理者。
-- ・作った人・直した人・日時はトリガーがサーバーで決める（画面からごまかせない）。
-- ・org_id は将来のマルチテナント用（いまは null）。
-- ============================================================
create table if not exists public.glossary_terms (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid,
  term        text not null check (length(btrim(term)) between 1 and 60),
  reading     text not null default '' check (length(reading) <= 80),     -- 読み（ひらがな）・英語の正式名
  aliases     jsonb not null default '[]'::jsonb,                          -- 別の書き方（文字の配列・記事の中で見つける言葉）
  category    text not null default '' check (length(category) <= 30),
  short       text not null check (length(btrim(short)) between 1 and 200), -- ひと言の説明（記事の中の吹き出しに出る）
  body        text not null default '' check (length(body) <= 3000),      -- くわしい説明
  no_link     boolean not null default false,                              -- true＝記事の中ではリンクにしない
  created_by  text not null default '',
  updated_by  text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists glossary_terms_term on public.glossary_terms (lower(btrim(term)));

create or replace function public.glossary_terms_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
declare me text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if jsonb_typeof(new.aliases) is distinct from 'array' then new.aliases := '[]'::jsonb; end if;
  new.term := btrim(new.term);
  if tg_op = 'INSERT' then
    new.created_by := me; new.created_at := now();
  else
    new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  new.updated_by := me; new.updated_at := now();
  return new;
end; $$;
drop trigger if exists glossary_terms_stamp on public.glossary_terms;
create trigger glossary_terms_stamp before insert or update on public.glossary_terms
  for each row execute function public.glossary_terms_stamp();

alter table public.glossary_terms enable row level security;
revoke all on public.glossary_terms from anon, authenticated;
grant select, insert, update, delete on public.glossary_terms to authenticated;

drop policy if exists glossary_terms_read on public.glossary_terms;
create policy glossary_terms_read on public.glossary_terms for select to authenticated
  using (public.is_team_member());
drop policy if exists glossary_terms_insert on public.glossary_terms;
create policy glossary_terms_insert on public.glossary_terms for insert to authenticated
  with check (public.is_team_member() and coalesce(public.get_my_role(), 'member') <> 'viewer');
drop policy if exists glossary_terms_update on public.glossary_terms;
create policy glossary_terms_update on public.glossary_terms for update to authenticated
  using (public.is_team_member() and coalesce(public.get_my_role(), 'member') <> 'viewer')
  with check (public.is_team_member() and coalesce(public.get_my_role(), 'member') <> 'viewer');
drop policy if exists glossary_terms_delete on public.glossary_terms;
create policy glossary_terms_delete on public.glossary_terms for delete to authenticated
  using (public.is_team_member() and (created_by = lower(coalesce(auth.jwt() ->> 'email', '')) or coalesce(public.get_my_role(), 'member') = 'admin'));
