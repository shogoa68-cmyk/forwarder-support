#!/usr/bin/env node
// ============================================================
// サイバーポートの帳票の「すべての項目」の一覧を、公式の API の説明書（Swagger）から作る
//
//   node scripts/build-cp-fields.js <All.json のファイル>
//     All.json は https://swagger.cyber-port.net/openapi/All.json（2026-12 時点・約 30MB・先頭に BOM あり）
//
//   作るもの（手で直さないこと・説明書が変わったらこれを流し直す）：
//     フォワーダー支援/data/cp-fields.js          画面用（window.CP_FIELDS）
//     supabase/functions/cp-proxy/cp-fields.ts      cp-proxy の検査用（書いてよい項目・形・長さ・選択肢）
//
//   対象の帳票：船積依頼書 UL040（ShippingInstructions）／輸入指図書 UL270（ImportInstructions）
//   書き込み（Update・PATCH）の本文の形から、値を入れられる「葉」の項目だけを拾う。
//   配列は path に [] を付ける（例 notifyParties[].companyName）。画面と保存では [0] [1] … の番号にする。
// ============================================================
'use strict';
const fs = require('fs'), path = require('path');

const src = process.argv[2];
if (!src) { console.error('使い方: node scripts/build-cp-fields.js <All.json>'); process.exit(1); }
const sw = JSON.parse(fs.readFileSync(src, 'utf8').replace(/^\uFEFF/, ''));
const root = path.resolve(__dirname, '..');

const REPORTS = [
  { type: 'si', seg: 'ShippingInstructions', key: 'shippingInstruction', code: 'UL040', name: '船積依頼書' },
  { type: 'ii', seg: 'ImportInstructions', key: 'importInstruction', code: 'UL270', name: '輸入指図書' },
];

// 説明書の説明が「港」「重量」のように同じ言葉ばかりのまとまりは、名前（キー）から日本語を決める
const KEY_JP = {
  portOfLoading: '積港', portOfDischarge: '揚港', portOfTranshipment: '積替港',
  preCarriageVessels: 'プレキャリッジ本船', transhipVessels: '積替の本船',
  placeOfReceipt: '荷受地', placeOfDelivery: '荷渡地', finalDestination: '最終仕向地',
  totalQuantity: '合計の数量', totalAmount: '合計の金額', totalNetWeight: '合計の正味重量', totalGrossWeight: '合計の総重量',
  totalVolume: '合計の容積', totalPackage: '合計の梱包', unitQuantity: '数量', unitPrice: '単価', totalPrice: '金額',
  package: '梱包', outerPackage: '外装', innerPackage: '内装', netWeight: '正味重量', grossWeight: '総重量', volume: '容積',
  cargoWeight: '貨物の重量', maxLoadCapacity: '最大積載量', cubicCapacity: '内容積', tareWeight: '自重',
  temperature: '設定温度', minimumAcceptableTemperature: '許容温度（下限）', maximumAcceptableTemperature: '許容温度（上限）',
  verifiedGrossMass: 'VGM 重量', flashPoint: '引火点', totalGrossMass: '総質量', totalNetMass: '正味質量', totalMassVolume: '容積',
  transportUnitMass: '輸送ユニットの質量', prepaidTotalFee: '前払いの合計', collectTotalFee: '着払いの合計',
  address: '住所', contactTo: '連絡先', personInCharge: '担当者', personInChargeName: '担当者', responsiblePerson: '責任者',
  phoneContactTo: '電話の連絡先', pickupPlace: '搬出場所', deliveryPlace: '搬入場所', vanningPlace: 'バンニング場所', viaPlaces: '経由場所',
  container: 'コンテナ', overSize: 'はみ出し（OOG）', ventilation: '換気', storageLocation: '蔵置', countryOfOrigin: '原産国',
  quantity: '数量', isolationClassification: '隔離', subsidiaryHazardClass: '副次危険性',
  containerWithSpecificationStatusReeferAndVgmsAll: 'コンテナ（詳細・VGM）', containerWithSpecificationStatusReeferAndVgms: 'コンテナ',
  containerWithAllDetailsAll: 'コンテナ（詳細・貨物）', containerWithAllDetails: 'コンテナ', containerRequestsAll: 'コンテナの要求（本数）', containerRequests: '要求',
  goodsProfile: '', goodsProfiles: 'コンテナの中の商品', dangerousGoodsProfile: '', notes: '備考', notifyParties: '着荷通知先',
};
// 葉の説明の言い換え（長い・分かりにくい言い方）
const LEAF_FIX = [
  [/^国を一意に識別するコード.*/, '国コード'], [/^通貨を一意に識別するコード.*/, '通貨'], [/^米国における運送会社識別コード.*/, 'SCAC コード'],
  [/^港コード（国連LOCODE）/, '港コード（UN/LOCODE）'], [/^施設コード.*/, '岸壁コード'], [/^施設の名称.*/, '岸壁名'],
];
const DROP_PREFIX = /^(荷送人|荷受人|船社|海貨業者|通関業者|書類発行者|危険物荷送人|危険物荷受人|緊急連絡先|ターミナルオペレーター|輸入代理店|NVOCC|着荷通知先)の/;

