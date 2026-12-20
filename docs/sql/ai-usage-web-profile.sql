-- 🌐 お客様のホームページから事業・特徴を集める（ai-ocr の webProfile・2026-12）
-- ai_usage_log の action に 'webProfile' を足す（使った量を記録し、人ごと・チームの月の上限に数えるため）。何度流しても同じ結果。
alter table public.ai_usage_log drop constraint if exists ai_usage_log_action_check;
alter table public.ai_usage_log add constraint ai_usage_log_action_check check (action in ('read', 'readText', 'ask', 'readCard', 'term', 'readDates', 'readRoute', 'readRemarks', 'readTasks', 'guessHs', 'translateJe', 'readShipDoc', 'readCancel', 'mailAi', 'mailSummary', 'newsAsk', 'factCheck', 'salesPitch', 'readOldQuote', 'webProfile'));
