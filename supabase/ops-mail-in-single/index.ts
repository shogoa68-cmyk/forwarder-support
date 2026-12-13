// ※ このファイルは scripts/cp-tests/build-edge-single.mjs が自動で作った「貼り付け用の 1 枚版」です。
//    元は supabase/functions/ops-mail-in/{index.ts, logic.ts}。手で直さず、元を直してから作り直してください。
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

// ======== logic.ts（判断の部分）ここから ========
// ============================================================
// ops-mail-in の「判断」部分（外に出ない純粋な関数だけ）。
// Deno（Edge Function）と Node（scripts/ops-mail-tests/ops-mail-in-test.mjs）の両方で動かして試験する。
// ※ 型の注釈だけを使い、enum など Node で動かせない書き方はしない。
// ============================================================

// 受け取るメール（元の形のまま）の大きさの上限。Cloudflare 側でこれを超えたら頭の部分だけ送る（trunc=1）
const MAX_RAW_BYTES = 15 * 1024 * 1024;
// 署名の時刻のずれの許容（秒）。古い通信の使い回しを防ぐ
const MAX_SKEW_SEC = 15 * 60;
// 添付ファイル：1 つの大きさと 1 通あたりの数の上限
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 20;
// 本文・引用の長さの上限（文字）
const MAX_BODY_CHARS = 20000;
const MAX_QUOTED_CHARS = 30000;
// 添付ファイルを残す日数（過ぎたら、次にメールが届いたときに保存領域から消す。名前と記録は残す）
const ATTACH_DAYS = 7;
// 1 回の呼び出しで消す（古い添付を持つ）メールの数の上限
const PURGE_BATCH = 50;

// 貼り付けで混ざりがちな前後の空白・引用符を取り除く（秘密の文字用）
function cleanSecret(v: unknown): string {
  return String(v == null ? '' : v).trim().replace(/^["'‘’“”]+|["'‘’“”]+$/g, '').trim();
}

// ---------- 署名（HMAC-SHA256） ----------
// Cloudflare の Email Worker（cloudflare/ops-mail-worker/worker.js）と同じ作り方：
//   署名する文 = 時刻 \n 宛先（封筒の To） \n 差出人（封筒の From） \n 切り詰め(0/1) \n 本文の SHA-256（16 進）
function toHex(u: Uint8Array): string {
  let s = '';
  for (const b of u) s += b.toString(16).padStart(2, '0');
  return s;
}
async function sha256Hex(body: Uint8Array): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', body)));
}
function signText(ts: string, to: string, from: string, trunc: string, bodyHash: string): string {
  return [ts, to, from, trunc, bodyHash].join('\n');
}
async function hmacHex(secret: string, text: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text))));
}
// 長さや途中の違いで処理時間が変わらないように、最後まで比べる
function timingSafeEqual(a: string, b: string): boolean {
  const A = new TextEncoder().encode(a), B = new TextEncoder().encode(b);
  let diff = A.length ^ B.length;
  const n = Math.max(A.length, B.length);
  for (let i = 0; i < n; i++) diff |= (A[i] ?? 0) ^ (B[i] ?? 0);
  return diff === 0;
}
// 'ok' | 'bad_signature' | 'stale'（時刻が古い・未来すぎる）
async function verifyRequest(h: { ts?: string | null; to?: string | null; from?: string | null; trunc?: string | null; sig?: string | null },
  secret: string, body: Uint8Array, nowSec: number): Promise<string> {
  const ts = String(h.ts || ''), sig = String(h.sig || '').trim().toLowerCase();
  if (!secret || !sig || !/^\d{9,12}$/.test(ts)) return 'bad_signature';
  const want = await hmacHex(secret, signText(ts, String(h.to || ''), String(h.from || ''), String(h.trunc || '0'), await sha256Hex(body)));
  if (!timingSafeEqual(sig, want)) return 'bad_signature';
  if (Math.abs(nowSec - Number(ts)) > MAX_SKEW_SEC) return 'stale';
  return 'ok';
}

// ---------- アドレス ----------
// 案件のアドレス：c-<合言葉 10 文字>@<ドメイン>（大文字小文字は区別しない）
const TOKEN_RE = /^c-([a-z0-9]{10})(?:\+[^@]*)?@/i;
function normAddr(a: unknown): string {
  const s = String(a == null ? '' : a).trim();
  const m = s.match(/<([^<>\s]+@[^<>\s]+)>/);
  return (m ? m[1] : s).replace(/^mailto:/i, '').trim().toLowerCase();
}
// 宛先の並びから、案件の合言葉を取り出す（重なりは 1 つに）
function tokensFrom(addrs: unknown[]): string[] {
  const out: string[] = [];
  for (const a of addrs || []) {
    const m = normAddr(a).match(TOKEN_RE);
    if (m && !out.includes(m[1].toLowerCase())) out.push(m[1].toLowerCase());
  }
  return out;
}
const domainOf = (a: string) => (a.split('@')[1] || '').toLowerCase();