function deref(x) {
  while (x && x.$ref) x = x.$ref.split('/').slice(1).reduce((a, k) => a[k], sw);
  return x || {};
}
function cleanDesc(s) {
  let t = String(s || '').replace(/\u200b/g, '').replace(/\r?\n[\s\S]*$/, '').split(/。| - /)[0].trim();
  t = t.replace(/（null可）/g, '').replace(DROP_PREFIX, '');
  for (const [re, to] of LEAF_FIX) t = t.replace(re, to);
  return t.length > 40 ? t.slice(0, 39) + '…' : t;
}
function groupName(key, desc) {
  const k = key.replace(/\[\]$/, '');
  if (Object.prototype.hasOwnProperty.call(KEY_JP, k)) return KEY_JP[k];
  return cleanDesc(desc) || k;
}

function build(rep) {
  const op = sw.paths['/API/v2/Reports/' + rep.seg + '/Update/{reportId}'].patch;
  const body = deref(Object.values(op.requestBody.content)[0].schema);
  const top = deref(body.properties[rep.key]);
  const fields = [], groups = [];
  function walk(sc, prefix, chain, depth) {
    sc = deref(sc);
    if (depth > 16) return;
    if (sc.allOf) { sc.allOf.forEach((a) => walk(a, prefix, chain, depth + 1)); return; }
    for (const [k, v] of Object.entries(sc.properties || {})) {
      const d = deref(v), isArr = d.type === 'array', it = isArr ? deref(d.items) : null;
      const p = (prefix ? prefix + '.' : '') + k + (isArr && it && (it.properties || it.allOf) ? '[]' : '');
      const desc = v.description || d.description || d.title || '';
      if (d.properties || d.allOf || (it && (it.properties || it.allOf))) {
        const g = groupName(k, desc);
        if (!prefix) groups.push([k, g]);
        walk(isArr ? it : d, p, g ? chain.concat([g]) : chain, depth + 1);
        continue;
      }
      let t = d.type || 'string';
      if (isArr) t = 'list';                                  // 文字の並び（シール番号など）
      else if (d.format === 'date-time') t = 'datetime';
      else if (d.format === 'date') t = 'date';
      const enm = (d.enum || []).filter((x) => x != null);
      const num = /^Number\((\d+),(\d+)\)$/.exec(d.format || '');
      fields.push({
        p, l: cleanDesc(desc) || k, s: chain.slice(1).join(' › '), g: p.split(/[.[]/)[0], t,
        m: d.maxLength || (isArr && it && it.maxLength) || 0, n: isArr ? (d.maxItems || 0) : 0,
        e: enm.length ? enm : undefined, dp: num ? +num[2] : undefined,
      });
    }
  }
  walk(top, '', [rep.name], 0);
  return { code: rep.code, name: rep.name, key: rep.key, seg: rep.seg, groups, fields };
}

const out = {}, info = sw.info || {};
for (const r of REPORTS) out[r.type] = build(r);
const ver = String(info.version || '') + ' / ' + new Date().toISOString().slice(0, 10);

// ---------- 画面用 ----------
const rows = (f) => [f.p, f.l, f.s, f.t, f.m || 0].concat(f.e || f.dp != null || f.n ? [f.e || 0] : []).concat(f.dp != null || f.n ? [f.dp == null ? -1 : f.dp] : []).concat(f.n ? [f.n] : []);
let js = '// ※ 自動で作ったファイル（scripts/build-cp-fields.js）。手で直さないこと。\n' +
  '// サイバーポートの帳票の「すべての項目」（公式の API の説明書 ' + ver + ' から）。\n' +
  '// 1 行＝[path, 項目名, まとまり, 形(string|number|integer|boolean|datetime|date|list), 最大の長さ, 選択肢, 小数の桁, 並びの最大数]\n' +
  'window.CP_FIELDS = {\n  version: ' + JSON.stringify(ver) + ',\n';
for (const [t, r] of Object.entries(out)) {
  js += '  ' + t + ': {\n    code: ' + JSON.stringify(r.code) + ', name: ' + JSON.stringify(r.name) + ', key: ' + JSON.stringify(r.key) + ',\n' +
    '    groups: ' + JSON.stringify(r.groups) + ',\n    fields: [\n' + r.fields.map((f) => '      ' + JSON.stringify(rows(f))).join(',\n') + '\n    ]\n  },\n';
}
js += '};\n';
fs.writeFileSync(path.join(root, 'フォワーダー支援/data/cp-fields.js'), js);

// ---------- cp-proxy 用（書いてよい項目と形だけ） ----------
let ts = '// ※ 自動で作ったファイル（scripts/build-cp-fields.js）。手で直さないこと。\n' +
  '// サイバーポートの帳票（船積依頼書 UL040・輸入指図書 UL270）に、画面から書いてよい項目と形（説明書 ' + ver + '）。\n' +
  '// [形, 最大の長さ, 選択肢, 小数の桁, 項目名]\n' +
  'export type CpFieldDef = [string, number, string[] | 0, number, string];\n' +
  'export const CP_FIELDS: Record<string, Record<string, CpFieldDef>> = {\n';
for (const [t, r] of Object.entries(out)) {
  ts += '  ' + t + ': {\n' + r.fields.map((f) => '    ' + JSON.stringify(f.p) + ': ' + JSON.stringify([f.t, f.m || 0, f.e || 0, f.dp == null ? -1 : f.dp, (f.s ? f.s + ' › ' : '') + f.l])).join(',\n') + ',\n  },\n';
}
ts += '};\n';
fs.writeFileSync(path.join(root, 'supabase/functions/cp-proxy/cp-fields.ts'), ts);

for (const [t, r] of Object.entries(out)) console.log(t, r.code, r.name, '項目', r.fields.length, 'まとまり', r.groups.length);
