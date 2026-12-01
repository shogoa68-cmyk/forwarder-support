-- ============================================================
-- 📰 業界ニュース分析（業界紙の記事の要約・分類・トレンド）の保存先
--
-- ・記事の本文・要約はこの表にだけ置く（公開リポジトリには入れない）。読めるのはログイン中のチームメンバーだけ（RLS）。
-- ・書き込むのは毎朝の自動取り込み（Claude の予約した作業）だけ：合言葉（トークン）つきの関数 news_ingest を通す。
--   画面（メンバー）からは書けない。管理者だけが記事を消せる。
-- ・org_id は「どの会社のデータか」の欄（いまは空＝この会社だけ）。将来、複数の会社で使う（マルチテナント）ときに使う。
-- ・何度流しても安全（冪等）。実行前に下の '<長いランダム文字列>' を 32 文字以上の値に置き換えること。
--   同じ値を、取り込みを動かす Claude の作業環境に登録する（ネットワークの秘密＝ヘッダー x-news-token・または環境変数 NEWS_INGEST_TOKEN。コミットしない）。
-- 手順は docs/業界ニュース分析-セットアップ.md
-- ============================================================
create extension if not exists pgcrypto;

create table if not exists public.news_articles (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid,                                   -- 将来のマルチテナント用（いまは null）
  source      text not null default 'jmd',            -- 業界紙の種類（jmd＝日本海事新聞）
  file_id     text not null,                          -- 元の PDF の Google ドライブの id（同じ記事を二重に入れないため）
  pub_date    date not null,                          -- 掲載日
  edition     text not null default '',               -- 例：デイリー版1面
  section     text not null default '',               -- 例：コンテナ
  title       text not null check (length(btrim(title)) > 0),
  summary     text not null default '',               -- 3 行まとめ（改行区切り）
  points      jsonb not null default '[]'::jsonb,     -- 要点（文字の配列）
  sales_angle text not null default '',               -- 営業で何に効くか（ひと言）
  importance  smallint not null default 2 check (importance between 1 and 3),   -- 3＝要注目
  topics      text[] not null default '{}',           -- テーマ（運賃・市況／航路・サービス／港湾・ターミナル…）
  companies   text[] not null default '{}',           -- 会社名（船会社・フォワーダー・荷主など）
  ports       text[] not null default '{}',           -- 港・空港
  routes      text[] not null default '{}',           -- 航路（例：日本―ベトナム）
  regions     text[] not null default '{}',           -- 地域（例：東南アジア）
  body        text not null default '',               -- 本文（質問に答えるときの根拠に使う）
  url         text not null default '',               -- 記事の URL（業界紙のサイト）
  drive_url   text not null default '',               -- 元の PDF の場所（ドライブ）
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists news_articles_uniq
  on public.news_articles (coalesce(org_id, '00000000-0000-0000-0000-000000000000'::uuid), source, file_id);
create index if not exists news_articles_date on public.news_articles (pub_date desc);
-- 記事の中の運賃・指数の数字（💹 運賃チャート用・2026-11 追加）：[{name, route, value, unit, date, change, note}]
alter table public.news_articles add column if not exists metrics jsonb not null default '[]'::jsonb;

create table if not exists public.news_digests (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid,
  source     text not null default 'jmd',
  pub_date   date not null,
  headline   text not null default '',                -- その日のひと言
  bullets    jsonb not null default '[]'::jsonb,      -- その日の要点（文字の配列）
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists news_digests_uniq
  on public.news_digests (coalesce(org_id, '00000000-0000-0000-0000-000000000000'::uuid), source, pub_date);

alter table public.news_articles enable row level security;
alter table public.news_digests  enable row level security;
revoke all on public.news_articles, public.news_digests from anon, authenticated;
grant select on public.news_articles, public.news_digests to authenticated;
grant delete on public.news_articles, public.news_digests to authenticated;

drop policy if exists news_articles_read on public.news_articles;
create policy news_articles_read on public.news_articles for select to authenticated using (public.is_team_member());
drop policy if exists news_articles_admin_delete on public.news_articles;
create policy news_articles_admin_delete on public.news_articles for delete to authenticated using (public.get_my_role() = 'admin');
drop policy if exists news_digests_read on public.news_digests;
create policy news_digests_read on public.news_digests for select to authenticated using (public.is_team_member());
drop policy if exists news_digests_admin_delete on public.news_digests;
create policy news_digests_admin_delete on public.news_digests for delete to authenticated using (public.get_my_role() = 'admin');

-- ---------- 合言葉（誰も直接読めない表） ----------
create table if not exists public.news_ingest_keys (
  id    int primary key default 1,
  token text not null,
  constraint news_ingest_single_row check (id = 1)
);
alter table public.news_ingest_keys enable row level security;   -- ポリシー無し＝誰も直接読めない
revoke all on public.news_ingest_keys from anon, authenticated;
insert into public.news_ingest_keys (id, token) values (1, '<長いランダム文字列>')
  on conflict (id) do update set token = excluded.token
    where excluded.token not like '<%';   -- 置き換え忘れで流し直しても、使っている合言葉を消さない

-- 合言葉は、引数 p_token か、リクエストのヘッダー x-news-token のどちらかで受け取る
-- （Claude のクラウド環境の「ネットワークの秘密」にすると、作業する側に値を見せずに、通信の途中でヘッダーを付けてもらえる）
create or replace function public.news_token_ok(p_token text) returns boolean
language plpgsql security definer stable set search_path = public as $$
declare t text := nullif(btrim(coalesce(p_token, '')), ''); h text;
begin
  if t is null then
    begin h := current_setting('request.headers', true)::json ->> 'x-news-token'; exception when others then h := null; end;
    t := nullif(btrim(coalesce(h, '')), '');
  end if;
  if t is null then return false; end if;
  return coalesce((select token = t and length(token) >= 32 and token not like '<%' from public.news_ingest_keys where id = 1), false);
end $$;
revoke all on function public.news_token_ok(text) from public, anon, authenticated;

-- 文字の配列を整える（空・重複を除き、長さと数を切る）
create or replace function public.news_text_arr(p jsonb, p_max int, p_len int) returns text[]
language sql immutable as $$
  select coalesce(array_agg(v order by o), '{}') from (
    select v, o from (
      select distinct on (lower(v)) v, o from (
        select left(btrim(e), p_len) as v, o from jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality as t(e, o)
      ) a where v <> '' order by lower(v), o
    ) b order by o limit greatest(p_max, 0)
  ) c
$$;

-- ---------- 取り込み（記事と、日ごとのまとめ） ----------
-- p_articles: [{file_id, pub_date, edition, section, title, summary, points[], sales_angle, importance, topics[], companies[], ports[], routes[], regions[], body, url, drive_url}]
-- p_digests : [{pub_date, headline, bullets[]}]
-- 同じ file_id の記事は上書き（解析し直したとき）。1 回 100 件まで。返す：{ok, articles, digests, skipped}
-- 運賃・指数の数字を整える：オブジェクトで、名前があり、値が数値のものだけ・12 件まで・文字は短く切る
create or replace function public.news_metrics_arr(p jsonb) returns jsonb language sql immutable as $f$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'name', left(btrim(m->>'name'), 40), 'route', left(coalesce(m->>'route', ''), 60),
      'value', (m->>'value')::numeric, 'unit', left(coalesce(m->>'unit', ''), 20),
      'date', case when coalesce(m->>'date', '') ~ '^\d{4}-\d{2}-\d{2}$' then m->>'date' end,
      'change', case when coalesce(m->>'change', '') ~ '^-?\d+(\.\d+)?$' then (m->>'change')::numeric end,
      'note', nullif(left(coalesce(m->>'note', ''), 80), ''))) order by i), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality x(m, i)
  where i <= 12 and jsonb_typeof(m) = 'object' and coalesce(btrim(m->>'name'), '') <> ''
    and coalesce(m->>'value', '') ~ '^-?\d+(\.\d+)?$'
