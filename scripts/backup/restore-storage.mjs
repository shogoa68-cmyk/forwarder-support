#!/usr/bin/env node
// バックアップのファイル（Storage）を、Supabase のプロジェクトへ戻す。
//
//   node scripts/backup/restore-storage.mjs [--dry-run] <展開したフォルダ1> <展開したフォルダ2> ...
//
//   ・フォルダは「全部取り直した回（…-full）」を先頭に、そのあとの差分（…-inc）を古い順に並べる。
//     各フォルダは age で開けて tar で展開したもの（中に backup/manifest.json がある）。
//   ・戻すのは、最後に並べたバックアップの時点で存在したファイルだけ（途中で消えたファイルは戻さない）。
//   ・戻し先は環境変数 TARGET_SUPABASE_URL ／ TARGET_SERVICE_ROLE_KEY（練習用のプロジェクトを推奨）。
//   ・保存領域（バケット）は先に docs/sql の各 SQL を流して作っておく。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const argv = process.argv.slice(2);
const DRY = argv.includes('--dry-run');
const dirs = argv.filter((a) => a !== '--dry-run');
if (!dirs.length) { console.error('展開したバックアップのフォルダを、古い順に指定してください'); process.exit(1); }
const URL_ = (process.env.TARGET_SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = process.env.TARGET_SERVICE_ROLE_KEY || '';
if (!DRY && !(URL_ && KEY)) { console.error('TARGET_SUPABASE_URL と TARGET_SERVICE_ROLE_KEY を設定してください'); process.exit(1); }

const chain = [];
for (const d of dirs) {
  const base = fs.existsSync(path.join(d, 'backup', 'manifest.json')) ? path.join(d, 'backup') : d;
  const m = JSON.parse(await fsp.readFile(path.join(base, 'manifest.json'), 'utf8'));
  chain.push({ base, m });
}
if (chain[0].m.kind !== 'full') { console.error('先頭は「全部取り直した回（-full）」にしてください'); process.exit(1); }
for (let i = 1; i < chain.length; i++) {
  if (chain[i].m.kind === 'full') { console.error('全部取り直した回は先頭だけにしてください（それより前は不要です）'); process.exit(1); }
  if (chain[i].m.base && chain[i].m.base !== chain[0].m.name) { console.error(`${chain[i].m.name} は別の回（${chain[i].m.base}）につながる差分です`); process.exit(1); }
  if (chain[i].m.createdAt < chain[i - 1].m.createdAt) { console.error('古い順に並べてください'); process.exit(1); }
}
// 各ファイルの実体は、それを最後に含んでいた回から取る
const src = new Map();
for (const { base, m } of chain) for (const o of m.storage) if (o.inArchive) src.set(o.path, path.join(base, 'storage', o.path));
const last = chain.at(-1).m;
let ok = 0, miss = 0, bytes = 0;
for (const o of last.storage) {
  const f = src.get(o.path);
  if (!f || !fs.existsSync(f)) { miss++; console.log('  ✗ 実体が見つかりません：' + o.bucket + '/' + o.name); continue; }
  if (DRY) { ok++; bytes += Number(o.size || 0); continue; }
  const url = `${URL_}/storage/v1/object/${encodeURIComponent(o.bucket)}/${String(o.name).split('/').map(encodeURIComponent).join('/')}`;
  const r = await fetch(url, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'x-upsert': 'true', 'Content-Type': o.mime || 'application/octet-stream' }, body: await fsp.readFile(f) });
  if (!r.ok) { miss++; console.log(`  ✗ 戻せませんでした（${r.status}）：${o.bucket}/${o.name}`); continue; }
  ok++; bytes += Number(o.size || 0);
}
console.log(`${DRY ? '（試しに数えただけ）' : ''}戻したファイル ${ok} 個・${(bytes / 1048576).toFixed(1)} MB／戻せなかったもの ${miss} 個（${last.createdAt} の時点）`);
process.exit(miss ? 1 : 0);
