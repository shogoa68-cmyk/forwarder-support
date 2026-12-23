// 📤 チャットからメールを送る Edge Function（ops-mail-send）の試験。Supabase・Resend へは接続しない（偽物に差し替える）。
// 使い方：node scripts/ops-mail-tests/ops-mail-send-test.mjs   （Node 22.13 以上）
//        TARGET=single …  で貼り付け用の 1 枚版（supabase/ops-mail-send-single/index.ts）を試験
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const fnDir = path.join(root, 'supabase/functions/ops-mail-send');
const L = await import(path.join(fnDir, 'logic.ts'));
let pass = 0, failN = 0;
function ok(cond, name, extra = '') { if (cond) pass++; else { failN++; console.log('✗ NG:', name, extra); } }
function eq(a, b, name) { ok(JSON.stringify(a) === JSON.stringify(b), name, ' 実際=' + JSON.stringify(a) + ' 期待=' + JSON.stringify(b)); }

// ============ ① logic.ts ============
eq(L.parseAddrs('a@x.jp, 山田 <B@Y.JP>; a@x.jp、c@z.co'), { ok: ['a@x.jp', 'b@y.jp', 'c@z.co'], bad: [] }, '宛先：区切り・名前つき・重なり・大文字');
eq(L.parseAddrs(['a@x.jp', 'あいう', 'b@']).bad, ['あいう', 'b@'], '宛先：形のおかしいもの');
ok(L.localOk('yamada') && L.localOk('s.aoki') && !L.localOk('c-abc') && !L.localOk('postmaster') && !L.localOk('a') && !L.localOk('Yamada') && !L.localOk('ya..m') && !L.localOk('yam.'), '送信用の名前の決まり');
eq(L.fromHeader('山田"<x>\r\nBcc: z', 'yamada', 'd.com'), '"山田 x Bcc: z" <yamada@d.com>', '表示名：見出しを壊す文字・改行を除く');
eq(L.fromHeader('', 'yamada', 'd.com'), 'yamada@d.com', '表示名が無いとき');
eq([L.replySubject('ブッキング'), L.replySubject('Re: x'), L.replySubject('RE：x')], ['Re: ブッキング', 'Re: x', 'RE：x'], '返信の件名');
const base = { to: 'a@x.jp', cc: '', subject: '件名', body: '本文' };
eq(L.checkSend(base, 'd.com').err, '', '確認：ふつうに送れる');
eq(L.checkSend({ ...base, to: '' }, 'd.com').err, 'no_to', '確認：宛先なし');
eq(L.checkSend({ ...base, to: 'x' }, 'd.com').err, 'bad_addr', '確認：形のおかしい宛先');
eq(L.checkSend({ ...base, cc: Array.from({ length: 10 }, (_, i) => 'u' + i + '@x.jp') }, 'd.com').err, 'too_many', '確認：宛先は合わせて 10 件まで');
eq(L.checkSend({ ...base, cc: 'c-abcde12345@d.com' }, 'd.com').err, 'own_domain', '確認：自分たちのドメインへは送らない');
eq(L.checkSend({ ...base, subject: ' ' }, 'd.com').err, 'no_subject', '確認：件名なし');
eq(L.checkSend({ ...base, body: '\n ' }, 'd.com').err, 'no_body', '確認：本文なし');
eq(L.checkSend({ ...base, body: 'x'.repeat(20001) }, 'd.com').err, 'body_long', '確認：本文が長すぎる');
eq(L.checkSend({ ...base, subject: 'a\r\nBcc: z@z.jp' }, 'd.com').subject, 'a Bcc: z@z.jp', '確認：件名の改行は空白に（見出しを足せない）');
eq(L.checkSend({ ...base, to: 'a@x.jp', cc: 'a@x.jp, b@x.jp' }, 'd.com').cc, ['b@x.jp'], '確認：To にある人は CC から外す');
{
  const rows = [{ created_by: 'me@x', mail: { n: 30 } }, { created_by: 'o@x', mail: { n: 50 } }];
  eq(L.dayLeft(rows, 'me@x', 5).ok, true, '1 日の数：まだ送れる');
  eq(L.dayLeft(rows, 'me@x', 11).why, 'day_member', '1 日の数：1 人の上限（40）');
  eq(L.dayLeft(rows, 'x@x', 11).why, 'day_team', '1 日の数：チームの上限（90）');
}
{
  const p = L.resendPayload({ from: 'f', to: ['a@x'], cc: [], replyTo: 'c-1@d', subject: 's', text: 't', messageId: '<m@d>', inReplyTo: '<o@x>' });
  eq([p.reply_to, p.headers['Message-ID'], p.headers['In-Reply-To'], 'cc' in p], ['c-1@d', '<m@d>', '<o@x>', false], '送信の形：返信先は案件のアドレス・返信の見出し・CC なしは送らない');
}
{
  const T = 'j:J1', d = 'out/j_J1/0f1e2d3c-aaaa/';
  eq(L.checkAtts(undefined, T), { err: '', dir: '', up: [], mail: [] }, '添付：無しでよい');
  const a = L.checkAtts([{ k: 'up', p: d + '1_a.pdf', n: '見積.pdf' }, { k: 'mail', id: 'orig-1234', i: 0 }], T);
  eq([a.err, a.dir, a.up, a.mail], ['', 'out/j_J1/0f1e2d3c-aaaa', [{ p: d + '1_a.pdf', n: '見積.pdf' }], [{ id: 'orig-1234', i: 0 }]], '添付：置いたファイルと届いた添付');
  eq(L.checkAtts([{ k: 'up', p: 'out/j_J2/0f1e2d3c-aaaa/1_a.pdf' }], T).err, 'att_bad', '添付：ほかの案件の場所は不可');
  eq(L.checkAtts([{ k: 'up', p: 'j_J1/1_a.pdf' }], T).err, 'att_bad', '添付：受け取った添付の場所は直接指定できない');
  eq(L.checkAtts([{ k: 'up', p: d + '../x/1_a.pdf' }], T).err, 'att_bad', '添付：../ で外へ出られない');
  eq(L.checkAtts([{ k: 'up', p: d + '1_a.pdf' }, { k: 'up', p: 'out/j_J1/99999999-bbbb/1_b.pdf' }], T).err, 'att_bad', '添付：1 通に 1 つのフォルダー');
  eq(L.checkAtts([{ k: 'up', p: d + '1_a.exe', n: 'a.exe' }], T).err, 'att_type', '添付：実行ファイルは不可');
  eq(L.checkAtts([{ k: 'up', p: d + '1_a.pdf', n: 'tool.js' }], T).err, 'att_type', '添付：元の名前でも危ない種類を見る');
  eq(L.checkAtts(Array.from({ length: 11 }, (_, i) => ({ k: 'mail', id: 'orig-1234', i })), T).err, 'att_many', '添付：11 個は不可');
  eq(L.checkAtts([{ k: 'mail', id: 'x', i: 0 }], T).err, 'att_bad', '添付：届いた添付の指定の形');
  eq(L.attTotalErr([{ n: 'a.pdf', s: 10 * 1048576 + 1 }]), 'att_large', '添付：1 つ 10MB まで');
  eq(L.attTotalErr([{ n: 'a.pdf', s: 9e6 }, { n: 'b.pdf', s: 9e6 }, { n: 'c.pdf', s: 4e6 }]), 'att_total', '添付：合計 20MB まで');
  eq(L.attTotalErr([{ n: 'a.pdf', s: 9e6 }, { n: 'b.xlsx', s: 9e6 }]), '', '添付：合計 18MB は送れる');
  ok(L.mailFileAlive({ created_at: new Date().toISOString() }, Date.now()) && !L.mailFileAlive({ created_at: new Date(Date.now() - 8 * 864e5).toISOString() }, Date.now()) && !L.mailFileAlive({ files_gone: true }, Date.now()), '添付：届いた添付は 7 日まで');
  { const old = { created_at: new Date(Date.now() - 30 * 864e5).toISOString(), files_gone: true, mail: { files: [{ n: 'a' }, { n: 'b', gone: 1 }] } };
    ok(L.mailFileAlive(old, Date.now(), true, 0) && !L.mailFileAlive(old, Date.now(), true, 1) && !L.mailFileAlive(old, Date.now(), false, 0), '添付：📌 札を付けて残した添付は 7 日を過ぎても付けられる（gone の印があれば不可）'); }
  const p = L.resendPayload({ from: 'f', to: ['a@x'], cc: [], replyTo: 'r', subject: 's', text: 't', messageId: '<m@d>', attachments: [{ filename: '見積.pdf', path: 'https://s/sign?token=1' }] });
  eq(p.attachments, [{ filename: '見積.pdf', path: 'https://s/sign?token=1' }], '添付：送信サービスへはリンクで渡す');
  eq('attachments' in L.resendPayload({ from: 'f', to: ['a@x'], cc: [], replyTo: 'r', subject: 's', text: 't', messageId: '<m@d>' }), false, '添付：無いときは送らない');
  eq(L.targetDir('q:ab/c'), 'q_ab_c', '添付：案件のフォルダー名');
}
eq(L.providerErr(403, { name: 'validation_error', message: 'The domain is not verified' }), 'domain_unverified', 'サービスのエラー：ドメイン未確認');
eq(L.providerErr(429, {}), 'provider_limit', 'サービスのエラー：上限');

