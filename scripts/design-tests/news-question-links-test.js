// 💬 業界ニュースの質問をお客様・サブコン・代理店のマスターに紐づける（聞く前に選ぶ・答えの下で足す／外す・候補・マスターの一覧）。記事・会社・質問はすべて架空。
//   node scripts/design-tests/news-question-links-test.js（既定 Industry）／THEME=classic／W=390／SHOT=画像のパス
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
 if(process.env.THEME==='classic') await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:false,doc:false}))}catch(e){}});
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 const setup=noSql=>p.evaluate(noSql=>{
  const ymd=d=>{const x=new Date(Date.now()-d*86400000);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const base={edition:'1面',section:'コンテナ',summary:'まとめ',points:[],sales_angle:'',importance:2,topics:['航路・サービス'],routes:[],regions:[],companies:[],ports:[],url:'',drive_url:''};
  const A=[Object.assign({},base,{id:id(1),pub_date:ymd(1),title:'東南アジア航路で値上げの動き',companies:['□□運輸','知らない会社']}),
           Object.assign({},base,{id:id(2),pub_date:ymd(2),title:'ベトナムの港が混雑',companies:['ZZ Agent']})];
  const T={news_articles:A,news_digests:[],news_questions:[],master_news:[]};
  if(!noSql){T.news_question_links=[];T.master_news_dismiss=[];}
  window.__T=T;
  const q=tb=>{let op='select',row=null,f=[],inF=null;const api={select(){return api},gte(){return api},order(){return api},limit(){return api},maybeSingle(){api._one=true;return api},single(){api._one=true;return api},
    in(k,v){inF=[k,v];return api},eq(k,v){f.push([k,v]);return api},insert(r){op='insert';row=r;return api},delete(){op='delete';return api},
    then(res){const t=T[tb];if(!t){res({data:null,error:{message:'relation "'+tb+'" does not exist'}});return;}
     if(op==='insert'){t.push(Object.assign({id:'L'+Math.random().toString(36).slice(2),created_at:new Date().toISOString()},row));res({data:null,error:null});return;}
     if(op==='delete'){T[tb]=t.filter(x=>!f.every(([k,v])=>x[k]===v));res({data:null,error:null});return;}
     let d=t.filter(x=>f.every(([k,v])=>x[k]===v)&&(!inF||inF[1].includes(x[inF[0]])));res({data:api._one?(d[0]||null):d,error:null});}};return api;};
  window.cloudGetClient=()=>({from:q,rpc:async()=>({data:null,error:{message:'x'}}),auth:{getSession:async()=>({data:{session:{access_token:'t'}}})}});
  window.cloudCurrentUser=()=>({email:'me@x.jp'});
  window._nameFor=e=>e==='me@x.jp'?'自分':e;
  window.nameCanon=(f,v)=>v==='サンカクブッサン'?'△△物産':v;
  window.statsGetMasters=()=>[{field:'customer',value:'△△物産'},{field:'customer',value:'△△化学'},{field:'sv',value:'□□運輸'},{field:'agent',value:'ZZ Agent'}];
  window.cloudGetAllRows=()=>[];
 },noSql);
 await setup(false);
 await p.evaluate(()=>window.lazyLoad('industry'));await p.waitForTimeout(300);
 const sent=[];await p.exposeFunction('__sent',b=>sent.push(b));
 await p.evaluate(()=>{
  const N=window.industryNews;N.state.loadedAt=0;
  N.data.post=async body=>{ window.__sent(JSON.stringify(body)); if(body.action==='status')return {ok:true,ready:true};
   const qid='aaaaaaaa-0000-4000-8000-000000000001';
   window.__T.news_questions.push({id:qid,question:body.question,answer:'年明けに一部の航路で値上げの動きがあります。詳しくは記事で。',asked_by:'me@x.jp',created_at:new Date().toISOString(),sources:['00000000-0000-4000-8000-000000000001'],followups:[]});
   return {ok:true,answer:'年明けに一部の航路で値上げの動きがあります。',sources:['00000000-0000-4000-8000-000000000001'],followups:[],saved:true,qid}; };
  window.switchCategory('industry',document.querySelector('.cat-btn[aria-controls="tab-industry"]'));
 });
 await p.waitForTimeout(600);
 await p.evaluate(()=>window.industryNews.setView('ask'));await p.waitForTimeout(500);
 ok('質問欄の上に「どのお客様の件？（任意・AI には送りません）」',await p.evaluate(()=>{const e=document.querySelector('#inRoot .nql-pre');return !!e&&/AI には送りません/.test(e.textContent)&&!!document.querySelector('#inRoot .in-askbar');}),null);
 // 聞く前に選ぶ
 await p.click('#inRoot .nql-pre [data-nql="pick"]');await p.waitForTimeout(200);
 ok('［＋ 選ぶ］で小窓（お客様・サブコン・代理店の候補）',await p.evaluate(()=>{const e=document.getElementById('nqlPick');return !!e&&e.querySelectorAll('.nql-opt').length===4;}),null);
 await p.fill('#nqlPickQ','△△物');await p.waitForTimeout(150);
 ok('名前で絞れる',await p.evaluate(()=>[...document.querySelectorAll('#nqlPick .nql-opt b')].map(x=>x.textContent).join(',')==='△△物産'),null);
 await p.click('#nqlPick .nql-opt');await p.waitForTimeout(200);
 ok('選ぶと質問欄の上に札「🙋 △△物産」',await p.evaluate(()=>!document.getElementById('nqlPick')&&/△△物産/.test(document.querySelector('#inRoot .nql-pre').textContent)),null);
 // 聞く
 await p.fill('#inAskQ','東南アジア向けの運賃はこの先上がりそう？');await p.keyboard.press('Enter');await p.waitForTimeout(900);
 const ask=sent.map(s=>JSON.parse(s)).find(b=>b.action==='ask');
 ok('AI へ送る中身にお客様の名前は入らない（質問の文と記事の id だけ）',ask&&!JSON.stringify(ask).includes('△△物産'),ask);
 let L=await p.evaluate(()=>window.__T.news_question_links.slice());
 ok('答えが保存されたら、選んだお客様に紐づく',L.length===1&&L[0].field==='customer'&&L[0].name==='△△物産'&&L[0].linked_by==='me@x.jp'&&L[0].question_id==='aaaaaaaa-0000-4000-8000-000000000001',L);
 await p.waitForTimeout(300);
 let blk=await p.evaluate(()=>{const e=document.querySelector('#inChat .nql');return e?{t:e.textContent,c:[...e.querySelectorAll('.nql-cand')].map(x=>x.textContent)}:null;});
 ok('答えの下に「🏢 紐づけたお客様」と札',blk&&/紐づけたお客様/.test(blk.t)&&/△△物産/.test(blk.t),blk);
 ok('候補＝根拠の記事に出てきたマスターの会社だけ（マスターに無い会社・根拠でない記事の会社は出ない）',blk&&blk.c.length===1&&/□□運輸/.test(blk.c[0]),blk);
 if(process.env.SHOT){const b=await p.evaluate(()=>{const e=document.querySelector('#inChat .in-msg:last-child')||document.querySelector('#inChat');e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:Math.max(0,r.left-10),y:Math.max(0,r.top-10),width:Math.min(innerWidth,r.width+20),height:Math.min(innerHeight,r.height+20)};});await p.screenshot({path:process.env.SHOT.replace(/\.png$/,'')+'-答え.png',clip:b});}
 await p.click('#inChat .nql-cand');await p.waitForTimeout(400);
 L=await p.evaluate(()=>window.__T.news_question_links.slice());
 ok('候補を押すと紐づく（サブコン）',L.length===2&&L.some(x=>x.field==='sv'&&x.name==='□□運輸'),L);
 // あとから足す
 await p.click('#inChat .nql [data-nql="pick"]');await p.waitForTimeout(200);
 await p.fill('#nqlPickQ','化学');await p.waitForTimeout(100);await p.click('#nqlPick .nql-opt');await p.waitForTimeout(400);
 L=await p.evaluate(()=>window.__T.news_question_links.slice());
 ok('答えの下の［＋ 足す］であとから紐づけ',L.length===3&&L.some(x=>x.name==='△△化学'),L);
 // 外す
 await p.evaluate(()=>{const b=[...document.querySelectorAll('#inChat .nql [data-nql="rm"]')].find(x=>/△△化学/.test(x.getAttribute('aria-label')));b.click();});await p.waitForTimeout(400);
 L=await p.evaluate(()=>window.__T.news_question_links.slice());
 ok('✕ で紐づけを外せる',L.length===2&&!L.some(x=>x.name==='△△化学'),L);
 // チームの質問を開いた中
 await p.evaluate(()=>{const N=window.industryNews;N.state.team.loadedAt=0;});
 await p.evaluate(()=>window.industryNews.openQuestion('aaaaaaaa-0000-4000-8000-000000000001'));await p.waitForTimeout(800);
 ok('チームの質問を開いた中にも「🏢 紐づけたお客様」（2 社）',await p.evaluate(()=>{const e=document.querySelector('#inRoot .in-tqopen .nql');return !!e&&e.querySelectorAll('.nql-chip').length===2;}),null);
 // マスターの一覧
 const mount=(f,n)=>p.evaluate(async([f,n])=>{let el=document.getElementById('tPanel');if(el)el.remove();el=document.createElement('div');el.id='tPanel';el.style.cssText='max-width:620px;margin:20px;background:#fff;padding:12px';document.body.prepend(el);await window.mnMountPanel(el,f,n,()=>{});await new Promise(r=>setTimeout(r,500));},[f,n]);
 await mount('customer','△△物産');
 let m=await p.evaluate(()=>{const e=document.querySelector('#tPanel .nql-master');return e?e.textContent:'';});
 ok('お客様のニュースタブに「💬 このお客様について聞いたこと 1 件」（質問・答えの 1 文目・聞いた人）',/このお客様について聞いたこと\s*1\s*件/.test(m)&&/運賃はこの先/.test(m)&&/値上げの動き/.test(m)&&/自分 が聞いた/.test(m),m);
 if(process.env.SHOT){await p.evaluate(()=>window.scrollTo(0,0));const b=await p.evaluate(()=>{const r=document.querySelector('#tPanel .nql-master').getBoundingClientRect();return {x:0,y:Math.max(0,r.top-10),width:Math.min(innerWidth,r.width+60),height:r.height+20};});await p.screenshot({path:process.env.SHOT.replace(/\.png$/,'')+'-マスター.png',clip:b});}
 await mount('sv','□□運輸');
 ok('サブコンにも「この会社について聞いたこと」',await p.evaluate(()=>/この会社について聞いたこと/.test((document.querySelector('#tPanel .nql-master')||{}).textContent||'')),null);
 await mount('customer','△△化学');
 ok('紐づけの無い会社には出さない',await p.evaluate(()=>!document.querySelector('#tPanel .nql-master')),null);
 await mount('customer','△△物産');
 await p.click('#tPanel .nql-master [data-nql="readq"]');await p.waitForTimeout(900);
 ok('「答えを読む」で業界ニュースのその質問が開く',await p.evaluate(()=>!!document.querySelector('#tab-industry.active')&&/運賃はこの先/.test((document.querySelector('#inRoot .in-tqopen')||{}).textContent||'')),null);
 await mount('customer','△△物産');
 await p.click('#tPanel .nql-master [data-nql="rm"]');await p.waitForTimeout(600);
 ok('マスター側からも紐づけを外せる',await p.evaluate(()=>!document.querySelector('#tPanel .nql-master')&&!window.__T.news_question_links.some(x=>x.name==='△△物産')),null);
 // SQL 未実行
 await setup(true);
 await p.evaluate(()=>window.NQL.load(true));
 const t2=await p.evaluate(()=>window.NQL.blockHtml('x',[]));
 ok('SQL 未実行：答えの下は準備の案内だけ（壊れない）',/準備（SQL）がまだ/.test(t2),t2);
 ok('JS エラーなし',!errs.length,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');
 await br.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
