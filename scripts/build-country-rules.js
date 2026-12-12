#!/usr/bin/env node
// 国別の注意点：原稿 docs/国別の注意点/*.json（地域ごと）→ フォワーダー支援/data/country-rules.js（window.COUNTRY_RULES）
//   node scripts/build-country-rules.js          …作り直す
//   node scripts/build-country-rules.js --check  …原稿の形を確かめるだけ（誤りがあれば終了コード 1）
//   node scripts/build-country-rules.js --verify …data/country-rules.js が原稿と同じか（CI 用）
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'docs', '国別の注意点');
const OUT = path.join(ROOT, 'フォワーダー支援', 'data', 'country-rules.js');
const CATS = ['filing', 'docs', 'import', 'packing', 'port', 'export', 'sanction', 'other'];
const LEVELS = ['must', 'caution', 'info'];
const DIRS = ['to', 'from', 'both'];
const MODES = ['sea', 'air'];
const CONFS = ['high', 'medium', 'low'];

function load() {
  const files = fs.readdirSync(SRC).filter(f => f.endsWith('.json')).sort();
  const errs = [];
  const all = new Map();
  let checked = '';
  files.forEach(f => {
    let j;
    try { j = JSON.parse(fs.readFileSync(path.join(SRC, f), 'utf8')); } catch (e) { errs.push(f + ': JSON の誤り ' + e.message); return; }
    if (j.checked && j.checked > checked) checked = j.checked;
    (j.countries || []).forEach((c, ci) => {
      const at = f + ' #' + ci + ' ' + (c.cc || '?');
      if (!/^[A-Z]{2}$/.test(c.cc || '')) errs.push(at + ': cc は大文字 2 文字');
      if (all.has(c.cc)) errs.push(at + ': 国が重なっています（' + all.get(c.cc).file + '）');
      if (!c.summary) errs.push(at + ': summary が空');
      if (!Array.isArray(c.items) || !c.items.length) errs.push(at + ': items が空');
      (c.items || []).forEach((x, i) => {
        const a = at + ' 項目' + (i + 1) + '「' + (x.title || '') + '」';
        if (!CATS.includes(x.cat)) errs.push(a + ': cat が不正 ' + x.cat);
        if (!LEVELS.includes(x.level)) errs.push(a + ': level が不正 ' + x.level);
        if (!DIRS.includes(x.dir)) errs.push(a + ': dir が不正 ' + x.dir);
        if (!Array.isArray(x.mode) || !x.mode.length || x.mode.some(m => !MODES.includes(m))) errs.push(a + ': mode が不正');
        if (!CONFS.includes(x.confidence)) errs.push(a + ': confidence が不正');
        if (!x.title || !x.body) errs.push(a + ': title／body が空');
        if (!Array.isArray(x.src) || !x.src.length) errs.push(a + ': 出典（src）がありません');
        (x.src || []).forEach(s => { if (!/^https?:\/\//.test(s.u || '')) errs.push(a + ': 出典の URL が不正 ' + s.u); });
      });
      all.set(c.cc, { file: f, c });
    });
  });
  const countries = [...all.values()].map(v => {
    const c = v.c;
    return {
      cc: c.cc, summary: c.summary,
      items: c.items.map(x => {
        const o = { cat: x.cat, title: x.title, body: x.body, level: x.level, dir: x.dir, mode: x.mode, confidence: x.confidence, src: x.src.map(s => ({ t: s.t || '', u: s.u })) };
        ['deadline', 'who', 'remark', 'remark_en'].forEach(k => { if (x[k]) o[k] = x[k]; });
        return o;
      }),
    };
  }).sort((a, b) => a.cc.localeCompare(b.cc));
  return { errs, data: { checked, countries } };
}

function emit(data) {
  return '// 自動生成：node scripts/build-country-rules.js（原稿は docs/国別の注意点/*.json）。手で直さない。\n'
    + 'window.COUNTRY_RULES = ' + JSON.stringify(data, null, 1) + ';\n';
}

const { errs, data } = load();
const arg = process.argv[2] || '';
if (errs.length) { console.error('原稿の誤り ' + errs.length + ' 件\n' + errs.join('\n')); process.exit(1); }
if (arg === '--check') { console.log('OK：' + data.countries.length + ' か国・' + data.countries.reduce((n, c) => n + c.items.length, 0) + ' 項目'); process.exit(0); }
const out = emit(data);
if (arg === '--verify') {
  const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (cur !== out) { console.error('data/country-rules.js が原稿と違います。node scripts/build-country-rules.js を実行してください'); process.exit(1); }
  console.log('OK'); process.exit(0);
}
fs.writeFileSync(OUT, out);
console.log('書き出し：' + path.relative(ROOT, OUT) + '（' + data.countries.length + ' か国・' + data.countries.reduce((n, c) => n + c.items.length, 0) + ' 項目）');
