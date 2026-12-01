// キャリア欄などで「ふりがな・英語名から変換」と「代表表記に揃える（置換）」が食い違い、
// 置換するたびに変換し直されて往復し続けた不具合（報告 #9）の試験。
//   node scripts/design-tests/furigana-loop-test.js   （THEME=1 で Industry）
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const out=[];const ok=(n,c,x)=>{const l=(c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x));out.push(l);console.log(l);};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:1400,height:1000},locale:'ja-JP'});
 if(process.env.THEME) await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:true,doc:true}))}catch(e){}});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(600);
 await p.evaluate(()=>{const t=document.querySelector('[onclick*="quote-make"]');t&&t.click();});await p.waitForTimeout(1000);
 await p.evaluate(()=>window.qpShowEditor&&window.qpShowEditor());await p.waitForTimeout(500);
 // 作り物のマスター：代表表記は「ACME LINE」（候補にある）。古い詳細の英語名が「Acme Line」を指す
 await p.evaluate(()=>{
  window.mdValueForFurigana=(f,v)=>(f==='carrier'&&String(v).trim().toLowerCase()==='acme line')?'Acme Line':null;
  const nc=window.nameCanon;window.nameCanon=(f,v)=>(f==='carrier'&&String(v).trim().toLowerCase()==='acme line')?'ACME LINE':(nc?nc(f,v):v);
  window.__toasts=0;const qs=window.quoteShowToast;window.quoteShowToast=(m,...a)=>{if(/ふりがなから/.test(m))window.__toasts++;return qs&&qs(m,...a);};
  const dl=document.getElementById('carriers-dl');const o=document.createElement('option');o.value='ACME LINE';dl.appendChild(o);
  window.rfOpenCarrier&&window.rfOpenCarrier();
 });
 const setC=v=>p.evaluate(v=>{const e=document.getElementById('z2Carrier');e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));},v);
 await setC('ACME LINE');await p.waitForTimeout(200);
 let v=await p.evaluate(()=>document.getElementById('z2Carrier').value);
 ok('代表表記（候補にある名前）を入れたら、英語名からの変換で書き換えない',v==='ACME LINE',v);
 await setC('Acme Line');await p.waitForTimeout(200);
 // 置換を最大 5 回押して、往復しないことを確かめる
 let presses=0;
 for(let i=0;i<5;i++){const has=await p.evaluate(()=>{const b=document.querySelector('.syn-suggest-apply');if(b&&/置換/.test(b.textContent)){b.click();return true;}return false;});if(!has)break;presses++;await p.waitForTimeout(200);}
 v=await p.evaluate(()=>document.getElementById('z2Carrier').value);
 ok('「置換」は 1 回で終わり、代表表記のまま（往復しない）',presses<=1&&v==='ACME LINE',{presses,v});
 const t=await p.evaluate(()=>window.__toasts);
 ok('「ふりがなから変換しました」の通知を出さない',t===0,t);
 // 読み・英語名だけの入力（候補に無い）は従来どおり変換する
 await p.evaluate(()=>{window.mdValueForFurigana=(f,v)=>(f==='carrier'&&v==='あくめ')?'ACME LINE':null;});
 await setC('あくめ');await p.waitForTimeout(200);
 v=await p.evaluate(()=>document.getElementById('z2Carrier').value);
 ok('候補に無い読み（あくめ）は従来どおり代表表記に変換する',v==='ACME LINE',v);
 out.push(errs.length?'FAIL JS エラー '+JSON.stringify(errs):'PASS JS エラーなし');console.log(out[out.length-1]);
 await b.close();srv.close();const fails=out.filter(l=>l.startsWith('FAIL')).length;console.log('\nFAIL='+fails);process.exit(fails?1:0);})();
