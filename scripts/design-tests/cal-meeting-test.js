// 🗓 面談の予定（📅 カレンダー・マスターにつなぐ・マスター詳細の一覧・［📝 記録を書く］でニュースの 🤝 面談へ）。会社・予定はすべて架空。
//   node scripts/design-tests/cal-meeting-test.js（既定 Industry）／W=390／SHOT=画像のパス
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
 const setup=noSql=>p.evaluate(noSql=>{
  const ymd=d=>{const x=new Date(Date.now()+d*86400000);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
  window.__ymd=ymd;
  const T={calendar_holidays:[],calendar_surcharges:[],master_news:[],master_news_dismiss:[],news_question_links:[]};
  if(!noSql) T.calendar_meetings=[
    {id:'m1',meet_date:ymd(-3),start_time:'10:00:00',end_time:'11:00:00',title:'定例のごあいさつ',method:'visit',place:'先方 本社',attendees:'山田',note:null,masters:[{field:'customer',name:'△△物産'}],color:null},
  ];
  window.__T=T;
  const q=tb=>{let op='select',row=null,f=[];const api={select(){return api},order(){return api},limit(){return api},gte(){return api},in(){return api},
    eq(k,v){f.push([k,v]);return api},insert(r){op='insert';row=r;return api},update(r){op='update';row=r;return api},delete(){op='delete';return api},
    then(res){const t=T[tb];if(!t){res({data:null,error:{message:'relation "public.'+tb+'" does not exist'}});return;}
     if(op==='insert'){t.push(Object.assign({id:'N'+Math.random().toString(36).slice(2),created_at:new Date().toISOString()},row));res({data:null,error:null});return;}
     if(op==='update'){t.forEach(x=>{if(f.every(([k,v])=>x[k]===v))Object.assign(x,row);});res({data:null,error:null});return;}
     if(op==='delete'){T[tb]=t.filter(x=>!f.every(([k,v])=>x[k]===v));res({data:null,error:null});return;}
     res({data:t.filter(x=>f.every(([k,v])=>x[k]===v)).map(x=>JSON.parse(JSON.stringify(x))),error:null});}};return api;};
  const cli={from:q,rpc:async()=>({data:null,error:{message:'x'}}),auth:{getSession:async()=>({data:{session:{access_token:'t',user:{email:'me@x.jp'}}}})}};
  window.cloudGetClient=()=>cli;window.SupabaseClient=cli;
  window.cloudCurrentUser=()=>({email:'me@x.jp'});
  window._nameFor=e=>e==='me@x.jp'?'自分':e;
  window.statsGetMasters=()=>[{field:'customer',value:'△△物産'},{field:'customer',value:'△△化学'},{field:'sv',value:'□□運輸'},{field:'agent',value:'ZZ Agent'},{field:'port',value:'東京'}];
  window.uiConfirm=async()=>true;
  const MD={'customer|△△物産':{location:'東京都港区芝浦1-2-3 △△ビル 5F'},'agent|ZZ Agent':{}};
  window.mdGet=(f,v)=>MD[f+'|'+v]?{field:f,value:v,details:MD[f+'|'+v]}:null;window.mdGetCanon=window.mdGet;
  window.mdGetAll=f=>Object.keys(MD).filter(k=>k.startsWith(f+'|')).map(k=>({field:f,value:k.split('|')[1],details:MD[k]}));
 },noSql);
 await setup(false);
 await p.evaluate(()=>window.mnLoad&&window.mnLoad(true));
 await p.evaluate(()=>window.switchCategory('calendar',document.querySelector('.cat-btn[aria-controls="tab-calendar"]')));
 await p.waitForTimeout(800);
 ok('［＋ 面談］ボタンが出る（ログイン中）',await p.evaluate(()=>{const b=document.getElementById('calAddMeetBtn');return !!b&&!b.hidden;}),null);
 ok('種別のチップに「🗓 面談」',await p.evaluate(()=>[...document.querySelectorAll('#calTypeChips .cal-chip')].some(b=>/面談/.test(b.textContent))),null);
 ok('カレンダーに面談の帯（時刻つき）',await p.evaluate(()=>[...document.querySelectorAll('.cal-bar--meeting')].some(b=>/10:00 定例のごあいさつ/.test(b.textContent))),null);
 ok('記録がまだの面談が「📝 記録がまだの面談」に出る',await p.evaluate(()=>/記録がまだの面談/.test(document.getElementById('calMeetingListWrap').textContent)&&!!document.querySelector('#calMeetingListWrap .cmt-rec.is-due')),null);
 // 新しく入れる
 await p.click('#calAddMeetBtn');await p.waitForTimeout(200);
 ok('入力の窓が開く',await p.evaluate(()=>document.getElementById('calMeetModal').classList.contains('open')),null);
 await p.click('#cmtMs [data-cmt="pick"]');await p.waitForTimeout(150);
 ok('マスターを選ぶ小窓＝お客様・サブコン・代理店だけ（港は出ない）',await p.evaluate(()=>{const o=[...document.querySelectorAll('#cmtPick .cmt-opt')];return o.length===4&&!o.some(x=>/東京/.test(x.textContent));}),null);
 await p.fill('#cmtPickQ','物産');await p.waitForTimeout(100);await p.click('#cmtPick .cmt-opt');await p.waitForTimeout(150);
 await p.click('#cmtMs [data-cmt="pick"]');await p.waitForTimeout(150);
 await p.fill('#cmtPickQ','zz');await p.waitForTimeout(100);await p.click('#cmtPick .cmt-opt');await p.waitForTimeout(150);
 ok('2 社つなげる（お客様＋代理店）',await p.evaluate(()=>{const t=document.getElementById('cmtMs').textContent;return /△△物産/.test(t)&&/ZZ Agent/.test(t);}),null);
 await p.fill('#cmtTitleIn','新しい航路のご相談');
 await p.evaluate(()=>{document.getElementById('cmtDate').value=window.__ymd(2);});
 await p.fill('#cmtFrom','14:00');await p.fill('#cmtTo','13:00');
 await p.selectOption('#cmtMethod','online');await p.fill('#cmtPlace','Teams');await p.fill('#cmtAtt','山田・佐藤');
 await p.click('#cmtSave');await p.waitForTimeout(200);
 ok('終わりが始まりより前だと保存しない',await p.evaluate(()=>window.__T.calendar_meetings.length===1&&document.getElementById('calMeetModal').classList.contains('open')),null);
 await p.fill('#cmtTo','15:00');
 if(process.env.SHOT){const b=await p.evaluate(()=>{const r=document.querySelector('#calMeetModal .cal-modal-box').getBoundingClientRect();return {x:r.left,y:r.top,width:r.width,height:r.height};});await p.screenshot({path:process.env.SHOT.replace(/\.png$/,'')+'-入力.png',clip:b});}
 await p.click('#cmtSave');await p.waitForTimeout(400);
 let M=await p.evaluate(()=>window.__T.calendar_meetings.slice());
 const n=M.find(x=>x.title==='新しい航路のご相談');
 ok('保存した中身（日付・時刻・やり方・場所・出席者・2 社）',n&&n.start_time==='14:00'&&n.end_time==='15:00'&&n.method==='online'&&n.place==='Teams'&&n.attendees==='山田・佐藤'&&n.masters.length===2&&n.created_by==='me@x.jp',n);
 ok('保存すると窓が閉じ、「これからの面談」に出る',await p.evaluate(()=>!document.getElementById('calMeetModal').classList.contains('open')&&/これからの面談[\s\S]*新しい航路のご相談/.test(document.getElementById('calMeetingListWrap').textContent)),null);
 if(process.env.SHOT){await p.evaluate(()=>document.getElementById('tab-calendar').scrollIntoView());await p.screenshot({path:process.env.SHOT.replace(/\.png$/,'')+'-カレンダー.png',fullPage:false});}
 // 会社の札を押すとマスター詳細へ
 await p.evaluate(()=>{window.__jump=[];window.statsJumpToMaster=async(f,v,o)=>{window.__jump.push([f,v,o]);};window.statsToggleMasterDetail=(f,v)=>{window.__jump.push(['detail',f,v]);};});
 await p.evaluate(()=>{const b=[...document.querySelectorAll('#calMeetingListWrap .cmt-chip-link')].find(x=>/ZZ Agent/.test(x.textContent));b.click();});await p.waitForTimeout(150);
 ok('一覧の会社の札を押すと、その会社のマスター詳細を開く（代理店）',await p.evaluate(()=>JSON.stringify(window.__jump[0])===JSON.stringify(['agent','ZZ Agent',true])),await p.evaluate(()=>window.__jump));
 ok('一覧で見つからないときは詳細だけ開く',await p.evaluate(()=>window.__jump.some(x=>x[0]==='detail'&&x[1]==='agent'&&x[2]==='ZZ Agent')),null);
 await p.evaluate(()=>{window.__jump=[];const b=[...document.querySelectorAll('.cal-bar--meeting')].find(x=>/新しい航路/.test(x.textContent));b.click();});await p.waitForTimeout(150);
 ok('カレンダーの面談を押すと、まず見るだけの小窓（編集の窓は開かない）',await p.evaluate(()=>{const v=document.getElementById('calMeetView');return !!v&&v.classList.contains('open')&&/新しい航路のご相談/.test(v.textContent)&&!document.getElementById('calMeetModal').classList.contains('open');}),null);
 ok('小窓に［📄 商談の準備］［編集］',await p.evaluate(()=>{const v=document.getElementById('calMeetView');return !!v.querySelector('.cmt-prep[data-n="△△物産"]')&&!!v.querySelector('.cmt-edit');}),null);
 if(process.env.SHOT){const b=await p.evaluate(()=>{const r=document.querySelector('#calMeetView .cal-modal-box').getBoundingClientRect();return {x:r.left,y:r.top,width:r.width,height:r.height};});await p.screenshot({path:process.env.SHOT.replace(/\.png$/,'')+'-見るだけ.png',clip:b});}
 await p.click('#calMeetView .cmt-edit');await p.waitForTimeout(150);
 ok('小窓の［編集］で小窓が閉じて編集の窓',await p.evaluate(()=>!document.getElementById('calMeetView').classList.contains('open')&&document.getElementById('calMeetModal').classList.contains('open')),null);
 await p.evaluate(()=>{const b=[...document.querySelectorAll('#cmtMs .cmt-chip-name')].find(x=>/△△物産/.test(x.textContent));b.click();});await p.waitForTimeout(150);
 ok('予定の窓の会社名を押しても開く（窓は閉じる）',await p.evaluate(()=>window.__jump[0]&&window.__jump[0][0]==='customer'&&window.__jump[0][1]==='△△物産'&&!document.getElementById('calMeetModal').classList.contains('open')),await p.evaluate(()=>window.__jump));
 await p.evaluate(()=>{window.__jump=[];window.CalMeet.edit(window.__T.calendar_meetings.find(x=>x.title==='新しい航路のご相談').id);});await p.waitForTimeout(150);
 await p.fill('#cmtNote','書きかけ');
 await p.evaluate(()=>{document.querySelector('#cmtMs .cmt-chip-name').click();});await p.waitForTimeout(150);
 ok('入力中は開かずに知らせる（書いた内容を消さない）',await p.evaluate(()=>!window.__jump.length&&document.getElementById('calMeetModal').classList.contains('open')&&document.getElementById('cmtNote').value==='書きかけ'),null);
 await p.evaluate(()=>{if(window.modalGuard)window.modalGuard.reset(document.getElementById('calMeetModal'));window.CalMeet.close();});
 // お客様カードへの近道
 ok('お客様とつないだ予定に［🪪 お客様カード］（代理店には出さない）',await p.evaluate(()=>{const it=[...document.querySelectorAll('#calMeetingListWrap .cmt-item')].find(x=>/新しい航路/.test(x.textContent));const bs=it?[...it.querySelectorAll('.cmt-card')]:[];return bs.length===1&&bs[0].dataset.n==='△△物産'&&/お客様カード/.test(bs[0].textContent);}),null);
 await p.evaluate(()=>{const it=[...document.querySelectorAll('#calMeetingListWrap .cmt-item')].find(x=>/新しい航路/.test(x.textContent));it.querySelector('.cmt-card').click();});await p.waitForTimeout(400);
 ok('押すとそのお客様のお客様カードが開く',await p.evaluate(()=>{const o=document.querySelector('.ccd-overlay');return !!o&&!o.hidden&&getComputedStyle(o).display!=='none'&&/△△物産/.test(o.textContent);}),null);
 if(process.env.SHOT){await p.screenshot({path:process.env.SHOT.replace(/\.png$/,'')+'-お客様カード.png'});}
 await p.evaluate(()=>{if(window.customerCardClose)window.customerCardClose();});await p.waitForTimeout(150);
 await p.evaluate(()=>window.CalMeet.edit(window.__T.calendar_meetings.find(x=>x.title==='新しい航路のご相談').id));await p.waitForTimeout(150);
 ok('窓：お客様の札の横に 🪪（代理店には無し）',await p.evaluate(()=>document.querySelectorAll('#cmtMs .cmt-chip-card').length===1),null);
 await p.evaluate(()=>document.querySelector('#cmtMs .cmt-chip-card').click());await p.waitForTimeout(400);
 ok('窓の 🪪 を押すと窓を閉じてお客様カードを開く',await p.evaluate(()=>{const o=document.querySelector('.ccd-overlay');return !document.getElementById('calMeetModal').classList.contains('open')&&!!o&&!o.hidden&&/△△物産/.test(o.textContent);}),null);
 await p.evaluate(()=>{if(window.customerCardClose)window.customerCardClose();});await p.waitForTimeout(150);
 // 訪問：住所のカード
 ok('訪問の予定は、つないだ会社の住所をカードで出す（押すと地図アプリの道案内）',await p.evaluate(()=>{const it=[...document.querySelectorAll('#calMeetingListWrap .cmt-item')].find(x=>/定例のごあいさつ/.test(x.textContent));const a=it&&it.querySelector('.cmt-addr-main');return !!a&&/東京都港区芝浦1-2-3/.test(a.textContent)&&/△△物産/.test(a.textContent)&&a.href.startsWith('https://www.google.com/maps/dir/?api=1&destination=')&&decodeURIComponent(a.href).includes('東京都港区芝浦1-2-3')&&a.target==='_blank';}),null);
 ok('オンラインの予定には住所のカードを出さない',await p.evaluate(()=>{const it=[...document.querySelectorAll('#calMeetingListWrap .cmt-item')].find(x=>/新しい航路/.test(x.textContent));return !!it&&!it.querySelector('.cmt-addr-main,.cmt-addr-none');}),null);
 await p.evaluate(()=>window.CalMeet.edit(window.__T.calendar_meetings.find(x=>x.title==='新しい航路のご相談').id));await p.waitForTimeout(150);
 ok('窓：オンラインのときは出さない',await p.evaluate(()=>document.getElementById('cmtAddr').hidden),null);
 await p.selectOption('#cmtMethod','visit');await p.waitForTimeout(100);
 ok('窓：「訪問」を選ぶとその場で住所のカード（住所のある会社だけ）',await p.evaluate(()=>{const e=document.getElementById('cmtAddr');return !e.hidden&&e.querySelectorAll('.cmt-addr-main').length===1&&/芝浦/.test(e.textContent)&&!/ZZ Agent<\/b>/.test(e.innerHTML);}),null);
 if(process.env.SHOT){const b=await p.evaluate(()=>{const r=document.querySelector('#calMeetModal .cal-modal-box').getBoundingClientRect();return {x:r.left,y:r.top,width:r.width,height:Math.min(r.height,innerHeight-r.top)};});await p.screenshot({path:process.env.SHOT.replace(/\.png$/,'')+'-訪問の住所.png',clip:b});}
 await p.fill('#cmtPlace','');
 await p.evaluate(()=>{const b=[...document.querySelectorAll('#cmtMs .cmt-x[data-cmt="msrm"]')].find(x=>/△△物産/.test(x.getAttribute('aria-label')));b.click();});await p.waitForTimeout(100);
 ok('住所のある会社を外すと「住所がありません」の案内',await p.evaluate(()=>/住所がありません/.test(document.getElementById('cmtAddr').textContent)),null);
 await p.fill('#cmtPlace','横浜市中区1-1');await p.waitForTimeout(100);
 ok('マスターに住所が無いときは「場所」の欄の住所でカード',await p.evaluate(()=>{const a=document.querySelector('#cmtAddr .cmt-addr-main');return !!a&&decodeURIComponent(a.href).includes('横浜市中区1-1');}),null);
 await p.evaluate(()=>{if(window.modalGuard)window.modalGuard.reset(document.getElementById('calMeetModal'));window.CalMeet.close();});
 // 日付を押して予定を追加
 const cellOf=d=>p.evaluate(d=>{const c=document.querySelector('#calGridWrap .cal-day[data-date="'+d+'"]');return !!c;},d);
 const d2=await p.evaluate(()=>window.__ymd(2)), d5=await p.evaluate(()=>window.__ymd(5));
 const sameMonth=await p.evaluate(([a,b])=>a.slice(0,7)===b.slice(0,7)&&a.slice(0,7)===window.__ymd(0).slice(0,7),[d2,d5]);
 if(sameMonth&&await cellOf(d2)){
  await p.click('#calGridWrap .cal-day[data-date="'+d2+'"]',{position:{x:8,y:60}});await p.waitForTimeout(150);
  let qa=await p.evaluate(()=>{const e=document.getElementById('calQuickAdd');return e?{t:e.textContent,adds:[...e.querySelectorAll('.cal-qa-add')].map(x=>x.textContent)}:null;});
  ok('予定のある日を押すと小窓（その日の予定＋この日に追加 3 種類）',qa&&/新しい航路のご相談/.test(qa.t)&&qa.adds.length===3&&/面談/.test(qa.adds[0])&&/休業日/.test(qa.adds[1])&&/サーチャージ/.test(qa.adds[2]),qa);
  if(process.env.SHOT){await p.screenshot({path:process.env.SHOT.replace(/\.png$/,'')+'-日付を押した.png'});}
  await p.click('#calQuickAdd .cal-qa-ev');await p.waitForTimeout(200);
  ok('小窓の予定を押すと、その予定の見るだけの小窓',await p.evaluate(()=>!document.getElementById('calQuickAdd')&&document.getElementById('calMeetView').classList.contains('open')),null);
  await p.click('#calMeetView .cmt-edit');await p.waitForTimeout(200);
  ok('［編集］でその予定が開く',await p.evaluate(()=>/直す/.test(document.getElementById('cmtTitle').textContent)&&document.getElementById('calMeetModal').classList.contains('open')),null);
  await p.evaluate(()=>window.CalMeet.close());
  await p.click('#calGridWrap .cal-day[data-date="'+d5+'"]',{position:{x:8,y:60}});await p.waitForTimeout(150);
  ok('予定の無い日は「予定はありません」',await p.evaluate(()=>/予定はありません/.test(document.getElementById('calQuickAdd').textContent)),null);
  await p.click('#calQuickAdd .cal-qa-add[data-kind="meeting"]');await p.waitForTimeout(200);
  ok('［＋ 面談］でその日を入れた新しい面談の窓',await p.evaluate(d=>document.getElementById('calMeetModal').classList.contains('open')&&/入れる/.test(document.getElementById('cmtTitle').textContent)&&document.getElementById('cmtDate').value===d,d5),null);
  await p.evaluate(()=>window.CalMeet.close());
  await p.click('#calGridWrap .cal-day[data-date="'+d5+'"]',{position:{x:8,y:60}});await p.waitForTimeout(150);
  await p.click('#calQuickAdd .cal-qa-add[data-kind="holiday"]');await p.waitForTimeout(200);
  ok('［＋ 協力会社休業日］でその日を入れた窓',await p.evaluate(d=>document.getElementById('calAddModal').classList.contains('open')&&document.getElementById('calFormHolDate').value===d&&!document.getElementById('calFormId').value,d5),null);
  await p.evaluate(()=>document.getElementById('calAddModal').classList.remove('open'));
  await p.click('#calGridWrap .cal-day[data-date="'+d5+'"]',{position:{x:8,y:60}});await p.waitForTimeout(150);
  await p.click('#calQuickAdd .cal-qa-add[data-kind="surcharge"]');await p.waitForTimeout(200);
  ok('［＋ サーチャージ適用日］は適用開始にその日',await p.evaluate(d=>document.getElementById('calAddModal').classList.contains('open')&&document.getElementById('calFormSurFrom').value===d,d5),null);
  await p.evaluate(()=>document.getElementById('calAddModal').classList.remove('open'));
  await p.click('#calGridWrap .cal-day[data-date="'+d5+'"]',{position:{x:8,y:60}});await p.waitForTimeout(100);
  await p.keyboard.press('Escape');await p.waitForTimeout(100);
  ok('Esc で小窓を閉じる',await p.evaluate(()=>!document.getElementById('calQuickAdd')),null);
  await p.focus('#calGridWrap .cal-day[data-date="'+d5+'"]');await p.keyboard.press('Enter');await p.waitForTimeout(100);
  ok('キーボード（Enter）でも開く',await p.evaluate(()=>!!document.getElementById('calQuickAdd')),null);
  await p.mouse.click(5,5);await p.waitForTimeout(100);
  ok('外を押すと閉じる',await p.evaluate(()=>!document.getElementById('calQuickAdd')),null);
 } else console.log('SKIP 日付を押す試験（月末で日付が翌月にまたがるため）');
 // 種別で絞る
 await p.evaluate(()=>calSetType('meeting'));await p.waitForTimeout(150);
 ok('「🗓 面談」で絞ると面談だけ・サーチャージの一覧は出ない',await p.evaluate(()=>document.querySelectorAll('.cal-bar').length===document.querySelectorAll('.cal-bar--meeting').length&&!document.getElementById('calSurchargeListWrap').textContent.trim()),null);
 await p.evaluate(()=>calSetType('surcharge'));await p.waitForTimeout(150);
 ok('ほかの種別で絞ると面談は出ない',await p.evaluate(()=>!document.querySelector('.cal-bar--meeting')&&!document.getElementById('calMeetingListWrap').textContent.trim()),null);
 await p.evaluate(()=>calSetType(''));await p.waitForTimeout(150);
 // 帯を押して直す
 await p.evaluate(()=>{const b=[...document.querySelectorAll('.cal-bar--meeting')].find(x=>/新しい航路/.test(x.textContent));if(b)b.click();});await p.waitForTimeout(200);
 await p.click('#calMeetView .cmt-edit');await p.waitForTimeout(200);
 ok('帯→小窓の［編集］で「直す」の窓（中身が入っている・削除ボタン・記録のボタン 2 社分）',await p.evaluate(()=>/直す/.test(document.getElementById('cmtTitle').textContent)&&document.getElementById('cmtAtt').value==='山田・佐藤'&&!document.getElementById('cmtDel').hidden&&document.querySelectorAll('#cmtRecs .cmt-rec').length===2),null);
 await p.evaluate(()=>window.CalMeet.close());
 // マスター詳細のニュースタブ
 const mount=(f,nm)=>p.evaluate(async([f,nm])=>{let el=document.getElementById('tPanel');if(el)el.remove();el=document.createElement('div');el.id='tPanel';el.style.cssText='max-width:620px;margin:20px;background:#fff;padding:12px';document.body.prepend(el);await window.mnMountPanel(el,f,nm,()=>{});await new Promise(r=>setTimeout(r,400));},[f,nm]);
 await mount('customer','△△物産');
 let t=await p.evaluate(()=>(document.querySelector('#tPanel .cmt-master')||{}).textContent||'');
 ok('お客様のニュースタブに「🗓 面談の予定」（これから 1 件＋終わったもの）',/面談の予定\s*1\s*件/.test(t)&&/新しい航路のご相談/.test(t)&&/定例のごあいさつ/.test(t),t);
 await mount('agent','ZZ Agent');
 ok('代理店にも同じ予定が出る',await p.evaluate(()=>/新しい航路のご相談/.test((document.querySelector('#tPanel .cmt-master')||{}).textContent||'')),null);
 await mount('customer','△△化学');
 ok('予定の無い会社は「まだありません」＋［＋ 面談の予定を入れる］',await p.evaluate(()=>/まだありません/.test(document.querySelector('#tPanel .cmt-master').textContent)&&!!document.querySelector('#tPanel .cmt-master [data-cmt="new"]')),null);
 await p.click('#tPanel .cmt-master [data-cmt="new"]');await p.waitForTimeout(200);
 ok('マスターから入れると、その会社がはじめからつながっている',await p.evaluate(()=>/△△化学/.test(document.getElementById('cmtMs').textContent)),null);
 await p.evaluate(()=>window.CalMeet.close());
 // 記録を書く（マスター詳細の中で）
 await mount('customer','△△物産');
 if(process.env.SHOT){const b=await p.evaluate(()=>{window.scrollTo(0,0);const r=document.querySelector('#tPanel .cmt-master').getBoundingClientRect();return {x:0,y:Math.max(0,r.top-10),width:Math.min(innerWidth,r.width+60),height:r.height+20};});await p.screenshot({path:process.env.SHOT.replace(/\.png$/,'')+'-マスター.png',clip:b});}
 await p.evaluate(()=>{window.statsJumpToMaster=()=>{};const b=[...document.querySelectorAll('#tPanel .cmt-rec')].find(x=>x.dataset.id==='m1');window.__mnPrefillSet=null;b.click();});
 await p.waitForTimeout(100);
 ok('［📝 記録を書く］でニュースの入力へ渡す中身（🤝 面談・日付・見出し・ひな形）',await p.evaluate(()=>{const x=window.__mnPrefill;return !!x&&x.field==='customer'&&x.name==='△△物産'&&x.date===window.__ymd(-3)&&x.title==='定例のごあいさつ'&&/当社：山田/.test(x.body)&&/やり方：訪問・先方 本社/.test(x.body);}),null);
 await mount('customer','△△物産');
 const f=await p.evaluate(()=>{const e=document.querySelector('#tPanel .mn-form');return {k:e.querySelector('.mn-f-kind').value,d:e.querySelector('.mn-f-date').value,t:e.querySelector('.mn-f-title').value,b:e.querySelector('.mn-f-body').value,pre:!!e.querySelector('.mn-form-pre'),left:window.__mnPrefill};});
 ok('ニュースの入力欄が「🤝 面談」・面談の日・見出し・ひな形で開く（1 回だけ）',f.k==='meeting'&&f.d===await p.evaluate(()=>window.__ymd(-3))&&f.t==='定例のごあいさつ'&&/話したこと：/.test(f.b)&&f.pre&&!f.left,f);
 await p.click('#tPanel .mn-form [data-mn="save"]');await p.waitForTimeout(600);
 ok('保存すると、その予定は「✓ 記録あり」',await p.evaluate(()=>{const b=[...document.querySelectorAll('#tPanel .cmt-rec')].find(x=>x.dataset.id==='m1');return !!b&&b.classList.contains('is-done')&&/記録あり/.test(b.textContent);}),null);
 await mount('sv','□□運輸');
 ok('ほかの会社の入力欄には入らない',await p.evaluate(()=>document.querySelector('#tPanel .mn-f-kind').value==='news'&&!document.querySelector('#tPanel .mn-form-pre')),null);
 // 削除
 await p.evaluate(()=>window.CalMeet.edit('m1'));await p.waitForTimeout(150);
 await p.click('#cmtDel');await p.waitForTimeout(400);
 ok('削除できる（ニュースの記録は残る）',await p.evaluate(()=>!window.__T.calendar_meetings.some(x=>x.id==='m1')&&window.__T.master_news.some(x=>x.kind==='meeting')),null);
 // 一覧の［削除］
 await p.evaluate(async()=>{window.__T.calendar_meetings.push({id:'m9',meet_date:window.__ymd(9),start_time:null,end_time:null,title:'消す予定',method:null,place:null,attendees:null,note:null,masters:[],color:null});await window.CalMeet.load(true);});
 await p.evaluate(()=>window.switchCategory('calendar',document.querySelector('.cat-btn[aria-controls="tab-calendar"]')));await p.evaluate(()=>_calLoad());await p.waitForTimeout(400);
 await p.evaluate(()=>{const b=document.querySelector('#calMeetingListWrap .cmt-del[data-id="m9"]');b.click();});await p.waitForTimeout(400);
 ok('一覧の［削除］でも消せる（確認のあと）',await p.evaluate(()=>!window.__T.calendar_meetings.some(x=>x.id==='m9')&&!/消す予定/.test(document.getElementById('calMeetingListWrap').textContent)),null);
 // SQL 未実行
 await setup(true);
 await p.evaluate(()=>window.switchCategory('calendar',document.querySelector('.cat-btn[aria-controls="tab-calendar"]')));
 await p.evaluate(()=>_calLoad());await p.waitForTimeout(500);
 ok('SQL 未実行でもカレンダーは出る（案内だけ）',await p.evaluate(()=>!!document.querySelector('#calGridWrap .cal-weeks')&&/calendar-meetings\.sql/.test(document.getElementById('calMeetingListWrap').textContent)),null);
 await mount('customer','△△物産');
 ok('SQL 未実行：マスターには何も出さない',await p.evaluate(()=>!document.querySelector('#tPanel .cmt-master')),null);
 ok('JS エラーなし',!errs.length,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');
 await br.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
