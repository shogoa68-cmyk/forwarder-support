// ============================================================
// 📤 案件のチャットからメールを送る Edge Function（Supabase / Deno）＝メール連携・送信（2026-12）
//
// 役目：ログイン中のチームメンバーが、案件のチャット（💬）から社外へメールを送る。
//   ・送信元はメンバーごとの名前（表 ops_mail_senders）＝ "山田（JCT）" <yamada@<受け取り用ドメイン>>
//   ・返信先（Reply-To）は、その案件のアドレス c-<合言葉>@<ドメイン>＝相手の返事はそのままチャットに入る（ops-mail-in）
//   ・送ったメールはチャットに kind='sent' で残す（直せない・消せない）
//   ・🏢 チームの設定 app_settings 'mail_brand'（会社名・署名と案内文・本人の会社アドレスを CC）があれば、名前に会社名を足し、
//     本文の後ろに署名と案内文を付け、本人の会社アドレス（ops_mail_senders.cc_addr）を CC に入れる（受け取った人が不審に思わないように・2026-12）
//     archive（チームのバックアップのアドレス）があれば、送ったメールの写しを BCC で送る（相手には見えない・2026-12）
//   ・送信サービスは Resend（https://resend.com）。鍵は秘密の設定 RESEND_API_KEY（リポジトリには絶対に書かない）
//   ・1 日（24 時間）に送れる数に上限（宛先の数で数える・既定はチーム 90・1 人 40＝OPS_SEND_DAY_TEAM／OPS_SEND_DAY_MEMBER）
//   ・止めるときは OPS_MAIL_SEND=0
//
// 受けるもの：POST JSON { target, to, cc, bcc?（2026-12）, subject, body（文字だけの版）, html?（書式つきの本文・2026-12＝サーバーでもう一度きれいにする）, re?（返信するメールのチャットの id）,
//   quote?（true＝返信元のメールと前のやりとりを引用して付ける・2026-12）, lang?（'en'＝署名・引用の見出し・要点を英語で・2026-12）, files?（📎 添付・2026-12）：[{ k:'up', p:'out/<案件>/<id>/<名前>', n:元の名前 } | { k:'mail', id:届いたメールの行, i:何番目 }] }
//   添付は保存領域 ops-mail から期限つきのリンクを作って Resend に渡す（Resend がそこから取り出す）。7 日で ops-mail-in が消す
//   ブラウザから呼ぶ（JWT の確認はオン）。呼べる画面の場所は OPS_MAIL_SEND_ORIGINS（無ければ AI_OCR_ALLOWED_ORIGINS と同じ）
// 必要な設定：RESEND_API_KEY／（任意）OPS_MAIL_DOMAIN（既定 fsupport-jct-ops.com）
//   ※ SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY は Supabase が自動で渡す
// 表の作成は docs/sql/ops-mail.sql（④）。手順は docs/メール連携-案件チャット.md
// ============================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { applyBrand, langOf, QUOTE_MAX, type SelfMail, attTotalErr, buildHtmlMail, buildQuote, DIGEST_FETCH, withQuote, checkAtts, checkSend, dayLeft, DAY_MEMBER, DAY_TEAM, fromHeader, mailFileAlive, newMessageId, providerErr, resendPayload, safeName, sentRow, targetDir, withFooter } from './logic.ts';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
const BUCKET = 'ops-mail';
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
  const lang = langOf(input && input.lang);   // 🌐 'en'＝署名・案内文・引用の見出し・要点を英語に（2026-12）
  if (chk.err) return fail(req, 400, chk.err, chk.bad ? { bad: chk.bad } : {});

  // 送信元の名前（メンバーごと）・案件のアドレス
  // （cc_addr＝本人の会社アドレス・2026-12。列がまだ無い間は名前とアドレスだけで送る）
  let [{ data: snd, error: se }, { data: box, error: be }, { data: brs }] = await Promise.all([
    admin.from('ops_mail_senders').select('local,name,cc_addr').eq('email', me).limit(1),
    admin.from('ops_mailboxes').select('token,active').eq('target', target).limit(1),
    admin.from('app_settings').select('value').eq('key', 'mail_brand').limit(1),   // 読めなければ（権限がまだ）今までどおり
  ]);
  if (se && /cc_addr/.test(String(se.message || ''))) ({ data: snd, error: se } = await admin.from('ops_mail_senders').select('local,name').eq('email', me).limit(1));
  if (se || be) { log({ event: 'send_lookup_failed', message: String((se || be)!.message).slice(0, 200) }); return fail(req, 500, 'db'); }
  const s: any = (snd || [])[0], b = (box || [])[0];
  if (!s) return fail(req, 400, 'no_sender');
  if (!b || !b.active) return fail(req, 400, 'no_box');
  // 🏢 相手に見える名前に会社名・本人の会社アドレスを CC・本文の後ろに署名と案内文
  const fromAddr = s.local + '@' + domain;
  chk.bcc = chk.bcc.filter((x) => !chk.cc.includes(x) && !chk.to.includes(x));
  const br = applyBrand({ brand: (brs || [])[0] && (brs as any[])[0].value, name: s.name, ccAddr: s.cc_addr, fromAddr, to: chk.to, cc: chk.cc, bcc: chk.bcc, ownDomain: domain, lang });
  chk.cc = br.cc;
  chk.bcc = chk.bcc.filter((x) => !chk.cc.includes(x));   // 自動で CC に入った本人の会社アドレスは BCC から外す
  // 📥 送ったメールの写し（BCC）をチームのバックアップ（Outlook など）へ＝相手には見えない。1 日の上限の数には数えない（2026-12）
  const sendBcc = br.archive ? chk.bcc.concat([br.archive]) : chk.bcc;

  // 返信のとき：元のメールの Message-ID と件名
  // ↩ 前のメールの引用（quote が true のとき・2026-12）：返信元のメールと、それより前のやりとり（行頭「> 」）。チャットには本文だけ残す
  let inReplyTo = '', re = '', quote = '';
  if (input.re) {
    const { data: orig } = await admin.from('ops_chat').select('id,kind,mid,mail,body,created_at').eq('id', String(input.re)).eq('target', target).limit(1);
    const o: any = (orig || [])[0];
    if (o) {
      re = o.id; inReplyTo = String(o.mid || '');
      if (input.quote === true && o.kind === 'mail') {
        let older: any[] = [];
        if (o.mail && !String(o.mail.quoted || '').trim() && o.mail.qdrop) {
          const { data: ol } = await admin.from('ops_chat').select('id,kind,mail,body,ai,created_at').eq('target', target).in('kind', ['mail', 'sent']).lt('created_at', o.created_at).order('created_at', { ascending: false }).limit(DIGEST_FETCH);
          older = ol || [];
        }
        // 🏢 自社のアドレス（own_mail・チームのログイン・各自の会社アドレス）は「相手」に数えない（2026-12）
        let self: SelfMail | undefined;
        if (older.length) {
          const [{ data: om }, { data: tm }, { data: sm }] = await Promise.all([
            admin.from('app_settings').select('value').eq('key', 'own_mail').limit(1),
            admin.from('allowed_emails').select('email').limit(500),
            admin.from('ops_mail_senders').select('email,cc_addr').limit(500),
          ]);
          const ov: any = ((om || [])[0] || {}).value || {};
          const addrs = ([] as string[]).concat(Array.isArray(ov.addrs) ? ov.addrs : [], (tm || []).map((x: any) => x.email), (sm || []).flatMap((x: any) => [x.email, x.cc_addr]), [me]).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
          self = { domains: Array.isArray(ov.domains) ? ov.domains : [], addrs };
        }
        quote = buildQuote(o, older, domain, QUOTE_MAX, lang, self);
      }
    }
  }

  // 1 日に送れる数
  const n = chk.to.length + chk.cc.length + chk.bcc.length;
  const since = new Date(Date.now() - 86400000).toISOString();
  const { data: recent } = await admin.from('ops_chat').select('created_by,mail').eq('kind', 'sent').gte('created_at', since).limit(1000);
  const lim = dayLeft(recent || [], me, n, Number(env('OPS_SEND_DAY_TEAM')) || DAY_TEAM, Number(env('OPS_SEND_DAY_MEMBER')) || DAY_MEMBER);
  if (!lim.ok) return fail(req, 429, lim.why);

  // 📎 添付：画面が置いたファイルは、本当にそこにあるか・大きさを保存領域で確かめる。届いた添付は、まだ残っているものだけ
  const ac = checkAtts(input.files, target);
  if (ac.err) return fail(req, 400, ac.err);
  const files: { n: string; s: number; t: string; p: string }[] = [];
  if (ac.up.length) {
    const { data: objs, error: le } = await admin.storage.from(BUCKET).list(ac.dir, { limit: 100 });
    if (le) { log({ event: 'send_att_lookup_failed', message: String(le.message).slice(0, 200) }); return fail(req, 500, 'db'); }
    for (const u of ac.up) {
      const o: any = (objs || []).find((x: any) => x && x.name === u.p.slice(ac.dir.length + 1));
      if (!o) return fail(req, 400, 'att_missing', { name: u.n });
      files.push({ n: u.n, s: Number(o.metadata && o.metadata.size) || 0, t: String((o.metadata && o.metadata.mimetype) || 'application/octet-stream').slice(0, 100), p: u.p });
    }
  }
  const fwd: number[] = [];   // 届いた添付（写す）の files の位置
  if (ac.mail.length) {
    const ids = [...new Set(ac.mail.map((x) => x.id))];
    const { data: ms, error: me2 } = await admin.from('ops_chat').select('id,mail,files_gone,created_at').eq('target', target).eq('kind', 'mail').in('id', ids);
    if (me2) { log({ event: 'send_att_lookup_failed', message: String(me2.message).slice(0, 200) }); return fail(req, 500, 'db'); }
    // 📌 札を付けて残している添付（表が無い・読めないときは今までどおり 7 日まで）
    const kept = new Set<string>();
    { const { data: kd } = await admin.from('ops_mail_docs').select('chat_id,fidx').in('chat_id', ids).is('removed_at', null).limit(500);
      for (const d of (kd || []) as any[]) kept.add(d.chat_id + ':' + d.fidx); }
    for (const r of ac.mail) {
      const row: any = (ms || []).find((x: any) => x.id === r.id);
      const f = row && mailFileAlive(row, Date.now(), kept.has(r.id + ':' + r.i), r.i) && row.mail && Array.isArray(row.mail.files) ? row.mail.files[r.i] : null;
      if (!f || !f.p) return fail(req, 400, 'att_missing', f && f.n ? { name: String(f.n) } : {});
      fwd.push(files.length);
      files.push({ n: String(f.n || 'file').slice(0, 200), s: Number(f.s) || 0, t: String(f.t || 'application/octet-stream').slice(0, 100), p: String(f.p) });
    }
  }
  const te = attTotalErr(files);
  if (te) return fail(req, 400, te);

  const uuid = crypto.randomUUID();
  const mid = newMessageId(uuid, domain);
  const subject = chk.subject;
  let attachments: { filename: string; path: string }[] = [];
  if (files.length) {
    // 届いた添付は、送るメールの場所へ写す（送った日から 7 日残す）。写せなければ元の場所のまま
    for (const k of fwd) {
      const to = 'out/' + targetDir(target) + '/' + uuid + '/' + (k + 1) + '_' + safeName(files[k].n.replace(/[\\/]/g, '_'));
      const { error: ce } = await admin.storage.from(BUCKET).copy(files[k].p, to);
      if (!ce) files[k].p = to; else log({ event: 'send_att_copy_failed', message: String(ce.message).slice(0, 200) });
    }
    const { data: su, error: ue } = await admin.storage.from(BUCKET).createSignedUrls(files.map((f) => f.p), 900);
    if (ue || !su || su.length !== files.length || su.some((x: any) => !x || !x.signedUrl)) { log({ event: 'send_att_url_failed', message: String(ue && ue.message || '').slice(0, 200) }); return fail(req, 500, 'att_url'); }
    attachments = files.map((f, k) => ({ filename: f.n, path: (su as any[])[k].signedUrl }));
  }
  const html = chk.html ? buildHtmlMail({ html: chk.html, foot: br.foot, quote }) : '';
  const payload = resendPayload({ from: fromHeader(br.name, s.local, domain), to: chk.to, cc: chk.cc, bcc: sendBcc, html, replyTo: 'c-' + b.token + '@' + domain, subject, text: withQuote(withFooter(chk.body, br.foot), quote), messageId: mid, inReplyTo, attachments });
  let pid = '';
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Idempotency-Key': mid.slice(1, -1) }, body: JSON.stringify(payload) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const code = providerErr(r.status, j); log({ event: 'send_provider_failed', status: r.status, code, name: String(j && j.name || '').slice(0, 60) }); return fail(req, 502, code); }
    pid = String(j && j.id || '');
  } catch (e) { log({ event: 'send_provider_failed', message: String((e as Error)?.message ?? e).slice(0, 200) }); return fail(req, 502, 'provider_failed'); }

  const row = sentRow({ target, by: me, fromAddr, fromName: br.name, to: chk.to, cc: chk.cc, bcc: chk.bcc, html: chk.html, subject, body: chk.body, mid, re, pid, nowIso: new Date().toISOString(), files, foot: br.foot, addCc: br.addCc, archive: br.archive, quoted: quote, lang });
  const { data: ins, error: ie } = await admin.from('ops_chat').insert(row).select('id,kind,body,mail,created_by,created_at');
  if (ie) { log({ event: 'send_store_failed', message: String(ie.message).slice(0, 200) }); return json(req, { ok: true, stored: false }); }   // 送れてはいる
  log({ event: 'mail_sent', n, bcc: chk.bcc.length, html: !!html, team: lim.team + n, files: files.length, brand: !!br.foot, autoCc: !!br.addCc, archive: !!br.archive, quote: quote.length });
  // ✓ 返信した → 元のメールに「対応した」を記録（まだ記録が無いときだけ・列が無い間は何もしない）
  if (re) {
    const h = { by: me, at: new Date().toISOString(), how: 'reply' };
    const { error: he } = await admin.from('ops_chat').update({ handled: h, urgent_ack: h }).eq('id', re).eq('kind', 'mail').is('handled', null);
    if (he) log({ event: 'send_handled_failed', message: String(he.message).slice(0, 200) });
  }
  return json(req, { ok: true, row: (ins || [])[0] || null, left: { team: (Number(env('OPS_SEND_DAY_TEAM')) || DAY_TEAM) - lim.team - n, mine: (Number(env('OPS_SEND_DAY_MEMBER')) || DAY_MEMBER) - lim.mine - n } });
});
