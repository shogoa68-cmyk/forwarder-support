// 💬 お客様ごとの「話せる話題」（見積入力の札・吹き出し・マスター詳細の一覧）。記事・案件はすべて架空。
//   node scripts/design-tests/news-topics-test.js（既定 Industry）／THEME=classic／W=390／EDITOR=v2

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
 const br=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await br.newContext({viewport:{width:W,height:900},locale:'ja-JP'});
 if(process.env.THEME==='classic') await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:false,doc:false}))}catch(e){}});
 if(process.env.EDITOR==='v2') await ctx.addInitScript(()=>{try{localStorage.setItem('fwd.editorV2','1')}catch(e){}});
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 await p.evaluate(()=>{
  const ymd=d=>{const x=new Date(Date.now()-d*86400000);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const base={edition:'デイリー版1面',section:'コンテナ',summary:'まとめ',points:[],sales_angle:'',importance:2,topics:['航路・サービス'],routes:[],regions:[],companies:[],ports:[],url:'',drive_url:''};
  const A=[Object.assign({},base,{id:id(1),pub_date:ymd(1),title:'社名が出た記事',companies:['△△物産'],sales_angle:'新工場の話題を振れる'}),
           Object.assign({},base,{id:id(2),pub_date:ymd(2),title:'釜山の港の記事',ports:['釜山'],importance:3}),
           Object.assign({},base,{id:id(3),pub_date:ymd(3),title:'ベトナムの記事',regions:['ベトナム']}),
           Object.assign({},base,{id:id(4),pub_date:ymd(1),title:'関係のない記事',ports:['ロッテルダム']}),
           Object.assign({},base,{id:id(5),pub_date:ymd(60),title:'古い社名の記事',companies:['△△物産']})];
  const T={news_articles:A,news_digests:[]};
  const q=tb=>{const api={select(){return api},gte(){return api},order(){return api},limit(){return api},in(){return api},eq(){return api},then(res){res(T[tb]?{data:T[tb].slice(),error:null}:{data:null,error:{message:'relation "'+tb+'" does not exist'}});}};return api;};
  window.cloudGetClient=()=>({from:q,auth:{getSession:async()=>({data:{session:{access_token:'t'}}})}});
  window.cloudCurrentUser=()=>({email:'me@x.jp'});
  window.nameCanon=(f,v)=>f==='port'&&v==='釜山'?'BUSAN':v;
  window.mdGet=(f,v)=>f==='port'&&v==='HAIPHONG'?{details:{country:'VN'}}:null;
  window.cloudGetAllRows=()=>[
   {id:'c1',ref:'99-1',name:'釜山案件',status:'受注',pol:'TOKYO',pod:'BUSAN',customer:'△△物産'},
   {id:'c2',ref:'99-2',name:'ベトナム案件',status:'提示済み',pol:'TOKYO',pod:'HAIPHONG',customer:'△△物産'},
   {id:'c3',ref:'99-3',name:'他社',status:'提示済み',pol:'TOKYO',pod:'ROTTERDAM',customer:'別の会社'}];
 });
 // 見積入力（新規）でお客様を入れる
 await p.evaluate(()=>{ if(typeof window.qpNewQuote==='function') window.qpNewQuote(); });await p.waitForTimeout(400);
 await p.evaluate(()=>{const i=document.getElementById('qf-customer');i.value='△△物産';i.dispatchEvent(new Event('input',{bubbles:true}));});await p.waitForTimeout(1200);
 const b=await p.evaluate(()=>{const e=document.getElementById('ntBadge');return e?{hidden:e.hidden,t:e.textContent,after:e.previousElementSibling&&e.previousElementSibling.className}:null;});
 ok('お客様を入れると［💬 話せる話題 3］（30 日以内・関係のない記事は数えない）',b&&!b.hidden&&/話せる話題 3/.test(b.t),b);
 ok('札はお客様名の欄のすぐ下・要注目ありの印',b&&/qf-customer-row/.test(b.after)&&/要注目あり/.test(b.t),b);
 await p.evaluate(()=>document.querySelector('#ntBadge .nt-badge-btn').click());await p.waitForTimeout(200);
 const pop=await p.evaluate(()=>{const e=document.getElementById('ntPop');return e?[...e.querySelectorAll('.nt-item')].map(x=>x.textContent):null;});
 if(process.env.SHOT) await p.screenshot({path:process.env.SHOT});
 ok('吹き出し：社名 → 港 → 国の順・理由つき',pop&&pop.length===3&&/社名が出た記事/.test(pop[0])&&/社名「△△物産」/.test(pop[0])&&/新工場/.test(pop[0])&&/よく使う港「釜山」/.test(pop[1])&&/取引のある国「ベトナム」/.test(pop[2]),pop);
 await p.keyboard.press('Escape');await p.waitForTimeout(100);
 ok('Esc で閉じる',await p.evaluate(()=>!document.getElementById('ntPop')),null);
 await p.evaluate(()=>document.querySelector('#ntBadge .nt-badge-btn').click());await p.waitForTimeout(150);
 await p.evaluate(()=>document.querySelector('#ntPop .nt-open').click());await p.waitForTimeout(600);
 ok('記事を押すと業界ニュースの画面で、その記事が開く',await p.evaluate(()=>!!document.querySelector('#tab-industry.active')&&/社名が出た記事/.test((document.getElementById('inModal')||{}).textContent||'')),null);
 await p.evaluate(()=>{window.industryNews.close({now:true});window.switchCategory('quote');});await p.waitForTimeout(300);
 await p.evaluate(()=>{const i=document.getElementById('qf-customer');i.value='別の会社';i.dispatchEvent(new Event('input',{bubbles:true}));});await p.waitForTimeout(1000);
 ok('話題の無いお客様では札を出さない',await p.evaluate(()=>{const e=document.getElementById('ntBadge');return !e||e.hidden;}),null);
 await p.evaluate(()=>{const i=document.getElementById('qf-customer');i.value='';i.dispatchEvent(new Event('input',{bubbles:true}));});await p.waitForTimeout(800);
 ok('お客様を消すと札も消える',await p.evaluate(()=>{const e=document.getElementById('ntBadge');return !e||e.hidden;}),null);
 // マスター詳細の一覧
 const m=await p.evaluate(async()=>{const el=document.createElement('div');document.body.appendChild(el);await window.ntMountPanel(el,'△△物産');const r=[...el.querySelectorAll('.nt-item')].map(x=>x.textContent);el.remove();return r;});
 ok('マスター詳細の一覧にも同じ 3 本',m.length===3&&/社名が出た記事/.test(m[0]),m);
 ok('マスター詳細のニュースのタブに「話せる話題」の欄を作る（stats.js）',/nt-section/.test(require('fs').readFileSync(require('path').join(root,'フォワーダー支援/js/stats.js'),'latin1'))&&/nt-section/.test(require('fs').readFileSync(require('path').join(root,'フォワーダー支援/js/master-tabs.js'),'utf8')),null);
 ok('JS エラーなし',!errs.length,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');
 await br.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
