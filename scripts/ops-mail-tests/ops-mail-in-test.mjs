// ✉️ メール連携（第 1 段）の受け口の試験：Cloudflare の Email Worker → Edge Function ops-mail-in → 表 ops_chat。
// Supabase・Cloudflare へは接続しない（偽物に差し替える）。
// 使い方：node scripts/ops-mail-tests/ops-mail-in-test.mjs   （Node 22.13 以上）
//        TARGET=single …  で貼り付け用の 1 枚版（supabase/ops-mail-in-single/index.ts）を試験
//   ① logic.ts の純粋関数（署名・合言葉・引用の切り分け・差出人の確認・添付の選び方）
//   ② worker.js → index.ts を通しで動かす（メールの読み取りに postal-mime が要る：
//      npm i postal-mime@2 を一度どこかで入れ、POSTAL_MIME=<その node_modules/postal-mime> を渡す。無ければ ② は飛ばす）
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const fnDir = path.join(root, 'supabase/functions/ops-mail-in');
const L = await import(path.join(fnDir, 'logic.ts'));

let pass = 0, failN = 0;
function ok(cond, name, extra = '') { if (cond) pass++; else { failN++; console.log('✗ NG:', name, extra); } }
function eq(a, b, name) { ok(JSON.stringify(a) === JSON.stringify(b), name, ' 実際=' + JSON.stringify(a) + ' 期待=' + JSON.stringify(b)); }

// ============ ① logic.ts ============
eq(L.tokensFrom(['C-AbCdE12345@fwd-mail.com', '"x" <c-abcde12345@fwd-mail.com>', 'tanaka@x.jp', 'c-short@x.com']), ['abcde12345'], '合言葉：大文字小文字・名前つき・重なり・形の違うものは除く');
eq(L.tokensFrom(['c-abcde12345+memo@x.com']), ['abcde12345'], '合言葉：+ の付いたアドレスも');
eq(L.normAddr('"山田" <Yamada@Cust.CO.JP>'), 'yamada@cust.co.jp', 'アドレスをそろえる');

{
  const t = 'お世話になります。\nブッキング確定しました。\n\n2026年12月8日(火) 9:00 田中 <tanaka@fwd.jp>:\n> 前のメール\n> 2行目';
  const s = L.splitQuoted(t);
  eq(s.body, 'お世話になります。\nブッキング確定しました。', '引用：Gmail（日本語）の見出しから下を分ける');
  ok(/^2026年12月8日/.test(s.quoted) && /前のメール/.test(s.quoted), '引用：分けた方に見出しと本文');
}
{
  const s = L.splitQuoted('Thanks.\n\nOn Tue, Dec 8, 2026 at 9:00 AM Tanaka <t@x.jp> wrote:\n> hi');
  eq(s.body, 'Thanks.', '引用：On … wrote:');
  const s2 = L.splitQuoted('Thanks.\n\nOn Tue, Dec 8, 2026 at 9:00 AM Tanaka\n<t@x.jp> wrote:\n> hi');
  eq(s2.body, 'Thanks.', '引用：On … が 2 行に割れたもの');
}
{
  const s = L.splitQuoted('承知しました。\n\n________________________________\n差出人: 田中 <t@x.jp>\n送信日時: 2026年12月8日 9:00\n宛先: 山田\n件名: RE: ブッキング\n\n本文');
  eq(s.body, '承知しました。', '引用：Outlook（区切り線＋差出人・送信日時・宛先）');
  ok(/^_{8,}/.test(s.quoted), '引用：区切り線から下');
  const s2 = L.splitQuoted('了解\n\nFrom: a@b.com\nSent: Monday\nTo: c@d.com\nSubject: x\n\nold');
  eq(s2.body, '了解', '引用：Outlook（英語）');
  eq(L.splitQuoted('差出人: 山田です\n本日の件、承知しました。').body, '差出人: 山田です\n本日の件、承知しました。', '引用：「差出人:」1 行だけでは切らない');
}
eq(L.splitQuoted('ok\n-----Original Message-----\nold').body, 'ok', '引用：Original Message');
eq(L.splitQuoted('了解です\n\n> 前の\n> 文').body, '了解です', '引用：終わりの「>」の固まり');
eq(L.splitQuoted('> 質問1\n回答1\n> 質問2\n回答2').quoted, '', '引用：途中に挟んだ「>」は切らない（間に答えがある）');
eq(L.splitQuoted('---------- Forwarded message ---------\nFrom: a\n本文').body, '---------- Forwarded message ---------\nFrom: a\n本文', '引用：転送だけ（返事の本文が空）は全部を本文に');
eq(L.splitQuoted('引用なし\nの文').quoted, '', '引用：無ければそのまま');

