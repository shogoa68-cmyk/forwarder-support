// メール取込（文章からの読み取り）の解析精度の試験。ブラウザ不要：
//   node scripts/design-tests/email-parse-test.js
// 実際のフォワーダーのメールに近い書き方 20 通りを parseQuoteEmail に流し、品名・数量・単位・通貨・単価が合うかを見る。
const fs = require('fs'), vm = require('vm'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../../フォワーダー支援/js/quote/email-import.js'), 'utf8');
const noop = () => {};
const el = () => new Proxy(function () {}, { get: (t, k) => (k === 'style' || k === 'dataset' || k === 'classList') ? new Proxy({}, { get: () => noop }) : noop, set: () => true });
const win = { addEventListener: noop, document: null };
const doc = { addEventListener: noop, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => el(), body: el(), readyState: 'complete' };
win.document = doc;
vm.runInContext(src, vm.createContext({ window: win, document: doc, console, localStorage: { getItem: () => null, setItem: noop }, setTimeout, navigator: {} }));
const p = win.parseQuoteEmail;
const C=[
['A 単価×数量（日本語）',"海上運賃 USD 1,200 / 40'HC\nTHC ¥48,000 / 40'",[{name:'海上運賃',ccy:'USD',price:1200,unit:"40'HC"},{name:'THC',ccy:'JPY',price:48000}]],
['B スラッシュ単位',"O/F USD1,500/20GP x 2\nBAF USD 300/20GP",[{name:'O/F',ccy:'USD',price:1500,qty:2},{name:'BAF',ccy:'USD',price:300}]],
['C 英語 per',"Ocean Freight: USD 1,850 per 40HC\nTHC: JPY 48,000 per 40ft\nDOC FEE: JPY 8,000 per B/L",[{name:'Ocean Freight',ccy:'USD',price:1850},{name:'THC',ccy:'JPY',price:48000},{name:'DOC FEE',ccy:'JPY',price:8000}]],
['D 表形式（タブ）',"項目\t単価\t数量\t金額\n海上運賃\tUSD 1,200\t2\tUSD 2,400\nTHC\t¥48,000\t2\t¥96,000",[{name:'海上運賃',ccy:'USD',price:1200,qty:2},{name:'THC',ccy:'JPY',price:48000,qty:2}]],
['E 数量が先',"2×40'HC 海上運賃 USD 1,200",[{name:'海上運賃',ccy:'USD',price:1200,qty:2}]],
['F 範囲',"海上運賃 USD 1,000〜1,200 /20GP",[{name:'海上運賃',ccy:'USD',price:1000}]],
['G 全角数字・全角ドル',"海上運賃　＄１，２００／２０ＧＰ",[{name:'海上運賃',ccy:'USD',price:1200}]],
['H ＄記号・US$',"海上運賃 $1,200 /20GP\nBAF US$300 /20GP",[{name:'海上運賃',ccy:'USD',price:1200},{name:'BAF',ccy:'USD',price:300}]],
['I 円・万円・税込',"通関料 10,000円(税別)\n配送費 35,000円",[{name:'通関料',ccy:'JPY',price:10000},{name:'配送費',ccy:'JPY',price:35000}]],
['J 引用符 >',"> 海上運賃 USD 1,200 /20GP\n> THC ¥48,000 /20GP",[{name:'海上運賃',ccy:'USD',price:1200},{name:'THC',ccy:'JPY',price:48000}]],
['K 日付・電話の誤検出',"2026/11/20 までご回答ください\nTEL 03-1234-5678\n海上運賃 USD 1,200",[{name:'海上運賃',ccy:'USD',price:1200}]],
['L 挨拶・署名の誤検出',"お世話になっております。\n下記の通りご案内いたします。\n海上運賃 USD 1,200\nよろしくお願いいたします。\n山田 太郎\n株式会社ABC 港区芝浦2-11-5",[{name:'海上運賃',ccy:'USD',price:1200}]],
['M 通貨のない数字は取り込まない（何の通貨か分からないため・意図的）',"海上運賃 1200 /20GP\nTHC 48000",[]],
['N R/T 通貨後ろ',"LCL 運賃 JPY 8,500 /RT (Min JPY 3,000)",[{name:'LCL 運賃',ccy:'JPY',price:8500}]],
['O コロン区切り日本語',"海上運賃：USD 1,200（20GP）\nサーチャージ：USD 150（20GP）",[{name:'海上運賃',ccy:'USD',price:1200},{name:'サーチャージ',ccy:'USD',price:150}]],
['P 1行に複数項目',"海上運賃 USD 1,200 + BAF USD 300 + THC ¥48,000",[{name:'海上運賃',ccy:'USD',price:1200},{name:'BAF',ccy:'USD',price:300},{name:'THC',ccy:'JPY',price:48000}]],
['Q 合計行を拾わない',"海上運賃 USD 1,200\nTHC USD 300\nTotal USD 1,500\nご請求合計 ¥200,000",[{name:'海上運賃',ccy:'USD',price:1200},{name:'THC',ccy:'USD',price:300}]],
['R 実費・別途',"通関料 ¥10,000\n関税・消費税 実費\n保管料 別途お見積り",[{name:'通関料',ccy:'JPY',price:10000},{name:'関税・消費税'}]],
['S 通貨コード小文字/円記号JPY後置',"thc jpy 48,000/cntr",[{name:'thc',ccy:'JPY',price:48000}]],
['T 数量単位 台/本',"陸送費 ¥25,000 × 3台",[{name:'陸送費',ccy:'JPY',price:25000,qty:3}]],
];
let ok=0;
for(const [t,body,exp] of C){
  const r=p(body); const items=r.entries.filter(e=>e._kind==='item');
  const bad=[];
  if(items.length!==exp.length) bad.push(`件数 期待${exp.length}/実際${items.length}`);
  exp.forEach((e,i)=>{const a=items[i]; if(!a){return;}
    for(const k of Object.keys(e)){ const av=k==='name'?(a.name||'').trim():a[k]; const ev=e[k];
      if(k==='name'? av!==ev : av!==ev) bad.push(`#${i+1}.${k} 期待[${ev}]/実際[${av}]`);}});
  if(!bad.length){ok++;console.log('OK  ',t);} else {console.log('NG  ',t,'\n      ',bad.join(' | '),'\n       実際:',items.map(i=>`${i.name}|${i.qty}|${i.unit}|${i.ccy}|${i.price}`).join('  //  '));}
}
console.log(`\n${ok}/${C.length} 件が期待どおり`);

// ===== サブコン別ルール（既定の通貨・呼び名の置き換え・既定の単位）=====
let ng = 0;
const chk = (n, c, x) => { console.log((c ? 'OK   ' : 'NG   ') + n + (c ? '' : ' → ' + JSON.stringify(x))); if (!c) ng++; };
const its = r => r.entries.filter(e => e._kind === 'item');
let r = p("海上運賃 1200 /20GP\nTHC 48000", { defaultCcy: 'USD' });
chk('既定の通貨 USD があれば、通貨のない数字も取り込む（要確認・通貨は既定と表示）', its(r).length === 2 && its(r)[0].ccy === 'USD' && its(r)[0].price === 1200 && its(r)[0].unit === '20GP' && its(r)[0].conf === 'low' && its(r)[0].ccyAssumed, its(r));
chk('既定の通貨が無ければ従来どおり取り込まない', its(p("海上運賃 1200 /20GP")).length === 0);
r = p("2026/11/20 までご回答ください\nお問い合わせ 03-1234-5678\n住所 港区芝浦2-11-5 5階\n有効期限 30日間\n数量 5 本\n海上運賃 1200", { defaultCcy: 'USD' });
chk('日付・電話・住所・日数・数量は金額にしない（海上運賃だけ）', its(r).length === 1 && its(r)[0].name === '海上運賃', its(r));
r = p("海上運賃 JPY 1200", { defaultCcy: 'USD' });
chk('通貨が書かれていればそちらを優先（既定で上書きしない）', its(r)[0].ccy === 'JPY', its(r));
r = p("ドキュメント料 USD 50\nTHC USD 300\nターミナル代 USD 80", {});
win.eiApplyRules(r, { aliases: [{ from: 'ドキュメント料', to: 'DOC FEE', cat: 'export-local' }, { from: 'ターミナル', to: 'THC', cat: '' }], unit: 'B/L' });
chk('呼び名の置き換え（完全一致・含む）と既定の単位', its(r)[0].name === 'DOC FEE' && its(r)[0].ruleCat === 'export-local' && its(r)[0].origName === 'ドキュメント料' && its(r)[0].unit === 'B/L' && its(r)[2].name === 'THC' && its(r)[1].ruleHit === undefined, its(r));
r = p("海上運賃 USD 1,200 /20GP");
win.eiApplyRules(r, { aliases: [], unit: 'B/L' });
chk('読み取れた単位は既定の単位で上書きしない', its(r)[0].unit === '20GP', its(r));
// ===== 土台：数量付きの金額の読み方・単位つきルール・古さの判定 =====
r = p("海上運賃 2 R/T ¥10,000");
chk('既定：数量だけ書かれた金額は合計として数量で割る（従来どおり）', its(r)[0].qty === 2 && its(r)[0].price === 5000, its(r));
r = p("海上運賃 2 R/T ¥10,000", { qtyAsUnit: true });
chk('サブコンの癖「数量付きの金額は単価」では割らない', its(r)[0].qty === 2 && its(r)[0].price === 10000 && its(r)[0].unit === 'R/T', its(r));
r = p("海上運賃 USD 1,200 /20GP", { qtyAsUnit: true });
chk('単位つきの書き方は、癖があっても変わらない（単価）', its(r)[0].price === 1200 && its(r)[0].unit === '20GP', its(r));
r = p("ドキュメント料 USD 50");
win.eiApplyRules(r, { aliases: [{ from: 'ドキュメント料', to: 'DOC FEE', cat: 'export-local', unit: 'B/L' }], unit: 'CNTR' });
chk('ルールの単位は、読めなかったときだけ入る（既定の単位より優先）・当たったルールの印が付く', its(r)[0].unit === 'B/L' && its(r)[0].unitFilled && its(r)[0].ruleKey === 'ドキュメント料', its(r));
// ===== 実際の倉庫会社のメール（円記号がバックスラッシュ「\\」で届く・期間単位・min:）=====
r = p("倉庫料金\n定温庫保管料：\\850/M3/期\n入出庫バンニング作業：\\2,600/M3 min:\\45,000 ※フォークリフト作業可条件\nショアリング作業(簡易)：\\15,000/VAN\n\n倉庫〜東京CY搬入\nショートドレー20F：\\36,000/VAN\n");
const w = its(r).map(i => [i.name, i.unit, i.ccy, i.price].join('|'));
chk('円記号が「\\」で届く文面：4 行とも円・単価・単位で読める（M3/期・VAN・最低料金は備考へ）',
  w.length === 4 && w[0] === '定温庫保管料|M3/期|JPY|850' && w[1] === '入出庫バンニング作業|M3|JPY|2600' && w[2] === 'ショアリング作業(簡易)|VAN|JPY|15000' && w[3] === 'ショートドレー20F|VAN|JPY|36000' && /Min ¥45,000/.test(its(r)[1].note) && /フォークリフト/.test(its(r)[1].note), w);
chk('見出し行（数字なし）は読み取れなかった行に入らない', r.unread.length === 0, r.unread);
r = p("お世話になっております。\n倉庫保管 〒105-0023 港区\n2026/11/20 までにご返信ください\nTEL 03-1234-5678\n特殊作業 ABC123 XYZ 999 要相談");
chk('読めなかった行：数字を含むが金額にならない行だけを控える（日付・電話・住所は除く）', r.unread.length === 1 && /特殊作業/.test(r.unread[0]), r.unread);
r = p("海上運賃 USD 1,200 /20GP");
chk('読めた文面では読めなかった行は空', r.unread.length === 0, r.unread);
// ===== 値引き（マイナス）・合計行・「|」だけの表・社名の伏せ =====
r = p("値引き -USD 100\n割引 △¥5,000\nDiscount: USD -50 /BL\n海上運賃 - USD 1,200 /20GP\nBAF USD 300-400/TEU");
chk('値引き（-USD 100・△¥5,000・USD -50）は金額が負になる。区切りの「 - 」と範囲の「300-400」は負にしない',
  its(r)[0].price === -100 && its(r)[1].price === -5000 && its(r)[1].ccy === 'JPY' && its(r)[2].price === -50 && its(r)[2].unit === 'BL' && its(r)[3].price === 1200 && its(r)[4].price === 300 && its(r)[4].priceHi === 400, its(r));
r = p("海上運賃 USD 1,200 /20GP\n税込合計 ¥61,600\n御見積合計 ¥61,600\n請求金額 ¥61,600");
chk('「税込合計」「御見積合計」「請求金額」は明細にしない（読めなかった行にも出さない）', its(r).length === 1 && r.unread.length === 0, [its(r), r.unread]);
r = p("Item | Qty | Unit | Price\nTHC | 2 | 20GP | USD 100\nDOC | 1 | BL | USD 50");
chk('先頭・末尾に「|」が無い表も、見出しの列で読む', its(r).length === 2 && its(r)[0].name === 'THC' && its(r)[0].qty === 2 && its(r)[0].unit === '20GP' && its(r)[0].price === 100 && its(r)[1].price === 50, its(r));
const mk = win.eiMaskLine;
chk('読めなかった行の伏せ：社名・宛名・メールも残さない', !/ABC|山田|taro/.test(mk('特注 株式会社ABC物流 山田様 taro@example.com 見積 99,000')) && !/Global/.test(mk('Special Global Link Co., Ltd quote 99')), [mk('特注 株式会社ABC物流 山田様 taro@example.com 見積 99,000'), mk('Special Global Link Co., Ltd quote 99')]);
const fe = win.eiFreeEntriesOf({ fields: { 'qf-free-entries': JSON.stringify([{ id: "x');alert(1);('", text: '見積 USD 100', status: 'pending' }, { text: 'id なし', status: 'pending' }]) } });
chk('保管した原文の id に細工があっても、ボタンの onclick に埋めても安全な文字だけにする', fe.length === 2 && fe.every(e => /^[\w-]+$/.test(e.id)) && fe[0].id !== fe[1].id, fe);
r = p("・諸掛り：実費\nドレージ 実費");
chk('「諸掛り：実費」（コロン区切り）も実費の行として読む', its(r).length === 2 && its(r)[0].name === '諸掛り' && its(r)[0].actual && its(r)[1].name === 'ドレージ', its(r));
r = p("検品料1台あたり 7,000- 貨物写真撮影・車台番号確認のみ\n1台55,000-\nフリーなし 1DAY1台 2,000-", { defaultCcy: 'JPY' });
chk('既定の通貨あり：「7,000-」「1台55,000-」（末尾のハイフン＝円の書き方）も金額として読み、台は単位にする', its(r).length === 3 && its(r)[0].price === 7000 && its(r)[0].unit === '台' && its(r)[1].price === 55000 && its(r)[2].price === 2000 && its(r)[2].name.includes('1DAY') && its(r).every(x => x.ccy === 'JPY') && !its(r)[0].name.includes('-'), its(r));
r = p("検品料1台あたり 7,000-");
chk('既定の通貨なし：末尾のハイフンだけでは通貨を決めつけず、読めなかった行に出す', its(r).length === 0 && (r.unread || []).length === 1, r);
r = p("有効期間 40-45 日\nTEL 03-1234-5678\n検品料 1,000", { defaultCcy: 'JPY' });
chk('既定の通貨あり：40-45・電話番号のハイフンは金額にしない', its(r).length === 1 && its(r)[0].name === '検品料', its(r));
r = p("1. THCD: USD 120/20’/40’HQ\n2. SEALF: USD 15/container.\n(3) Clearance Fee: USD 150/vehicle.\n通関料金 ：￥6,000/葉\n4. Extra charges: At cost.");
chk('行頭の番号・品名の後ろの「:」「.」を外し、「/20’/40’HQ」「/vehicle」「/葉」を単位にし、「At cost」は実費', its(r).length === 5 && its(r)[0].name === 'THCD' && its(r)[0].unit === "20'/40'HQ" && its(r)[1].name === 'SEALF' && its(r)[1].unit === 'container' && its(r)[2].name === 'Clearance Fee' && its(r)[2].unit === 'vehicle' && its(r)[3].name === '通関料金' && its(r)[3].unit === '葉' && its(r)[4].name === 'Extra charges' && its(r)[4].actual, its(r));
r = p("1.5 CBM 海上運賃 USD 30");
chk('小数「1.5」は行頭の番号として外さない', its(r)[0].name.startsWith('1.5'), its(r));
r = p("海上運賃 USD 1,200 /20GP\n※燃料サーチャージは別途\n\n【リマーク】\n・有効期限は今月末まで\n\nよろしくお願いいたします。\n以上、ご検討のほどお願い申し上げます。\n山田");
chk('リマークの見出しのあとの結びのあいさつ（よろしく…・以上…）と署名はリマークにしない', (r.remarks || []).map(x => x.text).join('|') === '燃料サーチャージは別途|有効期限は今月末まで', r.remarks);
r = p("【備考】\n今後ともよろしくお願いいたします。\nご不明点がございましたらお知らせください。");
chk('結びのあいさつだけの備考はリマークにしない', (r.remarks || []).length === 0, r.remarks);
r = p("【リマーク】\n書類は前日までにご提出をお願いします。\nよろしくお願いいたします。");
chk('「お願いします」で終わる注記（書類の提出など）は残し、結びのあいさつだけ外す', (r.remarks || []).map(x => x.text).join('|') === '書類は前日までにご提出をお願いします。', r.remarks);
r = p("Ocean Freight: OSAKA / BUSAN 40’ USD 1500\nOVW (over weight / 20' only) 20' USD 150");
chk('金額の直前のサイズ「40’」「20’」（GP/HC なし）を単位にし、品名に残さない', its(r).length === 2 && its(r)[0].name === 'Ocean Freight: OSAKA / BUSAN' && its(r)[0].unit === "40'" && its(r)[1].name === "OVW (over weight / 20' only)" && its(r)[1].unit === "20'", its(r));
r = p("待機料（課税） : ¥3,000/時間（FREE 2時間）\n作業料 : USD 80/hour");
chk('「/時間」「/hour」を単位として読む', its(r).length === 2 && its(r)[0].unit === '時間' && its(r)[1].unit.toLowerCase() === 'hour', its(r));
r = p("待機料 : ¥3,000/時間（FREE 2時間）\n横持料: ¥20,000/20DC（2軸・3軸同額）");
chk('金額のあとの括弧書きは備考へ（品名に「 : （…）」を残さない）', its(r).length === 2 && its(r)[0].name === '待機料' && /FREE 2時間/.test(its(r)[0].note) && its(r)[1].name === '横持料' && its(r)[1].unit === '20DC' && /2軸・3軸同額/.test(its(r)[1].note), its(r));
r = p("保管料 2 20F JPY 4,500 9,000\n検査立会料 1 枚 JPY 5,500 5,500 ※必要時のみ\n配送料 3 台 JPY 12,000 30,000");
chk('「品名 数量 単位 通貨 単価 金額」（金額＝数量×単価）の 1 行は、数量・単位・単価を分けて読み、後ろの文は備考へ。金額が合わない行は従来どおり',
  its(r).length === 3 && its(r)[0].name === '保管料' && its(r)[0].qty === 2 && its(r)[0].unit === '20F' && its(r)[0].price === 4500 && its(r)[1].name === '検査立会料' && its(r)[1].unit === '枚' && its(r)[1].price === 5500 && /必要時のみ/.test(its(r)[1].note) && its(r)[2].name !== '配送料', its(r));
r = p("BAF TEU USD 250\nLSS (low sulphur) FEU USD 80\nLCL FRT : USD 35 w/m\nCFS CHARGE JPY 4,000 R/T");
chk('金額の直前の「TEU」「FEU」・金額の直後の「w/m」「R/T」（「/」なし）を単位にし、品名に残さない',
  its(r).length === 4 && its(r)[0].name === 'BAF' && its(r)[0].unit === 'TEU' && its(r)[0].price === 250 && its(r)[1].name === 'LSS (low sulphur)' && its(r)[1].unit === 'FEU' && its(r)[2].name === 'LCL FRT' && its(r)[2].unit === 'W/M' && its(r)[2].price === 35 && its(r)[3].name === 'CFS CHARGE' && its(r)[3].unit === 'R/T', its(r));
r = p("BAF 20GP USD 120 Per Container\nDOCS 40HC JPY 6,000 Per DOC\nSEAL 20DC JPY 800 Per Seal\nO/F 40HC USD 1,500 Per Container / subject to local charges");
chk('「品名 サイズ 通貨 金額 Per ○○ [/ 注記]」は、金額の直前のサイズを単位にし、「Per ○○」と「/」の後ろは品名に残さず備考へ',
  its(r).length === 4 && its(r)[0].name === 'BAF' && its(r)[0].unit === '20GP' && its(r)[0].price === 120 && !its(r)[0].note && its(r)[1].name === 'DOCS' && its(r)[1].unit === '40HC' && /Per DOC/.test(its(r)[1].note) && its(r)[2].name === 'SEAL' && its(r)[2].unit === '20DC' && /Per Seal/.test(its(r)[2].note) && its(r)[3].name === 'O/F' && its(r)[3].unit === '40HC' && /subject to local charges/.test(its(r)[3].note), its(r));
r = p("THC USD 100 per container\nO/F USD 900 per 40HC");
chk('サイズが金額の前に無い「per container」「per 40HC」は従来どおり単位', its(r)[0].unit.toLowerCase() === 'container' && its(r)[1].unit === '40HC', its(r));
r = p("OVS (over size / 40' only)\n40' USD 300\nCleaning Fee\nUSD 50\nTYPE: 20’GP\nBAF TEU USD 120");
chk('金額の無い見出しの行の次が「40\' USD 300」「USD 50」のように品名の無い金額だけなら、見出しを品名にする（サイズは単位へ）・見出しは読めなかった行に出さない',
  its(r).length === 3 && its(r)[0].name === "OVS (over size / 40' only)" && its(r)[0].unit === "40'" && its(r)[0].price === 300 && its(r)[1].name === 'Cleaning Fee' && its(r)[1].price === 50 && its(r)[2].name === 'BAF' && (r.unread || []).length === 0, [its(r), r.unread]);
r = p("下記の通りお見積りいたします。\nUSD 50\n\nHandling\n\nUSD 80");
chk('句点で終わる文・空行をはさんだ行は品名にしない（品名の無い金額は従来どおり読めない）', its(r).length === 0, its(r));
r = p("TYPE: 40’HQ\nContainer: 20GP x 2");
chk('コンテナのサイズしか数字の無い行は、読めなかった行に出さない', (r.unread || []).length === 0, r.unread);
r = p("THC 40HC 45,000");
chk('サイズ以外の数字（通貨の無い金額）がある行は、従来どおり読めなかった行に出す', (r.unread || []).length === 1, r.unread);
r = p("SEAL\tPER CNTR\tJPY 3,000\nDOC FEE\tper BL\tJPY 4,000\nCLEANING\tPER CNTR/RF\tJPY 2,500");
chk('表の単位のセルの「PER CNTR」「per BL」は「PER」を外して単位にする（長くて備考に回っていた「PER CNTR/RF」も単位へ）',
  its(r).length === 3 && its(r)[0].unit === 'CNTR' && its(r)[1].unit === 'BL' && its(r)[2].unit === 'CNTR/RF' && !its(r)[2].note, its(r));
r = p("項目\t単位\t金額\nSEAL\tPER CNTR\tJPY 3,000");
chk('見出しのある表の単位の列も「PER」を外す', its(r)[0].unit === 'CNTR', its(r));
r = p("項目\t単位\t金額\n倉庫料\tPERIOD\tJPY 3,000");
chk('「PER」で始まる別の語（PERIOD など）は変えない', its(r)[0].unit === 'PERIOD', its(r));
r = p("THC/L (INCL) 40ft DRY JPY 52,000\nEBS 20ft DRY,HC USD 180\nO/F 40’DRY,HQ/DG USD 2,100\nDG SURCHARGE 20'dry & HC USD 400");
chk('金額の直前の「40ft DRY」「20ft DRY,HC」「40’DRY,HQ/DG」「20\'dry & HC」はサイズの単位にする（DRY→GP・HQ→HC・/DG は品名に (DG)）',
  its(r).length === 4 && its(r)[0].name === 'THC/L (INCL)' && its(r)[0].unit === "40'GP" && its(r)[0].price === 52000 && its(r)[1].name === 'EBS' && its(r)[1].unit === "20'GP/HC" && its(r)[2].name === 'O/F (DG)' && its(r)[2].unit === "40'GP/HC" && its(r)[2].price === 2100 && its(r)[3].name === 'DG SURCHARGE' && its(r)[3].unit === "20'GP/HC", its(r));
r = p("BAF 20' USD 120\nTHC 40HC JPY 48,000");
chk('従来のサイズ（20\'・40HC）の読み方は変わらない', its(r)[0].unit === "20'" && its(r)[1].unit === '40HC', its(r));
r = p("バンニング作業料 8.00 RT JPY 3,500 28,000 課 / 40FT：MIN/¥30,000\n荷役料 2 RT JPY 1,000 2,000 MIN ¥5,000");
chk('表を 1 行に貼った行の後ろに「MIN/¥」「MIN ¥」があっても、数量・単位・単価に分け、最低料金は備考の Min へ',
  its(r).length === 2 && its(r)[0].name === 'バンニング作業料' && its(r)[0].qty === 8 && its(r)[0].unit === 'RT' && its(r)[0].price === 3500 && /Min ¥30,000/.test(its(r)[0].note) && !/¥30,000.*¥30,000/.test(its(r)[0].note) && its(r)[1].qty === 2 && its(r)[1].unit === 'RT' && its(r)[1].price === 1000 && /Min ¥5,000/.test(its(r)[1].note), its(r));
r = p("作業料 2 RT JPY 1,000 2,000 USD 50");
chk('最低料金でない金額が 2 つある行は、表の 1 行としては読まない（従来どおり）', !(its(r)[0].qty === 2 && its(r)[0].unit === 'RT' && its(r)[0].price === 1000), its(r));
r = p("SEAL FEE Container JPY 3,000\nDOC FEE BL JPY 5,000\nImport declaration Shipment USD 40\n立会料 Hour JPY 4,000\n保管料 台 JPY 12,000\nDelivery Order HAWB USD 25");
chk('金額の直前に単位の語（Container・BL・Shipment・Hour・台・HAWB）だけがある行は、その語を単位にして品名に残さない',
  its(r).length === 6 && its(r)[0].name === 'SEAL FEE' && its(r)[0].unit === 'Container' && its(r)[0].price === 3000 && its(r)[1].name === 'DOC FEE' && its(r)[1].unit === 'BL' && its(r)[2].name === 'Import declaration' && its(r)[2].unit === 'Shipment' && its(r)[3].name === '立会料' && its(r)[3].unit === 'Hour' && its(r)[4].name === '保管料' && its(r)[4].unit === '台' && its(r)[5].name === 'Delivery Order' && its(r)[5].unit === 'HAWB', its(r));
r = p("Empty Container USD 80\nContainer JPY 5,000\nESD for MBL USD 25\n陸送費 3 台 ¥30,000");
chk('単位の語だけで品名が無くなる行・品名の一部になりうる語（Empty Container・品名が 1 語しか残らない）は、語を単位にしない', its(r)[0].name === 'Empty Container' && !its(r)[0].unit && its(r)[1].name === 'Container' && its(r)[2].name === 'ESD for MBL' && its(r)[3].name === '陸送費' && its(r)[3].qty === 3 && its(r)[3].price === 10000, its(r));
r = p("倉庫料 JPY 3,000 3,000\n運送料 JPY 25,000 25,000 課\n手数料 JPY 3,000 6,000");
chk('「品名 通貨 単価 金額」で単価と金額が同じ（数量 1）ときは、後ろの金額を品名に残さない（金額が違う行は従来どおり）',
  its(r).length === 3 && its(r)[0].name === '倉庫料' && its(r)[0].price === 3000 && its(r)[0].qty === 1 && /^運送料/.test(its(r)[1].name) && !/25,000/.test(its(r)[1].name) && its(r)[1].price === 25000 && /6,000/.test(its(r)[2].name), its(r));
r = p("海上運賃 USD 1,200\nTHC JPY 45,000\n御\u2F92積額: 210,000 (JPY)\n\u2F29計 ¥50,000\n作業料 ¥3,000/\u2F47", { defaultCcy: 'JPY' });
chk('PDF から取り出した文の部首の文字（⾒・⼩・⽇ など）は普通の漢字にそろえる（「御見積額」「小計」は明細にしない・「/日」は単位）',
  its(r).length === 3 && its(r)[0].name === '海上運賃' && its(r)[1].name === 'THC' && its(r)[2].name === '作業料' && its(r)[2].unit === '日', its(r));
r = p("お支払条件 : 20\u2F47締 翌月末払い", { defaultCcy: 'JPY' });
chk('部首の「⽇」をそろえると「20日締」は金額にしない', its(r).length === 0, its(r));
r = p("LCL O/F 3 RT USD 30 90 (MIN USD 60)\nTHC 2 20GP JPY 48,000 96,000 （最低 ¥50,000）");
chk('表を 1 行に貼った行の後ろの「(MIN USD 60)」「（最低 ¥50,000）」は、閉じ括弧だけが備考に残らない',
  its(r).length === 2 && its(r)[0].qty === 3 && its(r)[0].price === 30 && /Min 60 USD/.test(its(r)[0].note) && !/[)）]/.test(its(r)[0].note) && its(r)[1].qty === 2 && its(r)[1].price === 48000 && /Min ¥50,000/.test(its(r)[1].note) && !/[)）]/.test(its(r)[1].note), its(r));
