// 📡 各国の事前申告のページ（js/filing-page.js）と 🔎 AI ファクトチェック 第 2 版（js/filing-factcheck.js）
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
 // 偽のクラウド（fact_checks）と AI。第 2 版はサーバーが国ごとに保存するので、偽の AI が行を足す
 await p.evaluate(()=>{
  window.__rows=[{id:1,page:'filing',checked_at:new Date(Date.now()-86400000).toISOString(),checked_by:'boss@x.co',cost_usd:3.86,result:{v:1,topics:[{key:'us',name:'🇺🇸 AMS / ISF（米国）',summary:'前の版',items:[{verdict:'changed',field:'締め切り',page:'出港 24 時間前',finding:'積む 24 時間前'}]}]}}];
  window.__writes=[];window.__ai=[];window.__fail=null;window.__lose=null;
  const mk=(t)=>{const st={op:'select',row:null};const q={select(){return q},order(){return q},eq(){return q},limit(){return q},
    insert(row){st.op='insert';st.row=row;window.__writes.push({t,row});return q},single(){return q},
    then(res,rej){return Promise.resolve({data:st.op==='insert'?st.row:window.__rows.slice(),error:null}).then(res,rej);}};return q;};
  window.SupabaseClient={auth:{getSession:async()=>({data:{session:{user:{email:'boss@x.co'}}}})},from:mk,rpc:async()=>({data:null,error:null})};
  window.aiOcrPost=async(body)=>{window.__ai.push(body);await new Promise(r=>setTimeout(r,60));
    if(window.__fail)return window.__fail;
    const items=[{regime:body.topic,field:'締め切り',page:'24 時間前',verdict:'ok',finding:'公式と同じ',fix:'',sources:[{title:'公式',url:'https://www.example.gov/a'}]}];
    if(body.key==='US')items.push({regime:'ISF',field:'罰則',page:'$5,000',verdict:'changed',finding:'額が違う',fix:'「1 件 $5,000」と書く',sources:[{title:'CBP',url:'https://www.cbp.gov/x'}]});
    if(body.key==='VGM')items.push({regime:'VGM',field:'提出先',page:'船社へ',verdict:'unclear',finding:'確かめられない',fix:'',sources:[]});
    const first=body.stage==='first';window.__rows.unshift({id:Date.now()+Math.random(),page:'filing',checked_at:new Date().toISOString(),checked_by:'boss@x.co',cost_usd:first?0.35:0.7,model:first?'claude-sonnet-5-5':'claude-opus-5-5',result:{v:2,topics:[{key:body.key,name:body.topic,stage:first?'first':'confirm',summary:body.topic+' のまとめ',items}]}});
    if(window.__lose===body.key)return {ok:false,error:'network',message:'通信できませんでした'};   // サーバーは保存したが画面は通信を失った
    return {ok:true,key:body.key,stage:first?'first':'confirm',saved:true,id:7,summary:'',items,usage:{model:first?'claude-sonnet-5-5':'claude-opus-5-5',usd:first?0.35:0.7}};};
  window.uiConfirm=async(o)=>{window.__confirm=o;return true;};
  window._myRole='member';
 });
 await p.evaluate(()=>switchTab('filing'));
 await p.waitForTimeout(500);
 const txt=()=>p.evaluate(()=>document.getElementById('ffcCard').innerText);
 const det=()=>p.evaluate(()=>document.getElementById('filDetail').innerText);

 // ---------- ページ ----------
 ok('古い一覧の表・詳しいカードは無くなり、国を選ぶページになった',await p.evaluate(()=>!document.querySelector('#tab-filing table.inco-table')&&!!document.querySelector('#filRoot .fil-list')&&!!document.getElementById('filDetail')));
 const list=await p.evaluate(()=>[...document.querySelectorAll('#filRoot .fil-lc')].map(b=>b.dataset.cc));
 ok('一覧に VGM（全世界）・米国・EU・インド・UAE などが並ぶ',list[0]==='VGM'&&['US','EU','IN','AE','JP','CA','GB','EG'].every(c=>list.includes(c))&&list.length>=10,list);
 let d=await det();
 ok('はじめは米国：AMS・ISF の項目（締め切り・だれが）とくわしい解説（10 項目）',/米国/.test(d)&&/ISF/.test(d)&&/締め切り/.test(d)&&/だれが/.test(d)&&/くわしい解説/.test(d)&&/Manufacturer|製造者/.test(d),d.slice(0,400));
 await p.click('#filRoot .fil-lc[data-cc="IN"]');d=await det();
 ok('インドを選ぶと SCMTR・SAM（直した内容）',/SCMTR|SAM/.test(d)&&/5 万ルピー/.test(d),d.slice(0,300));
 await p.fill('#filQ','ドイツ');await p.waitForTimeout(250);
 const q=await p.evaluate(()=>[...document.querySelectorAll('#filRoot .fil-lc')].map(b=>b.dataset.cc));
 ok('「ドイツ」で探すと EU が出る（加盟国の名前で探せる）',q.includes('EU')&&!q.includes('US'),q);
 await p.click('#filRoot .fil-lc[data-cc="EU"]');d=await det();
 ok('EU：ICS2 の項目',/ICS2/.test(d),d.slice(0,200));
 await p.fill('#filQ','');await p.waitForTimeout(200);
 await p.evaluate(()=>filingOpen('DE'));await p.waitForTimeout(200);d=await det();
 ok('filingOpen(DE)＝ドイツを開き、EU 共通の ICS2 を一緒に出す',/ドイツ/.test(d)&&/EU 共通/.test(d)&&/ICS2/.test(d),d.slice(0,300));
 ok('filingKeyOf：ドイツ→EU・米国→US・VGM→VGM・載っていない国→空',await p.evaluate(()=>filingKeyOf('DE')==='EU'&&filingKeyOf('us')==='US'&&filingKeyOf('VGM')==='VGM'&&filingKeyOf('ZZ')===''));
 const tops=await p.evaluate(()=>filingTopics().map(t=>({key:t.key,n:t.text.length})));
 ok('チェックする単位：VGM と事前申告のある国ごとに文がある',tops[0].key==='VGM'&&tops.length===list.length&&tops.every(t=>t.n>60),tops);
 const usTxt=await p.evaluate(()=>filingTopicText('US'));
 ok('米国の文に項目（締め切り・だれが）とくわしい解説が入り、ほかの国は入らない',/締め切り：/.test(usTxt)&&/くわしい解説/.test(usTxt)&&!/ICEGATE|ACID/.test(usTxt),usTxt.slice(0,300));
 await p.evaluate(()=>document.getElementById('filAll').open=true);
 ok('早見表（全部の国を並べて比べる）が下に畳んである',await p.evaluate(()=>document.querySelectorAll('#filAll tbody tr').length>=10));
 await p.evaluate(()=>document.getElementById('filAll').open=false);

 // ---------- ファクトチェック：読み込み（第 1 版の行だけ） ----------
 let t=await txt();
 ok('メンバー：［チェックする］は出ない・前の版の結果は畳んで残す',/実行は管理者だけ/.test(t)&&!(await p.$('#ffcRun'))&&!!(await p.$('#ffcLegacy'))&&/前のページの記載へのチェック/.test(t),t);
 ok('第 1 版の行は国の印に数えない（米国に ⚠ が付かない）',await p.evaluate(()=>!document.querySelector('.fil-lc[data-cc="US"] .fil-mk')&&ffcStatus('US')===null));
 // 管理者
 await p.evaluate(()=>{window._myRole='admin';window.ffcOnAuth({email:'boss@x.co'});filingOpen('US');});
 await p.waitForTimeout(400);
 ok('管理者：範囲の選択（選んでいる国・まだ/古い国・全部）と［🔎 チェックする］',await p.evaluate(()=>{const s=document.getElementById('ffcScope');return !!document.getElementById('ffcRun')&&s&&s.value==='sel'&&/米国/.test(s.options[0].text)&&s.options.length===3&&/\$0\.50/.test(s.options[0].text);}));
 ok('国のカードに「まだチェックしていません」と［🔎 この国をチェック］',/まだチェックしていません/.test(await det())&&!!(await p.$('#filDetail [data-ffc="one"][data-key="US"]')));
 // 1 か国
 await p.click('#ffcRun');
 await p.waitForTimeout(20);
 const conf=await p.evaluate(()=>window.__confirm);
 ok('確認の窓：チームの使用量・2 段がまえ（Sonnet→Opus）・目安の料金・送るのはページの文だけ',/チームの AI 使用量/.test(conf.lines.join())&&/Sonnet/.test(conf.lines.join())&&/Opus で確かめ直し/.test(conf.lines.join())&&/\$0\.50/.test(conf.lines.join())&&/ページに書いてある文だけ/.test(conf.lines.join()),conf);
 await p.waitForFunction(()=>!document.getElementById('ffcProg'),null,{timeout:8000});await p.waitForTimeout(200);
 let ai=await p.evaluate(()=>window.__ai);
 ok('選んでいる国（米国）だけを key つきで、まず Sonnet（stage first）・⚠ が出たので Opus で確かめ直し',ai.length===2&&ai[0].stage==='first'&&!ai[1].stage&&ai[1].key==='US'&&ai[0].action==='factCheck'&&ai[0].key==='US'&&/米国/.test(ai[0].topic)&&/^\d{4}-\d{2}-\d{2}$/.test(ai[0].today)&&ai[0].text.length>60,ai);
 ok('画面は表に書かない（保存はサーバー）',(await p.evaluate(()=>window.__writes.length))===0);
 d=await det();
 ok('国のカードに今日の結果（⚠ 1・✓）と直し方の案・根拠のリンク',/今日/.test(d)&&/直し方の案/.test(d)&&await p.evaluate(()=>{const c=document.querySelector('[data-ffc-country="US"]');return c&&c.open&&c.classList.contains('is-changed')&&!!c.querySelector('a[href="https://www.cbp.gov/x"][rel~="noopener"]');}),d.slice(0,300));
 ok('国のカードに「Opus で確かめ直し」',/Opus で確かめ直し/.test(d),d.slice(0,200));
 ok('一覧の米国に ⚠ の印',await p.evaluate(()=>!!document.querySelector('.fil-lc[data-cc="US"] .fil-mk.is-changed')));
 t=await txt();
 ok('箱：最終チェックの日付・だれ・チェック済み 1 / N・数の札',/最終チェック：\d{4}\/\d{2}\/\d{2}/.test(t)&&/boss/.test(t)&&/チェック済み 1 \//.test(t)&&/変わっているかも 1/.test(t),t.slice(0,300));
 // まだ/古い国をまとめて（1 つは通信が切れたが、サーバーで保存済み）
 await p.evaluate(()=>{window.__ai=[];window.__lose='CA';});
 await p.selectOption('#ffcScope','stale');
 await p.click('#ffcRun');
 await p.waitForTimeout(30);
 const prog=await p.evaluate(()=>document.getElementById('ffcProg')?.innerText||'');
 ok('実行中は「調べています… n / N」',/調べています/.test(prog),prog);
 await p.waitForFunction(()=>!document.getElementById('ffcProg'),null,{timeout:15000});await p.waitForTimeout(200);
 const aiAll=await p.evaluate(()=>window.__ai.map(x=>x.key+(x.stage?':1':':2')));ai=[...new Set(aiAll.map(x=>x.split(':')[0]))];
 ok('「まだ・古い国」は米国を除いた全部を送る（2 つずつ）',!ai.includes('US')&&ai.length===list.length-1&&ai.includes('VGM'),ai);
 ok('確かめ直し（Opus）は ❓ の VGM と、通信が切れたカナダだけ',aiAll.filter(x=>x.endsWith(':2')).sort().join()==='CA:2,VGM:2',aiAll.filter(x=>x.endsWith(':2')));
 ok('合っていた国は「Sonnet で下調べ」のまま',await p.evaluate(()=>{filingOpen('JP');return /Sonnet で下調べ/.test(document.getElementById('filDetail').innerText);}));
 ok('通信が切れた国（カナダ）も、サーバーが保存した結果を読み直して出す',await p.evaluate(()=>!!ffcStatus('CA')&&!!document.querySelector('.fil-lc[data-cc="CA"] .fil-mk')));
 ok('VGM は ❓、ほかは ✓ の印',await p.evaluate(()=>!!document.querySelector('.fil-lc[data-cc="VGM"] .fil-mk.is-unclear')&&!!document.querySelector('.fil-lc[data-cc="JP"] .fil-mk.is-ok')));
 if(SHOT){fs.mkdirSync(SHOT,{recursive:true});await p.evaluate(()=>{filingOpen('US');});await p.waitForTimeout(400);await p.waitForTimeout(8500);await p.evaluate(()=>{document.getElementById('ffcCard').scrollIntoView();window.scrollBy(0,-120);});await p.waitForTimeout(300);await p.screenshot({path:path.join(SHOT,`ファイリング-${W<600?'スマホ':'PC'}.png`),fullPage:false});
   await p.evaluate(()=>{document.getElementById('filDetail').scrollIntoView();window.scrollBy(0,-120);});await p.waitForTimeout(400);await p.screenshot({path:path.join(SHOT,`ファイリング-国カード-${W<600?'スマホ':'PC'}.png`),fullPage:false});}
 // もう一度：30 日以内は一言そえる
 await p.evaluate(()=>{window.__lose=null;filingOpen('US');});await p.waitForTimeout(200);
 await p.click('#filDetail [data-ffc="one"][data-key="US"]');await p.waitForTimeout(20);
 ok('国のカードの［この国をチェック］も確認の窓・30 日以内は一言そえる',/チェック済みです/.test((await p.evaluate(()=>window.__confirm)).lines[0]));
 await p.waitForFunction(()=>!document.getElementById('ffcProg'),null,{timeout:8000});
 // サーバーが古い → 残りを止める
 await p.evaluate(()=>{window.__ai=[];window.__fail={ok:false,error:'bad_action',message:'使えない操作です'};});
 await p.selectOption('#ffcScope','all');await p.click('#ffcRun');
 await p.waitForFunction(()=>!document.getElementById('ffcProg'),null,{timeout:8000});
 ok('同じ理由で止まるエラーなら残りを送らない',(await p.evaluate(()=>window.__ai.length))<=2);
 // 古い結果はメンバーにも見え、色を変える
 await p.evaluate(()=>{window._myRole='member';window.__rows.forEach(r=>{r.checked_at=new Date(Date.now()-200*86400000).toISOString();});window.ffcOnAuth({email:'m@x.co'});filingOpen('US');});
 await p.waitForTimeout(400);
 d=await det();
 ok('メンバーにも国の結果と「200 日前」が見え、［この国をチェック］は出ない',/200 日前/.test(d)&&!!(await p.$('#filDetail .ffc-days.is-old'))&&!(await p.$('#filDetail [data-ffc="one"]')),d.slice(0,200));
 ok('ページのエラーが無い',!errs.length,errs);
 await b.close();srv.close();
 console.log(fail?`❌ ${fail} 件 NG`:'✅ すべて OK');process.exit(fail?1:0);
})();