// ---------- 本文 ----------
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
// HTML だけのメールを、読める文に直す（見た目は捨てる）
function htmlToText(html: unknown): string {
  let s = String(html == null ? '' : html);
  s = s.replace(/<(head|style|script|title)[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h[1-6]|blockquote|table)>/gi, '\n').replace(/<(p|div|tr|li|h[1-6])[^>]*>/gi, '\n');
  s = s.replace(/<td[^>]*>/gi, '\t').replace(/<[^>]+>/g, '');
  s = s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+\d?);/gi, (m, e) => {
    const k = String(e).toLowerCase();
    if (k[0] === '#') { const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
    return ENT[k] ?? m;
  });
  return s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// 返信メールの「前のメールの引用」を分ける。返事の本文（body）と引用（quoted）
const Q_HEAD = [
  /^-{2,}\s*(original message|forwarded message|元のメッセージ|転送されたメッセージ|転送メッセージ)\s*-{0,}\s*$/i,
  /^on .{4,200}wrote:\s*$/i,
  /^\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日.{0,120}(<[^>]+@[^>]+>|@).{0,40}[:：]\s*$/,   // Gmail（日本語）: 2026年12月8日(火) 9:00 田中 <a@b>:
  /^\d{4}[\/.-]\d{1,2}[\/.-]\d{1,2}.{0,120}(<[^>]+@[^>]+>|@).{0,40}[:：]\s*$/,
];
const OL_FROM = /^\s*\*?(from|差出人|送信者)\s*\*?\s*[:：]/i;
const OL_NEXT = /^\s*\*?(sent|date|to|subject|cc|送信日時|日時|宛先|件名|送信日)\s*\*?\s*[:：]/i;
function splitQuoted(text: unknown): { body: string; quoted: string } {
  const src = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  const L = src.split('\n');
  let cut = -1;
  for (let i = 0; i < L.length && cut < 0; i++) {
    const t = L[i].trim();
    if (!t) continue;
    if (Q_HEAD.some((re) => re.test(t))) { cut = i; break; }
    // 「On ..., 」と「... wrote:」が 2 行に割れたもの
    if (/^on .{4,200}$/i.test(t) && i + 1 < L.length && /wrote:\s*$/i.test(L[i + 1].trim()) && t.length + L[i + 1].length < 260) { cut = i; break; }
    // Outlook：区切り線のあと、または「差出人:」のすぐ下に「送信日時:」「件名:」など
    if (OL_FROM.test(t)) {
      let hits = 0;
      for (let j = i + 1; j < Math.min(L.length, i + 6); j++) if (OL_NEXT.test(L[j])) hits++;
      if (hits >= 2) { cut = (i > 0 && /^[_\-=]{8,}$/.test(L[i - 1].trim())) ? i - 1 : i; break; }
    }
  }
  if (cut < 0) {
    // 終わりにある「> 」の固まり（その後ろが全部「>」か空行）
    let last = -1;
    for (let i = L.length - 1; i >= 0; i--) {
      const t = L[i].trim();
      if (!t) continue;
      if (/^>/.test(t)) last = i; else break;
    }
    if (last >= 0) cut = last;
  }
  if (cut < 0) return { body: src.trim(), quoted: '' };
  const body = L.slice(0, cut).join('\n').trim();
  const quoted = L.slice(cut).join('\n').trim();
  // 本文が空（転送だけ・引用だけ）のときは、全部を本文にする
  if (!body) return { body: src.trim(), quoted: '' };
  return { body, quoted };
}
function clip(s: string, n: number): { s: string; cut: boolean } {
  return s.length > n ? { s: s.slice(0, n) + '\n…（長いため、ここまで）', cut: true } : { s, cut: false };
}

// ---------- 差出人の確認 ----------
// 知っている差出人：①チームのメンバー ②「信頼する」にしたアドレス・ドメイン（@ から始まるもの） ③この案件で、
//   知っている人が送ったメールの宛先・CC にいた人（＝こちらがやりとりに入れた相手）
function participantsOf(mail: any): string[] {
  if (!mail) return [];
  return [mail.from].concat(mail.to || [], mail.cc || []).map(normAddr).filter(Boolean);
}
function isKnownSender(from: string, team: string[], trusted: string[], prior: any[]): boolean {
  const f = normAddr(from);
  if (!f) return false;
  const T = (team || []).map(normAddr);
  if (T.includes(f)) return true;
  const tr = (trusted || []).map((x) => String(x || '').trim().toLowerCase());
  if (tr.includes(f) || tr.includes('@' + domainOf(f))) return true;
  for (const m of prior || []) {
    if (!m || !m.known) continue;
    if (participantsOf(m).includes(f)) return true;
  }
  return false;
}

