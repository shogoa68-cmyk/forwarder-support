-- 💬 案件チャットの「まとめに質問」（ops-mail-in の op 'ask'・2026-12）
-- ai_usage_log の action に 'mailAsk' を足す（使った量を「まとめに質問」として記録するため）。何度流しても同じ結果。
-- 流していなくても動く：そのときは「案件のまとめ」（mailSummary・result が ask_ok など）として数え、月の上限からは漏れない。
alter table public.ai_usage_log drop constraint if exists ai_usage_log_action_check;
alter table public.ai_usage_log add constraint ai_usage_log_action_check check (action in ('read', 'readText', 'ask', 'readCard', 'term', 'readDates', 'readRoute', 'readRemarks', 'readTasks', 'guessHs', 'translateJe', 'readShipDoc', 'readCancel', 'mailAi', 'mailSummary', 'newsAsk', 'factCheck', 'salesPitch', 'readOldQuote', 'webProfile', 'mailAsk'));
