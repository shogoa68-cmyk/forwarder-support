// 操作記録から見つけた手間の近道（2026-12）：①新着・急ぎから開いたチャットの帯［‹ 新着の一覧へ］［次の新着 ›］ ②面談の行の［📄 商談の準備］
//   ③（カレンダーの見るだけの小窓は cal-meeting-test.js）。会社・案件はすべて架空。
//   node scripts/design-tests/ux-shortcuts-test.js／W=390／SHOT=<フォルダ>
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
let fail=0,pass=0;const ok=(n,c,x)=>{if(!c)fail++;else pass++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const W=+process.env.W||1400, SHOT=process.env.SHOT;
 const br=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await br.newContext({viewport:{width:W,height:900},locale:'ja-JP',deviceScaleFactor:SHOT?2:1});
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 await p.evaluate(()=>{
  const q=()=>{const api={};['select','order','limit','gte','gt','lt','lte','in','eq','neq','is','or','not','match','ilike','like','range','contains','filter'].forEach(k=>api[k]=()=>api);
   api.maybeSingle=()=>api;api.single=()=>api;api.insert=()=>api;api.update=()=>api;api.upsert=()=>api;api.delete=()=>api;
   api.then=(res,rej)=>Promise.resolve({data:[],error:null}).then(res,rej);return api;};
  const cli={from:q,rpc:async()=>({data:null,error:null}),channel:()=>({on(){return this},subscribe(){return this}}),removeChannel(){},auth:{getSession:async()=>({data:{session:{access_token:'t',user:{email:'me@x.jp'}}}})}};
  window.cloudGetClient=()=>cli;window.cloudIsLoggedIn=()=>true;window.cloudCurrentEmail=()=>'me@x.jp';window.cloudCurrentUser=()=>({email:'me@x.jp'});
  window.opsTargetTitle=t=>({'q:A':'△△物産 冷凍食品 輸出','q:B':'□□化学 樹脂 輸入','q:C':'○○商事 機械 輸出'})[t]||'';
 });
 await p.evaluate(()=>window.lazyLoad&&window.lazyLoad('ops'));await p.waitForTimeout(500);
 ok('新着・急ぎの窓口がある',await p.evaluate(()=>typeof window.opsNewNext==='function'&&typeof window.opsNewOpenPop==='function'&&typeof window.opsUrgentNext==='function'&&typeof window.opsUrgentOpenPop==='function'),null);
 // 新着の一覧の［チャットで開く ›］と同じ動き（ops-newmail.js の data-onew-a="open"）
 await p.evaluate(()=>{window.opsNewNext=ex=>{const l=['q:A','q:B','q:C'].filter(t=>t!==ex);return {t:l[0],title:window.opsTargetTitle(l[0]),left:l.length};};
  const b=document.createElement('button');b.id='tOpen';b.dataset.onewA='open';b.dataset.t='q:A';document.body.appendChild(b);});
 await p.click('#tOpen',{force:true});await p.waitForTimeout(600);
 const st=()=>p.evaluate(()=>{const el=document.getElementById('omcFrom');return {open:!document.getElementById('omcModal').hidden,shown:!!el&&!el.hidden,text:el?el.textContent:'',next:(el&&el.querySelector('[data-omc="fromnext"]')||{}).dataset};});
 let s=await st();
 ok('新着から開くと、チャットの上に［‹ ✉ 新着の一覧へ］',s.open&&s.shown&&/新着の一覧へ/.test(s.text),s);
 ok('［次の新着 ›］にいま開いていない案件の名前とほかの件数',/次の新着/.test(s.text)&&/□□化学/.test(s.text)&&/ほか 1 件/.test(s.text)&&s.next&&s.next.t==='q:B',s);
 if(SHOT){const r=await p.evaluate(()=>{const b=document.querySelector('#omcModal .omc-box').getBoundingClientRect();return {x:b.left,y:b.top,width:b.width,height:Math.min(b.height,320)};});await p.screenshot({path:path.join(SHOT,'新着の帯-'+(W<760?'スマホ':'PC')+'.png'),clip:r});}
 await p.click('#omcFrom [data-omc="fromnext"]');await p.waitForTimeout(600);
 s=await st();
 ok('［次の新着 ›］で次の案件のチャットへ（帯は残り、次は残りの案件）',s.open&&s.shown&&/△△物産/.test(s.text)&&/^□□化学/.test(await p.evaluate(()=>document.getElementById('omcSub').textContent)),[s,await p.evaluate(()=>document.getElementById('omcSub').textContent)]);
 await p.click('#omcFrom [data-omc="fromback"]');await p.waitForTimeout(400);
 ok('［‹ 新着の一覧へ］でチャットを閉じて新着の一覧を開く',await p.evaluate(()=>document.getElementById('omcModal').hidden&&!!document.getElementById('onewPop')&&!document.getElementById('onewPop').hidden),await p.evaluate(()=>({m:document.getElementById('omcModal').hidden,p:!!document.getElementById('onewPop')})));
 await p.evaluate(()=>{const x=document.getElementById('onewPop');if(x)x.hidden=true;});
 // ほかの所から開いたときは帯を出さない
 await p.evaluate(()=>window.opsMailOpen('q:A','△△物産 冷凍食品 輸出'));await p.waitForTimeout(500);
 s=await st();
 ok('一覧から開いていないチャットには帯を出さない',s.open&&!s.shown,s);
 await p.evaluate(()=>window.opsMailClose());
 // 新着がほかに無いとき
 await p.evaluate(()=>{window.opsNewNext=()=>null;window.opsMailFrom={src:'new',t:'q:A',at:Date.now()};window.opsMailOpen('q:A','△△物産 冷凍食品 輸出');});await p.waitForTimeout(500);
 s=await st();
 ok('ほかに新着が無ければ「✓ ほかの新着はありません」',s.shown&&/ほかの新着はありません/.test(s.text)&&!s.next,s);
 await p.evaluate(()=>window.opsMailClose());
 // 急ぎの一覧から（data-omc="open" が #ourgPop の中）
 await p.evaluate(()=>{window.opsUrgentNext=ex=>({t:'q:C',title:'○○商事 機械 輸出',left:1});const d=document.createElement('div');d.id='ourgPop';d.innerHTML='<button type="button" id="tUrg" data-omc="open" data-t="q:B" data-title="□□化学 樹脂 輸入">x</button>';document.body.appendChild(d);});
 await p.click('#tUrg',{force:true});await p.waitForTimeout(600);
 s=await st();
 ok('急ぎから開くと［‹ 🔥 急ぎの一覧へ］［次の急ぎ ›］',s.shown&&/急ぎの一覧へ/.test(s.text)&&/次の急ぎ/.test(s.text)&&/○○商事/.test(s.text)&&!/ほか/.test(s.text),s);
 await p.evaluate(()=>window.opsMailClose());
 ok('閉じると帯も消える',await p.evaluate(()=>document.getElementById('omcFrom').hidden),null);

 // ② 面談の行の［📄 商談の準備］
 await p.evaluate(()=>{
  const ymd=d=>{const x=new Date(Date.now()+d*86400000);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
  const T={calendar_holidays:[],calendar_surcharges:[],master_news:[],master_news_dismiss:[],news_question_links:[],calendar_meetings:[
   {id:'m1',meet_date:ymd(2),start_time:'14:00:00',end_time:'15:00:00',title:'新しい航路のご相談',method:'visit',place:'先方 本社',attendees:'山田',note:null,masters:[{field:'customer',name:'△△物産'},{field:'agent',name:'ZZ Agent'}],color:null},
   {id:'m2',meet_date:ymd(-2),start_time:null,end_time:null,title:'定例のごあいさつ',method:'online',place:'',attendees:'',note:null,masters:[{field:'customer',name:'□□化学'}],color:null}]};
  const q=tb=>{const api={};['select','order','limit','gte','in','eq'].forEach(k=>api[k]=()=>api);api.then=(res)=>res({data:(T[tb]||[]).map(x=>JSON.parse(JSON.stringify(x))),error:null});return api;};
  const cli={from:q,rpc:async()=>({data:null,error:null}),auth:{getSession:async()=>({data:{session:{access_token:'t',user:{email:'me@x.jp'}}}})}};
  window.cloudGetClient=()=>cli;window.SupabaseClient=cli;
  window.statsGetMasters=()=>[{field:'customer',value:'△△物産'},{field:'customer',value:'□□化学'},{field:'agent',value:'ZZ Agent'}];
  window.mdGet=()=>null;window.mdGetCanon=window.mdGet;window.mdGetAll=()=>[];
 });
 await p.evaluate(()=>window.CalMeet.load(true));
 await p.evaluate(()=>window.switchCategory('calendar',document.querySelector('.cat-btn[aria-controls="tab-calendar"]')));await p.waitForTimeout(800);
 ok('これからの面談の行に［📄 商談の準備］（お客様だけ・代理店には出さない）',await p.evaluate(()=>{const b=[...document.querySelectorAll('#calMeetingListWrap .cmt-prep')];return b.length===1&&b[0].dataset.n==='△△物産';}),await p.evaluate(()=>document.getElementById('calMeetingListWrap').innerHTML.slice(0,300)));
 ok('終わった面談には出さない',await p.evaluate(()=>{const li=[...document.querySelectorAll('#calMeetingListWrap .cmt-item')].find(x=>/定例のごあいさつ/.test(x.textContent));return !!li&&!li.querySelector('.cmt-prep');}),null);
 if(SHOT){await p.evaluate(()=>document.getElementById('calMeetingListWrap').scrollIntoView());const r=await p.evaluate(()=>{const b=document.querySelector('#calMeetingListWrap .cmt-item').getBoundingClientRect();return {x:b.left,y:b.top,width:b.width,height:b.height};});await p.screenshot({path:path.join(SHOT,'商談の準備-'+(W<760?'スマホ':'PC')+'.png'),clip:r});}
 await p.evaluate(()=>{window.__sk=[];window.nameCanon=(f,v)=>v;window.salesKitOpen=(n,k)=>window.__sk.push([n,k]);});
 await p.click('#calMeetingListWrap .cmt-prep');await p.waitForTimeout(300);
 ok('押すと社内の商談準備版を 1 回で開く',await p.evaluate(()=>JSON.stringify(window.__sk)===JSON.stringify([['△△物産','int']])),await p.evaluate(()=>window.__sk));
 // 見るだけの小窓からも
 await p.evaluate(()=>{window.__sk=[];window.CalMeet.view('m1');});await p.waitForTimeout(150);
 if(SHOT){const r=await p.evaluate(()=>{const b=document.querySelector('#calMeetView .cal-modal-box').getBoundingClientRect();return {x:b.left,y:b.top,width:b.width,height:b.height};});await p.screenshot({path:path.join(SHOT,'面談の小窓-'+(W<760?'スマホ':'PC')+'.png'),clip:r});}
 await p.click('#calMeetView .cmt-prep');await p.waitForTimeout(300);
 ok('小窓の［📄 商談の準備］も開き、小窓は閉じる',await p.evaluate(()=>window.__sk.length===1&&!document.getElementById('calMeetView').classList.contains('open')),await p.evaluate(()=>window.__sk));
 await p.evaluate(()=>window.CalMeet.view('m1'));await p.waitForTimeout(100);await p.keyboard.press('Escape');await p.waitForTimeout(100);
 ok('小窓は Esc で閉じる',await p.evaluate(()=>!document.getElementById('calMeetView').classList.contains('open')),null);
 ok('ページのエラーなし',!errs.length,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');
 await br.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