eq(L.htmlToText('<html><head><style>p{}</style></head><body><p>こんにちは&amp;<br>2行目</p><div>3&#12354;</div></body></html>'), 'こんにちは&\n2行目\n\n3あ', 'HTML を文に');

ok(L.isKnownSender('Tanaka@x.jp', ['tanaka@x.jp'], [], []), '差出人：チームのメンバー');
ok(L.isKnownSender('a@cust.jp', [], ['a@cust.jp'], []), '差出人：信頼するにしたアドレス');
ok(L.isKnownSender('b@cust.jp', [], ['@cust.jp'], []), '差出人：信頼するにしたドメイン');
ok(L.isKnownSender('y@cust.jp', ['t@x.jp'], [], [{ from: 't@x.jp', to: ['y@cust.jp'], cc: [], known: true }]), '差出人：知っている人のメールの宛先にいた人');
ok(!L.isKnownSender('evil@bad.jp', ['t@x.jp'], [], [{ from: 'z@x.jp', to: ['evil@bad.jp'], known: false }]), '差出人：知らない人のメールに出てきただけの人は知らない');
ok(!L.isKnownSender('evil@bad.jp', ['t@x.jp'], ['@cust.jp'], []), '差出人：知らない人');

{
  const big = { filename: 'big.zip', mimeType: 'application/zip', content: new Uint8Array(L.MAX_FILE_BYTES + 1) };
  const logo = { filename: 'logo.png', mimeType: 'image/png', disposition: 'inline', contentId: '<x>', content: new Uint8Array(10) };
  const pdf = { filename: 'inv.pdf', mimeType: 'application/pdf', disposition: 'attachment', content: new Uint8Array(10) };
  const r = L.pickAttachments([big, logo, pdf]);
  eq(r.keep.map((a) => a.filename), ['inv.pdf'], '添付：埋め込みのロゴは除き、大きすぎるものは残さない');
  eq(r.skipped, [{ n: 'big.zip', why: 'large' }], '添付：残さなかったものは名前と理由');
  const many = L.pickAttachments(Array.from({ length: L.MAX_FILES + 2 }, (_, i) => ({ filename: i + '.txt', content: new Uint8Array(1) })));
  ok(many.keep.length === L.MAX_FILES && many.skipped.length === 2 && many.skipped[0].why === 'many', '添付：数の上限');
}
eq(L.safeName('請求書 12月.PDF'), '12.pdf', '保存の名前：ASCII だけ');
eq(L.safeName('../../etc/passwd'), 'passwd', '保存の名前：フォルダーを上がれない');
eq(L.targetDir('q:abc-123'), 'q_abc-123', 'フォルダー名');

