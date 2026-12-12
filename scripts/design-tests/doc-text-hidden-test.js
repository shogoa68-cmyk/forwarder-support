// QR コード・テキスト版は、いまは画面から隠し、見積書にも出さない（2026-12 ユーザーの判断・quote-pdf.js _textOutputsEnabled）。
//   node scripts/design-tests/doc-text-hidden-test.js / THEME=1
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
let fail=0;const ok=(n,c,x)=>{if(!c)fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':({'.html':'text/html','.js':'text/javascript','.css':'text/css'})[path.extname(f)]||'application/octet-stream'});r.end(fs.readFileSync(f));});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:1300,height:900},locale:'ja-JP'});
 if(process.env.THEME) await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:true,doc:true}))}catch(e){}});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(700);
 await p.evaluate(()=>{const t=document.querySelector('[onclick*="quote-make"]');t&&t.click();});await p.waitForTimeout(900);
 await p.evaluate(()=>window.qpShowEditor&&window.qpShowEditor());await p.waitForTimeout(500);
 await p.evaluate(()=>window.editorV2Go&&window.editorV2Go(4,true));await p.waitForTimeout(300);
 await p.evaluate(()=>{const tr=document.querySelector('#tableBody tr:not([data-virtual]):not([data-type])');
   const set=(n,v)=>{const e=tr.querySelector(`[data-field="${n}"]`);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));};
   set('nm','海上運賃');set('un',"40'GP");set('pq','1');set('pp','1000');set('mk','0');
   // 以前の案件で ON にしたまま保存されている場合
   document.getElementById('qf-doc-qr').value='1';document.getElementById('qf-doc-text').value='1';});
 await p.evaluate(()=>openQuoteDoc());await p.waitForTimeout(900);
 ok('御見積書の画面に QR コード・テキスト版のスイッチが見えない',await p.evaluate(()=>{const v=e=>e&&e.closest('label').offsetParent!==null;return !v(document.getElementById('qdDocQr'))&&!v(document.getElementById('qdDocText'));}));
 ok('ほかのスイッチ（英語で出す）は見えている',await p.evaluate(()=>document.getElementById('qdLangEn').closest('label').offsetParent!==null));
 ok('案件に ON が残っていても、QR コード・テキスト版のページは出さない',await p.evaluate(()=>!document.querySelector('#qdPreview .qd-qr')&&!document.querySelector('#qdPreview .qd-textpage')));
 ok('一括出力の 1 件分にも出さない',await p.evaluate(()=>{const r=qdBuildOneDoc(null,'','');return !/qd-qr|qd-textpage/.test(r.html);}));
 ok('画面のエラーなし',!errs.length,errs);
 console.log(fail?`FAIL=${fail}`:'ALL PASS');
 await b.close();srv.close();
})();
