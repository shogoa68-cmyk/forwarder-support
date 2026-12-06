// 📰 業界ニュース：今日のまとめの質（案件につながる記事を先に・要注目の並び・記事に出てくる近い日付）。記事・案件はすべて架空。
//   node scripts/design-tests/news-today-test.js（既定 Industry）／THEME=classic／W=390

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
  const fut=n=>{const x=new Date(Date.now()+n*86400000);return (x.getMonth()+1)+'月'+x.getDate()+'日';};
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const base={edition:'デイリー版1面',section:'コンテナ',summary:'まとめ',points:[],sales_angle:'',importance:2,topics:['航路・サービス'],routes:[],regions:[],companies:[],ports:[],url:'',drive_url:''};
  const A=[Object.assign({},base,{id:id(1),pub_date:ymd(0),title:'要注目A（つながりなし・日付なし）',importance:3,edition:'デイリー版1面'}),
           Object.assign({},base,{id:id(2),pub_date:ymd(0),title:'要注目B（日付あり）',importance:3,edition:'デイリー版2面',summary:'運賃を'+fut(30)+'から改定'}),
           Object.assign({},base,{id:id(3),pub_date:ymd(0),title:'要注目C（案件につながる）',importance:3,edition:'デイリー版3面',ports:['ハイフォン']}),
           Object.assign({},base,{id:id(4),pub_date:ymd(0),title:'ふつうD（自分の案件）',ports:['釜山']}),
           Object.assign({},base,{id:id(5),pub_date:ymd(0),title:'ふつうE（近い日付）',summary:'締め切りは'+fut(5)+'まで'}),
           Object.assign({},base,{id:id(6),pub_date:ymd(0),title:'ふつうF（過去の日付だけ）',summary:'1月1日に開業した'})];
  const T={news_articles:A,news_digests:[]};
  const q=tb=>{const api={select(){return api},gte(){return api},order(){return api},limit(){return api},in(){return api},eq(){return api},then(res){res(T[tb]?{data:T[tb].slice(),error:null}:{data:null,error:{message:'relation "'+tb+'" does not exist'}});}};return api;};
  window.cloudGetClient=()=>({from:q,auth:{getSession:async()=>({data:{session:{access_token:'t'}}})}});
  window.cloudCurrentUser=()=>({email:'me@x.jp'});
  window.CLOUD_CONFIG=Object.assign({},window.CLOUD_CONFIG||{},{url:'https://fake.supabase.co',publishableKey:'pub'});
  window.statsGetMasters=()=>[{field:'port',value:'HAIPHONG'},{field:'port',value:'BUSAN'}];
  window.nameCanon=(f,v)=>f==='port'&&(v==='ハイフォン'||v==='HAI PHONG')?'HAIPHONG':f==='port'&&v==='釜山'?'BUSAN':v;
  window.cloudGetAllRows=()=>[
   {id:'c1',ref:'99-1',name:'他人の案件',status:'提示済み',pol:'TOKYO',pod:'HAI PHONG',customer:'x',created_by:'you@x.jp'},
   {id:'c2',ref:'99-2',name:'自分の案件',status:'下書き中',pol:'TOKYO',pod:'BUSAN',customer:'y',created_by:'me@x.jp'},
   {id:'c3',ref:'99-3',name:'終わった案件',status:'受注',pol:'TOKYO',pod:'BUSAN',customer:'z',created_by:'me@x.jp'}];
  const s=window.industryNews&&window.industryNews.state;if(s){s.loadedAt=0;s.rows=[];s.state='';s.view='today';}
 });
 await p.evaluate(()=>document.querySelector('.cat-btn[aria-controls="tab-industry"]').click());await p.waitForTimeout(500);
 await p.evaluate(()=>window.industryNews.setView('today'));await p.waitForTimeout(200);
 const r=await p.evaluate(()=>{const m=document.querySelector('#inRoot .in-mine');return {mine:m?[...m.querySelectorAll('.in-row')].map(e=>e.textContent):null,
   hot:[...document.querySelectorAll('#inRoot .in-hotgrid .in-card .in-title')].map(e=>e.textContent),
   order:[...document.querySelectorAll('#inRoot > *, #inRoot .in-body > *')].map(e=>e.className).join(' '),
   eff:[...document.querySelectorAll('#inRoot .in-eff')].map(e=>e.closest('.in-card,.in-row').querySelector('.in-title,.in-row-t').textContent+'|'+e.textContent+'|'+e.className),
   cb:[...document.querySelectorAll('#inRoot .in-casebadge')].map(e=>e.textContent)};});
 if(process.env.SHOT) await p.screenshot({path:process.env.SHOT,fullPage:true});
 ok('「📌 進行中の案件に関係しそうな記事」が出る（2 本・終わった案件は数えない）',r.mine&&r.mine.length===2,r.mine);
 ok('自分の案件の記事が先・「あなたの案件」と案件名・理由',r.mine&&/ふつうD/.test(r.mine[0])&&/あなたの案件 99-2 自分の案件/.test(r.mine[0])&&/港「釜山」が同じ/.test(r.mine[0])&&/99-1 他人の案件/.test(r.mine[1]),r.mine);
 ok('📌 はまとめの下・要注目の上',/in-digest.*in-mine.*in-h2-hot/.test(r.order),r.order);
 ok('要注目は 案件につながる → 日付が近い → 面の順',r.hot.join('|')==='要注目C（案件につながる）|要注目B（日付あり）|要注目A（つながりなし・日付なし）',r.hot);
 ok('要注目のカードに「📋 案件」の印',r.cb.some(t=>/案件 1/.test(t)),r.cb);
 ok('記事に出てくる近い日付の札（あと N 日・14 日以内は強調）',r.eff.some(t=>/要注目B/.test(t)&&/あと 30 日/.test(t)&&!/is-near/.test(t))&&r.eff.some(t=>/ふつうE/.test(t)&&/あと 5 日/.test(t)&&/is-near/.test(t)),r.eff);
 ok('過去の日付だけの記事には札を出さない',!r.eff.some(t=>/ふつうF/.test(t)),r.eff);
 ok('JS エラーなし',!errs.length,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');
 await b.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
