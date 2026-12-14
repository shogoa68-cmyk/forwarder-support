-- ============================================================
-- 🧹 古いファイルの自動削除（お掃除係）
--
-- なぜ：このプロジェクトでは SQL から storage.objects を直接消せない（Supabase の決まり）。
--       そのため、以前の pg_cron の削除 4 つ（purge-quote-attachments／purge-feedback-attachments／
--       purge-ops-files／purge-quote-temp-files）は毎回失敗し、何も消えていなかった。
-- どうする：SQL は「消す候補を探す」だけにして、実際に消すのは Edge Function storage-purge（Storage の API）。
--       pg_cron ＋ pg_net で、その関数を 1 時間に 1 回呼ぶ。
--
-- 実行の前に（docs/古いファイルの自動削除.md の手順）：
--   ・Edge Function storage-purge を置く（Verify JWT はオフ）
--   ・Database → Extensions で pg_cron と pg_net をオン
--   ・合言葉（データベースの中で作る＝人の目に触れない）と、プロジェクトの URL を Vault に入れる（1 回だけ。このファイルには書かない）：
--       select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'storage_purge_secret');
--       select vault.create_secret('https://<project-ref>.supabase.co', 'storage_purge_url');
-- 何度流しても安全（同じ名前の関数・予約は入れ直す）。
-- ============================================================

-- 1) 消す候補を探す（読むだけ。古い順に p_limit 件まで）
create or replace function public.storage_purge_pick(p_limit integer default 200)
returns table (bucket_id text, name text)
language sql stable security definer set search_path = public, storage as $$
  select o.bucket_id, o.name
    from storage.objects o
   where (o.bucket_id = 'quote-attachments'    and o.created_at < now() - interval '14 days')
      or (o.bucket_id = 'feedback-attachments' and o.created_at < now() - interval '90 days')
      or (o.bucket_id = 'ops-files'            and o.created_at < now() - interval '15 minutes'
          and not exists (select 1 from public.ops_files f where f.storage_path = o.name))
      or (o.bucket_id = 'quote-temp'
          and (o.created_at < now() - interval '3 hours 10 minutes'
               or exists (select 1 from public.quote_temp_files f where f.storage_path = o.name and f.expires_at <= now())
               or (o.created_at < now() - interval '15 minutes'
                   and not exists (select 1 from public.quote_temp_files f where f.storage_path = o.name))))
   order by o.created_at
   limit greatest(1, least(coalesce(p_limit, 200), 1000));
$$;

-- 2) 期限切れの表の行を消す（ファイルを消し終えたあとに呼ぶ。消した行の数を返す）
--    ・見積の添付の記録（quote_attachments）……… 14 日を過ぎたもの
--    ・見積の一時ファイルの記録（quote_temp_files）……… 期限が来たもの
create or replace function public.storage_purge_rows()
returns integer
language plpgsql security definer set search_path = public as $$
declare n1 integer := 0; n2 integer := 0;
begin
  if to_regclass('public.quote_attachments') is not null then
    delete from public.quote_attachments where created_at < now() - interval '14 days';
    get diagnostics n1 = row_count;
  end if;
  if to_regclass('public.quote_temp_files') is not null then
    delete from public.quote_temp_files where expires_at <= now();
    get diagnostics n2 = row_count;
  end if;
  return n1 + n2;
end $$;

-- 2.5) 合言葉の確かめ（お掃除係の関数が、Secrets に合言葉を置いていないときに使う）
--      Vault の storage_purge_secret と同じなら true・違えば false・Vault に無い（24 文字未満）なら null
create or replace function public.storage_purge_check(p_secret text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  select decrypted_secret into v from vault.decrypted_secrets where name = 'storage_purge_secret';
  if v is null or length(v) < 24 then return null; end if;
  return coalesce(p_secret, '') = v;
end $$;

revoke all on function public.storage_purge_check(text) from public, anon, authenticated;
grant execute on function public.storage_purge_check(text) to service_role;
revoke all on function public.storage_purge_pick(integer) from public, anon, authenticated;
revoke all on function public.storage_purge_rows() from public, anon, authenticated;
-- このプロジェクトは service_role への既定の権限が外れているため、明示する
grant execute on function public.storage_purge_pick(integer) to service_role;
grant execute on function public.storage_purge_rows() to service_role;

-- 3) お掃除係を呼ぶ（Vault の合言葉と URL が無いときは何もしない）
create or replace function public.storage_purge_call()
returns void language plpgsql security definer set search_path = public as $f$
declare v_url text; v_secret text;
begin
  select decrypted_secret into v_url    from vault.decrypted_secrets where name = 'storage_purge_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'storage_purge_secret';
  if v_url is null or v_secret is null then
    raise notice 'Vault に storage_purge_url / storage_purge_secret がありません（お掃除は飛ばします）';
    return;
  end if;
  perform net.http_post(
    url     := rtrim(v_url, '/') || '/functions/v1/storage-purge',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-purge-secret', v_secret),
    body    := '{}'::jsonb,
    timeout_milliseconds := 120000);
end $f$;
revoke all on function public.storage_purge_call() from public, anon, authenticated;

-- 4) 予約の入れ替え：失敗していた 4 つを外し、お掃除係を 1 時間に 1 回（毎時 23 分）呼ぶ
do $$
declare j text;
begin
  foreach j in array array['purge-quote-attachments', 'purge-feedback-attachments', 'purge-ops-files', 'purge-quote-temp-files', 'storage-purge'] loop
    perform cron.unschedule(jobid) from cron.job where jobname = j;
  end loop;
  perform cron.schedule('storage-purge', '23 * * * *', $c$select public.storage_purge_call();$c$);
exception when others then
  raise notice '予約は未設定です（pg_cron・pg_net をオンにしてから、もう一度流してください）：%', sqlerrm;
end $$;

-- 確かめ方：
--   select jobname, schedule, active from cron.job order by jobname;           -- storage-purge が 1 つ・古い 4 つが無い
--   select public.storage_purge_call();                                        -- いますぐ 1 回呼ぶ
--   select status_code, content from net._http_response order by created desc limit 3;   -- 200 と {"ok":true,...}
-- 止めるとき：select cron.unschedule('storage-purge');
