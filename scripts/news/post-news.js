#!/usr/bin/env node
/**
 * post-news.js — 業界紙の記事の分析結果（JSON）を Supabase の保存先へ送る（毎朝の自動取り込み用・/ingest-news から使う）
 *
 *   node scripts/news/post-news.js known [--since 2026-11-01] [--source cp]   … 取り込み済みの PDF の id と、まとめ済みの日付を表示（JSON）
 *     --source cp はサイバーポートの最新情報（/ingest-cp）。既定は jmd（業界紙）
 *   node scripts/news/post-news.js check 分析結果.json            … 形だけ確かめる（送らない）
 *   node scripts/news/post-news.js post  分析結果.json            … 確かめてから送る（誤りが 1 件でもあれば送らない）
 *
 * 分析結果.json の形：{ "source": "jmd", "articles": [ {file_id, pub_date, title, summary, points[], sales_angle, importance,
 *   topics[], companies[], ports[], routes[], regions[], body, url, drive_url, edition, section} ], "digests": [ {pub_date, headline, bullets[]} ] }
 *   テーマ（topics）は フォワーダー支援/js/industry-news-schema.js の一覧から選ぶ。
 *
 * 合言葉：環境変数 NEWS_INGEST_TOKEN（docs/sql/industry-news.sql で決めた値）。無いときは、クラウド環境の「ネットワークの秘密」が
 *   ヘッダー x-news-token を通信の途中で付ける前提で、合言葉なしで送る（作業する側に値を見せない、おすすめの置き方）。
 * SUPABASE_URL／SUPABASE_ANON_KEY は、無ければ cloud-config.js の公開値を使う。
 * ※ 記事の中身は業界紙の有料記事。この JSON はリポジトリに置かない（作業用の一時フォルダに置いて、送ったら消す）。
 */
'use strict';
// Node の fetch は、何も指定しないと環境変数 HTTPS_PROXY（作業環境の通信の通り道）を使わずに直接つなぐ。
// クラウド環境の「ネットワークの秘密」（ヘッダー x-news-token）はその通り道で付くので、通らないと合言葉が届かない。
// プロキシがある環境では、NODE_USE_ENV_PROXY=1 を付けて自分をもう一度起動する（Node 22.21 以降の機能）。
if ((process.env.HTTPS_PROXY || process.env.https_proxy) && process.env.NODE_USE_ENV_PROXY !== '1' && require.main === module) {
  const r = require('child_process').spawnSync(process.execPath, ['--no-warnings', ...process.argv.slice(1)], { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } });
  process.exit(r.status == null ? 1 : r.status);
}
const fs = require('fs');
const path = require('path');
const S = require(path.join(__dirname, '..', '..', 'フォワーダー支援', 'js', 'industry-news-schema.js'));

function arg(name, dflt) { const i = process.argv.indexOf(name); if (i < 0) return dflt; const v = process.argv[i + 1]; return v && !v.startsWith('--') ? v : true; }

