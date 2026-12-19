// ============================================================
// cp-proxy の「判断」部分（外に出ない純粋な関数だけ）。
// Deno（Edge Function）と Node（scripts/cp-tests/cp-proxy-logic-test.mjs）の両方で動かして試験する。
// ※ 型の注釈だけを使い、enum など Node で動かせない書き方はしない。
// ============================================================
import { CP_FIELDS } from './cp-fields.ts';

// ---------- 通してよい API（読み取りの GET だけ） ----------
// 書き込み系（Send／Reply／Edit／MarkAsDelete／Create／Register／Update／Delete／Set…）は
// ここに入れない＝cp-proxy 経由では呼べない。増やすときは必ず GET の読み取りだけを足す。
const SEG = '[A-Za-z0-9._-]{1,80}'; // パスの可変部分に許す文字（%・/・.. は通さない）
export const ALLOWED_GET: { name: string; re: RegExp }[] = [
  { name: 'Trades/Search', re: /^\/API\/v2\/Trades\/Search$/ },
  { name: 'Trades/Get', re: new RegExp('^/API/v2/Trades/Get/' + SEG + '$') },
  { name: 'Trades/GetContainers', re: new RegExp('^/API/v2/Trades/GetContainers/' + SEG + '$') },
  { name: 'Trades/Histories/GetList', re: /^\/API\/v2\/Trades\/Histories\/GetList$/ },
  { name: 'Trades/Histories/Get', re: new RegExp('^/API/v2/Trades/Histories/Get/' + SEG + '$') },
  { name: 'Trades/Messages/GetDetails', re: new RegExp('^/API/v2/Trades/Messages/GetDetails/' + SEG + '$') },
  { name: 'Trades/Messages/GetHistories', re: new RegExp('^/API/v2/Trades/Messages/GetHistories/' + SEG + '$') },
  { name: 'ColinsViewers/Containers', re: /^\/API\/v2\/ColinsViewers\/Get(Import|Export)Containers$/ },
  { name: 'ColinsViewers/Vessels', re: new RegExp('^/API/v2/ColinsViewers/Get(Import|Export)Vessels/' + SEG + '$') },
  // ターミナルの一覧（コードから名前を引くため・読み取りだけ。VesselSchedules 等の別系統は含めない）
  { name: 'Terminals/GetList', re: /^\/API\/v2\/Terminals\/GetList$/ },
  { name: 'Terminals/Get', re: new RegExp('^/API/v2/Terminals/Get/' + SEG + '$') },
  // 通知できる操作の一覧（マスター・読み取りだけ）。Webhook の設定（Webhooks/*・Organizations/UsedWebhooks/*）は
  // シークレットトークンを含むため、意図して許可しない。
  { name: 'Master/NotifiableOperations/GetList', re: /^\/API\/v2\/Master\/NotifiableOperations\/GetList$/ },
  { name: 'Master/NotifiableOperations/Get', re: new RegExp('^/API/v2/Master/NotifiableOperations/Get/' + SEG + '$') },
  // 取引の中の帳票（読み取りだけ）。帳票の作成・保存・提出（Reports/*/Create|Update|Submit）は含めない。
  { name: 'Trades/Reports/GetList', re: new RegExp('^/API/v2/Trades/Reports/GetList/' + SEG + '$') },
  { name: 'Trades/Reports/Get', re: new RegExp('^/API/v2/Trades/Reports/Get/' + SEG + '$') },
  // 作れる帳票の種類。組織 ID は画面からは渡さず、サーバーが CP_ORGANIZATION_ID を後ろに付ける（withOrgPath）
  { name: 'Trades/Reports/Creatable', re: new RegExp('^/API/v2/Trades/Reports/GetCreatable/' + SEG + '$') },
];

// 組織 ID が要る読み取り API のパスに、サーバーの組織 ID を付ける（画面は組織 ID を知らない）。
// 付ける必要が無い API はそのまま返す。組織 ID が無い・形が違うときは null（呼ばない）。
export function withOrgPath(name: string, path: string, organizationId: string): string | null {
  if (name !== 'Trades/Reports/Creatable') return path;
  if (!/^[A-Za-z0-9_-]{1,20}$/.test(organizationId || '')) return null;
  return path + '/' + organizationId;
}

export function matchAllowed(path: unknown): string | null {
  if (typeof path !== 'string' || path.length > 300) return null;
  if (path.includes('..') || path.includes('%') || path.includes('?') || path.includes('#')) return null;
  for (const a of ALLOWED_GET) if (a.re.test(path)) return a.name;
  return null;
}

// ---------- クエリ（?以降）の整え ----------
// キーは英数字と _ だけ。値は文字・数値・真偽だけ（200 文字まで）。配列は同じ名前を繰り返す。
export function buildQuery(q: unknown): { ok: true; qs: string } | { ok: false; reason: string } {
  if (q == null) return { ok: true, qs: '' };
  if (typeof q !== 'object' || Array.isArray(q)) return { ok: false, reason: 'query は {名前: 値} の形で渡してください' };
  const sp = new URLSearchParams();
  const entries = Object.entries(q as Record<string, unknown>);
  if (entries.length > 40) return { ok: false, reason: '条件が多すぎます' };
  for (const [k, v] of entries) {
    if (!/^[A-Za-z0-9_]{1,60}$/.test(k)) return { ok: false, reason: '使えない条件名です: ' + k.slice(0, 30) };
    const vals = Array.isArray(v) ? v : [v];
    if (vals.length > 50) return { ok: false, reason: '値が多すぎます: ' + k };
    for (const x of vals) {
      if (x == null || x === '') continue; // 空は付けない
      if (!['string', 'number', 'boolean'].includes(typeof x)) return { ok: false, reason: '値は文字・数値・真偽だけです: ' + k };
      const s = String(x);
      if (s.length > 200) return { ok: false, reason: '値が長すぎます: ' + k };
      sp.append(k, s);
    }
  }
  const qs = sp.toString();
  return { ok: true, qs: qs ? '?' + qs : '' };
}

// ---------- 番号の正規化（検証シートの課題：'ONEY TYOGF8748400' → 'ONEYTYOGF8748400'） ----------
export function normalizeNo(raw: unknown): string {
  return String(raw == null ? '' : raw).replace(/[\s　]+/g, '').toUpperCase();
}

