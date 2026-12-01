// 📰 業界ニュース分析：スマホ（〜600px）の記事の中身は下から出るシート。下へ引く・暗い所を押す・戻る・✕で閉じ、後ろの一覧の位置はそのまま。PC は従来の右の引き出し。記事は架空。
//   node scripts/design-tests/news-sheet-test.js（スマホ 390px）／W=1400（PC）／THEME=classic
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const OUT=process.env.OUT||require('os').tmpdir()+'/design-tests-out';fs.mkdirSync(OUT,{recursive:true});
let fail=0,pass=0;const ok=(n,c,x)=>{if(!c)fail++;else pass++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const W=+process.env.W||390;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:W,height:780},locale:'ja-JP',hasTouch:W<=600,isMobile:W<=600});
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
 // 記事を増やして一覧を長くする
 await p.evaluate(()=>{const s=window.industryNews.state;});
 await p.evaluate(()=>window.switchCategory&&window.switchCategory('industry'));await p.waitForTimeout(400);
 await p.evaluate(()=>{const A=window.industryNews.state.rows;});
 await p.evaluate(()=>window.industryNews.setView('search'));await p.waitForTimeout(400);
 const rowsN=await p.evaluate(()=>document.querySelectorAll('#inRoot [data-in="open"]').length);
 ok('記事の一覧が出る',rowsN>=8,rowsN);
 // 下の方の記事まで動かす
 const y0=await p.evaluate(()=>{const els=[...document.querySelectorAll('#inRoot [data-in="open"]')];const t=els[els.length-2];t.scrollIntoView({block:'center'});return Math.round(window.scrollY);});
 ok('一覧を下へスクロールできる',y0>150,y0);
 const tgt=await p.evaluate(()=>{const els=[...document.querySelectorAll('#inRoot [data-in="open"]')];const t=els[els.length-2];const r=t.getBoundingClientRect();return {id:t.dataset.id,x:r.left+20,y:r.top+r.height/2};});
 const tap=async(x,y)=>{if(W<=600)await p.touchscreen.tap(x,y);else await p.mouse.click(x,y);};
 await tap(tgt.x,tgt.y);await p.waitForTimeout(400);
 const s1=await p.evaluate(()=>{const d=document.getElementById('inModal');if(!d)return null;const r=d.getBoundingClientRect();return {sheet:d.classList.contains('is-sheet'),top:Math.round(r.top),h:Math.round(r.height),bot:Math.round(r.bottom),bg:!!document.getElementById('inSheetBg'),grab:!!d.querySelector('.in-sheet-grab'),fixed:document.body.style.position,id:d.dataset.id};});
 if(W<=600){
  ok('タップすると下から出るシート（取っ手つき・画面の下に付く・上は空く）',s1&&s1.sheet&&s1.grab&&s1.bot===780&&s1.top>40&&s1.top<200,s1);
  ok('後ろは暗くなり、一覧は動かないように止める',s1&&s1.bg&&s1.fixed==='fixed',s1);
  ok('押した記事の中身が出る',s1&&s1.id===tgt.id,s1);
  // 下へ引いて閉じる（CDP のタッチ）
  const cdp=await ctx.newCDPSession(p);
  const swipe=async(fromY,toY)=>{const x=195;await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:fromY}]});for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:fromY+(toY-fromY)*i/8}]});await p.waitForTimeout(16);}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});};
  await swipe(s1.top+14,s1.top+60);await p.waitForTimeout(350);
  ok('少し引いただけなら元に戻る',await p.evaluate(()=>!!document.getElementById('inModal')&&!document.getElementById('inModal').style.transform),null);
  await swipe(s1.top+14,s1.top+360);await p.waitForTimeout(450);
  const s2=await p.evaluate(()=>({open:!!document.getElementById('inModal'),bg:!!document.getElementById('inSheetBg'),y:Math.round(window.scrollY),pos:document.body.style.position}));
  ok('下へ引くと閉じる',!s2.open&&!s2.bg&&s2.pos==='',s2);
  ok('閉じると一覧は前の位置のまま',Math.abs(s2.y-y0)<=2,{y0,s2});
  // 本文をスクロールした途中から下へ引いても閉じない（本文のスクロールが先）
  await tap(tgt.x,tgt.y);await p.waitForTimeout(400);
  await p.evaluate(()=>{const b=document.querySelector('#inModal .in-drawer-body');b.innerHTML+='<div style="height:1600px;flex:none"></div>';b.scrollTop=300;return [b.scrollTop,b.scrollHeight,b.clientHeight];});
  const mid=await p.evaluate(()=>{const r=document.querySelector('#inModal .in-drawer-body').getBoundingClientRect();return Math.round(r.top+120);});
  await swipe(mid,mid+300);await p.waitForTimeout(400);
  ok('本文の途中では下へ引いても閉じない',await p.evaluate(()=>!!document.getElementById('inModal')),null);
  // 暗い所を押すと閉じる
  await tap(195,20);await p.waitForTimeout(450);
  const s3=await p.evaluate(()=>({open:!!document.getElementById('inModal'),y:Math.round(window.scrollY)}));
  ok('上の暗い所を押すと閉じる・位置はそのまま',!s3.open&&Math.abs(s3.y-y0)<=2,{y0,s3});
  // 戻る操作で閉じる
  const h0=await p.evaluate(()=>location.href);
  await tap(tgt.x,tgt.y);await p.waitForTimeout(400);
  await p.goBack();await p.waitForTimeout(500);
  const s4=await p.evaluate(()=>({open:!!document.getElementById('inModal'),y:Math.round(window.scrollY),href:location.href,tab:document.getElementById('tab-industry').classList.contains('active')}));
  ok('スマホの「戻る」で閉じる（画面は業界ニュースのまま・位置もそのまま）',!s4.open&&s4.tab&&s4.href===h0&&Math.abs(s4.y-y0)<=2,{y0,s4});
  // ✕で閉じたあと、戻るで画面を離れない（履歴を残さない）
  await tap(tgt.x,tgt.y);await p.waitForTimeout(400);
  await p.evaluate(()=>document.querySelector('#inModal [data-in="close"]').click());await p.waitForTimeout(450);
  const s5=await p.evaluate(()=>({open:!!document.getElementById('inModal'),y:Math.round(window.scrollY),st:history.state&&history.state.inSheet}));
  ok('✕で閉じても位置はそのまま・余分な履歴は残らない',!s5.open&&Math.abs(s5.y-y0)<=2&&!s5.st,{y0,s5});
  // 中身から別の記事を開いても 1 枚のまま
  await tap(tgt.x,tgt.y);await p.waitForTimeout(400);
  const other=await p.evaluate(id=>{const a=window.industryNews.state.rows.find(r=>r.id!==id);window.industryNews.open(a.id);return a.id;},tgt.id);await p.waitForTimeout(300);
  ok('開いたまま別の記事を開くと中身が入れ替わる（シートは 1 枚）',await p.evaluate(o=>document.querySelectorAll('#inModal').length===1&&document.querySelectorAll('#inSheetBg').length===1&&document.getElementById('inModal').dataset.id===o,other),null);
  await p.keyboard.press('Escape');await p.waitForTimeout(450);
  ok('Esc でも閉じる',await p.evaluate(()=>!document.getElementById('inModal')&&document.body.style.position===''),null);
 } else {
  ok('PC は従来の右の引き出し（シートにしない・ページを止めない）',s1&&!s1.sheet&&!s1.bg&&s1.fixed==='',s1);
  await p.keyboard.press('Escape');await p.waitForTimeout(200);
  ok('PC：Esc で閉じる',await p.evaluate(()=>!document.getElementById('inModal')),null);
 }
 ok('JS エラーなし',!errs.length,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');await b.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
