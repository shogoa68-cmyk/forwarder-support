// 🧹 古いファイルのお掃除係（Edge Function storage-purge）の試験。Supabase へは接続しない（偽物に差し替える）。
// 使い方：node scripts/storage-purge-tests/storage-purge-test.mjs   （Node 22.13 以上）
//        TARGET=single …  で貼り付け用の 1 枚版（supabase/storage-purge-single/index.ts）を試験
//   ① logic.ts の純粋関数  ② index.ts を通しで動かす（候補探し → Storage の API で消す → 表の行の掃除）
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const fnDir = path.join(root, 'supabase/functions/storage-purge');
const L = await import(path.join(fnDir, 'logic.ts'));

let pass = 0, failN = 0;
function ok(cond, name, extra = '') { if (cond) pass++; else { failN++; console.log('✗ NG:', name, extra); } }
function eq(a, b, name) { ok(JSON.stringify(a) === JSON.stringify(b), name, ' 実際=' + JSON.stringify(a) + ' 期待=' + JSON.stringify(b)); }

// ============ ① logic.ts ============
const SECRET = 'purge-SECRET-0123456789abcdef';
eq(L.checkSecret('', SECRET), 'not_configured', '合言葉：関数側が空なら動かない');
eq(L.checkSecret('short', 'short'), 'not_configured', '合言葉：短すぎる設定は使わない');
eq(L.checkSecret(SECRET, 'nope'), 'bad_secret', '合言葉：違う');
eq(L.checkSecret(SECRET, null), 'bad_secret', '合言葉：無い');
eq(L.checkSecret(' "' + SECRET + '" ', SECRET), 'ok', '合言葉：貼り付けの空白・引用符は外す');
eq(L.groupByBucket([
  { bucket_id: 'quote-attachments', name: 'a' }, { bucket_id: 'quote-attachments', name: 'a' }, { bucket_id: 'ops-files', name: 'b' },
  { bucket_id: 'work-folders', name: 'x' }, { bucket_id: 'ops-mail', name: 'y' }, { bucket_id: 'quote-temp', name: '' }, null,
]), { 'quote-attachments': ['a'], 'ops-files': ['b'] }, '置き場ごとにまとめる（知らない置き場・空・重なりは除く）');
eq(L.chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]], '分ける');

