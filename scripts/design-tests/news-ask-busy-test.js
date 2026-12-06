// 📰 業界ニュース「💬 質問する」：送ったあとすぐに反応が出るか（js/industry-news.js の busyStart／scrollChat）。
// 偽の Supabase と偽の AI（答えを 2.5 秒遅らせる）で、続きの質問のボタンを押した直後に
// 質問が会話に出る・「考えています」と経過の秒数が見える所に出る・ほかのボタンは押せない・答えが来たら止まる・聞いた質問に ✓ を確かめる。記事は架空。
//   node scripts/design-tests/news-ask-busy-test.js（既定 Industry）／THEME=classic／W=390
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const OUT=process.env.OUT||'';
let fail=0,pass=0;const ok=(n,c,x)=>{if(!c)fail++;else pass++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const W=+process.env.W||1400;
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
     return new Response(JSON.stringify({ok:true,answer:'見本の答え：'+body.question,sources:[],followups:['ベトナム航路の運賃の来月の見通しは？','ベトナム向けの新サービスはどこ？'],usage:{total:100,input:80,output:20,usd:0.01},saved:false}),{status:200}); }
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
 // 続きの質問のボタン
 await p.evaluate(()=>{const c=document.getElementById('inChat');if(c)c.scrollTop=0;window.scrollTo(0,0);});
 await p.evaluate(()=>document.querySelector('#inRoot .in-fu [data-in="ex"]').click());
 await p.waitForTimeout(150);
 s=await snap();
 ok('続きの質問を押すとすぐ質問が出る（2 つ目）',s.me.length===2&&/来月の見通し/.test(s.me[1]),s);
 ok('上へスクロールしていても「考えています」が見える所へ動く',s.busy&&s.visible,s);
 ok('前の答えの続きの質問ボタンも押せない',s.chipsOff,s);
 ok('待っている間は候補の下に「✓＝もう聞いた質問 ・ 答えが出るまで…」',await p.evaluate(()=>[...document.querySelectorAll('#inRoot .in-fu-note')].some(e=>/答えが出るまで/.test(e.textContent))),null);
 await p.waitForTimeout(1600);
 s=await snap();
 ok('経過の秒数が出る（例：1 秒 → 2 秒…）',/\d+ 秒/.test(s.t),s);
 await p.waitForFunction(()=>!document.querySelector('#inRoot .in-msg.is-busy'),null,{timeout:8000});
 ok('答えが来たら「考えています」は消え、答えが出る',await p.evaluate(()=>[...document.querySelectorAll('#inRoot .in-msg:not(.is-me)')].some(e=>/来月の見通し/.test(e.textContent))),null);
 ok('一度聞いた続きの質問は ✓ で分かる',await p.evaluate(()=>[...document.querySelectorAll('#inRoot .in-fu .is-asked')].some(e=>/来月の見通し/.test(e.textContent)&&/✓/.test(e.textContent))),null);
 ok('聞いた候補を押しても新しく聞かない（その答えの所へ動く）',await p.evaluate(async()=>{const b=[...document.querySelectorAll('#inRoot .in-fu [data-in="exgo"]')].pop();if(!b)return false;b.click();await new Promise(r=>setTimeout(r,200));return !document.querySelector('#inRoot .in-msg.is-busy');}),null);
 ok('AI への問い合わせは 2 回だけ（二重に送らない）',await p.evaluate(()=>window.__asks.length===2),await p.evaluate(()=>window.__asks));
 // ［■ やめる］
 await p.evaluate(()=>{const b=[...document.querySelectorAll('#inRoot .in-fu [data-in="ex"]')].pop();b.click();});await p.waitForTimeout(150);
 await p.evaluate(()=>document.querySelector('#inRoot [data-in="askstop"]').click());await p.waitForTimeout(150);
 s=await snap();
 ok('［■ やめる］で待ちが消え「やめました」＋［もう一度聞く］・送るが押せる',!s.busy&&s.send===false&&await p.evaluate(()=>{const m=[...document.querySelectorAll('#inRoot .in-msg.is-stopped')].pop();return !!m&&/やめました/.test(m.textContent)&&!!m.querySelector('[data-in="askagain"]');}),s);
 const nAns=await p.evaluate(()=>document.querySelectorAll('#inRoot .in-msg:not(.is-me):not(.is-stopped)').length);
 await p.waitForTimeout(2700);
 ok('やめたあとに届いた答えは出さない',await p.evaluate(n=>document.querySelectorAll('#inRoot .in-msg:not(.is-me):not(.is-stopped)').length===n&&!!document.querySelector('#inRoot .in-msg.is-stopped'),nAns),null);
 await p.evaluate(()=>document.querySelector('#inRoot [data-in="askagain"]').click());await p.waitForTimeout(150);
 ok('［もう一度聞く］で同じ質問をもう一度聞く（やめた分は消える）',await p.evaluate(()=>!!document.querySelector('#inRoot .in-msg.is-busy')&&!document.querySelector('#inRoot .in-msg.is-stopped')),null);
 await p.waitForFunction(()=>!document.querySelector('#inRoot .in-msg.is-busy'),null,{timeout:8000});
 ok('もう一度聞いた答えが出る',await p.evaluate(()=>/新サービス/.test([...document.querySelectorAll('#inRoot .in-msg:not(.is-me)')].pop().textContent)),null);
 ok('画面のエラーなし',errs.length===0,errs);
 console.log(`\n${pass} PASS / ${fail} FAIL`);await b.close();srv.close();process.exit(fail?1:0);
})();
