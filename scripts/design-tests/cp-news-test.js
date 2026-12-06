// 📰 サイバーポートの最新情報（js/cp-news.js）。偽の Supabase（news_articles の source='cp'）と偽の news-ask で、
// サイバーポート画面のタブ・業界ニュースの「調べる → サイバーポート」・記事／年表／資料・探す・中身・質問・業界ニュースに混ざらないこと を確かめる。記事はすべて架空。
//   node scripts/design-tests/cp-news-test.js ／ THEME=classic ／ W=390
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
let fail=0,pass=0;const ok=(n,c,x)=>{if(!c)fail++;else pass++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const W=+process.env.W||1400;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:W,height:900},locale:'ja-JP'});
 if(process.env.THEME==='classic') await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:false,doc:false}))}catch(e){}});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const asks=[];
 await ctx.route(u=>/\/functions\/v1\/news-ask/.test(u.href),r=>{const body=JSON.parse(r.request().postData()||'{}');asks.push(body);
  if(body.action==='status'){r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,ready:true})});return;}
  r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,answer:'CONPAS は横浜港で原則予約になりました。',sources:[body.ids[0]],followups:['名古屋港は？']})});});
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>{errs.push('dialog:'+d.message());d.dismiss();});p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 const setup=o=>p.evaluate(o=>{
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');let n=0;
  const A=[];const add=x=>A.push(Object.assign({id:id(++n),source:'cp',edition:'',points:[],sales_angle:'',importance:2,topics:['DX・サイバーポート'],companies:[],ports:[],routes:[],regions:[],url:'',drive_url:''},x));
  add({section:'記事',pub_date:'2026-11-20',title:'横浜港の CONPAS 原則予約',summary:'横浜港で予約が原則に\n搬入の待ち時間が減る\n他港にも広がる見込み',points:['12月1日から'],sales_angle:'輸入のお客様に搬出の予約を案内',importance:3,url:'https://example.com/a',drive_url:'https://drive.example.com/a'});
  add({section:'記事',pub_date:'2026-10-02',title:'<img src=x onerror="window.__xss=1">名古屋港と連携',summary:'名古屋港の NUTS と連携',url:'javascript:alert(1)'});
  add({section:'年表',pub_date:'2025-04-01',edition:'新機能',title:'Ver.2 公開',summary:'取引の検索が増えた',url:'https://www.cyber-port.example/v2'});
  add({section:'年表',pub_date:'2024-03-01',edition:'API',title:'API 公開',summary:'COLINS の照会 API'});
  add({section:'資料',pub_date:'2025-05-01',edition:'マニュアル',title:'操作マニュアル Ver.2',summary:'画面の使い方',drive_url:'https://drive.example.com/m'});
  add({section:'資料',pub_date:'2025-06-01',edition:'セミナー',title:'セミナー資料',summary:'事例の紹介'});
  A.push({id:id(99),source:'jmd',pub_date:new Date().toISOString().slice(0,10),edition:'デイリー版1面',section:'コンテナ',title:'業界紙の記事',summary:'1\n2\n3',points:[],sales_angle:'',importance:2,topics:['航路・サービス'],companies:[],ports:[],routes:[],regions:[],url:'',drive_url:''});
  const T={news_articles:o.empty?A.filter(r=>r.source!=='cp'):A,news_digests:[]};
  window.__q=[];
  const q=tb=>{const st={tb,gte:null,eq:[]};const api={select(){return api},gte(k,v){st.gte=[k,v];return api},order(){return api},limit(){return api},in(){return api},eq(k,v){st.eq.push([k,v]);return api},
   then(res){window.__q.push(st.tb+(st.eq.length?':'+st.eq.map(e=>e.join('=')).join(','):''));if(!T[st.tb]){res({data:null,error:{message:'relation "'+st.tb+'" does not exist'}});return;}let d=T[st.tb].slice();if(st.gte)d=d.filter(r=>r[st.gte[0]]>=st.gte[1]);st.eq.forEach(e=>{d=d.filter(r=>r[e[0]]===e[1]);});res({data:d,error:null});}};return api;};
  window.cloudGetClient=()=>({from:q,rpc:async()=>({data:null,error:{message:'x'}}),auth:{getSession:async()=>({data:{session:o.login===false?null:{access_token:'tok'}}})}});
  window.cloudCurrentUser=()=>o.login===false?null:({email:'me@x.jp'});
  window.CLOUD_CONFIG=Object.assign({},window.CLOUD_CONFIG||{},{url:'https://fake.supabase.co',publishableKey:'pub'});
  const s=window.CpNews.state;s.loadedAt=0;s.rows=[];s.state='idle';s.view='news';s.q='';s.open='';s.ask.res=null;s.ask.q='';
  if(window.industryNews){const t=window.industryNews.state;t.loadedAt=0;t.rows=[];t.state='';t.view='today';}
 },o||{});
 await setup({});
 await p.evaluate(()=>window.switchCategory('cptest'));await p.waitForTimeout(300);
 await p.evaluate(()=>document.querySelector('#cptRoot .cpt-tab[data-tab="news"]').click());await p.waitForTimeout(300);
 const s0=await p.evaluate(()=>({vis:!document.getElementById('cptNews').hidden,main:document.getElementById('cptMain').hidden,search:document.querySelector('#cptRoot .cpt-search').hidden,rows:document.querySelectorAll('#cptNews .cpn-item').length,q:window.__q.slice(),hot:document.querySelectorAll('#cptNews .cpn-hot').length,lead:(document.querySelector('#cptNews .cpn-lead')||{}).textContent}));
 ok('サイバーポート画面に「📰 最新情報」タブ・押すと検索欄と一覧の代わりに出る',s0.vis&&s0.main&&s0.search,s0);
 ok('source=cp だけを読む',s0.q.some(x=>x==='news_articles:source=cp'),s0.q);
 ok('最新記事は記事だけ 2 件・要注目の札',s0.rows===2&&s0.hot===1,s0);
 ok('見出しに件数（記事 2・年表 2・資料 2）',/記事 2・年表 2・資料 2/.test(s0.lead),s0.lead);
 ok('題名の中のタグは文字として出す',await p.evaluate(()=>!window.__xss&&[...document.querySelectorAll('#cptNews .cpn-t')].some(e=>/<img/.test(e.textContent))),null);
 await p.evaluate(()=>document.querySelector('#cptNews .cpn-row').click());await p.waitForTimeout(100);
 const d0=await p.evaluate(()=>{const d=document.querySelector('#cptNews .cpn-detail');return d?{sum:d.querySelectorAll('.cpn-sum li').length,angle:(d.querySelector('.cpn-angle')||{}).textContent,links:[...d.querySelectorAll('a')].map(a=>[a.href,a.target,a.rel])}:null;});
 ok('押すと中身（3 行まとめ・要点・実務での使い方・リンクは新しいタブ）',d0&&d0.sum===3&&/搬出/.test(d0.angle)&&d0.links.length===2&&d0.links.every(l=>l[1]==='_blank'&&/noopener/.test(l[2])),d0);
 await p.evaluate(()=>[...document.querySelectorAll('#cptNews .cpn-row')][1].click());await p.waitForTimeout(100);
 ok('javascript: のリンクは出さない',await p.evaluate(()=>![...document.querySelectorAll('#cptNews a')].some(a=>/^javascript/i.test(a.getAttribute('href')))),null);
 await p.evaluate(()=>document.querySelector('#cptNews [data-v="timeline"]').click());await p.waitForTimeout(100);
 const t0=await p.evaluate(()=>({gh:[...document.querySelectorAll('#cptNews .cpn-gh')].map(e=>e.textContent),date:(document.querySelector('#cptNews .cpn-date')||{}).textContent}));
 ok('年表は年ごと（新しい順）・日付は年月',t0.gh.length===2&&/^2025年/.test(t0.gh[0])&&/^2024年/.test(t0.gh[1])&&t0.date==='2025年4月',t0);
 await p.evaluate(()=>document.querySelector('#cptNews [data-v="material"]').click());await p.waitForTimeout(100);
 ok('資料は区分ごと',await p.evaluate(()=>{const g=[...document.querySelectorAll('#cptNews .cpn-gh')].map(e=>e.textContent);return g.length===2&&g.some(x=>/マニュアル/.test(x))&&g.some(x=>/セミナー/.test(x));}),null);
 await p.evaluate(()=>document.querySelector('#cptNews [data-v="news"]').click());await p.waitForTimeout(50);
 await p.fill('#cpnQ','conpas　横浜');await p.waitForTimeout(100);
 ok('探す（大文字小文字を同じに・スペースで AND）・入力中も焦点が残る',await p.evaluate(()=>document.querySelectorAll('#cptNews .cpn-item').length===1&&document.activeElement.id==='cpnQ'),null);
 await p.fill('#cpnQ','');await p.waitForTimeout(50);
 // 質問
 await p.evaluate(()=>{document.querySelector('#cptNews .cpn-row').click();});await p.waitForTimeout(50);
 await p.evaluate(()=>document.querySelector('#cptNews [data-cpn="askabout"]').click());await p.waitForTimeout(100);
 ok('「これについて質問する」で質問の欄に題名が入る',await p.evaluate(()=>/横浜港の CONPAS/.test(document.getElementById('cpnAskQ').value)),null);
 await p.evaluate(()=>{document.getElementById('cpnAskQ').value='横浜港の CONPAS の予約は？';document.querySelector('#cptNews [data-cpn="ask"]').click();});await p.waitForTimeout(600);
 const a0=asks.filter(x=>x.action==='ask').pop();
 ok('質問は news-ask に記事の id だけを送る（本文は送らない）',a0&&a0.ids.length>=1&&a0.ids.length<=10&&!('body' in a0)&&/CONPAS/.test(a0.question),a0);
 ok('答え・根拠・次の質問が出る',await p.evaluate(()=>/原則予約/.test(document.querySelector('#cptNews .cpn-ans').textContent)&&document.querySelectorAll('#cptNews .cpn-ans .cpn-item').length===1&&!!document.querySelector('#cptNews [data-cpn="fu"]')),null);
 // 業界ニュース
 await p.evaluate(()=>window.switchCategory('industry'));await p.waitForTimeout(600);
 ok('業界ニュースの一覧にサイバーポートの情報は混ざらない',await p.evaluate(()=>!window.industryNews.state.rows.some(r=>r.source==='cp')&&window.industryNews.state.rows.length===1),null);
 await p.evaluate(()=>window.industryNews.setView('cp'));await p.waitForTimeout(300);
 ok('「調べる → 🚢 サイバーポート」で同じ部品が出る',await p.evaluate(()=>!!document.querySelector('#inCpNews .cpn-root')&&!!document.querySelector('.in-rchip.is-on[data-v="cp"], .in-resitem.is-on[data-v="cp"]')),null);
 // 空・未ログイン
 await setup({empty:true});await p.evaluate(()=>window.CpNews.reload());await p.waitForTimeout(300);
 ok('まだ入っていないときの案内',await p.evaluate(()=>/まだサイバーポートの情報が入っていません/.test(document.querySelector('#inCpNews').textContent)),null);
 await setup({login:false});await p.evaluate(()=>window.CpNews.reload());await p.waitForTimeout(300);
 ok('未ログインの案内',await p.evaluate(()=>/ログインすると/.test(document.querySelector('#inCpNews').textContent)),null);
 ok('エラーなし',!errs.length,errs);
 console.log(`\n${pass} pass / ${fail} fail`);await b.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
