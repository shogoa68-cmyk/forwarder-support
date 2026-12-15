// 👤 差出人の判定（フォワーダー支援/js/quote/ops-sender.js）の試験
// 実行: node scripts/ops-mail-tests/ops-sender-test.js
const path = require('path');
const S = require(path.join(__dirname, '../../フォワーダー支援/js/quote/ops-sender.js'));
let pass = 0, fail = 0;
const ok = (c, n, x) => { if (c) pass++; else { fail++; console.log('✗ NG:', n, x === undefined ? '' : JSON.stringify(x)); } };
const idx = S.build({
  team: ['tanaka@fwd.co.jp', 'me@gmail.com'], nameOf: e => ({ 'tanaka@fwd.co.jp': '田中' })[e] || '',
  masters: {
    customer: [{ value: 'ABC 商事', details: { contacts: [{ name: '山田 太郎', email: 'Yamada@abc.co.jp' }, { name: '鈴木', email: 'suzuki@gmail.com' }] } }],
    sv: [{ value: 'XX 運送', details: { contacts: [{ name: '佐藤', email: 'sato@xx-unso.jp', honor: 'none' }] } }],
  },
});
const ctx = { cust: ['ABC商事'], sv: ['XX 運送'], canon: (f, v) => v.replace(/\s+/g, '') };
const OK = { spf: 'pass', dkim: 'pass', dmarc: 'pass', ok: true };
let r = S.who({ from: 'tanaka@fwd.co.jp', name: '田中', auth: OK }, idx, ctx);
ok(r.role === 'team' && r.auto && S.label(r).t === '自社：田中', '自社のメンバー', r);
r = S.who({ from: 'yamada@abc.co.jp', name: 'Yamada', auth: OK }, idx, ctx);
ok(r.role === 'contact' && r.company === 'ABC 商事' && r.person === '山田 太郎' && r.inCase === true && r.auto, 'マスターの担当者（大文字小文字は無視・表記ゆれの案件名）', r);
ok(S.label(r).t === 'お客様：ABC 商事 山田 太郎 様', '担当者の札', S.label(r));
r = S.who({ from: 'kato@abc.co.jp', name: '加藤', auth: OK }, idx, ctx);
ok(r.role === 'domain' && r.company === 'ABC 商事' && /ABC 商事の方（加藤・担当者は未登録）/.test(S.label(r).t), '同じドメインの会社（担当者は未登録）', S.label(r));
r = S.who({ from: 'other@gmail.com', name: 'x', auth: OK }, idx, ctx);
ok(r.role === '' && !r.auto && S.label(r).t === 'だれか分かりません', 'フリーメールのドメインでは会社を判定しない', r);
r = S.who({ from: 'suzuki@gmail.com', name: '鈴木', auth: OK }, idx, ctx);
ok(r.role === 'contact' && r.company === 'ABC 商事', 'フリーメールでも担当者のアドレスそのものなら分かる', r);
r = S.who({ from: 'sato@xx-unso.jp', name: '佐藤', auth: { spf: 'fail', dkim: 'none', dmarc: 'fail', ok: false } }, idx, ctx);
ok(r.role === 'contact' && r.auth === 'ng' && !r.auto, '送信元の確認に失敗したら自動では入れない', r);
ok(S.label(r).t === 'サブコン：XX 運送 佐藤', '敬称なしの担当者', S.label(r));
r = S.who({ from: 'sato@xx-unso.jp', name: '佐藤', auth: { spf: '', dkim: '', dmarc: '', ok: false } }, idx, ctx);
ok(r.auth === '' && !r.auto, '送信元を確かめられないときも自動では入れない', r);
r = S.who({ from: 'yamada@abc-shoji.jp', name: '山田 太郎', auth: OK, known: true }, idx, ctx);
ok(r.warn.length && r.warn[0].k === 'name' && r.warn[0].company === 'ABC 商事' && !r.auto, '名前は登録の担当者なのにアドレスが違う（なりすましの疑い）', r);
r = S.who({ from: 'yamada@abc.co.jp', name: '山田', auth: OK }, idx, { cust: ['別の会社'], sv: [], canon: (f, v) => v });
ok(r.inCase === false && !r.auto, 'この案件の関係者でない会社は自動では入れない', r);
r = S.who({ from: 'yamada@abc.co.jp', name: '山田', auth: OK }, idx, {});
ok(r.inCase === null && r.auto, '案件の関係者が分からないときは止めない', r);
r = S.who({ from: 'z@q.jp', name: 'z', known: true }, idx, ctx);
ok(r.role === 'thread' && r.auto, '送信元の確かめが付く前のメールは、受け口の「知っている」で決める', r);
r = S.who({ from: 'z@q.jp', name: 'z', known: false }, idx, ctx);
ok(!r.auto, '知らない差出人（確かめの付く前）', r);
r = S.who({ from: 'new@fwd.co.jp', name: '新人', auth: OK }, idx, ctx);
ok(r.role === 'teamdom' && r.auto, '自社のドメイン（名簿に無い人）', r);
{
  const idx2 = S.build({ team: ['me@gmail.com'], own: { domains: ['@JCTyo.co.jp', 'gmail.com'], addrs: ['boss@yahoo.co.jp'] } });
  let q = S.who({ from: 's-aoki@jctyo.co.jp', name: '青木', auth: OK }, idx2, {});
  ok(q.role === 'teamdom' && q.auto && S.label(q).t === '自社：青木', '自社として登録したドメイン', [q, S.label(q)]);
  q = S.who({ from: 'boss@yahoo.co.jp', name: '社長', auth: OK }, idx2, {});
  ok(q.role === 'teamdom', '自社として登録したアドレス（フリーメール）', q);
  q = S.who({ from: 'x@gmail.com', name: 'x', auth: OK }, idx2, {});
  ok(q.role !== 'teamdom', 'フリーメールのドメインは自社にしない', q);
}
{ // 🛡 なりすまし対策（2026-12）
  const BAD = { spf: 'softfail', dkim: 'none', dmarc: 'fail', ok: false, src: 'arc' };
  const NOAUTH = { spf: 'none', dkim: 'none', dmarc: 'none', ok: false, src: 'arc' };
  // ① 似せたドメイン
  let q = S.who({ from: 'yamada@abc-co.jp', name: '山田', auth: OK }, idx, ctx);
  ok(q.warn.some(w => w.k === 'look' && w.dom === 'abc.co.jp' && w.company === 'ABC 商事') && !q.auto, '似たドメイン（ハイフン）', q);
  q = S.who({ from: 'sato@xx-unso.com', name: '佐藤', auth: OK }, idx, ctx);
  ok(q.warn.some(w => w.k === 'look'), '似たドメイン（.jp → .com）', q);
  q = S.who({ from: 'sato@xx-uns0.jp', name: '佐藤', auth: OK }, idx, ctx);
  ok(q.warn.some(w => w.k === 'look'), '似たドメイン（o → 0）', q);
  q = S.who({ from: 'x@fwd.co.jp.mailer.biz', name: 'x', auth: OK }, idx, ctx);
  ok(q.warn.some(w => w.k === 'look' && w.company === '自社'), '自社のドメインを頭に付けたドメイン', q);
  q = S.who({ from: 'x@xn--abc-co-xyz.jp', name: 'x', auth: OK }, idx, ctx);
  ok(q.warn.some(w => w.k === 'look'), '国際化ドメイン（xn--）', q);
  q = S.who({ from: 'kato@abc.co.jp', name: '加藤', auth: OK }, idx, ctx);
  ok(!q.warn.length && q.auto, '本物のドメインには出さない', q);
  q = S.who({ from: 'a@sub.abc.co.jp', name: 'a', auth: OK }, idx, ctx);
  ok(!q.warn.some(w => w.k === 'look'), 'その会社のサブドメインには出さない', q);
  q = S.who({ from: 'a@totally-other.jp', name: 'a', auth: OK }, idx, ctx);
  ok(!q.warn.length, '関係の無いドメインには出さない', q);
  q = S.who({ from: 'a@gmai1.com', name: 'a', auth: OK }, idx, ctx);
  ok(q.warn.some(w => w.k === 'look' && w.dom === 'gmail.com'), 'フリーメールに似せたドメイン', q);
  ok(S.lookalike('jctyo.com', 'jctyo.co.jp') && S.lookalike('jctyoo.co.jp', 'jctyo.co.jp') && !S.lookalike('mail.jctyo.co.jp', 'jctyo.co.jp'), 'lookalike の単体');
  // ② 返信先のすり替え
  q = S.who({ from: 'yamada@abc.co.jp', name: 'Yamada', auth: OK, replyTo: ['pay@evil.example'] }, idx, ctx);
  ok(q.role === 'contact' && q.warn.some(w => w.k === 'reply' && w.to === 'pay@evil.example') && !q.auto, '返信先が別の会社', q);
  q = S.who({ from: 'yamada@abc.co.jp', name: 'Yamada', auth: OK, replyTo: ['info@abc.co.jp', 'c-abcde12345@fsupport-jct-ops.com', 'tanaka@fwd.co.jp'] }, idx, ctx);
  ok(!q.warn.length && q.auto, '同じ会社・案件のアドレス・自社への返信先は出さない', q);
  // ③ 振込先の変更
  const pays = ['お振込先が変更になりました', '弊社の銀行口座を変更いたしました。', '新しい口座は下記です', 'Please note our bank account details have changed', 'Kindly update to our new beneficiary details', 'Our banking information was updated'];
  pays.forEach(t => ok(S.payAlert('', t), '振込先の変更：' + t));
  const notPay = ['ブッキングを変更しました', 'ETD が 12/20 に変わりました', 'Please find the bank charges attached', '請求書を送ります。お振込みをお願いします', 'Account manager has changed to Mr. Lee'];
  notPay.forEach(t => ok(!S.payAlert('', t), '振込先の変更でない：' + t));
  q = S.who({ from: 'yamada@abc.co.jp', name: 'Yamada', auth: OK, subject: '振込先変更のお知らせ' }, idx, ctx);
  ok(q.pay && !q.auto && !q.warn.length, '振込先の変更は本物の担当者でも自動にしない', q);
  q = S.who({ from: 'yamada@abc.co.jp', name: 'Yamada', auth: OK, pay: true }, idx, ctx);
  ok(q.pay && !q.auto, '受け口の印 pay', q);
  // ④ 信頼・前のやりとりの人でも、送信元の確認に通らなければ「だれか分からない」
  q = S.who({ from: 'z@other.jp', name: 'z', known: true, auth: OK }, idx, ctx);
  ok(q.role === 'thread' && q.auto, '信頼した差出人（確認に合格）', q);
  q = S.who({ from: 'z@other.jp', name: 'z', known: true, auth: BAD }, idx, ctx);
  ok(q.role === '' && !q.auto, '信頼した差出人でも確認に不合格なら分からない', q);
  q = S.who({ from: 'z@other.jp', name: 'z', known: true, auth: NOAUTH }, idx, ctx);
  ok(q.role === '' && !q.auto, '信頼した差出人でも確認が none なら分からない', q);
  q = S.who({ from: 'z@other.jp', name: 'z', known: true, auth: { spf: '', dkim: '', dmarc: '', ok: false, src: '' } }, idx, ctx);
  ok(q.role === 'thread', '確かめた結果そのものが無いメール（古い・試験）は今までどおり', q);
}
// 🎭 案件ごとに役が変わる会社（2026-12）
{
  const nc = { canon: (f, v) => v.replace(/\s+/g, '') };
  let q = S.who({ from: 'yamada@abc.co.jp', name: 'Yamada', auth: OK }, idx, Object.assign({ cust: ['別の会社'], sv: ['ABC 商事'] }, nc));
  ok(q.field === 'sv' && q.roleBy === 'case' && q.inCase === true && q.both && q.auto, '① お客様だけに登録でも、案件のサブコン欄にあればサブコン', q);
  ok(S.label(q).t.startsWith('サブコン：ABC 商事'), '① 札もサブコン', S.label(q));
  q = S.who({ from: 'yamada@abc.co.jp', name: 'Yamada', auth: OK }, idx, Object.assign({ cust: ['別の会社'], sv: ['ABC 商事'], isAgent: v => v === 'ABC 商事' }, nc));
  ok(q.field === 'agent', '① 代理店として入っていれば代理店', q);
  q = S.who({ from: 'yamada@abc.co.jp', name: 'Yamada', auth: OK }, idx, Object.assign({ cust: ['ABC商事'], sv: ['XX 運送'] }, nc));
  ok(q.field === 'customer' && !q.roleBy && !q.both, '① お客様の欄にあればお客様のまま（兼ねる印なし）', q);
  q = S.who({ from: 'sato@xx-unso.jp', auth: OK }, idx, Object.assign({ cust: ['XX 運送'], sv: ['別'] }, nc));
  ok(q.field === 'customer' && q.roleBy === 'case', '① サブコンだけに登録でも、案件のお客様欄にあればお客様', q);
  q = S.who({ from: 'yamada@abc.co.jp', name: 'Yamada', auth: OK }, idx, Object.assign({ cust: ['ABC商事'], roles: { 'yamada@abc.co.jp': 'sv' } }, nc));
  ok(q.field === 'sv' && q.roleBy === 'manual' && q.roleKey === 'yamada@abc.co.jp' && q.inCase !== false, '② 手で決めた役（アドレス）がいちばん強い', q);
  ok(/（この案件で指定）$/.test(S.label(q).t), '② 札に「この案件で指定」', S.label(q));
  q = S.who({ from: 'other@abc.co.jp', auth: OK }, idx, Object.assign({ cust: ['ABC商事'], roles: { '@abc.co.jp': 'customer:consignee' } }, nc));
  ok(q.field === 'customer' && q.stance === 'consignee' && S.label(q).t.startsWith('お客様・コンサイニー：'), '② ドメインごと・お客様の立場', S.label(q));
  q = S.who({ from: 'z@other.jp', name: 'Z', known: true, auth: OK }, idx, Object.assign({ roles: { 'z@other.jp': 'agent' } }, nc));
  ok(q.role === 'thread' && q.field === 'agent' && S.label(q).t === '代理店：Z（この案件で指定）', '② 前のやりとりの人にも役を付けられる', S.label(q));
  q = S.who({ from: 'tanaka@fwd.co.jp', auth: OK }, idx, Object.assign({ roles: { 'tanaka@fwd.co.jp': 'sv' } }, nc));
  ok(q.role === 'team' && !q.roleBy, '② 自社の人には付けない', q);
  q = S.who({ from: 'nobody@zzz.jp', auth: OK }, idx, Object.assign({ roles: { 'nobody@zzz.jp': 'sv' } }, nc));
  ok(q.role === '' && !q.roleBy, '② だれか分からない人は役を付けても分からないまま', q);
  S.setRoles('q:T1', { 'yamada@abc.co.jp': 'sv' });
  ok(typeof S.whoIn === 'function' && typeof S.setRoles === 'function', '控えの窓口');
}
console.log(`\n${fail ? '❌' : '✅'} ops-sender：${pass} 件 OK / ${fail} 件 NG`);
process.exit(fail ? 1 : 0);
