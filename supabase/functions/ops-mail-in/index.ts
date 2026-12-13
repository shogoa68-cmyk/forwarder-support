// ============================================================
// ✉️ 案件のメールの受け口 Edge Function（Supabase / Deno）＝メール連携・第 1 段
//
// 役目：案件ごとのアドレス（c-<合言葉>@<受け取り用ドメイン>）に届いたメールを、Cloudflare の Email Worker
//       （cloudflare/ops-mail-worker/worker.js）から元の形のまま受け取り、**署名が正しいものだけ**を読んで、
//       案件のチャット（表 ops_chat・kind='mail'）に 1 通 1 件で書き写す。添付ファイルは保存領域 ops-mail へ。
//   ・ブラウザではなく Cloudflare のサーバーから呼ばれる（ログイン情報は付かない）＝ JWT の検証はオフで置く
//   ・代わりに、共通の秘密の文字での署名（HMAC-SHA256）と時刻が、入口の確認になる（合わないものは 401 で捨てる）
//   ・知らないアドレス・止めたアドレス宛ては、何もせず 200 で終える（相手にエラーメールを返さない）
//   ・AI はまだ使わない（第 2 段で、作業カードへの「候補」を出す）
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
import {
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

  const { data: boxes, error: be } = await admin.from('ops_mailboxes').select('token,target,active,trusted').in('token', tokens);
  if (be) { console.error(JSON.stringify({ event: 'mail_box_lookup_failed', message: String(be.message).slice(0, 200) })); return json({ ok: false, error: 'db' }, 500); }
  const live = (boxes || []).filter((b: any) => b.active);
  if (!live.length) { log({ event: 'mail_unknown_address', n: tokens.length }); return json({ ok: true, ignored: 'unknown_address' }); }

  const { data: team } = await admin.from('allowed_emails').select('email').limit(1000);
  const teamEmails = (team || []).map((r: any) => normAddr(r.email));
  const fromAddr = normAddr(parsed.from && parsed.from.address) || normAddr(h.from);
  const { keep, skipped } = pickAttachments(parsed.attachments || []);
  const nowIso = new Date().toISOString();
  const results: unknown[] = [];

  for (const box of live) {
    const { data: prior } = await admin.from('ops_chat').select('mail,mid').eq('target', box.target).eq('kind', 'mail').order('created_at', { ascending: false }).limit(100);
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
    const row = buildMailRow({ target: box.target, parsed, envFrom: h.from || '', known, files, skipped: sk, trunc: h.trunc === '1', nowIso,
      dropQuoted: replyToKnown(parsed, (prior || []).map((r: any) => r.mid)) });
    const { error } = await admin.from('ops_chat').insert(row);
    if (error) {
      if (put.length) await admin.storage.from(BUCKET).remove(put);
      if ((error as any).code === '23505') { results.push({ target: box.target, dup: true }); continue; }   // 同じメール（再送）
      console.error(JSON.stringify({ event: 'mail_store_failed', message: String(error.message).slice(0, 200) }));
      return json({ ok: false, error: 'store_failed' }, 500);
    }
    results.push({ target: box.target, files: files.length, known });
  }
  log({ event: 'mail_stored', n: results.length, files: keep.length, skipped: skipped.length });
  await purgeOldFiles();
  return json({ ok: true, results });
});