// ============ ② index.ts ============
const single = process.env.TARGET === 'single';
const entry = single ? path.join(root, 'supabase/storage-purge-single/index.ts') : path.join(fnDir, 'index.ts');
function load(db, opt = {}) {
  const src = readFileSync(entry, 'utf8').replace(/^import [^;]*;$/gms, '');
  const js = stripTypeScriptTypes(src);
  let handler = null;
  const logs = [];
  const DenoFake = { env: { get: (k) => ({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-KEY', STORAGE_PURGE_SECRET: opt.noSecret || opt.vault !== undefined ? '' : SECRET })[k] }, serve: (h) => { handler = h; } };
  const createClient = () => ({
    rpc: async (name, args) => {
      db.calls.push(name);
      if (name === 'storage_purge_pick') {
        if (opt.failPick) return { data: null, error: { message: 'boom' } };
        return { data: db.objects.filter((o) => o.old).slice(0, args.p_limit).map((o) => ({ bucket_id: o.b, name: o.n })), error: null };
      }
      if (name === 'storage_purge_check') { const v = opt.vault; return { data: !v || v.length < 24 ? null : args.p_secret === v, error: null }; }
      if (name === 'storage_purge_rows') { const n = db.rows; db.rows = 0; return { data: n, error: null }; }
      return { data: null, error: { message: 'unknown rpc' } };
    },
    storage: { from: (b) => ({ remove: async (ps) => {
      db.removeCalls.push(ps.length);
      if (opt.failRemove === b) return { data: null, error: { message: 'denied' } };
      db.objects = db.objects.filter((o) => !(o.b === b && ps.includes(o.n))); return { data: [], error: null };
    } }) },
  });
  const names = single ? [] : Object.keys(L);
  const fn = new Function('Deno', 'createClient', 'console', ...names, js);
  fn(DenoFake, createClient, { log: (m) => logs.push(String(m)), error: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) }, ...names.map((k) => L[k]));
  return { handler, logs };
}
const mkdb = () => ({
  objects: [
    ...Array.from({ length: 450 }, (_, i) => ({ b: 'quote-attachments', n: 'qa/' + i, old: true })),
    { b: 'feedback-attachments', n: 'fb/1', old: true }, { b: 'ops-files', n: 'of/1', old: true },
    { b: 'quote-attachments', n: 'qa/keep', old: false }, { b: 'work-folders', n: 'wf/1', old: true },
  ],
  rows: 7, calls: [], removeCalls: [],
});
const post = (h, secret = SECRET, method = 'POST') => h(new Request('https://x.supabase.co/functions/v1/storage-purge', { method, headers: secret == null ? {} : { 'x-purge-secret': secret }, body: method === 'POST' ? '{}' : undefined }));

{
  const db = mkdb(); const { handler } = load(db);
  let r = await post(handler, 'wrong');
  eq(r.status, 401, '入口：合言葉が違えば 401');
  ok(db.calls.length === 0 && db.objects.length === 454, '入口：違うときは何もしない');
  r = await post(handler, SECRET, 'GET');
  eq(r.status, 405, '入口：POST 以外は 405');
  r = await post(handler);
  const j = await r.json();
  eq(r.status, 200, '通し：200');
  eq(j.removed, { 'quote-attachments': 450, 'feedback-attachments': 1, 'ops-files': 1 }, '通し：期限切れを置き場ごとに全部消す（何回かに分けて）');
  eq(db.objects.map((o) => o.n).sort(), ['qa/keep', 'wf/1'], '通し：期限内と、対象外の置き場（作業フォルダ）は残る');
  ok(db.removeCalls.every((n) => n <= 100), '通し：Storage の API には 100 件ずつ', JSON.stringify(db.removeCalls));
  eq(j.rows, 7, '通し：ファイルのあとで表の行も掃除');
  eq(db.calls[db.calls.length - 1], 'storage_purge_rows', '通し：行の掃除は最後');
}
{
  const db = mkdb(); const { handler, logs } = load(db, { failRemove: 'feedback-attachments' });
  const r = await post(handler);
  eq(r.status, 500, '失敗：消せない置き場があれば 500');
  ok(!db.calls.includes('storage_purge_rows') && db.rows === 7, '失敗：ファイルを消せなかったら、表の行は消さない');
  ok(logs.some((l) => /purge_remove_failed/.test(l)), '失敗：記録に残す');
}
{
  const db = mkdb(); const { handler } = load(db, { failPick: true });
  const r = await post(handler);
  ok(r.status === 500 && db.removeCalls.length === 0 && db.rows === 7, '失敗：候補を探せなければ何も消さない');
}
{
  const db = mkdb(); const { handler } = load(db, { noSecret: true });
  const r = await post(handler);
  ok(r.status === 503 && !db.calls.includes('storage_purge_pick'), '設定なし：関数にも Vault にも合言葉が無ければ 503 で何もしない');
}

{
  // Secrets に合言葉を置かず、Vault（storage_purge_check）で確かめる
  const db = mkdb(); const { handler } = load(db, { vault: SECRET });
  let r = await post(handler, 'wrong');
  ok(r.status === 401 && !db.calls.includes('storage_purge_pick'), 'Vault：合言葉が違えば 401 で何もしない');
  const nCalls = db.calls.length;
  r = await post(handler, null);
  ok(r.status === 401 && db.calls.length === nCalls, 'Vault：合言葉が無ければ確かめずに 401');
  r = await post(handler);
  ok(r.status === 200 && db.objects.length === 2, 'Vault：合っていれば消す');
  const db2 = mkdb(); const { handler: h2 } = load(db2, { vault: '' });
  r = await post(h2);
  ok(r.status === 503 && !db2.calls.includes('storage_purge_pick'), 'Vault：Vault にも無ければ 503');
}

console.log(`storage-purge${single ? '（1 枚版）' : ''}: ${pass} 件 OK / ${failN} 件 NG`);
process.exit(failN ? 1 : 0);