// 🏢 不審に思われないように（会社名・署名と案内文・本人の会社アドレスを CC）
eq([L.brandName('山田 太郎', '株式会社JCT'), L.brandName('山田（株式会社 JCT）', '株式会社JCT'), L.brandName('山田', '')], ['山田 太郎（株式会社JCT）', '山田（株式会社 JCT）', '山田'], '会社名：表示名に足す（もう入っていれば足さない）');
ok(L.ccAddrOk('Yamada@jctyo.co.jp', 'd.com') && !L.ccAddrOk('yamada@d.com', 'd.com') && !L.ccAddrOk('x@sub.d.com', 'd.com') && !L.ccAddrOk('あ', 'd.com') && !L.ccAddrOk('', 'd.com'), '会社アドレス：受け取り用ドメインは使えない');
eq(L.renderFooter('{会社名}\n{名前}\nTEL 03\n{会社アドレス}\n※{送信元}', { company: 'JCT', name: '山田', ccAddr: '', from: 'y@d.com' }), 'JCT\n山田\nTEL 03\n※y@d.com', '署名：空の差し込みの行は省く');
{
  const a = L.applyBrand({ brand: { company: '株式会社JCT' }, name: '山田', ccAddr: 'yamada@jctyo.co.jp', fromAddr: 'yamada@d.com', to: ['sato@c.jp'], cc: [], ownDomain: 'd.com' });
  eq([a.name, a.cc, a.addCc], ['山田（株式会社JCT）', ['yamada@jctyo.co.jp'], 'yamada@jctyo.co.jp'], 'まとめ：名前に会社名・本人の会社アドレスを CC');
  ok(/株式会社JCT/.test(a.foot) && /yamada@d\.com/.test(a.foot) && /写し（CC）/.test(a.foot), 'まとめ：既定の署名と案内文', a.foot);
  const b2 = L.applyBrand({ brand: { company: 'JCT', cc: false, sig: false }, name: '山田', ccAddr: 'yamada@jctyo.co.jp', fromAddr: 'y@d.com', to: ['s@c.jp'], cc: [], ownDomain: 'd.com' });
  eq([b2.cc, b2.foot, b2.name], [[], '', '山田（JCT）'], 'まとめ：CC・署名を切れる');
  const b3 = L.applyBrand({ brand: { company: 'JCT', cc: false }, name: '山田', ccAddr: 'yamada@jctyo.co.jp', fromAddr: 'y@d.com', to: ['s@c.jp'], cc: [], ownDomain: 'd.com' });
  ok(!/jctyo/.test(b3.foot), 'まとめ：CC しないときは署名の「写し」の行も出さない', b3.foot);
  const b4 = L.applyBrand({ brand: null, name: '山田（JCT）', ccAddr: '', fromAddr: 'y@d.com', to: ['s@c.jp'], cc: ['t@c.jp'], ownDomain: 'd.com' });
  eq([b4.name, b4.cc, b4.foot], ['山田（JCT）', ['t@c.jp'], ''], 'まとめ：設定が無ければ今までどおり');
  const b5 = L.applyBrand({ brand: { company: 'JCT' }, name: '山田', ccAddr: 'yamada@jctyo.co.jp', fromAddr: 'y@d.com', to: ['yamada@jctyo.co.jp'], cc: [], ownDomain: 'd.com' });
  eq(b5.cc, [], 'まとめ：宛先にもう入っていれば CC に重ねない');
  eq(L.withFooter('本文\n\n', 'F'), '本文\n\nF', '本文の後ろに署名');
  // 📥 送ったメールの写し（BCC）をチームのバックアップへ（2026-12）
  const ar = L.applyBrand({ brand: { archive: ' Backup@Corp.jp ' }, name: '山田', ccAddr: '', fromAddr: 'y@d.com', to: ['s@c.jp'], cc: [], ownDomain: 'd.com' });
  eq([ar.archive, ar.cc], ['backup@corp.jp', []], '写し：会社名が無くても写しの先を返す（CC には入れない）');
  eq([L.applyBrand({ brand: { archive: 'backup@corp.jp' }, name: 'y', fromAddr: 'y@d.com', to: ['backup@corp.jp'], cc: [], ownDomain: 'd.com' }).archive,
      L.applyBrand({ brand: { archive: 'backup@corp.jp' }, name: 'y', fromAddr: 'y@d.com', to: ['s@c.jp'], cc: [], bcc: ['backup@corp.jp'], ownDomain: 'd.com' }).archive,
      L.applyBrand({ brand: { archive: 'x@sub.d.com' }, name: 'y', fromAddr: 'y@d.com', to: ['s@c.jp'], cc: [], ownDomain: 'd.com' }).archive,
      L.applyBrand({ brand: { archive: 'あ' }, name: 'y', fromAddr: 'y@d.com', to: ['s@c.jp'], cc: [], ownDomain: 'd.com' }).archive], ['', '', '', ''], '写し：宛先・BCC にもう入っている／受け取り用ドメイン／形のおかしいものは付けない');
  eq(L.sentRow({ target: 'j:1', by: 'a', fromAddr: 'f', fromName: 'n', to: [], cc: [], subject: 's', body: 'b', mid: 'm', re: '', pid: '', nowIso: 'x', foot: 'F', addCc: 'c@x' }).mail.foot, 'F', 'チャットに署名を残す');
}
// ↩ 前のメールの引用（Outlook と同じ）
{
  const o = { id: 'o', kind: 'mail', body: 'ブッキング確定しました。\n\nよろしくお願いします。', created_at: '2026-12-15T05:00:00.000Z',
    mail: { from: 'Yamada@Cust.jp', name: '山田', date: '2026-12-15T05:00:00.000Z', quoted: '2026年12月8日 田中 <t@x.com>:\n> 前のメール', to: ['c-abcde12345@d.com'], cc: [] } };
  eq(L.quoteHead(o), '2026年12月15日(火) 14:00 山田 <yamada@cust.jp>:', '引用：見出しは日本時間・曜日・名前 <アドレス>:');
  const q = L.buildQuote(o, [], 'd.com');
  eq(q.split('\n'), ['> 2026年12月15日(火) 14:00 山田 <yamada@cust.jp>:', '> ブッキング確定しました。', '>', '> よろしくお願いします。', '>', '> 2026年12月8日 田中 <t@x.com>:', '> > 前のメール'], '引用：返信元の本文と、その下の前のやりとり（行頭「> 」・入れ子）');
  eq(L.withQuote('本文\n\n――\n署名\n', '> x'), '本文\n\n――\n署名\n\n> x', '引用：署名の下に付ける');
  // 返信元に引用が無い（チャットに同じものがあるため保存していない）→ チャットから、同じ社外の人がかかわる前のやりとりを足す
  const t = m => new Date(Date.parse('2026-12-15T05:00:00.000Z') - m * 60000).toISOString();
  const o2 = Object.assign({}, o, { mail: Object.assign({}, o.mail, { quoted: '', qdrop: true }) });
  const older = [
    { id: 's1', kind: 'sent', body: '送った返事', created_at: t(10), mail: { from: 'me@d.com', name: '自分', to: ['yamada@cust.jp'], cc: [], foot: '――\n署名' } },
    { id: 'v1', kind: 'mail', body: '代理店のメール', created_at: t(20), mail: { from: 'sato@sv.jp', name: '佐藤', to: ['c-abcde12345@d.com'], cc: [] } },
    { id: 'm0', kind: 'mail', body: '最初の依頼', created_at: t(30), mail: { from: 'kato@cust.jp', name: '加藤', to: ['c-abcde12345@d.com'], cc: ['yamada@cust.jp'] } },
    { id: 'late', kind: 'mail', body: 'あとのメール', created_at: t(-5), mail: { from: 'yamada@cust.jp', to: [], cc: [] } },
    { id: 'n1', kind: 'note', body: '社内メモ', created_at: t(15), mail: null },
  ];
  eq(L.pickHistory(o2, older, 'd.com').map(r => r.id), ['s1', 'm0'], '引用：同じ社外の人がかかわる前のやりとりだけ（代理店・あと・社内メモは入れない）');
  const q2 = L.buildQuote(o2, older, 'd.com');
  ok(/> 送った返事\n>\n> ――\n> 署名/.test(q2) && /> 最初の依頼/.test(q2) && !/代理店のメール|社内メモ|あとのメール/.test(q2), '引用：前のやりとりを見出しつきで（送ったメールは署名も）', q2);
  eq(L.pickHistory(o, older, 'd.com'), [], '引用：返信元に引用が残っていればチャットからは足さない');
  ok(/…（長いため、ここまで）$/.test(L.buildQuote(Object.assign({}, o, { body: 'あ'.repeat(30000) }), [], 'd.com', 1000)), '引用：長すぎるときは途中まで');
  ok(L.sentRow({ target: 'j:1', by: 'a', fromAddr: 'f', fromName: 'n', to: [], cc: [], subject: 's', body: 'b', mid: 'm', re: 'o', pid: '', nowIso: 'x', quoted: '> q' }).mail.quoted === '> q', '引用：チャットには本文と分けて残す');
  // 📜 引用から外れた古いやりとりは 1 通 1 行の要点に
  const many = [];
  for (let i = 1; i <= 9; i++) many.push({ id: 'h' + i, kind: i % 3 ? 'mail' : 'sent', body: (i % 2 ? '山田様\n\nいつもお世話になっております。\n' : '') + '本文' + i + 'の中身です', created_at: t(i * 10), ai: i === 2 ? { sum: 'ETD を 12/27 に変更したい' } : null,
    mail: { from: i % 3 ? 'yamada@cust.jp' : 'me@d.com', name: i % 3 ? '山田' : '佐藤', subject: i === 7 ? '【機密】価格' : 'Re: 見積', to: ['yamada@cust.jp', 'c-abcde12345@d.com'], cc: [] } });
  many.push({ id: 'cf', kind: 'mail', body: '秘密', created_at: t(200), ai: { skip: 'off' }, mail: { from: 'yamada@cust.jp', to: [], cc: [] } });
  const q3 = L.buildQuote(o2, many, 'd.com');
  const tail = q3.slice(q3.indexOf('これより前のやりとり'));
  ok(/^> ※ メールが長くなりすぎないよう/m.test(q3) && q3.indexOf('これより前のやりとり') > q3.indexOf('> 本文5の中身'), '要点：全文 5 通の後ろに見出しと一言', q3);
  eq((tail.match(/^> \d\d\/\d\d /gm) || []).length, 3, '要点：6 通目より古い 4 通のうち機密の 1 通を除いた 3 行（AI に読ませない設定のメールも除く）', tail);
  ok(/本文9の中身です/.test(tail) && !/本文7|秘密|山田様|お世話/.test(tail), '要点：あいさつ・宛名は飛ばし、機密は出さない', tail);
  ok(tail.indexOf('本文9') < tail.indexOf('本文6'), '要点：古い順', tail);
  ok(/自社 佐藤：本文6/.test(tail), '要点：送ったメールは「自社 名前」', tail);
  eq(L.digestPoint({ ai: { sum: 'ETD を 12/27 に変更したい' }, body: 'x' }), 'ETD を 12/27 に変更したい', '要点：AI の 1 行があればそれ');
  ok(/…ほか 5 通（さらに前）/.test(L.buildDigest(Array.from({ length: 8 }, (_, i) => ({ kind: 'mail', body: 'b' + i, created_at: t(i), mail: { from: 'a@x.jp' } })), 3)), '要点：多いときは「…ほか N 通」');
  const q4 = L.buildQuote(Object.assign({}, o2, { body: 'あ'.repeat(30000) }), many, 'd.com', 2000);
  ok(/これより前のやりとり/.test(q4) && /…（長いため、ここまで）/.test(q4), '要点：長くて切るときも一覧は残す');
  eq(L.buildQuote(o2, many.slice(0, 5), 'd.com').indexOf('これより前'), -1, '要点：5 通以内なら一覧は出さない');
}
// 🏢 引用に入れる前のやりとりは、自社を除いて返信元と同じ会社の人だけ（2026-12）
{
  const t = m => new Date(Date.parse('2026-12-15T05:00:00.000Z') - m * 60000).toISOString();
  const orig = { id: 'o', kind: 'mail', body: 'お客様の返事', created_at: t(0), mail: { from: 'yamada@cust.jp', name: '山田', to: ['c-abcde12345@d.com'], cc: ['tanaka@jct.co.jp'], quoted: '', qdrop: true } };
  const older = [
    { id: 'c1', kind: 'sent', body: 'お客様へ送った', created_at: t(10), mail: { from: 'tanaka@d.com', to: ['yamada@cust.jp'], cc: ['tanaka@jct.co.jp'] } },
    { id: 'v1', kind: 'mail', body: 'サブコンの見積 原価 100', created_at: t(20), mail: { from: 'sato@sv.jp', to: ['tanaka@jct.co.jp'], cc: ['c-abcde12345@d.com'] } },
    { id: 'v2', kind: 'mail', body: '自社からサブコンへ', created_at: t(30), mail: { from: 'tanaka@jct.co.jp', to: ['sato@sv.jp'], cc: ['c-abcde12345@d.com'] } },
    { id: 'x1', kind: 'mail', body: 'お客様がサブコンを CC', created_at: t(40), mail: { from: 'kato@cust.jp', to: ['c-abcde12345@d.com'], cc: ['sato@sv.jp'] } },
    { id: 'c2', kind: 'mail', body: 'お客様の同僚', created_at: t(50), mail: { from: 'kato@cust.jp', to: ['c-abcde12345@d.com', 'tanaka@jct.co.jp'], cc: [] } },
    { id: 'g1', kind: 'mail', body: 'フリーメールの別人', created_at: t(60), mail: { from: 'abc@gmail.com', to: ['c-abcde12345@d.com'], cc: ['tanaka@jct.co.jp'] } },
    { id: 'z1', kind: 'mail', body: '自社だけのメール', created_at: t(70), mail: { from: 'tanaka@jct.co.jp', to: ['c-abcde12345@d.com'], cc: [] } },
  ];
  const self = { domains: ['jct.co.jp'], addrs: ['me@gmail.com'] };
  eq(L.pickHistory(orig, older, 'd.com', self).map(r => r.id), ['c1', 'c2'], '同じ会社だけ：自社を相手に数えず、お客様の会社（同じドメインの同僚も）だけ。サブコンが 1 人でも入るメール・自社だけのメールは入れない');
  ok(L.pickHistory(orig, older, 'd.com').map(r => r.id).includes('c1') && !L.pickHistory(orig, older, 'd.com').map(r => r.id).includes('v1'), '同じ会社だけ：自社の設定が無くても、ほかの会社とのメールは入れない');
  const q = L.buildQuote(orig, older, 'd.com', L.QUOTE_MAX, 'ja', self);
  ok(/お客様へ送った/.test(q) && !/原価|サブコンへ|サブコンを CC|フリーメール/.test(q), '同じ会社だけ：引用にサブコン・代理店とのやりとりが入らない', q);
  eq([L.partyKey('a@x.co.jp'), L.partyKey('b@gmail.com')], ['@x.co.jp', 'b@gmail.com'], '同じ会社だけ：会社はドメイン・フリーメールはアドレス');
  const sv = Object.assign({}, orig, { mail: Object.assign({}, orig.mail, { from: 'sato@sv.jp' }) });
  eq(L.pickHistory(sv, older, 'd.com', self).map(r => r.id), ['v1', 'v2'], '同じ会社だけ：サブコンへの返信にはサブコンとのやりとりだけ');
}
// 🌐 英語で送る（2026-12）
{
  const o = { id: 'o', kind: 'mail', body: 'Booking confirmed.', created_at: '2026-12-15T05:00:00.000Z',
    mail: { from: 'Tom@Agent.com', name: 'Tom', date: '2026-12-15T05:00:00.000Z', quoted: '', qdrop: true, to: ['c-abcde12345@d.com'], cc: [] } };
  eq(L.quoteHead(o, 'en'), 'On Tue, Dec 15, 2026 at 14:00 JST Tom <tom@agent.com> wrote:', '英語：引用の見出しは Gmail（英語）と同じ形');
  eq(L.quoteHead(o, 'ja'), '2026年12月15日(火) 14:00 Tom <tom@agent.com>:', '英語：日本語を選べば今までどおり');
  const t = m => new Date(Date.parse('2026-12-15T05:00:00.000Z') - m * 60000).toISOString();
  const many = [];
  for (let i = 1; i <= 8; i++) many.push({ id: 'e' + i, kind: i === 6 ? 'sent' : 'mail', body: i === 7 ? 'Dear Tom,\nPlease send the SI.' : '本文' + i, created_at: t(i * 10),
    ai: i === 6 ? { sum: 'ETD 変更', sumEn: 'Asked to change ETD to Dec 27' } : i === 8 ? { sum: '日本語だけ' } : null,
    mail: { from: i === 6 ? 'me@d.com' : 'tom@agent.com', name: i === 6 ? 'Sato' : 'Tom', to: ['tom@agent.com'], cc: [] } });
  const q = L.buildQuote(o, many, 'd.com', L.QUOTE_MAX, 'en');
  ok(/^> On Tue, Dec 15, 2026 at 14:00 JST Tom <tom@agent\.com> wrote:/.test(q), '英語：返信元の見出し', q);
  ok(/> ──── Earlier messages \(summary, oldest first\) ────\n> \* To keep this email short/.test(q) && !/これより前|※ メール/.test(q), '英語：要点の見出しと一言も英語', q);
  ok(/\(us\) Sato: Asked to change ETD to Dec 27/.test(q), '英語：送ったメールは「(us) 名前」・英語の要点（ai.sumEn）を使う', q);
  ok(/Tom: Please send the SI\./.test(q), '英語：英語の要点が無いメールは本文のはじめの 1 行（あいさつは飛ばす）', q);
  ok(/Tom: 本文8/.test(q), '英語：古いメール（英語の要点なし）は日本語の要点ではなく本文の 1 行', q);
  ok(/\.\.\. and 2 more \(earlier\)/.test(L.buildDigest(Array.from({ length: 5 }, (_, i) => ({ kind: 'mail', body: 'b' + i, created_at: t(i), mail: { from: 'a@x.jp' } })), 3, 'en')), '英語：多いときは「... and N more」');
  ok(/\.\.\. \(truncated\)/.test(L.buildQuote(Object.assign({}, o, { body: 'a'.repeat(30000), mail: Object.assign({}, o.mail, { quoted: 'x' }) }), [], 'd.com', 1000, 'en')), '英語：長いときの切れ目も英語');
  const brand = { company: '株式会社JCT', companyEn: 'JCT Co., Ltd.' };
  const a = L.applyBrand({ brand, name: 'Yamada', ccAddr: 'yamada@jctyo.co.jp', fromAddr: 'yamada@d.com', to: ['tom@agent.com'], cc: [], ownDomain: 'd.com', lang: 'en' });
  eq(a.name, 'Yamada (JCT Co., Ltd.)', '英語：相手に見える名前は英語の会社名・半角のかっこ');
  ok(/This email is sent from the project mailbox of JCT Co\., Ltd\. \(yamada@d\.com\)/.test(a.foot) && /company address of the person in charge \(yamada@jctyo\.co\.jp\)/.test(a.foot) && !/※/.test(a.foot), '英語：既定の英語の署名・案内文', a.foot);
  const b = L.applyBrand({ brand: { company: 'JCT', footerEn: 'Best regards,\n{名前}\n{会社名}' }, name: 'Yamada', ccAddr: '', fromAddr: 'y@d.com', to: ['t@a.com'], cc: [], ownDomain: 'd.com', lang: 'en' });
  eq(b.foot, 'Best regards,\nYamada\nJCT', '英語：管理者の英語のひな形・英語の会社名が無ければ日本語の会社名');
  const c = L.applyBrand({ brand, name: 'Yamada', ccAddr: '', fromAddr: 'y@d.com', to: ['t@a.com'], cc: [], ownDomain: 'd.com' });
  ok(c.name === 'Yamada（株式会社JCT）' && /案件連絡用アドレス/.test(c.foot), '英語：言葉を指定しなければ今までどおり日本語');
  eq(L.langOf('en') + L.langOf('fr') + L.langOf(undefined), 'enjaja', '英語：言葉は en のときだけ英語');
  eq(L.sentRow({ target: 'j:1', by: 'a', fromAddr: 'f', fromName: 'n', to: [], cc: [], subject: 's', body: 'b', mid: 'm', re: '', pid: '', nowIso: 'x', lang: 'en' }).mail.lang, 'en', '英語：チャットに英語で送った印');
}