// 意地悪テスト（2026-12-13）：「x 2」「× 3台」のあとに括弧の最低料金があると、数量が消えて品名に「x 2」が残り、単価が数量で割られていた
r = p("海上運賃 USD 1,200 / 40'HC x 2 (MIN USD 2,000)\n陸送費 ¥25,000 × 3台 （最低 ¥50,000）\nLCL 運賃 JPY 8,500 /RT x 3 (Min JPY 3,000)");
chk('数量「x 2」「× 3台」のあとに括弧の最低料金があっても、数量・単価・品名がくずれない',
  its(r).length === 3 && its(r)[0].name === '海上運賃' && its(r)[0].qty === 2 && its(r)[0].price === 1200 && /Min 2,000 USD/.test(its(r)[0].note)
  && its(r)[1].name === '陸送費' && its(r)[1].qty === 3 && its(r)[1].unit === '台' && its(r)[1].price === 25000 && /Min ¥50,000/.test(its(r)[1].note)
  && its(r)[2].name === 'LCL 運賃' && its(r)[2].qty === 3 && its(r)[2].price === 8500 && !/[)）]/.test(its(r)[2].note), its(r));
r = p("床養生 VAN JPY 12,000 課 / 段ボール込み、必要時\nInspection fee (if any) Container 20'GP/HQ USD 150 if any\nTrucking to plant area Truck USD 400 FOT, escort if any\nSEAL FEE Container JPY 3,000");
chk('単位の語・サイズのあと金額に続く文（「課 / 注記」「if any」）は品名に残さず備考へ（後ろに何も無い行は従来どおり）',
  its(r).length === 4 && its(r)[0].name === '床養生' && its(r)[0].unit === 'VAN' && its(r)[0].price === 12000 && /課 \/ 段ボール込み、必要時/.test(its(r)[0].note)
  && its(r)[1].name === 'Inspection fee (if any) Container' && its(r)[1].unit === "20'GP/HC" && /if any/.test(its(r)[1].note)
  && its(r)[2].name === 'Trucking to plant area' && its(r)[2].unit === 'Truck' && /FOT, escort if any/.test(its(r)[2].note)
  && its(r)[3].name === 'SEAL FEE' && !its(r)[3].note, its(r));
