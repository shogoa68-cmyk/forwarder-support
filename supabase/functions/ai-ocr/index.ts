// ============================================================
// 📷 AI OCR（見積書の画像から料金の明細を読む）用 Edge Function（Supabase / Deno）
//
// 役目：メンバーのブラウザと Claude API の間に立つ窓口。
//   ・API の鍵（ANTHROPIC_API_KEY）はここだけが持つ（ブラウザ・リポジトリには置かない）
//   ・送られてくるのは、画面で「表だけ切り抜き・社名などを黒塗り」した画像だけ（画面側で JPEG に作り直し、中の隠れた情報は落としてある）
//   ・画像・読み取り結果は保存しない・記録（ログ）にも書かない
//   ・ログイン済みのチームメンバーだけが使える（cp-proxy と同じ確認）
//
// 呼び方（POST・JSON・Authorization: Bearer <ログイン中のアクセストークン>）
//   {action:'status'}                                  → {ok, ready, reason, model}  使える状態か（鍵があるか・使う設定か）
//   {action:'read', image:'<base64>', mediaType:'image/jpeg'} → {ok, rows:[{name,qty,unit,ccy,price,amount,note}], remarks, unreadable}
//   {action:'readText', text:'…'}                       → 同じ形（メール本文などの文を読む。社名・人名・連絡先は画面側で伏せてから送る）
//   {action:'readDates', text:'…', today:'YYYY-MM-DD'} または {action:'readDates', image, mediaType, today}
//      → {ok, items:[{kind,name,start,end,country,lane,amount,dl,note}], unreadable}  お知らせの文・画像から日付を持つ出来事を書き出す（登録は画面で人が確かめてから）
//   {action:'readRemarks', text:'…'} または {action:'readRemarks', image, mediaType}
//      → {ok, items:[{ja,en,kind,audience}], unreadable}  見積・取引条件からリマーク（条件・免責）を書き出す
//   {action:'readRoute', text:'…', today?}              → {ok, route:{incoterms,direction,mode,pol,via,pod,…,pickups,deliveries,cargo,containers,packages,requests,…}}
//      依頼の文から見積のルート・貨物の項目を読む（社名・人名・連絡先は画面側で伏せてから送る）
//   {action:'docCheck', op:'read', kind?:'B/L' など, text:'…'（社名は札にしたもの）か images:[…]（4 ページまで・黒塗りしたもの）, strong?:true（精度の高い AI）} → {ok, doc:{docNo,…,goods[],containers[],total}, model, usage}
//   {action:'docCheck', op:'same', pairs:[{a,b}]（30 組まで）} → {ok, items:[{i, verdict:'same'|'different'|'unsure', reason}], usage}（言いかえが同じ意味か・Haiku）
//   {action:'cardGate'}                                → {ok, gate:true|false|null}  名刺の利用開始の確認がそろっているか（null＝設定の表が無い）
//   {action:'readTasks', text:'…', today:'YYYY-MM-DD'} → {ok, items:[{kind:'deadline'|'task', type, name, date, note}]}（進行管理：メール・メモから作業・締め切りを読む。伏せてから送る）
//   {action:'guessHs', cargo:'…', detail:'…', dir:'export'|'import'|''} → {ok, candidates:[{hs,desc,reason,confidence}], questions, note}
//      貨物名（と人が書いた補足）から HS コードの候補を挙げる（6 桁まで・目安。欄に入れるのは人が選んでから）
//   {action:'translateJe', items:['…', …]}            → {ok, items:[{i, en, note}]}
//      英訳辞書で訳せなかった品名・リマークの英訳の下書き（30 件・1 件 300 字まで。伏せてから送る。辞書に登録するのは人が確かめてから）
//   {action:'salesPitch', facts:'…'（4000 字まで・社名は <社名>）} → {ok, pitch:{lead, points:[{title,text}]}}  営業資料の「次のご提案」の下書き
//   {action:'readOldQuote', images:[{image:'<base64>', mediaType}]（4 ページまで・同じ見積書のページ）, hints?:{aliases:[{from,to,unit}], ignore:[品名]}（チームの読み取りルール）, noRates?:true（📝 料金を読まず頭書き・ルート・リマークだけ＝安いモデル）}
//      → {ok, quote:{head:{refNo,date,validUntil,subject,customer,person}, route:(readRoute と同じ形), rows:[…read の行＋pattern], remarks, unreadable}}
//      以前の書式で作った自社の御見積書を、新しい見積へ移すために読む（黒塗りは画面側。入れるのは人が確かめてから）
//   {action:'readShipDoc', docType:'si', images:[{image:'<base64>', mediaType}]（4 ページまで）} または {action:'readShipDoc', docType:'si', text:'…'}
//      docType:'bc'＝ブッキング確認書（doc は {carrier,vessel,voyage,bookingNo,pol,pod,…,equipment:[{size,qty}],dates:{siCut,cyCut,vgmCut,cyOpen,etd,eta},…}）
//      → {ok, doc:{shipper,consignee,notify,carrier,vessel,voyage,bookingNo,blNo,pol,pod,…,goods,containers,total,checks,unreadable}}
//      船積の書類（第 1 段は輸出 SI だけ）を読む。社名・住所が中身なので伏せずに送る（画面で送るたびに確認する）
//   {action:'readCard', image:'<base64>', mediaType}   → {ok, card:{name,furigana,company,dept,title,phone,mobile,fax,email,url,address,other}}
//   {action:'readCancel', text:'…'} または {action:'readCancel', images:[{image, mediaType}]（4 ページまで）}
//      → {ok, summary, scope, effective, rows:[{when,fee,note}], notes, basis, unreadable}  船会社のキャンセル規定を表にまとめる（保存は画面で人が確かめてから）
//      名刺は個人情報。チームの設定 app_settings の ai_card_gate がすべてそろっているときだけ受け付ける（docs/sql/app-settings.sql）
//   {action:'webProfile', name:'会社名', site:'https://…'（空なら検索で探す）} → {ok, profile:{site,matched:'yes'|'maybe'|'no',matchNote,industry,business,products,features,trade,logistics,location,enName,sources}, usage}
//      お客様のホームページを読み、事業・特徴をまとめる（マスターに入れるのは画面で人が［入れる］を押してから）
//   {action:'factCheck', key:'JP', topic:'日本', text:'…', today:'YYYY-MM-DD', stage:'first'|なし}（first＝Sonnet・なし＝Opus）
//      → {ok, summary, items:[{regime,field,page,verdict:'ok'|'changed'|'unclear',finding,fix,sources:[{title,url}]}], usage}
//      ファイリングルールのページを AI がウェブ検索で確かめる（管理者だけ・モデルはいつも Opus・使った量はチームの分＝used_by 空で記録）
//
// 必要な「秘密の設定」（supabase secrets set …・リポジトリには絶対に書かない）
//   ANTHROPIC_API_KEY  … Claude API の鍵（Claude Console で作る。API は法人向けの規約＝既定で学習に使われない）
//   AI_OCR_ENABLED     … 1 にすると使える（準備だけしておき、社内の確認が済んでから 1 にする）
//   AI_OCR_MODEL       … 省略時は claude-opus-5-5
//   AI_OCR_ALLOWED_ORIGINS … 画面を公開している URL（カンマ区切り。未設定なら localhost だけ）
//   ※ SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY は Supabase が自動で渡す
// 使った量（トークン）と料金の目安は、応答の usage に入れて返し、表 ai_usage_log（docs/sql/ai-usage.sql）に 1 行ずつ残す。
//   残すのは量・料金・件数・使った人だけ（画像・文・読み取り結果は残さない）。表が無いときは記録せずに結果だけ返す
// 手順は docs/AI-OCR-セットアップ.md
// ============================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import Anthropic from 'npm:@anthropic-ai/sdk';
import { limitsOf, overBudget, type OverBudget, spendLimitOf, maxTokensFor, modelFor, canFallback, allowRate, cleanRemarks, REMARKS_PROMPT, REMARKS_SCHEMA, CARD_PROMPT, CARD_SCHEMA, checkImage, checkText, checkToday, cleanCard, cleanDates, cleanResult, cleanRoute, DATES_PROMPT, DATES_SCHEMA, gateOk, isOriginAllowed, OUTPUT_SCHEMA, parseOrigins, readiness, ROUTE_PROMPT, ROUTE_SCHEMA, routeFieldCount, type RouteResult, SYSTEM_PROMPT, TEXT_PROMPT, type Usage, usageOf, usageRow, TASKS_PROMPT, TASKS_SCHEMA, cleanTasks, HS_PROMPT, HS_SCHEMA, cleanHs, checkHsInput, type HsResult, JE_PROMPT, JE_SCHEMA, checkJeItems, cleanJe, SALES_PROMPT, SALES_SCHEMA, checkSalesFacts, cleanSales, SHIPDOC_PROMPT, SHIPDOC_SCHEMA, SHIPDOC_TYPES, cleanShipDoc, shipDocFieldCount, type ShipDoc, BC_PROMPT, BC_SCHEMA, cleanBookingConf, bookingConfFieldCount, type BookingConf, OLDQ_PROMPT, OLDQ_SCHEMA, OLDQ_MAX_PAGES, OLDQ_JSON_HINT, OLDQ_BRIEF_SCHEMA, OLDQ_BRIEF_NOTE, OLDQ_BRIEF_JSON_HINT, oldQuoteModel, looseJson, cleanOldQuoteHints, oldQuoteHintText, type OldQuoteHints, cleanOldQuote, oldQuoteFieldCount, type OldQuote, CANCEL_PROMPT, CANCEL_SCHEMA, CANCEL_MAX_PAGES, cleanCancel, type CancelResult, FACT_PROMPT, FACT_MAX_SEARCHES, factModelFor, FACT_TIME_BUDGET_MS, factKey, checkFactInput, parseFactJson, cleanFactCheck, citedPages, addUsage, WEB_PROMPT, WEB_MAX_FETCHES, WEB_MAX_SEARCHES, WEB_TIME_BUDGET_MS, checkWebInput, cleanWebProfile, webProfileCount, DOCCHECK_PROMPT, DOCCHECK_SCHEMA, DOCCHECK_MAX_PAGES, DOCCHECK_KINDS, cleanDocFields, docFieldCount, type DocFields, SAME_PROMPT, SAME_SCHEMA, checkSameInput, cleanSame, docCheckModel } from './logic.ts';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';   // 使った量の記録（ai_usage_log）を書くときだけ使う
const rateLog = new Map<string, number[]>();