// ---------- トークンの有効期限 ----------
// 期限の決まりが資料に無いため、JWT（x.y.z）なら中の exp を使い、そうでなければ控えめに 5 分だけ使い回す。
export function tokenExpiryMs(token: string, nowMs: number): number {
  const fallback = nowMs + 5 * 60_000;
  try {
    const parts = token.split('.');
    if (parts.length === 3) {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const json = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
      if (typeof json.exp === 'number') {
        const exp = json.exp * 1000 - 60_000; // 1 分早めに切れたことにする
        return exp > nowMs ? exp : fallback;
      }
    }
  } catch (_e) { /* JWT でなければ既定の時間 */ }
  return fallback;
}

// ---------- 相手先の応答の分類 ----------
export type Kind = 'upstream_auth' | 'not_found' | 'bad_request' | 'rate_limited' | 'upstream_error' | 'upstream_other';
export function classifyStatus(status: number): { kind: Kind; message: string; retry: boolean } {
  if (status === 401 || status === 403) {
    return { kind: 'upstream_auth', retry: false, message: 'サイバーポートに認証を拒否されました（接続情報・権限・利用者ログインの要否を確認してください）' };
  }
  if (status === 404) return { kind: 'not_found', retry: false, message: '該当するデータが見つかりませんでした（NACCS未登録／ETA前の可能性もあります）' };
  if (status === 400 || status === 422) return { kind: 'bad_request', retry: false, message: '条件の指定が正しくありません' };
  if (status === 429) return { kind: 'rate_limited', retry: true, message: '呼び出しが多すぎます。少し待って再試行してください' };
  if (status >= 500) return { kind: 'upstream_error', retry: true, message: 'サイバーポート側のエラーです。時間をおいて再試行してください' };
  return { kind: 'upstream_other', retry: false, message: 'サイバーポートから想定外の応答がありました（' + status + '）' };
}

// 再試行の待ち時間（指数バックオフ：0.5 秒 → 1 秒 → 2 秒）。attempt は 0 始まり。
export function backoffMs(attempt: number): number {
  return 500 * 2 ** Math.max(0, attempt);
}

export function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + '…' : s;
}

// ---------- 1 人あたりの呼び出し回数の制限（相手先を叩きすぎない） ----------
export function allowRate(hits: Map<string, number[]>, who: string, nowMs: number, max = 30, windowMs = 60_000): boolean {
  const arr = (hits.get(who) ?? []).filter((t) => nowMs - t < windowMs);
  if (arr.length >= max) { hits.set(who, arr); return false; }
  arr.push(nowMs);
  hits.set(who, arr);
  return true;
}