r = p("保管料 RT/日 JPY 300 課 / 5日間フリー 発生時\n倉庫料 CBM/月 JPY 2,000");
chk('金額の直前の「RT/日」「CBM/月」（期間つきの単位の列）は 1 つの単位にする', its(r).length === 2 && its(r)[0].name === '保管料' && its(r)[0].unit === 'RT/日' && its(r)[0].price === 300 && /5日間フリー/.test(its(r)[0].note) && its(r)[1].name === '倉庫料' && its(r)[1].unit === 'CBM/月', its(r));
r = p("待機料（2時間Free） 1.5 時間/VAN JPY 4,000 発生時／2時間Free／課税\n保管料 2 RT/日 JPY 300\n陸送費 2 台 ¥30,000");
chk('「品名 数量 単位/単位 通貨 単価 [注記]」（金額の列なし・単位が「時間/VAN」のように / でつながる）は数量・単位に分け、後ろの文は備考へ（単純な単位の行は従来どおり合計を数量で割る）',
  its(r).length === 3 && its(r)[0].name === '待機料（2時間Free）' && its(r)[0].qty === 1.5 && its(r)[0].unit === '時間/VAN' && its(r)[0].price === 4000 && /発生時/.test(its(r)[0].note)
  && its(r)[1].name === '保管料' && its(r)[1].qty === 2 && its(r)[1].unit === 'RT/日' && its(r)[1].price === 300
  && its(r)[2].name === '陸送費' && its(r)[2].qty === 2 && its(r)[2].price === 15000, its(r));
