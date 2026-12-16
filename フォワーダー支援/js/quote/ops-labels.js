/* 🏷 差出人のラベル（2026-12・チームで共有・ユーザーの選択「チームみんなで共有」）
 *   マスターとは別に、アドレスか @ドメインに自由な言葉の札（「決裁者」「経理」「通関担当」など。相手を評価・否定する言葉は付けない）を付ける。
 *   表 ops_mail_labels（docs/sql/ops-mail.sql ⑭・addr＝アドレス（小文字）か '@ドメイン'・label・color）。
 *   画面の表示だけ（AI・受け口の関数は読まない）。表が無いときは何も出さない。
 *   窓口：window.OpsLabels = { load, of, chipsHtml, btnHtml, names, open, close, ready, missing }
 *   変わったら document に 'opslabels' を送る（ops-mail.js・mail-addr.js が描き直す）。
 */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const client = () => (typeof window.cloudGetClient === 'function' ? window.cloudGetClient() : null);
  const toast = (m, t) => { if (typeof window.quoteShowToast === 'function') window.quoteShowToast(m, t || 'success', 3000); };
  const norm = a => String(a || '').trim().toLowerCase();
  const domOf = a => { const m = /@([^@\s>]+)$/.exec(norm(a)); return m ? m[1] : ''; };
  const isFree = d => !d || !!(window.OpsSender && window.OpsSender.FREE && window.OpsSender.FREE.has(d));
  const isMissing = e => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /(does not exist|Could not find)/i.test(e.message || ''));
  const canWrite = () => window._myRole !== 'viewer';
  const COLORS = [['gray', '灰'], ['red', '赤'], ['orange', '橙'], ['green', '緑'], ['blue', '青'], ['purple', '紫']];
  const MAXLEN = 20;
  // 相手の方を評価・否定する言葉は付けない（2026-12 ユーザーの判断：社外に出ると大問題になるため）
  const BAD_RE = /(遅い|遅れ|おそい|要注意|注意人物|ＮＧ|\bNG\b|ブラック|危険|危ない|怪しい|あやしい|面倒|めんどう|厄介|やっかい|しつこい|うるさい|クレーマー|クレーム多|無能|使えない|ルーズ|いい加減|適当|ダメ|だめ|駄目|最悪|嫌い|苦手|失礼|横柄|怒りっぽ|気難し|信用でき|信頼でき|不誠実|嘘|うそつき|問題あり|問題児|要警戒|警戒|tricky|difficult|slow|rude|lazy|bad)/i;
  const isBad = l => BAD_RE.test(String(l || ''));

  const st = { rows: [], by: new Map(), loaded: false, missing: false, loading: null, at: 0, pop: null };

  function index() {
    st.by = new Map();
    st.rows.forEach(r => { const k = norm(r.addr); if (!st.by.has(k)) st.by.set(k, []); st.by.get(k).push(r); });
  }
  function changed() { try { document.dispatchEvent(new CustomEvent('opslabels')); } catch (e) { /* 古いブラウザ */ } }

  async function load(force) {
    const c = client();
    if (!c) return [];
    if (st.loading) return st.loading;
    if (!force && st.loaded && Date.now() - st.at < 60000) return st.rows;
    st.loading = (async () => {
      const r = await c.from('ops_mail_labels').select('id,addr,label,color,created_by,created_at').order('created_at', { ascending: true }).limit(5000);
      if (r.error) { st.missing = isMissing(r.error); st.rows = []; }
      else { st.missing = false; st.rows = r.data || []; }
      st.loaded = true; st.at = Date.now(); index();
      return st.rows;
    })();
    try { return await st.loading; } finally { st.loading = null; changed(); }
  }

  // このアドレスに付いているラベル（アドレスそのもの → @ドメイン の順・同じ言葉は 1 つ）
  function of(addr) {
    const a = norm(addr); if (!a) return [];
    const d = domOf(a), seen = new Set(), out = [];
    (st.by.get(a) || []).concat(d && !isFree(d) ? (st.by.get('@' + d) || []) : []).forEach(r => { const k = r.label.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(r); } });
    return out;
  }
  function chipsHtml(addr, opts) {
    const l = of(addr); if (!l.length) return '';
    const max = (opts && opts.max) || 0, shown = max ? l.slice(0, max) : l, more = l.length - shown.length;
    return '<span class="oml-chips">' + shown.map(r => '<span class="oml-chip is-' + esc(r.color || 'gray') + '" title="' + esc('🏷 ' + r.label + (r.addr.charAt(0) === '@' ? '（' + r.addr + ' の人みんな）' : '') + (r.created_by ? ' ・ ' + r.created_by + ' が付けた' : '')) + '">' + esc(r.label) + '</span>').join('') +
      (more > 0 ? '<span class="oml-chip is-more" title="ほかに ' + more + ' 個">+' + more + '</span>' : '') + '</span>';
  }
  function btnHtml(addr) {
    if (!st.loaded || st.missing || !norm(addr)) return '';
    return '<button type="button" class="oml-add" data-oml="open" data-addr="' + esc(norm(addr)) + '" title="この差出人にラベルを付ける（チームで共有）" aria-label="ラベルを付ける">🏷' + (of(addr).length ? '' : ' ＋') + '</button>';
  }
  // チームで使っているラベルの言葉（多い順）と、その色
  function names() {
    const M = new Map();
    st.rows.forEach(r => { const k = r.label; const x = M.get(k) || { label: k, color: r.color, n: 0 }; x.n++; M.set(k, x); });
    return [...M.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'ja'));
  }

  // ---- 付ける・外す ----
  async function add(key, label, color) {
    const c = client(); if (!c) return false;
    label = String(label || '').replace(/\s+/g, ' ').trim().slice(0, MAXLEN);
    if (!label) { toast('ラベルの言葉を入れてください', 'error'); return false; }
    if (isBad(label)) { toast('相手の方を評価・否定する言葉は付けられません。「決裁者」「経理」など、役割や担当の言葉にしてください', 'error'); return false; }
    const { error } = await c.from('ops_mail_labels').upsert({ addr: key, label, color: color || 'gray' }, { onConflict: 'addr,label' });
    if (error) { toast('付けられませんでした：' + (error.message || error.code), 'error'); return false; }
    await load(true); return true;
  }
  async function remove(id) {
    const c = client(); if (!c) return false;
    const { error } = await c.from('ops_mail_labels').delete().eq('id', id);
    if (error) { toast('外せませんでした：' + (error.message || error.code), 'error'); return false; }
    await load(true); return true;
  }

  // ---- 小窓 ----
  function popHtml(addr) {
    const a = norm(addr), d = domOf(a), free = isFree(d), sc = (st.pop && st.pop.sc) || 'addr', col = (st.pop && st.pop.color) || 'gray';
    const mine = (st.by.get(a) || []).concat(!free ? (st.by.get('@' + d) || []) : []);
    const list = mine.length ? '<ul class="oml-list">' + mine.map(r => '<li><span class="oml-chip is-' + esc(r.color) + '">' + esc(r.label) + '</span>' +
      (r.addr.charAt(0) === '@' ? '<small>' + esc(r.addr) + ' の人みんな</small>' : '<small>このアドレス</small>') +
      (r.created_by ? '<small class="oml-by">' + esc(String(r.created_by).split('@')[0]) + '</small>' : '') +
      (canWrite() ? '<button type="button" class="oml-x" data-oml="del" data-id="' + esc(r.id) + '" title="このラベルを外す" aria-label="' + esc(r.label + ' を外す') + '">✕</button>' : '') + '</li>').join('') + '</ul>'
      : '<p class="oml-none">まだラベルはありません。</p>';
    const used = new Set(mine.map(r => r.label));
    const sug = names().filter(x => !used.has(x.label)).slice(0, 8);
    const form = !canWrite() ? '<p class="oml-none">見るだけの権限のため、ラベルは付けられません。</p>' :
      '<div class="oml-form">' +
        '<input type="text" id="omlIn" maxlength="' + MAXLEN + '" placeholder="例：決裁者・経理・通関担当・ブッキング窓口" aria-label="ラベルの言葉" autocomplete="off">' +
        (sug.length ? '<div class="oml-sug"><small>よく使う：</small>' + sug.map(x => '<button type="button" class="oml-chip is-' + esc(x.color) + '" data-oml="sug" data-l="' + esc(x.label) + '" data-c="' + esc(x.color) + '">' + esc(x.label) + '</button>').join('') + '</div>' : '') +
        '<div class="oml-cols" role="radiogroup" aria-label="色">' + COLORS.map(([k, t]) => '<button type="button" class="oml-col is-' + k + (k === col ? ' is-on' : '') + '" data-oml="col" data-c="' + k + '" role="radio" aria-checked="' + (k === col) + '" title="' + t + '" aria-label="' + t + '"></button>').join('') + '</div>' +
        (free ? '' : '<div class="oml-sc"><label><input type="radio" name="omlSc" value="addr"' + (sc === 'addr' ? ' checked' : '') + '> このアドレスだけ</label><label><input type="radio" name="omlSc" value="dom"' + (sc === 'dom' ? ' checked' : '') + '> @' + esc(d) + ' の人みんな</label></div>') +
        '<div class="oml-acts"><button type="button" class="oml-ok" data-oml="save">付ける</button><button type="button" class="oml-link" data-oml="close">閉じる</button></div>' +
      '</div>';
    return '<div class="oml-h"><b>🏷 ラベル</b><code>' + esc(a) + '</code></div>' + list + form +
      '<p class="oml-note">チームのみんなに見えます。マスターとは別で、AI の判定には使いません。</p>' +
      '<p class="oml-warn">⚠ 相手の方を評価・否定する言葉は付けないでください。社外に出ると大きな問題になります。役割や担当の言葉にしましょう。</p>';
  }
  function place(el, anchor) {
    const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    let left = Math.min(Math.max(8, r.left), vw - w - 8), top = r.bottom + 6;
    if (top + h > vh - 8) top = Math.max(8, r.top - h - 6);
    el.style.left = left + 'px'; el.style.top = top + 'px';
  }
  function draw() {
    const P = st.pop; if (!P) return;
    let el = document.getElementById('omlPop');
    if (!el) { el = document.createElement('div'); el.id = 'omlPop'; el.className = 'oml-pop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'ラベル'); document.body.appendChild(el); }
    const keep = document.getElementById('omlIn'), val = keep ? keep.value : (P.val || '');
    el.innerHTML = popHtml(P.addr);
    const inp = document.getElementById('omlIn'); if (inp) { inp.value = val; }
    if (P.anchor && P.anchor.isConnected) place(el, P.anchor); else if (P.rect) { el.style.left = P.rect.left + 'px'; el.style.top = P.rect.top + 'px'; }
  }
  function open(addr, anchor) {
    st.pop = { addr: norm(addr), anchor, sc: 'addr', color: 'gray', val: '' };
    draw();
    const el = document.getElementById('omlPop'); if (el) st.pop.rect = { left: parseFloat(el.style.left), top: parseFloat(el.style.top) };
    const inp = document.getElementById('omlIn'); if (inp) setTimeout(() => inp.focus(), 0);
  }
  function close() { st.pop = null; const el = document.getElementById('omlPop'); if (el) el.remove(); }

  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-oml]');
    const pop = document.getElementById('omlPop');
    if (!b) { if (pop && !pop.contains(e.target)) close(); return; }
    const a = b.dataset.oml;
    if (a === 'open') { e.preventDefault(); e.stopPropagation(); if (st.pop && st.pop.addr === b.dataset.addr) close(); else open(b.dataset.addr, b); return; }
    if (!st.pop) return;
    e.preventDefault(); e.stopPropagation();
    if (a === 'close') close();
    else if (a === 'col') { st.pop.color = b.dataset.c; draw(); }
    else if (a === 'sug') { const i = document.getElementById('omlIn'); if (i) i.value = b.dataset.l; st.pop.color = b.dataset.c || st.pop.color; draw(); }
    else if (a === 'del') { b.disabled = true; if (await remove(b.dataset.id)) { toast('ラベルを外しました'); draw(); } }
    else if (a === 'save') {
      const i = document.getElementById('omlIn'), r = document.querySelector('#omlPop input[name="omlSc"]:checked');
      const d = domOf(st.pop.addr), key = r && r.value === 'dom' && d ? '@' + d : st.pop.addr;
      b.disabled = true;
      if (await add(key, i ? i.value : '', st.pop.color)) { toast('ラベル「' + (i ? i.value.trim() : '') + '」を付けました'); if (i) i.value = ''; draw(); }
      else b.disabled = false;
    }
  }, true);
  document.addEventListener('change', e => { if (st.pop && e.target && e.target.name === 'omlSc') st.pop.sc = e.target.value; });
  document.addEventListener('keydown', e => {
    if (!st.pop) return;
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); }
    else if (e.key === 'Enter' && e.target && e.target.id === 'omlIn' && !e.isComposing) { e.preventDefault(); const s = document.querySelector('#omlPop [data-oml="save"]'); if (s) s.click(); }
  }, true);
  window.addEventListener('resize', () => { if (st.pop) close(); });

  window.OpsLabels = { load, of, chipsHtml, btnHtml, names, open, close, COLORS, isBad,
    get ready() { return st.loaded && !st.missing; }, get missing() { return st.missing; }, _st: st };
})();
