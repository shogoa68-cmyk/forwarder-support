// 🤖 自動のタグ（js/master-autotags.js）：見積・出荷記録・マスターの欄から手がかりを集め、業界ニュースの候補を増やす。会社・記事はすべて架空。
//   node scripts/design-tests/master-autotags-test.js（既定 Industry）／W=390／SHOT=画像のパス
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
let fail=0,pass=0;const ok=(n,c,x)=>{if(!c)fail++;else pass++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const W=+process.env.W||1400;
 const br=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await br.newContext({viewport:{width:W,height:900},locale:'ja-JP',deviceScaleFactor:process.env.SHOT?2:1});
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 await p.evaluate(()=>window.lazyLoad&&window.lazyLoad('industry'));await p.waitForTimeout(300);
 await p.evaluate(()=>{
  const ymd=d=>{const x=new Date(Date.now()-d*86400000);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const base={edition:'1面',section:'コンテナ',summary:'まとめ',points:[],sales_angle:'',importance:2,topics:['航路・サービス'],routes:[],regions:[],companies:[],ports:[],url:'',drive_url:''};
  const A=[Object.assign({},base,{id:id(1),pub_date:ymd(1),title:'〇〇工業が新工場',companies:['〇〇工業']}),
           Object.assign({},base,{id:id(2),pub_date:ymd(2),title:'釜山港、ターミナルの混雑が続く',ports:['釜山'],regions:['韓国']}),
           Object.assign({},base,{id:id(3),pub_date:ymd(3),title:'タイヤの輸出が急増',points:['東南アジア向けが伸びる']}),
           Object.assign({},base,{id:id(4),pub_date:ymd(4),title:'韓国の景気が持ち直す',regions:['韓国']}),
           Object.assign({},base,{id:id(5),pub_date:ymd(5),title:'ＳＩＴＣが新サービス',companies:['SITC']}),
           Object.assign({},base,{id:id(6),pub_date:ymd(6),title:'関係のない記事',companies:['別の会社'],ports:['東京']}),
           Object.assign({},base,{id:id(7),pub_date:ymd(7),title:'展示会のお知らせ'})];
  const T={news_articles:A,news_digests:[],master_news:[],master_news_dismiss:[]};
  window.__T=T;
  const q=tb=>{let op='select',row=null,f=[];const api={select(){return api},gte(){return api},order(){return api},limit(){return api},in(){return api},
    eq(k,v){f.push([k,v]);return api},insert(r){op='insert';row=r;return api},delete(){op='delete';return api},update(r){op='update';row=r;return api},
    then(res){const t=T[tb];if(!t){res({data:[],error:null});return;}
     if(op==='insert'){t.push(Object.assign({id:'n'+Math.random(),created_at:new Date().toISOString()},row));res({data:null,error:null});return;}
     res({data:t.filter(x=>f.every(([k,v])=>x[k]===v)).slice(),error:null});}};return api;};
  window.cloudGetClient=()=>({from:q,rpc:async()=>({data:null,error:{message:'x'}}),auth:{getSession:async()=>({data:{session:{access_token:'t'}}})}});
  window.cloudCurrentUser=()=>({email:'me@x.jp'});
  window.nameCanon=(f,v)=>v;
  window.nameSame=(f,a,b)=>String(a).trim()===String(b).trim();
  window.cloudGetAllRows=()=>[];
  const MD={'customer\u0000〇〇工業':{field:'customer',value:'〇〇工業',details:{tags:['展示会'],mainGoods:'自動車部品',business:'タイヤと化学品の輸出を手がける商社',destCountry:'ベトナム（VN）',webProfile:{at:'2026-12-01'}}}};
  window.__MD=MD;window.__saves=[];
  window.mdGet=(f,v)=>MD[f+'\u0000'+v]||null;
  window.mdSave=async(f,v,d)=>{window.__saves.push({f,v,d});MD[f+'\u0000'+v]={field:f,value:v,details:d};return true;};
  const Q=(i,pod,cargo,mode)=>({id:'q'+i,customer:'〇〇工業',pol:'YOKOHAMA',pod,mode:mode||'',data:{fields:{'qf-customer':'〇〇工業','cond-cargo':cargo,'cond-mode':mode||'海上FCL'},rows:[]}});
  window.siFetchAllPresets=async()=>[Q(1,'BUSAN','自動車部品'),Q(2,'BUSAN','自動車部品 20台'),Q(3,'HAIPHONG','機械'),Q(5,'MANILA','ソファ'),Q(6,'CEBU','ソファ'),Q(4,'TOKYO','書類','航空'),
    {id:'q9',customer:'別の会社',pol:'YOKOHAMA',pod:'SHANGHAI',data:{fields:{'cond-cargo':'家具'},rows:[]}}];
  window.shpMatch=async(f,v)=>v==='〇〇工業'?[{r:{pol:'TOKYO',pod:'BUSAN',carrier:'SITC'}},{r:{pol:'YOKOHAMA',pod:'INCHEON',carrier:'SITC'}}]:[];
  window.industryNews.state.loadedAt=0;window.MAT.reset();
 });
 const tags=await p.evaluate(async()=>(await window.MAT.collect('customer','〇〇工業')).map(x=>({k:x.k,auto:x.auto,alt:x.alt||''})));
 const has=k=>tags.some(x=>x.k===k);
 ok('見積・出荷記録から：2 回以上使った港（釜山の日本語名つき）・国・船会社',has('port|BUSAN')&&tags.find(x=>x.k==='port|BUSAN').alt==='釜山'&&has('country|韓国')&&has('carrier|SITC'),tags);
 ok('1 回だけの港・日本の港は使わない',!has('port|HAIPHONG')&&!has('port|INCHEON')&&!has('port|TOKYO')&&!has('port|YOKOHAMA')&&!tags.some(x=>/日本/.test(x.k)),tags);
 ok('品物：決まった言葉（自動車部品）と、マスターの事業内容から（タイヤ・化学品）',has('goods|自動車部品')&&has('goods|タイヤ')&&has('goods|化学品')&&!tags.some(x=>/20台/.test(x.k))&&!has('goods|機械')&&!has('goods|書類'),tags);
 ok('仕向国（マスターの欄）も国の手がかり・決まった言葉に無い品物は 2 件以上で手がかり',has('country|ベトナム')&&has('goods|ソファ'),tags);
 ok('手で入れたタグは 🤖 ではない手がかり',tags.some(x=>x.k==='tag|展示会'&&x.auto===false),tags);
 ok('ほかの会社の見積は使わない',!has('goods|家具')&&!has('port|SHANGHAI'),tags);
 // ニュースタブの候補
 const mount=async(field,name)=>p.evaluate(async([field,name])=>{let el=document.getElementById('tPanel');if(el)el.remove();el=document.createElement('div');el.id='tPanel';el.style.cssText='max-width:620px;margin:20px;background:#fff;padding:12px';document.body.prepend(el);await window.mnMountPanel(el,field,name,()=>{});await new Promise(r=>setTimeout(r,500));},[field,name]);
 const read=()=>p.evaluate(()=>{const el=document.getElementById('tPanel');return{cands:[...el.querySelectorAll('.mn-cand .mn-cand-t')].map(x=>x.textContent),why:[...el.querySelectorAll('.mn-cand-why')].map(x=>x.textContent),chips:[...el.querySelectorAll('.mat-chip')].map(x=>x.textContent.replace(/✕$/,'').trim())};});
 await mount('customer','〇〇工業');
 let r=await read();
 ok('候補：社名の記事がいちばん上、手がかりの記事（港・タイヤ・船会社・タグ）も出る',r.cands.length===5&&/新工場/.test(r.cands[0])&&r.cands.some(t=>/釜山港/.test(t))&&r.cands.some(t=>/タイヤ/.test(t))&&r.cands.some(t=>/ＳＩＴＣ/.test(t))&&r.cands.some(t=>/展示会/.test(t)),r);
 ok('国だけ・関係のない記事は候補に出ない',!r.cands.some(t=>/景気/.test(t))&&!r.cands.some(t=>/関係のない/.test(t)),r);
 ok('候補に理由（よく使う港・商材・よく使う船会社・タグ）',r.why.some(w=>/よく使う港「BUSAN」/.test(w))&&r.why.some(w=>/商材「タイヤ」/.test(w))&&r.why.some(w=>/よく使う船会社「SITC」/.test(w))&&r.why.some(w=>/タグ「展示会」/.test(w)),r);
 ok('ニュースタブに 🤖 自動のタグが並ぶ（手で入れたタグは出さない）',r.chips.some(c=>/BUSAN（釜山）/.test(c))&&r.chips.some(c=>/タイヤ/.test(c))&&!r.chips.some(c=>/展示会/.test(c)),r);
 if(process.env.SHOT) await p.screenshot({path:process.env.SHOT.replace(/\.png$/,'')+'-候補.png',clip:await p.evaluate(()=>{const b=document.getElementById('tPanel').getBoundingClientRect();return{x:0,y:b.top-10,width:Math.min(innerWidth,b.width+40),height:b.height+20};})});
 // ✕ で外す
 await p.evaluate(()=>{const c=[...document.querySelectorAll('#tPanel .mat-chip')].find(x=>/タイヤ/.test(x.textContent));c.querySelector('button').click();});
 await p.waitForTimeout(700);
 r=await read();
 const sv=await p.evaluate(()=>window.__saves.slice(-1)[0]);
 ok('✕ で外すと details.autoTagOff に残る（ほかの欄はそのまま）',sv&&sv.d.autoTagOff.includes('goods|タイヤ')&&sv.d.mainGoods==='自動車部品'&&sv.d.tags[0]==='展示会',sv);
 ok('外したタグはもう使わない（タイヤの記事が候補から消える）',!r.cands.some(t=>/タイヤ/.test(t))&&!r.chips.some(c=>/タイヤ/.test(c))&&r.cands.length===4,r);
 // マスター詳細のタグ欄
 await p.evaluate(async()=>{const m=document.createElement('div');m.id='mdDetailModal';m.innerHTML='<div class="master-detail-form"><div class="master-detail-tags"><span>タグ</span><div id="md_tags" class="master-tags-editor"><span class="stats-md-tag-chip">展示会<button>✕</button></span></div></div></div>';document.body.appendChild(m);await window.MAT.mountDetail('customer','〇〇工業');});
 const dt=await p.evaluate(()=>{const m=document.getElementById('mdDetailModal');return{chips:[...m.querySelectorAll('.mat-chip')].map(x=>x.textContent),manual:m.querySelectorAll('.stats-md-tag-chip').length,inWrap:!!m.querySelector('.master-detail-tags .mat-row')};});
 ok('マスター詳細：タグ欄の下に 🤖 自動のタグ（手で入れたタグはそのまま・外したものは出ない）',dt.inWrap&&dt.chips.length>=5&&dt.manual===1&&!dt.chips.some(c=>/タイヤ/.test(c)),dt);
 await p.evaluate(()=>document.getElementById('mdDetailModal').remove());
 // マスターに無い会社
 const none=await p.evaluate(async()=>(await window.MAT.collect('customer','見積の無い会社')).length);
 ok('見積も記録も無い会社は手がかりなし',none===0,none);
 await mount('sv','見積の無い会社');r=await read();
 ok('手がかりも記事も無い会社には候補の箱を出さない',!r.cands.length&&!r.chips.length,r);
 ok('JS エラーなし',!errs.length,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');
 await br.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
