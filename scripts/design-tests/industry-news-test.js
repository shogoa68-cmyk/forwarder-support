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
  for(let i=0;i<6;i++) add(i,{title:'ハイフォンの混雑'+i,topics:['港湾・ターミナル'],ports:[i<2?'ハイフォン港':'ハイフォン']});   // 「ハイフォン港」も「港」を外してつながる   // 直近 2 週で増えている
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
 const t0=await p.evaluate(()=>({cards:document.querySelectorAll('#inRoot .in-card').length,rows:document.querySelectorAll('#inRoot .in-tbox .in-row').length,head:(document.querySelector('.in-digest-head')||{}).textContent,pts:document.querySelectorAll('.in-digest-list li').length,hot:document.querySelectorAll('.in-card.is-hot').length,h2:[...document.querySelectorAll('.in-h2')].map(e=>e.textContent),boxes:[...document.querySelectorAll('.in-tbox-h')].map(e=>e.textContent),sales:(document.querySelector('.in-card.is-hot .in-sales')||{}).textContent||'',btns:document.querySelectorAll('#inRoot .in-rx-btn').length,dots:document.querySelectorAll('#inRoot .in-tbox-h .in-dot').length}));
 ok('今日のまとめ：ひと言（大きく）と要点の面',/ベトナム航路/.test(t0.head)&&t0.pts===2,t0);
 ok('要注目は大きなカード（営業での使い方つき）',t0.hot===1&&t0.cards===1&&/要注目/.test(t0.h2[0])&&/ベトナム北部/.test(t0.sales),t0);
 ok('残りはテーマごとの箱に 1 行ずつ・要注目の記事は重ねて出さない',t0.rows===3&&t0.boxes.some(h=>/港湾・ターミナル/.test(h))&&t0.boxes.some(h=>/通関・規制/.test(h))&&!(await p.evaluate(()=>[...document.querySelectorAll('.in-tbox .in-row-t')].some(e=>/ベトナム航路に参入/.test(e.textContent)))),t0);
 ok('テーマは色の点だけ（見出しに点）・反応のボタンは一覧に出さない',t0.dots===t0.boxes.length&&t0.btns===0,t0);
 ok('テーマの本数の札を押すと、そのテーマの段へ',await p.evaluate(()=>{const b=[...document.querySelectorAll('.in-mix-chip')].find(e=>/通関/.test(e.textContent));return !!b&&!!document.getElementById(b.dataset.v);}),null);
 ok('題名の中のタグは文字として出す（スクリプトは動かない）',await p.evaluate(()=>!window.__xss&&[...document.querySelectorAll('.in-row-t')].some(e=>/<img/.test(e.textContent))),null);
 await p.evaluate(()=>document.querySelector('[data-in="day"]').click());await p.waitForTimeout(100);
 ok('「‹」で前の日の記事へ',await p.evaluate(()=>[...document.querySelectorAll('.in-row-t')].some(e=>e.textContent==='前の日の記事')&&/まとめはまだありません/.test(document.querySelector('.in-digest').textContent)),null);
 // 記事の中身（右の引き出し）
 await p.evaluate(()=>document.querySelector('.in-row').click());await p.waitForTimeout(100);
 ok('行を押すと右に中身の引き出し・押した行は色が付く',await p.evaluate(()=>!!document.querySelector('#inModal.in-drawer .in-modal-h')&&document.querySelector('.in-row').classList.contains('is-cur')),null);
 ok('記事・元の PDF へのリンクは新しいタブ',await p.evaluate(()=>{const a=document.querySelector('#inModal .in-links a');return !!a&&a.target==='_blank'&&/noopener/.test(a.rel);}),null);
 await p.evaluate(()=>window.industryNews.setView('today'));await p.evaluate(()=>{window.industryNews.state.date='';window.industryNews.setView('today');});await p.waitForTimeout(80);
 ok('開いたまま一覧の別の記事を押すと、中身が入れ替わる',await p.evaluate(()=>{const r=[...document.querySelectorAll('.in-row')].find(e=>/税関/.test(e.textContent));r.click();return /税関/.test(document.querySelector('#inModal .in-modal-h').textContent)&&document.querySelectorAll('#inModal').length===1;}),null);
 await p.keyboard.press('Escape');await p.waitForTimeout(100);
 ok('Esc で閉じる',await p.evaluate(()=>!document.getElementById('inModal')&&!document.querySelector('.in-row.is-cur')),null);
 // タグから探す
 await p.evaluate(()=>document.querySelector('.in-card .in-title-btn').click());await p.waitForTimeout(80);
 await p.evaluate(()=>document.querySelector('#inModal .in-tag[data-v="ハイフォン"]').click());await p.waitForTimeout(100);
 const s1=await p.evaluate(()=>({view:window.industryNews.state.view,n:document.querySelectorAll('.in-body .in-row').length,facet:(document.querySelector('.in-facet')||{}).textContent||'',drawer:!!document.getElementById('inModal')}));
 ok('港のタグを押すと、その港の記事を探す（期間はすべて）',s1.view==='search'&&s1.n===8&&/ハイフォン/.test(s1.facet)&&!s1.drawer,s1);
 await p.evaluate(()=>document.querySelector('[data-in="facet-x"]').click());await p.waitForTimeout(50);
 await p.fill('.in-q','ハイふぉん 混雑');await p.waitForTimeout(150);
 ok('言葉で探す（ひらがな・カタカナを同じに・スペースで AND）・入力中も焦点が残る',await p.evaluate(()=>document.querySelectorAll('.in-body .in-row').length===6&&document.activeElement.matches('.in-q')),null);
 await p.fill('.in-q','');await p.waitForTimeout(80);
 await p.evaluate(()=>document.querySelector('.in-chip[data-v="通関・規制"]').click());await p.waitForTimeout(80);
 ok('テーマのチップで絞る',await p.evaluate(()=>document.querySelectorAll('.in-body .in-row').length===1),null);
 await p.evaluate(()=>document.querySelector('.in-chip[data-v=""]').click());
 // タブ：毎日 2 つ＋「調べる ▾」
 ok('タブは毎日 2 つと「調べる ▾」',await p.evaluate(()=>document.querySelectorAll('.in-tabs > .in-tab').length===2&&!!document.querySelector('.in-tab-res')&&!document.querySelector('.in-reschips')),null);
 await p.evaluate(()=>document.querySelector('.in-tab-res').click());await p.waitForTimeout(80);
 ok('「調べる ▾」を押すと 5 つのメニュー',await p.evaluate(()=>document.querySelectorAll('.in-resmenu .in-resitem').length===5),null);
 await p.keyboard.press('Escape');await p.waitForTimeout(60);
 ok('Esc でメニューを閉じる',await p.evaluate(()=>!document.querySelector('.in-resmenu')),null);
 await p.evaluate(()=>document.querySelector('.in-tab-res').click());await p.waitForTimeout(60);
 await p.evaluate(()=>[...document.querySelectorAll('.in-resitem')].find(e=>/トレンド/.test(e.textContent)).click());await p.waitForTimeout(100);
 ok('開くとタブが「調べる：トレンド」になり、下に 5 つの丸いチップ',await p.evaluate(()=>/調べる：トレンド/.test(document.querySelector('.in-tab-res').textContent)&&document.querySelectorAll('.in-reschips .in-rchip').length===5&&document.querySelector('.in-rchip.is-on').dataset.v==='trend'),null);
 // トレンド
 await p.evaluate(()=>document.querySelector('.in-chip[data-in="dim"][data-v="ports"]').click());await p.waitForTimeout(80);
 const tr=await p.evaluate(()=>({rows:[...document.querySelectorAll('.in-trend tbody tr')].map(t=>t.textContent),rising:[...document.querySelectorAll('.in-rising .in-rcard')].map(e=>e.textContent),bars:document.querySelectorAll('.in-trend .in-spark rect').length,tip:(document.querySelector('.in-spark rect title')||{}).textContent||''}));
 ok('トレンド（港）：増えている順の先頭はハイフォン・増減に ▲',/ハイフォン/.test(tr.rows[0])&&/▲/.test(tr.rows[0]),tr.rows);
 ok('増えている話題を上にカードで（増えた本数）',/ハイフォン/.test(tr.rising[0]||'')&&/\+\d+\s*本/.test(tr.rising[0]||''),tr.rising);
 ok('週ごとの棒（8 本）と、乗せると出る本数',tr.bars>=8&&/の週：\d+本/.test(tr.tip),tr);
 await p.evaluate(()=>document.querySelector('.in-chip[data-in="dim"][data-v="companies"]').click());await p.waitForTimeout(80);
 await p.screenshot({path:OUT+'/industry-news-trend'+(W<600?'-sp':'')+'.png'});
 ok('会社：減っているものに ▼',await p.evaluate(()=>[...document.querySelectorAll('.in-trend tbody tr')].some(t=>/□□ライン/.test(t.textContent)&&/▼/.test(t.textContent))),null);
 await p.evaluate(()=>document.querySelector('.in-trend tbody tr').click());await p.waitForTimeout(80);
 ok('表の行を押すと、その名前で記事を探す',await p.evaluate(()=>window.industryNews.state.view==='search'&&!!window.industryNews.state.facet),null);
 await p.evaluate(()=>{window.industryNews.state.facet=null;});
 // つながり
 await p.evaluate(()=>window.industryNews.setView('link'));await p.waitForTimeout(100);
 const ln=await p.evaluate(()=>({pri:(document.querySelector('.in-box-pri')||{}).textContent||'',tabs:[...document.querySelectorAll('.in-ltabs .in-chip')].map(e=>e.textContent),rows:[...document.querySelectorAll('.in-lrow')].map(e=>e.textContent)}));
 ok('進行中の案件に関係しそうな記事（理由つき・別名でそろえて照合・終わった案件は除く）',/港「ハイフォン」が同じ/.test(ln.pri)&&/東京→ハイフォン FCL/.test(ln.pri)&&!/終わった案件/.test(ln.pri),ln.pri);
 ok('お客様・サブコン・港・進行中の案件の切り替え（件数つき）',ln.tabs.length===4&&/お客様\s*1/.test(ln.tabs[0])&&/サブコン\s*1/.test(ln.tabs[1])&&/港\s*1/.test(ln.tabs[2])&&/進行中の案件\s*1/.test(ln.tabs[3]),ln.tabs);
 ok('1 行＝相手・最新の記事・なぜつながったか',/△△物産/.test(ln.rows[0]||'')&&/最新：税関が密輸/.test(ln.rows[0]||'')&&/記事に社名が出た/.test(ln.rows[0]||''),ln.rows);
 await p.evaluate(()=>document.querySelector('.in-ltabs .in-chip[data-v="port"]').click());await p.waitForTimeout(60);
 await p.evaluate(()=>document.querySelector('.in-lrow-h').click());await p.waitForTimeout(60);
 ok('港：HAIPHONG を押すと関係する記事の一覧が開く（「ハイフォン港」と書いた記事も）',await p.evaluate(()=>/HAIPHONG/.test(document.querySelector('.in-lrow').textContent)&&document.querySelectorAll('.in-lrow.is-open .in-row').length>=6),null);
 await p.evaluate(()=>document.querySelector('.in-ltabs .in-chip[data-v="sv"]').click());await p.waitForTimeout(60);
 ok('サブコン：○○海運',await p.evaluate(()=>/○○海運/.test(document.querySelector('.in-lrow').textContent)),null);
 // 別名の無い日本語の港名（プリセットで代表名へ）・「TOKYO/YOKOHAMA」の案件
 const yk=await p.evaluate(()=>{const s=window.industryNews.state,gm=window.statsGetMasters,gr=window.cloudGetAllRows;
  const d=new Date(),ymd=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  s.rows.push({id:'yk1',pub_date:ymd,title:'横浜のヤード混雑',summary:'a',points:[],topics:['港湾・ターミナル'],companies:[],ports:['横浜'],routes:[],regions:[],metrics:[]});
  window.statsGetMasters=()=>gm().concat([{field:'port',value:'YOKOHAMA'}]);
  window.cloudGetAllRows=()=>[{id:'c9',name:'京浜→ハイフォン',status:'提示済み',pol:'TOKYO/YOKOHAMA',pod:'HAIPHONG',customer:''}];
  const L=window.industryNews.linkData(30);s.rows.pop();window.statsGetMasters=gm;window.cloudGetAllRows=gr;
  const port=L.groups.find(g=>g.key==='port');
  return {ports:port.items.map(i=>i.name),cases:L.cases.map(c=>c.name+'|'+c.route+'|'+c.hits.map(h=>h.why).join('/'))};});
 ok('港：別名の無い「横浜」もプリセットで YOKOHAMA とつながる',yk.ports.includes('YOKOHAMA'),yk);
 ok('案件：「TOKYO/YOKOHAMA」の積み港も 1 港ずつ照らし合わせる（表示は元のまま）',yk.cases.some(c=>/京浜→ハイフォン\|TOKYO\/YOKOHAMA → HAIPHONG\|.*港「横浜」が同じ/.test(c)),yk);
 // 質問する
 await p.evaluate(()=>window.industryNews.setView('ask'));await p.waitForTimeout(300);
 ok('質問の画面：例のチップ・右にチームの質問の欄',await p.evaluate(()=>document.querySelectorAll('.in-chat-intro .in-chip').length===4&&(innerWidth<600||!!document.querySelector('.in-tside'))),null);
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