// ---------- ブラウザからの呼び出しを許す「アクセス元」 ----------
// CP_ALLOWED_ORIGINS（カンマ・空白・改行区切り）を整える。貼り付けで混ざりがちな
// 引用符（" ' “ ” ‘ ’）・前後の空白・末尾の / を取り除き、小文字にそろえる（アクセス元は大文字小文字を区別しない）。
export function parseOrigins(raw: unknown): string[] {
  return String(raw == null ? '' : raw)
    .split(/[\s,]+/)
    .map((x) => x.replace(/^["'\u2018\u2019\u201c\u201d]+|["'\u2018\u2019\u201c\u201d]+$/g, '').replace(/\/+$/, '').trim().toLowerCase())
    .filter(Boolean);
}

// 許可リストが空のときは localhost だけ通す（うっかり全世界に開けない）。
export function isOriginAllowed(origin: string, list: string[]): boolean {
  const o = String(origin || '').trim().replace(/\/+$/, '').toLowerCase();
  if (!o) return false;
  return list.length ? list.includes(o) : /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
}

// ---------- 接続設定（本番／検証環境）と、2 種類のトークン ----------
// 根拠：「Ver.2 API利用ガイダンス Ver.1.0」P.14・P.16〜24（引き継ぎ書 第6章）。
//   ① システム用（X-Authorization）：POST <base>/Token（x-www-form-urlencoded・grant_type=client_credentials）→ access_token
//   ② 利用者用（Authorization: Bearer）：POST <B2C の token>（grant_type=password・橋渡しユーザーのメール/パスワード）→ access_token
export type CpEnvName = 'production' | 'sandbox';
const ENV_PRESETS: Record<CpEnvName, { base: string; openidUrl: string; scopeBase: string }> = {
  production: {
    base: 'https://api.cyber-port.net',
    openidUrl: 'https://mlitcyberport.b2clogin.com/mlitcyberport.onmicrosoft.com/oauth2/v2.0/token?p=b2c_1_cyberport_ropc_auth',
    scopeBase: 'https://mlitcyberport.onmicrosoft.com/cyberport.api',
  },
  sandbox: {
    base: 'https://api-sandbox.cyber-port.net',
    openidUrl: 'https://mlitcyberport.b2clogin.com/mlitcyberport.onmicrosoft.com/oauth2/v2.0/token?p=b2c_1_sandboxcp_ropc_auth',
    scopeBase: 'https://mlitcyberport.onmicrosoft.com/sandboxcp.api',
  },
};

export type CpConfig = {
  env: CpEnvName; base: string; clientTokenUrl: string; openidUrl: string; openidScope: string; writeScope: string; organizationId: string;
  clientId: string; clientSecret: string; appId: string; userEmail: string; userPassword: string;
};

// 貼り付けで混ざりがちな前後の空白・引用符を取り除く（ID・URL 用）。
function cleanVal(v: unknown): string {
  return String(v == null ? '' : v).trim().replace(/^["'‘’“”]+|["'‘’“”]+$/g, '').trim();
}

// secrets（環境変数）から設定を作る。省略したものは、環境（CP_ENV）に応じた公式の既定値になる。
//   CP_ENV=sandbox で検証環境。CP_BASE_URL / CP_TOKEN_URL / CP_OPENID_URL / CP_OPENID_SCOPE で個別に上書きできる。
//   スコープの既定は「読み取り（read）」だけ（write は要求しない＝万一トークンが漏れても読み取りまで）。
export function resolveConfig(get: (k: string) => string | undefined): CpConfig {
  const env: CpEnvName = cleanVal(get('CP_ENV')).toLowerCase() === 'sandbox' ? 'sandbox' : 'production';
  const pre = ENV_PRESETS[env];
  const base = (cleanVal(get('CP_BASE_URL')) || pre.base).replace(/\/+$/, '');
  return {
    env,
    base,
    clientTokenUrl: cleanVal(get('CP_TOKEN_URL')) || base + '/Token',
    openidUrl: cleanVal(get('CP_OPENID_URL')) || pre.openidUrl,
    openidScope: cleanVal(get('CP_OPENID_SCOPE')) || 'openid ' + pre.scopeBase + '/read',
    // 書き込み（取引の作成）のときだけ使うスコープ。読み取り用のトークンとは別に取る（読み取りは read のまま）。
    writeScope: cleanVal(get('CP_OPENID_SCOPE_WRITE')) || 'openid ' + pre.scopeBase + '/read ' + pre.scopeBase + '/write',
    // 取引を作る組織の ID（サイバーポートの「会社を管理する」＞組織）。秘密ではないが、画面からは変えられないようサーバー側で持つ。
    organizationId: cleanVal(get('CP_ORGANIZATION_ID')),
    clientId: cleanVal(get('CP_CLIENT_ID')),
    clientSecret: cleanVal(get('CP_CLIENT_SECRET')),
    appId: cleanVal(get('CP_APP_ID')),
    userEmail: cleanVal(get('CP_USER_EMAIL')),
    userPassword: String(get('CP_USER_PASSWORD') ?? '').replace(/^\s+|\s+$/g, ''), // パスワードは前後の空白だけ除く（引用符は中身かもしれない）
  };
}

// x-www-form-urlencoded の本文（空白は + に・記号は %XX に）
export function formBody(o: Record<string, string>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) sp.append(k, v);
  return sp.toString();
}

// トークン応答から、使うトークンと有効期限を取り出す（access_token、または旧来の token）。
// 期限は expires_in（秒）→ JWT の exp → 既定 5 分 の順。1 分早めに切れたことにする。
export function tokenFromResponse(j: Record<string, unknown>, nowMs: number): { token: string; exp: number } | null {
  const token = typeof j.access_token === 'string' && j.access_token ? j.access_token : typeof j.token === 'string' ? j.token : '';
  if (!token) return null;
  const ei = Number(j.expires_in);
  const exp = Number.isFinite(ei) && ei > 0 ? nowMs + Math.max(ei * 1000 - 60_000, ei * 500) : tokenExpiryMs(token, nowMs);
  return { token, exp };
}

// 合言葉の比較（長さが違ってもかかる時間が変わらないようにする）。空どうしは一致にしない。
export function safeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i % a.length) ^ b.charCodeAt(i % b.length));
  return diff === 0;
}

// ============================================================
// 書き込み（第 1 段：取引の作成だけ）。通すのは決まった 1 つの操作だけで、任意のパスは呼べない。
//   POST /API/v2/Trades/Create（organizationId・tradeType・tradeName）
//   画面から来た値はここで形を確かめ、必要な項目だけで送る本文を作り直す（余計な項目は捨てる）。
// ============================================================
export function writeOpPath(op: unknown): string | null {
  return op === 'trade_create' ? '/API/v2/Trades/Create' : null;
}
export const ORG_ID_RE = /^[A-Za-z0-9_-]{1,20}$/;

export function cleanTradeName(raw: unknown): string {
  return String(raw == null ? '' : raw).normalize('NFKC').replace(/[\s\u3000]+/g, ' ').trim();
}

export function validateTradeCreate(input: unknown, organizationId: string):
  { ok: true; body: { organizationId: string; tradeType: 'Export' | 'Import'; tradeName: string } } | { ok: false; reason: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, reason: '送る内容が正しくありません' };
  const o = input as Record<string, unknown>;
  if (!ORG_ID_RE.test(organizationId)) return { ok: false, reason: '取引を作る組織 ID（CP_ORGANIZATION_ID）が未設定か、形が正しくありません' };
  const tradeType = o.tradeType === 'Export' || o.tradeType === 'Import' ? o.tradeType : null;
  if (!tradeType) return { ok: false, reason: '取引の種別は Export（輸出）か Import（輸入）です' };
  const tradeName = cleanTradeName(o.tradeName);
  if (!tradeName) return { ok: false, reason: '取引名（基幹 REF#）が空です' };
  if (tradeName.length > 100) return { ok: false, reason: '取引名は 100 文字までです' };
  if (/[\u0000-\u001f\u007f<>]/.test(tradeName)) return { ok: false, reason: '取引名に使えない文字が入っています' };
  // 番号の頭（EXP／IMP）と種別が食い違うものは作らない（取り違えの防止）
  const head = tradeName.slice(0, 3).toUpperCase();
  if ((head === 'EXP' && tradeType !== 'Export') || (head === 'IMP' && tradeType !== 'Import')) {
    return { ok: false, reason: '取引名の頭（' + head + '）と種別（' + tradeType + '）が合いません' };
  }
  return { ok: true, body: { organizationId, tradeType, tradeName } };
}

// 取引の一覧（Trades/Search の応答）から、同じ取引名・取引番号のものを探す（大文字小文字・空白は無視）。
export function findSameTrade(data: unknown, name: string): { tradeNo: string; tradeName: string } | null {
  const list = Array.isArray(data) ? data : (data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items) ? (data as { items: unknown[] }).items : []);
  const key = (v: unknown) => cleanTradeName(v).replace(/ /g, '').toUpperCase();
  const k = key(name);
  for (const x of list) {
    if (!x || typeof x !== 'object') continue;
    const t = x as Record<string, unknown>;
    if (key(t.tradeName) === k || key(t.tradeNo) === k) return { tradeNo: String(t.tradeNo ?? ''), tradeName: String(t.tradeName ?? '') };
  }
  return null;
}