function corsFor(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const ok = isOriginAllowed(origin, parseOrigins(Deno.env.get('AI_OCR_ALLOWED_ORIGINS')));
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

// 本人確認：ログイン中のチームメンバーか
async function authUser(req: Request): Promise<{ email: string } | null> {
  const auth = req.headers.get('authorization') ?? '';
  if (!auth.toLowerCase().startsWith('bearer ')) return null;
  const userClient = createClient(SB_URL, SB_ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data, error } = await userClient.auth.getUser(auth.slice(7));
  if (error || !data?.user?.email) return null;
  const { data: isMember, error: e2 } = await userClient.rpc('is_team_member');
  if (e2 || isMember !== true) return null;
  return { email: data.user.email.toLowerCase() };
}

// 画像（content に image）または文（content に text）を読む。返事の扱いは共通
// loose＝答えの形（json_schema）を指定せず、文で返った JSON を取り出す（形が大きすぎて断られたときの読み直し用）
async function callClaude(system: string, content: unknown[], model: string, schema: unknown = OUTPUT_SCHEMA, clean: (v: unknown) => unknown = cleanResult, loose = false) {
  const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY'), maxRetries: 2 });
  const response = await client.beta.messages.create({
    model,
    max_tokens: maxTokensFor(schema),
    ...(canFallback(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),   // 断られたら別のモデルへ（Haiku には無い）
    output_config: loose ? { effort: 'medium' } : { effort: 'medium', format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content }],
  } as never);
  // deno-lint-ignore no-explicit-any
  const r = response as any;
  const usage = usageOf(r, model);
  if (r.stop_reason === 'refusal') return { refused: true, usage };
  if (r.stop_reason === 'max_tokens') return { tooLong: true, usage };
  const text = (r.content || []).filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join('');
  let parsed: unknown = null;
  if (loose) { parsed = looseJson(text); if (parsed == null) return { badJson: true, usage }; }
  else { try { parsed = JSON.parse(text); } catch (_e) { return { badJson: true, usage }; } }
  return { result: clean(parsed), usage };
}
const readImage = (b64: string, mediaType: string, model: string) => callClaude(SYSTEM_PROMPT, [
  { type: 'image', source: { type: 'base64', media_type: mediaType, data: b64 } },
  { type: 'text', text: 'この画像の見積の料金の明細を、決められた形の JSON で書き出してください。' },
], model);
const readText = (text: string, model: string) => callClaude(TEXT_PROMPT, [
  { type: 'text', text: '<document>\n' + text.replace(/<\/?document>/gi, '') + '\n</document>\nこの文の見積の料金の明細を、決められた形の JSON で書き出してください。' },
], model);

const readRouteText = (text: string, model: string, today: string) => callClaude(ROUTE_PROMPT, [
  { type: 'text', text: '<document>\n' + text.replace(/<\/?document>/gi, '') + '\n</document>\n今日は ' + today + ' です。この依頼の文から、見積のルートと貨物の項目と、依頼されていること（requests）を、決められた形の JSON で書き出してください。' },
], model, ROUTE_SCHEMA, cleanRoute);

// 依頼の文からルート・貨物を読む
async function handleRoute(req: Request, body: Record<string, unknown>, email: string, st: { ready: boolean; reason: string; model: string }) {
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  const chk = checkText(body.text);
  if (!chk.ok) return fail(req, 400, chk.code, chk.message);
  if (!allowRate(rateLog, email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて使われました。1 分ほど待ってからもう一度お試しください');
  try {
    const td = String(body.today || '');
    const out = await readRouteText(body.text as string, st.model, /^\d{4}-\d{2}-\d{2}$/.test(td) ? td : new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10));
    const failU = (status: number, code: string, msg: string) => logUsage(out.usage, 'readRoute', code, 0, email)
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: out.usage, logged }, status));
    if ('refused' in out) return failU(422, 'refused', 'この文は読み取れませんでした（AI が読み取りを断りました）');
    if ('tooLong' in out) return failU(422, 'too_long', '読み切れませんでした。依頼の部分だけを貼り付けてください');
    if ('badJson' in out) return failU(502, 'bad_output', '読み取り結果の形が正しくありませんでした。もう一度お試しください');
    const route = out.result as RouteResult;
    const n = routeFieldCount(route);
    const logged = await logUsage(out.usage, 'readRoute', 'ok', n, email);
    console.log(JSON.stringify({ event: 'ai_route_read', fields: n, size: chk.chars, tokens: out.usage.total, logged }));   // 数と大きさだけ（中身・人は書かない）
    return json(req, { ok: true, route, usage: out.usage, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }   // 支出上限・残高不足はやり直さない
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI の読み取りでエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
}

// リマーク（条件・免責）の読み取り（文か画像）
const readRemarks = (body: Record<string, unknown>, model: string) => {
  const ask = 'この' + (body.image ? '画像' : '文') + 'から、御見積書のリマーク（条件・免責事項）に使える文を、決められた形の JSON で書き出してください。';
  const content = body.image
    ? [{ type: 'image', source: { type: 'base64', media_type: body.mediaType, data: body.image } }, { type: 'text', text: ask }]
    : [{ type: 'text', text: '<document>\n' + String(body.text).replace(/<\/?document>/gi, '') + '\n</document>\n' + ask }];
  return callClaude(REMARKS_PROMPT, content, model, REMARKS_SCHEMA, cleanRemarks);
};
async function handleRemarks(req: Request, body: Record<string, unknown>, email: string, st: { ready: boolean; reason: string; model: string }) {
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  const chk = body.image ? checkImage(body.image, body.mediaType) : checkText(body.text);
  if (!chk.ok) return fail(req, 400, chk.code, chk.message);
  if (!allowRate(rateLog, email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて使われました。1 分ほど待ってからもう一度お試しください');
  try {
    const out = await readRemarks(body, st.model);
    const failU = (status: number, code: string, msg: string) => logUsage(out.usage, 'readRemarks', code, 0, email)
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: out.usage, logged }, status));
    if ('refused' in out) return failU(422, 'refused', 'この文は読み取れませんでした（AI が読み取りを断りました）');
    if ('tooLong' in out) return failU(422, 'too_long', '読み切れませんでした。条件の部分だけを貼り付けてください');
    if ('badJson' in out) return failU(502, 'bad_output', '読み取り結果の形が正しくありませんでした。もう一度お試しください');
    const res = out.result as { items: unknown[]; unreadable: string[] };
    const logged = await logUsage(out.usage, 'readRemarks', 'ok', res.items.length, email);
    console.log(JSON.stringify({ event: 'ai_remarks_read', items: res.items.length, tokens: out.usage.total, logged }));   // 件数と量だけ（中身・人は書かない）
    return json(req, { ok: true, ...res, usage: out.usage, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }   // 支出上限・残高不足はやり直さない
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI の読み取りでエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
}

const readCardImage = (b64: string, mediaType: string, model: string) => callClaude(CARD_PROMPT, [
  { type: 'image', source: { type: 'base64', media_type: mediaType, data: b64 } },
  { type: 'text', text: 'この名刺の連絡先を、決められた形の JSON で書き出してください。' },
], model, CARD_SCHEMA, cleanCard);

// 日付の読み取り（文か画像）。today は年が書かれていないときの基準
const readDates = (body: Record<string, unknown>, model: string) => {
  const today = checkToday(body.today);
  const ask = 'today（今日の日付）は ' + today + ' です。この' + (body.image ? '画像' : '文') + 'のお知らせから、日付を持つ出来事を決められた形の JSON で書き出してください。';
  const content = body.image
    ? [{ type: 'image', source: { type: 'base64', media_type: body.mediaType, data: body.image } }, { type: 'text', text: ask }]
    : [{ type: 'text', text: '<document>\n' + String(body.text).replace(/<\/?document>/gi, '') + '\n</document>\n' + ask }];
  return callClaude(DATES_PROMPT, content, model, DATES_SCHEMA, cleanDates);
};
async function handleDates(req: Request, body: Record<string, unknown>, email: string, st: { ready: boolean; reason: string; model: string }) {
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  const chk = body.image ? checkImage(body.image, body.mediaType) : checkText(body.text);
  if (!chk.ok) return fail(req, 400, chk.code, chk.message);
  if (!allowRate(rateLog, email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて使われました。1 分ほど待ってからもう一度お試しください');
  try {
    const out = await readDates(body, st.model);
    const failU = (status: number, code: string, msg: string) => logUsage(out.usage, 'readDates', code, 0, email)
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: out.usage, logged }, status));
    if ('refused' in out) return failU(422, 'refused', 'この文は読み取れませんでした（AI が読み取りを断りました）');
    if ('tooLong' in out) return failU(422, 'too_long', '出来事が多すぎて読み切れませんでした。文を分けてください');
    if ('badJson' in out) return failU(502, 'bad_output', '読み取り結果の形が正しくありませんでした。もう一度お試しください');
    const res = out.result as { items: unknown[]; unreadable: string[] };
    const logged = await logUsage(out.usage, 'readDates', 'ok', res.items.length, email);
    console.log(JSON.stringify({ event: 'ai_dates_read', items: res.items.length, tokens: out.usage.total, logged }));   // 件数と量だけ（中身・人は書かない）
    return json(req, { ok: true, ...res, usage: out.usage, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }   // 支出上限・残高不足はやり直さない
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI の読み取りでエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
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

// 名刺の利用開始の確認（app_settings の ai_card_gate）。表が無い・読めないときは null
async function cardGate(): Promise<boolean | null> {
  if (!SB_SERVICE) return null;
  try {
    const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
    const { data, error } = await admin.from('app_settings').select('value').eq('key', 'ai_card_gate').maybeSingle();
    if (error) return null;
    return gateOk(data && (data as { value: unknown }).value);
  } catch (_e) { return null; }
}

// 使った量を表に 1 行残す（失敗しても読み取りは止めない）
async function logUsage(u: Usage, action: string, result: string, rows: number, email: string): Promise<boolean> {
  if (!SB_SERVICE) return false;
  try {
    const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
    const { error } = await admin.from('ai_usage_log').insert(usageRow(u, action, result, rows, email));
    return !error;
  } catch (_e) { return false; }
}

// 名刺を読む（利用開始の確認がそろっているときだけ）
async function handleCard(req: Request, body: Record<string, unknown>, email: string, st: { ready: boolean; reason: string; model: string }) {
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  const g = await cardGate();
  if (g !== true) return fail(req, 403, 'card_locked', g === null ? '名刺の読み取りの設定（app_settings）がまだありません（docs/sql/app-settings.sql を実行してください）' : '名刺の読み取りは、管理者が利用開始の確認をすべて済ませるまで使えません');
  const chk = checkImage(body.image, body.mediaType);
  if (!chk.ok) return fail(req, 400, chk.code, chk.message);
  if (!allowRate(rateLog, email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて使われました。1 分ほど待ってからもう一度お試しください');
  try {
    const out = await readCardImage(body.image as string, body.mediaType as string, st.model);
    const failU = (status: number, code: string, msg: string) => logUsage(out.usage, 'readCard', code, 0, email)
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: out.usage, logged }, status));
    if ('refused' in out) return failU(422, 'refused', 'この画像は読み取れませんでした（AI が読み取りを断りました）');
    if ('tooLong' in out) return failU(422, 'too_long', '読み切れませんでした。名刺 1 枚だけが写るように撮り直してください');
    if ('badJson' in out) return failU(502, 'bad_output', '読み取り結果の形が正しくありませんでした。もう一度お試しください');
    const logged = await logUsage(out.usage, 'readCard', 'ok', 1, email);
    console.log(JSON.stringify({ event: 'ai_card_read', size: chk.bytes, tokens: out.usage.total, logged }));   // 大きさと量だけ（名刺の中身・人は書かない）
    return json(req, { ok: true, card: out.result, usage: out.usage, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }   // 支出上限・残高不足はやり直さない
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI の読み取りでエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
}

const readTasksText = (text: string, today: string, model: string) => callClaude(TASKS_PROMPT, [
  { type: 'text', text: 'today: ' + today + '\n<document>\n' + text.replace(/<\/?document>/gi, '') + '\n</document>\nこの文の締め切り・予定日と、やるべき作業を、決められた形の JSON で書き出してください。' },
], model, TASKS_SCHEMA, cleanTasks);

// メール・メモから作業・締め切りを読む（進行管理）
async function handleTasks(req: Request, body: Record<string, unknown>, email: string, st: { ready: boolean; reason: string; model: string }) {
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  const chk = checkText(body.text);
  if (!chk.ok) return fail(req, 400, chk.code, chk.message);
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(body.today || '')) ? String(body.today) : new Date().toISOString().slice(0, 10);
  if (!allowRate(rateLog, email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて使われました。1 分ほど待ってからもう一度お試しください');
  try {
    const out = await readTasksText(body.text as string, today, st.model);
    const failU = (status: number, code: string, msg: string) => logUsage(out.usage, 'readTasks', code, 0, email)
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: out.usage, logged }, status));
    if ('refused' in out) return failU(422, 'refused', 'この文は読み取れませんでした（AI が読み取りを断りました）');
    if ('tooLong' in out) return failU(422, 'too_long', '長すぎて読み切れませんでした。文を分けてください');
    if ('badJson' in out) return failU(502, 'bad_output', '読み取り結果の形が正しくありませんでした。もう一度お試しください');
    const items = (out.result as { items: unknown[] }).items;
    const logged = await logUsage(out.usage, 'readTasks', 'ok', items.length, email);
    console.log(JSON.stringify({ event: 'ai_tasks_read', rows: items.length, size: chk.chars, tokens: out.usage.total, logged }));   // 件数と大きさだけ
    return json(req, { ok: true, items, usage: out.usage, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }   // 支出上限・残高不足はやり直さない
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI の読み取りでエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
}

const guessHsText = (cargo: string, detail: string, dir: string, model: string) => callClaude(HS_PROMPT, [
  { type: 'text', text: '<cargo>' + cargo.replace(/<\/?(cargo|detail)>/gi, '') + '</cargo>\n<detail>' + detail.replace(/<\/?(cargo|detail)>/gi, '') + '</detail>\n' +
    (dir === 'export' ? '（日本からの輸出の貨物）\n' : dir === 'import' ? '（日本への輸入の貨物）\n' : '') +
    'この貨物の HS コードの候補を、決められた形の JSON で書き出してください。' },
], model, HS_SCHEMA, cleanHs);

// 貨物名から HS コードを推測する
async function handleHs(req: Request, body: Record<string, unknown>, email: string, st: { ready: boolean; reason: string; model: string }) {
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  const chk = checkHsInput(body.cargo, body.detail);
  if (!chk.ok) return fail(req, 400, chk.code, chk.message);
  const dir = body.dir === 'export' || body.dir === 'import' ? body.dir : '';
  if (!allowRate(rateLog, email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて使われました。1 分ほど待ってからもう一度お試しください');
  try {
    const out = await guessHsText(chk.cargo, chk.detail, dir, st.model);
    const failU = (status: number, code: string, msg: string) => logUsage(out.usage, 'guessHs', code, 0, email)
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: out.usage, logged }, status));
    if ('refused' in out) return failU(422, 'refused', 'この貨物名では推測できませんでした（AI が断りました）');
    if ('tooLong' in out) return failU(422, 'too_long', '答えが長すぎて受け取れませんでした。もう一度お試しください');
    if ('badJson' in out) return failU(502, 'bad_output', '推測の結果の形が正しくありませんでした。もう一度お試しください');
    const res = out.result as HsResult;
    const logged = await logUsage(out.usage, 'guessHs', 'ok', res.candidates.length, email);
    console.log(JSON.stringify({ event: 'ai_hs_guess', rows: res.candidates.length, size: chk.cargo.length + chk.detail.length, tokens: out.usage.total, logged }));   // 件数と大きさだけ（中身・人は書かない）
    return json(req, { ok: true, ...res, usage: out.usage, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }   // 支出上限・残高不足はやり直さない
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI の読み取りでエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
}

const draftJe = (items: string[], model: string) => callClaude(JE_PROMPT, [
  { type: 'text', text: items.map((t, i) => '<item i="' + i + '">' + t.replace(/<\/?item[^>]*>/gi, '') + '</item>').join('\n') + '\nそれぞれの <item> を英語に訳し、決められた形の JSON で書き出してください。' },
], model, JE_SCHEMA, (v) => cleanJe(v, items));

// 英訳辞書：訳せなかった文の英訳の下書き
async function handleJe(req: Request, body: Record<string, unknown>, email: string, st: { ready: boolean; reason: string; model: string }) {
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  const chk = checkJeItems(body.items);
  if (!chk.ok) return fail(req, 400, chk.code, chk.message);
  if (!allowRate(rateLog, email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて使われました。1 分ほど待ってからもう一度お試しください');
  try {
    const out = await draftJe(chk.items, st.model);
    const failU = (status: number, code: string, msg: string) => logUsage(out.usage, 'translateJe', code, 0, email)
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: out.usage, logged }, status));
    if ('refused' in out) return failU(422, 'refused', 'この文は英訳できませんでした（AI が断りました）');
    if ('tooLong' in out) return failU(422, 'too_long', '答えが長すぎて受け取れませんでした。件数を減らしてお試しください');
    if ('badJson' in out) return failU(502, 'bad_output', '英訳の結果の形が正しくありませんでした。もう一度お試しください');
    const items = (out.result as { items: unknown[] }).items;
    const logged = await logUsage(out.usage, 'translateJe', 'ok', items.length, email);
    console.log(JSON.stringify({ event: 'ai_je_draft', rows: items.length, tokens: out.usage.total, logged }));   // 件数と量だけ（中身・人は書かない）
    return json(req, { ok: true, items, usage: out.usage, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }   // 支出上限・残高不足はやり直さない
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI の読み取りでエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
}

// 📄 営業資料の「次のご提案」の文の下書き（社名は画面で <社名> に伏せてから送る）
async function handleSales(req: Request, body: Record<string, unknown>, email: string, st: { ready: boolean; reason: string; model: string }) {
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  const chk = checkSalesFacts(body.facts);
  if (!chk.ok) return fail(req, 400, chk.code, chk.message);
  if (!allowRate(rateLog, email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて使われました。1 分ほど待ってからもう一度お試しください');
  try {
    const out = await callClaude(SALES_PROMPT, [{ type: 'text', text: '<facts>\n' + chk.facts.replace(/<\/?facts>/gi, '') + '\n</facts>\nこのお客様に渡す営業資料の「次のご提案」を、決められた形の JSON で書いてください。' }], st.model, SALES_SCHEMA, cleanSales);
    const failU = (status: number, code: string, msg: string) => logUsage(out.usage, 'salesPitch', code, 0, email)
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: out.usage, logged }, status));
    if ('refused' in out) return failU(422, 'refused', 'この内容では提案文を書けませんでした（AI が断りました）');
    if ('tooLong' in out) return failU(422, 'too_long', '答えが長すぎて受け取れませんでした。もう一度お試しください');
    if ('badJson' in out) return failU(502, 'bad_output', '提案文の形が正しくありませんでした。もう一度お試しください');
    const pitch = out.result as { lead: string; points: unknown[] };
    const logged = await logUsage(out.usage, 'salesPitch', 'ok', pitch.points.length, email);
    console.log(JSON.stringify({ event: 'ai_sales_pitch', points: pitch.points.length, tokens: out.usage.total, logged }));   // 数と量だけ（中身・人は書かない）
    return json(req, { ok: true, pitch, usage: out.usage, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI でエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
}

// 📄 旧フォーマットの見積書を読む。複数ページは 1 回でまとめて送る（ページをまたぐ表・頭書きを 1 つの見積書として読むため）
// 答えの形を指定して読む。AI 側に「形（文法）が大きすぎる」と断られたら、形を文で伝えて読み直す
async function readOldQuote(imgs: { image: string; mediaType: string }[], model: string, hints: OldQuoteHints = { aliases: [], ignore: [] }, brief = false) {
  const ht = brief ? '' : oldQuoteHintText(hints);   // ルールは料金の品名の言い換えなので、料金を読まないときは渡さない
  const content = [
    ...imgs.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.mediaType, data: im.image } })),
    ...(ht ? [{ type: 'text', text: ht }] : []),
    { type: 'text', text: 'この御見積書（画像 ' + imgs.length + ' 枚＝同じ見積書のページ）から、' + (brief ? '頭書き・ルートと貨物・リマークを（料金の明細は読まずに）' : '頭書き・ルートと貨物・料金の明細・リマークを') + '決められた形の JSON で書き出してください。' + (ht ? '<team_rules> の言い換えと「明細ではない行」も使ってください。' : '') },
  ];
  const prompt = OLDQ_PROMPT + (brief ? OLDQ_BRIEF_NOTE : ''), schema = brief ? OLDQ_BRIEF_SCHEMA : OLDQ_SCHEMA;
  try {
    return await callClaude(prompt, content, model, schema, cleanOldQuote);
  } catch (e) {
    const st = (e as { status?: number }).status, msg = String((e as Error).message || '');
    if (!(e instanceof Anthropic.APIError) || st !== 400 || !/grammar|schema/i.test(msg)) throw e;
    console.log(JSON.stringify({ event: 'ai_oldquote_loose', msg: msg.slice(0, 200) }));
    return await callClaude(prompt + (brief ? OLDQ_BRIEF_JSON_HINT : OLDQ_JSON_HINT), content, model, schema, cleanOldQuote, true);
  }
}
async function handleOldQuote(req: Request, body: Record<string, unknown>, email: string, st: { ready: boolean; reason: string; model: string }) {
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  const imgs = Array.isArray(body.images) ? (body.images as Record<string, unknown>[]).map((x) => ({ image: x && x.image as string, mediaType: x && x.mediaType as string })) : [];
  if (!imgs.length) return fail(req, 400, 'no_image', '画像がありません');
  if (imgs.length > OLDQ_MAX_PAGES) return fail(req, 400, 'too_many_pages', '一度に送れるのは ' + OLDQ_MAX_PAGES + ' ページまでです');
  for (const im of imgs) { const c = checkImage(im.image, im.mediaType); if (!c.ok) return fail(req, 400, c.code, c.message); }
  if (!allowRate(rateLog, email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて使われました。1 分ほど待ってからもう一度お試しください');
  try {
    const brief = body.noRates === true;   // 📝 依頼の中身だけ（料金を読まない・安いモデル）
    const out = await readOldQuote(imgs, oldQuoteModel(brief, st.model, (k) => Deno.env.get(k)), cleanOldQuoteHints(body.hints), brief);
    const failU = (status: number, code: string, msg: string) => logUsage(out.usage, 'readOldQuote', code, 0, email)
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: out.usage, logged }, status));
    if ('refused' in out) return failU(422, 'refused', 'この見積書は読み取れませんでした（AI が読み取りを断りました）');
    if ('tooLong' in out) return failU(422, 'too_long', '見積書が長すぎて読み切れませんでした。ページを分けて送ってください');
    if ('badJson' in out) return failU(502, 'bad_output', '読み取り結果の形が正しくありませんでした。もう一度お試しください');
    const quote = out.result as OldQuote;
    const n = oldQuoteFieldCount(quote);
    const logged = await logUsage(out.usage, 'readOldQuote', 'ok', n, email);
    console.log(JSON.stringify({ event: 'ai_oldquote_read', pages: imgs.length, brief, rows: n, tokens: out.usage.total, logged }));   // 数と量だけ（中身・人は書かない）
    return json(req, { ok: true, quote, brief, usage: out.usage, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) { console.log(JSON.stringify({ event: 'ai_oldquote_error', status: (e as { status?: number }).status, msg: String((e as Error).message || '').slice(0, 300) })); return fail(req, 502, 'upstream_error', 'AI の読み取りでエラーが起きました（' + (e as { status?: number }).status + '）'); }
    console.log(JSON.stringify({ event: 'ai_oldquote_error', name: (e as Error)?.name || '', msg: String((e as Error)?.message || '').slice(0, 160) }));   // 原因を追えるように（中身・人は入らない）
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
}

// 🚢 船積の書類（輸出 SI など）を読む。複数ページは 1 回でまとめて送る（ページをまたぐ表を 1 つの書類として読むため）
const SHIPDOC_MAX_PAGES = 4;
const readShipDoc = (body: Record<string, unknown>, imgs: { image: string; mediaType: string }[], model: string) => {
  const bc = body.docType === 'bc';
  const ask = (bc ? 'このブッキング確認書' : 'この輸出の船積依頼書（SI）') + (imgs.length ? '（画像 ' + imgs.length + ' 枚＝同じ書類のページ）' : 'の文') + 'から、項目を決められた形の JSON で書き出してください。';
  const content = imgs.length
    ? [...imgs.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.mediaType, data: im.image } })), { type: 'text', text: ask }]
    : [{ type: 'text', text: '<document>\n' + String(body.text).replace(/<\/?document>/gi, '') + '\n</document>\n' + ask }];
  return bc ? callClaude(BC_PROMPT, content, model, BC_SCHEMA, cleanBookingConf) : callClaude(SHIPDOC_PROMPT, content, model, SHIPDOC_SCHEMA, cleanShipDoc);
};
async function handleShipDoc(req: Request, body: Record<string, unknown>, email: string, st: { ready: boolean; reason: string; model: string }) {
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  if (!(SHIPDOC_TYPES as readonly string[]).includes(String(body.docType || 'si'))) return fail(req, 400, 'bad_doc_type', 'この書類の種類はまだ読めません');
  const imgs = Array.isArray(body.images) ? (body.images as Record<string, unknown>[]).map((x) => ({ image: x && x.image as string, mediaType: x && x.mediaType as string })) : [];
  if (imgs.length > SHIPDOC_MAX_PAGES) return fail(req, 400, 'too_many_pages', '一度に送れるのは ' + SHIPDOC_MAX_PAGES + ' ページまでです');
  if (imgs.length) { for (const im of imgs) { const c = checkImage(im.image, im.mediaType); if (!c.ok) return fail(req, 400, c.code, c.message); } }
  else { const c = checkText(body.text); if (!c.ok) return fail(req, 400, c.code, c.message); }
  if (!allowRate(rateLog, email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて使われました。1 分ほど待ってからもう一度お試しください');
  try {
    const out = await readShipDoc(body, imgs, st.model);
    const failU = (status: number, code: string, msg: string) => logUsage(out.usage, 'readShipDoc', code, 0, email)
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: out.usage, logged }, status));
    if ('refused' in out) return failU(422, 'refused', 'この書類は読み取れませんでした（AI が読み取りを断りました）');
    if ('tooLong' in out) return failU(422, 'too_long', '書類が長すぎて読み切れませんでした。ページを分けて送ってください');
    if ('badJson' in out) return failU(502, 'bad_output', '読み取り結果の形が正しくありませんでした。もう一度お試しください');
    const bc = body.docType === 'bc';
    const doc = out.result as ShipDoc | BookingConf;
    const n = bc ? bookingConfFieldCount(doc as BookingConf) : shipDocFieldCount(doc as ShipDoc);
    const logged = await logUsage(out.usage, 'readShipDoc', 'ok', n, email);
    console.log(JSON.stringify({ event: 'ai_shipdoc_read', docType: bc ? 'bc' : 'si', pages: imgs.length, fields: n, tokens: out.usage.total, logged }));   // 数と量だけ（中身・人は書かない）
    return json(req, { ok: true, doc, usage: out.usage, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }   // 支出上限・残高不足はやり直さない
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI の読み取りでエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
}

// 船会社のキャンセル規定を表にまとめる（文か画像）
const readCancel = (body: Record<string, unknown>, imgs: { image: string; mediaType: string }[], model: string) => {
  const ask = 'この船会社のキャンセル規定' + (imgs.length ? '（画像 ' + imgs.length + ' 枚＝同じ規定のページ）' : 'の文') + 'を、決められた形の JSON にまとめてください。';
  const content = imgs.length
    ? [...imgs.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.mediaType, data: im.image } })), { type: 'text', text: ask }]
    : [{ type: 'text', text: '<document>\n' + String(body.text).replace(/<\/?document>/gi, '') + '\n</document>\n' + ask }];
  return callClaude(CANCEL_PROMPT, content, model, CANCEL_SCHEMA, cleanCancel);
};
async function handleCancel(req: Request, body: Record<string, unknown>, email: string, st: { ready: boolean; reason: string; model: string }) {
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  const imgs = Array.isArray(body.images) ? (body.images as Record<string, unknown>[]).map((x) => ({ image: x && x.image as string, mediaType: x && x.mediaType as string })) : [];
  if (imgs.length > CANCEL_MAX_PAGES) return fail(req, 400, 'too_many_pages', '一度に送れるのは ' + CANCEL_MAX_PAGES + ' ページまでです');
  if (imgs.length) { for (const im of imgs) { const c = checkImage(im.image, im.mediaType); if (!c.ok) return fail(req, 400, c.code, c.message); } }
  else { const c = checkText(body.text); if (!c.ok) return fail(req, 400, c.code, c.message); }
  if (!allowRate(rateLog, email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて使われました。1 分ほど待ってからもう一度お試しください');
  try {
    const out = await readCancel(body, imgs, st.model);
    const failU = (status: number, code: string, msg: string) => logUsage(out.usage, 'readCancel', code, 0, email)
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: out.usage, logged }, status));
    if ('refused' in out) return failU(422, 'refused', 'この規定は読み取れませんでした（AI が読み取りを断りました）');
    if ('tooLong' in out) return failU(422, 'too_long', '長すぎて読み切れませんでした。キャンセル規定の部分だけを貼り付けてください');
    if ('badJson' in out) return failU(502, 'bad_output', '読み取り結果の形が正しくありませんでした。もう一度お試しください');
    const res = out.result as CancelResult;
    const logged = await logUsage(out.usage, 'readCancel', 'ok', res.rows.length, email);
    console.log(JSON.stringify({ event: 'ai_cancel_read', pages: imgs.length, rows: res.rows.length, tokens: out.usage.total, logged }));   // 数と量だけ（中身・人は書かない）
    return json(req, { ok: true, ...res, usage: out.usage, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }   // 支出上限・残高不足はやり直さない
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI の読み取りでエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
}

// 🔎 ファイリングルールのファクトチェック（管理者だけ・ウェブ検索つき・使った量はチームの分）
async function isAdmin(req: Request): Promise<boolean> {
  try {
    const auth = req.headers.get('authorization') ?? '';
    const c = createClient(SB_URL, SB_ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data, error } = await c.rpc('get_my_role');
    return !error && data === 'admin';
  } catch (_e) { return false; }
}
const factLog = new Map<string, number[]>();
// 1 つの国の結果を表 fact_checks に 1 行で残す（本人の権限で書く＝表の決まり「管理者が自分の名前で」がそのまま効く）
async function saveFact(req: Request, key: string, name: string, res: { summary: string; items: unknown[] }, u: Usage, stage: string): Promise<number | null> {
  try {
    const auth = req.headers.get('authorization') ?? '';
    const c = createClient(SB_URL, SB_ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data, error } = await c.from('fact_checks').insert({
      page: 'filing', model: u.model || null, cost_usd: u.usd == null ? null : Math.round(u.usd * 10000) / 10000,
      result: { v: 2, topics: [{ key, name: name.slice(0, 80), stage, summary: res.summary, items: res.items }] },
    }).select('id').single();
    if (error) { console.log(JSON.stringify({ event: 'ai_fact_save_failed', code: error.code || '' })); return null; }
    return (data as { id: number }).id;
  } catch (_e) { return null; }
}
async function handleFactCheck(req: Request, body: Record<string, unknown>, email: string, st: { ready: boolean; reason: string; model: string }) {
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  if (!(await isAdmin(req))) return fail(req, 403, 'admin_only', 'ファクトチェックは管理者だけが実行できます');
  const chk = checkFactInput(body.topic, body.text);
  if (!chk.ok) return fail(req, 400, chk.code, chk.message);
  // 何度も続けて押されたときの歯止め（1 時間に 30 回＝ページ全体 3 回分まで）
  const now = Date.now(), list = (factLog.get(email) || []).filter((t) => now - t < 3600_000);
  if (list.length >= 30) return fail(req, 429, 'rate_limited', '短い時間に何度もチェックされました。1 時間ほど待ってからもう一度お試しください');
  list.push(now); factLog.set(email, list);
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(body.today || '')) ? String(body.today) : new Date().toISOString().slice(0, 10);
  const topic = String(body.topic).trim();
  const key = factKey(body.key);   // 国コード（JP・US …）か VGM。あれば結果をサーバーで保存する（画面に届かなくても消えない）
  const started = Date.now();
  // 2 段がまえ：stage:'first'＝Sonnet で下調べ、無し＝Opus（⚠／❓ の国の確かめ直し）
  const stage = String(body.stage || '') === 'first' ? 'first' : 'confirm';
  const model = factModelFor(stage === 'first' ? 'first' : '', (k) => Deno.env.get(k));
  try {
    const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY'), maxRetries: 2 });
    // deno-lint-ignore no-explicit-any
    const messages: any[] = [{ role: 'user', content: [{ type: 'text', text: '今日は ' + today + ' です。\n<topic>' + topic.replace(/<\/?topic>/gi, '') + '</topic>\n<page>\n' + String(body.text).replace(/<\/?page>/gi, '') + '\n</page>\nこの制度の記載が今も正しいか、ウェブで調べて確かめ、決められた形の JSON で答えてください。' }] }];
    let usage: Usage | null = null;
    // deno-lint-ignore no-explicit-any
    let r: any = null; const content: unknown[] = [];
    for (let turn = 0; turn < 3; turn++) {   // 検索が長いと pause_turn で止まるので、続きを頼む（3 回まで）
      const response = await client.beta.messages.create({
        model,
        max_tokens: 16000,
        ...(canFallback(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
        output_config: { effort: 'high' },
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: FACT_MAX_SEARCHES }],
        system: FACT_PROMPT,
        messages,
      } as never);
      r = response;
      usage = addUsage(usage, usageOf(r, model));
      content.push(...(r.content || []));
      if (r.stop_reason !== 'pause_turn') break;
      if (Date.now() - started > FACT_TIME_BUDGET_MS) break;   // 続きを頼むと 150 秒の上限で止まりそう＝ここまでで答えを読む
      messages.push({ role: 'assistant', content: r.content });
    }
    const u = usage as Usage;
    const failU = (status: number, code: string, msg: string) => logUsage(u, 'factCheck', code, 0, '')
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: u, logged }, status));
    if (r.stop_reason === 'refusal') return failU(422, 'refused', 'この制度は確かめられませんでした（AI が断りました）');
    if (r.stop_reason === 'max_tokens') return failU(422, 'too_long', '答えが長すぎて書き切れませんでした。もう一度お試しください');
    // 最後の検索の結果より後ろの文に JSON がある
    const blocks = (r.content || []) as { type: string; text?: string }[];
    const text = blocks.filter((b) => b.type === 'text').map((b) => b.text || '').join('');
    const res = cleanFactCheck(parseFactJson(text), citedPages(content));
    if (!res) return failU(502, 'bad_output', '確かめた結果の形が正しくありませんでした。もう一度お試しください');
    const logged = await logUsage(u, 'factCheck', 'ok', res.items.length, '');   // チームの分（人は書かない）
    const saved = key ? await saveFact(req, key, topic, res, u, stage) : null;
    console.log(JSON.stringify({ event: 'ai_fact_check', stage, items: res.items.length, searches: u.searches || 0, tokens: u.total, ms: Date.now() - started, logged, saved: !!saved }));   // 数と量だけ
    return json(req, { ok: true, topic, key, stage, ...res, cited: citedPages(content), usage: u, logged, saved: !!saved, id: saved });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI のチェックでエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
}

