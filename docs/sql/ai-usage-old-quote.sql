-- 📄 旧フォーマットの見積書を AI で読む（ai-ocr の readOldQuote・2026-12）
-- ai_usage_log の action に 'readOldQuote' を足す（使った量を記録し、人ごと・チームの月の上限に数えるため）。何度流しても同じ結果。
alter table public.ai_usage_log drop constraint if exists ai_usage_log_action_check;
alter table public.ai_usage_log add constraint ai_usage_log_action_check check (action in ('read', 'readText', 'ask', 'readCard', 'term', 'readDates', 'readRoute', 'readRemarks', 'readTasks', 'guessHs', 'translateJe', 'readShipDoc', 'readCancel', 'mailAi', 'mailSummary', 'newsAsk', 'factCheck', 'salesPitch', 'readOldQuote'));