// ============================================================
// 書き込み（第 2 段：帳票の提出で、取引の記録へ本船・ブッキング・B/L・コンテナ番号を入れる・管理者だけ）
//   通すのは 2 種類の帳票（船積依頼書／ブッキング依頼書）の Create／Lock／Update／Submit／Unlock だけ。
//   パスはここで決める（画面からは種類のキーと番号だけを受け取る）。
// ============================================================
//   ctnAll/ctnList＝コンテナの並びの置き場（帳票ごとに名前がちがう）。輸入指図書（UL270）は 2026-12 に追加。
export const REPORT_TYPES: Record<string, { seg: string; key: string; name: string; ctn: boolean; ctnAll?: string; ctnList?: string }> = {
  si: { seg: 'ShippingInstructions', key: 'shippingInstruction', name: '船積依頼書（SI）', ctn: true, ctnAll: 'containerWithSpecificationStatusReeferAndVgmsAll', ctnList: 'containerWithSpecificationStatusReeferAndVgms' },
  bkr: { seg: 'BookingRequests', key: 'bookingRequest', name: 'ブッキング依頼書', ctn: false },
  ii: { seg: 'ImportInstructions', key: 'importInstruction', name: '輸入指図書', ctn: true, ctnAll: 'containerWithAllDetailsAll', ctnList: 'containerWithAllDetails' },
};
export type ReportStep = 'create' | 'get' | 'lock' | 'update' | 'submit' | 'unlock';
export function reportOpPath(type: string, step: ReportStep, reportId = ''): string | null {
  const t = REPORT_TYPES[type];
  if (!t) return null;
  const base = '/API/v2/Reports/' + t.seg + '/';
  if (step === 'create') return base + 'Create';
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(reportId)) return null;
  const word = { get: 'Get', lock: 'Lock', update: 'Update', submit: 'Submit', unlock: 'Unlock' }[step];
  return base + word + '/' + reportId;
}

const REP_NO_RE = /^[A-Z0-9][A-Z0-9 ./_-]{0,39}$/;
const REP_CTN_RE = /^[A-Z]{4}\d{7}$/;
export type ReportKeys = { vesselName: string; voyageNo: string; bookingNo: string; blNo: string; containers: string[] };
export function cleanNo(raw: unknown): string {
  return String(raw == null ? '' : raw).normalize('NFKC').toUpperCase().replace(/[\s　]+/g, ' ').trim();
}