$f$;

create or replace function public.news_ingest(p_token text, p_articles jsonb default '[]'::jsonb, p_digests jsonb default '[]'::jsonb, p_source text default 'jmd')
returns jsonb language plpgsql security definer set search_path = public as $$
declare a jsonb; d jsonb; n_a int := 0; n_d int := 0; n_skip int := 0; src text;
begin
  if not public.news_token_ok(p_token) then return jsonb_build_object('ok', false, 'error', 'token'); end if;
  src := left(coalesce(nullif(btrim(p_source), ''), 'jmd'), 20);
  if jsonb_typeof(p_articles) <> 'array' or jsonb_typeof(p_digests) <> 'array' then return jsonb_build_object('ok', false, 'error', 'shape'); end if;
  if jsonb_array_length(p_articles) > 100 or jsonb_array_length(p_digests) > 60 then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
  for a in select * from jsonb_array_elements(p_articles) loop
    if coalesce(btrim(a->>'file_id'), '') = '' or coalesce(btrim(a->>'title'), '') = ''
       or coalesce(a->>'pub_date', '') !~ '^\d{4}-\d{2}-\d{2}$' then n_skip := n_skip + 1; continue; end if;
    insert into public.news_articles as t (source, file_id, pub_date, edition, section, title, summary, points, sales_angle, importance,
                                           topics, companies, ports, routes, regions, body, url, drive_url, metrics)
    values (src, left(btrim(a->>'file_id'), 200), (a->>'pub_date')::date, left(coalesce(a->>'edition', ''), 60), left(coalesce(a->>'section', ''), 40),
            left(btrim(a->>'title'), 300), left(coalesce(a->>'summary', ''), 1200),
            to_jsonb(public.news_text_arr(a->'points', 8, 300)), left(coalesce(a->>'sales_angle', ''), 400),
            least(greatest(coalesce(nullif(a->>'importance', '')::int, 2), 1), 3),
            public.news_text_arr(a->'topics', 6, 30), public.news_text_arr(a->'companies', 20, 80), public.news_text_arr(a->'ports', 20, 60),
            public.news_text_arr(a->'routes', 10, 80), public.news_text_arr(a->'regions', 10, 40),
            left(coalesce(a->>'body', ''), 20000), left(coalesce(a->>'url', ''), 500), left(coalesce(a->>'drive_url', ''), 500),
            public.news_metrics_arr(a->'metrics'))
    on conflict (coalesce(org_id, '00000000-0000-0000-0000-000000000000'::uuid), source, file_id) do update set
      pub_date = excluded.pub_date, edition = excluded.edition, section = excluded.section, title = excluded.title, summary = excluded.summary,
      points = excluded.points, sales_angle = excluded.sales_angle, importance = excluded.importance, topics = excluded.topics,
      companies = excluded.companies, ports = excluded.ports, routes = excluded.routes, regions = excluded.regions,
      body = case when excluded.body <> '' then excluded.body else t.body end,
      url = excluded.url, drive_url = excluded.drive_url,
      metrics = case when jsonb_array_length(excluded.metrics) > 0 then excluded.metrics else t.metrics end, updated_at = now();
    n_a := n_a + 1;
  end loop;
  for d in select * from jsonb_array_elements(p_digests) loop
    if coalesce(d->>'pub_date', '') !~ '^\d{4}-\d{2}-\d{2}$' then n_skip := n_skip + 1; continue; end if;
    insert into public.news_digests as t (source, pub_date, headline, bullets)
    values (src, (d->>'pub_date')::date, left(coalesce(d->>'headline', ''), 300), to_jsonb(public.news_text_arr(d->'bullets', 8, 300)))
    on conflict (coalesce(org_id, '00000000-0000-0000-0000-000000000000'::uuid), source, pub_date) do update set
      headline = excluded.headline, bullets = excluded.bullets, updated_at = now();
    n_d := n_d + 1;
  end loop;
  return jsonb_build_object('ok', true, 'articles', n_a, 'digests', n_d, 'skipped', n_skip);