r = p("検品料1台あたり 7,000- 写真撮影のみ\n作業料1個あたり 500-", { defaultCcy: 'JPY' });
chk('「N台あたり 金額-」のあとに続く文は品名に残さず備考へ（後ろに何も無い行は従来どおり）',
  its(r).length === 2 && its(r)[0].name === '検品料' && its(r)[0].unit === '台' && its(r)[0].price === 7000 && /写真撮影のみ/.test(its(r)[0].note) && its(r)[1].name === '作業料' && its(r)[1].unit === '個' && !its(r)[1].note, its(r));
r = p("ドレージ\t40\u2018\tJPY\t45000\nショート20\u2018 20\u2018 30000", { defaultCcy: 'JPY' });
chk("サイズの後ろの「‘」（U+2018・40‘）も「'」と同じくサイズの単位として読む",
  its(r).length === 2 && its(r)[0].name === 'ドレージ' && its(r)[0].unit === "40'" && its(r)[0].price === 45000 && its(r)[1].unit === "20'" && its(r)[1].price === 30000, its(r));
r = p("SAMPLE - TESTPORT\t40'DC(HQ)\tUSD\t3500\tRoute X1 / CY-CY\n海上運賃 20'DC(HQ) USD 1,800\n海上運賃 USD 1,800 / 40'DC(HQ)");
chk("金額の直前の「40'DC(HQ)」は「40'GP/HC」の単位にする（金額の後ろの書き方は従来どおり）",
  its(r).length === 3 && its(r)[0].name === 'SAMPLE - TESTPORT' && its(r)[0].unit === "40'GP/HC" && its(r)[0].price === 3500 && /Route X1/.test(its(r)[0].note)
  && its(r)[1].name === '海上運賃' && its(r)[1].unit === "20'GP/HC" && its(r)[2].unit === "40'DC", its(r));
