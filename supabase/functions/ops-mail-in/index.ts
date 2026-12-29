// ============================================================
// ✉️ 案件のメールの受け口 Edge Function（Supabase / Deno）＝メール連携・第 1 段
//
// 役目：案件ごとのアドレス（c-<合言葉>@<受け取り用ドメイン>）に届いたメールを、Cloudflare の Email Worker
//       （cloudflare/ops-mail-worker/worker.js）から元の形のまま受け取り、**署名が正しいものだけ**を読んで、
//       案件のチャット（表 ops_chat・kind='mail'）に 1 通 1 件で書き写す。添付ファイルは保存領域 ops-mail へ。
//   ・ブラウザではなく Cloudflare のサーバーから呼ばれる（ログイン情報は付かない）＝ JWT の検証はオフで置く
//   ・代わりに、共通の秘密の文字での署名（HMAC-SHA256）と時刻が、入口の確認になる（合わないものは 401 で捨てる）
//   ・知らないアドレス・止めたアドレス宛ては、何もせず 200 で終える（相手にエラーメールを返さない）
//   ・第 2 段（2026-12）：書き写したあと、AI がメールを読んで締め切り・作業の状態を書き出し、ops_chat.ai に入れる
//     （作業カードへ入れるのは画面＝js/quote/ops-ai.js。AI の設定は ai-ocr と共通：AI_OCR_ENABLED=1・ANTHROPIC_API_KEY・AI_OCR_MODEL。
//      止めるときは OPS_MAIL_AI=0）
//
// 受けるもの：POST・本文＝メールの元の形（message/rfc822）
//   ヘッダー x-fwd-ts（送った時刻・秒）／x-fwd-to（封筒の宛先）／x-fwd-from（封筒の差出人）／x-fwd-trunc（大きすぎて頭だけ＝1）
//            x-fwd-signature（logic.ts signText の文を HMAC-SHA256 した 16 進）
//
// 必要な「秘密の設定」（supabase secrets set …・リポジトリには絶対に書かない）
//   OPS_MAIL_SECRET … Cloudflare の Email Worker の MAIL_IN_SECRET と同じ値（長いランダムな文字）
//   ※ SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY は Supabase が自動で渡す
// 表の作成は docs/sql/ops-mail.sql。手順は docs/メール連携-案件チャット.md
// ============================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import PostalMime from 'npm:postal-mime@2';
import Anthropic from 'npm:@anthropic-ai/sdk';
import {
  aiConfidential, zipEncrypted, isZipName, aiReadiness, aiSkipQuote, splitMoveCheck, splitMoveMail, splitMergeCheck, mergedIntoOf, caseInfoOf, caseRef, caseKey, refTokens, stAllDone, strayOf, cleanMailAi, mailAiInput, maskForAi, MAIL_AI_PROMPT, MAIL_AI_SCHEMA, famClue, famBlock, MAIL_AI_FAM_PROMPT, mailAiSchema, famSplitOf, openSteps, stOfCase,
  buildNameMask, cutSignature, type NameMask,
  limitsOf, overBudget, type OverBudget, spendLimitOf, mailUsageRow, canFallback, cleanSummary, summaryInput, SUM_MAX_ROWS, SUM_PROMPT, SUM_SCHEMA, ASK_PROMPT, ASK_SCHEMA, askInput, cleanAsk, cleanAskQuestion,
  quoteMailAiOn, QUOTE_MAIL_PROMPT, QUOTE_MAIL_SCHEMA, quoteMailInput, cleanQuoteMail, quoteMailCount,
  mailBodyHtml,
  noCid, cidOf, imgDims, pickInline, sha256Hex, splitQuoted, htmlToText, IMG_MAX_BYTES, IMG_PROMPT, IMG_SCHEMA, cleanImgRead, imgModel, imgTypeOf, b64Of,
  ATTACH_DAYS, MAX_RAW_BYTES, PURGE_BATCH, MOVED_DAYS, planPurge, planUnkeep, buildMailRow, replyToKnown, repliedMailId, cleanSecret, isKnownSender, normAddr, pickAttachments, safeName, targetDir, tokensFrom, verifyRequest,
} from './logic.ts';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY') || '';
const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
const BUCKET = 'ops-mail';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const log = (o: Record<string, unknown>) => console.log(JSON.stringify(o));

// 保存期間（ATTACH_DAYS 日）を過ぎた添付ファイルを、保存領域から消す（Storage の API で消す＝SQL からは消せないため）。
// メールが届くたびに少しずつ行う。表の行（名前・大きさ）は残し、files_gone=true にする。失敗しても受け取りは止めない
// チャットから送ったメール（kind='sent'）に付けたファイルも同じく消す（2026-12）
// 📌 札を付けた添付（表 ops_mail_docs・2026-12）は消さない。そのメールのほかの添付には gone:1 を付ける。
//    表がまだ無いときは今までどおり全部消す。表を読めなかったとき（ほかの失敗）は、消さずに次の機会に回す
const docsMissing = (e: any) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /(does not exist|Could not find the table)/i.test(String(e.message || '')));
async function keptOf(ids: string[]): Promise<Set<string> | null> {
  const kept = new Set<string>();
  if (!ids.length) return kept;
  const { data, error } = await admin.from('ops_mail_docs').select('chat_id,fidx').in('chat_id', ids).is('removed_at', null).limit(2000);
  if (error) return docsMissing(error) ? kept : null;
  for (const d of (data || []) as any[]) kept.add(d.chat_id + ':' + d.fidx);
  return kept;
}
async function purgeOldFiles() {
  try {
    const before = new Date(Date.now() - ATTACH_DAYS * 86400000).toISOString();
    const { data, error } = await admin.from('ops_chat').select('id,mail').in('kind', ['mail', 'sent']).eq('files_gone', false).lt('created_at', before)
      .order('created_at', { ascending: true }).limit(PURGE_BATCH);
    if (!error && data && data.length) {
      const kept = await keptOf(data.map((r: any) => r.id));
      if (!kept) { log({ event: 'mail_purge_failed', message: 'docs_read' }); return; }
      const { paths, ups } = planPurge(data, kept);
      if (paths.length) { const { error: re } = await admin.storage.from(BUCKET).remove(paths); if (re) { log({ event: 'mail_purge_failed', message: String(re.message).slice(0, 200) }); return; } }
      const plain = ups.filter((u) => !u.mail).map((u) => u.id);
      if (plain.length) await admin.from('ops_chat').update({ files_gone: true }).in('id', plain);
      for (const u of ups.filter((x) => x.mail)) await admin.from('ops_chat').update({ files_gone: true, mail: u.mail }).eq('id', u.id);
      log({ event: 'mail_purged', rows: data.length, files: paths.length, kept: ups.filter((u) => u.mail).length });
    }
    await purgeUnkept();
    await purgeMoved();
  } catch (e) { log({ event: 'mail_purge_failed', message: String((e as Error)?.message ?? e).slice(0, 200) }); }
}
// 🚚 移し替えてから MOVED_DAYS 日を過ぎた書類：アプリのファイルを消し、purged_at を入れる（札の行は残す）
async function purgeMoved() {
  const before = new Date(Date.now() - MOVED_DAYS * 86400000).toISOString();
  const { data: mv, error } = await admin.from('ops_mail_docs').select('id,chat_id,fidx').is('removed_at', null).is('purged_at', null).lt('moved_at', before).limit(PURGE_BATCH);
  if (error || !mv || !mv.length) return;
  const ids = [...new Set((mv as any[]).map((d) => d.chat_id))];
  const { data: rows } = await admin.from('ops_chat').select('id,mail').in('id', ids);
  const now = new Date().toISOString();
  for (const r of (rows || []) as any[]) {
    const mine = (mv as any[]).filter((d) => d.chat_id === r.id);
    const { paths, mail } = planUnkeep(r, mine.map((d) => d.fidx));
    if (paths.length) { const { error: re } = await admin.storage.from(BUCKET).remove(paths); if (re) { log({ event: 'mail_moved_purge_failed', message: String(re.message).slice(0, 200) }); continue; } }
    if (mail) await admin.from('ops_chat').update({ mail }).eq('id', r.id);
    await admin.from('ops_mail_docs').update({ purged_at: now }).in('id', mine.map((d) => d.id));
  }
  log({ event: 'mail_moved_purged', rows: mv.length });
}
// 📌 札を外した添付（removed_at のある行）：保存期間がまだなら行だけ消す、過ぎていればファイルも消す
async function purgeUnkept() {
  const { data: rm, error } = await admin.from('ops_mail_docs').select('id,chat_id,fidx').not('removed_at', 'is', null).limit(PURGE_BATCH);
  if (error || !rm || !rm.length) return;
  const ids = [...new Set((rm as any[]).map((d) => d.chat_id))];
  const { data: rows } = await admin.from('ops_chat').select('id,mail,files_gone,created_at').in('id', ids);
  const before = Date.now() - ATTACH_DAYS * 86400000;
  for (const r of (rows || []) as any[]) {
    const mine = (rm as any[]).filter((d) => d.chat_id === r.id);
    const old = r.files_gone || Date.parse(String(r.created_at || '')) < before;
    if (old) {
      const { paths, mail } = planUnkeep(r, mine.map((d) => d.fidx));
      if (paths.length) { const { error: re } = await admin.storage.from(BUCKET).remove(paths); if (re) { log({ event: 'mail_unkeep_failed', message: String(re.message).slice(0, 200) }); continue; } }
      if (mail) await admin.from('ops_chat').update({ mail }).eq('id', r.id);
    }
    await admin.from('ops_mail_docs').delete().in('id', mine.map((d) => d.id));
  }
  // メールが消えた行（on delete cascade で消えるはずだが念のため）
  const gone = (rm as any[]).filter((d) => !(rows || []).some((r: any) => r.id === d.chat_id)).map((d) => d.id);
  if (gone.length) await admin.from('ops_mail_docs').delete().in('id', gone);
  log({ event: 'mail_unkept', rows: rm.length });
}

