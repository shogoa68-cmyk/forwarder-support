// ============================================================
// storage-purge の「判断」部分（外に出ない純粋な関数だけ）。
// Deno（Edge Function）と Node（scripts/storage-purge-tests/storage-purge-test.mjs）の両方で動かして試験する。
// ※ 型の注釈だけを使い、enum など Node で動かせない書き方はしない。
// ============================================================

// 掃除してよい置き場（ここに無い置き場の名前が届いても、消さない）
export const PURGE_BUCKETS = ['quote-attachments', 'feedback-attachments', 'ops-files', 'quote-temp'];
// 1 回の候補探しで受け取る数・Storage の API に 1 度に渡す数・1 回の呼び出しで回す回数の上限
export const PICK_LIMIT = 200;
export const REMOVE_CHUNK = 100;
export const MAX_ROUNDS = 10;

// 貼り付けで混ざりがちな前後の空白・引用符を取り除く（秘密の文字用）
export function cleanSecret(v: unknown): string {
  return String(v == null ? '' : v).trim().replace(/^["'‘’“”]+|["'‘’“”]+$/g, '').trim();
}

// 長さで早く抜けない比べ方（合言葉の当て推量の手がかりを与えない）
export function timingSafeEqual(a: string, b: string): boolean {
  const A = new TextEncoder().encode(a), B = new TextEncoder().encode(b);
  let diff = A.length ^ B.length;
  const n = Math.max(A.length, B.length);
  for (let i = 0; i < n; i++) diff |= (A[i] ?? 0) ^ (B[i] ?? 0);
  return diff === 0;
}

// 呼び出しの確認：合言葉が設定されていて、届いた値と一致するか
//   'not_configured'＝関数側に合言葉が無い／'bad_secret'＝違う／'ok'
export function checkSecret(configured: unknown, given: unknown): 'ok' | 'not_configured' | 'bad_secret' {
  const want = cleanSecret(configured);
  if (want.length < 24) return 'not_configured';
  const got = cleanSecret(given);
  return got && timingSafeEqual(got, want) ? 'ok' : 'bad_secret';
}

// 候補（{bucket_id, name}）を置き場ごとにまとめる。知らない置き場・空の名前・同じものの重なりは除く
export function groupByBucket(rows: Array<{ bucket_id?: unknown; name?: unknown }>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const r of rows || []) {
    const b = String(r && r.bucket_id || ''), n = String(r && r.name || '');
    if (!n || !PURGE_BUCKETS.includes(b)) continue;
    (out[b] = out[b] || []);
    if (!out[b].includes(n)) out[b].push(n);
  }
  return out;
}

// 配列を size 個ずつに分ける
export function chunk<T>(a: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < a.length; i += size) out.push(a.slice(i, i + size));
  return out;
}
