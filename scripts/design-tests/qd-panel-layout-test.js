// 御見積書（PDF 出力）の設定パネルの整理（2026-12）：
// 「見積書に出すもの」（ON＝出す）を先頭の箱にまとめ、言語・発行元・出力したあとは畳める組。保存先の札（この案件／この端末）。
//   node scripts/design-tests/qd-panel-layout-test.js   （THEME=1 Industry／W=390 スマホ／OUT=<dir> で画面を撮る）
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const W=+(process.env.W||1400), PHONE=W<=600;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:W,height:PHONE?800:1000},locale:'ja-JP'});
 if(process.env.THEME) await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:true,doc:true}))}catch(e){}});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());p.setDefaultTimeout(8000);
 let fail=0;const ok=(n,c,x)=>{if(!c)fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(600);
 await p.evaluate(()=>{const t=document.querySelector('[onclick*="quote-make"]');t&&t.click();});await p.waitForTimeout(1000);
 await p.evaluate(()=>window.qpNewQuote());await p.waitForTimeout(600);
 await p.evaluate(()=>{const e=document.querySelector('#tableBody tr:not([data-virtual]) [data-field="nm"]');e.value='海上運賃';e.dispatchEvent(new Event('input',{bubbles:true}));const q=e.closest('tr').querySelector('[data-field="pp"]');q.value='1000';q.dispatchEvent(new Event('input',{bubbles:true}));});
 await p.evaluate(()=>window.openQuoteDoc());await p.waitForTimeout(500);
 if(PHONE){await p.evaluate(()=>document.getElementById('qdSetBtn').click());await p.waitForTimeout(200);}
 const L=await p.evaluate(()=>{const b=document.querySelector('#quoteDocOverlay .qd-panel-body');const show=b.querySelector('.qd-grp-show');
  return {first:[...b.children].map(c=>c.dataset.qdGrp||c.className)[1],
   showIds:[...show.querySelectorAll('input[id]:not([hidden]),select[id]')].map(e=>e.id),
   folds:[...b.querySelectorAll('details.qd-grp-fold')].map(d=>d.dataset.qdGrp),
   scopes:[...show.querySelectorAll('.qd-scope')].map(e=>e.textContent),
   hideHidden:document.getElementById('qdHideTotal').hidden};});
 ok('先頭（ファイル名の次）は「見積書に出すもの」',L.first==='show',L);
 ok('出すものの箱に 合計・小計・パターン名・図解・併記',JSON.stringify(L.showIds)==='["qdShowTotal","qdSubtotalMode","qdPatternNames","qdIncoDiagram","qdMultiOut"]',L.showIds);
 ok('言語・発行元・出力したあと は畳める組',JSON.stringify(L.folds)==='["lang","issuer","after"]',L.folds);
 ok('各項目に保存先の札（この案件／この端末）',L.scopes.length===5&&L.scopes.every(s=>/この(案件|端末)/.test(s)),L.scopes);
 ok('旧「非表示」のスイッチは画面に出さない',L.hideHidden);
 // 合計・税サマリ：ON＝出す
 const tot=async v=>{await p.evaluate(v=>{const c=document.getElementById('qdShowTotal');c.checked=v;c.dispatchEvent(new Event('change',{bubbles:true}));},v);await p.waitForTimeout(250);return p.evaluate(()=>({hide:localStorage.getItem('quoteDocHideTotal_v1')??Object.keys(localStorage).filter(k=>/hide/i.test(k)).map(k=>localStorage.getItem(k))[0],tot:!!document.querySelector('#qdPreview .qd-totals, #qdPreview .qd-sum-box, #qdPreview .qd-total'),txt:/御見積額|合計/.test(document.querySelector('#qdPreview').textContent)}));};
 const t0=await p.evaluate(()=>document.getElementById('qdShowTotal').checked);
 ok('合計・税サマリは初期 ON（出す）',t0);
 const off=await tot(false);
 ok('OFF にすると御見積額・合計が消える（保存は「非表示」＝1）',!/御見積額/.test(await p.evaluate(()=>document.querySelector('#qdPreview').textContent))&&String(off.hide)==='1',off);
 const on=await tot(true);
 ok('ON に戻すと出る',/御見積額/.test(await p.evaluate(()=>document.querySelector('#qdPreview').textContent))&&String(on.hide)==='0',on);
 // 畳んだ組の見出しの要約
 const sum=()=>p.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#quoteDocOverlay [data-qd-sum]')].map(e=>[e.dataset.qdSum,e.textContent])));
 let s=await sum();
 ok('見出しに いまの設定（日本語・発行元・出力したあと）',s.lang==='日本語'&&s.issuer&&/提示済み|何もしない/.test(s.after),s);
 const issuerOpen=await p.evaluate(()=>document.querySelector('[data-qd-grp="issuer"]').open);
 ok('発行元が未設定なら発行元の組は開いて始まる',s.issuer!=='未設定'||issuerOpen,{s,issuerOpen});
 await p.evaluate(()=>{const c=document.getElementById('qdLangEn');c.checked=true;c.dispatchEvent(new Event('change',{bubbles:true}));});await p.waitForTimeout(250);
 s=await sum();
 ok('英語を ON にすると見出しが「英語」・言語の組が開く',/^英語/.test(s.lang)&&await p.evaluate(()=>document.querySelector('[data-qd-grp="lang"]').open),s);
 if(process.env.OUT){fs.mkdirSync(process.env.OUT,{recursive:true});await p.screenshot({path:path.join(process.env.OUT,`qd-panel-${process.env.THEME?'ind':'cls'}-${W}.png`)});}
 await p.evaluate(()=>{const c=document.getElementById('qdLangEn');c.checked=false;c.dispatchEvent(new Event('change',{bubbles:true}));});
 ok('JS エラーなし',errs.length===0,errs);
 await b.close();srv.close();process.exit(fail?1:0);
})();