export function validateReportKeys(input: unknown, allowEmpty = false):
  { ok: true; type: string; tradeNo: string; keys: ReportKeys } | { ok: false; reason: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, reason: '送る内容が正しくありません' };
  const o = input as Record<string, unknown>;
  const type = typeof o.reportType === 'string' && REPORT_TYPES[o.reportType] ? o.reportType : '';
  if (!type) return { ok: false, reason: '帳票の種類は 船積依頼書（si）・ブッキング依頼書（bkr）・輸入指図書（ii）のどれかです' };
  const tradeNo = cleanNo(o.tradeNo).replace(/ /g, '');
  if (!/^[A-Z0-9_-]{4,40}$/.test(tradeNo)) return { ok: false, reason: '取引番号の形が正しくありません' };
  const vesselName = cleanNo(o.vesselName), voyageNo = cleanNo(o.voyageNo).replace(/ /g, '');
  const bookingNo = cleanNo(o.bookingNo).replace(/ /g, ''), blNo = cleanNo(o.blNo).replace(/ /g, '');
  if (vesselName && (vesselName.length > 40 || !/^[A-Z0-9][A-Z0-9 .'&()/-]*$/.test(vesselName))) return { ok: false, reason: '本船名は英数字で 40 文字までです' };
  for (const [v, label] of [[voyageNo, '航海番号'], [bookingNo, 'ブッキング番号'], [blNo, 'B/L 番号']] as const) {
    if (v && !REP_NO_RE.test(v)) return { ok: false, reason: label + 'は英数字で 40 文字までです' };
  }
  const raw = Array.isArray(o.containers) ? o.containers : String(o.containers ?? '').split(/[\s,、;]+/);
  const containers = [...new Set(raw.map((x) => cleanNo(x).replace(/ /g, '')).filter(Boolean))];
  const bad = containers.filter((c) => !REP_CTN_RE.test(c));
  if (bad.length) return { ok: false, reason: 'コンテナ番号の形が違います（英字4文字＋数字7桁）：' + bad.slice(0, 3).join('、') };
  if (containers.length > 30) return { ok: false, reason: 'コンテナ番号は 30 本までです' };
  if (!REPORT_TYPES[type].ctn && containers.length) return { ok: false, reason: 'ブッキング依頼書にはコンテナ番号を入れられません（船積依頼書を使ってください）' };
  if (!REPORT_TYPES[type].ctn && blNo) return { ok: false, reason: 'ブッキング依頼書には B/L 番号を入れられません' };
  if (!allowEmpty && !vesselName && !voyageNo && !bookingNo && !blNo && !containers.length) return { ok: false, reason: '書き込む番号が 1 つもありません' };
  return { ok: true, type, tradeNo, keys: { vesselName, voyageNo, bookingNo, blNo, containers } };
}

const repArr = (x: unknown): unknown[] => Array.isArray(x) ? x : (x && typeof x === 'object' && Array.isArray((x as { items?: unknown }).items) ? (x as { items: unknown[] }).items : []);
const repGv = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((a, k) => (a && typeof a === 'object' ? (a as Record<string, unknown>)[k] : undefined), o);

// 取引のパートナーのうち、自社以外の組織（いれば提出は止める＝相手に届くため）
export function otherPartners(data: unknown, organizationId: string): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  for (const p of repArr(data)) {
    const id = String(repGv(p, 'organization.organizationId') ?? '');
    if (!id || id === organizationId) continue;
    out.push({ id, name: String(repGv(p, 'organization.organizationName') ?? repGv(p, 'organization.organizationNameEn') ?? id) });
  }
  return out;
}

// 取引の帳票の一覧から、その種類の帳票を探す（いちばん新しい 1 件）。他社が編集中なら editingByOther
export function findReport(data: unknown, type: string, organizationId: string):
  { reportId: string; editingByOther: boolean; editingBySelf: boolean; applyType: string } | null {
  const seg = REPORT_TYPES[type]?.seg;
  if (!seg) return null;
  let best: { reportId: string; editingByOther: boolean; editingBySelf: boolean; applyType: string; at: string } | null = null;
  for (const r of repArr(data)) {
    const path = String(repGv(r, 'inReport.reportType.apiPath') ?? '');
    if (path.split('/').filter(Boolean).pop() !== seg) continue;
    const reportId = String(repGv(r, 'inReport.reportId') ?? '');
    if (!reportId) continue;
    const editOrg = String(repGv(r, 'editing.byPartner.organization.organizationId') ?? '');
    const at = String(repGv(r, 'updated.at') ?? repGv(r, 'created.at') ?? '');
    const ed = !!repGv(r, 'isEditing');
    const cand = { reportId, editingByOther: ed && !!editOrg && editOrg !== organizationId, editingBySelf: ed && editOrg === organizationId, applyType: String(repGv(r, 'applyType') ?? ''), at };
    if (!best || cand.at > best.at) best = cand;
  }
  return best ? { reportId: best.reportId, editingByOther: best.editingByOther, editingBySelf: best.editingBySelf, applyType: best.applyType } : null;
}

// 帳票の中身へ番号を入れる（入れる値があるところだけ・ほかの項目はそのまま）。変えた項目の一覧も返す
export function applyKeysToReport(obj: unknown, type: string, k: ReportKeys): { body: Record<string, unknown>; changed: string[] } {
  const body = (obj && typeof obj === 'object' && !Array.isArray(obj)) ? JSON.parse(JSON.stringify(obj)) as Record<string, unknown> : {};
  const changed: string[] = [];
  const setIn = (o: Record<string, unknown>, field: string, v: string, label: string) => {
    if (!v) return;
    if (String(o[field] ?? '') !== v) { o[field] = v; changed.push(label + '：' + v); }
  };
  const vessel = (body.vessel && typeof body.vessel === 'object') ? body.vessel as Record<string, unknown> : (body.vessel = {}) as Record<string, unknown>;
  setIn(vessel, 'vesselName', k.vesselName, '本船名');
  setIn(vessel, 'voyageNo', k.voyageNo, '航海番号');
  setIn(vessel, 'bookingNo', k.bookingNo, 'ブッキング番号');
  if (REPORT_TYPES[type]?.ctn) {
    if (k.blNo) {
      const bl = (body.billOfLadingDetail && typeof body.billOfLadingDetail === 'object') ? body.billOfLadingDetail as Record<string, unknown> : (body.billOfLadingDetail = {}) as Record<string, unknown>;
      setIn(bl, 'blNo', k.blNo, 'B/L 番号');
    }
    if (k.containers.length) {
      const allKey = REPORT_TYPES[type].ctnAll as string, listKey = REPORT_TYPES[type].ctnList as string;
      const all = (body[allKey] && typeof body[allKey] === 'object') ? body[allKey] as Record<string, unknown> : (body[allKey] = {}) as Record<string, unknown>;
      const list = Array.isArray(all[listKey]) ? all[listKey] as Record<string, unknown>[] : [];
      const have = new Set(list.map((x) => cleanNo(repGv(x, 'container.containerNo')).replace(/ /g, '')));
      for (const c of k.containers) {
        if (have.has(c)) continue;
        list.push({ container: { containerNo: c } }); have.add(c); changed.push('コンテナ番号：' + c);
      }
      all[listKey] = list;
      all.totalNumberOfContainers = list.length;
    }
  }
  return { body, changed };
}

// ============================================================
// 船積依頼書（SI）の中身を書く（2026-12・第 2 段の続き）
//   画面（js/ship-doc-ai.js）で AI が読み、人が確かめて保存した SI の内容を、サイバーポートの船積依頼書へ入れる。
//   入れる値があるところだけ書き換える（空の項目はいまの値をそのまま残す）。貨物の行は丸ごと置き換え、
//   コンテナはコンテナ番号ごとに合わせる（いまの帳票にしか無いコンテナは残す）。変わる所は「前 → 後」で返す。
// ============================================================
export type SiParty = { name: string; address: string };
export type SiDoc = {
  shipper: SiParty; consignee: SiParty; notify: SiParty;
  carrier: string; vessel: string; voyage: string; bookingNo: string; blNo: string;
  placeOfReceipt: string; pol: string; pod: string; placeOfDelivery: string; finalDestination: string; freightTerm: string;
  goods: { marks: string; description: string; packages: string; packageType: string; grossKg: string; cbm: string; hs: string }[];
  containers: { no: string; seal: string; size: string }[];
  total: { packages: string; packageType: string; grossKg: string; cbm: string };
};
const siStr = (v: unknown, n: number) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/\t/g, ' ').trim().slice(0, n);
const siOne = (v: unknown, n: number) => siStr(v, n).replace(/\s*\n\s*/g, ' ');
const siNum = (v: unknown) => { const t = siOne(v, 30).replace(/[,\s]/g, ''); return /^\d+(\.\d+)?$/.test(t) ? t : ''; };
// 画面から来た SI（形を確かめる。足りない所は空にする）
export function cleanSiDoc(raw: unknown): SiDoc | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const party = (v: unknown): SiParty => { const p = (v && typeof v === 'object') ? v as Record<string, unknown> : {}; return { name: siOne(p.name, 160), address: siStr(p.address, 400) }; };
  const arr = (v: unknown) => Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Record<string, unknown>[] : [];
  const t = (o.total && typeof o.total === 'object') ? o.total as Record<string, unknown> : {};
  const ft = siOne(o.freightTerm, 20).toLowerCase();
  return {
    shipper: party(o.shipper), consignee: party(o.consignee), notify: party(o.notify),
    carrier: siOne(o.carrier, 120), vessel: cleanNo(o.vessel).slice(0, 40), voyage: cleanNo(o.voyage).replace(/ /g, '').slice(0, 20),
    bookingNo: cleanNo(o.bookingNo).replace(/ /g, '').slice(0, 40), blNo: cleanNo(o.blNo).replace(/ /g, '').slice(0, 40),
    placeOfReceipt: siOne(o.placeOfReceipt, 80), pol: siOne(o.pol, 80), pod: siOne(o.pod, 80), placeOfDelivery: siOne(o.placeOfDelivery, 80), finalDestination: siOne(o.finalDestination, 80),
    freightTerm: ft === 'prepaid' || ft === 'collect' ? ft : '',
    goods: arr(o.goods).slice(0, 60).map((g) => ({ marks: siStr(g.marks, 600), description: siStr(g.description, 600), packages: siNum(g.packages), packageType: siOne(g.packageType, 20).toUpperCase(), grossKg: siNum(g.grossKg), cbm: siNum(g.cbm), hs: siOne(g.hs, 20).replace(/[^\d.]/g, '') }))
      .filter((g) => g.marks || g.description || g.packages || g.grossKg || g.cbm),
    containers: arr(o.containers).slice(0, 60).map((c) => ({ no: cleanNo(c.no).replace(/ /g, ''), seal: cleanNo(c.seal).replace(/ /g, '').slice(0, 30), size: cleanNo(c.size).replace(/ /g, '').slice(0, 8) }))
      .filter((c) => REP_CTN_RE.test(c.no)),
    total: { packages: siNum(t.packages), packageType: siOne(t.packageType, 20).toUpperCase(), grossKg: siNum(t.grossKg), cbm: siNum(t.cbm) },
  };
}
// 送られた SI の検査（書くものが 1 つも無い・形の違うコンテナ番号は断る）
export function validateSiDoc(raw: unknown): { ok: true; doc: SiDoc } | { ok: false; reason: string } {
  const d = cleanSiDoc(raw);
  if (!d) return { ok: false, reason: 'SI の内容がありません' };
  const bad = (Array.isArray((raw as Record<string, unknown>).containers) ? (raw as Record<string, unknown>).containers as Record<string, unknown>[] : [])
    .map((c) => cleanNo(c && c.no).replace(/ /g, '')).filter((n) => n && !REP_CTN_RE.test(n));
  if (bad.length) return { ok: false, reason: 'コンテナ番号の形が違います（英字4文字＋数字7桁）：' + bad.slice(0, 3).join('、') };
  const any = d.shipper.name || d.consignee.name || d.notify.name || d.vessel || d.pol || d.pod || d.goods.length || d.containers.length;
  if (!any) return { ok: false, reason: 'SI に書き込める項目がありません' };
  return { ok: true, doc: d };
}
// 英字だけの文字は英語の欄（…En）へ、日本語を含む文字は日本語の欄へ
const siIsAscii = (v: string) => /^[\x20-\x7E\n]*$/.test(v);
const siShort = (v: unknown) => { const t = String(v ?? '').replace(/\s*\n\s*/g, ' / '); return t.length > 60 ? t.slice(0, 59) + '…' : t; };
export function applySiDocToReport(obj: unknown, d: SiDoc): { body: Record<string, unknown>; changed: string[] } {
  const body = (obj && typeof obj === 'object' && !Array.isArray(obj)) ? JSON.parse(JSON.stringify(obj)) as Record<string, unknown> : {};
  const changed: string[] = [];
  const sub = (o: Record<string, unknown>, k: string) => (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) ? o[k] as Record<string, unknown> : (o[k] = {}) as Record<string, unknown>;
  const setIn = (o: Record<string, unknown>, field: string, v: unknown, label: string) => {
    if (v === '' || v == null) return;
    const before = o[field];
    if (JSON.stringify(before ?? '') === JSON.stringify(v)) return;
    o[field] = v;
    changed.push(label + '：' + (before === undefined || before === null || before === '' ? '（空）' : siShort(before)) + ' → ' + siShort(v));
  };
  // 会社（名前と住所）。住所は 1 つの文のまま「番地、建物など」の欄へ（都道府県などに分けない）
  const party = (o: Record<string, unknown>, p: SiParty, label: string) => {
    if (p.name) setIn(o, siIsAscii(p.name) ? 'companyNameEn' : 'companyName', p.name, label + '・会社名');
    if (p.address) setIn(sub(o, 'address'), siIsAscii(p.address) ? 'addressLineEn' : 'addressLine', p.address, label + '・住所');
  };
  if (d.shipper.name || d.shipper.address) party(sub(body, 'shipper'), d.shipper, '荷送人');
  if (d.consignee.name || d.consignee.address) party(sub(body, 'consignee'), d.consignee, '荷受人');
  if (d.notify.name || d.notify.address) {
    const list = Array.isArray(body.notifyParties) ? body.notifyParties as Record<string, unknown>[] : (body.notifyParties = []) as Record<string, unknown>[];
    if (!list[0] || typeof list[0] !== 'object') list[0] = {};
    party(list[0], d.notify, '着荷通知先');
  }
  if (d.carrier) setIn(sub(body, 'oceanCarrier'), siIsAscii(d.carrier) ? 'companyNameEn' : 'companyName', d.carrier, '船社');
  const vs = sub(body, 'vessel');
  setIn(vs, 'vesselName', d.vessel, '本船名');
  setIn(vs, 'voyageNo', d.voyage, '航海番号');
  setIn(vs, 'bookingNo', d.bookingNo, 'ブッキング番号');
  if (d.pol) setIn(sub(vs, 'portOfLoading'), 'portName', d.pol, '積港');
  if (d.pod) setIn(sub(vs, 'portOfDischarge'), 'portName', d.pod, '揚港');
  if (d.placeOfReceipt || d.placeOfDelivery || d.finalDestination) {
    const ct = sub(body, 'cargoTransfer');
    if (d.placeOfReceipt) setIn(sub(ct, 'placeOfReceipt'), 'portName', d.placeOfReceipt, '荷受地');
    if (d.placeOfDelivery) setIn(sub(ct, 'placeOfDelivery'), 'portName', d.placeOfDelivery, '荷渡地');
    if (d.finalDestination) setIn(sub(ct, 'finalDestination'), 'portName', d.finalDestination, '最終仕向地');
  }
  if (d.freightTerm) setIn(sub(body, 'contract'), 'seaFreightPaymentTerms', d.freightTerm.toUpperCase(), '海上運賃の支払い');
  if (d.blNo) setIn(sub(body, 'billOfLadingDetail'), 'blNo', d.blNo, 'B/L 番号');
  // 貨物の合計
  const t = d.total;
  if (t.packages || t.grossKg || t.cbm || d.goods.length) {
    const sg = sub(body, 'summaryOfGoods');
    if (d.goods[0] && d.goods[0].description) setIn(sg, 'name', d.goods[0].description.split('\n')[0].slice(0, 120), '商品サマリ・品名');
    const hs0 = d.goods.map((g) => g.hs).find(Boolean); if (hs0) setIn(sg, 'hsCodeRepresentative', hs0, '商品サマリ・HS コード');
    if (t.packages) setIn(sg, 'totalPackage', { type: t.packageType || (sg.totalPackage as Record<string, unknown> | undefined)?.type || '', quantity: Math.round(Number(t.packages)) }, '合計の個数');
    if (t.grossKg) setIn(sg, 'totalGrossWeight', { weight: Number(t.grossKg), unit: 'KGM' }, '合計の総重量（kg）');
    if (t.cbm) setIn(sg, 'totalVolume', { volume: Number(t.cbm), unit: 'MTQ' }, '合計の容積（m3）');
  }
  // 貨物の行は丸ごと置き換える（行の数がちがうと合わせ方が決められないため）
  if (d.goods.length) {
    const next = d.goods.map((g, i) => {
      const gp: Record<string, unknown> = { descriptionOfGoodsNo: String(i + 1) };
      if (g.marks) gp.markAndNumber = g.marks;
      if (g.description) gp.name = g.description;
      if (g.grossKg) gp.grossWeight = { weight: Number(g.grossKg), unit: 'KGM' };
      if (g.cbm) gp.volume = { volume: Number(g.cbm), unit: 'MTQ' };
      const row: Record<string, unknown> = { goodsProfile: gp };
      if (g.hs) row.hsCode = g.hs;
      if (g.packages) row.package = { type: g.packageType, quantity: Math.round(Number(g.packages)) };
      return row;
    });
    const before = Array.isArray(body.descriptionOfGoods) ? body.descriptionOfGoods as unknown[] : [];
    if (JSON.stringify(before) !== JSON.stringify(next)) {
      body.descriptionOfGoods = next;
      changed.push('貨物の行：' + (before.length ? before.length + ' 行' : '（空）') + ' → ' + next.length + ' 行（' + next.map((r) => String(((r.goodsProfile as Record<string, unknown>).name ?? '')).split('\n')[0]).filter(Boolean).slice(0, 3).join('、') + '）');
    }
  }
  // コンテナはコンテナ番号ごと（シール番号を入れる。サイズの書き方はサイバーポートのコードが分からないため入れない）
  if (d.containers.length) {
    const allKey = 'containerWithSpecificationStatusReeferAndVgmsAll', listKey = 'containerWithSpecificationStatusReeferAndVgms';
    const all = sub(body, allKey);
    const list = Array.isArray(all[listKey]) ? all[listKey] as Record<string, unknown>[] : [];
    for (const c of d.containers) {
      let row = list.find((x) => cleanNo(repGv(x, 'container.containerNo')).replace(/ /g, '') === c.no);
      if (!row) { row = { container: { containerNo: c.no } }; list.push(row); changed.push('コンテナ番号：（なし） → ' + c.no); }
      if (c.seal) {
        const st = sub(row, 'containerStatus');
        const cur = Array.isArray(st.sealNo) ? (st.sealNo as unknown[]).map(String) : [];
        if (!cur.includes(c.seal)) { const before = cur.join(' '); st.sealNo = cur.concat([c.seal]); changed.push('シール番号（' + c.no + '）：' + (before || '（空）') + ' → ' + (st.sealNo as string[]).join(' ')); }
      }
    }
    all[listKey] = list;
    all.totalNumberOfContainers = list.length;
  }
  return { body, changed };
}

