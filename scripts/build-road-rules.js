#!/usr/bin/env node
// 🚚 国内陸送の注意点：原稿 docs/国内陸送の注意点/rules.json → フォワーダー支援/data/road-rules.js（window.ROAD_RULES）
//   node scripts/build-road-rules.js             …作り直す
//   node scripts/build-road-rules.js --check     …原稿の形を確かめるだけ（誤りがあれば終了コード 1）
//   node scripts/build-road-rules.js --verify    …data/road-rules.js が原稿と同じか（CI 用）
//   node scripts/build-road-rules.js --stale [日数] …最後に確かめた日（checked）から日数（既定 180）が過ぎた項目を出す
//   node scripts/build-road-rules.js --amend     …e-Gov 法令 API で、法律ごとの最後の見直し（reviewed）より後の改正を探す（通信あり）
//   --stale／--amend は見直しが要るものがあれば終了コード 1（CI では警告だけにする）。--json で機械向けの出力。
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'docs', '国内陸送の注意点', 'rules.json');
const OUT = path.join(ROOT, 'フォワーダー支援', 'data', 'road-rules.js');
const LEVELS = ['must', 'caution', 'info'];
const CONFS = ['high', 'medium', 'low'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EGOV_PAGE = id => 'https://laws.e-gov.go.jp/law/' + id;
const EGOV_API = id => 'https://laws.e-gov.go.jp/api/2/law_revisions/' + id;

function load(file) {
  const errs = [];
  let j;
  try { j = JSON.parse(fs.readFileSync(file || SRC, 'utf8')); } catch (e) { return { errs: ['rules.json: JSON の誤り ' + e.message], j: null }; }
  const laws = j.laws || {};
  Object.entries(laws).forEach(([k, l]) => {
    if (!/^[a-z_]+$/.test(k)) errs.push('法律 ' + k + ': 名前（キー）は英小文字と _ だけ');
    if (!l.name) errs.push('法律 ' + k + ': name が空');
    if (!/^[0-9A-Z]{10,20}$/.test(l.lawId || '')) errs.push('法律 ' + k + ': lawId（e-Gov の法令 ID）が不正 ' + l.lawId);
    if (!DATE.test(l.reviewed || '')) errs.push('法律 ' + k + ': reviewed（最後に改正を確かめた日）は YYYY-MM-DD');
  });
  const ids = new Set();
  (j.items || []).forEach((x, i) => {
    const a = '項目' + (i + 1) + '「' + (x.title || x.id || '') + '」';
    if (!/^[a-z0-9-]+$/.test(x.id || '')) errs.push(a + ': id は英小文字・数字・-');
    if (ids.has(x.id)) errs.push(a + ': id が重なっています ' + x.id);
    ids.add(x.id);
    if (!LEVELS.includes(x.level)) errs.push(a + ': level が不正 ' + x.level);
    if (!CONFS.includes(x.confidence)) errs.push(a + ': confidence が不正 ' + x.confidence);
    if (!x.trig) errs.push(a + ': trig（当てはまる条件）が空');
    if (!x.title || !x.body || !x.law) errs.push(a + ': title／body／law が空');
    if (!DATE.test(x.checked || '')) errs.push(a + ': checked（最後に確かめた日）は YYYY-MM-DD');
    if (x.remark_en && !x.remark) errs.push(a + ': remark_en だけがあります');
    const src = x.src || [], links = x.links || [];
    if (!src.length && !links.length) errs.push(a + ': 出典（src か links）がありません');
    src.forEach(s => { if (!laws[s]) errs.push(a + ': 出典の法律が laws にありません ' + s); });
    links.forEach(l => { if (!/^https:\/\//.test(l.url || '') || !l.name) errs.push(a + ': links は {name, url(https)}'); });
  });
  return { errs, j };
}

function buildData(j) {
  return j.items.map(x => {
    const o = { id: x.id, law: x.law, level: x.level, trig: x.trig, confidence: x.confidence, checked: x.checked, title: x.title, body: x.body };
    if (x.remark) o.remark = x.remark;
    if (x.remark_en) o.remark_en = x.remark_en;
    o.src = (x.src || []).map(k => ({ name: j.laws[k].name + '（e-Gov 法令検索）', url: EGOV_PAGE(j.laws[k].lawId) }))
      .concat((x.links || []).map(l => ({ name: l.name, url: l.url })));
    return o;
  });
}
function render(j) {
  const reviewed = Object.values(j.laws).map(l => l.reviewed).sort()[0] || '';
  const meta = { laws: Object.fromEntries(Object.entries(j.laws).map(([k, l]) => [k, { name: l.name, url: EGOV_PAGE(l.lawId), reviewed: l.reviewed }])), reviewed };
  return '// 🚚 国内陸送の注意点のデータ。手で直さない：原稿 docs/国内陸送の注意点/rules.json を直して\n'
    + '//   node scripts/build-road-rules.js で作り直す（書き方は docs/国内陸送の注意点/README.md）。\n'
    + 'window.ROAD_RULES = ' + JSON.stringify(buildData(j), null, 1) + ';\n'
    + 'window.ROAD_RULES_META = ' + JSON.stringify(meta) + ';\n';
}

// 最後に確かめた日から days 日を過ぎた項目
function staleItems(j, days, today) {
  const t = Date.parse(today || new Date().toISOString().slice(0, 10));
  return j.items.filter(x => (t - Date.parse(x.checked)) / 864e5 > days)
    .map(x => ({ id: x.id, title: x.title, checked: x.checked, days: Math.floor((t - Date.parse(x.checked)) / 864e5) }));
}

// e-Gov 法令 API の応答から改正の日付を集める（形が変わっても拾えるよう、名前に amendment_ と date を含む項目を探す）
function amendDates(resp) {
  const out = [];
  const walk = (v) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== 'object') return;
    const prom = v.amendment_promulgate_date, enf = v.amendment_enforcement_date;
    if (DATE.test(prom || '') || DATE.test(enf || '')) {
      out.push({ promulgate: DATE.test(prom || '') ? prom : '', enforce: DATE.test(enf || '') ? enf : '', title: v.amendment_law_title || v.amendment_law_num || '' });
    }
    Object.values(v).forEach(walk);
  };
  walk(resp);
  return out;
}
// reviewed より後に公布・施行された（施行が未来の分も含む）改正
function newAmendments(list, reviewed) {
  const seen = new Set();
  return list.filter(a => (a.promulgate && a.promulgate > reviewed) || (a.enforce && a.enforce > reviewed))
    .filter(a => { const k = a.promulgate + '|' + a.enforce + '|' + a.title; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => (b.enforce || b.promulgate).localeCompare(a.enforce || a.promulgate));
}

async function checkAmend(j, fetchFn) {
  const res = [];
  for (const [k, l] of Object.entries(j.laws)) {
    try {
      const r = await fetchFn(EGOV_API(l.lawId), { headers: { Accept: 'application/json' } });
      if (!r.ok) { res.push({ key: k, name: l.name, error: 'HTTP ' + r.status }); continue; }
      const list = amendDates(await r.json());
      if (!list.length) { res.push({ key: k, name: l.name, error: '改正の日付を読み取れませんでした（API の形が変わった可能性）' }); continue; }
      const items = j.items.filter(x => (x.src || []).includes(k)).map(x => x.id);
      res.push({ key: k, name: l.name, reviewed: l.reviewed, page: EGOV_PAGE(l.lawId), news: newAmendments(list, l.reviewed), items });
    } catch (e) { res.push({ key: k, name: l.name, error: String(e && e.message || e) }); }
  }
  return res;
}

module.exports = { load, render, buildData, staleItems, amendDates, newAmendments, checkAmend, SRC, OUT };

if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    const json = args.includes('--json');
    const { errs, j } = load();
    if (errs.length) { console.error('原稿に誤りがあります：\n  ' + errs.join('\n  ')); process.exit(1); }
    if (args.includes('--check')) { console.log('✓ 原稿の形は正しいです（法律 ' + Object.keys(j.laws).length + '・項目 ' + j.items.length + '）'); return; }
    if (args.includes('--verify')) {
      const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
      if (cur !== render(j)) { console.error('✗ フォワーダー支援/data/road-rules.js が原稿と違います。node scripts/build-road-rules.js で作り直してください'); process.exit(1); }
      console.log('✓ data/road-rules.js は原稿と同じです'); return;
    }
    if (args.includes('--stale')) {
      const n = parseInt(args[args.indexOf('--stale') + 1], 10);
      const days = isFinite(n) ? n : 180;
      const s = staleItems(j, days);
      if (json) console.log(JSON.stringify(s, null, 1));
      else if (!s.length) console.log('✓ ' + days + ' 日以内にすべての項目を確かめています');
      else console.log('⏳ 最後に確かめてから ' + days + ' 日を過ぎた項目 ' + s.length + ' 件：\n' + s.map(x => '  - ' + x.id + '「' + x.title + '」（' + x.checked + '・' + x.days + ' 日前）').join('\n'));
      process.exit(s.length ? 1 : 0);
    }
    if (args.includes('--amend')) {
      const r = await checkAmend(j, fetch);
      const hits = r.filter(x => x.news && x.news.length), bad = r.filter(x => x.error);
      if (json) console.log(JSON.stringify(r, null, 1));
      else {
        r.forEach(x => {
          if (x.error) console.log('⚠ ' + x.name + '：確かめられませんでした（' + x.error + '）');
          else if (!x.news.length) console.log('✓ ' + x.name + '：' + x.reviewed + ' より後の改正なし');
          else console.log('🔄 ' + x.name + '：' + x.reviewed + ' より後の改正 ' + x.news.length + ' 件（' + x.page + '）\n'
            + x.news.slice(0, 5).map(a => '    - ' + (a.title || '（題名なし）') + '（公布 ' + (a.promulgate || '-') + '・施行 ' + (a.enforce || '-') + '）').join('\n')
            + '\n    関係する項目：' + x.items.join(', '));
        });
      }
      process.exit(hits.length || bad.length ? 1 : 0);
    }
    fs.writeFileSync(OUT, render(j));
    console.log('✓ ' + path.relative(ROOT, OUT) + ' を作り直しました（項目 ' + j.items.length + '）');
  })();
}