r = p("Item\tUnit\tCurrency\tAmount\tRemarks\nSample Charge A\t40' DC\tUSD\t30\tPer Container\nSample Charge B\t20 FT DRY/HQ\tJPY\t45000\nSample Charge C\t20' DC/TK\tUSD\t30\nSample Charge D\tPer Pieces\tJPY\t2000");
chk("表の単位のセルの「40' DC」「20 FT DRY/HQ」（空白入りのサイズ＋種類）は「40'GP」「20'GP/HC」にそろえる（ほかの単位は従来どおり）",
  its(r).length === 4 && its(r)[0].name === 'Sample Charge A' && its(r)[0].unit === "40'GP" && its(r)[0].price === 30
  && its(r)[1].unit === "20'GP/HC" && its(r)[1].price === 45000 && its(r)[2].unit === "20' DC/TK" && its(r)[3].unit === 'Pieces', its(r));
r = p("Sample THC Charge 40FT DRY (NON-DG) JPY 52,000 ORIGIN; Effective Date 2026/1/1\nItem\tUnit\tCurrency\tAmount\nSample Charge E\t20FT DRY (NON-DG)\tJPY\t30000");
chk("サイズの後ろの「(NON-DG)」が付いていても「40'GP」の単位として読む（金額の前・表の単位のセル）",
  its(r).length === 2 && its(r)[0].name === 'Sample THC Charge' && its(r)[0].unit === "40'GP" && its(r)[0].price === 52000 && /Effective Date/.test(its(r)[0].note)
  && its(r)[1].name === 'Sample Charge E' && its(r)[1].unit === "20'GP" && its(r)[1].price === 30000, its(r));
r = p("Sample Surcharge A 40' DC USD 60 ZONE1, AB, Per Container, 2026/12/1-12/31\nSample Fee B 20' DC USD 15 XY, Per Container, Effective 2026/1/1");
chk("金額の直前の「40' DC」と、後ろの文の中の「Per Container」：サイズを単位にし、後ろの文は品名に残さず備考へ（Per Container は捨てる）",
  its(r).length === 2 && its(r)[0].name === 'Sample Surcharge A' && its(r)[0].unit === "40'DC" && its(r)[0].price === 60 && /ZONE1, AB/.test(its(r)[0].note) && !/Per Container/i.test(its(r)[0].note)
  && its(r)[1].name === 'Sample Fee B' && its(r)[1].unit === "20'DC" && its(r)[1].price === 15 && /XY/.test(its(r)[1].note) && /Effective/.test(its(r)[1].note), its(r));
