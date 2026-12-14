// ============================================================
// 📤 案件のチャットからメールを送る Edge Function（Supabase / Deno）＝メール連携・送信（2026-12）
//
// 役目：ログイン中のチームメンバーが、案件のチャット（💬）から社外へメールを送る。
//   ・送信元はメンバーごとの名前（表 ops_mail_senders）＝ "山田（JCT）" <yamada@<受け取り用ドメイン>>
//   ・返信先（Reply-To）は、その案件のアドレス c-<合言葉>@<ドメイン>＝相手の返事はそのままチャットに入る（ops-mail-in）
//   ・送ったメールはチャットに kind='sent' で残す（直せない・消せない）
//   ・送信サービスは Resend（https://resend.com）。鍵は秘密の設定 RESEND_API_KEY（リポジトリには絶対に書かない）
//   ・1 日（24 時間）に送れる数に上限（宛先の数で数える・既定はチーム 90・1 人 40＝OPS_SEND_DAY_TEAM／OPS_SEND_DAY_MEMBER）
//   ・止めるときは OPS_MAIL_SEND=0
//
// 受けるもの：POST JSON { target, to, cc, subject, body, re?（返信するメールのチャットの id） }
//   ブラウザから呼ぶ（JWT の確認はオン）。呼べる画面の場所は OPS_MAIL_SEND_ORIGINS（無ければ AI_OCR_ALLOWED_ORIGINS と同じ）
// 必要な設定：RESEND_API_KEY／（任意）OPS_MAIL_DOMAIN（既定 fsupport-jct-ops.com）
//   ※ SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY は Supabase が自動で渡す
// 表の作成は docs/sql/ops-mail.sql（④）。手順は docs/メール連携-案件チャット.md
// ============================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { checkSend, dayLeft, DAY_MEMBER, DAY_TEAM, fromHeader, newMessageId, providerErr, resendPayload, sentRow } from './logic.ts';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
const env = (k: string) => (Deno.env.get(k) || '').trim();

