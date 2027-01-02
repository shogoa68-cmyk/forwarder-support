// 意地悪テスト：名前の「読み」をそろえるところ（stats.js の _normalize＝statsNormalizeKey）
//   node scripts/design-tests/name-key-abuse-test.js   （ブラウザ不要）
// 表記ゆれチェック（マスター管理）は、この読みが同じ表記を「同じ名前」として、代表があれば自動で別名に登録する。
// 全角・半角・空白・中黒・ハイフンの違いは同じ読みにまとめたいが、
// 「ビール」と「ビル」（長音）、「1.5t」と「15t」（小数点）、「1/2」と「12」のような、別のものを同じ読みにしてはいけない。
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../../フォワーダー支援/js/stats.js'), 'utf8');
const i = src.indexOf('  const _JP_FORMS'), j = src.indexOf('  function _groupSimilar');
if (i < 0 || j < 0) { console.log('FAIL stats.js の _normalize が見つかりません'); process.exit(1); }
const _normalize = new Function(src.slice(i, j) + '\nreturn _normalize;')();
const engine = require(path.join(__dirname, '../../フォワーダー支援/js/drift-engine.js'));
let n = 0, fail = 0;
const same = (f, a, b) => { n++; const ka = _normalize(a, f), kb = _normalize(b, f); const p = ka === kb; if (!p) fail++; console.log((p ? 'PASS ' : 'FAIL ') + '同じ読み ' + f + ' ' + JSON.stringify(a) + ' ＝ ' + JSON.stringify(b) + (p ? '' : '（' + JSON.stringify(ka) + ' / ' + JSON.stringify(kb) + '）')); };
const diff = (f, a, b) => { n++; const ka = _normalize(a, f), kb = _normalize(b, f); const p = ka !== kb; if (!p) fail++; console.log((p ? 'PASS ' : 'FAIL ') + '別の読み ' + f + ' ' + JSON.stringify(a) + ' ≠ ' + JSON.stringify(b) + (p ? '' : '（どちらも ' + JSON.stringify(ka) + '）')); };

// これまでどおり同じ読みにまとめるもの
same('sv', 'Maersk Line', 'MAERSK LINE'); same('sv', 'Maersk Line', 'ＭＡＥＲＳＫ　ＬＩＮＥ'); same('sv', 'ABC運輸', 'ＡＢＣ運輸');
same('sv', 'ヤマト運輸', 'ﾔﾏﾄ運輸'); same('sv', 'ヤマト運輸', 'ヤマト・運輸'); same('sv', 'ヤマト運輸', 'ヤマト-運輸'); same('sv', 'ヤマト運輸', 'ヤマト 運輸');
same('sv', 'CMA CGM', 'CMA-CGM'); same('sv', 'CMA CGM', 'C.M.A. CGM'); same('nm', 'THC', 'T.H.C.'); same('nm', 'B/L FEE', 'BL FEE');
same('customer', '株式会社テスト', 'テスト株式会社'); same('customer', '株式会社テスト', '㈱テスト'); same('customer', '株式会社テスト', '（株）テスト');
same('nm', 'コーヒー', 'ｺｰﾋｰ'); same('nm', 'シール料', 'シール 料'); same('un', "20'GP", '20GP'); same('un', '40HQ', '40 HQ');
same('nm', 'SEAL 1,000', 'SEAL 1000'); same('nm', '*THC', 'THC'); same('nm', 'ヤマト運輸', 'やまと運輸');
// 別のものを同じ読みにしない
diff('nm', 'ビール', 'ビル'); diff('nm', 'シール', 'シル'); diff('nm', 'ボール箱', 'ボル箱'); diff('customer', 'コード商事', 'コド商事');
diff('nm', 'トラック1.5t', 'トラック15t'); diff('nm', '1.5t車', '15t車'); diff('nm', '10.5kg', '105kg'); diff('un', 'M3 0.5', 'M3 05');
diff('nm', '1/2パレット', '12パレット'); diff('nm', '20-40 保管料', '2040 保管料'); diff('nm', 'ROOM 1-2', 'ROOM 12');
diff('nm', '保管料 1.5倍', '保管料 15倍');

// 表記ゆれチェックの自動対応：代表「ビル」「トラック15t」があっても「ビール」「トラック1.5t」を別名にしない
const groupsOf = (field, names) => { const m = new Map(); names.forEach(([v, c]) => { const k = _normalize(v, field); if (!m.has(k)) m.set(k, { variants: [] }); m.get(k).variants.push({ value: v, count: c }); }); return [...m.values()]; };
const r = engine.analyze({ field: 'nm', normalize: v => _normalize(v, 'nm'), groups: groupsOf('nm', [['ビル', 3], ['ビール', 2], ['トラック15t', 4], ['トラック1.5t', 1], ['ＴＨＣ', 1], ['THC', 5]]), masters: ['ビル', 'トラック15t', 'THC'], aliasMap: {} });
n++; const autos = r.auto.map(a => a.alias + '→' + a.canonical).sort().join(', ');
const okAuto = autos === 'ＴＨＣ→THC'; if (!okAuto) fail++;
console.log((okAuto ? 'PASS ' : 'FAIL ') + '自動で別名にするのは「ＴＨＣ→THC」だけ（実際：' + autos + '）');

console.log('\n' + (n - fail) + '/' + n + ' PASS');
process.exit(fail ? 1 : 0);
