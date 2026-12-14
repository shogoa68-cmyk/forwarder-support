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
  aiConfidential, aiReadiness, aiSkipQuote, caseRef, cleanMailAi, mailAiInput, maskForAi, MAIL_AI_PROMPT, MAIL_AI_SCHEMA, openSteps, stOfCase,
  ATTACH_DAYS, MAX_RAW_BYTES, PURGE_BATCH, buildMailRow, replyToKnown, cleanSecret, isKnownSender, normAddr, pickAttachments, safeName, targetDir, tokensFrom, verifyRequest,
} from './logic.ts';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
const BUCKET = 'ops-mail';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const log = (o: Record<string, unknown>) => console.log(JSON.stringify(o));

// 保存期間（ATTACH_DAYS 日）を過ぎた添付ファイルを、保存領域から消す（Storage の API で消す＝SQL からは消せないため）。
// メールが届くたびに少しずつ行う。表の行（名前・大きさ）は残し、files_gone=true にする。失敗しても受け取りは止めない
async function purgeOldFiles() {
  try {
    const before = new Date(Date.now() - ATTACH_DAYS * 86400000).toISOString();
    const { data, error } = await admin.from('ops_chat').select('id,mail').eq('kind', 'mail').eq('files_gone', false).lt('created_at', before)
      .order('created_at', { ascending: true }).limit(PURGE_BATCH);
    if (error || !data || !data.length) return;
    const rows = data.filter((r: any) => r.mail && Array.isArray(r.mail.files));
    const paths = rows.flatMap((r: any) => r.mail.files.map((f: any) => f && f.p).filter(Boolean));
    if (paths.length) { const { error: re } = await admin.storage.from(BUCKET).remove(paths); if (re) { log({ event: 'mail_purge_failed', message: String(re.message).slice(0, 200) }); return; } }
    await admin.from('ops_chat').update({ files_gone: true }).in('id', data.map((r: any) => r.id));
    log({ event: 'mail_purged', rows: data.length, files: paths.length });
  } catch (e) { log({ event: 'mail_purge_failed', message: String((e as Error)?.message ?? e).slice(0, 200) }); }
}