end $$;
revoke all on function public.news_ingest(text, jsonb, jsonb, text) from public;
grant execute on function public.news_ingest(text, jsonb, jsonb, text) to anon, authenticated;

-- ---------- 取り込み済みの確認（同じ PDF を二度読まないため） ----------
-- 返す：{ok, files:[file_id], digests:[pub_date]}（p_since 以降の掲載日の分）
create or replace function public.news_known(p_token text, p_since date default null, p_source text default 'jmd')
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.news_token_ok(p_token) then return jsonb_build_object('ok', false, 'error', 'token'); end if;
  return jsonb_build_object('ok', true,
    'files', coalesce((select jsonb_agg(file_id order by file_id) from public.news_articles
                       where source = coalesce(nullif(btrim(p_source), ''), 'jmd') and (p_since is null or pub_date >= p_since)), '[]'::jsonb),
    'digests', coalesce((select jsonb_agg(pub_date::text order by pub_date) from public.news_digests
                         where source = coalesce(nullif(btrim(p_source), ''), 'jmd') and (p_since is null or pub_date >= p_since)), '[]'::jsonb));
end $$;
revoke all on function public.news_known(text, date, text) from public;
grant execute on function public.news_known(text, date, text) to anon, authenticated;

-- ---------- 古い本文の掃除（任意） ----------
-- 本文は質問の根拠にしか使わないので、1 年より前の本文は消して容量を節約する（要約・タグは残る）。
create or replace function public.news_purge_bodies(p_keep_days int default 365) returns int
language sql security definer set search_path = public as $$
  with u as (update public.news_articles set body = '' where body <> '' and pub_date < current_date - p_keep_days returning 1) select count(*)::int from u
$$;
revoke all on function public.news_purge_bodies(int) from public, anon, authenticated;
-- pg_cron がある場合（任意）：毎月 1 日に掃除
-- select cron.schedule('news-purge-bodies', '0 3 1 * *', $$select public.news_purge_bodies(365)$$);
