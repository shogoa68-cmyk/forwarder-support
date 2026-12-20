// 🧭 住所から地図アプリで道案内（js/map-link.js）
//   マスター詳細の窓の住所（所在地・倉庫/配送先・担当者の所在地）に［🧭 ここへ行く］が出る・入力に合わせて変わる・空なら出さない
//   見積から開く詳細（読むだけ）にも出る。Apple の端末では［Apple マップ］も出る
//   node scripts/design-tests/map-link-test.js     （THEME=1 で Industry・W=390 でスマホ幅・SHOT=フォルダ で写真）
const { chromium } = (() => { try { return require('playwright-core'); } catch (e) { return require('playwright'); } })();
const http = require('http'), fs = require('fs'), path = require('path');

(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const URL = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const out = [];
  const ok = (n, c, d) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(d)));
  const W = Number(process.env.W) || 1400;
  const SHOT = process.env.SHOT;
  const run = async (ua) => {
    const ctx = await b.newContext({ viewport: { width: W, height: 900 }, locale: 'ja-JP', userAgent: ua || undefined, deviceScaleFactor: SHOT ? 2 : 1 });
    await ctx.addInitScript((theme) => { try { localStorage.setItem('forwarderTheme_v1', JSON.stringify(theme ? { site: true, doc: true } : { site: false, doc: false })); } catch (e) {} }, !!process.env.THEME);
    await ctx.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.abort());
    const p = await ctx.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    p.setDefaultTimeout(10000);
    await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
    return { ctx, p, errs };
  };

  // ── PC（Apple でない）
  let { ctx, p, errs } = await run('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36');
  ok('窓口がある', await p.evaluate(() => ['mapDirUrl', 'mapAppleUrl', 'mapLinkHtml', 'mapLinkScan'].every(k => typeof window[k] === 'function')));
  ok('道案内のリンク（出発地なし＝現在地から）', await p.evaluate(() => window.mapDirUrl(' 東京都港区  芝浦1-2-3 ') === 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent('東京都港区 芝浦1-2-3')));
  ok('空の住所は何も出さない', await p.evaluate(() => window.mapLinkHtml('  ') === ''));
  ok('Windows では Apple マップを出さない', await p.evaluate(() => !/Apple/.test(window.mapLinkHtml('大阪市'))));

  // 詳細の窓（お客様）
  await p.evaluate(() => {
    const rec = { field: 'customer', value: '地図テスト商事', details: { location: '東京都千代田区丸の内1-1-1', sites: [{ name: '川崎倉庫', kind: '倉庫', address: '神奈川県川崎市川崎区東扇島1' }, { name: '住所なし', kind: '配送先', address: '' }], contacts: [{ name: '山田 太郎', location: '大阪府大阪市北区梅田1-1' }] } };
    const og = window.mdGet; window.mdGet = (f, v) => (f === 'customer' && v === '地図テスト商事') ? rec : (og ? og(f, v) : null);
    window.statsToggleMasterDetail('customer', '地図テスト商事');
  });
  await p.waitForTimeout(400);
  const st = await p.evaluate(() => {
    const m = document.getElementById('mdDetailModal');
    const loc = m.querySelector('#md_location'); const lb = loc && loc.__mapGo;
    const sites = [...m.querySelectorAll('.md-site-addr')].map(i => i.__mapGo ? (i.__mapGo.hidden ? 'hidden' : i.__mapGo.querySelector('.map-go').href) : 'none');
    const ct = m.querySelector('.md-contact-location'); const cb = ct && ct.__mapGo;
    return { loc: lb && !lb.hidden ? lb.querySelector('.map-go').href : null, txt: lb ? lb.textContent : '?', aria: lb ? lb.querySelector('.map-go').getAttribute('aria-label') : '', sites, ct: cb && !cb.hidden ? cb.querySelector('.map-go').href : null, tgt: lb ? lb.querySelector('.map-go').target : '' };
  });
  ok('所在地の下に［🧭 ここへ行く］', st.loc && st.loc.includes(encodeURIComponent('東京都千代田区丸の内1-1-1')) && /ここへ行く/.test(st.aria) && st.txt === '' && st.tgt === '_blank', st);
  ok('倉庫・配送先：住所のある拠点だけ出す', st.sites.length === 2 && st.sites[0].includes(encodeURIComponent('川崎市')) && st.sites[1] === 'hidden', st.sites);
  ok('担当者ごとの所在地にも出る', st.ct && st.ct.includes(encodeURIComponent('梅田')), st);
  if (SHOT) {
    for (const [k, nm, sel] of [['company', '所在地', '#md_location'], ['sites', '倉庫・配送先', '.md-site-addr'], ['people', '担当者', '.md-contact-location']]) {
      await p.evaluate(([k, sel]) => { const b = document.querySelector('#mdDetailModal .mt-tab[data-mt="' + k + '"]'); if (b) b.click(); const i = document.querySelector('#mdDetailModal ' + sel); if (i) i.scrollIntoView({ block: 'center' }); }, [k, sel]);
      await p.waitForTimeout(250);
      await p.locator('#mdDetailModal .md-modal').screenshot({ path: path.join(SHOT, `${nm}-${W}.png`) });
    }
  }

  // 入力に合わせて変わる・空にすると隠れる・あとから足した拠点にも付く
  await p.evaluate(() => { const i = document.querySelector('#mdDetailModal #md_location'); i.value = '名古屋市中村区名駅1-1-4'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  ok('書き直すとリンクも変わる', await p.evaluate(() => document.querySelector('#mdDetailModal #md_location').__mapGo.querySelector('.map-go').href.includes(encodeURIComponent('名駅'))));
  await p.evaluate(() => { const i = document.querySelector('#mdDetailModal #md_location'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); });
  ok('空にすると隠れる', await p.evaluate(() => document.querySelector('#mdDetailModal #md_location').__mapGo.hidden));
  ok('リンクを付けても「入力中」に数えない', await p.evaluate(() => { const m = document.getElementById('mdDetailModal'); return !!document.querySelector('#mdDetailModal .map-go-wrap') && m.querySelectorAll('.map-go-wrap input').length === 0; }));
  await p.evaluate(() => { const i = document.querySelector('#mdDetailModal #md_location'); i.value = '東京都千代田区丸の内9-9-9'; i.dispatchEvent(new Event('input', { bubbles: true })); window.statsCloseMasterDetail && window.statsCloseMasterDetail(); });
  await p.waitForTimeout(300);
  const conf = await p.evaluate(() => { const c = document.querySelector('.confirm-overlay'); const t = c ? c.textContent : ''; return t; });
  ok('未保存の確認の項目名にリンクの文字が混ざらない（変更：所在地）', /所在地/.test(conf) && !/ここへ行く/.test(conf) && await p.evaluate(() => { const l = document.querySelector('#mdDetailModal #md_location'); return !l || !/ここへ行く/.test(l.closest('label').textContent); }), conf);
  await p.evaluate(() => { document.querySelectorAll('.confirm-overlay').forEach(e => e.remove()); document.getElementById('mdDetailModal')?.remove(); document.body.classList.remove('md-modal-open'); });

  // 見積から開く詳細（読むだけ）
  const ro = await p.evaluate(() => {
    const rec = { field: 'customer', value: '地図テスト商事', details: { location: '東京都千代田区丸の内1-1-1', sites: [{ name: '川崎倉庫', address: '神奈川県川崎市川崎区東扇島1' }], contacts: [{ name: '山田 太郎', location: '大阪府大阪市北区梅田1-1' }] } };
    window.mdGetCanon = (f, v) => rec;
    window.mdShowDetailPopup('customer', '地図テスト商事');
    const b = document.getElementById('cdBody');
    return b ? [...b.querySelectorAll('a.map-go')].map(a => decodeURIComponent(a.href)) : null;
  });
  ok('見積の詳細（読むだけ）：所在地・倉庫・担当者の 3 つに出る', ro && ro.length === 3 && ro.some(h => h.includes('丸の内')) && ro.some(h => h.includes('東扇島')) && ro.some(h => h.includes('梅田')), ro);
  if (SHOT) { const ov = await p.$('#customerDetailOverlay'); if (ov) await p.screenshot({ path: path.join(SHOT, `見積の詳細-${W}.png`) }); }
  ok('エラーなし', errs.length === 0, errs);
  await ctx.close();

  // ── iPhone：Apple マップも出る
  ({ ctx, p, errs } = await run('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'));
  const ap = await p.evaluate(() => { const d = document.createElement('div'); d.innerHTML = window.mapLinkHtml('東京都港区芝浦1-2-3'); const a = d.querySelectorAll('a'); return [...a].map(x => x.href); });
  ok('iPhone では［Apple マップ］も出る（現在地からの道案内）', ap.length === 2 && ap[1].startsWith('https://maps.apple.com/?daddr=') && ap[1].endsWith('&dirflg=d'), ap);
  ok('エラーなし（iPhone）', errs.length === 0, errs);
  await ctx.close();

  await b.close(); srv.close();
  console.log(out.join('\n'));
  const f = out.filter(l => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - f}/${out.length} PASS`);
  process.exit(f ? 1 : 0);
})();