r = p("Sample Seal Fee Per Pieces JPY 2,000 AB, Effective 2026/1/1\nSample Doc Fee Per BL JPY 5,000");
chk("金額の直前の「Per ○○」（単位の一覧に無い語）は単位にし、後ろの文は備考へ（既知の単位は従来どおり）",
  its(r).length === 2 && its(r)[0].name === 'Sample Seal Fee' && its(r)[0].unit === 'Pieces' && its(r)[0].price === 2000 && /AB, Effective/.test(its(r)[0].note)
  && its(r)[1].name === 'Sample Doc Fee' && its(r)[1].unit === 'BL' && its(r)[1].price === 5000, its(r));
r = p("Sample Fee A 1 40' USD 300 300\nSample Fee B2 2 20' JPY 15,000 30,000");
chk("表を 1 行に貼った「品名 数量 単位 通貨 単価 金額」で、単位が「40'」（種類なしのサイズ）でも数量・単位・単価に分ける",
  its(r).length === 2 && its(r)[0].name === 'Sample Fee A' && its(r)[0].qty === 1 && its(r)[0].unit === "40'" && its(r)[0].price === 300
  && its(r)[1].name === 'Sample Fee B2' && its(r)[1].qty === 2 && its(r)[1].unit === "20'" && its(r)[1].price === 15000, its(r));
r = p("Sample Fee C 1.2500 BL USD 25.00 31.25 (¥4,700)\nSample Fee D 1 40'HC USD 1,200 1,200 (¥180,000)");
chk("外貨の「品名 数量 単位 通貨 単価 金額」の後ろの円換算「(¥4,700)」は、金額として数えず備考へ（数量・単位・単価に分ける）",
  its(r).length === 2 && its(r)[0].name === 'Sample Fee C' && its(r)[0].qty === 1.25 && its(r)[0].unit === 'BL' && its(r)[0].ccy === 'USD' && its(r)[0].price === 25 && /4,700/.test(its(r)[0].note)
  && its(r)[1].name === 'Sample Fee D' && its(r)[1].qty === 1 && its(r)[1].unit === "40'HC" && its(r)[1].price === 1200, its(r));
r = p("Sample Fee E 1.2345 WM JPY 3500.00 4320\nSample Fee F 1.2345 WM JPY 3500.00 4321\nSample Fee G 1.2345 WM JPY 3500.00 5000");
chk("円の「品名 数量 単位 通貨 単価 金額」は、金額が 1 円未満の丸め（切り捨て・四捨五入）でも数量・単位・単価に分ける（合わない行は分けない）",
  its(r).length === 3 && its(r)[0].name === 'Sample Fee E' && its(r)[0].qty === 1.2345 && its(r)[0].unit === 'WM' && its(r)[0].price === 3500
  && its(r)[1].name === 'Sample Fee F' && its(r)[1].qty === 1.2345 && its(r)[1].price === 3500 && its(r)[2].qty !== 1.2345, its(r));
r = p("サンプル作業料 (半日) 1 回 JPY 30,000 単価見積／必要時\nサンプル配送料 1 台 JPY 50,000 OVER GAUGE\nサンプル点検料 1 回 JPY 2,000\nサンプル詰料 1 RT JPY 3,000 minimum ¥30,000\nサンプル陸送 1 台 ¥25,000 × 3台\nサンプル保管料 2 台 ¥30,000 必要時");
chk("数量 1 の「品名 1 単位 通貨 単価 [注記]」は単位を分け、後ろの文は備考へ（「× 3台」が続く行・数量 2 以上の行は従来どおり）",
  its(r).length === 6 && its(r)[0].name === 'サンプル作業料 (半日)' && its(r)[0].qty === 1 && its(r)[0].unit === '回' && its(r)[0].price === 30000 && /必要時/.test(its(r)[0].note)
  && its(r)[1].name === 'サンプル配送料' && its(r)[1].unit === '台' && /OVER GAUGE/.test(its(r)[1].note)
  && its(r)[2].name === 'サンプル点検料' && its(r)[2].unit === '回' && !its(r)[2].note
  && its(r)[3].name === 'サンプル詰料' && its(r)[3].unit === 'RT' && its(r)[3].price === 3000 && /Min ¥30,000/.test(its(r)[3].note)
  && its(r)[4].qty === 3 && its(r)[4].price === 25000 && its(r)[5].name === 'サンプル保管料 2 台 必要時', its(r));
r = p("Sample Surcharge H 40' DC/TK USD 60 ZONE1, AB, Per Container, 2026/12/1-12/31\nSample Surcharge I 20' DC/TK USD 15");
chk("金額の直前の「40' DC/TK」と後ろの文の「Per Container」も、サイズを単位にして後ろの文は備考へ",
  its(r).length === 2 && its(r)[0].name === 'Sample Surcharge H' && its(r)[0].unit === "40'DC/TK" && its(r)[0].price === 60 && /ZONE1, AB/.test(its(r)[0].note) && !/Per Container/i.test(its(r)[0].note), its(r));
r = p("サンプル立会 時間 JPY 4,000\nサンプル点検料 回 JPY 12,000\nサンプル詰料 RT JPY 3,500 必要時\nサンプル保管 3 回 JPY 9,000");
chk("金額の直前の単位の列が「時間」「回」「RT」の行も、その語を単位にする（「3 回」のように数量が付く行は従来どおり変えない）",
  its(r).length === 4 && its(r)[0].name === 'サンプル立会' && its(r)[0].unit === '時間' && its(r)[0].price === 4000
  && its(r)[1].name === 'サンプル点検料' && its(r)[1].unit === '回' && its(r)[1].price === 12000
  && its(r)[2].name === 'サンプル詰料' && its(r)[2].unit === 'RT' && its(r)[2].price === 3500 && /必要時/.test(its(r)[2].note)
  && its(r)[3].name === 'サンプル保管 3 回' && its(r)[3].unit === '' && its(r)[3].price === 9000, its(r));
r = p("SAMPLE - TESTPORT 20'DC USD 2,500 Route X1 / CY-CY / Expiry 2026/12/31\nSample Rate 40’ EUR 1,800 up to 20 tons\nSample Freight 40' USD 1,200 x 2\nSample Freight 20' USD 900");
chk("金額の直前のサイズ（20'DC・40’）のあとに文が続く行は、文を品名に残さず備考へ（「x 2」は数量のまま）",
  its(r).length === 4 && its(r)[0].name === 'SAMPLE - TESTPORT' && its(r)[0].unit === "20'DC" && its(r)[0].price === 2500 && /Route X1 \/ CY-CY/.test(its(r)[0].note)
  && its(r)[1].name === 'Sample Rate' && its(r)[1].unit === "40'" && its(r)[1].price === 1800 && /up to 20 tons/.test(its(r)[1].note)
  && its(r)[2].name === 'Sample Freight' && its(r)[2].qty === 2 && its(r)[2].unit === "40'" && its(r)[2].price === 1200 && !its(r)[2].note
  && its(r)[3].name === 'Sample Freight' && its(r)[3].unit === "20'" && !its(r)[3].note, its(r));
r = p("Sample Manifest Charge Per BL USD 35 AB, Master B/L\nSample Doc Fee Per B/L JPY 5,000 CD, Effective 2026/1/1\nSample Storage per CBM per day USD 5");
chk("金額の直前の「Per BL」「Per B/L」（既知の単位）のあとに文が続く行も、文は備考へ（「per CBM per day」は従来どおり）",
  its(r).length === 3 && its(r)[0].name === 'Sample Manifest Charge' && its(r)[0].unit === 'BL' && its(r)[0].price === 35 && /AB, Master B\/L/.test(its(r)[0].note)
  && its(r)[1].name === 'Sample Doc Fee' && its(r)[1].unit === 'B/L' && its(r)[1].price === 5000 && /Effective/.test(its(r)[1].note)
  && its(r)[2].unit === 'CBM', its(r));