// 🌐 お客様のホームページから事業・特徴を集める（2026-12）。送るのは会社名と URL だけ。結果は保存しない（画面で人が［入れる］）
const webLog = new Map<string, number[]>();
async function handleWebProfile(req: Request, body: Record<string, unknown>, email: string, st: { ready: boolean; reason: string; model: string }) {
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  const chk = checkWebInput(body.name, body.site);
  if (!chk.ok) return fail(req, 400, chk.code, chk.message);
  // 何度も続けて押されたときの歯止め（1 人 1 時間に 20 回まで）
  const now = Date.now(), list = (webLog.get(email) || []).filter((t) => now - t < 3600_000);
  if (list.length >= 20) return fail(req, 429, 'rate_limited', '短い時間に何度も調べました。1 時間ほど待ってからもう一度お試しください');
  list.push(now); webLog.set(email, list);
  const started = Date.now();
  const model = modelFor('webProfile', false, (k) => Deno.env.get(k));
  // URL があるときはそのサイトの中だけ読む（別の会社のページに行かない）。無いときは検索して探す
  // deno-lint-ignore no-explicit-any
  const fetchTool: any = { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: WEB_MAX_FETCHES, max_content_tokens: 20000 };
  if (chk.domain) fetchTool.allowed_domains = [chk.domain];
  // deno-lint-ignore no-explicit-any
  const tools: any[] = chk.site ? [fetchTool] : [{ type: 'web_search_20260318', name: 'web_search', max_uses: WEB_MAX_SEARCHES }, fetchTool];
  try {
    const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY'), maxRetries: 2 });
    // deno-lint-ignore no-explicit-any
    const messages: any[] = [{ role: 'user', content: [{ type: 'text', text: '<company>' + chk.name + '</company>\n<site>' + chk.site + '</site>\nこの会社の公式ホームページを読み、事業と特徴を決められた形の JSON でまとめてください。' }] }];
    let usage: Usage | null = null;
    // deno-lint-ignore no-explicit-any
    let r: any = null; const content: unknown[] = [];
    for (let turn = 0; turn < 3; turn++) {   // 読むページが多いと pause_turn で止まるので、続きを頼む（3 回まで）
      r = await client.beta.messages.create({
        model,
        max_tokens: 8000,
        ...(canFallback(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
        output_config: { effort: 'medium' },
        tools,
        system: WEB_PROMPT,
        messages,
      } as never);
      usage = addUsage(usage, usageOf(r, model));
      content.push(...(r.content || []));
      if (r.stop_reason !== 'pause_turn') break;
      if (Date.now() - started > WEB_TIME_BUDGET_MS) break;
      messages.push({ role: 'assistant', content: r.content });
    }
    const u = usage as Usage;
    const failU = (status: number, code: string, msg: string) => logUsage(u, 'webProfile', code, 0, email)
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: u, logged }, status));
    if (r.stop_reason === 'refusal') return failU(422, 'refused', 'この会社のページはまとめられませんでした（AI が断りました）');
    if (r.stop_reason === 'max_tokens') return failU(422, 'too_long', '答えが長すぎて書き切れませんでした。もう一度お試しください');
    const blocks = (r.content || []) as { type: string; text?: string }[];
    const text = blocks.filter((b) => b.type === 'text').map((b) => b.text || '').join('');
    const cited = citedPages(content);
    const res = cleanWebProfile(parseFactJson(text), cited);
    if (!res) return failU(502, 'bad_output', 'まとめた結果の形が正しくありませんでした。もう一度お試しください');
    if (!res.site && chk.site) res.site = chk.site;
    const logged = await logUsage(u, 'webProfile', res.matched === 'no' ? 'not_found' : 'ok', webProfileCount(res), email);
    console.log(JSON.stringify({ event: 'ai_web_profile', matched: res.matched, pages: cited.length, searches: u.searches || 0, tokens: u.total, ms: Date.now() - started, logged }));   // 数と量だけ（会社名・URL は書かない）
    return json(req, { ok: true, profile: res, usage: u, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI でエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
}

// 🔍 書類の食い違いチェック（2026-12）：op:'read'＝書類 1 つを比べるための欄に読む／op:'same'＝言いかえが同じ意味か
//   社名・住所は画面で札にしてから（文）・黒く塗ってから（画像）送られてくる。読んだ結果は画面が保存し、ここでは残さない
async function handleDocCheck(req: Request, body: Record<string, unknown>, email: string, st: { ready: boolean; reason: string; model: string }) {
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  const op = body.op === 'same' ? 'same' : 'read';
  const model = docCheckModel(op, body.strong, (k) => Deno.env.get(k));
  let content: unknown[] = [], pages = 0;
  if (op === 'same') {
    const c = checkSameInput(body.pairs); if (!c.ok) return fail(req, 400, c.code, c.message);
    content = [{ type: 'text', text: '<pairs>\n' + c.pairs.map((p, i) => i + ': a=' + JSON.stringify(p.a) + ' / b=' + JSON.stringify(p.b)).join('\n').replace(/<\/?pairs>/gi, '') + '\n</pairs>\n組ごとに、決められた形の JSON で答えてください（i は組の番号）。' }];
  } else {
    const imgs = Array.isArray(body.images) ? (body.images as Record<string, unknown>[]).map((x) => ({ image: x && x.image as string, mediaType: x && x.mediaType as string })) : [];
    if (imgs.length > DOCCHECK_MAX_PAGES) return fail(req, 400, 'too_many_pages', '一度に送れるのは ' + DOCCHECK_MAX_PAGES + ' ページまでです');
    if (imgs.length) { for (const im of imgs) { const c = checkImage(im.image, im.mediaType); if (!c.ok) return fail(req, 400, c.code, c.message); } }
    else { const c = checkText(body.text); if (!c.ok) return fail(req, 400, c.code, c.message); }
    const kind = (DOCCHECK_KINDS as readonly string[]).includes(String(body.kind || '')) ? String(body.kind) : '';
    const ask = (kind ? 'この書類（種類の札：' + kind + '）' : 'この書類') + (imgs.length ? '（画像 ' + imgs.length + ' 枚＝同じ書類のページ）' : 'の文') + 'から、見比べるための項目を決められた形の JSON で書き出してください。';
    content = imgs.length
      ? [...imgs.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.mediaType, data: im.image } })), { type: 'text', text: ask }]
      : [{ type: 'text', text: '<document>\n' + String(body.text).replace(/<\/?document>/gi, '') + '\n</document>\n' + ask }];
    pages = imgs.length;
  }
  if (!allowRate(rateLog, email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて使われました。1 分ほど待ってからもう一度お試しください');
  try {
    const out = op === 'same' ? await callClaude(SAME_PROMPT, content, model, SAME_SCHEMA, cleanSame) : await callClaude(DOCCHECK_PROMPT, content, model, DOCCHECK_SCHEMA, cleanDocFields);
    const failU = (status: number, code: string, msg: string) => logUsage(out.usage, 'docCheck', code, 0, email)
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: out.usage, logged }, status));
    if ('refused' in out) return failU(422, 'refused', 'この書類は読み取れませんでした（AI が読み取りを断りました）');
    if ('tooLong' in out) return failU(422, 'too_long', '書類が長すぎて読み切れませんでした。ページを分けて送ってください');
    if ('badJson' in out) return failU(502, 'bad_output', '読み取り結果の形が正しくありませんでした。もう一度お試しください');
    if (op === 'same') {
      const r = out.result as { items: { i: number; verdict: string; reason: string }[] };
      const logged = await logUsage(out.usage, 'docCheck', 'ok', r.items.length, email);
      return json(req, { ok: true, items: r.items, usage: out.usage, logged });
    }
    const doc = out.result as DocFields;
    const n = docFieldCount(doc);
    const logged = await logUsage(out.usage, 'docCheck', 'ok', n, email);
    console.log(JSON.stringify({ event: 'ai_doccheck_read', pages, fields: n, strong: body.strong === true, tokens: out.usage.total, logged }));   // 数と量だけ（中身・人は書かない）
    return json(req, { ok: true, doc, model, usage: out.usage, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI の読み取りでエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
}

const AI_ACTIONS = new Set(['read', 'readText', 'readCard', 'readShipDoc', 'readOldQuote', 'readCancel', 'readTasks', 'readDates', 'readRoute', 'readRemarks', 'guessHs', 'translateJe', 'salesPitch', 'webProfile', 'docCheck']);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsFor(req) });
  if (req.method !== 'POST') return fail(req, 405, 'method', 'POST だけ受け付けます');
  const user = await authUser(req);
  if (!user) return fail(req, 401, 'login', 'ログインしたチームメンバーだけが使えます');
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_e) { return fail(req, 400, 'bad_request', '送られた内容を読めませんでした'); }

  const st0 = readiness((k) => Deno.env.get(k));
  if (body.action === 'status') return json(req, { ok: true, ready: st0.ready, reason: st0.reason, model: st0.model });
  if (body.action === 'cardGate') return json(req, { ok: true, gate: await cardGate() });
  // 🧮 読むものごとにモデルを決める（画像・PDF は Opus・文は Sonnet・作業の読み取りは Haiku。logic.ts modelFor）
  const hasImage = !!(body.image || body.images || body.pdf || body.file);
  const st = { ...st0, model: modelFor(String(body.action || ''), hasImage, (k) => Deno.env.get(k)) };
  // 💰 AI を呼ぶ操作の前に、人ごと・チームの月の上限を確かめる（使える設定のときだけ）
  if (st0.ready && AI_ACTIONS.has(String(body.action || ''))) { const ob = await budgetBlock(user.email); if (ob) return budgetFail(req, ob); }
  // 🔎 ファクトチェックはチームの使用量から使う＝チームの上限だけ確かめる（個人の上限には数えない）
  if (body.action === 'factCheck') {
    if (st0.ready) { const ob = await budgetBlock('auto'); if (ob) return budgetFail(req, ob); }
    return handleFactCheck(req, body, user.email, st);
  }
  if (body.action === 'readCard') return handleCard(req, body, user.email, st);
  if (body.action === 'readShipDoc') return handleShipDoc(req, body, user.email, st);
  if (body.action === 'readOldQuote') return handleOldQuote(req, body, user.email, st);
  if (body.action === 'readCancel') return handleCancel(req, body, user.email, st);
  if (body.action === 'readTasks') return handleTasks(req, body, user.email, st);
  if (body.action === 'readDates') return handleDates(req, body, user.email, st);
  if (body.action === 'readRoute') return handleRoute(req, body, user.email, st);
  if (body.action === 'readRemarks') return handleRemarks(req, body, user.email, st);
  if (body.action === 'guessHs') return handleHs(req, body, user.email, st);
  if (body.action === 'translateJe') return handleJe(req, body, user.email, st);
  if (body.action === 'salesPitch') return handleSales(req, body, user.email, st);
  if (body.action === 'webProfile') return handleWebProfile(req, body, user.email, st);
  if (body.action === 'docCheck') return handleDocCheck(req, body, user.email, st);
  if (body.action !== 'read' && body.action !== 'readText') return fail(req, 400, 'bad_action', '使えない操作です');
  if (!st.ready) return fail(req, 503, st.reason === 'no_key' ? 'not_configured' : 'disabled', st.reason === 'no_key' ? 'AI 読み取りの鍵がまだ設定されていません（管理者の設定が必要です）' : 'AI 読み取りはまだ使えない設定です（管理者が AI_OCR_ENABLED を 1 にすると使えます）');
  const isText = body.action === 'readText';
  const chk = isText ? checkText(body.text) : checkImage(body.image, body.mediaType);
  if (!chk.ok) return fail(req, 400, chk.code, chk.message);
  if (!allowRate(rateLog, user.email, Date.now())) return fail(req, 429, 'rate_limited', '短い時間に続けて使われました。1 分ほど待ってからもう一度お試しください');

  try {
    const out = isText ? await readText(body.text as string, st.model) : await readImage(body.image as string, body.mediaType as string, st.model);
    // 失敗でも AI は動いているので料金はかかる＝失敗も記録して、料金を返す
    const failU = (status: number, code: string, msg: string) => logUsage(out.usage, body.action as string, code, 0, user.email)
      .then((logged) => json(req, { ok: false, error: code, message: msg, usage: out.usage, logged }, status));
    if ('refused' in out) return failU(422, 'refused', 'この画像は読み取れませんでした（AI が読み取りを断りました）');
    if ('tooLong' in out) return failU(422, 'too_long', '明細が多すぎて読み切れませんでした。表を分けて切り抜いてください');
    if ('badJson' in out) return failU(502, 'bad_output', '読み取り結果の形が正しくありませんでした。もう一度お試しください');
    const logged = await logUsage(out.usage, body.action as string, 'ok', out.result.rows.length, user.email);
    console.log(JSON.stringify({ event: isText ? 'ai_text_read' : 'ai_ocr_read', rows: out.result.rows.length, size: 'bytes' in chk ? chk.bytes : chk.chars, tokens: out.usage.total, logged }));   // 件数と大きさだけ（中身・人は書かない）
    return json(req, { ok: true, ...out.result, usage: out.usage, logged });
  } catch (e) {
    { const sl = spendLimitOf(e); if (sl) { console.log(JSON.stringify({ event: 'ai_spend_limit', code: sl.code, until: sl.until })); return json(req, { ok: false, error: sl.code, message: sl.message, until: sl.until }, 503); } }   // 支出上限・残高不足はやり直さない
    if (e instanceof Anthropic.RateLimitError) return fail(req, 429, 'upstream_rate', 'AI の利用が混み合っています。少し待ってからもう一度お試しください');
    if (e instanceof Anthropic.AuthenticationError) return fail(req, 503, 'bad_key', 'AI 読み取りの鍵が正しくありません（管理者が確認してください）');
    if (e instanceof Anthropic.APIConnectionError) return fail(req, 502, 'network', 'AI に接続できませんでした');
    if (e instanceof Anthropic.APIError) return fail(req, 502, 'upstream_error', 'AI の読み取りでエラーが起きました（' + (e as { status?: number }).status + '）');
    return fail(req, 502, 'network', 'AI に接続できませんでした');
  }
});