// ✍ BCC・書式つきの本文（2026-12）
{
  const base2 = { to: 'a@x.jp', subject: 's', body: 'b' };
  eq(L.checkSend({ ...base2, cc: 'b@x.jp', bcc: 'a@x.jp, b@x.jp, c@x.jp' }, 'd.com').bcc, ['c@x.jp'], 'BCC：宛先・CC にいる人は外す');
  eq(L.checkSend({ ...base2, bcc: Array.from({ length: 10 }, (_, i) => 'u' + i + '@x.jp') }, 'd.com').err, 'too_many', 'BCC：宛先・CC・BCC を合わせて 10 件まで');
  eq(L.checkSend({ ...base2, bcc: 'c-abcde12345@d.com' }, 'd.com').err, 'own_domain', 'BCC：自分たちのドメインへは送らない');
  eq(L.checkSend({ ...base2, bcc: 'x' }, 'd.com').err, 'bad_addr', 'BCC：形のおかしいアドレス');
  eq(L.checkSend({ ...base2, html: 'x'.repeat(L.MAX_HTML + 1) }, 'd.com').err, 'body_long', '書式：長すぎる HTML');
  eq(L.checkSend({ ...base2, html: '<b>太字</b><script>alert(1)</script>' }, 'd.com').html, '<b>太字</b>', '書式：checkSend がきれいにする');
  eq(L.checkSend({ ...base2, html: '  ' }, 'd.com').html, '', '書式：空なら html なし');
  const S = L.sanitizeHtml;
  eq(S('<p onclick="x()" style="color:red;position:fixed">a</p>'), '<p style="color:red">a</p>', '書式：イベントの属性・許さないスタイルを外す');
  eq(S('<a href="javascript:alert(1)">x</a><a href="https://e.jp/?a=1&amp;b=2" onmouseover="y">y</a>'), '<a>x</a><a href="https://e.jp/?a=1&amp;b=2" target="_blank" rel="noopener">y</a>', '書式：リンクは http(s)・mailto だけ');
  eq(S('<img src=x onerror=alert(1)><iframe src="//e"></iframe><style>p{}</style>ok'), 'ok', '書式：画像・iframe・style は外す');
  eq(S('<span style="background:url(javascript:x)">a</span><span style="color:expression(alert(1))">b</span>'), '<span>a</span><span>b</span>', '書式：url()・expression のスタイルは外す');
  eq(S('<table><tr><td colspan="2">a</td></tr></table>'), '<table style="border-collapse:collapse"><tr><td style="border:1px solid #98a2b3;padding:2px 6px" colspan="2">a</td></tr></table>', '書式：表は線を足す（Excel から貼ったとき）');
  eq(S('<b><i>a</b>c'), '<b><i>a</i></b>c', '書式：閉じ忘れを閉じる');
  eq(S('<div>1 < 2 &amp; <o:p></o:p>x</div>'), '<div>1 &lt; 2 &amp; x</div>', '書式：知らないタグ（Office の o:p）は外し、文字の < は文字に');
  eq(S('<font size="5" color="#ff0000" face="x">a</font><td align="center">'), '<font size="5" color="#ff0000">a</font><td style="border:1px solid #98a2b3;padding:2px 6px" align="center"></td>', '書式：font の大きさ・色・揃え');
  eq(S('<a href="https://e.jp" title=\'"><script>\'>z</a>'), '<a href="https://e.jp" target="_blank" rel="noopener">z</a>', '書式：属性の中の > でだまされない');
  const hm = L.buildHtmlMail({ html: '<b>本文</b>', foot: '――\n株式会社<JCT>', quote: '> 2026年 佐藤:\n> 前の\n>' });
  ok(/^<!DOCTYPE html>/.test(hm) && /<b>本文<\/b><br><div style="color:#333333">――<br>株式会社&lt;JCT&gt;<\/div>/.test(hm) && /<blockquote[^>]*>2026年 佐藤:<br>前の<br><\/blockquote>/.test(hm) && /font-size:10\.5pt/.test(hm), '書式：HTML 版は本文・署名・引用（灰色の線の下・「> 」は外す）', hm);
  const pb = L.resendPayload({ from: 'f', to: ['a@x'], cc: [], bcc: ['z@x'], replyTo: 'r', subject: 's', text: 't', html: '<b>h</b>', messageId: '<m@d>' });
  eq([pb.bcc, pb.html, pb.text], [['z@x'], '<b>h</b>', 't'], 'BCC・書式：送信サービスに bcc・html・文字だけの版');
  const pn = L.resendPayload({ from: 'f', to: ['a@x'], cc: [], replyTo: 'r', subject: 's', text: 't', messageId: '<m@d>' });
  ok(!('bcc' in pn) && !('html' in pn), 'BCC・書式：無ければ渡さない');
  const sr = L.sentRow({ target: 'j:1', by: 'a', fromAddr: 'f', fromName: 'n', to: ['a@x'], cc: ['b@x'], bcc: ['c@x'], html: '<b>h</b>', subject: 's', body: 'b', mid: 'm', re: '', pid: '', nowIso: 'x' });
  eq([sr.mail.bcc, sr.mail.n, sr.mail.html], [['c@x'], 3, '<b>h</b>'], 'BCC・書式：チャットに BCC・数・書式つきの本文を残す');
}
// ============ ② index.ts を通しで動かす ============
const single = process.env.TARGET === 'single';
const entry = single ? path.join(root, 'supabase/ops-mail-send-single/index.ts') : path.join(fnDir, 'index.ts');
const logs = [];
function load(db, env = {}) {
  const src = readFileSync(entry, 'utf8').replace(/^import [^;]*;$/gms, '');
  const js = stripTypeScriptTypes(src);
  let handler = null;
  const E = Object.assign({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service-KEY', RESEND_API_KEY: 're_SECRET', AI_OCR_ALLOWED_ORIGINS: 'https://app.example' }, env);
  const DenoFake = { env: { get: (k) => E[k] }, serve: (h) => { handler = h; } };
  const createClient = (_u, key, opt) => ({
    auth: { getUser: async (tok) => db.users[tok] ? { data: { user: { email: db.users[tok] } }, error: null } : { data: null, error: { message: 'bad' } } },
    rpc: async () => { const tok = String(opt && opt.global && opt.global.headers.Authorization || '').slice(7); return { data: db.team.includes(db.users[tok]), error: null }; },
    storage: { from: () => ({
      list: async (dir) => ({ data: (db.objects || []).filter((o) => o.p.startsWith(dir + '/') && !o.p.slice(dir.length + 1).includes('/')).map((o) => ({ name: o.p.slice(dir.length + 1), metadata: { size: o.s, mimetype: o.t } })), error: null }),
      copy: async (a, b) => { const o = (db.objects || []).find((x) => x.p === a); if (!o) return { error: { message: 'not found' } }; db.objects.push({ ...o, p: b }); return { error: null }; },
      createSignedUrls: async (ps) => ({ data: ps.map((x) => ({ path: x, signedUrl: 'https://x.supabase.co/storage/v1/object/sign/ops-mail/' + x + '?token=t' })), error: null }),
    }) },
    from: (t) => {
      const f = [];
      const api = {
        select() { return api; }, order() { return api; }, limit() { return api; },
        eq(k, v) { f.push((r) => r[k] === v); return api; }, gte(k, v) { f.push((r) => r[k] >= v); return api; }, lt(k, v) { f.push((r) => r[k] < v); return api; },
        in(k, v) { f.push((r) => v.includes(r[k])); return api; },
        insert(row) { const made = Object.assign({ id: 'n' + (db[t].length + 1), created_at: new Date().toISOString() }, row); db[t].push(made); const p = Promise.resolve({ data: [made], error: null }); return { select: () => p }; },
        is(k, v) { f.push((r) => (r[k] == null) === (v == null)); return api; },
        update(o) { api.__upd = o; return api; },
        then(res, rej) {
          const hit = (db[t] || []).filter((r) => f.every((g) => g(r)));
          if (api.__upd) { hit.forEach((r) => Object.assign(r, JSON.parse(JSON.stringify(api.__upd)))); return Promise.resolve({ data: null, error: null }).then(res, rej); }
          return Promise.resolve({ data: hit, error: null }).then(res, rej);
        },
      };
      return api;
    },
  });
  const names = single ? [] : Object.keys(L);
  const fn = new Function('Deno', 'createClient', 'console', ...names, js);
  fn(DenoFake, createClient, { log: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)), error: (m) => logs.push(String(m)) }, ...names.map((k) => L[k]));
  return handler;
}
const sentOut = [];
let resendReply = { status: 200, body: { id: 'rs_1' } };
globalThis.fetch = async (url, init) => { sentOut.push({ url, init, body: JSON.parse(init.body) }); return new Response(JSON.stringify(resendReply.body), { status: resendReply.status }); };
const call = (h, body, tok = 'T1', origin = 'https://app.example') => h(new Request('https://x.supabase.co/functions/v1/ops-mail-send', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
const db = {
  users: { T1: 'yamada@gmail.com', T2: 'stranger@gmail.com', T3: 'noname@gmail.com' }, team: ['yamada@gmail.com', 'noname@gmail.com'],
  ops_mail_senders: [{ email: 'yamada@gmail.com', local: 'yamada', name: '山田（JCT）' }],
  ops_mailboxes: [{ token: 'abcde12345', target: 'j:J1', active: true }, { token: 'stopped123', target: 'j:J2', active: false }],
  ops_chat: [{ id: 'orig', target: 'j:J1', kind: 'mail', mid: '<o1@cust.jp>', mail: { subject: 'ブッキング' }, created_at: new Date().toISOString() }],
};
let h = load(db);
const req = { target: 'j:J1', to: 'sato@cust.jp', cc: '', subject: 'Re: ブッキング', body: 'ご連絡ありがとうございます。', re: 'orig' };
let r = await call(h, req), j = await r.json();
ok(r.status === 200 && j.ok, '送信：送れる', JSON.stringify(j));
const out = sentOut[0] || { body: {}, init: { headers: {} } };
eq([out.url, out.body.from, out.body.to, out.body.reply_to, out.body.headers['In-Reply-To']], ['https://api.resend.com/emails', '"山田（JCT）" <yamada@fsupport-jct-ops.com>', ['sato@cust.jp'], 'c-abcde12345@fsupport-jct-ops.com', '<o1@cust.jp>'], '送信：送信元はメンバーの名前・返信先は案件のアドレス・返信の見出し');
ok(out.init.headers.Authorization === 'Bearer re_SECRET', '送信：鍵は送信サービスへだけ');
{ const s = db.ops_chat.find((x) => x.kind === 'sent'); ok(s && s.created_by === 'yamada@gmail.com' && s.mail.re === 'orig' && s.mail.n === 1 && s.mail.pid === 'rs_1' && /^<[0-9a-f-]+@fsupport-jct-ops\.com>$/.test(s.mid) && s.mail.from === 'yamada@fsupport-jct-ops.com', '送信：チャットに kind=sent で残す', JSON.stringify(s)); }
{ const o = db.ops_chat.find((x) => x.id === 'orig'); ok(o && o.handled && o.handled.by === 'yamada@gmail.com' && o.handled.how === 'reply' && o.urgent_ack && o.urgent_ack.by === 'yamada@gmail.com', '送信：返信したメールに「対応した（返信）」を記録', JSON.stringify(o && o.handled)); }
ok(j.row && j.row.kind === 'sent' && j.left && j.left.mine === 39, '送信：画面に行と残りの数を返す', JSON.stringify(j.left));
ok(!/^>/m.test(out.body.text) && !(db.ops_chat.find((x) => x.kind === 'sent').mail.quoted), '引用：quote を付けなければ引用しない（今までどおり）');
{ // ↩ quote:true で返信元のメールと前のやりとりを引用
  db.ops_chat.push({ id: 'orig-q', target: 'j:J1', kind: 'mail', mid: '<oq@cust.jp>', body: '本船が決まりました。', created_at: new Date(Date.now() - 1000).toISOString(), mail: { from: 'sato@cust.jp', name: '佐藤', subject: 'ブッキング', date: '2026-12-15T05:00:00.000Z', quoted: '2026年12月8日 田中 <t@x.com>:\n> 前のメール', to: ['c-abcde12345@fsupport-jct-ops.com'], cc: [] } });
  const n0 = sentOut.length;
  const rq = await call(h, { ...req, re: 'orig-q', quote: true });
  const tq = ((sentOut[n0] || {}).body || {}).text || '';
  ok(rq.status === 200 && /^ご連絡ありがとうございます。\n\n> 2026年12月15日\(火\) 14:00 佐藤 <sato@cust\.jp>:\n> 本船が決まりました。\n>\n> 2026年12月8日 田中 <t@x\.com>:\n> > 前のメール$/.test(tq), '引用：送るメールの本文の下に引用', tq);
  const sq = db.ops_chat.filter((x) => x.kind === 'sent').pop();
  ok(sq.body === 'ご連絡ありがとうございます。' && /> 本船が決まりました。/.test(sq.mail.quoted || ''), '引用：チャットの本文には入れず、mail.quoted に残す', JSON.stringify(sq.mail));
  ok(logs.some((l) => /"quote":\d{2,}/.test(l)), '引用：記録には長さだけ');
}
{ // 🌐 lang:'en' で、引用の見出しを英語に・チャットに印
  const n0 = sentOut.length;
  const re2 = await call(h, { ...req, re: 'orig-q', quote: true, lang: 'en', body: 'Thank you.' });
  const te = ((sentOut[n0] || {}).body || {}).text || '';
  ok(re2.status === 200 && /^Thank you\.\n\n> On Tue, Dec 15, 2026 at 14:00 JST 佐藤 <sato@cust\.jp> wrote:\n> 本船が決まりました。/.test(te), '英語：送るメールの引用の見出しが英語', te);
  const se = db.ops_chat.filter((x) => x.kind === 'sent').pop();
  ok(se.mail.lang === 'en', '英語：チャットに英語で送った印', JSON.stringify(se.mail));
}
ok(r.headers.get('access-control-allow-origin') === 'https://app.example', 'CORS：許した場所から');
r = await call(h, req, 'T1', 'https://evil.example'); ok(r.headers.get('access-control-allow-origin') === 'null', 'CORS：ほかの場所は許さない');
const n0 = sentOut.length;
r = await call(h, req, 'T2'); eq([r.status, (await r.json()).error], [401, 'auth'], 'チーム外は送れない');
r = await call(h, req, 'BAD'); eq(r.status, 401, 'ログインしていないと送れない');
r = await call(h, req, 'T3'); eq((await r.json()).error, 'no_sender', '送信用の名前が無いと送れない');
r = await call(h, { ...req, target: 'j:J2' }); eq((await r.json()).error, 'no_box', '止めたアドレスの案件からは送れない');
r = await call(h, { ...req, target: 'x' }); eq((await r.json()).error, 'bad_target', '案件の形がおかしい');
r = await call(h, { ...req, to: 'evil@x.jp\r\nBcc: a@b.jp' }); eq((await r.json()).error, 'bad_addr', '宛先に改行を混ぜても送れない');
eq(sentOut.length, n0, '断ったときは送信サービスを呼ばない');
db.ops_chat.push({ id: 'old', target: 'j:J9', kind: 'sent', created_by: 'yamada@gmail.com', created_at: new Date().toISOString(), mail: { n: 39 } });
r = await call(h, req); eq([r.status, (await r.json()).error], [429, 'day_member'], '1 日の上限を超えると送らない');
db.ops_chat.pop();
resendReply = { status: 403, body: { name: 'validation_error', message: 'The fsupport-jct-ops.com domain is not verified.' } };
r = await call(h, req); eq([r.status, (await r.json()).error], [502, 'domain_unverified'], '送信サービスのエラー（ドメイン未確認）を伝える');
resendReply = { status: 200, body: { id: 'rs_2' } };
// 📎 添付
db.objects = [{ p: 'out/j_J1/0f1e2d3c-aaaa/1_quote.pdf', s: 300000, t: 'application/pdf' }, { p: 'j_J1/202612/u/1_bl.pdf', s: 500000, t: 'application/pdf' }];
db.ops_chat.push({ id: 'mail-with-file', target: 'j:J1', kind: 'mail', mid: '<o2@cust.jp>', files_gone: false, created_at: new Date().toISOString(), mail: { files: [{ n: 'B/L 下書き.pdf', s: 500000, t: 'application/pdf', p: 'j_J1/202612/u/1_bl.pdf' }] } });
db.ops_chat.push({ id: 'mail-old-file', target: 'j:J1', kind: 'mail', mid: '<o3@cust.jp>', files_gone: false, created_at: new Date(Date.now() - 9 * 864e5).toISOString(), mail: { files: [{ n: 'old.pdf', s: 1, t: 'application/pdf', p: 'j_J1/old.pdf' }] } });
db.ops_chat.push({ id: 'mail-other-case', target: 'j:J5', kind: 'mail', files_gone: false, created_at: new Date().toISOString(), mail: { files: [{ n: 'x.pdf', s: 1, t: 'application/pdf', p: 'j_J5/x.pdf' }] } });
{
  const n1 = sentOut.length;
  const files = [{ k: 'up', p: 'out/j_J1/0f1e2d3c-aaaa/1_quote.pdf', n: 'お見積書.pdf' }, { k: 'mail', id: 'mail-with-file', i: 0 }];
  r = await call(h, { ...req, re: undefined, files }); j = await r.json();
  ok(r.status === 200 && j.ok, '添付：送れる', JSON.stringify(j));
  const b = (sentOut[n1] || {}).body || {};
  eq((b.attachments || []).map((a) => a.filename), ['お見積書.pdf', 'B/L 下書き.pdf'], '添付：元の名前で付ける');
  ok((b.attachments || []).every((a) => /^https:\/\/x\.supabase\.co\/storage\/v1\/object\/sign\/ops-mail\/out\/j_J1\//.test(a.path)), '添付：期限つきのリンクで渡す（届いた添付も送る場所へ写してから）', JSON.stringify(b.attachments));
  const s = db.ops_chat.filter((x) => x.kind === 'sent').pop();
  eq((s.mail.files || []).map((f) => [f.n, f.s, f.p.startsWith('out/j_J1/')]), [['お見積書.pdf', 300000, true], ['B/L 下書き.pdf', 500000, true]], '添付：チャットの送信メールに付けたファイルを残す（大きさは保存領域で確かめた値）');
  ok(db.objects.some((o) => o.p.startsWith('out/j_J1/') && o.p.endsWith('_B_L.pdf')), '添付：届いた添付は送る場所へ写す', JSON.stringify(db.objects.map((o) => o.p)));
  const n2 = sentOut.length;
  r = await call(h, { ...req, files: [{ k: 'up', p: 'out/j_J1/0f1e2d3c-aaaa/9_nai.pdf', n: 'nai.pdf' }] }); eq([r.status, (await r.json()).error], [400, 'att_missing'], '添付：置いていないファイルは送らない');
  r = await call(h, { ...req, files: [{ k: 'mail', id: 'mail-old-file', i: 0 }] }); eq((await r.json()).error, 'att_missing', '添付：7 日を過ぎた届いた添付は付けられない');
  r = await call(h, { ...req, files: [{ k: 'mail', id: 'mail-other-case', i: 0 }] }); eq((await r.json()).error, 'att_missing', '添付：ほかの案件の添付は付けられない');
  r = await call(h, { ...req, files: [{ k: 'up', p: 'out/j_J1/0f1e2d3c-aaaa/1_a.exe', n: 'a.exe' }] }); eq((await r.json()).error, 'att_type', '添付：危ない種類は送らない');
  db.objects.push({ p: 'out/j_J1/0f1e2d3c-aaaa/2_big.pdf', s: 11 * 1048576, t: 'application/pdf' });
  r = await call(h, { ...req, files: [{ k: 'up', p: 'out/j_J1/0f1e2d3c-aaaa/2_big.pdf', n: 'big.pdf' }] }); eq((await r.json()).error, 'att_large', '添付：保存領域で確かめた大きさで断る');
  eq(sentOut.length, n2, '添付：断ったときは送信サービスを呼ばない');
}
// 🏢 会社名・署名・本人の会社アドレスを CC（チームの設定 mail_brand）
{
  db.ops_mail_senders[0].cc_addr = 'yamada@jctyo.co.jp';
  db.ops_mail_senders[0].name = '山田 太郎';
  db.app_settings = [{ key: 'mail_brand', value: { company: '株式会社JCT' } }];
  const n1 = sentOut.length;
  r = await call(h, { ...req, re: undefined }); j = await r.json();
  const b = (sentOut[n1] || {}).body || {};
  eq([b.from, b.cc], ['"山田 太郎（株式会社JCT）" <yamada@fsupport-jct-ops.com>', ['yamada@jctyo.co.jp']], '会社名：送信元の名前に会社名・本人の会社アドレスを CC');
  ok(b.text && b.text.startsWith('ご連絡ありがとうございます。\n\n――') && /案件連絡用アドレス（yamada@fsupport-jct-ops\.com）/.test(b.text), '会社名：本文の後ろに署名と案内文', b.text);
  const s = db.ops_chat.filter((x) => x.kind === 'sent').pop();
  ok(s.body === 'ご連絡ありがとうございます。' && /株式会社JCT/.test(s.mail.foot) && s.mail.autoCc === 'yamada@jctyo.co.jp' && s.mail.name === '山田 太郎（株式会社JCT）' && s.mail.n === 2, '会社名：チャットには本文と署名を分けて残す', JSON.stringify(s.mail));
  db.app_settings = [];
  const n2 = sentOut.length;
  r = await call(h, { ...req, re: undefined });
  const b2 = (sentOut[n2] || {}).body || {};
  eq([b2.from, b2.cc, b2.text], ['"山田 太郎" <yamada@fsupport-jct-ops.com>', ['yamada@jctyo.co.jp'], 'ご連絡ありがとうございます。'], '会社名：設定が無ければ名前・本文はそのまま（会社アドレスの CC だけ）');
  delete db.ops_mail_senders[0].cc_addr; db.ops_mail_senders[0].name = '山田（JCT）';
}
// 📥 写し（BCC）をチームのバックアップへ（mail_brand.archive・2026-12）
{
  db.app_settings = [{ key: 'mail_brand', value: { archive: 'backup@corp.jp' } }];
  const n1 = sentOut.length;
  r = await call(h, { ...req, re: undefined, bcc: 'boss@cust.jp' }); j = await r.json();
  const b = (sentOut[n1] || {}).body || {};
  ok(r.status === 200 && JSON.stringify(b.bcc) === '["boss@cust.jp","backup@corp.jp"]' && !(b.cc || []).includes('backup@corp.jp'), '写し：送るときは BCC に足す（相手には見えない）', JSON.stringify(b.bcc));
  const s = db.ops_chat.filter((x) => x.kind === 'sent').pop();
  ok(s.mail.archive === 'backup@corp.jp' && JSON.stringify(s.mail.bcc) === '["boss@cust.jp"]' && s.mail.n === 2, '写し：チャットには別に残し、宛先の数に数えない', JSON.stringify(s.mail));
  db.app_settings = [];
}
// ✍ BCC・書式つき（2026-12）
{
  const n1 = sentOut.length;
  r = await call(h, { ...req, re: undefined, bcc: 'boss@cust.jp', html: '<p>ご連絡<b>ありがとう</b>ございます。</p><img src=x onerror=alert(1)>' }); j = await r.json();
  const b = (sentOut[n1] || {}).body || {};
  ok(r.status === 200 && JSON.stringify(b.bcc) === '["boss@cust.jp"]' && /<p>ご連絡<b>ありがとう<\/b>ございます。<\/p>/.test(b.html || '') && !/img|onerror/.test(b.html || '') && b.text === 'ご連絡ありがとうございます。', 'BCC・書式：BCC と HTML 版（きれいにしたもの）を送る', JSON.stringify(b));
  const s = db.ops_chat.filter((x) => x.kind === 'sent').pop();
  ok(s.mail.n === 2 && JSON.stringify(s.mail.bcc) === '["boss@cust.jp"]' && /<b>ありがとう<\/b>/.test(s.mail.html || ''), 'BCC・書式：チャットに残す', JSON.stringify(s.mail));
}
h = load(db, { RESEND_API_KEY: '' }); r = await call(h, req); eq((await r.json()).error, 'not_configured', '鍵が無いとき');
h = load(db, { OPS_MAIL_SEND: '0' }); r = await call(h, req); eq((await r.json()).error, 'off', 'OPS_MAIL_SEND=0 で止まる');
ok(!logs.join('\n').includes('re_SECRET') && !logs.join('\n').includes('service-KEY') && !logs.join('\n').includes('sato@cust.jp'), '記録に鍵・宛先が出ない');

console.log((failN ? '❌' : '✅') + ' ops-mail-send' + (single ? '（1 枚版）' : '') + '：' + pass + ' 件 OK / ' + failN + ' 件 NG');
process.exit(failN ? 1 : 0);
