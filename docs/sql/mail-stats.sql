-- ============================================================
-- 📨 メールの統計（グループメールの受信・送信の「要点」だけを記録する）
--
-- ・Supabase の SQL Editor で実行する（何度流しても安全）。
-- ・画面は「📂 その他 → 📨 メールの統計」（js/mail-stats.js）。Outlook（Excel Power Query）で
--   書き出した CSV を画面で読み、要点だけをここへ送る。
-- ・保存するのは「要点」だけ：日時・受信／送信・相手のドメイン・CC の人数・件名から取り出した番号
--   （B/L・ブッキング・コンテナ・基幹 REF#）・分類項目・どの取り込み先（グループメール）か。
--   メールの ID とスレッドの ID は、画面でハッシュ（SHA-256）にしてから送る（元の値は残さない）。
-- ・保存しないもの：本文・件名そのもの・メールアドレス・人の名前・添付ファイル。
--   書き込みの関数（mail_log_import）でも、@・空白・長すぎる値を受け付けない。
-- ・読める＝チームメンバー全員／書く＝メンバー（閲覧のみは不可・関数からだけ）／消す＝管理者（関数からだけ）。
-- ・org_id は将来のマルチテナント用（いまは null）。
-- ============================================================
create table if not exists public.mail_log (
  id            bigserial primary key,
  org_id        uuid,
  msg_hash      text not null unique check (msg_hash ~ '^[0-9a-f]{64}$'),
  conv_hash     text not null default '' check (conv_hash = '' or conv_hash ~ '^[0-9a-f]{64}$'),
  mailbox       text not null check (length(btrim(mailbox)) between 1 and 60),
  received_at   timestamptz not null,
  direction     text not null check (direction in ('in', 'out')),
  sender_domain text not null default '' check (sender_domain = '' or sender_domain = 'internal' or sender_domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  cc_count      integer not null default 0 check (cc_count between 0 and 500),
  keys          text[] not null default '{}' check (cardinality(keys) <= 10),
  categories    text[] not null default '{}' check (cardinality(categories) <= 5),
  imported_by   text not null default '',
  imported_at   timestamptz not null default now()
);
create index if not exists mail_log_box_time on public.mail_log (mailbox, received_at);
create index if not exists mail_log_conv on public.mail_log (conv_hash);

alter table public.mail_log enable row level security;
revoke all on public.mail_log from anon, authenticated;
grant select on public.mail_log to authenticated;

drop policy if exists mail_log_read on public.mail_log;
create policy mail_log_read on public.mail_log for select to authenticated
  using (public.is_team_member());

-- 取り込み（1 回 1000 件まで）。同じメール（msg_hash）は 1 件にまとめ、分類項目・スレッドが新しく分かったら書き足す。
--   p_items: [{ m: msg_hash, c: conv_hash, b: mailbox, t: 日時(ISO), d: 'in'|'out', s: ドメイン, n: CC の人数, k: [番号], g: [分類] }]
--   返す：{ ok, added, updated, skipped }（skipped＝形の合わない行。理由は返さない＝中身を出さない）
create or replace function public.mail_log_import(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me text := lower(coalesce(auth.jwt() ->> 'email', ''));
  it jsonb; v_m text; v_c text; v_b text; v_t timestamptz; v_d text; v_s text; v_n int;
  v_k text[]; v_g text[]; x text; added int := 0; updated int := 0; skipped int := 0; was boolean;
begin
  if not public.is_team_member() or me = '' then return jsonb_build_object('ok', false, 'error', 'member'); end if;
  if coalesce(public.get_my_role(), 'member') = 'viewer' then return jsonb_build_object('ok', false, 'error', 'viewer'); end if;
  if jsonb_typeof(p_items) is distinct from 'array' then return jsonb_build_object('ok', false, 'error', 'bad'); end if;
  if jsonb_array_length(p_items) > 1000 then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
  for it in select * from jsonb_array_elements(p_items) loop
    begin
      v_m := lower(coalesce(it ->> 'm', ''));
      v_c := lower(coalesce(it ->> 'c', ''));
      v_b := btrim(coalesce(it ->> 'b', ''));
      v_d := coalesce(it ->> 'd', '');
      v_s := lower(btrim(coalesce(it ->> 's', '')));
      v_n := coalesce((it ->> 'n')::int, 0);
      v_t := (it ->> 't')::timestamptz;
      v_k := coalesce(array(select upper(btrim(e)) from jsonb_array_elements_text(coalesce(it -> 'k', '[]'::jsonb)) e where btrim(e) <> ''), '{}');
      v_g := coalesce(array(select btrim(e) from jsonb_array_elements_text(coalesce(it -> 'g', '[]'::jsonb)) e where btrim(e) <> ''), '{}');
      -- 形の確認（メールアドレス・空白・長い文を入れさせない）
      if v_m !~ '^[0-9a-f]{64}$' or (v_c <> '' and v_c !~ '^[0-9a-f]{64}$')
         or length(v_b) not between 1 and 60 or v_b ~ '@'
         or v_d not in ('in', 'out') or v_t is null
         or v_t > now() + interval '1 day' or v_t < now() - interval '3 years'
         or v_n not between 0 and 500
         or cardinality(v_k) > 10 or cardinality(v_g) > 5
      then skipped := skipped + 1; continue; end if;
      if v_s <> '' and v_s <> 'internal' and v_s !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' then skipped := skipped + 1; continue; end if;
      foreach x in array v_k loop
        if x !~ '^[A-Z0-9][A-Z0-9-]{3,29}$' then skipped := skipped + 1; raise exception using errcode = 'P0001', message = 'skip'; end if;
      end loop;
      foreach x in array v_g loop
        if length(x) > 40 or x ~ '@' or x ~ '[[:cntrl:]]' then skipped := skipped + 1; raise exception using errcode = 'P0001', message = 'skip'; end if;
      end loop;
      insert into public.mail_log as l (msg_hash, conv_hash, mailbox, received_at, direction, sender_domain, cc_count, keys, categories, imported_by)
        values (v_m, v_c, v_b, v_t, v_d, v_s, v_n, v_k, v_g, me)
      on conflict (msg_hash) do update set
        conv_hash  = case when l.conv_hash = '' then excluded.conv_hash else l.conv_hash end,
        categories = case when cardinality(excluded.categories) > 0 then excluded.categories else l.categories end,
        keys       = case when cardinality(l.keys) = 0 then excluded.keys else l.keys end
      returning (xmax = 0) into was;
      if was then added := added + 1; else updated := updated + 1; end if;
    exception when sqlstate 'P0001' then null;   -- 形の合わない行は飛ばす（数えるのは上で済み）
    end;
  end loop;
  return jsonb_build_object('ok', true, 'added', added, 'updated', updated, 'skipped', skipped);
end $$;
revoke all on function public.mail_log_import(jsonb) from public, anon;
grant execute on function public.mail_log_import(jsonb) to authenticated;

-- 取り込み先（グループメール）ごとの記録を消す（管理者だけ）。p_mailbox の記録をすべて消す。
create or replace function public.mail_log_delete(p_mailbox text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_team_member() or coalesce(public.get_my_role(), '') <> 'admin' then
    return jsonb_build_object('ok', false, 'error', 'admin');
  end if;
  delete from public.mail_log where mailbox = btrim(coalesce(p_mailbox, ''));
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'deleted', n);
end $$;
revoke all on function public.mail_log_delete(text) from public, anon;
grant execute on function public.mail_log_delete(text) to authenticated;