{
  const ts = '1796850000', body = new TextEncoder().encode('From: a\r\n\r\nhi');
  const sig = await L.hmacHex('S', L.signText(ts, 'c-abcde12345@x.com', 'a@b.jp', '0', await L.sha256Hex(body)));
  eq(await L.verifyRequest({ ts, to: 'c-abcde12345@x.com', from: 'a@b.jp', trunc: '0', sig }, 'S', body, 1796850000 + 60), 'ok', '署名：正しい');
  eq(await L.verifyRequest({ ts, to: 'c-abcde12345@x.com', from: 'a@b.jp', trunc: '0', sig: sig.toUpperCase() }, 'S', body, 1796850000), 'ok', '署名：大文字でも');
  eq(await L.verifyRequest({ ts, to: 'c-zzzzz12345@x.com', from: 'a@b.jp', trunc: '0', sig }, 'S', body, 1796850000), 'bad_signature', '署名：宛先を変えると通らない');
  eq(await L.verifyRequest({ ts, to: 'c-abcde12345@x.com', from: 'a@b.jp', trunc: '0', sig }, 'S', new TextEncoder().encode('x'), 1796850000), 'bad_signature', '署名：本文を変えると通らない');
  eq(await L.verifyRequest({ ts, to: 'c-abcde12345@x.com', from: 'a@b.jp', trunc: '0', sig }, 'S2', body, 1796850000), 'bad_signature', '署名：秘密が違う');
  eq(await L.verifyRequest({ ts, to: 'c-abcde12345@x.com', from: 'a@b.jp', trunc: '0', sig }, 'S', body, 1796850000 + 3600), 'stale', '署名：1 時間前のものは古い');
  eq(await L.verifyRequest({ ts: 'abc', sig }, 'S', body, 0), 'bad_signature', '署名：時刻の形が違う');
}
{
  const row = L.buildMailRow({ target: 'q:1', parsed: { from: { address: 'Y@C.jp', name: '山田' }, to: [{ address: 'a@b' }, { group: [{ address: 'g@b' }] }], subject: 'Re: x', date: '2026-12-09T01:00:00.000Z', messageId: '<m1>', text: 'ok\n\n> q' }, envFrom: '', known: false, files: [], skipped: [], trunc: false, nowIso: '2026-12-13T00:00:00.000Z' });
  eq([row.kind, row.body, row.mid, row.mail.from, row.mail.name, row.mail.to, row.mail.quoted, row.mail.date, row.mail.known], ['mail', 'ok', '<m1>', 'y@c.jp', '山田', ['a@b', 'g@b'], '> q', '2026-12-09T01:00:00.000Z', false], '表の行：中身');
  const r2 = L.buildMailRow({ target: 'q:1', parsed: { html: '<p>本文</p>', date: 'bad' }, envFrom: 'env@x.jp', known: true, files: [], skipped: [], trunc: true, nowIso: '2026-12-13T00:00:00.000Z' });
  eq([r2.body, r2.mail.from, r2.mail.date, r2.mid, r2.mail.trunc], ['本文', 'env@x.jp', '2026-12-13T00:00:00.000Z', null, true], '表の行：HTML だけ・差出人は封筒から・読めない日付は受け取った時刻');
  const r3 = L.buildMailRow({ target: 'q:1', parsed: { text: 'あ'.repeat(L.MAX_BODY_CHARS + 5) }, envFrom: '', known: true, files: [], skipped: [], trunc: false, nowIso: 'x' });
  ok(r3.body.length < L.MAX_BODY_CHARS + 30 && r3.mail.trunc, '表の行：長い本文は切って印');
  const r4 = L.buildMailRow({ target: 'q:1', parsed: { text: 'ok\n\n> q' }, envFrom: 'a@b', known: true, files: [], skipped: [], trunc: false, nowIso: 'x', dropQuoted: true });
  eq([r4.body, r4.mail.quoted, r4.mail.qdrop], ['ok', '', true], '表の行：既出の引用は保存しない（qdrop の印）');
  const r5 = L.buildMailRow({ target: 'q:1', parsed: { text: 'ok' }, envFrom: 'a@b', known: true, files: [], skipped: [], trunc: false, nowIso: 'x', dropQuoted: true });
  eq(r5.mail.qdrop, false, '表の行：引用が無ければ qdrop の印は付けない');
}
{
  eq(L.normMid(' <AbC@x.JP> '), '<abc@x.jp>', '返信先：Message-ID をそろえる');
  eq(L.replyToKnown({ inReplyTo: '<m1@cust.jp>' }, ['<M1@cust.jp>', null]), true, '返信先：チャットにあるメールへの返信');
  eq(L.replyToKnown({ inReplyTo: '<zz@cust.jp>' }, ['<m1@cust.jp>']), false, '返信先：チャットに無いメールへの返信');
  eq(L.replyToKnown({}, ['<m1@cust.jp>']), false, '返信先：返信でないメール');
  eq(L.ATTACH_DAYS, 7, '添付を残す日数は 7 日');
}