r = p("Sample Rail Surcharge 40’/direction EUR 90\nSample Toll 20'GP/direction EUR 45 indicative only\nSample Rate EUR 700/40'\nItem\tUnit\tCurrency\tAmount\tRemarks\nSample Energy A\t40’/direction\tEUR\t15\tzone 1\nSample Energy B\t40'\tEUR\t20\t");
chk("単位が「40’/direction」（片道あたり）のときは、サイズを単位にして「per direction」を備考へ（金額の直前・表の単位のセル）",
  its(r).length === 5 && its(r)[0].name === 'Sample Rail Surcharge' && its(r)[0].unit === "40'" && its(r)[0].price === 90 && its(r)[0].note === 'per direction'
  && its(r)[1].name === 'Sample Toll' && its(r)[1].unit === "20'GP" && /per direction/.test(its(r)[1].note) && /indicative only/.test(its(r)[1].note)
  && its(r)[2].unit === "40'" && !its(r)[2].note
  && its(r)[3].name === 'Sample Energy A' && its(r)[3].unit === "40'" && its(r)[3].price === 15 && its(r)[3].note === 'per direction / zone 1'
  && its(r)[4].unit === "40'" && !its(r)[4].note, its(r));
r = p("サンプル夜間高速費用実費\nサンプル駐車料金実費\nサンプル保管料 実費\n燃料費は実費となります。\nサンプル立替費用実費精算");
chk("「〜費用実費」「〜料金実費」のように空白なしで続く短い行も実費の明細にする（文章の中の「実費」は従来どおり拾わない）",
  its(r).length === 3 && its(r)[0].name === 'サンプル夜間高速費用' && its(r)[0].actual === true && its(r)[0].price == null
  && its(r)[1].name === 'サンプル駐車料金' && its(r)[1].actual === true && its(r)[2].name === 'サンプル保管料' && its(r)[2].actual === true, its(r));
r = p("項目\t数量\t単位\t通貨\t単価\t金額\t備考\nサンプル高速代-A市(実費)\t1\t件\tJPY\t実費\t\t*課税対象\nサンプル駐車料（実費）\t1\t件\tJPY\t実費\t\t\nSample Toll (at cost)\t1\t件\tJPY\tat cost\t\t\nサンプル立替 実費\t1\t件\tJPY\t実費\t\t\nサンプル洗浄料（A区）\t1\t件\tJPY\t実費\t\t\nサンプル清掃料(実費)\t1\t件\tJPY\t3,000\t3,000\t");
chk('表の品名の「(実費)」「（実費）」「(at cost)」は括弧ごと外す（閉じ括弧だけが品名に残らない・ほかの括弧や金額のある行は従来どおり）',
  its(r).length === 6 && its(r)[0].name === 'サンプル高速代-A市' && its(r)[0].actual === true && its(r)[0].unit === '件' && its(r)[1].name === 'サンプル駐車料' && its(r)[2].name === 'Sample Toll'
  && its(r)[3].name === 'サンプル立替' && its(r)[4].name === 'サンプル洗浄料（A区）' && its(r)[5].name === 'サンプル清掃料(実費)' && its(r)[5].price === 3000, its(r));
r = p("項目\t数量\t単位\t通貨\t単価\n・サンプル4t車\t1\t台\tJPY\t30,000\nA・B 作業料\t1\t件\tJPY\t5,000\n・サンプル点検料\t¥2,000");
chk('表の品名の先頭の「・」は外す（途中の「・」は残す）',
  its(r).length === 3 && its(r)[0].name === 'サンプル4t車' && its(r)[0].price === 30000 && its(r)[1].name === 'A・B 作業料' && its(r)[2].name === 'サンプル点検料', its(r));
r = p("サンプル高速代 1 件 JPY 実費 *必要時は連絡\nサンプル橋代-A市(実費) 2 台 JPY 実費 見積上 1,000 JPY\nSample Toll 1 BL USD at cost\nサンプル保管料 実費\nサンプル関税 JPY 実費\nサンプル洗浄 1 件 JPY 3,000 実費精算");
chk('表を 1 行に貼った「品名 数量 単位 通貨 実費 [注記]」は、数量・単位・通貨を分けて実費の明細にし、後ろの文は備考へ（ほかの実費の行は従来どおり）',
  its(r).length === 6 && its(r)[0].name === 'サンプル高速代' && its(r)[0].qty === 1 && its(r)[0].unit === '件' && its(r)[0].ccy === 'JPY' && its(r)[0].actual === true && its(r)[0].price == null && /必要時は連絡/.test(its(r)[0].note)
  && its(r)[1].name === 'サンプル橋代-A市' && its(r)[1].qty === 2 && its(r)[1].unit === '台' && its(r)[1].actual === true && its(r)[1].price == null && /1,000/.test(its(r)[1].note)
  && its(r)[2].name === 'Sample Toll' && its(r)[2].unit === 'BL' && its(r)[2].ccy === 'USD' && its(r)[2].actual === true && !its(r)[2].note
  && its(r)[3].name === 'サンプル保管料' && its(r)[3].actual === true && its(r)[3].qty === '' && its(r)[4].actual === true && its(r)[4].name === 'サンプル関税 JPY'
  && its(r)[5].price === 3000 && !its(r)[5].actual, its(r));
r = p("サンプル通関料 | JPY | 5,900 | 葉\n*サンプル取扱料 | JPY | 6,500 | 件\nSample Fee | 3 | BL | USD | 20 | 60 | monthly\n| Sample Seal | USD | 12 | CNTR |\nサンプル保管料 | JPY 700 | RT");
chk('見出しの無い「|」区切りの表で、通貨と金額が別のセル（品名 | JPY | 5,900 | 葉）でも読む（通貨のすぐ右の数字が単価・その前の数字は数量・同じセルの行は従来どおり）',
  its(r).length === 5 && r.unread.length === 0
  && its(r)[0].name === 'サンプル通関料' && its(r)[0].ccy === 'JPY' && its(r)[0].price === 5900 && its(r)[0].qty === 1 && its(r)[0].unit === '葉'
  && its(r)[1].name === 'サンプル取扱料' && its(r)[1].price === 6500 && its(r)[1].unit === '件'
  && its(r)[2].name === 'Sample Fee' && its(r)[2].qty === 3 && its(r)[2].unit === 'BL' && its(r)[2].ccy === 'USD' && its(r)[2].price === 20 && its(r)[2].note === 'monthly'
  && its(r)[3].name === 'Sample Seal' && its(r)[3].price === 12 && its(r)[3].unit === 'CNTR'
  && its(r)[4].price === 700 && its(r)[4].unit === 'RT', r);
