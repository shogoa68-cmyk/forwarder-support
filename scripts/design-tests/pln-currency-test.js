// ポーランドの通貨 PLN（ズウォティ）が、見積の通貨・為替・メール取込・換算ツールで使える。
//   node scripts/design-tests/pln-currency-test.js
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const ok=(n,c,x)=>{console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));if(!c)process.exitCode=1;};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:1300,height:900},locale:'ja-JP'});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(700);
 await p.evaluate(()=>{const t=document.querySelector('[onclick*="quote-make"]');t&&t.click();});await p.waitForTimeout(900);
 await p.evaluate(()=>window.qpShowEditor&&window.qpShowEditor());await p.waitForTimeout(500);
 const r=await p.evaluate(()=>{
  const tr=document.querySelector('#tableBody tr:not([data-virtual]):not([data-type])');
  const opts=s=>s?[...s.options].map(o=>o.value):[];
  return {
   cur:CURRENCIES.includes('PLN'), disp:FX_DISPLAY_CURRENCIES.includes('PLN'), def:DEFAULT_FX_RATES.PLN,
   pc:opts(tr&&tr.querySelector('[data-field="pc"]')).includes('PLN'), bc:opts(tr&&tr.querySelector('[data-field="bc"]')).includes('PLN'),
   toJpy:toJPY(100,'PLN'),
   lcl:opts(document.getElementById('fl-lcl-cur')).includes('PLN'), fcl:opts(document.getElementById('fl-fcl-cur')).includes('PLN'),
   rate:opts(document.getElementById('rate-from')).includes('PLN'),
   lc:(window.LC_CURRENCIES||[]).includes('PLN'),
   parsed:(typeof parseQuoteEmail==='function')?parseQuoteEmail('THC  PLN 1,250 / CNTR\nDOC FEE 300 PLN'):null,
  };});
 ok('見積の通貨一覧に PLN がある',r.cur,r);
 ok('為替レートの表に PLN が出る',r.disp,r);
 ok('PLN の目安レート（円）がある',r.def>0,r);
 ok('明細の仕入・請求の通貨の選択肢に PLN がある',r.pc&&r.bc,r);
 ok('PLN を円に換算できる',r.toJpy>0,r);
 ok('FCL／LCL の比較の通貨に PLN がある',r.lcl&&r.fcl,r);
 ok('レート換算の基準通貨に PLN がある',r.rate,r);
 ok('ローカルチャージの通貨に PLN がある',r.lc,r);
 const items=r.parsed&&(r.parsed.entries||[]).filter(e=>e._kind==='item');
 ok('メール取込で「PLN 1,250」「300 PLN」を PLN として読む',items&&items.length===2&&items.every(i=>i.ccy==='PLN'),r.parsed);
 ok('エラーなし',!errs.length,errs);
 await b.close();srv.close();
})();