// 🔀 別の案件のメールかもしれないかを確かめる（番号の照らし合わせ＋終わった・長く動いていない案件に新しい件名）
async function strayCheck(target: string, row: any, prior: any[]): Promise<any> {
  const ref = caseRef(target);
  let status = '', allDone = false; const curAlt: string[] = [];
  if (ref) {
    const cols = ref.table === 'quote_presets' ? 'status,data' : 'status,data,preset_id';
    const { data } = await admin.from(ref.table).select(cols).eq('id', ref.id).limit(1);
    const c: any = (data || [])[0];
    if (c) { status = String(c.status || ''); allDone = stAllDone(stOfCase(target, c)); if (c.preset_id) curAlt.push('q:' + c.preset_id); }
    // 📦 同じ見積から作った分納どうしは、番号が出ても「別の案件」にしない（分納の読み分けで振り分ける）
    if (c && c.preset_id) { const { data: sib } = await admin.from('ops_jobs').select('id').eq('preset_id', c.preset_id).limit(20); for (const x of (sib || []) as any[]) if (x && x.id && x.id !== ref.id) curAlt.push('j:' + x.id); }
  }
  const tokens = refTokens(row.mail && row.mail.subject, row.body);
  let hits: any[] = [];
  if (tokens.length) {
    const { data, error } = await admin.rpc('ops_mail_ref_hits', { p_tokens: tokens });
    if (error) log({ event: 'mail_stray_refs_failed', message: String(error.message).slice(0, 200) }); else hits = Array.isArray(data) ? data : [];
  }
  const pri = prior.filter((r) => r && (r.kind === 'mail' || r.kind === 'sent')).map((r) => ({ subject: r.mail && r.mail.subject, at: r.created_at }));
  return strayOf({ cur: target, curAlt, hits, subject: row.mail && row.mail.subject, prior: pri, status, allDone, nowMs: Date.now() });
}