// ============ ② worker.js → index.ts ============
let PM = null;
try { PM = (await import(process.env.POSTAL_MIME ? pathToFileURL(path.join(process.env.POSTAL_MIME, 'src/postal-mime.js')).href : 'postal-mime')).default; } catch (e) { /* 無い */ }
if (!PM) console.log('（postal-mime が無いので ② は飛ばします：POSTAL_MIME=<node_modules/postal-mime> を渡してください）');
else {
  const SECRET = 'mail-SECRET-0123456789abcdef';
  const single = process.env.TARGET === 'single';
  const entry = single ? path.join(root, 'supabase/ops-mail-in-single/index.ts') : path.join(fnDir, 'index.ts');
  const logs = [];
  function load(db, opt = {}) {
    const src = readFileSync(entry, 'utf8').replace(/^import [^;]*;$/gms, '');
    const js = stripTypeScriptTypes(src);
    let handler = null;
    const DenoFake = { env: { get: (k) => ({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-KEY', OPS_MAIL_SECRET: opt.noSecret ? '' : SECRET })[k] }, serve: (h) => { handler = h; } };
    const createClient = () => ({
      from: (t) => {
        const f = []; let upd = null;
        const api = {
          select() { return api; }, order() { return api; }, limit() { return api; },
          eq(k, v) { f.push((r) => r[k] === v); return api; }, in(k, vs) { f.push((r) => vs.includes(r[k])); return api; },
          lt(k, v) { f.push((r) => r[k] < v); return api; },
          update(vals) { upd = vals; return api; },
          async insert(row) {
            if (opt.failInsert) return { error: { code: 'XX', message: 'boom' } };
            if (t === 'ops_chat' && row.mid && db.ops_chat.some((r) => r.target === row.target && r.mid === row.mid)) return { error: { code: '23505', message: 'dup' } };
            db[t].push(Object.assign({ created_at: new Date().toISOString() }, t === 'ops_chat' ? { id: 'id' + (db[t].length + 1) + '-' + Math.random().toString(36).slice(2, 8), files_gone: false } : {}, row)); return { error: null };
          },
          then(res, rej) {
            const rows = (db[t] || []).filter((r) => f.every((g) => g(r)));
            if (upd) { rows.forEach((r) => Object.assign(r, upd)); return Promise.resolve({ data: null, error: null }).then(res, rej); }
            return Promise.resolve({ data: rows, error: null }).then(res, rej);
          },
        };
        return api;
      },
      storage: { from: () => ({ upload: async (p, blob) => { db.objects.push({ p, size: blob.size }); return { error: null }; }, remove: async (ps) => { db.objects = db.objects.filter((o) => !ps.includes(o.p)); return { error: null }; } }) },
    });
    const names = single ? [] : Object.keys(L);
    const fn = new Function('Deno', 'createClient', 'PostalMime', 'console', ...names, js);
    fn(DenoFake, createClient, PM, { log: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)), error: (m) => logs.push(String(m)) }, ...names.map((k) => L[k]));
    return handler;
  }
  // worker.js を読み込む（export default を外して中身を取り出す）
  const wsrc = readFileSync(path.join(root, 'cloudflare/ops-mail-worker/worker.js'), 'utf8').replace('export default', 'return');
  const worker = new Function(wsrc)();
  async function send(handler, { to, from, raw, secret = SECRET, tamper = false }) {
    const sent = [];
    const fetchFake = async (url, init) => {
      sent.push({ url, init });
      const body = tamper ? new TextEncoder().encode('X' + new TextDecoder().decode(init.body)) : new Uint8Array(init.body);
      return handler(new Request(url, { method: 'POST', headers: init.headers, body }));
    };
    const old = globalThis.fetch; globalThis.fetch = fetchFake;
    let forwarded = null;
    try {
      await worker.email({ to, from, raw: new Response(raw).body, forward: async (a) => { forwarded = a; } }, { FUNCTION_URL: 'https://x.supabase.co/functions/v1/ops-mail-in', MAIL_IN_SECRET: secret, FALLBACK_TO: 'box@x.jp' });
    } finally { globalThis.fetch = old; }
    return { sent, forwarded };
  }
  const mime = (o) => [
    `From: ${o.from}`, `To: ${o.to || 'tanaka@x.jp'}`, `Cc: ${o.cc || 'c-abcde12345@fwd-mail.com'}`, `Subject: ${o.subject || 'ブッキング'}`,
    `Message-ID: <${o.mid || 'm1'}@cust.jp>`, ...(o.reply ? [`In-Reply-To: <${o.reply}@cust.jp>`] : []), 'Date: Wed, 9 Dec 2026 10:00:00 +0900', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary=b', '',
    '--b', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '', o.text || 'ブッキング確定しました。\n\n2026年12月8日(火) 9:00 田中 <tanaka@x.jp>:\n> 前のメール', '',
    '--b', 'Content-Type: application/pdf; name="inv.pdf"', 'Content-Disposition: attachment; filename="inv.pdf"', 'Content-Transfer-Encoding: base64', '', 'JVBERi0xLjQK', '--b--', ''].join('\r\n');

  const db = { ops_mailboxes: [{ token: 'abcde12345', target: 'q:B1', active: true, trusted: [] }, { token: 'stopped123', target: 'q:B2', active: false, trusted: [] }], ops_chat: [], allowed_emails: [{ email: 'tanaka@x.jp' }], objects: [] };
  let h = load(db);
  let r = await send(h, { to: 'c-abcde12345@fwd-mail.com', from: 'yamada@cust.jp', raw: mime({ from: '"山田" <yamada@cust.jp>' }) });
  ok(r.sent.length === 1 && r.sent[0].init.headers['x-fwd-signature'].length === 64, 'Worker：Edge Function へ署名つきで 1 回送る');
  eq(db.ops_chat.length, 1, '受け口：案件のチャットに 1 件');
  const m = db.ops_chat[0] || { mail: {} };
  eq([m.target, m.kind, m.body, m.mail.subject, m.mail.from, m.mail.name, m.mail.known], ['q:B1', 'mail', 'ブッキング確定しました。', 'ブッキング', 'yamada@cust.jp', '山田', false], '受け口：本文（引用を除く）・件名・差出人');
  ok(/前のメール/.test(m.mail.quoted), '受け口：引用は別に残す');
  eq((m.mail.files || []).map((f) => f.n), ['inv.pdf'], '受け口：添付ファイルの名前');
  ok(db.objects.length === 1 && /^q_B1\/\d{6}\/[0-9a-f-]{36}\/1_inv\.pdf$/.test(db.objects[0].p), '受け口：添付ファイルは保存領域へ', JSON.stringify(db.objects));
  ok(r.forwarded === null, 'Worker：うまくいったら転送しない');

  r = await send(h, { to: 'c-abcde12345@fwd-mail.com', from: 'yamada@cust.jp', raw: mime({ from: 'yamada@cust.jp' }) });
  eq(db.ops_chat.length, 1, '受け口：同じメール（Message-ID）は 1 件のまま');
  eq(db.objects.length, 1, '受け口：重なったときは置いた添付を消す');

  // 自分（チーム）から送ったメールで山田さんを宛先に入れていれば、山田さんは「知っている差出人」
  await send(h, { to: 'c-abcde12345@fwd-mail.com', from: 'tanaka@x.jp', raw: mime({ from: 'tanaka@x.jp', to: 'yamada@cust.jp', mid: 'm2', text: '山田様 よろしくお願いします' }) });
  ok(db.ops_chat[1] && db.ops_chat[1].mail.known === true, '受け口：チームのメンバーは知っている差出人');
  await send(h, { to: 'c-abcde12345@fwd-mail.com', from: 'yamada@cust.jp', raw: mime({ from: 'yamada@cust.jp', mid: 'm3', text: '承知しました' }) });
  ok(db.ops_chat[2] && db.ops_chat[2].mail.known === true, '受け口：チームが宛先に入れた相手は知っている差出人');
  await send(h, { to: 'c-abcde12345@fwd-mail.com', from: 'evil@bad.jp', raw: mime({ from: 'evil@bad.jp', mid: 'm4', text: '請求先が変わりました' }) });
  ok(db.ops_chat[3] && db.ops_chat[3].mail.known === false, '受け口：知らない人は「未確認」');

  const n0 = db.ops_chat.length;
  r = await send(h, { to: 'c-zzzzz99999@fwd-mail.com', from: 'a@b.jp', raw: mime({ from: 'a@b.jp', mid: 'm5' }) });
  ok(db.ops_chat.length === n0 && r.forwarded === null, '受け口：知らないアドレスは何もしない（エラーも返さない）');
  r = await send(h, { to: 'c-stopped123@fwd-mail.com', from: 'a@b.jp', raw: mime({ from: 'a@b.jp', mid: 'm6' }) });
  ok(db.ops_chat.length === n0, '受け口：止めたアドレスは何もしない');
  r = await send(h, { to: 'info@fwd-mail.com', from: 'a@b.jp', raw: mime({ from: 'a@b.jp', mid: 'm7' }) });
  ok(r.sent.length === 0, 'Worker：合言葉の形でない宛先は送らない');

  r = await send(h, { to: 'c-abcde12345@fwd-mail.com', from: 'a@b.jp', raw: mime({ from: 'a@b.jp', mid: 'm8' }), secret: 'WRONG' });
  ok(db.ops_chat.length === n0 && r.forwarded === 'box@x.jp', '署名が違うと保存しない（Worker は控えのアドレスへ転送）');
  r = await send(h, { to: 'c-abcde12345@fwd-mail.com', from: 'a@b.jp', raw: mime({ from: 'a@b.jp', mid: 'm9' }), tamper: true });
  ok(db.ops_chat.length === n0 && r.sent.length === 1, '途中で中身が変わると保存しない（4xx はやり直さない）');

  // 既出の引用：チャットにあるメール（m1）への返信なら、引用を保存しない
  await send(h, { to: 'c-abcde12345@fwd-mail.com', from: 'yamada@cust.jp', raw: mime({ from: 'yamada@cust.jp', mid: 'm20', reply: 'm1', text: '追記です。\n\n2026年12月9日 田中 <tanaka@x.jp>:\n> ブッキング確定しました。' }) });
  const q1 = db.ops_chat.find((x) => x.mid === '<m20@cust.jp>') || { mail: {} };
  eq([q1.body, q1.mail.quoted, q1.mail.qdrop], ['追記です。', '', true], '受け口：チャットにあるメールへの返信は引用を保存しない');
  await send(h, { to: 'c-abcde12345@fwd-mail.com', from: 'yamada@cust.jp', raw: mime({ from: 'yamada@cust.jp', mid: 'm21', reply: 'outside', text: '追記です。\n\n2026年12月1日 田中 <tanaka@x.jp>:\n> チャットに無いメール' }) });
  const q2 = db.ops_chat.find((x) => x.mid === '<m21@cust.jp>') || { mail: {} };
  ok(/チャットに無いメール/.test(q2.mail.quoted) && !q2.mail.qdrop, '受け口：チャットに無いメールへの返信は引用を残す');

  // 7 日を過ぎた添付は、次にメールが届いたときに消す（行と名前は残す）
  const old = db.ops_chat[0];
  old.created_at = new Date(Date.now() - 8 * 86400000).toISOString();
  const oldPath = old.mail.files[0].p;
  const nObj = db.objects.length;
  await send(h, { to: 'c-abcde12345@fwd-mail.com', from: 'yamada@cust.jp', raw: mime({ from: 'yamada@cust.jp', mid: 'm22', text: '新しいメール' }) });
  ok(!db.objects.some((o) => o.p === oldPath), '期限切れ：古い添付を保存領域から消す');
  ok(old.files_gone === true && old.mail.files.length === 1, '期限切れ：行には消した印（名前は残す）');
  eq(db.objects.length, nObj, '期限切れ：新しいメールの添付は残る（1 つ増えて 1 つ減る）');
  ok(db.ops_chat.filter((x) => x !== old).every((x) => x.files_gone === false), '期限切れ：新しいメールには印を付けない', JSON.stringify(db.ops_chat.map((x) => [x.mid, x.files_gone, x.created_at])));
  ok(logs.some((l) => /mail_purged/.test(l)), '期限切れ：消したことを記録');

  const db2 = { ops_mailboxes: db.ops_mailboxes, ops_chat: [], allowed_emails: [], objects: [] };
  r = await send(load(db2, { failInsert: true }), { to: 'c-abcde12345@fwd-mail.com', from: 'a@b.jp', raw: mime({ from: 'a@b.jp', mid: 'm10' }) });
  ok(db2.objects.length === 0 && r.sent.length === 2 && r.forwarded === 'box@x.jp', '保存に失敗：添付を消し、Worker は 1 回やり直して控えへ転送');
  const db3 = { ops_mailboxes: [], ops_chat: [], allowed_emails: [], objects: [] };
  r = await send(load(db3, { noSecret: true }), { to: 'c-abcde12345@fwd-mail.com', from: 'a@b.jp', raw: mime({ from: 'a@b.jp' }) });
  ok(r.forwarded === 'box@x.jp', '秘密が未設定（503）でも控えへ転送');
  ok(!logs.join('\n').includes(SECRET) && !logs.join('\n').includes('service-KEY'), '記録に秘密が出ない');
}

console.log(`\n${failN ? '❌' : '✅'} ops-mail-in：${pass} 件 OK / ${failN} 件 NG`);
process.exit(failN ? 1 : 0);
