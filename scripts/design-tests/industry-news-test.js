// 📰 業界ニュース分析（js/industry-news.js）。偽の Supabase と偽の質問の窓口（news-ask）で、
// 今日のまとめ・記事を探す・トレンド・つながり・質問する・詳細の窓・表が無い／未ログインのときを確かめる。記事はすべて架空。
//   node scripts/design-tests/industry-news-test.js（既定 Industry）／THEME=classic（現行）／W=390（スマホ幅）
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const OUT=process.env.OUT||require('os').tmpdir()+'/design-tests-out';fs.mkdirSync(OUT,{recursive:true});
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
 // 偽の質問の窓口
 const asks=[];let ready=true;
 await ctx.route(u=>/\/functions\/v1\/news-ask/.test(u.href),r=>{const body=JSON.parse(r.request().postData()||'{}');asks.push(body);
  if(body.action==='status'){r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,ready,reason:ready?'':'disabled'})});return;}
  r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,answer:'ベトナム向けは新しい航路が増えています。\n・○○海運が釜山経由の便を始めます',sources:[body.ids[0],'不明なid'],followups:['ハイフォン向けの運賃は？']})});});
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>{errs.push('dialog:'+d.message());d.dismiss();});p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 const setup=o=>p.evaluate(o=>{
  const ymd=d=>{const x=new Date(Date.now()-d*86400000);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const A=[];let n=0;
  const add=(d,o)=>A.push(Object.assign({id:id(++n),pub_date:ymd(d),edition:'デイリー版1面',section:'コンテナ',title:'記事'+n,summary:'1 行目\n2 行目\n3 行目',points:['要点'],sales_angle:'',importance:2,topics:['船社・業界再編'],companies:[],ports:[],routes:[],regions:[],url:'https://example.com/'+n,drive_url:'https://drive.example.com/'+n},o));
  add(0,{title:'○○海運、ベトナム航路に参入',importance:3,topics:['航路・サービス'],companies:['○○海運'],ports:['釜山','ハイフォン'],routes:['日本―ベトナム'],regions:['東南アジア'],sales_angle:'ベトナム北部向けの輸出のお客様に案内できる'});
  add(0,{title:'<img src=x onerror="window.__xss=1">悪い題名',topics:['港湾・ターミナル'],ports:['釜山']});
  add(0,{title:'税関が密輸の取り締まり',topics:['通関・規制'],companies:['△△物産']});
  add(1,{title:'前の日の記事',topics:['運賃・市況']});
  for(let i=0;i<6;i++) add(i,{title:'ハイフォンの混雑'+i,topics:['港湾・ターミナル'],ports:['ハイフォン']});   // 直近 2 週で増えている
  add(40,{title:'昔のハイフォン',topics:['港湾・ターミナル'],ports:['ハイフォン']});
  for(let i=0;i<3;i++) add(20+i,{title:'昔の運賃'+i,topics:['運賃・市況'],companies:['□□ライン']});   // 減っている
  const T={news_articles:A,news_digests:[{pub_date:ymd(0),headline:'今日はベトナム航路の話題',bullets:['○○海運が参入','釜山で積み替え']}]};
  (o.missing||[]).forEach(t=>delete T[t]);
  window.__q=[];
  const q=tb=>{const st={tb,gte:null};const api={select(){return api},gte(k,v){st.gte=[k,v];return api},order(){return api},limit(){return api},in(){return api},eq(){return api},
   then(res,rej){window.__q.push(st.tb);if(!T[st.tb]){res({data:null,error:{message:'relation "'+st.tb+'" does not exist'}});return;}let d=T[st.tb].slice();if(st.gte)d=d.filter(r=>r[st.gte[0]]>=st.gte[1]);res({data:d,error:null});}};return api;};
  window.cloudGetClient=()=>({from:q,auth:{getSession:async()=>({data:{session:o.login===false?null:{access_token:'tok'}}})}});
  window.cloudCurrentUser=()=>o.login===false?null:({email:'me@x.jp'});
  window.CLOUD_CONFIG=Object.assign({},window.CLOUD_CONFIG||{},{url:'https://fake.supabase.co',publishableKey:'pub'});
  window.statsGetMasters=()=>[{field:'sv',value:'○○海運'},{field:'customer',value:'△△物産'},{field:'port',value:'HAIPHONG'}];
  window.nameCanon=(f,v)=>f==='port'&&(v==='ハイフォン'||v==='HAI PHONG')?'HAIPHONG':v;
  window.cloudGetAllRows=()=>[{id:'c1',name:'東京→ハイフォン FCL',status:'提示済み',pol:'TOKYO',pod:'HAI PHONG',customer:'山田商事'},{id:'c2',name:'終わった案件',status:'受注',pol:'X',pod:'HAIPHONG'}];
  if(window.industryNews){const s=window.industryNews.state;s.loadedAt=0;s.rows=[];s.state='';s.view='today';s.date='';s.facet=null;s.q='';s.topic='';s.ask.history=[];s.status=null;}
 },o||{});
 await setup({});
 // メニューから開く
 await p.evaluate(()=>document.getElementById('catMoreBtn').click());await p.waitForTimeout(150);
 ok('「その他」のメニューに「📰 業界ニュース分析」',await p.evaluate(()=>{const e=document.querySelector('#catMorePanel .cat-btn[aria-controls="tab-industry"]');return !!e&&/業界ニュース分析/.test(e.textContent);}),null);
 await p.evaluate(()=>document.querySelector('.cat-btn[aria-controls="tab-industry"]').click());await p.waitForTimeout(500);
 ok('押すと画面が開く',await p.evaluate(()=>document.getElementById('tab-industry').classList.contains('active')&&!!document.querySelector('#inRoot .in-tabs')),null);
 const t0=await p.evaluate(()=>({cards:document.querySelectorAll('#inRoot .in-card').length,head:(document.querySelector('.in-digest-head')||{}).textContent,hot:document.querySelectorAll('.in-card.is-hot').length,h2:[...document.querySelectorAll('.in-h2')].map(e=>e.textContent),sales:(document.querySelector('.in-card.is-hot .in-sales')||{}).textContent||''}));
 ok('今日のまとめ：最新の日の記事と、その日の 3 行まとめ',t0.cards===4&&/ベトナム航路/.test(t0.head),t0);
 ok('要注目の記事は先頭のまとまりに・営業での使い方が付く',t0.hot===1&&/要注目/.test(t0.h2[0])&&/ベトナム北部/.test(t0.sales),t0);
 ok('残りはテーマごとのまとまり',t0.h2.some(h=>/港湾・ターミナル/.test(h))&&t0.h2.some(h=>/通関・規制/.test(h)),t0.h2);
 ok('題名の中のタグは文字として出す（スクリプトは動かない）',await p.evaluate(()=>!window.__xss&&[...document.querySelectorAll('.in-title-btn')].some(e=>/<img/.test(e.textContent))),null);
 ok('記事・元の PDF へのリンクは新しいタブ',await p.evaluate(()=>{const a=document.querySelector('.in-links a');return !!a&&a.target==='_blank'&&/noopener/.test(a.rel);}),null);
 await p.evaluate(()=>document.querySelector('[data-in="day"]').click());await p.waitForTimeout(100);
 ok('「‹ 前の日」で前の日の記事へ',await p.evaluate(()=>[...document.querySelectorAll('.in-title-btn')].some(e=>e.textContent==='前の日の記事')&&/まとめはまだありません/.test(document.querySelector('.in-digest').textContent)),null);
 // 詳細
 await p.evaluate(()=>document.querySelector('.in-title-btn').click());await p.waitForTimeout(100);
 ok('題名を押すと詳細の窓',await p.evaluate(()=>!!document.querySelector('#inModal .in-modal-h')),null);
 await p.keyboard.press('Escape');await p.waitForTimeout(100);
 ok('Esc で閉じる',await p.evaluate(()=>!document.getElementById('inModal')),null);
 // タグから探す
 await p.evaluate(()=>window.industryNews.setView('today'));await p.evaluate(()=>{const s=window.industryNews.state;s.date='';});await p.evaluate(()=>window.industryNews.setView('today'));
 await p.evaluate(()=>document.querySelector('.in-tag[data-v="ハイフォン"]').click());await p.waitForTimeout(100);
 const s1=await p.evaluate(()=>({view:window.industryNews.state.view,n:document.querySelectorAll('.in-card').length,facet:(document.querySelector('.in-facet')||{}).textContent||''}));
 ok('港のタグを押すと、その港の記事を探す（期間はすべて）',s1.view==='search'&&s1.n===8&&/ハイフォン/.test(s1.facet),s1);
 await p.evaluate(()=>document.querySelector('[data-in="facet-x"]').click());await p.waitForTimeout(50);
 await p.fill('.in-q','ハイふぉん 混雑');await p.waitForTimeout(150);
 ok('言葉で探す（ひらがな・カタカナを同じに・スペースで AND）・入力中も焦点が残る',await p.evaluate(()=>document.querySelectorAll('.in-card').length===6&&document.activeElement.matches('.in-q')),null);
 await p.fill('.in-q','');await p.waitForTimeout(80);
 await p.evaluate(()=>document.querySelector('.in-chip[data-v="通関・規制"]').click());await p.waitForTimeout(80);
 ok('テーマのチップで絞る',await p.evaluate(()=>document.querySelectorAll('.in-card').length===1),null);
 await p.evaluate(()=>document.querySelector('.in-chip[data-v=""]').click());
 // トレンド
 await p.evaluate(()=>window.industryNews.setView('trend'));await p.waitForTimeout(100);
 await p.evaluate(()=>document.querySelector('.in-chip[data-in="dim"][data-v="ports"]').click());await p.waitForTimeout(80);
 const tr=await p.evaluate(()=>({rows:[...document.querySelectorAll('.in-trend tbody tr')].map(t=>t.textContent),rising:(document.querySelector('.in-rising')||{}).textContent||'',bars:document.querySelectorAll('.in-trend .in-spark rect').length,tip:(document.querySelector('.in-spark rect title')||{}).textContent||''}));
 ok('トレンド（港）：増えている順の先頭はハイフォン・増減に ▲',/ハイフォン/.test(tr.rows[0])&&/▲/.test(tr.rows[0]),tr.rows);
 ok('話題が増えているものを上に案内',/ハイフォン/.test(tr.rising),tr.rising);
 ok('週ごとの棒（8 本）と、乗せると出る本数',tr.bars>=8&&/の週：\d+本/.test(tr.tip),tr);
 await p.evaluate(()=>document.querySelector('.in-chip[data-in="dim"][data-v="companies"]').click());await p.waitForTimeout(80);
 await p.screenshot({path:OUT+'/industry-news-trend'+(W<600?'-sp':'')+'.png'});
 ok('会社：減っているものに ▼',await p.evaluate(()=>[...document.querySelectorAll('.in-trend tbody tr')].some(t=>/□□ライン/.test(t.textContent)&&/▼/.test(t.textContent))),null);
 // つながり
 await p.evaluate(()=>window.industryNews.setView('link'));await p.waitForTimeout(100);
 const ln=await p.evaluate(()=>({h2:[...document.querySelectorAll('.in-h2')].map(e=>e.textContent),cards:[...document.querySelectorAll('.in-linkcard')].map(e=>e.textContent)}));
 ok('進行中の案件の港（別名でそろえて照合）に関係する記事',ln.h2.some(h=>/進行中の案件/.test(h))&&ln.cards.some(c=>/東京→ハイフォン FCL/.test(c))&&!ln.cards.some(c=>/終わった案件/.test(c)),ln);
 ok('マスターのサブコン・お客様・港ごとの記事',ln.cards.some(c=>/○○海運/.test(c))&&ln.cards.some(c=>/△△物産/.test(c))&&ln.cards.some(c=>/HAIPHONG/.test(c)),ln.cards);
 // 質問する
 await p.evaluate(()=>window.industryNews.setView('ask'));await p.waitForTimeout(300);
 ok('質問の画面：例のチップ',await p.evaluate(()=>document.querySelectorAll('.in-chat-intro .in-chip').length===4),null);
 await p.fill('#inAskQ','ベトナム航路の動きは？');await p.keyboard.press('Enter');await p.waitForTimeout(500);
 const ak=asks.find(a=>a.action==='ask');
 ok('質問は、質問の文と記事の id だけを送る（本文・案件の情報は送らない）',ak&&ak.question==='ベトナム航路の動きは？'&&Array.isArray(ak.ids)&&ak.ids.length>0&&ak.ids.length<=10&&Object.keys(ak).sort().join()==='action,history,ids,question',ak);
 ok('関係しそうな記事を根拠に選ぶ（ベトナムの記事が入る）',ak&&ak.ids.includes('00000000-0000-4000-8000-000000000001'),ak&&ak.ids);
 const an=await p.evaluate(()=>({ans:(document.querySelector('.in-ans')||{}).innerHTML||'',src:[...document.querySelectorAll('.in-srcs')].map(e=>e.textContent),fu:[...document.querySelectorAll('.in-msg .in-chip')].map(e=>e.textContent)}));
 ok('答え・根拠の記事（知らない id は出さない）・続きの質問',/新しい航路/.test(an.ans)&&/<br>/.test(an.ans)&&/根拠にした記事/.test(an.src[0])&&/ベトナム航路に参入/.test(an.src[0])&&an.fu[0]==='ハイフォン向けの運賃は？',an);
 await p.evaluate(()=>document.querySelector('.in-msg .in-chip').click());await p.waitForTimeout(500);
 ok('続きの質問を押すと、前のやりとりを添えて聞く',asks.filter(a=>a.action==='ask').length===2&&asks.filter(a=>a.action==='ask')[1].history.length===2,asks.filter(a=>a.action==='ask').map(a=>a.history));
 await p.screenshot({path:OUT+'/industry-news-ask'+(W<600?'-sp':'')+'.png'});
 // AI が使えない設定のとき
 ready=false;await p.evaluate(()=>{const s=window.industryNews.state;s.status=null;s.ask.history=[];window.industryNews.setView('ask');});await p.waitForTimeout(300);
 const n0=asks.filter(a=>a.action==='ask').length;
 await p.fill('#inAskQ','ハイフォンの混雑');await p.keyboard.press('Enter');await p.waitForTimeout(400);
 ok('AI が使えない設定なら、送らずに関係しそうな記事を出す',asks.filter(a=>a.action==='ask').length===n0&&/準備|設定/.test(await p.evaluate(()=>document.querySelector('.in-warn').textContent))&&await p.evaluate(()=>/関係しそうな記事/.test(document.querySelector('.in-msg:not(.is-me)').textContent)),null);
 // 通信量
 const qn=await p.evaluate(()=>window.__q.length);
 await p.evaluate(()=>window.industryNews.setView('today'));await p.evaluate(()=>window.initIndustryNewsTab());await p.waitForTimeout(200);
 ok('5 分以内に開き直しても読み直さない（本文は読まない）',await p.evaluate(n=>window.__q.length===n,qn),qn);
 if(W<600) ok('スマホ幅で横にはみ出さない',await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),null);
 await p.screenshot({path:OUT+'/industry-news-today'+(W<600?'-sp':'')+'.png',fullPage:false});
 // 表が無い・未ログイン・記事なし
 await setup({missing:['news_articles']});await p.evaluate(()=>window.industryNewsReload());await p.waitForTimeout(200);
 ok('表が無いときは準備の案内',await p.evaluate(()=>/準備がまだ/.test(document.querySelector('.in-empty').textContent)),null);
 await setup({login:false});await p.evaluate(()=>window.industryNewsReload());await p.waitForTimeout(200);
 ok('未ログインのときはログインの案内',await p.evaluate(()=>/ログインすると/.test(document.querySelector('.in-empty').textContent)),null);
 ok('JS エラーなし',errs.length===0,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');
 await b.close();srv.close();process.exit(fail?1:0);
})();