function conn() {
  let cfgUrl = '', cfgKey = '';
  try {
    const cfg = fs.readFileSync(path.join(__dirname, '..', '..', 'フォワーダー支援', 'js', 'quote', 'cloud-config.js'), 'utf8');
    cfgUrl = ((cfg.match(/url:\s*'([^']+)'/) || [])[1]) || '';
    cfgKey = ((cfg.match(/publishableKey:\s*'([^']+)'/) || [])[1]) || '';
  } catch (e) { /* 無ければ環境変数だけ */ }
  return { url: (process.env.SUPABASE_URL || cfgUrl).replace(/\/+$/, ''), key: process.env.SUPABASE_ANON_KEY || cfgKey, token: process.env.NEWS_INGEST_TOKEN || '' };
}
const TOKEN_HELP = '合言葉が違うか、届いていません。docs/sql/industry-news.sql の合言葉を、ネットワークの秘密（ヘッダー x-news-token）か環境変数 NEWS_INGEST_TOKEN に登録してください（docs/業界ニュース分析-セットアップ.md）。';
async function rpc(c, fn, body) {
  const res = await fetch(c.url + '/rest/v1/rpc/' + fn, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: c.key, Authorization: 'Bearer ' + c.key },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + text.slice(0, 300));
  try { return JSON.parse(text); } catch (e) { throw new Error('応答を読めませんでした：' + text.slice(0, 200)); }
}

function loadAndCheck(file) {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { errors: ['JSON を読めませんでした：' + e.message] }; }
  const errors = [], articles = [], digests = [];
  (Array.isArray(raw.articles) ? raw.articles : []).forEach((a, i) => {
    const r = S.normalizeArticle(a);
    r.errors.forEach(e => errors.push('記事 ' + (i + 1) + '（' + (r.article.title || r.article.file_id || '?') + '）：' + e));
    articles.push(r.article);
  });
  (Array.isArray(raw.digests) ? raw.digests : []).forEach((d, i) => {
    const r = S.normalizeDigest(d);
    r.errors.forEach(e => errors.push('まとめ ' + (i + 1) + '：' + e));
    digests.push(r.digest);
  });
  const ids = new Set();
  articles.forEach(a => { if (ids.has(a.file_id)) errors.push('同じ file_id が 2 回あります：' + a.file_id); ids.add(a.file_id); });
  if (!articles.length && !digests.length) errors.push('articles も digests も空です');
  return { errors, articles, digests, source: String(raw.source || 'jmd').slice(0, 20) };
}

async function main() {
  const cmd = process.argv[2];
  const c = conn();
  if (cmd === 'check' || cmd === 'post') {
    const file = process.argv[3];
    if (!file) { console.error('使い方：post-news.js ' + cmd + ' 分析結果.json'); process.exitCode = 2; return; }
    const r = loadAndCheck(file);
    if (r.errors.length) { console.error('✗ 形の誤り ' + r.errors.length + ' 件（送っていません）：\n- ' + r.errors.join('\n- ')); process.exitCode = 1; return; }
    console.log('✓ 形は OK：記事 ' + r.articles.length + ' 件・まとめ ' + r.digests.length + ' 件');
    if (cmd === 'check') return;
    if (!c.url || !c.key) { console.error('Supabase の接続先が分かりません（cloud-config.js か SUPABASE_URL）。'); process.exitCode = 1; return; }
    let na = 0, nd = 0, ns = 0;
    for (let i = 0; i < Math.max(r.articles.length, 1); i += 50) {
      const part = r.articles.slice(i, i + 50);
      const res = await rpc(c, 'news_ingest', { p_token: c.token || null, p_articles: part, p_digests: i === 0 ? r.digests : [], p_source: r.source });
      if (!res || res.ok !== true) throw new Error(res && res.error === 'token' ? TOKEN_HELP : '取り込みを断られました：' + JSON.stringify(res));
      na += res.articles || 0; nd += res.digests || 0; ns += res.skipped || 0;
    }
    console.log('✓ 送りました：記事 ' + na + ' 件・まとめ ' + nd + ' 件' + (ns ? '（飛ばした ' + ns + ' 件）' : ''));
    return;
  }
  if (cmd === 'known') {
    if (!c.url || !c.key) { console.error('Supabase の接続先が分かりません（cloud-config.js か SUPABASE_URL）。'); process.exitCode = 1; return; }
    const since = typeof arg('--since', '') === 'string' ? arg('--since', '') : '';
    const src = typeof arg('--source', '') === 'string' && arg('--source', '') ? String(arg('--source', '')).slice(0, 20) : 'jmd';
    const res = await rpc(c, 'news_known', { p_token: c.token || null, p_since: since || null, p_source: src });
    if (!res || res.ok !== true) throw new Error(res && res.error === 'token' ? TOKEN_HELP : '取得を断られました：' + JSON.stringify(res));
    console.log(JSON.stringify({ files: res.files || [], digests: res.digests || [] }));
    return;
  }
  console.log('使い方：post-news.js known [--since YYYY-MM-DD] ／ check 分析結果.json ／ post 分析結果.json');
}
if (require.main === module) main().catch(e => { console.error('✗ ' + (e && e.message ? e.message : e)); process.exitCode = 1; });
module.exports = { loadAndCheck };
