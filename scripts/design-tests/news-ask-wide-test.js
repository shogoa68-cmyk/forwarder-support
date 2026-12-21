// 📰 業界ニュース「💬 質問する」：AI の答えに長い URL・英数字があっても、スマホで会話の枠が画面より広がらない（2026-12）。
// 偽の Supabase と偽の AI。記事は架空。 node scripts/design-tests/news-ask-wide-test.js（既定 W=390）
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const OUT=process.env.OUT||'';
let fail=0,pass=0;const ok=(n,c,x)=>{if(!c)fail++;else pass++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const W=+process.env.W||390;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:W,height:W>600?900:780},locale:'ja-JP'});
 if(process.env.THEME==='classic') await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:false,doc:false}))}catch(e){}});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 await p.evaluate(()=>{
  const ymd=d=>{const x=new Date(Date.now()-d*86400000);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
  const A=[1,2,3,4].map(n=>({id:'00000000-0000-4000-8000-00000000000'+n,pub_date:ymd(0),edition:'',section:'',title:['ベトナム航路の運賃が上昇','ベトナム向けの新サービス','欧州航路の追加料金','港の混雑'][n-1],summary:'見本\n見本\n見本',points:[],sales_angle:'',importance:2,topics:['運賃・市況'],companies:[],ports:[],routes:[],regions:[],url:'',drive_url:''}));
  const T={news_articles:A,news_digests:[],news_questions:[]};
  const q=tb=>{const st={tb};const api={select(){return api},gte(){return api},order(){return api},limit(){return api},eq(){return api},in(){return api},maybeSingle(){return api},then(res){res({data:(T[st.tb]||[]).slice(),error:null});}};return api;};
  window.cloudGetClient=()=>({from:q,rpc:async()=>({data:{ok:true,counts:[],talked:[]},error:null}),auth:{getSession:async()=>({data:{session:{access_token:'tok'}}})}});
  window.cloudCurrentUser=()=>({email:'me@x.jp'});
  window.__asks=[];
  const of=window.fetch;
  window.fetch=async(u,o)=>{ if(String(u).includes('/functions/v1/news-ask')){ const body=JSON.parse(o.body);
     if(body.action==='status') return new Response(JSON.stringify({ok:true,ready:true}),{status:200});
     window.__asks.push(body.question);
     await new Promise(r=>setTimeout(r,2500));
     return new Response(JSON.stringify({ok:true,answer:'**結論**：ベトナム航路の運賃は上がっています。\n\n1. 船会社各社が12月から GRI（一般運賃値上げ）USD300/TEU を発表しました。\n2. 港の混雑で、ホーチミン（VNSGN）向けの本船の遅れが出ています。https://www.example.com/very/long/url/that/does/not/break/anywhere/at/all/1234567890abcdef\n\n| 航路 | 11月 | 12月 |\n|---|---|---|\n| 東京→ホーチミン | 400 | 700 |',sources:['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002'],followups:['ベトナム航路の運賃の来月の見通しは？','ベトナム向けの新サービスはどこ？'],usage:{total:100,input:80,output:20,usd:0.01},saved:false}),{status:200}); }
   return of(u,o); };
  const s=window.industryNews.state;s.loadedAt=0;s.rows=[];s.state='';s.view='today';s.ask.history=[];s.status=null;
 });
 await p.evaluate(()=>{window.switchCategory&&window.switchCategory('industry');});await p.evaluate(()=>window.industryNewsReload());await p.waitForTimeout(300);
 await p.evaluate(()=>window.industryNews.setView('ask'));await p.waitForTimeout(300);
 // 1 問目（例のボタン）
 await p.evaluate(()=>document.querySelector('#inRoot [data-in="ex"]').click());
 await p.waitForTimeout(150);
 const snap=()=>p.evaluate(()=>{const b=document.querySelector('#inRoot .in-msg.is-busy');const r=b&&b.getBoundingClientRect();
   return {busy:!!b,visible:!!r&&r.top>=0&&r.bottom<=innerHeight,me:[...document.querySelectorAll('#inRoot .in-msg.is-me')].map(e=>e.textContent),dots:!!b&&/答えを作っています/.test(b.textContent)&&!!b.querySelector('.in-busy-steps')&&!!b.querySelector('[data-in="askstop"]'),steps:((b&&b.querySelector('.in-busy-steps'))||{}).textContent||'',ph:(document.getElementById('inAskQ')||{}).placeholder||'',
     chipsOff:[...document.querySelectorAll('#inRoot [data-in="ex"]')].every(x=>x.disabled),send:(document.querySelector('#inRoot .in-askbar [type=submit]')||{}).disabled,t:((document.getElementById('inBusyT')||{}).textContent||'')};});
 let s=await snap();
 ok('例のボタンを押すとすぐ、質問が会話に出る',s.me.length===1,s);
 ok('すぐに「答えを作っています」（段階・やめる つき）が見える所に出る',s.busy&&s.visible&&s.dots,s);
 if(OUT)await p.screenshot({path:OUT+'/news-ask-busy-'+(process.env.THEME||'industry')+'-'+W+'.png'});
 ok('段階の 1 つ目は本物：送る前に選んだ記事の本数で ✓',/✓ 記事を探す（\d+ 本）/.test(s.steps)&&/● 記事を読む/.test(s.steps),s.steps);
 ok('入力欄は「答えが出たら、次の質問を書けます」',/答えが出たら/.test(s.ph),s.ph);
 ok('考えている間は送る・ほかのボタンを押せない',s.send===true&&s.chipsOff,s);
 await p.waitForFunction(()=>!document.querySelector('#inRoot .in-msg.is-busy'),null,{timeout:8000});
 await p.waitForTimeout(300);
 const info=await p.evaluate(()=>{const sw=document.documentElement.scrollWidth;const wide=[...document.querySelectorAll('#inRoot *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,8).map(e=>e.tagName+'.'+String(e.className).slice(0,30)+' '+Math.round(e.getBoundingClientRect().width)+' fs'+getComputedStyle(e).fontSize);const a=document.querySelector('#inRoot .in-ans');return {sw,iw:innerWidth,wide,ansFs:a&&getComputedStyle(a).fontSize};});
 ok('ページが画面より横に広がらない',info.sw<=info.iw,info);
 ok('答えの文字は 15px のまま',info.ansFs==='15px',info.ansFs);
 ok('長い URL も答えの枠の中で折り返す',await p.evaluate(()=>{const a=[...document.querySelectorAll('#inRoot .in-ans')].pop();return a.scrollWidth<=a.clientWidth+1;}),null);
 ok('ページのエラーなし',errs.length===0,errs.slice(0,3));
 console.log(`\n${pass} passed, ${fail} failed`);
 await b.close();srv.close();
process.exit(fail?1:0);
})();
