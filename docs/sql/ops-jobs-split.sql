-- 進行管理：1 つの見積から複数の進行を作れるようにする（分納・2026-12）
-- ops-jobs.sql を実行済みの環境で、これだけ実行すればよい（何度流しても安全）。
-- 以前の「1 つの見積に進行は 1 件だけ」の一意の索引を外し、探すための普通の索引に置き換える。
-- 元に戻す（1 件だけに戻す）ときは、同じ見積に 2 件以上の進行が無いことを確かめてから：
--   drop index if exists public.idx_ops_jobs_preset;
--   create unique index uq_ops_jobs_preset on public.ops_jobs (preset_id) where preset_id is not null;
drop index if exists public.uq_ops_jobs_preset;
create index if not exists idx_ops_jobs_preset on public.ops_jobs (preset_id) where preset_id is not null;
