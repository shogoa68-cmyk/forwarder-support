// ============================================================
// ✉️ Cloudflare Email Worker：案件のアドレス（c-<合言葉>@<受け取り用ドメイン>）に届いたメールを、
//    Supabase の Edge Function「ops-mail-in」へ元の形のまま渡す（メール連携・第 1 段）。
//
// 置き方（くわしくは docs/メール連携-案件チャット.md）
//   1) Cloudflare のダッシュボード → Workers & Pages → 作成 → このファイルの中身を貼り付けて保存（Deploy）
//   2) その Worker の「設定 → 変数とシークレット」に次の 2 つ（＋任意で 1 つ）を入れる
//        FUNCTION_URL   … https://<プロジェクト>.supabase.co/functions/v1/ops-mail-in
//        MAIL_IN_SECRET … 長いランダムな文字（Supabase の Secrets の OPS_MAIL_SECRET と同じ値）※「シークレット」で入れる
//        FALLBACK_TO    … （任意）渡せなかったときに転送する、確認済みのメールアドレス
//        COPY_TO        … （任意）届いたメールの写しを、いつも転送するアドレス（Outlook などのバックアップ・2026-12）
//                         ※ FALLBACK_TO・COPY_TO は、Email Routing の「宛先アドレス」で確認（届いたメールのリンクを押す）を済ませたものだけ使える
//                         ※ 相手がそのアドレスを宛先・CC に入れていたメールは、同じものが 2 通届かないよう転送しない
//                         ※ 転送した写しには見出し X-Fsupport-Copy: case-mail を付ける（Outlook の仕分けルールに使える）
//   3) メールのドメイン → Email Routing → ルーティングルール → 「すべてのアドレス（キャッチオール）」の動作を
//      「Worker に送信」にして、この Worker を選ぶ
//
// ここでは中身を読まない（読み取り・案件探し・保存は Edge Function 側）。署名＝HMAC-SHA256（logic.ts signText と同じ文）
// ============================================================
const MAX_RAW_BYTES = 15 * 1024 * 1024;   // これを超えるメールは頭の部分だけ送る（Edge Function 側で「途中まで」の印）

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function hmacHex(secret, text) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}

// 見出し（To・Cc）にそのアドレスがもう入っているか（大文字・小文字は区別しない）
function listedIn(headerText, addr) {
  const a = String(addr || '').trim().toLowerCase();
  if (!a) return false;
  const found = String(headerText || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+/g) || [];
  return found.includes(a);
}

export default {
  async email(message, env) {
    // 合言葉の形でない宛先（c-xxxxxxxxxx@…）は、何もしないで終わる
    if (!/^c-[a-z0-9]{10}(\+[^@]*)?@/i.test(String(message.to || ''))) return;
    let raw = await new Response(message.raw).arrayBuffer();
    let trunc = '0';
    if (raw.byteLength > MAX_RAW_BYTES) { raw = raw.slice(0, MAX_RAW_BYTES); trunc = '1'; }
    const ts = String(Math.floor(Date.now() / 1000));
    const to = String(message.to || ''), from = String(message.from || '');
    const bodyHash = hex(await crypto.subtle.digest('SHA-256', raw));
    const sig = await hmacHex(String(env.MAIL_IN_SECRET || ''), [ts, to, from, trunc, bodyHash].join('\n'));
    let ok = false, status = 0;
    for (let i = 0; i < 2 && !ok; i++) {   // 通信の一時的な失敗だけ 1 回やり直す（同じメールは Edge Function 側で 1 件にまとまる）
      try {
        const res = await fetch(env.FUNCTION_URL, {
          method: 'POST',
          headers: { 'content-type': 'message/rfc822', 'x-fwd-ts': ts, 'x-fwd-to': to, 'x-fwd-from': from, 'x-fwd-trunc': trunc, 'x-fwd-signature': sig },
          body: raw,
        });
        status = res.status; ok = res.ok;
        if (!ok && status < 500) break;
      } catch (e) { status = -1; }
    }
    const copyTo = String(env.COPY_TO || '').trim();
    const fallback = String(env.FALLBACK_TO || '').trim();
    if (!ok) {
      console.log(JSON.stringify({ event: 'ops_mail_forward_failed', status }));
      if (fallback && fallback.toLowerCase() !== copyTo.toLowerCase()) { try { await message.forward(fallback); } catch (e) { /* 何もしない */ } }
    }
    // 📥 届いたメールの写しを、チームのバックアップ（Outlook など）へ。アプリに渡せなかったときも送る（2026-12）
    if (copyTo) {
      const hd = message.headers;
      const listed = listedIn([hd.get('to'), hd.get('cc')].join(','), copyTo);
      if (!listed) {
        try { await message.forward(copyTo, new Headers({ 'X-Fsupport-Copy': 'case-mail' })); }
        catch (e) { console.log(JSON.stringify({ event: 'ops_mail_copy_failed', message: String(e && e.message || e).slice(0, 200) })); }
      }
    }
  },
};
