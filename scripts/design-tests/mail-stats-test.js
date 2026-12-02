// 📨 メールの統計（js/mail-stats.js）：CSV の取り込み・送る中身・保存・分析。メールはすべて架空。
//   node scripts/design-tests/mail-stats-test.js（既定 Industry）／THEME=classic／W=390／OUT=<dir> で画面を撮る／MISSING=1 で SQL 未実行
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
let fail=0,pass=0;const ok=(n,c,x)=>{if(!c)fail++;else pass++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const W=+process.env.W||1400, OUT=process.env.OUT, MISSING=!!process.env.MISSING;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:W,height:900},locale:'ja-JP'});
 if(process.env.THEME==='classic') await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:false,doc:false}))}catch(e){}});
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 await p.evaluate(MISSING=>{
  const T={mail_log:[]};window.__T=T;window.__rpc=[];
  const q=tb=>{const api={select(){return api},gte(){return api},order(){return api},range(a,b){api._r=[a,b];return api},
   then(res){if(MISSING||!T[tb]){res({data:null,error:{message:'relation "'+tb+'" does not exist'}});return;}const [a,b]=api._r||[0,999];res({data:T[tb].slice(a,b+1),error:null});}};return api;};
  window.cloudGetClient=()=>({from:q,rpc:async(fn,args)=>{window.__rpc.push([fn,args]);if(MISSING)return {data:null,error:{message:'function does not exist',code:'PGRST202'}};
    if(fn==='mail_log_import'){let added=0,updated=0;args.p_items.forEach(it=>{const o=T.mail_log.find(x=>x.msg_hash===it.m);if(o){updated++;if(it.g.length)o.categories=it.g;return;}added++;T.mail_log.push({msg_hash:it.m,conv_hash:it.c,mailbox:it.b,received_at:it.t,direction:it.d,sender_domain:it.s,cc_count:it.n,keys:it.k,categories:it.g});});return {data:{ok:true,added,updated,skipped:0},error:null};}
    if(fn==='mail_log_delete'){const n=T.mail_log.filter(x=>x.mailbox===args.p_mailbox).length;T.mail_log=T.mail_log.filter(x=>x.mailbox!==args.p_mailbox);return {data:{ok:true,deleted:n},error:null};}
    return {data:null,error:{message:'?'}};},auth:{getSession:async()=>({data:{session:{access_token:'t'}}})}});
  window.cloudCurrentUser=()=>({email:'me@x.jp'});window._myRole='admin';window.uiConfirm=async()=>true;
  window.mdGetAll=f=>f==='customer'?[{value:'架空商事',details:{mailDomains:'shipper.example.co.jp'}}]:f==='sv'?[{value:'架空エージェント',details:{mailDomains:'@agent.example.com, other.example'}}]:[];
  window.cloudGetAllRows=()=>[{id:'case1',name:'架空の案件',data:{fields:{'qf-ref':'99-261101-001','qf-core-ref':'EXP2611234-00','qf-cp-keys':JSON.stringify({1:{bl:'',bk:'BKG777777',ctn:''}})}}}];
  window.__loaded=[];window.cloudLoadPreset=id=>window.__loaded.push(id);
 },MISSING);
 const d=n=>{const x=new Date(Date.now()-n*86400000);return x.getFullYear()+'/'+String(x.getMonth()+1).padStart(2,'0')+'/'+String(x.getDate()).padStart(2,'0');};
 const CSV='Subject,Sender.Address,DisplayTo,DisplayCc,DateTimeReceived,Categories,Folder Path,ConversationId,Id\n'+
  `"Booking No: BKG777777 / EXP2611234-00",jim@agent.example.com,sales@ourco.co.jp,"a@x.jp; b@y.com",${d(5)} 9:10,見積,\\Inbox\\,CV1,ID1\n`+
  `"RE: Booking No: BKG777777 / EXP2611234-00",sales@ourco.co.jp,jim@agent.example.com,,${d(5)} 9:40,,\\Sent Items\\,CV1,ID2\n`+
  `"Rate inquiry (secret subject)",tom@shipper.example.co.jp,sales@ourco.co.jp,,${d(4)} 14:00,進捗照会,\\Inbox\\,CV2,ID3\n`+
  `"Unknown sender",x@unknown.example.net,sales@ourco.co.jp,,${d(3)} 22:00,,\\Inbox\\,CV3,ID4\n`+
  `"broken",y@z.example,sales@ourco.co.jp,,yesterday,,\\Inbox\\,CV4,ID5\n`;
 await p.evaluate(()=>document.querySelector('.cat-btn[aria-controls="tab-mailstats"]').click());await p.waitForTimeout(400);
 ok('「その他」に「📨 メールの統計」・タブが開く',await p.evaluate(()=>document.getElementById('tab-mailstats').classList.contains('active')&&!!document.querySelector('#msRoot .ms-import')),null);
 ok(MISSING?'SQL 未実行のときは案内':'保存した記録が無いときは空の案内',await p.evaluate(m=>m?/サーバー側の準備がまだ/.test(document.getElementById('msRoot').textContent):!!document.querySelector('#msRoot .ms-empty'),MISSING),null);
 await p.fill('#msBox','営業部');await p.fill('#msOwn','ourco.co.jp');await p.evaluate(()=>document.getElementById('msOwn').dispatchEvent(new Event('change',{bubbles:true})));
 await p.setInputFiles('#msFile',{name:'mail.csv',mimeType:'text/csv',buffer:Buffer.from('﻿'+CSV)});await p.waitForTimeout(400);
 const rd=await p.evaluate(()=>document.querySelector('#msRoot .ms-readres').textContent);
 ok('読み取り結果：4 通（受信 3・送信 1）・読めなかった行 1（行番号）',/4\s*通（受信 3・送信 1）/.test(rd)&&/読めなかった行 1（6 行目/.test(rd),rd);
 const pv=await p.evaluate(()=>document.querySelector('#msRoot .ms-prev').textContent);
 ok('送る内容の見本に、件名・メールアドレスは出ない（番号・ドメインだけ）',/agent\.example\.com/.test(pv)&&/BKG777777/.test(pv)&&!/@/.test(pv)&&!/secret|Rate inquiry/.test(pv),pv);
 ok('このファイルだけで分析（保存しない）が出る',await p.evaluate(()=>{const t=document.getElementById('msRoot').textContent;return /読み込んだファイルだけ/.test(t)&&/受信/.test(document.querySelector('.ms-tiles').textContent);}),null);
 const an=await p.evaluate(()=>({tiles:[...document.querySelectorAll('.ms-tile')].map(e=>e.textContent),dom:document.querySelector('#msAnH').parentNode.querySelector('.ms-tbl').textContent,txt:document.getElementById('msRoot').textContent}));
 ok('数字：受信 3・送信 1・スレッド 3・初回返信 30 分',/^3受信/.test(an.tiles[0])&&/^1送信/.test(an.tiles[1])&&/^3スレッド/.test(an.tiles[2])&&/30 分/.test(an.tiles[3]),an.tiles);
 ok('相手先にマスターの名前（サブコン・お客様）・分からないものは未登録',/架空エージェント/.test(an.dom)&&/架空商事/.test(an.dom)&&/unknown\.example\.net未登録/.test(an.dom),an.dom);
 ok('返信していないスレッド（24 時間以上）＝ 2',/^2返信していないスレッド/.test(an.tiles[4]),an.tiles[4]);
 ok('案件とのつながり（番号で 1 スレッド・案件名）',/案件につながったスレッド 1/.test(an.txt)&&/99-261101-001 \/ 架空の案件/.test(an.txt),null);
 ok('曜日×時間の表・日ごとの棒が出る',await p.evaluate(()=>document.querySelectorAll('.ms-heat tbody tr').length===7&&document.querySelectorAll('.ms-day').length>=3),null);
 if(OUT) await p.screenshot({path:OUT+'/mail-stats'+(W<600?'-phone':'')+'.png',fullPage:true});
 await p.evaluate(()=>document.querySelector('[data-ms-case="case1"]').click());await p.waitForTimeout(300);
 ok('案件の名前を押すと見積でその案件を開く',await p.evaluate(()=>window.__loaded[0]==='case1'),null);
 await p.evaluate(()=>document.querySelector('.cat-btn[aria-controls="tab-mailstats"]').click());await p.waitForTimeout(300);
 // 保存
 await p.evaluate(()=>document.querySelector('[data-ms="save"]').click());await p.waitForTimeout(800);
 const rpc=await p.evaluate(()=>window.__rpc.filter(x=>x[0]==='mail_log_import').map(x=>x[1].p_items));
 if(MISSING){
  ok('SQL 未実行なら保存ボタンは押せない（理由つき）',await p.evaluate(()=>document.querySelector('[data-ms="save"]').disabled&&/準備（SQL）がまだ/.test(document.getElementById('msWhy').textContent)),null);
 } else {
  const items=rpc[0]||[];
  ok('保存：4 通を送る',items.length===4,items.length);
  const js=JSON.stringify(items);
  ok('送る中身に件名・メールアドレス・元の ID は無い（ハッシュ）',!/@|secret|Booking|Rate inquiry|CV1|"ID1"/.test(js)&&items.every(x=>/^[0-9a-f]{64}$/.test(x.m)&&/^[0-9a-f]{64}$/.test(x.c)),js.slice(0,300));
  ok('送る中身：取り込み先・受信／送信・ドメイン・CC・番号・分類',items[0].b==='営業部'&&items[0].d==='in'&&items[0].s==='agent.example.com'&&items[0].n===2&&items[0].k.includes('EXP2611234-00')&&items[0].g[0]==='見積'&&items[1].d==='out'&&items[1].s==='agent.example.com',items[0]);
  ok('保存のあとはチームの記録を表示（取り込み先で絞る）',await p.evaluate(()=>/保存しました：新しく 4 通/.test(document.getElementById('msRoot').textContent)&&window.mailStats.state.src==='saved'&&window.mailStats.state.box==='営業部'&&/^3受信/.test(document.querySelector('.ms-tile').textContent)),null);
  await p.evaluate(()=>document.querySelector('[data-ms="save"]').click());await p.waitForTimeout(600);
  ok('同じファイルをもう一度保存しても増えない（前に取り込んだもの 4 通）',await p.evaluate(()=>window.__T.mail_log.length===4&&/前に取り込んだもの 4 通/.test(document.getElementById('msRoot').textContent)),null);
  await p.evaluate(()=>{window._myRole='viewer';window.mailStats.render();});
  ok('閲覧のみの人は保存できない（理由つき）',await p.evaluate(()=>document.querySelector('[data-ms="save"]').disabled&&/閲覧のみ/.test(document.getElementById('msWhy').textContent)),null);
  await p.evaluate(()=>{window._myRole='admin';window.mailStats.render();});
  await p.evaluate(()=>document.querySelector('[data-ms="delbox"]').click());await p.waitForTimeout(500);
  ok('管理者は取り込み先ごとに消せる',await p.evaluate(()=>window.__T.mail_log.length===0&&/記録を 4 通消しました/.test(document.getElementById('msRoot').textContent)),null);
 }
 // 列の対応を直す
 await p.evaluate(()=>window.mailStats.readText('jp.csv','受信日時,差出人,件名\n2026/11/02 10:00,a@b.example,hi\n'));await p.waitForTimeout(300);
 ok('日本語の見出しも自動で対応',await p.evaluate(()=>/読み取れたメール 1/.test(document.querySelector('.ms-readres').textContent)),null);
 await p.evaluate(()=>window.mailStats.readText('x.csv','A,B\n2026/11/02 10:00,a@b.example\n'));await p.waitForTimeout(300);
 ok('見出しが分からないときは列の対応を開いて案内',await p.evaluate(()=>document.querySelector('.ms-map').open&&/受信日時と差出人の列を選んで/.test(document.querySelector('.ms-readres').textContent)),null);
 await p.selectOption('[data-ms-map="time"]','0');await p.selectOption('[data-ms-map="from"]','1');await p.waitForTimeout(200);
 ok('列を選ぶと読み直す',await p.evaluate(()=>/読み取れたメール 1/.test(document.querySelector('.ms-readres').textContent)),null);
 ok('マスターの詳細に「メールのドメイン」の欄（お客様・サブコン）',await p.evaluate(()=>['customer','sv'].every(f=>window.MD_SCHEMA[f].some(x=>x.key==='mailDomains'))),null);
 ok('ページのエラーなし',errs.length===0,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');await b.close();srv.close();process.exit(fail?1:0);
})();