// ---------- 添付ファイル ----------
// 本文に埋め込まれた小さな画像（署名のロゴなど）は除く。大きすぎるもの・多すぎるものは名前だけ残す
function pickAttachments(atts: any[]): { keep: any[]; skipped: { n: string; why: string }[] } {
  const keep: any[] = [], skipped: { n: string; why: string }[] = [];
  for (const a of atts || []) {
    const size = a && a.content ? (a.content.byteLength ?? a.content.length ?? 0) : 0;
    const name = String((a && a.filename) || '').trim() || '(名前なし)';
    const type = String((a && a.mimeType) || '').toLowerCase();
    if (a && a.disposition === 'inline' && a.contentId && /^image\//.test(type)) continue;
    if (/\.(ics)$/i.test(name) && type === 'text/calendar' && size < 2048) continue;
    if (size > MAX_FILE_BYTES) { skipped.push({ n: name, why: 'large' }); continue; }
    if (keep.length >= MAX_FILES) { skipped.push({ n: name, why: 'many' }); continue; }
    keep.push(a);
  }
  return { keep, skipped };
}
// 保存領域の名前に使える形（ASCII だけ・長さ 60 まで。元の名前は表に残す）
function safeName(n: unknown): string {
  const s = String(n == null ? '' : n).normalize('NFKC').split(/[\\/]/).pop() || '';
  const dot = s.lastIndexOf('.');
  const ext = dot > 0 ? s.slice(dot + 1).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toLowerCase() : '';
  const base = (dot > 0 ? s.slice(0, dot) : s).replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'file';
  return ext ? base + '.' + ext : base;
}
// 案件の印（q:… / j:…）を、保存領域のフォルダー名に使える形へ
function targetDir(target: string): string {
  return String(target || '').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 120) || 'x';
}

// ---------- 既に届いているメールへの返信か ----------
// 返信先（In-Reply-To）のメールが、この案件のチャットにすでにあれば true。そのときは引用を保存しない（同じ文を二重に持たない）
function normMid(v: unknown): string {
  const s = String(v == null ? '' : v).trim();
  const m = s.match(/<[^<>\s]+>/);
  return (m ? m[0] : s).toLowerCase();
}
function replyToKnown(parsed: any, priorMids: unknown[]): boolean {
  const r = normMid(parsed && parsed.inReplyTo);
  if (!r) return false;
  return (priorMids || []).some((m) => normMid(m) === r);
}

// ---------- 表に入れる行 ----------
function addrList(v: any): string[] {
  const a = Array.isArray(v) ? v : v ? [v] : [];
  const out: string[] = [];
  for (const x of a) {
    if (x && Array.isArray(x.group)) { for (const g of x.group) { const e = normAddr(g && g.address); if (e && !out.includes(e)) out.push(e); } continue; }
    const e = normAddr(x && typeof x === 'object' ? x.address : x);
    if (e && !out.includes(e)) out.push(e);
  }
  return out.slice(0, 50);
}
function buildMailRow(p: {
  target: string; parsed: any; envFrom: string; known: boolean; files: any[]; skipped: any[]; trunc: boolean; nowIso: string; dropQuoted?: boolean;
}): any {
  const e = p.parsed || {};
  const fromAddr = normAddr(e.from && e.from.address) || normAddr(p.envFrom);
  const fromName = String((e.from && e.from.name) || '').trim().slice(0, 120);
  const text = String(e.text || '').trim() || htmlToText(e.html);
  const sp = splitQuoted(text);
  const b = clip(sp.body, MAX_BODY_CHARS), q = clip(p.dropQuoted ? '' : sp.quoted, MAX_QUOTED_CHARS);
  let date = p.nowIso;
  if (e.date) { const d = new Date(e.date); if (!isNaN(d.getTime())) date = d.toISOString(); }
  const mid = String(e.messageId || '').trim().slice(0, 300) || null;
  return {
    target: p.target,
    kind: 'mail',
    body: b.s,
    mid,
    created_by: fromAddr || null,
    mail: {
      from: fromAddr, name: fromName,
      to: addrList(e.to), cc: addrList(e.cc),
      subject: String(e.subject || '').slice(0, 300),
      date,
      quoted: q.s,
      files: p.files || [],
      skipped: p.skipped || [],
      known: !!p.known,
      qdrop: !!(p.dropQuoted && sp.quoted),   // 返信先がチャットにあるため、引用は保存していない
      trunc: !!(p.trunc || b.cut),
    },
  };
}
// ======== logic.ts ここまで ========
import PostalMime from 'npm:postal-mime@2';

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
