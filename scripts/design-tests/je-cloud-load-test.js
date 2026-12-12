// 英語の御見積書を開いたとき、チームの英訳辞書（クラウド）を読み込んで用紙に反映する（2026-12・quote-pdf.js openQuoteDoc）。
//   以前は英訳辞書の画面を開いたときにしか読み込まず、開いた直後は登録済みの英訳が使われなかった（辞書を開いて閉じると直った）。
//   node scripts/design-tests/je-cloud-load-test.js / THEME=1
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
   set('nm','特殊木枠梱包作業料');set('un','式');set('pq','1');set('pp','5000');set('mk','0');
   document.getElementById('qf-ref').value='99-261212-002';document.getElementById('qf-doc-en').value='1';localStorage.setItem('quoteDocIncoDiagram_v1','0');});
 // クラウドの英訳辞書（ログイン中）を、0.4 秒遅れて返す偽物にする
 await p.evaluate(()=>{window.__jeCalls=0;
   const q={select(){return q;},order(){window.__jeCalls++;return new Promise(r=>setTimeout(()=>r({data:[{id:1,ja:'特殊木枠梱包作業料',en:'Special Wooden Crating Fee'}],error:null}),400));}};
   window.cloudGetClient=()=>({from:()=>q});window.cloudCurrentUser=()=>({email:'tester@example.com'});});
 const itemNames=()=>p.evaluate(()=>[...document.querySelectorAll('#qdPreview .qd-items tbody tr')].map(r=>r.textContent).join('|'));
 ok('前提：開く前は英訳が無い（辞書はまだ読み込んでいない）',await p.evaluate(()=>jeTranslate('特殊木枠梱包作業料')!=='Special Wooden Crating Fee'));
 await p.evaluate(()=>openQuoteDoc());await p.waitForTimeout(1500);
 const t=await itemNames();
 ok('英語の御見積書を開くと、辞書を開かなくてもチームの英訳が用紙に出る',/Special Wooden Crating Fee/.test(t)&&!/特殊木枠梱包作業料/.test(t),t.slice(0,200));
 ok('未訳の件数も 0 件に戻る',await p.evaluate(()=>!/未訳 [1-9]/.test((document.getElementById('qdJeCnt')||{}).textContent||'')));
 ok('辞書は 1 回だけ読み込む',await p.evaluate(()=>window.__jeCalls===1));
 await p.evaluate(()=>closeQuoteDoc&&closeQuoteDoc());await p.waitForTimeout(300);
 await p.evaluate(()=>openQuoteDoc());await p.waitForTimeout(800);
 ok('2 回目以降は読み込み直さない',await p.evaluate(()=>window.__jeCalls===1));
 await p.evaluate(()=>closeQuoteDoc&&closeQuoteDoc());await p.waitForTimeout(300);
 // 1 クリック出力（quickPrint）：辞書が届いてから印刷する
 await p.evaluate(()=>{window.__printed=null;window.print=()=>{window.__printed=[...document.querySelectorAll('#qdPreview .qd-items tbody tr')].map(r=>r.textContent).join('|');};});
 // 読み込み済みの状態を一度消して、届く前に印刷させない確認をする
 await p.evaluate(()=>{const q={select(){return q;},order(){window.__jeCalls++;return new Promise(r=>setTimeout(()=>r({data:[{id:1,ja:'特殊木枠梱包作業料',en:'Special Crating Fee (v2)'}],error:null}),500));}};window.cloudGetClient=()=>({from:()=>q});});
 await p.evaluate(()=>{jeLoad(true);openQuoteDoc({quickPrint:true});});await p.waitForTimeout(1600);
 ok('1 クリック出力でも、届いた英訳で印刷する',/Special Crating Fee \(v2\)/.test(String(await p.evaluate(()=>window.__printed))),await p.evaluate(()=>window.__printed));
 ok('画面のエラーなし',!errs.length,errs);
 console.log(fail?`FAIL=${fail}`:'ALL PASS');
 await b.close();srv.close();
})();
