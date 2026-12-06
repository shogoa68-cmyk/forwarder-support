// 📰 業界ニュース：記事の詳細の「関連する案件・マスター（国・港・お客様・サブコン）」。記事・案件はすべて架空。
//   node scripts/design-tests/news-related-test.js（既定 Industry）／THEME=classic／W=390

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
  const A=[Object.assign({},base,{id:id(1),pub_date:ymd(0),title:'ベトナム航路の記事',companies:['○○海運','△△物産','知らない会社'],ports:['ハイフォン','謎の港'],regions:['ベトナム']}),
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
 await p.evaluate(()=>document.querySelector('.cat-btn[aria-controls="tab-industry"]').click());await p.waitForTimeout(500);
 await p.evaluate(()=>window.industryNews.setView('search'));await p.waitForTimeout(150);
 const openA=t=>p.evaluate(t=>{[...document.querySelectorAll('#inRoot .in-row')].find(e=>e.textContent.includes(t)).click();},t);
 await openA('ベトナム航路');await p.waitForTimeout(150);
 const r=await p.evaluate(()=>{const s=document.querySelector('#inModal .in-rel');return s?{cases:[...s.querySelectorAll('.in-rel-case')].map(e=>e.textContent),lines:[...s.querySelectorAll('.in-rel-line')].map(e=>e.textContent),chips:[...s.querySelectorAll('.in-rel-chip[data-in="master"]')].map(e=>e.dataset.f+':'+e.dataset.v)}:null;});

 if(process.env.SHOT) await p.screenshot({path:process.env.SHOT});
 ok('記事の詳細に「関連する案件」「関連するマスター」が出る',!!r,r);
 ok('関連する進行中の案件：お客様・港・国でつながった 3 件（受注は畳む・失注・無関係は出ない）',r&&r.cases.length===3&&!r.cases.some(t=>/失注|無関係|サブコンの案件/.test(t)),r&&r.cases);
 ok('つながりの強い順（お客様が先）・理由つき',r&&/客の案件/.test(r.cases[0])&&/お客様「△△物産」が同じ/.test(r.cases[0])&&/港「HAI PHONG」/.test(r.cases.join('|'))&&/国「ベトナム（VN）」/.test(r.cases.join('|')),r&&r.cases);
 {const d=await p.evaluate(()=>{const b=document.querySelector('#inModal .in-rel-donebtn');if(!b)return null;const t=b.textContent;b.click();return t;});await p.waitForTimeout(150);
  const dn=await p.evaluate(()=>[...document.querySelectorAll('#inModal .in-rel-cases.is-done .in-rel-case')].map(e=>e.textContent));
  ok('終わった案件（受注）は「終わった案件 1 件 ▸」に畳み、押すと出る（サブコンでつながる）',/終わった案件 1 件/.test(d||'')&&dn.length===1&&/サブコンの案件/.test(dn[0])&&/サブコン「○○海運」/.test(dn[0]),[d,dn]);}
 ok('案件の状態とルートが出る',r&&/提示済み/.test(r.cases[0])&&/TOKYO → BUSAN/.test(r.cases[0]),r&&r.cases[0]);
 ok('マスター：国・港・お客様・サブコン（登録済みは押せる）',r&&r.lines.length===4&&/ベトナム（VN）/.test(r.lines[0])&&r.chips.join(',')==='port:HAIPHONG,customer:△△物産,sv:○○海運',r);
 ok('港のマスターに無い港は「未登録」の札（押せない）',await p.evaluate(()=>{const e=[...document.querySelectorAll('#inModal .in-rel-chip.is-off')].map(x=>x.textContent);return e.length===1&&/謎の/.test(e[0]);}),null);
 ok('マスターに無い会社は出ない',await p.evaluate(()=>!/知らない会社/.test(document.querySelector('#inModal .in-rel').textContent)),null);
 await p.evaluate(()=>document.querySelector('#inModal .in-rel-chip[data-f="customer"]').click());await p.waitForTimeout(250);
 ok('マスターを押すと詳細へ（記事は閉じる）',await p.evaluate(()=>JSON.stringify(window.__jump)==='[["customer","△△物産"]]'&&!document.getElementById('inModal')),null);
 await p.evaluate(()=>{document.querySelector('.cat-btn[aria-controls="tab-industry"]').click();});await p.waitForTimeout(300);
 await p.evaluate(()=>window.industryNews.setView('search'));await p.waitForTimeout(100);
 await openA('ベトナム航路');await p.waitForTimeout(150);
 await p.evaluate(()=>document.querySelector('#inModal .in-rel-case').click());await p.waitForTimeout(300);
 ok('案件を押すと見積の画面でその案件を開く',await p.evaluate(()=>JSON.stringify(window.__load)==='["c1"]'&&document.getElementById('tab-quote-make').classList.contains('active')&&!document.getElementById('inModal')),null);
 await p.evaluate(()=>document.querySelector('.cat-btn[aria-controls="tab-industry"]').click());await p.waitForTimeout(300);
 await p.evaluate(()=>window.industryNews.setView('search'));await p.waitForTimeout(100);
 await openA('関係のない記事');await p.waitForTimeout(150);
 ok('つながりの無い記事は「ありません」の案内',await p.evaluate(()=>{const s=document.querySelector('#inModal .in-rel').textContent;return /つながる案件はありません/.test(s)&&/マスターに登録された名前は出ていません/.test(s);}),null);
 await openA('国内の記事');await p.waitForTimeout(150);
 ok('国のつながりは日本を除く（日本の港だけの記事は、日本の港どうしの案件とつながらない）',await p.evaluate(()=>{const s=document.querySelector('#inModal .in-rel');return s.querySelectorAll('.in-rel-case').length===0&&/つながる案件はありません/.test(s.textContent)&&/日本（JP）/.test(s.textContent);}),null);
 ok('JS エラーなし',errs.length===0,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');
 await b.close();srv.close();process.exit(fail?1:0);
})();