// ============================================================
// 帳票の「すべての項目」を書く（2026-12・船積依頼書 UL040／輸入指図書 UL270）
//   画面（js/ship-doc-ai.js）の「📚 すべての項目」で入れた値は、{ 'contract.incoterms': 'FOB', 'notifyParties[1].companyName': '…' } の形で届く。
//   書いてよい項目・形・長さ・選択肢は cp-fields.ts（公式の API の説明書から scripts/build-cp-fields.js で作る）。
//   ・説明書に無い項目・形の違う値は断る（何も書かない）。空の値は書かない（いまの値を残す）。
//   ・日時は画面の日本時間（YYYY-MM-DDTHH:mm）を UTC（…Z）にする。日付は YYYY-MM-DD。
//   ・重さ・容積・温度を入れて単位が空なら、単位を KGM・MTQ・CEL にする。
//   ・船積依頼書のコンテナの並びの番号 i は、画面の「コンテナ」の表の i 行目のコンテナ番号の行（無ければ末尾に足す）。
// ============================================================
export type CpItem = { path: string; segs: (string | number)[]; value: unknown; label: string; pattern: string };
const CP_MAX_ITEMS = 800, CP_MAX_INDEX = 60;
const cpPattern = (p: string) => p.replace(/\[\d+\]/g, '[]');
function cpSegs(p: string): (string | number)[] | null {
  const out: (string | number)[] = [];
  for (const part of p.split('.')) {
    const m = /^([A-Za-z][A-Za-z0-9]*)((?:\[\d{1,2}\])*)$/.exec(part);
    if (!m) return null;
    out.push(m[1]);
    for (const x of m[2].match(/\d+/g) || []) { const n = Number(x); if (n >= CP_MAX_INDEX) return null; out.push(n); }
  }
  return out;
}
// 日本時間の「2026-12-24T12:00」→ UTC の「2026-12-24T03:00:00Z」
export function cpJstToUtc(v: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(v);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5], +(m[6] || 0));
  const d = new Date(t);
  if (isNaN(t) || d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2100) return null;
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}
function cpValue(def: [string, number, string[] | 0, number, string], raw: unknown): { ok: true; v: unknown } | { ok: false; why: string } {
  const [t, max, enm, dp] = def;
  const s = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n').trim();
  if (t === 'number' || t === 'integer') {
    const x = s.replace(/[,\s]/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(x)) return { ok: false, why: '数字ではありません' };
    const n = Number(x);
    if (t === 'integer' && !Number.isInteger(n)) return { ok: false, why: '整数ではありません' };
    if (dp >= 0 && (x.split('.')[1] || '').length > dp) return { ok: false, why: '小数は ' + dp + ' 桁までです' };
    return { ok: true, v: n };
  }
  if (t === 'boolean') {
    if (s === 'true' || s === 'false') return { ok: true, v: s === 'true' };
    return { ok: false, why: 'はい／いいえで選んでください' };
  }
  if (t === 'datetime') { const u = cpJstToUtc(s); return u ? { ok: true, v: u } : { ok: false, why: '日時の形が違います' }; }
  if (t === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(s) ? { ok: true, v: s } : { ok: false, why: '日付の形が違います' };
  if (t === 'list') {
    const a = s.split(/[\s,、]+/).filter(Boolean);
    if (a.length > 6) return { ok: false, why: '6 つまでです' };
    if (max && a.some((x) => x.length > max)) return { ok: false, why: max + ' 文字までです' };
    return { ok: true, v: a };
  }
  if (enm && !enm.includes(s)) return { ok: false, why: '選べる値ではありません' };
  if (max && s.length > max) return { ok: false, why: max + ' 文字までです' };
  if (s.length > 2000) return { ok: false, why: '長すぎます' };
  return { ok: true, v: s };
}
export function validateCpMap(type: string, raw: unknown): { ok: true; items: CpItem[] } | { ok: false; reason: string } {
  if (raw == null) return { ok: true, items: [] };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: '項目の値の形が正しくありません' };
  const defs = CP_FIELDS[type];
  if (!defs) return { ok: false, reason: 'この帳票には項目の値を書けません' };
  const items: CpItem[] = [];
  for (const [path, val] of Object.entries(raw as Record<string, unknown>)) {
    if (val === '' || val == null) continue;
    const pattern = cpPattern(path), def = defs[pattern], segs = cpSegs(path);
    if (!def || !segs) return { ok: false, reason: '帳票に無い項目です：' + path.slice(0, 120) };
    const r = cpValue(def, val);
    if (!r.ok) return { ok: false, reason: def[4] + '：' + r.why };
    if (r.v === '' || (Array.isArray(r.v) && !r.v.length)) continue;
    items.push({ path, segs, value: r.v, label: def[4], pattern });
    if (items.length > CP_MAX_ITEMS) return { ok: false, reason: '項目が多すぎます' };
  }
  return { ok: true, items };
}
const CP_UNIT: Record<string, string> = { weight: 'KGM', mass: 'KGM', volume: 'MTQ', temperature: 'CEL' };
export function applyCpToReport(obj: unknown, type: string, items: CpItem[], ctnNos: string[] = []): { body: Record<string, unknown>; changed: string[] } {
  const body = (obj && typeof obj === 'object' && !Array.isArray(obj)) ? JSON.parse(JSON.stringify(obj)) as Record<string, unknown> : {};
  const changed: string[] = [];
  const t = REPORT_TYPES[type], defs = CP_FIELDS[type] || {};
  const ctnList = t && t.ctnAll && t.ctnList ? t.ctnAll + '.' + t.ctnList : '';
  const extra = new Map<number, number>();   // 船積依頼書：画面の行 i（コンテナ番号なし）→ 帳票の並びの位置
  const fmtIdx = (segs: (string | number)[]) => segs.map((x) => typeof x === 'number' ? '[' + (x + 1) + ']' : x).join('.');
  for (const it of items) {
    let cur: Record<string, unknown> | unknown[] = body;
    let segs = it.segs.slice(), tail = '';
    // コンテナの並び：番号 i → コンテナ番号で合わせる（船積依頼書のとき）
    if (type === 'si' && ctnList && it.pattern.startsWith(ctnList + '[]') && typeof segs[2] === 'number') {
      const all = (body[t.ctnAll as string] && typeof body[t.ctnAll as string] === 'object') ? body[t.ctnAll as string] as Record<string, unknown> : (body[t.ctnAll as string] = {}) as Record<string, unknown>;
      const list = Array.isArray(all[t.ctnList as string]) ? all[t.ctnList as string] as Record<string, unknown>[] : (all[t.ctnList as string] = []) as Record<string, unknown>[];
      const i = segs[2] as number, no = ctnNos[i];
      let k = no ? list.findIndex((x) => cleanNo(repGv(x, 'container.containerNo')).replace(/ /g, '') === no) : -1;
      if (k < 0 && no) { list.push({ container: { containerNo: no } }); k = list.length - 1; }
      if (k < 0) { if (!extra.has(i)) { list.push({}); extra.set(i, list.length - 1); } k = extra.get(i) as number; }
      segs = [segs[0], segs[1], k].concat(segs.slice(3));
      tail = no ? '（' + no + '）' : '';
    }
    for (let j = 0; j < segs.length - 1; j++) {
      const s = segs[j], nextIsIdx = typeof segs[j + 1] === 'number';
      const holder = cur as Record<string, unknown> & unknown[];
      let nx = (holder as Record<string | number, unknown>)[s as string];
      if (nextIsIdx) { if (!Array.isArray(nx)) { nx = []; (holder as Record<string | number, unknown>)[s as string] = nx; } }
      else if (!nx || typeof nx !== 'object' || Array.isArray(nx)) { nx = {}; (holder as Record<string | number, unknown>)[s as string] = nx; }
      if (Array.isArray(nx) && typeof segs[j + 1] === 'number') { while (nx.length <= (segs[j + 1] as number)) nx.push(typeof segs[j + 2] === 'number' ? [] : {}); }
      cur = nx as Record<string, unknown>;
    }
    const last = segs[segs.length - 1] as string, holder = cur as Record<string, unknown>;
    const before = holder[last];
    if (JSON.stringify(before ?? '') !== JSON.stringify(it.value)) {
      holder[last] = it.value;
      const b = before === undefined || before === null || before === '' ? '（空）' : siShort(Array.isArray(before) ? before.join(' ') : before);
      const a = siShort(Array.isArray(it.value) ? (it.value as unknown[]).join(' ') : it.value);
      const idx = it.segs.some((x) => typeof x === 'number') ? '［' + it.segs.filter((x) => typeof x === 'number').map((x) => (x as number) + 1).join('-') + '］' : '';
      changed.push(it.label + idx + tail + '：' + b + ' → ' + a);
    }
    // 単位が空なら決まった単位を入れる
    const unitKey = CP_UNIT[last];
    if (unitKey && typeof it.value === 'number' && (holder.unit == null || holder.unit === '')) {
      const up = it.pattern.replace(/[^.]+$/, 'unit'), ud = defs[up];
      if (ud && (!ud[2] || (ud[2] as string[]).includes(unitKey)) && !items.some((x) => x.pattern === up && fmtIdx(x.segs).replace(/[^.]+$/, '') === fmtIdx(it.segs).replace(/[^.]+$/, ''))) {
        holder.unit = unitKey;
      }
    }
  }
  if (ctnList && t.ctnAll && t.ctnList) {
    const all = body[t.ctnAll] as Record<string, unknown> | undefined;
    if (all && Array.isArray(all[t.ctnList]) && !items.some((x) => x.pattern === t.ctnAll + '.totalNumberOfContainers')) all.totalNumberOfContainers = (all[t.ctnList] as unknown[]).length;
  }
  return { body, changed };
}