// 🤖 AI でメールを読み、結果を ops_chat.ai に書く（失敗しても受け取りは止めない）
async function aiRead(job: { id: string; target: string; row: any; fromTeam: boolean }) {
  const st0 = aiReadiness((k) => Deno.env.get(k));
  if (!st0.ready || !job.id) return;
  try {
    let st: any = null;
    const ref = caseRef(job.target);
    if (ref) { const { data } = await admin.from(ref.table).select('data').eq('id', ref.id).limit(1); st = stOfCase(job.target, (data || [])[0]); }
    if (aiSkipQuote(job.target, st)) { log({ event: 'mail_ai_skip', why: 'quote' }); return; }
    // 🔒 機密の印があるメールは渡さない（画面に「渡していません」と出すため、印だけ書く）
    if (aiConfidential(job.row.mail.subject, job.row.body)) {
      await admin.from('ops_chat').update({ ai: { v: 1, at: new Date().toISOString(), skip: 'confidential', sum: '', dls: [], steps: [] } }).eq('id', job.id);
      log({ event: 'mail_ai_skip', why: 'confidential' }); return;
    }
    const steps = openSteps(st);
    const body = maskForAi(job.row.body || '');
    if (!body.trim()) return;
    const two = String((st && st.tpl) || '').includes('+');
    const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    const text = mailAiInput({ today, subject: job.row.mail.subject || '', fromName: job.row.mail.name || '', fromTeam: job.fromTeam, body, steps, two });
    const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
    // 呼び方は ai-ocr と同じ（混み合ったときは別のモデルへ回す・形の決まった JSON で返させる）
    const r: any = await client.beta.messages.create({
      model: st0.model, max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: MAIL_AI_SCHEMA } },
      system: MAIL_AI_PROMPT, messages: [{ role: 'user', content: [{ type: 'text', text }] }],
    } as never);
    const out = (r.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    let parsed: unknown = null; try { parsed = JSON.parse(out); } catch (_e) { /* 形が違う */ }
    const res = parsed ? cleanMailAi(parsed, body, steps.map((x) => x.id)) : null;
    const ai = res ? { v: 1, at: new Date().toISOString(), ...res } : { v: 1, at: new Date().toISOString(), err: r.stop_reason === 'refusal' ? 'refused' : 'bad_output', sum: '', dls: [], steps: [] };
    const { error } = await admin.from('ops_chat').update({ ai }).eq('id', job.id);
    const u = r.usage || {};
    log({ event: 'mail_ai', dls: ai.dls.length, steps: ai.steps.length, err: (ai as any).err || '', tin: u.input_tokens || 0, tout: u.output_tokens || 0, saved: !error });
  } catch (e) { log({ event: 'mail_ai_failed', message: String((e as Error)?.message ?? e).slice(0, 200) }); }
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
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

  const { data: team } = await admin.from('allowed_emails').select('email').limit(1000);
  const teamEmails = (team || []).map((r: any) => normAddr(r.email));
  const fromAddr = normAddr(parsed.from && parsed.from.address) || normAddr(h.from);
  const { keep, skipped } = pickAttachments(parsed.attachments || []);
  const nowIso = new Date().toISOString();
  const results: unknown[] = [];
  const aiJobs: { id: string; target: string; row: any; fromTeam: boolean }[] = [];

  for (const box of live) {
    // 前のやりとり（届いたメール＋チャットから送ったメール。送った相手からの返事は「知っている差出人」になる）
    const { data: prior } = await admin.from('ops_chat').select('mail,mid').eq('target', box.target).in('kind', ['mail', 'sent']).order('created_at', { ascending: false }).limit(100);
    const known = isKnownSender(fromAddr, teamEmails, box.trusted || [], (prior || []).map((r: any) => r.mail));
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
      files.push({ n: String(a.filename || '(名前なし)').slice(0, 200), s: a.content.byteLength ?? 0, t: type.slice(0, 100), p });
    }
    // 同じ差出人から、この案件に前に届いたメール（新しい 10 通）の本文＝繰り返しの署名を見つけるため
    const { data: same } = fromAddr ? await admin.from('ops_chat').select('body').eq('target', box.target).eq('kind', 'mail').eq('created_by', fromAddr)
      .order('created_at', { ascending: false }).limit(10) : { data: [] };
    const row = buildMailRow({ target: box.target, parsed, envFrom: h.from || '', known, files, skipped: sk, trunc: h.trunc === '1', nowIso,
      dropQuoted: replyToKnown(parsed, (prior || []).map((r: any) => r.mid)), priorBodies: (same || []).map((r: any) => r.body) });
    const { data: ins, error } = await admin.from('ops_chat').insert(row).select('id');
    if (error) {
      if (put.length) await admin.storage.from(BUCKET).remove(put);
      if ((error as any).code === '23505') { results.push({ target: box.target, dup: true }); continue; }   // 同じメール（再送）
      console.error(JSON.stringify({ event: 'mail_store_failed', message: String(error.message).slice(0, 200) }));
      return json({ ok: false, error: 'store_failed' }, 500);
    }
    results.push({ target: box.target, files: files.length, known });
    const insId = ins && (ins as any[])[0] && (ins as any[])[0].id;
    if (insId && box.ai_off) {   // 🔒 この案件は AI に読ませない（印だけ書く）
      await admin.from('ops_chat').update({ ai: { v: 1, at: nowIso, skip: 'off', sum: '', dls: [], steps: [] } }).eq('id', insId);
      log({ event: 'mail_ai_skip', why: 'off' });
    } else if (insId) aiJobs.push({ id: insId, target: box.target, row, fromTeam: teamEmails.includes(fromAddr) });
  }
  log({ event: 'mail_stored', n: results.length, files: keep.length, skipped: skipped.length });
  // AI と古い添付の削除は、返事を返したあとに続ける（Cloudflare を待たせない）
  const after = (async () => { for (const j of aiJobs) await aiRead(j); await purgeOldFiles(); })();
  const er = (globalThis as any).EdgeRuntime;
  if (er && typeof er.waitUntil === 'function') er.waitUntil(after); else await after;
  return json({ ok: true, results });
});
