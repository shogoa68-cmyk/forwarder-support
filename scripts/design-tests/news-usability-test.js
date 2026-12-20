// 📰 業界ニュース：画面の使いにくさの直し（2026-12・レビュー 2 つから）。記事・案件はすべて架空。
//   node scripts/design-tests/news-usability-test.js（既定 Industry）／THEME=classic／W=390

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
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 await p.evaluate(()=>{
  const ymd=d=>{const x=new Date(Date.now()-d*86400000);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const base={edition:'デイリー版1面',section:'コンテナ',summary:'1\n2\n3',points:[],sales_angle:'',importance:2,topics:['航路・サービス'],routes:[],url:'',drive_url:''};
  const A=[Object.assign({},base,{id:id(1),pub_date:ymd(0),title:'ベトナム航路の記事',url:'https://example.com/a',points:['要点は1つだけ'],routes:['日本—ベトナム'],companies:['○○海運','△△物産','知らない会社'],ports:['ハイフォン','謎の港'],regions:['ベトナム']}),
           Object.assign({},base,{id:id(2),pub_date:ymd(0),title:'関係のない記事',companies:[],ports:[],regions:[]}),
           Object.assign({},base,{id:id(3),pub_date:ymd(0),title:'国内の記事',companies:[],ports:['名古屋'],regions:['日本']})];
  const T={news_articles:A,news_digests:[]};
  const q=tb=>{const api={select(){return api},gte(){return api},order(){return api},limit(){return api},in(){return api},eq(){return api},then(res){res(T[tb]?{data:T[tb].slice(),error:null}:{data:null,error:{message:'relation "'+tb+'" does not exist'}});}};return api;};
  window.cloudGetClient=()=>({from:q,auth:{getSession:async()=>({data:{session:{access_token:'t'}}})}});
  window.cloudCurrentUser=()=>({email:'me@x.jp'});
  window.CLOUD_CONFIG=Object.assign({},window.CLOUD_CONFIG||{},{url:'https://fake.supabase.co',publishableKey:'pub'});
  window.statsGetMasters=()=>[{field:'sv',value:'○○海運'},{field:'customer',value:'△△物産'},{field:'port',value:'HAIPHONG'},{field:'port',value:'DANANG'}];
  window.nameCanon=(f,v)=>f==='port'&&(v==='ハイフォン'||v==='HAI PHONG')?'HAIPHONG':v;
  window.mdGet=(f,v)=>f==='port'&&v==='DANANG'?{details:{country:'VN'}}:null;
  const sv=n=>({rows:[{_type:'data',cells:['', 'ocean', n]}]});
  window.cloudGetAllRows=()=>[
   {id:'c1',ref:'99-1',name:'客の案件',status:'提示済み',pol:'TOKYO',pod:'BUSAN',customer:'△△物産',updated_at:'2026-11-01'},
   {id:'c2',ref:'99-2',name:'港の案件',status:'下書き中',pol:'TOKYO',pod:'HAI PHONG',customer:'山田商事',updated_at:'2026-11-02'},
   {id:'c3',ref:'99-3',name:'サブコンの案件',status:'受注',pol:'OSAKA',pod:'SHANGHAI',customer:'x',data:sv('○○海運'),updated_at:'2026-11-03'},
   {id:'c4',ref:'99-4',name:'国の案件',status:'提示済み',pol:'KOBE',pod:'DANANG',customer:'y',updated_at:'2026-11-04'},
   {id:'c5',ref:'99-5',name:'失注の案件',status:'失注',pol:'TOKYO',pod:'HAIPHONG',customer:'△△物産'},
   {id:'c6',ref:'99-6',name:'無関係',status:'提示済み',pol:'TOKYO',pod:'LA',customer:'z'},
   {id:'c7',ref:'99-7',name:'国内の案件',status:'提示済み',pol:'TOKYO',pod:'YOKOHAMA',customer:'w'}];
  window.__jump=[];window.statsJumpToMaster=(f,v)=>window.__jump.push([f,v]);
  window.__load=[];window.cloudLoadPreset=id=>window.__load.push(id);
  const s=window.industryNews&&window.industryNews.state;if(s){s.loadedAt=0;s.rows=[];s.state='';s.view='today';}
 });

 const mob=W<=600;
 // 見積以外の画面（カレンダー）から開く（自動テストは見積の画面から始まるため）
 await p.evaluate(()=>window.switchCategory('calendar'));await p.waitForTimeout(200);
 await p.evaluate(()=>document.querySelector('.cat-btn[aria-controls="tab-industry"]').click());await p.waitForTimeout(500);
 // ① 見積から来ていないときは「← 見積もりに戻る」を出さない
  ok('見積から来ていないとき「← 見積もりに戻る」は出ない',await p.evaluate(()=>{const f=document.getElementById('backToQuoteFab');return !f||!f.getClientRects().length||getComputedStyle(f).display==='none';}),null);
 // ② 記事の引き出し：札のアイコンが 1 つ・元記事のボタンは題名の直下・要点が 1 つなら見出しなし
 await p.evaluate(()=>window.industryNews.setView('search'));await p.waitForTimeout(150);
 await p.evaluate(()=>{[...document.querySelectorAll('#inRoot .in-row')].find(e=>e.textContent.includes('ベトナム航路')).click();});await p.waitForTimeout(200);
 const d=await p.evaluate(()=>{const m=document.getElementById('inModal');const tag=[...m.querySelectorAll('.in-tag-ports,.in-tag-routes')].map(e=>e.textContent+'|'+getComputedStyle(e,'::before').content);
  const h=m.querySelector('.in-modal-h');return {tag,next:h&&h.nextElementSibling&&h.nextElementSibling.className,pt1:!!m.querySelector('.in-point1'),ptH:[...m.querySelectorAll('.in-sub')].some(e=>e.textContent==='要点')};});
 ok('札のアイコンは 1 つだけ（⚓ ⚓ にならない）',d.tag.length>=2&&d.tag.every(t=>(t.match(/⚓|🧭/g)||[]).length===1&&/none|normal/.test(t.split('|')[1])),d.tag);
 ok('「記事を開く」は題名の直下',d.next==='in-links',d.next);
 ok('要点が 1 つなら見出し「要点」を付けず 1 行',d.pt1&&!d.ptH,d);
 await p.evaluate(()=>document.querySelector('#inModal [data-in="close"]').click());await p.waitForTimeout(400);
 // ③ つながり：⚡ は案件ごとにまとめる（見出しに番号・案件名・お客様）
 await p.evaluate(()=>window.industryNews.setView('link'));await p.waitForTimeout(200);
 const L=await p.evaluate(()=>[...document.querySelectorAll('#inRoot .in-pcase')].map(e=>({h:e.querySelector('.in-pcase-h').textContent,n:e.querySelectorAll('.in-row').length})));
 ok('⚡ は案件ごとの見出し（番号・案件名・お客様）の下に記事',L.length>=2&&L.some(c=>/99-1 客の案件/.test(c.h)&&/△△物産/.test(c.h))&&L.every(c=>c.n>=1),L);
 await p.evaluate(()=>document.querySelector('#inRoot .in-pcase-open').click());await p.waitForTimeout(200);
 ok('⚡ の見出しの「見積を開く」で、その案件を開く',await p.evaluate(()=>window.__load.length===1),null);
 await p.evaluate(()=>document.querySelector('.cat-btn[aria-controls="tab-industry"]').click());await p.waitForTimeout(300);
 // ④ 「調べる」：いまの画面の名前を出す（スマホでも）
 await p.evaluate(()=>window.industryNews.setView('interest'));await p.waitForTimeout(200);
 ok('「調べる：チームの関心」と、いまの画面の名前が見える',await p.evaluate(()=>{const e=document.querySelector('#inRoot .in-tab-rl');return !!e&&e.getClientRects().length>0&&/チームの関心/.test(e.textContent);}),null);
 if(mob) ok('スマホ：選んだチップが画面の中に見える',await p.evaluate(()=>{const e=document.querySelector('#inRoot .in-rchip.is-on');const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1;}),null);
 // ⑤ 準備の手順（SQL）は管理者にだけ
 ok('一般の人には SQL のファイル名を出さない',await p.evaluate(()=>!/\.sql/.test(document.querySelector('#inRoot .in-body').textContent)&&/準備ができると/.test(document.querySelector('#inRoot .in-body').textContent)),null);
 await p.evaluate(()=>{window._myRole='admin';window.industryNews.setView('interest');});await p.waitForTimeout(150);
 ok('管理者には SQL のファイル名を出す',await p.evaluate(()=>/news-reactions\.sql/.test(document.querySelector('#inRoot .in-body').textContent)),null);
 await p.evaluate(()=>{window._myRole='';});
 // ⑥ 運賃チャート：数字が無いときは「—」のカードと表を出さない
 await p.evaluate(()=>window.industryNews.setView('rates'));await p.waitForTimeout(300);
 ok('運賃：数字が無いときはカードと「表で見る」を出さない',await p.evaluate(()=>!document.querySelector('#inRoot .rc-cards')&&!document.querySelector('#inRoot .rc-table')&&!!document.querySelector('#inRoot .rc-panel-empty')),null);
 if(mob){ await p.evaluate(()=>window.industryNews.setView('today'));await p.waitForTimeout(200);
  ok('スマホ：今日のまとめに ‹ 日付 › の行',await p.evaluate(()=>{const e=document.querySelector('#inRoot .in-daybar');return !!e&&e.getClientRects().length>0;}),null); }
 if(OUT&&process.env.SHOTS) for(const v of ['today','link','rates','interest']){await p.evaluate(v=>window.industryNews.setView(v),v);await p.waitForTimeout(250);await p.screenshot({path:OUT+'/usab-'+v+'-'+W+'.png',fullPage:true});}
 await p.evaluate(()=>window.switchCategory('quote'));await p.waitForTimeout(200);
 await p.evaluate(()=>{window.qpNewQuote&&window.qpNewQuote();});await p.waitForTimeout(900);   // 2026-12：見積の入力中から来たときだけ出す
 await p.evaluate(()=>document.querySelector('.cat-btn[aria-controls="tab-industry"]').click());await p.waitForTimeout(300);
 ok('見積の入力中から開いたときは「← 見積に戻る」が出る',await p.evaluate(()=>{const f=document.getElementById('backToQuoteFab'),r=document.getElementById('retNavBtn');const vis=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).display!=='none'&&!e.hidden;return vis(f)||vis(r);}),null);
 ok('JS エラーなし',!errs.length,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');
 await b.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
