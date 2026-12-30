// 国の入力（findCountry）と、港の名前からの国の推測（guessPortCountry）の意地悪テスト（2026-12-27）：ブラウザなしで動かす。
//   幹線輸送の POL／POD の国欄・港のマスターの国の自動付与・デフォルトサブコンの絞り込みが使う。
//   ①「LOS ANGELES, CA」（アメリカの州の略）をカナダ（CA）と推測していた → 知っている港の名前を先に見る
//   ②「ベトナム（ＶＮ）」のように括弧の中のコードが全角だと国にならなかった
//   ③「BANGKOK (LAEM CHABANG)」「KEELUNG(基隆)」のように括弧書きがつくと推測できなかった
//   ④「大韓民国」「中華人民共和国」「アメリカ合衆国」など正式名で国にならなかった
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = { console }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../フォワーダー支援/data/countries.js'), 'utf8'), ctx);
const F = s => { const c = ctx.findCountry(s); return c ? c.code : null; };
const G = s => ctx.guessPortCountry(s);
let pass = 0, fail = 0;
const eq = (n, a, b) => { if (a === b) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n, JSON.stringify(a), '期待', JSON.stringify(b)); } };
// 港 → 国
eq('「LOS ANGELES, CA」はアメリカ', G('LOS ANGELES, CA'), 'US');
eq('「LONG BEACH, CA」はアメリカ', G('LONG BEACH, CA'), 'US');
eq('「PORTLAND, ME」はアメリカ', G('PORTLAND, ME'), 'US');
eq('「BANGKOK (LAEM CHABANG)」はタイ', G('BANGKOK (LAEM CHABANG)'), 'TH');
eq('「KEELUNG(基隆)」は台湾', G('KEELUNG(基隆)'), 'TW');
eq('今までどおり「Haiphong, Vietnam」はベトナム', G('Haiphong, Vietnam'), 'VN');
eq('今までどおり「LONG BEACH, CA, USA」はアメリカ', G('LONG BEACH, CA, USA'), 'US');
eq('今までどおり「VANCOUVER, CA」はカナダ', G('VANCOUVER, CA'), 'CA');
eq('今までどおり「SHANGHAI/CN」は中国', G('SHANGHAI/CN'), 'CN');
eq('国名を書いてあればそちら「LA, Philippines」はフィリピン', G('LA, Philippines'), 'PH');
eq('知らない港＋国名「FOO, Vietnam」はベトナム', G('FOO, Vietnam'), 'VN');
eq('知らない港は null', G('FOO'), null);
eq('空は null', G('   '), null);
// 国の入力
eq('「ベトナム（ＶＮ）」は VN', F('ベトナム（ＶＮ）'), 'VN');
eq('「中国（ＣＮ）」は CN', F('中国（ＣＮ）'), 'CN');
eq('「大韓民国」は KR', F('大韓民国'), 'KR');
eq('「中華人民共和国」は CN', F('中華人民共和国'), 'CN');
eq('「アメリカ合衆国」は US', F('アメリカ合衆国'), 'US');
eq('今までどおり「ベトナム（VN）」は VN', F('ベトナム（VN）'), 'VN');
eq('今までどおり「(XX)」は null', F('(XX)'), null);
eq('今までどおり「ＶＮ」は VN', F('ＶＮ'), 'VN');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
