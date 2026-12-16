// 🔎 ファイリングルールの AI ファクトチェック（js/filing-factcheck.js）
//   node scripts/design-tests/filing-factcheck-test.js          （現行）
//   THEME=1 node scripts/design-tests/filing-factcheck-test.js  （Industry）
//   W=390 node scripts/design-tests/filing-factcheck-test.js    （スマホ幅）
//   SHOT=<dir> で画面を保存
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
let fail=0;const ok=(n,c,x)=>{if(!c)fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?theme=${process.env.THEME?'industry':'classic'}`;
 const W=+process.env.W||1400, SHOT=process.env.SHOT;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:W,height:900},locale:'ja-JP',deviceScaleFactor:SHOT?2:1});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();p.setDefaultTimeout(8000);
 const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 // 偽のクラウド（fact_checks）と AI
 await p.evaluate(()=>{
  window.__rows=[];window.__writes=[];window.__ai=[];window.__fail=null;
  const mk=(t)=>{const st={op:'select',row:null};const q={select(){return q},order(){return q},eq(){return q},limit(){return q},
    insert(row){st.op='insert';st.row=row;return q},
    single(){return q},
    then(res,rej){let out;if(st.op==='insert'){const r={id:Date.now(),checked_at:new Date().toISOString(),checked_by:'boss@x.co',...st.row};window.__writes.push({t,row:st.row});window.__rows.unshift(r);out={data:r,error:null};}
      else out={data:window.__rows.slice(0,1),error:null};
      return Promise.resolve(out).then(res,rej);}};return q;};
  window.SupabaseClient={auth:{getSession:async()=>({data:{session:{user:{email:'boss@x.co'}}}})},from:mk,rpc:async()=>({data:null,error:null})};
  window.aiOcrPost=async(body)=>{window.__ai.push(body);await new Promise(r=>setTimeout(r,60));
    if(window.__fail)return window.__fail;
    const changed=/AMS/.test(body.topic);
    return {ok:true,summary:body.topic+' のまとめ',items:[
      {regime:body.topic,field:'提出期限',page:'24 時間前',verdict:'ok',finding:'公式と同じ',fix:'',sources:[{title:'公式',url:'https://www.example.gov/a'}]},
      ...(changed?[{regime:'AMS',field:'罰則',page:'DO NOT LOAD命令・罰金',verdict:'changed',finding:'罰金の額が変わった',fix:'「1 件 $5,000」と書く',sources:[{title:'CBP',url:'https://www.cbp.gov/x'}]}]:[]),
      ...(/VGM/.test(body.topic)?[{regime:'VGM',field:'提出先',page:'船社へ',verdict:'unclear',finding:'確かめられない',fix:'',sources:[]}]:[])],
      usage:{model:'claude-opus-5-5',usd:0.12}};};
  window.uiConfirm=async(o)=>{window.__confirm=o;return true;};
  window._myRole='member';
 });
 await p.evaluate(()=>switchTab('filing'));
 await p.waitForTimeout(400);
 const txt=()=>p.evaluate(()=>document.getElementById('ffcCard').innerText);
 let t=await txt();
 ok('箱が一覧の表の上に出る',await p.evaluate(()=>{const c=document.getElementById('ffcCard');const tbl=document.querySelector('#tab-filing table.inco-table');return !!c&&!!tbl&&(c.compareDocumentPosition(tbl)&Node.DOCUMENT_POSITION_FOLLOWING)>0;}));
 ok('まだチェックしていない・メンバーには［チェックする］が出ない',/まだチェックしていません/.test(t)&&/実行は管理者だけ/.test(t)&&!(await p.$('#ffcRun')),t);
 // 制度ごとの文
 const tops=await p.evaluate(()=>window.ffcDebug.topics());
 ok('9 つの制度すべてに文がある',tops.length===9&&tops.every(x=>x.chars>40),tops);
 const us=await p.evaluate(()=>window.ffcDebug.topicText('us'));
 ok('米国の文に一覧の行（AMS・ISF）と詳しいカードが入り、ほかの国は入らない',/AMS/.test(us)&&/ISF/.test(us)&&/米国CBP/.test(us)&&!/【🇪🇬/.test(us)&&!/ICEGATE/.test(us)&&/AMS Automated/.test(us),us.slice(0,300));
 ok('一覧の行は「見出し：値」の形',/提出期限（海上）.*：積出港出港 ?24/.test(us),us.slice(0,300));
 // 管理者
 await p.evaluate(()=>{window._myRole='admin';window.ffcOnAuth({email:'boss@x.co'});});
 await p.waitForTimeout(300);
 ok('管理者には［🔎 チェックする］が出る',!!(await p.$('#ffcRun')));
 await p.click('#ffcRun');
 await p.waitForTimeout(150);
 const prog=await p.evaluate(()=>document.getElementById('ffcProg')?.innerText||'');
 ok('実行中は「調べています… n / 9」',/調べています/.test(prog)&&/\/ 9/.test(prog),prog);
 const conf=await p.evaluate(()=>window.__confirm);
 ok('確認の窓：チームの使用量・Opus・送るのはページの文だけ',/チームの AI 使用量/.test(conf.lines.join())&&/Opus/.test(conf.lines.join())&&/ページに書いてある文だけ/.test(conf.lines.join()),conf);
 await p.waitForFunction(()=>!document.getElementById('ffcProg'),null,{timeout:8000});
 const ai=await p.evaluate(()=>window.__ai);
 ok('9 つの制度を 1 回ずつ AI に送る（action factCheck・今日の日付）',ai.length===9&&ai.every(x=>x.action==='factCheck'&&x.text&&/^\d{4}-\d{2}-\d{2}$/.test(x.today))&&ai.some(x=>x.topic==='AMS / ISF（米国）'),ai.map(x=>x.topic));
 const w=await p.evaluate(()=>window.__writes);
 ok('結果を fact_checks に 1 行保存（ページ・料金・制度ごとの結果・数）',w.length===1&&w[0].t==='fact_checks'&&w[0].row.page==='filing'&&w[0].row.cost_usd===1.08&&w[0].row.result.topics.length===9&&w[0].row.result.counts.changed===1&&w[0].row.model==='claude-opus-5-5',w[0]&&{...w[0].row,result:w[0].row.result.counts});
 t=await txt();
 ok('実行日（今日）とだれが実行したかを出す',/最終チェック：\d{4}\/\d{2}\/\d{2}/.test(t)&&/今日/.test(t)&&/boss/.test(t),t.slice(0,200));
 ok('数の札：変わっているかも 1・確かめられない 1・合っている',/変わっているかも 1/.test(t)&&/確かめられない 1/.test(t)&&/合っている 9/.test(t),t);
 ok('変わっているものがあれば結果を開いておく・直し方の案と根拠のリンク',await p.evaluate(()=>{const a=document.getElementById('ffcAll');const us=document.querySelector('[data-ffc-topic="us"]');return a.open&&us.open&&/直し方の案/.test(us.innerText)&&!!us.querySelector('a[href="https://www.cbp.gov/x"][target="_blank"][rel~="noopener"]');}));
 ok('変わっているかもの項目が先に並ぶ',await p.evaluate(()=>document.querySelector('[data-ffc-topic="us"] .ffc-item').classList.contains('ffc-changed')));
 const tags=await p.evaluate(()=>[...document.querySelectorAll('#tab-filing .ffc-rowtag')].map(b=>b.closest('tr').querySelector('td').innerText.split('\n')[0]));
 ok('一覧の表の AMS・ISF の行に「⚠ 要確認」の札',tags.length===2&&tags.some(x=>/AMS/.test(x))&&tags.some(x=>/ISF/.test(x)),tags);
 await p.evaluate(()=>{document.getElementById('ffcAll').open=false;document.querySelector('[data-ffc-topic="us"]').open=false;});
 await p.click('#tab-filing .ffc-rowtag');
 await p.waitForTimeout(200);
 ok('札を押すと結果のその制度が開く',await p.evaluate(()=>document.getElementById('ffcAll').open&&document.querySelector('[data-ffc-topic="us"]').open));
 if(SHOT){fs.mkdirSync(SHOT,{recursive:true});await p.evaluate(()=>{document.getElementById('ffcCard').scrollIntoView();window.scrollBy(0,-150);});await p.waitForTimeout(1800);await p.screenshot({path:path.join(SHOT,`ファクトチェック-${W<600?'スマホ':'PC'}.png`),fullPage:false});}
 // もう一度：30 日以内は一言そえる
 await p.click('#ffcRun');await p.waitForTimeout(100);
 ok('30 日以内にチェック済みなら確認の窓で一言そえる',/チェック済みです/.test((await p.evaluate(()=>window.__confirm)).lines[0]));
 await p.waitForFunction(()=>!document.getElementById('ffcProg'),null,{timeout:8000});
 // サーバーが古い・管理者でない → 残りを止め、保存しない
 await p.evaluate(()=>{window.__ai=[];window.__writes=[];window.__fail={ok:false,error:'bad_action',message:'使えない操作です'};});
 await p.click('#ffcRun');
 await p.waitForFunction(()=>!document.getElementById('ffcProg'),null,{timeout:8000});
 const n2=await p.evaluate(()=>[window.__ai.length,window.__writes.length]);
 ok('同じ理由で止まるエラーなら残りを送らず、保存もしない',n2[0]<=2&&n2[1]===0,n2);
 // 読み込み：前の結果を開いた人にも見せる
 await p.evaluate(()=>{window._myRole='member';window.__rows[0].checked_at=new Date(Date.now()-200*86400000).toISOString();window.ffcOnAuth({email:'m@x.co'});});
 await p.waitForTimeout(300);
 t=await txt();
 ok('メンバーにも前の結果と「200 日前」が見える（古いときは色を変える）',/200 日前/.test(t)&&!!(await p.$('.ffc-days.is-old'))&&!(await p.$('#ffcRun')),t.slice(0,200));
 ok('ページのエラーが無い',!errs.length,errs);
 await b.close();srv.close();
 console.log(fail?`❌ ${fail} 件 NG`:'✅ すべて OK');process.exit(fail?1:0);
})();
