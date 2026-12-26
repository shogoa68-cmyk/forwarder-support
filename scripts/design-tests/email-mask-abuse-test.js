// メール取込の「伏せ字」の意地悪テスト（2026-12-26）：ブラウザなしで動かす。
//   eiMaskLine（読めなかった行・評価をチーム共有の表へ記録するときの伏せ方）と
//   eiAiMask（🤖 AI で読む前に、社名・人名・連絡先を伏せる）に、全角で書いた連絡先を流す。
//   全角のメール（ｔａｒｏ＠ｅｘａｍｐｌｅ．ｃｏ．ｊｐ）・URL・電話（０３−１２３４−５６７８）・郵便番号、
//   国番号つきの電話（+81-3-…）、「www.」で始まるアドレス、「山田　太郎 様」の姓、㈲ の社名が伏せられずに残っていた
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const noop = () => {};
const el = () => new Proxy(function () {}, { get: (t, k) => (k === 'style' || k === 'dataset' || k === 'classList') ? new Proxy({}, { get: () => noop }) : noop, set: () => true });
const win = { addEventListener: noop, document: null };
const doc = { addEventListener: noop, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => el(), body: el(), readyState: 'complete' };
win.document = doc;
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../フォワーダー支援/js/quote/email-import.js'), 'utf8'), vm.createContext({ window: win, document: doc, console, localStorage: { getItem: () => null, setItem: noop }, setTimeout, navigator: {} }));
const ML = win.eiMaskLine, AI = win.eiAiMask;
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n, JSON.stringify(x)); } };
const gone = (f, s, bad, n) => { const r = f(s); ok(n + '：「' + s + '」', !bad.test(r), r); };
// 記録用（eiMaskLine）
gone(ML, '連絡先 ｔａｒｏ＠ｅｘａｍｐｌｅ．ｃｏ．ｊｐ', /ｔａｒｏ|ｅｘａｍｐｌｅ/, '記録：全角のメールを伏せる');
gone(ML, '見積 ｈｔｔｐｓ：／／ｅｘａｍｐｌｅ．ｃｏｍ／ｑ 100', /ｅｘａｍｐｌｅ/, '記録：全角の URL を伏せる');
gone(ML, '見積 www.example.com/q 100', /example/, '記録：www. で始まるアドレスを伏せる');
gone(ML, '特注 ㈲ABC物流 100', /ABC/, '記録：㈲ の社名を伏せる');
gone(ML, '山田　太郎 様 見積 100', /山田|太郎/, '記録：姓と名のあいだが全角の空白でも伏せる');
ok('記録：今までどおり数字は 9 に', ML('定温庫保管料：\\850/M3/期') === '定温庫保管料：\\999/M9/期', ML('定温庫保管料：\\850/M3/期'));
ok('記録：今までどおり半角のメール・URL は伏せる', ML('連絡先 taro@example.com https://ex.com/a') === '連絡先 <mail> <url>', ML('連絡先 taro@example.com https://ex.com/a'));
ok('記録：全角の数字だけの行は 9 に（今までどおり）', ML('保管料 ￥８５０') === '保管料 ￥999', ML('保管料 ￥８５０'));
// AI に送る前（eiAiMask）
gone(AI, '連絡先 ｔａｒｏ＠ｅｘａｍｐｌｅ．ｃｏ．ｊｐ', /ｔａｒｏ|ｅｘａｍｐｌｅ/, 'AI：全角のメールを伏せる');
gone(AI, '見積 ｈｔｔｐｓ：／／ｅｘａｍｐｌｅ．ｃｏｍ', /ｅｘａｍｐｌｅ/, 'AI：全角の URL を伏せる');
gone(AI, '〒１０５−００２３ 港区', /１０５|００２３/, 'AI：全角の郵便番号を伏せる');
gone(AI, 'ＴＥＬ：０３−１２３４−５６７８', /１２３４|５６７８/, 'AI：全角の TEL を伏せる');
gone(AI, '電話 ０３－１２３４－５６７８', /１２３４|５６７８/, 'AI：全角の電話番号を伏せる');
gone(AI, '連絡先 +81-3-1234-5678', /1234|5678/, 'AI：国番号つきの電話を伏せる');
gone(AI, '山田　太郎 様', /山田|太郎/, 'AI：姓と名のあいだが全角の空白でも伏せる');
ok('AI：今までどおり半角の電話・郵便番号・URL を伏せる', AI('〒105-0023 TEL 03-1234-5678 https://ex.com') === '〒<郵便番号> TEL <tel> <url>', AI('〒105-0023 TEL 03-1234-5678 https://ex.com'));
ok('AI：料金の行（全角の金額）は残す', AI('海上運賃　＄１，２００／２０ＧＰ') === '海上運賃　＄１，２００／２０ＧＰ', AI('海上運賃　＄１，２００／２０ＧＰ'));
ok('AI：日付の行は残す', AI('ETD 2026-12-28 / ETA 2027-01-05') === 'ETD 2026-12-28 / ETA 2027-01-05', AI('ETD 2026-12-28 / ETA 2027-01-05'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