r = p("サンプルA | 葉 | 5,900\nサンプルB | JPY | 1,000 | 7 | 葉\nサンプルC | JPY | USD | 1,000\nサンプルD | JPY | 担当 12");
chk('「|」区切りでも、通貨の無い数字・金額の後ろの意味が分からない数字・通貨が 2 つ・通貨の右が数字でない行は取り込まない', its(r).length === 0, its(r));
['', 'JPY'].forEach(d => {
  r = p("サンプル銀行 テスト支店 普通 1234567 サンプル(ｶ\nテスト信用金庫 本店 当座預金 No.7654321 合計金額 120,000\n振込手数料 サンプル銀行 普通 ¥550\nサンプル作業料 ¥3,000", { defaultCcy: d });
  chk('振込先の行（銀行名と口座番号）は明細にも読めなかった行にも出さない（金額のある「振込手数料」は従来どおり）' + (d ? '・既定の通貨あり' : ''),
    its(r).length === 2 && its(r)[0].price === 550 && its(r)[1].name === 'サンプル作業料' && its(r)[1].price === 3000 && r.unread.length === 0, [its(r), r.unread]);
});
r = p("12/28（月）PM休業｜12/29（火）～1/3(日) 休業｜1/4(月) 通常営業\nETD: 12/31 までのオファーとなります。\n御支払条件 : 20日締 1ケ月後 20日回収");
chk('日付だけの行（休業日の案内・ETD・支払条件）は読めなかった行に出さない', its(r).length === 0 && r.unread.length === 0, r.unread);
r = p("サンプル保管料 12/28まで 900\nサンプル作業 20/40\nサンプル割増 12/28 休業日 1,500\nサンプル運賃 10/20");
chk('日付のほかに数字が残る行・日付と分からない数字の行は、従来どおり読めなかった行に出す', its(r).length === 0 && r.unread.length === 4, r.unread);
r = p("サンプル運賃 USD 1,100 / 2,200 per 20'/40’\nサンプル THC JPY 30,000/45,000 (20'/40'HC)");
chk('「USD a / b per 20\'/40\'」は、サイズごとの 2 行に分ける', its(r).length === 4
  && its(r).map(i => [i.name, i.unit, i.ccy, i.price].join('|')).join(' ') === "サンプル運賃|20'|USD|1100 サンプル運賃|40'|USD|2200 サンプル THC|20'|JPY|30000 サンプル THC|40'HC|JPY|45000" && r.unread.length === 0, its(r));
r = p("POL: SAMPLE A / SAMPLE B / SAMPLE C → POD: EXAMPLE A / EXAMPLE B / EXAMPLE C / EXAMPLE D\nUSD 1100 / 2200 per 20'/40'");
chk('品名の無い「USD a / b per 20\'/40\'」は、直前の見出しの行（POL → POD は長くても）を品名にする', its(r).length === 2
  && its(r).every(i => /^POL: SAMPLE A .*EXAMPLE D$/.test(i.name)) && its(r)[0].price === 1100 && its(r)[1].price === 2200 && its(r)[1].unit === "40'" && r.unread.length === 0, [its(r), r.unread]);
r = p("USD 1,100 / 2,200 per 20'/40'");
chk('品名も見出しも無い「USD a / b per 20\'/40\'」は、従来どおり読めなかった行に出す', its(r).length === 0 && r.unread.length === 1, [its(r), r.unread]);
r = p("サンプル料 USD 150/20'\nサンプル割増 USD 150/20'/40'HC\nサンプル諸費 USD 150 / 300");
chk('金額が 1 つ・サイズの組が無い行は 2 行に分けない', its(r).length === 3 && its(r).every(i => i.price === 150), its(r));
r = p("H B/L : TESTAB123456789\n船社 : サンプル M B/L NO.: TESTCD12345678\nサンプル県見本市例町1-23-4\n東京都見本区例町12-3-45 大阪府見本市例町9-8-76");
chk('B/L 番号・住所だけの行は読めなかった行に出さない', its(r).length === 0 && r.unread.length === 0, r.unread);
r = p("B/L FEE 12,000\n東京都見本区例町1-23-4 保管料 900\nH B/L : TESTAB123456789 諸費 5,000");
chk('B/L 番号・住所のほかに数字が残る行は、従来どおり読めなかった行に出す', its(r).length === 0 && r.unread.length === 3, r.unread);
['', 'JPY'].forEach(d => {
  const o = { defaultCcy: d }, tag = d ? '・既定の通貨あり' : '';
  r = p("上記の通りご案内します。 通貨 レート 免税他 小計 123,456\nサンプル作業料 ¥3,000", o);
  chk('表の見出しと小計が 1 行につながった行（… 通貨 レート … 小計 N）は明細にも読めなかった行にも出さない' + tag,
    its(r).length === 1 && its(r)[0].price === 3000 && r.unread.length === 0, [its(r), r.unread]);
  r = p("最終仕向地 : SAMPLE CY G/W(KGS) : 1234.567 容積(M3): 12.345\nG/W : 1,234 KGS\n総重量 1,500 KGS 容積 12.5 M3", o);
  chk('重量・容積だけの行（単位つき）は明細にも読めなかった行にも出さない' + tag, its(r).length === 0 && r.unread.length === 0, [its(r), r.unread]);
  r = p("VOYAGE NO. : 123W 品名 : SAMPLE GOODS\n本船 : SAMPLE STAR VOY. 045E\n本船 : SAMPLE STAR VOY 123", o);
  chk('航海番号だけの行は明細にも読めなかった行にも出さない' + tag, its(r).length === 0 && r.unread.length === 0, [its(r), r.unread]);
});
r = p("サンプル保管料 総重量 1,500 KGS 3,000\nサンプル割増 重量 1,000KG以上 4,000\nVOYAGE CHARGE 5,000\nサンプル料 小計 6,000", { defaultCcy: 'JPY' });
chk('重量・航海番号の言葉があっても、ほかに数字が残る行は従来どおり読む（既定の通貨あり）', its(r).length === 4 && r.unread.length === 0, its(r));
r = p("サンプル割増 重量 1,500KG以上 USD 50\nサンプル料 VOY 123 ¥700");
chk('重量・航海番号があっても、通貨つきの金額がある行は従来どおり読む', its(r).length === 2 && its(r)[0].ccy === 'USD' && its(r)[0].price === 50 && its(r)[1].price === 700, its(r));
const one = r => its(r).map(i => [i.name, i.qty, i.unit, i.ccy, i.price, i.note].join('|')).join(' ## ');
r = p("40HQ JPY 41,000 41,000\n20‘ 20‘ JPY 31000\n20F 20F JPY 32000\n20‘ VAN JPY 33000");
chk('品名の列がサイズだけの表の行（サイズ ＋ 単位の列／同じ金額の列）は、サイズを品名にして読む',
  one(r) === "40HQ|1|40HQ|JPY|41000| ## 20’|1|20'|JPY|31000| ## 20F|1|20F|JPY|32000| ## 20’|1|VAN|JPY|33000|" && r.unread.length === 0, [one(r), r.unread]);
r = p("20' USD 150\n\n20‘ 20‘ 31000");
chk('サイズと金額 1 つだけの行・通貨の無い行は、従来どおり読めなかった行に出す', its(r).length === 0 && r.unread.length === 2, [one(r), r.unread]);
r = p("サンプル割増 (SAMPLE / for 20' only)\n20' 20' USD 150");
chk('サイズだけの行の直前に見出しの行があるときは、従来どおり見出しを品名にする', its(r).length === 1 && /^サンプル割増/.test(its(r)[0].name), one(r));
r = p("サンプル作業料 12.5 RT JPY 4,000 50,000 課 / 20FT：MIN/¥60,000 40FT：MIN/¥90,000");
chk('サイズごとに最低料金が 2 つある表の行は、どちらも元の書き方のまま備考に残す',
  one(r) === "サンプル作業料|12.5|RT|JPY|4000|課 / 20FT：MIN/¥60,000 40FT：MIN/¥90,000", one(r));
r = p("サンプル料 USD 30/R/T MIN USD 60 MIN USD 90\nサンプル保管 12.5 RT JPY 4,000 50,000 課 MIN/¥60,000");
chk('最低料金が 2 つある行は両方を備考に残し、1 つの行は従来どおり', /Min 60 USD \/ Min 90 USD/.test(its(r)[0].note) && its(r)[0].price === 30 && its(r)[1].note === '課 / Min ¥60,000', one(r));
process.exit(ok === C.length && ng === 0 ? 0 : 1);
