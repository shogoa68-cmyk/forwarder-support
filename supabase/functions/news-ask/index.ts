// ============================================================
// 📰 業界ニュース分析：集めた業界紙の記事に質問する Edge Function（Supabase / Deno）
//
// 役目：メンバーのブラウザと Claude API の間に立つ窓口（作りは ai-trainer と同じ）。
//   ・API の鍵（ANTHROPIC_API_KEY）はここだけが持つ（ブラウザ・リポジトリには置かない）
//   ・画面から受け取るのは「質問・直前のやりとり・根拠にしたい記事の id」だけ。記事の中身は、ここでログイン中の人の権限（RLS）で読む
//     （画面が記事の中身を書き換えて渡せないように）
//   ・質問と答え・トークン（AI が読んだ・書いた量）・料金の目安は、表 news_questions に保存する（docs/sql/news-questions.sql）。
//     書くのはここだけ（サーバーの鍵 SUPABASE_SERVICE_ROLE_KEY）。表が無いときは保存せずに答えだけ返す。記録（ログ）には件数と文字数だけ
//   ・ログイン済みのチームメンバーだけが使える
//
// 呼び方（POST・JSON・Authorization: Bearer <ログイン中のアクセストークン>）
//   {action:'status'} → {ok, ready, reason, model}
//   {action:'ask', question, history:[{role,text}], ids:[記事の id]} → {ok, answer, sources:[id], followups:[文], usage:{…トークン・料金}, saved, qid}
//   {action:'term', term, context, cats:[分類]} → {ok, draft:{reading, short, body, category, confidence, note}, usage, logged}
//     📖 用語集の説明の下書き（保存はしない。使った量だけ ai_usage_log に残す＝docs/sql/ai-usage.sql）
//
// 必要な「秘密の設定」（supabase secrets set …・リポジトリには絶対に書かない）
//   ANTHROPIC_API_KEY  … Claude API の鍵（AI OCR・AI トレーナーと同じ鍵でよい）
//   NEWS_ASK_ENABLED   … 1 にすると使える
//   NEWS_ASK_MODEL     … 省略時は claude-opus-5-5
//   NEWS_ASK_ALLOWED_ORIGINS … 画面を公開している URL（カンマ区切り。未設定なら AI_OCR_ALLOWED_ORIGINS、それも無ければ localhost だけ）
// 手順は docs/業界ニュース分析-セットアップ.md
// ============================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import Anthropic from 'npm:@anthropic-ai/sdk';
import { limitsOf, overBudget, type OverBudget, askUsageRow, spendLimitOf, termModel, canFallback, allowRate, buildMessages, buildTermMessages, checkAsk, checkTerm, cleanAnswer, cleanTerm, isOriginAllowed, OUTPUT_SCHEMA, parseOrigins, questionRow, readiness, SYSTEM_PROMPT, TERM_PROMPT, TERM_SCHEMA, termUsageRow, usageOf } from './logic.ts';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const rateLog = new Map<string, number[]>();

function corsFor(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const raw = Deno.env.get('NEWS_ASK_ALLOWED_ORIGINS') || Deno.env.get('AI_OCR_ALLOWED_ORIGINS');
  const ok = isOriginAllowed(origin, parseOrigins(raw));
  return {
    'Access-Control-Allow-Origin': ok ? origin : 'null',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsFor(req), 'Content-Type': 'application/json' } });
const fail = (req: Request, status: number, code: string, message: string) => json(req, { ok: false, error: code, message }, status);

// deno-lint-ignore no-explicit-any
async function authUser(req: Request): Promise<{ email: string; client: any } | null> {
  const auth = req.headers.get('authorization') ?? '';
  if (!auth.toLowerCase().startsWith('bearer ')) return null;
  const userClient = createClient(SB_URL, SB_ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data, error } = await userClient.auth.getUser(auth.slice(7));
  if (error || !data?.user?.email) return null;
  const { data: isMember, error: e2 } = await userClient.rpc('is_team_member');
  if (e2 || isMember !== true) return null;
  return { email: data.user.email.toLowerCase(), client: userClient };
}