function corsFor(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const list = (env('OPS_MAIL_SEND_ORIGINS') || env('AI_OCR_ALLOWED_ORIGINS')).split(',').map((x) => x.trim().replace(/^["'“”]+|["'“”]+$/g, '').replace(/\/+$/, '')).filter(Boolean);
  const ok = !!origin && (list.length ? list.includes(origin) : /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
  return { 'Access-Control-Allow-Origin': ok ? origin : 'null', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin' };
}
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsFor(req), 'Content-Type': 'application/json' } });
const fail = (req: Request, status: number, code: string, extra: Record<string, unknown> = {}) => json(req, { ok: false, error: code, ...extra }, status);
const log = (o: Record<string, unknown>) => console.log(JSON.stringify(o));

// 本人確認：ログイン中のチームメンバーか
async function authUser(req: Request): Promise<string> {
  const auth = req.headers.get('authorization') ?? '';
  if (!auth.toLowerCase().startsWith('bearer ')) return '';
  const uc = createClient(SB_URL, SB_ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data, error } = await uc.auth.getUser(auth.slice(7));
  if (error || !data?.user?.email) return '';
  const { data: isMember, error: e2 } = await uc.rpc('is_team_member');
  if (e2 || isMember !== true) return '';
  return data.user.email.toLowerCase();
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsFor(req) });
  if (req.method !== 'POST') return fail(req, 405, 'method');
  if (env('OPS_MAIL_SEND') === '0') return fail(req, 503, 'off');
  const key = env('RESEND_API_KEY');
  if (!key) return fail(req, 503, 'not_configured');
  const domain = (env('OPS_MAIL_DOMAIN') || 'fsupport-jct-ops.com').toLowerCase();

  const me = await authUser(req);
  if (!me) return fail(req, 401, 'auth');
  let input: any;
  try { input = await req.json(); } catch (_e) { return fail(req, 400, 'bad_json'); }
  const target = String(input && input.target || '');
  if (!/^(q|j):[^\s]{1,190}$/.test(target)) return fail(req, 400, 'bad_target');
  const chk = checkSend(input, domain);
  if (chk.err) return fail(req, 400, chk.err, chk.bad ? { bad: chk.bad } : {});

  // 送信元の名前（メンバーごと）・案件のアドレス
  const [{ data: snd, error: se }, { data: box, error: be }] = await Promise.all([
    admin.from('ops_mail_senders').select('local,name').eq('email', me).limit(1),
    admin.from('ops_mailboxes').select('token,active').eq('target', target).limit(1),
  ]);
  if (se || be) { log({ event: 'send_lookup_failed', message: String((se || be)!.message).slice(0, 200) }); return fail(req, 500, 'db'); }
  const s = (snd || [])[0], b = (box || [])[0];
  if (!s) return fail(req, 400, 'no_sender');
  if (!b || !b.active) return fail(req, 400, 'no_box');

  // 返信のとき：元のメールの Message-ID と件名
  let inReplyTo = '', re = '';
  if (input.re) {
    const { data: orig } = await admin.from('ops_chat').select('id,mid,mail').eq('id', String(input.re)).eq('target', target).limit(1);
    const o = (orig || [])[0];
    if (o) { re = o.id; inReplyTo = String(o.mid || ''); }
  }

  // 1 日に送れる数
  const n = chk.to.length + chk.cc.length;
  const since = new Date(Date.now() - 86400000).toISOString();
  const { data: recent } = await admin.from('ops_chat').select('created_by,mail').eq('kind', 'sent').gte('created_at', since).limit(1000);
  const lim = dayLeft(recent || [], me, n, Number(env('OPS_SEND_DAY_TEAM')) || DAY_TEAM, Number(env('OPS_SEND_DAY_MEMBER')) || DAY_MEMBER);
  if (!lim.ok) return fail(req, 429, lim.why);

  const fromAddr = s.local + '@' + domain;
  const mid = newMessageId(crypto.randomUUID(), domain);
  const subject = chk.subject;
  const payload = resendPayload({ from: fromHeader(s.name, s.local, domain), to: chk.to, cc: chk.cc, replyTo: 'c-' + b.token + '@' + domain, subject, text: chk.body, messageId: mid, inReplyTo });
  let pid = '';
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Idempotency-Key': mid.slice(1, -1) }, body: JSON.stringify(payload) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const code = providerErr(r.status, j); log({ event: 'send_provider_failed', status: r.status, code, name: String(j && j.name || '').slice(0, 60) }); return fail(req, 502, code); }
    pid = String(j && j.id || '');
  } catch (e) { log({ event: 'send_provider_failed', message: String((e as Error)?.message ?? e).slice(0, 200) }); return fail(req, 502, 'provider_failed'); }

  const row = sentRow({ target, by: me, fromAddr, fromName: s.name, to: chk.to, cc: chk.cc, subject, body: chk.body, mid, re, pid, nowIso: new Date().toISOString() });
  const { data: ins, error: ie } = await admin.from('ops_chat').insert(row).select('id,kind,body,mail,created_by,created_at');
  if (ie) { log({ event: 'send_store_failed', message: String(ie.message).slice(0, 200) }); return json(req, { ok: true, stored: false }); }   // 送れてはいる
  log({ event: 'mail_sent', n, team: lim.team + n });
  // ✓ 返信した → 元のメールに「対応した」を記録（まだ記録が無いときだけ・列が無い間は何もしない）
  if (re) {
    const h = { by: me, at: new Date().toISOString(), how: 'reply' };
    const { error: he } = await admin.from('ops_chat').update({ handled: h, urgent_ack: h }).eq('id', re).eq('kind', 'mail').is('handled', null);
    if (he) log({ event: 'send_handled_failed', message: String(he.message).slice(0, 200) });
  }
  return json(req, { ok: true, row: (ins || [])[0] || null, left: { team: (Number(env('OPS_SEND_DAY_TEAM')) || DAY_TEAM) - lim.team - n, mine: (Number(env('OPS_SEND_DAY_MEMBER')) || DAY_MEMBER) - lim.mine - n } });
});