// 🔀 画面からの［○○へ移す］［この案件で合っている］（ログイン中のチームのメンバーだけ）
//   移すと target を変え、mail.moved＝{from, by, at} を残し、AI の読み取りは消して移した先で読み直す
async function strayRequest(input: any, me: string, cj: (b: unknown, s?: number) => Response): Promise<Response> {
  const id = String(input.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return cj({ ok: false, error: 'bad_input' }, 400);
  const { data: rs } = await admin.from('ops_chat').select('id,target,kind,mail,body,ai').eq('id', id).limit(1);
  const r: any = (rs || [])[0];
  if (!r || r.kind !== 'mail') return cj({ ok: false, error: 'not_found' }, 404);
  const now = new Date().toISOString();
  // 🙏 ［お礼ではない］［お礼・了解だけにする］［自動に戻す］（mail.ackSet＝{v:'no'|'yes', by, at}）
  if (input.op === 'ack') {
    const v = String(input.v || '');
    if (!['no', 'yes', 'auto'].includes(v)) return cj({ ok: false, error: 'bad_input' }, 400);
    const mail = Object.assign({}, r.mail || {});
    if (v === 'auto') delete (mail as any).ackSet; else (mail as any).ackSet = { v, by: me, at: now };
    const { error } = await admin.from('ops_chat').update({ mail }).eq('id', id);
    log({ event: 'mail_ack_set', v, ok: !error });
    return error ? cj({ ok: false, error: 'db' }, 500) : cj({ ok: true, mail });
  }
  // 📦 分納の読み分けで「どの分納か分からない」ものを人が決める（mail.famSet＝{ 'd0'|'s1'|'c2': {to:'2'|'all'|'none', by, at} }）
  if (input.op === 'famset') {
    const key = String(input.key || ''), to = String(input.to || '');
    if (!/^[dsc]\d{1,2}$/.test(key) || !(to === 'none' || to === 'auto' || famSplitOf(to, (r.ai && r.ai.fam && r.ai.fam.ns) || []) === to && to !== '?')) return cj({ ok: false, error: 'bad_input' }, 400);
    const mail = Object.assign({}, r.mail || {}); const fs = Object.assign({}, (mail as any).famSet || {});
    if (to === 'auto') delete fs[key]; else fs[key] = { to, by: me, at: now };
    (mail as any).famSet = fs;
    const { error } = await admin.from('ops_chat').update({ mail }).eq('id', id);
    log({ event: 'mail_fam_set', ok: !error });
    return error ? cj({ ok: false, error: 'db' }, 500) : cj({ ok: true, mail });
  }
  if (input.op === 'strayok') {
    const mail = Object.assign({}, r.mail || {}, { strayOk: input.undo ? undefined : { by: me, at: now } });
    if (input.undo) delete (mail as any).strayOk;
    const { error } = await admin.from('ops_chat').update({ mail }).eq('id', id);
    log({ event: 'mail_stray_ok', undo: !!input.undo, ok: !error });
    return error ? cj({ ok: false, error: 'db' }, 500) : cj({ ok: true, mail });
  }
  const to = caseKey(input.to);
  if (!/^(q|j):[0-9a-f-]{36}$/i.test(to) || to === caseKey(r.target)) return cj({ ok: false, error: 'bad_target' }, 400);
  const ref = caseRef(to);
  const { data: ex } = ref ? await admin.from(ref.table).select('id').eq('id', ref.id).limit(1) : { data: [] };
  if (!(ex || []).length) return cj({ ok: false, error: 'no_case' }, 404);
  const mail = Object.assign({}, r.mail || {}, { moved: { from: r.target, by: me, at: now } });
  delete (mail as any).stray; delete (mail as any).strayOk;
  const { error } = await admin.from('ops_chat').update({ target: to, mail, ai: null }).eq('id', id);
  log({ event: 'mail_moved', ok: !error });
  if (error) return cj({ ok: false, error: 'db' }, 500);
  // 移した先で AI を読み直す（返事は先に返す）
  const after = (async () => {
    const { data: bx } = await admin.from('ops_mailboxes').select('ai_off').eq('target', to).limit(1);
    if ((bx || [])[0] && (bx as any[])[0].ai_off) { await admin.from('ops_chat').update({ ai: { v: 1, at: now, skip: 'off', sum: '', dls: [], steps: [] } }).eq('id', id); return; }
    const res = await aiRead({ id, target: to, row: { body: r.body, mail }, fromTeam: false }); if (res === 'ok') await caseSummary(to, 'auto'); })();
  const er = (globalThis as any).EdgeRuntime;
  if (er && typeof er.waitUntil === 'function') er.waitUntil(after); else await after;
  return cj({ ok: true, target: to, mail });
}

// 📦 見積を分納にしたとき：見積のアドレス（ops_mailboxes）とチャット（ops_chat）を、分納1 の進行へまとめて移す。
//   AI は読み直さない（見積の段階のメールはそのまま）。移した先にもうアドレスがあれば、アドレスは移さない（チャットも移さない）
async function splitMoveRequest(input: any, me: string, cj: (b: unknown, s?: number) => Response): Promise<Response> {
  const from = String(input.from || ''), to = String(input.to || '');
  const ref = caseRef(to);
  const { data: js } = ref && ref.table === 'ops_jobs' ? await admin.from('ops_jobs').select('id,preset_id').eq('id', ref.id).limit(1) : { data: [] };
  const bad = splitMoveCheck(from, to, (js || [])[0]);
  if (bad) return cj({ ok: false, error: bad }, bad === 'no_case' ? 404 : 400);
  const { data: tb } = await admin.from('ops_mailboxes').select('token').eq('target', to).limit(1);
  const { data: fb } = await admin.from('ops_mailboxes').select('token').eq('target', from).limit(1);
  if ((tb || []).length && (fb || []).length) return cj({ ok: false, error: 'to_has_box' }, 409);
  const now = new Date().toISOString();
  if ((fb || []).length) {
    const { error } = await admin.from('ops_mailboxes').update({ target: to }).eq('target', from);
    if (error) { log({ event: 'mail_split_move_failed', where: 'box', message: String(error.message).slice(0, 200) }); return cj({ ok: false, error: 'db' }, 500); }
  }
  const { data: rows, error: e1 } = await admin.from('ops_chat').select('id,kind,mail').eq('target', from).limit(2000);
  if (e1) return cj({ ok: false, error: 'db' }, 500);
  let n = 0, fail = 0;
  for (const r of (rows || []) as any[]) {
    const upd: any = { target: to };
    if (r.kind === 'mail' || r.kind === 'sent') upd.mail = splitMoveMail(r.mail, from, me, now);
    const { error } = await admin.from('ops_chat').update(upd).eq('id', r.id);
    if (error) fail++; else n++;
  }
  log({ event: 'mail_split_moved', box: (fb || []).length > 0, rows: n, fail });
  return cj({ ok: fail === 0, box: (fb || []).length > 0, moved: n, fail });
}

// 📦 分納をまとめて 1 つの出荷に（2026-12）：まとめる分納のチャットを新しい進行へ移す。新しい進行にまだアドレスが無ければ、
//   最初に見つかった分納のアドレスを新しい進行へ付け替える。ほかの分納のアドレスはそのまま（届いたメールは mergedTarget で新しい進行へ）
async function splitMergeRequest(input: any, me: string, cj: (b: unknown, s?: number) => Response): Promise<Response> {
  const from: string[] = Array.isArray(input.from) ? input.from.map((x: unknown) => String(x || '')) : [];
  const to = String(input.to || '');
  const ids = from.concat([to]).map((x) => (/^j:([0-9a-f-]{36})$/i.exec(x) || [])[1]).filter(Boolean) as string[];
  const { data: js } = ids.length ? await admin.from('ops_jobs').select('id,preset_id,status,data,title').in('id', ids) : { data: [] };
  const bad = splitMergeCheck(input.from, to, (js || []) as any[]);
  if (bad) return cj({ ok: false, error: bad }, bad === 'no_case' ? 404 : 400);
  const titleOf = new Map(((js || []) as any[]).map((j) => ['j:' + j.id, String(j.title || '')]));
  const now = new Date().toISOString();
  const { data: tb } = await admin.from('ops_mailboxes').select('token').eq('target', to).limit(1);
  let box = false;
  if (!(tb || []).length) {
    for (const f of from) {
      const { data: fb } = await admin.from('ops_mailboxes').select('token').eq('target', f).limit(1);
      if (!(fb || []).length) continue;
      const { error } = await admin.from('ops_mailboxes').update({ target: to }).eq('target', f);
      if (error) { log({ event: 'mail_split_merge_failed', where: 'box', message: String(error.message).slice(0, 200) }); return cj({ ok: false, error: 'db' }, 500); }
      box = true; break;
    }
  }
  let n = 0, fail = 0;
  for (const f of from) {
    const { data: rows, error: e1 } = await admin.from('ops_chat').select('id,kind,mail').eq('target', f).limit(2000);
    if (e1) return cj({ ok: false, error: 'db' }, 500);
    for (const r of (rows || []) as any[]) {
      const upd: any = { target: to };
      if (r.kind === 'mail' || r.kind === 'sent') upd.mail = splitMoveMail(r.mail, f, me, now, titleOf.get(f) || '');
      const { error } = await admin.from('ops_chat').update(upd).eq('id', r.id);
      if (error) fail++; else n++;
    }
  }
  log({ event: 'mail_split_merged', from: from.length, box, rows: n, fail });
  return cj({ ok: fail === 0, box, moved: n, fail });
}
// まとめた分納（しまった進行）のアドレスに届いたメールの行き先（3 段まで先をたどる）
async function mergedTarget(t: string): Promise<string> {
  let cur = t;
  for (let i = 0; i < 3; i++) {
    const m = /^j:([0-9a-f-]{36})$/i.exec(cur); if (!m) return cur;
    const { data, error } = await admin.from('ops_jobs').select('status,data').eq('id', m[1]).limit(1);
    const to = error ? '' : mergedIntoOf((data || [])[0]);
    if (!to) return cur;
    cur = 'j:' + to;
  }
  return cur;
}

// 🛑 支出上限・残高不足のときは、しばらく AI を休ませる（メールが届くたびに断られに行かない）。
//   この関数が動いている間だけ覚えておく（作り直されたら 1 回だけ試して、また休む）。メールの受け取りは止めない。
let _aiPauseUntil = 0, _aiPauseMsg = '';
const AI_PAUSE_MS = 60 * 60 * 1000;
function aiPaused(): boolean { return Date.now() < _aiPauseUntil; }
function aiHitLimit(e: unknown, where: string): boolean {
  const sl = spendLimitOf(e);
  if (!sl) return false;
  _aiPauseUntil = Date.now() + AI_PAUSE_MS; _aiPauseMsg = sl.message;
  log({ event: 'mail_ai_spend_limit', where, code: sl.code, until: sl.until, pauseMin: AI_PAUSE_MS / 60000 });
  return true;
}
// 💰 人ごと・チームの月の上限（app_settings の ai_limits）。自動の読み取り（by='auto'）はチームの上限だけ見る。
//   メールが続けて届いても表を読みに行きすぎないよう、自動の分は 2 分だけ覚えておく。設定が無い・読めないときは通す。
let _budgetAt = 0, _budgetAuto: OverBudget | null = null;
async function mailBudget(by: string): Promise<OverBudget | null> {
  const auto = !by || by === 'auto';
  if (auto && Date.now() - _budgetAt < 120000) return _budgetAuto;
  let ob: OverBudget | null = null;
  try {
    const { data, error } = await admin.from('app_settings').select('value').eq('key', 'ai_limits').maybeSingle();
    const lim = !error && data ? limitsOf((data as any).value) : null;
    if (lim) {
      const r = await admin.rpc('ai_usage_budget', { p_email: auto ? '' : by });
      if (!r.error) ob = overBudget(lim, r.data, auto ? 'auto' : by);
    }
  } catch (_e) { ob = null; }
  if (auto) { _budgetAt = Date.now(); _budgetAuto = ob; }
  if (ob) log({ event: 'mail_ai_budget', code: ob.code, where: auto ? 'auto' : 'button' });
  return ob;
}
// 使った量を表 ai_usage_log に 1 行（失敗しても止めない）
async function logMailUsage(r: any, model: string, action: 'mailAi' | 'mailSummary' | 'mailAsk', result: string, by: string, target?: string) {
  try {
    // 🧪 どの案件の分か（ai_usage_log.target・docs/sql/ops-test-run.sql）。列がまだ無いときは名札なしで入れ直す
    const tg = typeof target === 'string' && target ? target.slice(0, 200) : null;
    const ins = async (row: any) => {
      let res = await admin.from('ai_usage_log').insert(tg ? { ...row, target: tg } : row);
      if (res.error && tg && /target/i.test(String(res.error.message || ''))) res = await admin.from('ai_usage_log').insert(row);
      return res;
    };
    const { error } = await ins(mailUsageRow(r, model, action, result, by));
    // 💬 mailAsk は表の決まり（ai_usage_log_action_check）に足す SQL がまだのときは通らない → 「案件のまとめ」として数える（上限から漏らさない）
    if (error && action === 'mailAsk') { const r2 = await ins(mailUsageRow(r, model, 'mailSummary', 'ask_' + result, by)); return !r2.error; }
    return !error;
  } catch (_e) { return false; }
}

// 🙈 名前を札にする道具を作る（2026-12・ユーザーの選択「札のまま見せる」）
//   材料＝チームの人（allowed_emails・user_profiles の表示名・ops_mail_senders の送信者名）・自社のドメイン（app_settings own_mail）・
//         マスター（master_details の customer／agent／sv）・この案件のメールの差出人・案件のお客様。
//   チーム・マスターは 10 分使い回す（メールのたびに全部読まない）。止めるときは秘密の設定 OPS_MAIL_NAME_MASK=0
let _nmBase: { at: number; v: any } | null = null;
async function nameMaskBase(): Promise<any> {
  if (_nmBase && Date.now() - _nmBase.at < 600000) return _nmBase.v;
  const safe = async (q: PromiseLike<any>) => { try { const r = await q; return r && !r.error && Array.isArray(r.data) ? r.data : []; } catch (_e) { return []; } };
  const [team, profs, senders, own, masters] = await Promise.all([
    safe(admin.from('allowed_emails').select('email').limit(1000)),
    safe(admin.from('user_profiles').select('email,display_name').limit(1000)),
    safe(admin.from('ops_mail_senders').select('email,name').limit(1000)),
    safe(admin.from('app_settings').select('value').eq('key', 'own_mail').limit(1)),
    safe(admin.from('master_details').select('field,value,details').in('field', ['customer', 'agent', 'sv']).limit(5000)),
  ]);
  const nameOf = new Map<string, string>();
  for (const r of profs as any[]) if (r && r.email && r.display_name) nameOf.set(normAddr(r.email), String(r.display_name));
  const v = {
    team: (team as any[]).map((r) => ({ email: normAddr(r.email), name: nameOf.get(normAddr(r.email)) || '' })),
    teamNames: (senders as any[]).map((r) => String((r && r.name) || '')).filter(Boolean),
    ownDomains: own[0] && own[0].value && Array.isArray(own[0].value.domains) ? own[0].value.domains : [],
    ownAddrs: own[0] && own[0].value && Array.isArray(own[0].value.addrs) ? own[0].value.addrs : [],
    masters: (masters as any[]).filter((m) => m && m.details && (Array.isArray(m.details.contacts) || m.field !== 'sv')),
  };
  _nmBase = { at: Date.now(), v };
  return v;
}
async function nameMaskFor(target: string, customer: string, rows?: any[]): Promise<NameMask | null> {
  if (Deno.env.get('OPS_MAIL_NAME_MASK') === '0') return null;
  try {
    const base = await nameMaskBase();
    let rs = rows;
    if (!rs) { const { data } = await admin.from('ops_chat').select('kind,mail').eq('target', target).eq('kind', 'mail').order('created_at', { ascending: true }).limit(300); rs = data || []; }
    const people = (rs || []).filter((r: any) => r && r.kind === 'mail' && r.mail && r.mail.from).map((r: any) => ({ addr: String(r.mail.from), name: String(r.mail.name || '') }));
    return buildNameMask({ ...base, people, customers: customer ? [customer] : [] });
  } catch (e) { log({ event: 'mail_name_mask_failed', message: String((e as Error)?.message ?? e).slice(0, 200) }); return null; }
}
// 案件のお客様の名前（quote_presets.customer／ops_jobs.customer）
async function caseCustomer(target: string): Promise<string> {
  const ref = caseRef(target); if (!ref) return '';
  try { const { data } = await admin.from(ref.table).select('customer').eq('id', ref.id).limit(1); return String(((data || [])[0] as any)?.customer || ''); } catch (_e) { return ''; }
}

// 🤖 AI でメールを読み、結果を ops_chat.ai に書く（失敗しても受け取りは止めない）
async function aiRead(job: { id: string; target: string; row: any; fromTeam: boolean }): Promise<string> {
  const st0 = aiReadiness((k) => Deno.env.get(k));
  if (!st0.ready || !job.id) return 'off';
  if (aiPaused()) return 'limit';
  if (await mailBudget('auto')) return 'budget';
  try {
    let st: any = null;
    const ref = caseRef(job.target);
    let info = '', fam: { self: number; ns: number[]; labels: Record<string, string> } | null = null, famText = '', row0c: any = null;
    if (ref) {
      const cols = ref.table === 'quote_presets' ? 'data,name,customer,pol,pod,transport_mode' : 'data,title,customer,preset_id';
      const { data } = await admin.from(ref.table).select(cols).eq('id', ref.id).limit(1);
      const row0: any = (data || [])[0];
      st = stOfCase(job.target, row0); info = caseInfoOf(job.target, row0); row0c = row0;
      // 📦 分納（同じ見積の進行が 2 つ以上・便ではないとき）：分納ごとの手がかりを渡して、どの分納の話かを分けさせる
      const self = row0 && row0.data ? +row0.data.split || 0 : 0;
      if (ref.table === 'ops_jobs' && row0 && row0.preset_id && self && !job.target.split(':')[2]) {
        const { data: sib } = await admin.from('ops_jobs').select('id,title,data,status').eq('preset_id', row0.preset_id).limit(20);
        const mem = ((sib || []) as any[]).filter((x) => x.status !== 'archived').map(famClue).filter(Boolean) as any[];
        mem.sort((a, b) => a.n - b.n);
        if (mem.length >= 2 && mem.some((m) => m.n === self)) {
          fam = { self, ns: mem.map((m) => m.n), labels: {} };
          famText = famBlock(self, mem);
        }
      }
    }
    // 見積の段階は、締め切り・作業ではなく見積の条件（ルート・貨物）を読む（2026-12・OPS_MAIL_QUOTE_AI=0 で今までどおり読まない）
    const quoteStage = aiSkipQuote(job.target, st);
    if (quoteStage && !quoteMailAiOn((k) => Deno.env.get(k))) { log({ event: 'mail_ai_skip', why: 'quote' }); return 'quote'; }
    // 🔒 機密の印があるメールは渡さない（画面に「渡していません」と出すため、印だけ書く）
    // 🔑 パスワードのお知らせのメール（PPAP）は渡さない（2026-12）
    if (job.row.mail && job.row.mail.pw) {
      await admin.from('ops_chat').update({ ai: { v: 1, at: new Date().toISOString(), skip: 'pw', sum: '', dls: [], steps: [] } }).eq('id', job.id);
      log({ event: 'mail_ai_skip', why: 'pw' }); return 'ok';
    }
    if (aiConfidential(job.row.mail.subject, job.row.body)) {
      await admin.from('ops_chat').update({ ai: { v: 1, at: new Date().toISOString(), skip: 'confidential', sum: '', dls: [], steps: [] } }).eq('id', job.id);
      log({ event: 'mail_ai_skip', why: 'confidential' }); return 'ok';
    }
    if (quoteStage) return await quoteRead(job, st0.model, info);
    const steps = openSteps(st);
    if (fam) for (const x of steps) fam.labels[x.id] = x.l;
    // 🙈 名前を札にする（差出人＝アドレスの札・本文の名前・お客様／代理店の社名・署名の欄。2026-12）
    const nm = await nameMaskFor(job.target, String((row0c && row0c.customer) || ''));
    const raw0 = noCid(job.row.body || '');
    const body = nm ? nm.mask(maskForAi(cutSignature(raw0).body)) : maskForAi(raw0);
    if (!body.trim()) return 'ok';
    const two = String((st && st.tpl) || '').includes('+');
    const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    const text = mailAiInput({ today, subject: nm ? nm.mask(maskForAi(job.row.mail.subject || '')) : (job.row.mail.subject || ''), fromName: nm ? nm.labelOf(job.row.mail.from) : (job.row.mail.name || ''), fromTeam: job.fromTeam, body, steps, two, caseInfo: nm ? nm.mask(info) : info, fam: famText });
    const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY'), maxRetries: 2 });
    // 呼び方は ai-ocr と同じ（混み合ったときは別のモデルへ回す・形の決まった JSON で返させる）
    const r: any = await client.beta.messages.create({
      model: st0.model, max_tokens: 4000,
      ...(canFallback(st0.model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),   // Haiku には無い
      output_config: { effort: 'low', format: { type: 'json_schema', schema: mailAiSchema(!!fam) } },
      system: fam ? MAIL_AI_PROMPT + '\n' + MAIL_AI_FAM_PROMPT : MAIL_AI_PROMPT, messages: [{ role: 'user', content: [{ type: 'text', text }] }],
    } as never);
    const out = (r.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    let parsed: unknown = null; try { parsed = JSON.parse(out); } catch (_e) { /* 形が違う */ }
    const res = parsed ? cleanMailAi(parsed, body, steps.map((x) => x.id), fam || undefined, steps.map((x) => x.l)) : null;
    const ai = res ? { v: 1, at: new Date().toISOString(), ...res } : { v: 1, at: new Date().toISOString(), err: r.stop_reason === 'refusal' ? 'refused' : 'bad_output', sum: '', dls: [], steps: [] };
    const { error } = await admin.from('ops_chat').update({ ai }).eq('id', job.id);
    const u = r.usage || {};
    const logged = await logMailUsage(r, st0.model, 'mailAi', (ai as any).err || 'ok', 'auto', job.target);
    log({ event: 'mail_ai', fam: fam ? fam.ns.length : 0, logged, dls: ai.dls.length, steps: ai.steps.length, tsk: ((ai as any).tsk || []).length, chg: ((ai as any).chg || []).length, err: (ai as any).err || '', tin: u.input_tokens || 0, tout: u.output_tokens || 0, saved: !error });
    return 'ok';
  } catch (e) { if (aiHitLimit(e, 'mail_ai')) return 'limit'; log({ event: 'mail_ai_failed', message: String((e as Error)?.message ?? e).slice(0, 200) }); return 'err'; }
}

// 🧭 見積の段階のメールから、見積の条件（ルート・貨物）を読んで ops_chat.ai.q に書く（料金は読まない・price は有る無しだけ）
async function quoteRead(job: { id: string; target: string; row: any; fromTeam: boolean }, model: string, info: string): Promise<string> {
  const ref = caseRef(job.target);
  let customer = '';
  if (ref) { const { data } = await admin.from(ref.table).select('customer').eq('id', ref.id).limit(1); customer = String(((data || [])[0] as any)?.customer || ''); }
  const nm = await nameMaskFor(job.target, customer);
  const raw0 = noCid(job.row.body || '');
  const body = nm ? nm.mask(maskForAi(cutSignature(raw0).body)) : maskForAi(raw0);
  if (!body.trim()) return 'ok';
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const text = quoteMailInput({ today, subject: nm ? nm.mask(maskForAi(job.row.mail.subject || '')) : (job.row.mail.subject || ''), fromName: nm ? nm.labelOf(job.row.mail.from) : (job.row.mail.name || ''), fromTeam: job.fromTeam, body, caseInfo: nm ? nm.mask(info) : info });
  const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY'), maxRetries: 2 });
  const r: any = await client.beta.messages.create({
    model, max_tokens: 4000,
    ...(canFallback(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
    output_config: { effort: 'low', format: { type: 'json_schema', schema: QUOTE_MAIL_SCHEMA } },
    system: QUOTE_MAIL_PROMPT, messages: [{ role: 'user', content: [{ type: 'text', text }] }],
  } as never);
  const out = (r.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
  let parsed: unknown = null; try { parsed = JSON.parse(out); } catch (_e) { /* 形が違う */ }
  const res = parsed ? cleanQuoteMail(parsed, today) : null;
  const now = new Date().toISOString();
  const ai = res ? { v: 1, at: now, kind: 'quote', sum: res.sum, price: res.price, q: res.q, dls: [], steps: [], ...(res.ack ? { ack: true } : {}) }
    : { v: 1, at: now, kind: 'quote', err: r.stop_reason === 'refusal' ? 'refused' : 'bad_output', sum: '', dls: [], steps: [] };
  const { error } = await admin.from('ops_chat').update({ ai }).eq('id', job.id);
  const u = r.usage || {};
  const logged = await logMailUsage(r, model, 'mailAi', (ai as any).err || 'ok', 'auto', job.target);
  log({ event: 'mail_ai_quote', logged, n: res ? quoteMailCount(res.q) : 0, price: !!(res && res.price), err: (ai as any).err || '', tin: u.input_tokens || 0, tout: u.output_tokens || 0, saved: !error });
  return 'ok';
}

// 📝 案件のまとめを作り直して ops_mailboxes.summary に書く（by＝'auto' か、［まとめを作る］を押した人のメール）
//   返り値：'ok'／'off'（AI の設定が無い・この案件は AI に読ませない）／'empty'（材料が無い）／'err'
async function caseSummary(target: string, by: string): Promise<{ r: string; summary?: unknown; ob?: OverBudget }> {
  const st0 = aiReadiness((k) => Deno.env.get(k));
  if (!st0.ready || Deno.env.get('OPS_MAIL_SUMMARY') === '0') return { r: 'off' };
  if (aiPaused()) return { r: 'limit' };
  { const ob = await mailBudget(by); if (ob) return { r: 'budget', ob }; }
  try {
    const { data: bx } = await admin.from('ops_mailboxes').select('target,ai_off,summary').eq('target', target).limit(1);
    const box = (bx || [])[0];
    if (!box) return { r: 'empty' };
    if (box.ai_off) return { r: 'off' };
    const { data: rows } = await admin.from('ops_chat').select('kind,body,mail,ai,created_at').eq('target', target)
      .order('created_at', { ascending: false }).limit(SUM_MAX_ROWS + 20);
    const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    // ✎ 人が手直ししたまとめ（summary.human）があれば AI に渡して引き継がせる（2026-12）
    const human = box.summary && typeof box.summary === 'object' && box.summary.human && typeof box.summary.human === 'object' ? box.summary.human : null;
    const nm = await nameMaskFor(target, await caseCustomer(target));   // 🙈 名前を札に（2026-12）
    const inp = summaryInput((rows || []).slice().reverse(), { today, human, nm });
    if (!inp.n) return { r: 'empty' };
    const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY'), maxRetries: 2 });
    const r: any = await client.beta.messages.create({
      model: st0.model, max_tokens: 2000,
      ...(canFallback(st0.model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),   // Haiku には無い
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SUM_SCHEMA } },
      system: SUM_PROMPT, messages: [{ role: 'user', content: [{ type: 'text', text: inp.text }] }],
    } as never);
    const out = (r.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    let parsed: unknown = null; try { parsed = JSON.parse(out); } catch (_e) { /* 形が違う */ }
    const res = cleanSummary(parsed);
    const u = r.usage || {};
    const logged = await logMailUsage(r, st0.model, 'mailSummary', res ? 'ok' : 'bad_output', by, target);
    log({ event: 'mail_summary', logged, ok: !!res, n: inp.n, by: by === 'auto' ? 'auto' : 'button', tin: u.input_tokens || 0, tout: u.output_tokens || 0 });
    if (!res) return { r: 'err' };
    const summary: Record<string, unknown> = { v: 1, at: new Date().toISOString(), n: inp.n, by, ...res };
    if (human) { summary.human = human; summary.keep = true; }   // 手直しは残す（次も引き継ぐ）。ai0（直す前の AI の版）は古くなるので捨てる
    const { error } = await admin.from('ops_mailboxes').update({ summary }).eq('target', target);
    if (error) { log({ event: 'mail_summary_save_failed', message: String(error.message).slice(0, 200) }); return { r: 'err' }; }
    return { r: 'ok', summary };
  } catch (e) { if (aiHitLimit(e, 'mail_summary')) return { r: 'limit' }; log({ event: 'mail_summary_failed', message: String((e as Error)?.message ?? e).slice(0, 200) }); return { r: 'err' }; }
}

// ［📝 まとめを作る］（画面から・ログイン中のチームのメンバーだけ）
function corsFor(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const list = (Deno.env.get('OPS_MAIL_SEND_ORIGINS') || Deno.env.get('AI_OCR_ALLOWED_ORIGINS') || '').split(',').map((x) => x.trim().replace(/^["'“”]+|["'“”]+$/g, '').replace(/\/+$/, '')).filter(Boolean);
  const ok = !!origin && (list.length ? list.includes(origin) : /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
  return { 'Access-Control-Allow-Origin': ok ? origin : 'null', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin' };
}
async function authUser(req: Request): Promise<string> {
  const auth = req.headers.get('authorization') ?? '';
  if (!auth.toLowerCase().startsWith('bearer ') || !SB_ANON) return '';
  const uc = createClient(SB_URL, SB_ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data, error } = await uc.auth.getUser(auth.slice(7));
  if (error || !data?.user?.email) return '';
  const { data: isMember, error: e2 } = await uc.rpc('is_team_member');
  if (e2 || isMember !== true) return '';
  return data.user.email.toLowerCase();
}
// 🖼［🤖 AI で読む］（画面から・人が押したときだけ・2026-12）：メールに付いた画像 1 つを AI で読み、mail.files[i].ocr に書く。
//   入力 { op:'imgread', id, i, again? }。この案件を AI に読ませない設定（ai_off）のときは読まない。
async function imgReadRequest(input: any, me: string, cj: (b: unknown, s?: number) => Response): Promise<Response> {
  const id = String(input.id || ''), i = Number(input.i);
  if (!/^[0-9a-f-]{36}$/i.test(id) || !Number.isInteger(i) || i < 0 || i > 60) return cj({ ok: false, error: 'bad_input' }, 400);
  const st0 = aiReadiness((k) => Deno.env.get(k));
  if (!st0.ready) return cj({ ok: false, error: 'off', message: 'AI の読み取りが使えない設定です（管理者の設定が必要です）' }, 503);
  if (aiPaused()) return cj({ ok: false, error: 'spend_limit', message: _aiPauseMsg || 'AI の月の利用上限に達したため、いまは使えません' }, 503);
  const { data: rows } = await admin.from('ops_chat').select('id,target,mail').eq('id', id).limit(1);
  const row: any = (rows || [])[0];
  const f = row && row.mail && Array.isArray(row.mail.files) ? row.mail.files[i] : null;
  if (!f || !f.p) return cj({ ok: false, error: 'no_file', message: '画像が見つかりません' }, 404);
  const type = imgTypeOf(f.t, f.n);
  if (!type) return cj({ ok: false, error: 'bad_type', message: 'この種類の画像は読めません（PNG・JPEG・GIF・WebP）' }, 400);
  if (f.ocr && !input.again) return cj({ ok: true, ocr: f.ocr, cached: true });
  const { data: bx } = await admin.from('ops_mailboxes').select('ai_off').eq('target', row.target).limit(1);
  if (bx && (bx as any[])[0] && (bx as any[])[0].ai_off) return cj({ ok: false, error: 'ai_off', message: 'この案件のメールは AI に読ませない設定です' }, 403);
  { const ob = await mailBudget(me); if (ob) return cj({ ok: false, result: 'budget', error: ob.code, message: ob.message, limit: ob.limit }, 403); }
  const { data: blob, error: de } = await admin.storage.from(BUCKET).download(f.p);
  if (de || !blob) return cj({ ok: false, error: 'gone', message: '画像を読み出せませんでした（保存期間が過ぎて消えたかもしれません）' }, 404);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.byteLength > IMG_MAX_BYTES) return cj({ ok: false, error: 'too_large', message: '画像が大きすぎて AI に送れません（3.7MB まで）' }, 413);
  const model = imgModel((k) => Deno.env.get(k));
  try {
    const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY'), maxRetries: 2 });
    const r: any = await client.beta.messages.create({
      model, max_tokens: 4000,
      ...(canFallback(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
      output_config: { effort: 'low', format: { type: 'json_schema', schema: IMG_SCHEMA } },
      system: IMG_PROMPT,
      messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: type, data: b64Of(bytes) } }, { type: 'text', text: 'この画像を読んで、決められた形の JSON で答えてください。' }] }],
    } as never);
    const out = (r.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    let parsed: unknown = null; try { parsed = JSON.parse(out); } catch (_e) { /* 形が違う */ }
    const res = r.stop_reason === 'refusal' ? null : cleanImgRead(parsed);
    const logged = await logMailUsage(r, model, 'mailAi', res ? 'ok' : 'bad_output', me, row.target);
    log({ event: 'mail_img_read', ok: !!res, logged, bytes: bytes.byteLength });   // 量だけ（中身・人は書かない）
    if (!res) return cj({ ok: false, error: 'bad_output', message: r.stop_reason === 'refusal' ? 'この画像は読み取れませんでした（AI が断りました）' : '読み取りの結果の形が正しくありませんでした。もう一度お試しください' }, 502);
    const ocr = { ...res, at: new Date().toISOString(), by: me };
    // 書く直前に読み直して、ほかの印（移す・対応したなど）を消さない
    const { data: cur } = await admin.from('ops_chat').select('mail').eq('id', id).limit(1);
    const mail = cur && (cur as any[])[0] && (cur as any[])[0].mail;
    if (mail && Array.isArray(mail.files) && mail.files[i] && mail.files[i].p === f.p) {
      mail.files[i] = { ...mail.files[i], ocr };
      const { error } = await admin.from('ops_chat').update({ mail }).eq('id', id);
      if (error) log({ event: 'mail_img_save_failed', message: String(error.message).slice(0, 200) });
    }
    return cj({ ok: true, ocr });
  } catch (e) {
    if (aiHitLimit(e, 'mail_img')) return cj({ ok: false, error: 'spend_limit', message: _aiPauseMsg || 'AI の月の利用上限に達しました' }, 503);
    log({ event: 'mail_img_failed', message: String((e as Error)?.message ?? e).slice(0, 200) });
    return cj({ ok: false, error: 'ai', message: 'AI で読めませんでした。少し待ってからもう一度お試しください' }, 502);
  }
}
// 💬 まとめに質問（画面から・ログイン中のチームのメンバーだけ・2026-12）：入力 { op:'ask', target, q }。
//   材料は 📝 まとめと同じ伏せ方（アドレス・電話・口座・パスワード・署名を消し、名前・会社名は札に）。質問の文も伏せる。
//   この案件を AI に読ませない（ai_off）・機密やパスワードのメールは使わない。質問・答えの中身はログに書かない（量だけ）。
//   答えは保存しない（聞いた人の画面にだけ出す・ユーザーの選択）。
async function askRequest(input: any, me: string, cj: (b: unknown, s?: number) => Response): Promise<Response> {
  const target = String(input.target || ''), q = cleanAskQuestion(input.q);
  if (!/^(q|j):[^\s]{1,190}$/.test(target) || !q) return cj({ ok: false, error: 'bad_input', message: '質問は 1〜300 文字で書いてください' }, 400);
  const st0 = aiReadiness((k) => Deno.env.get(k));
  if (!st0.ready || Deno.env.get('OPS_MAIL_ASK') === '0') return cj({ ok: false, error: 'off', message: 'AI への質問が使えない設定です（管理者の設定が必要です）' }, 503);
  if (aiPaused()) return cj({ ok: false, error: 'spend_limit', message: _aiPauseMsg || 'AI の月の利用上限に達したため、いまは使えません' }, 503);
  const { data: bx } = await admin.from('ops_mailboxes').select('target,ai_off,summary').eq('target', target).limit(1);
  const box: any = (bx || [])[0];
  if (!box) return cj({ ok: false, error: 'empty', message: 'この案件にはまだメールがありません' }, 404);
  if (box.ai_off) return cj({ ok: false, error: 'ai_off', message: 'この案件のメールは AI に読ませない設定です' }, 403);
  { const ob = await mailBudget(me); if (ob) return cj({ ok: false, result: 'budget', error: ob.code, message: ob.message, limit: ob.limit }, 403); }
  try {
    const { data: rows } = await admin.from('ops_chat').select('id,kind,body,mail,ai,created_at').eq('target', target)
      .order('created_at', { ascending: false }).limit(SUM_MAX_ROWS + 20);
    const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    const human = box.summary && typeof box.summary === 'object' && box.summary.human && typeof box.summary.human === 'object' ? box.summary.human : null;
    const nm = await nameMaskFor(target, await caseCustomer(target));   // 🙈 名前を札に
    const inp = summaryInput((rows || []).slice().reverse(), { today, human, nm, num: true });
    if (!inp.n) return cj({ ok: false, error: 'empty', message: '質問に使えるメール・書き込みがありません' }, 404);
    const qm = nm ? nm.mask(maskForAi(q)) : maskForAi(q);
    const sumNow = human ? null : box.summary;   // 手直しの版は <human> で渡している
    const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY'), maxRetries: 2 });
    const r: any = await client.beta.messages.create({
      model: st0.model, max_tokens: 1200,
      ...(canFallback(st0.model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
      output_config: { effort: 'low', format: { type: 'json_schema', schema: ASK_SCHEMA } },
      system: ASK_PROMPT, messages: [{ role: 'user', content: [{ type: 'text', text: askInput(inp.text, sumNow, qm, nm ? (x: string) => nm.mask(x) : undefined) }] }],
    } as never);
    const out = (r.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    let parsed: unknown = null; try { parsed = JSON.parse(out); } catch (_e) { /* 形が違う */ }
    const res = r.stop_reason === 'refusal' ? null : cleanAsk(parsed, inp.ids);
    const u = r.usage || {};
    const logged = await logMailUsage(r, st0.model, 'mailAsk', res ? 'ok' : 'bad_output', me, target);
    log({ event: 'mail_ask', logged, ok: !!res, n: inp.n, tin: u.input_tokens || 0, tout: u.output_tokens || 0 });   // 量だけ（質問・答えは書かない）
    if (!res) return cj({ ok: false, error: 'bad_output', message: '答えを作れませんでした。言い方を変えてもう一度お試しください' }, 502);
    return cj({ ok: true, ...res, n: inp.n, at: new Date().toISOString() });
  } catch (e) {
    if (aiHitLimit(e, 'mail_ask')) return cj({ ok: false, error: 'spend_limit', message: _aiPauseMsg || 'AI の月の利用上限に達しました' }, 503);
    log({ event: 'mail_ask_failed', message: String((e as Error)?.message ?? e).slice(0, 200) });
    return cj({ ok: false, error: 'ai', message: 'AI に聞けませんでした。少し待ってからもう一度お試しください' }, 502);
  }
}
async function summaryRequest(req: Request): Promise<Response> {
  const cj = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsFor(req), 'Content-Type': 'application/json' } });
  const me = await authUser(req);
  if (!me) return cj({ ok: false, error: 'auth' }, 401);
  let input: any; try { input = await req.json(); } catch (_e) { return cj({ ok: false, error: 'bad_json' }, 400); }
  const target = String((input && input.target) || '');
  if (input && (input.op === 'move' || input.op === 'strayok' || input.op === 'ack' || input.op === 'famset')) return strayRequest(input, me, cj);
  if (input && input.op === 'splitmove') return splitMoveRequest(input, me, cj);
  if (input && input.op === 'splitmerge') return splitMergeRequest(input, me, cj);
  if (input && input.op === 'imgread') return imgReadRequest(input, me, cj);
  if (input && input.op === 'ask') return askRequest(input, me, cj);
  if (!input || input.op !== 'summary' || !/^(q|j):[^\s]{1,190}$/.test(target)) return cj({ ok: false, error: 'bad_input' }, 400);
  // 続けて押されたら、20 秒は今のまとめを返す（料金の節約）
  const { data: bx } = await admin.from('ops_mailboxes').select('summary').eq('target', target).limit(1);
  const cur = (bx || [])[0] && (bx as any[])[0].summary;
  if (cur && cur.at && Date.now() - new Date(cur.at).getTime() < 20000) return cj({ ok: true, summary: cur, cached: true });
  const res = await caseSummary(target, me);
  if (res.r === 'budget' && res.ob) return cj({ ok: false, result: 'budget', error: res.ob.code, message: res.ob.message, limit: res.ob.limit }, 403);
  if (res.r === 'limit') return cj({ ok: false, result: 'limit', error: 'spend_limit', message: _aiPauseMsg || 'AI の月の利用上限に達したため、いまは使えません。管理者に連絡してください' }, 503);
  return cj({ ok: res.r === 'ok', result: res.r, summary: res.summary || null }, res.r === 'err' ? 502 : 200);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsFor(req) });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  // 画面からの［まとめを作る］（JSON）。メールの受け取り（message/rfc822・署名つき）とは入口を分ける
  if (/application\/json/i.test(req.headers.get('content-type') || '')) return summaryRequest(req);
  const secret = cleanSecret(Deno.env.get('OPS_MAIL_SECRET'));
  if (!secret) { console.error(JSON.stringify({ event: 'mail_not_configured' })); return json({ ok: false, error: 'not_configured' }, 503); }

  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > MAX_RAW_BYTES + 1024) return json({ ok: false, error: 'too_large' }, 413);
  const raw = new Uint8Array(await req.arrayBuffer());
  if (raw.byteLength > MAX_RAW_BYTES + 1024) return json({ ok: false, error: 'too_large' }, 413);

  const h = {
    ts: req.headers.get('x-fwd-ts'), to: req.headers.get('x-fwd-to'), from: req.headers.get('x-fwd-from'),
    trunc: req.headers.get('x-fwd-trunc'), sig: req.headers.get('x-fwd-signature'),
  };
  const v = await verifyRequest(h, secret, raw, Math.floor(Date.now() / 1000));
  if (v !== 'ok') { console.warn(JSON.stringify({ event: 'mail_' + v, bytes: raw.byteLength })); return json({ ok: false, error: v }, 401); }

  // 封筒の宛先（1 通＝1 つの宛先で届く）。無いときだけ、ヘッダーの To・Cc から探す
  let parsed: any;
  try { parsed = await PostalMime.parse(raw); } catch (e) {
    console.error(JSON.stringify({ event: 'mail_parse_failed', message: String((e as Error)?.message ?? e).slice(0, 200) }));
    return json({ ok: false, error: 'parse_failed' }, 400);
  }
  let tokens = tokensFrom([h.to || '']);
  if (!tokens.length) tokens = tokensFrom([].concat(parsed.to || [], parsed.cc || []).map((x: any) => x && x.address));
  if (!tokens.length) { log({ event: 'mail_no_token' }); return json({ ok: true, ignored: 'no_address' }); }

  // ai_off（案件ごとに AI に読ませない・2026-12）の列がまだ無いときは、無しで読み直す
  let { data: boxes, error: be } = await admin.from('ops_mailboxes').select('token,target,active,trusted,ai_off').in('token', tokens);
  if (be && ((be as any).code === '42703' || /ai_off/.test(String(be.message || '')))) ({ data: boxes, error: be } = await admin.from('ops_mailboxes').select('token,target,active,trusted').in('token', tokens));
  if (be) { console.error(JSON.stringify({ event: 'mail_box_lookup_failed', message: String(be.message).slice(0, 200) })); return json({ ok: false, error: 'db' }, 500); }
  const live = (boxes || []).filter((b: any) => b.active);
  if (!live.length) { log({ event: 'mail_unknown_address', n: tokens.length }); return json({ ok: true, ignored: 'unknown_address' }); }
  // 📦 まとめた分納のアドレスに届いたメールは、まとめた先の進行へ（2026-12・失敗したら元の行き先のまま）
  for (const b of live as any[]) { try { const t2 = await mergedTarget(b.target); if (t2 !== b.target) { log({ event: 'mail_merged_redirect' }); b.target = t2; } } catch (_e) { /* 元のまま */ } }

  const { data: team } = await admin.from('allowed_emails').select('email').limit(1000);
  const teamEmails = (team || []).map((r: any) => normAddr(r.email));
  // チーム全体で「信頼」にしたアドレス・@ドメイン（マスター管理の ✉ メールアドレス・表 ops_mail_addr_rules・2026-12。表がまだ無ければ空）
  const { data: rules } = await admin.from('ops_mail_addr_rules').select('addr').eq('kind', 'trust').limit(2000);
  const teamTrust = (rules || []).map((r: any) => String(r.addr || '').trim().toLowerCase()).filter(Boolean);
  const fromAddr = normAddr(parsed.from && parsed.from.address) || normAddr(h.from);
  const { keep, skipped, inline } = pickAttachments(parsed.attachments || []);
  // 🖼 本文に貼られた画像（2026-12）：中身のハッシュ・縦横を先に調べる（どれを残すかは案件ごとに pickInline で決める）
  const inlCand: { a: any; cid: string; h: string; d: { w: number; h: number } | null }[] = [];
  for (const a of inline) {
    try { inlCand.push({ a, cid: cidOf(a.contentId), h: (await sha256Hex(a.content instanceof Uint8Array ? a.content : new Uint8Array(a.content))).slice(0, 24), d: imgDims(a.content instanceof Uint8Array ? a.content : new Uint8Array(a.content)) }); } catch (_e) { /* 読めない画像は残さない */ }
  }
  const allText = String(parsed.text || '').trim() || htmlToText(parsed.html);
  const newText = splitQuoted(allText).body;
  const nowIso = new Date().toISOString();
  const results: unknown[] = [];
  const aiJobs: { id: string; target: string; row: any; fromTeam: boolean }[] = [];

  for (const box of live) {
    // 前のやりとり（届いたメール＋チャットから送ったメール。送った相手からの返事は「知っている差出人」になる）
    const { data: prior } = await admin.from('ops_chat').select('id,kind,mail,mid,created_at').eq('target', box.target).in('kind', ['mail', 'sent']).order('created_at', { ascending: false }).limit(100);
    const known = isKnownSender(fromAddr, teamEmails, (box.trusted || []).concat(teamTrust), (prior || []).map((r: any) => r.mail));
    // 添付ファイルを先に置く（表に入れられなかったら消す）
    const files: any[] = [], put: string[] = [], sk = skipped.slice();
    const ym = nowIso.slice(0, 7).replace('-', '');
    const folder = targetDir(box.target) + '/' + ym + '/' + crypto.randomUUID();
    for (let i = 0; i < keep.length; i++) {
      const a = keep[i];
      const p = folder + '/' + (i + 1) + '_' + safeName(a.filename);
      const type = String(a.mimeType || 'application/octet-stream');
      const { error } = await admin.storage.from(BUCKET).upload(p, new Blob([a.content], { type }), { contentType: type, upsert: false });
      if (error) { sk.push({ n: String(a.filename || ''), why: 'store' }); continue; }
      put.push(p);
      const f: any = { n: String(a.filename || '(名前なし)').slice(0, 200), s: a.content.byteLength ?? 0, t: type.slice(0, 100), p };
      try { if (isZipName(a.filename, type) && zipEncrypted(a.content)) f.enc = 1; } catch (_e) { /* 見分けられなくても受け取りは止めない */ }   // 🔒 鍵付き ZIP（PPAP・2026-12）
      files.push(f);
    }
    // 🖼 本文に貼られた画像：署名のロゴらしいもの・前のメールと同じもの・引用の中のものは残さない
    const seen: string[] = [];
    for (const r of (prior || []) as any[]) for (const f of ((r.mail && r.mail.files) || [])) if (f && f.h) seen.push(String(f.h));
    const pi = pickInline(inlCand, { newText, allText, seen });
    for (let i = 0; i < pi.keep.length; i++) {
      const x = pi.keep[i], a = x.a;
      const type = String(a.mimeType || 'image/png');
      const p = folder + '/i' + (i + 1) + '_' + safeName(a.filename || 'image.png');
      const { error } = await admin.storage.from(BUCKET).upload(p, new Blob([a.content], { type }), { contentType: type, upsert: false });
      if (error) continue;
      put.push(p);
      const f: any = { n: String(a.filename || 'image').slice(0, 200), s: a.content.byteLength ?? 0, t: type.slice(0, 100), p, inl: 1, h: x.h };
      if (x.cid) f.cid = x.cid.slice(0, 200);
      if (x.d) f.d = [x.d.w, x.d.h];
      files.push(f);
    }
    if (inlCand.length) log({ event: 'mail_inline', n: inlCand.length, kept: pi.keep.length });
    // 同じ差出人から、この案件に前に届いたメール（新しい 10 通）の本文＝繰り返しの署名を見つけるため
    const { data: same } = fromAddr ? await admin.from('ops_chat').select('body').eq('target', box.target).eq('kind', 'mail').eq('created_by', fromAddr)
      .order('created_at', { ascending: false }).limit(10) : { data: [] };
    const row = buildMailRow({ target: box.target, parsed, envFrom: h.from || '', known, files, skipped: sk, trunc: h.trunc === '1', nowIso,
      dropQuoted: replyToKnown(parsed, (prior || []).map((r: any) => r.mid)), priorBodies: (same || []).map((r: any) => r.body),
      teamFrom: teamEmails.includes(fromAddr) });
    // 🔀 別の案件のメールかもしれない（チームの人のメールは見ない・失敗しても受け取りは止めない）
    if (!teamEmails.includes(fromAddr)) {
      try {
        const stray = await strayCheck(box.target, row, (prior || []) as any[]);
        if (stray) { (row as any).mail.stray = stray; log({ event: 'mail_stray', why: stray.why.join(','), refs: stray.refs.length }); }
      } catch (e) { log({ event: 'mail_stray_failed', message: String((e as Error)?.message ?? e).slice(0, 200) }); }
    }
    const { data: ins, error } = await admin.from('ops_chat').insert(row).select('id');
    if (error) {
      if (put.length) await admin.storage.from(BUCKET).remove(put);
      if ((error as any).code === '23505') { results.push({ target: box.target, dup: true }); continue; }   // 同じメール（再送）
      console.error(JSON.stringify({ event: 'mail_store_failed', message: String(error.message).slice(0, 200) }));
      return json({ ok: false, error: 'store_failed' }, 500);
    }
    results.push({ target: box.target, files: files.length, known });
    const insId = ins && (ins as any[])[0] && (ins as any[])[0].id;
    // 🎨 文字飾りのある返事の部分を別の表に残す（Outlook に貼る引用で使う・2026-12。表がまだ無い間・失敗しても受け取りは止めない）
    if (insId) {
      try {
        const bh = mailBodyHtml(parsed.html, parsed.text);
        if (bh) {
          const { error: he } = await admin.from('ops_mail_html').insert({ chat_id: insId, html: bh });
          log({ event: 'mail_html', n: bh.length, ok: !he, why: he ? String(he.code || he.message || '').slice(0, 60) : undefined });
        }
      } catch (e) { log({ event: 'mail_html_failed', message: String((e as Error)?.message ?? e).slice(0, 200) }); }
    }
    if (insId && box.ai_off) {   // 🔒 この案件は AI に読ませない（印だけ書く）
      await admin.from('ops_chat').update({ ai: { v: 1, at: nowIso, skip: 'off', sum: '', dls: [], steps: [] } }).eq('id', insId);
      log({ event: 'mail_ai_skip', why: 'off' });
    } else if (insId) aiJobs.push({ id: insId, target: box.target, row, fromTeam: teamEmails.includes(fromAddr) });
    // ✓ チームの人が返信した → 返信先のメールに「対応した」を記録（まだ記録が無いときだけ・列が無い間は何もしない）
    if (insId && teamEmails.includes(fromAddr)) {
      const rid = repliedMailId(parsed, (prior || []) as any[], teamEmails);
      if (rid) {
        const h = { by: fromAddr, at: nowIso, how: 'mail' };
        const { error: he } = await admin.from('ops_chat').update({ handled: h, urgent_ack: h }).eq('id', rid).is('handled', null);
        log({ event: 'mail_handled', how: 'mail', ok: !he });
      }
    }
  }
  log({ event: 'mail_stored', n: results.length, files: keep.length, skipped: skipped.length });
  // AI と古い添付の削除は、返事を返したあとに続ける（Cloudflare を待たせない）
  // 📝 まとめ：AI で読んだ案件ごとに 1 回作り直す（見積の段階も 2026-12 から読む。OPS_MAIL_QUOTE_AI=0 のときは除く）
  const after = (async () => {
    const sumT = new Set<string>();
    for (const j of aiJobs) { const r = await aiRead(j); if (r === 'ok') sumT.add(j.target); }
    for (const t of sumT) await caseSummary(t, 'auto');
    await purgeOldFiles();
  })();
  const er = (globalThis as any).EdgeRuntime;
  if (er && typeof er.waitUntil === 'function') er.waitUntil(after); else await after;
  return json({ ok: true, results });
});