// 💰 人ごと・チームの月の上限を確かめる（app_settings の ai_limits・設定が無い／読めないときは通す）
async function budgetBlock(email: string, opt: { user?: boolean } = {}): Promise<OverBudget | null> {
  if (!SB_SERVICE) return null;
  try {
    const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
    const { data, error } = await admin.from('app_settings').select('value').eq('key', 'ai_limits').maybeSingle();
    if (error || !data) return null;
    const lim = limitsOf((data as { value: unknown }).value);
    if (!lim) return null;
    const r = await admin.rpc('ai_usage_budget', { p_email: email === 'auto' ? '' : email });
    if (r.error) return null;
    return overBudget(lim, r.data, email, opt);
  } catch (_e) { return null; }
}
const budgetFail = (req: Request, ob: OverBudget) => {
  console.log(JSON.stringify({ event: 'ai_budget_block', code: ob.code, limit: ob.limit }));   // 人は書かない
  return json(req, { ok: false, error: ob.code, message: ob.message, limit: ob.limit, used: Math.round(ob.used * 100) / 100 }, 403);
};

// 📖 用語集の説明の下書き
async function termDraft(req: Request, body: Record<string, unknown>, email: string, model: string): Promise<Response> {
  const chk = checkTerm(body);
  if (!chk.ok) return fail(req, 400, chk.code, chk.message);
  if (!allowRate(rateLog, email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて頼まれました。1 分ほど待ってからもう一度どうぞ');
  try {
    const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY'), maxRetries: 2 });
    const response = await client.beta.messages.create({
      model,
      max_tokens: 3000,
      ...(canFallback(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),   // Haiku には無い
      output_config: { effort: 'low', format: { type: 'json_schema', schema: TERM_SCHEMA } },
      system: TERM_PROMPT,
      messages: buildTermMessages(chk.ask),
    } as never);
    // deno-lint-ignore no-explicit-any
    const r = response as any;
    const usage = usageOf(r, model);
    let logged = false;
    if (SB_SERVICE) {
      try {
        const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
        const row = termUsageRow(usage, email);
        if (r.stop_reason !== 'end_turn' && r.stop_reason) row.result = String(r.stop_reason).slice(0, 20);
        const { error } = await admin.from('ai_usage_log').insert(row);
        logged = !error;
      } catch (_e) { /* 記録できなくても下書きは返す */ }
    }
    if (r.stop_reason === 'refusal') return json(req, { ok: false, error: 'refused', message: 'この言葉の下書きは作れませんでした。自分で書いてください', usage, logged }, 422);
    if (r.stop_reason === 'max_tokens') return json(req, { ok: false, error: 'too_long', message: '下書きが長くなりすぎました。もう一度どうぞ', usage, logged }, 422);
    const text = (r.content || []).filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join('');
    let parsed: unknown = null;
    try { parsed = JSON.parse(text); } catch (_e) { return json(req, { ok: false, error: 'bad_output', message: '下書きの形が正しくありませんでした。もう一度どうぞ', usage, logged }, 502); }
    console.log(JSON.stringify({ event: 'news_term', tlen: chk.ask.term.length, clen: chk.ask.context.length, tokens: usage.total, logged }));   // 長さと量だけ
    return json(req, { ok: true, draft: cleanTerm(parsed, chk.ask), usage, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }   // 支出上限・残高不足はやり直さない
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI が混み合っています。少し待ってからもう一度どうぞ');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI の鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI でエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsFor(req) });
  if (req.method !== 'POST') return fail(req, 405, 'method', 'POST だけ受け付けます');
  const user = await authUser(req);
  if (!user) return fail(req, 401, 'login', 'ログインしたチームメンバーだけが使えます');
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_e) { return fail(req, 400, 'bad_request', '送られた内容を読めませんでした'); }

  const st = readiness((k) => Deno.env.get(k));
  if (body.action === 'status') return json(req, { ok: true, ready: st.ready, reason: st.reason, model: st.model });
  if (body.action !== 'ask' && body.action !== 'term') return fail(req, 400, 'bad_action', '使えない操作です');
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', '記事への質問はまだ使えない設定です（管理者の設定が必要です）');
  { const ob = await budgetBlock(user.email); if (ob) return budgetFail(req, ob); }   // 💰 月の上限（質問・下書きとも）
  if (body.action === 'term') return termDraft(req, body, user.email, termModel((k) => Deno.env.get(k), st.model));
  const chk = checkAsk(body);
  if (!chk.ok) return fail(req, 400, chk.code, chk.message);
  if (!allowRate(rateLog, user.email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて質問されました。1 分ほど待ってからもう一度どうぞ');

  const { data: rows, error: e3 } = await user.client.from('news_articles')
    .select('id,pub_date,title,summary,points,companies,body').in('id', chk.ask.ids);
  if (e3) return fail(req, 502, 'db', '記事を読めませんでした');
  const articles = (rows || []) as never[];
  if (!articles.length) return fail(req, 404, 'no_articles', '根拠にする記事が見つかりませんでした');

  try {
    const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY'), maxRetries: 2 });
    const response = await client.beta.messages.create({
      model: st.model,
      max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
      system: SYSTEM_PROMPT,
      messages: buildMessages(chk.ask, articles),
    } as never);
    // deno-lint-ignore no-explicit-any
    const r = response as any;
    // 使った量を表 ai_usage_log に残す（失敗しても料金はかかる・記録できなくても答えは返す）
    const usage = usageOf(r, st.model);
    if (SB_SERVICE) {
      try {
        const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
        await admin.from('ai_usage_log').insert(askUsageRow(usage, user.email, r.stop_reason && r.stop_reason !== 'end_turn' ? String(r.stop_reason) : 'ok'));
      } catch (_e) { /* 記録できなくても答えは返す */ }
    }
    if (r.stop_reason === 'refusal') return fail(req, 422, 'refused', 'この質問には答えられませんでした。言葉を変えて聞いてみてください');
    if (r.stop_reason === 'max_tokens') return fail(req, 422, 'too_long', '答えが長くなりすぎました。質問を短くしてみてください');
    const text = (r.content || []).filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join('');
    let parsed: unknown = null;
    try { parsed = JSON.parse(text); } catch (_e) { return fail(req, 502, 'bad_output', '答えの形が正しくありませんでした。もう一度どうぞ'); }
    const out = cleanAnswer(parsed, articles);
    // チームの質問として残す（失敗しても答えは返す）
    let saved = false, qid: string | null = null, saveError = '';
    if (!SB_SERVICE) saveError = 'no_service_key';
    else {
      try {
        const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
        const { data: ins, error: e4 } = await admin.from('news_questions').insert(questionRow(chk.ask, out, usage, user.email)).select('id').single();
        if (!e4 && ins) { saved = true; qid = (ins as { id: string }).id; }
        else saveError = String((e4 && ((e4 as { code?: string }).code || (e4 as { message?: string }).message)) || 'insert_failed').slice(0, 80);
      } catch (e5) { saveError = String((e5 as Error)?.message || 'insert_exception').slice(0, 80); /* 保存できなくても答えは返す */ }
    }
    console.log(JSON.stringify({ event: 'news_ask', qlen: chk.ask.question.length, articles: articles.length, tokens: usage.total, saved, saveError }));   // 件数と長さだけ
    return json(req, { ok: true, ...out, usage, saved, qid, saveError });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }   // 支出上限・残高不足はやり直さない
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI が混み合っています。少し待ってからもう一度どうぞ');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI の鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIConnectionError) return fail(req, 502, 'network', 'AI に接続できませんでした');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI でエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
});
