// 宛先の敬称・英語表記（英語の敬称は未設定なら Mr./Ms.・2026-12・preview.js getRecipientHonor／quote-pdf.js _formatRecipient／quote-email.js honorific／stats.js 担当者の行）
//   node scripts/design-tests/recipient-honor-test.js / THEME=1
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const OUT=process.env.OUT||require('os').tmpdir()+'/design-tests-out';fs.mkdirSync(OUT,{recursive:true});
const run=async(p)=>{
 let fail=0;const ok=(n,c,x)=>{if(!c)fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
 await p.evaluate(()=>{
  const rec={field:'customer',value:'テスト商事株式会社',details:{enName:'Test Trading Co., Ltd.',contacts:[
    {name:'幸崎',dept:'海外営業部 第2課',title:'課長',honor:'殿',honorEn:'Mr.',nameEn:'Taro Kozaki',deptEn:'Overseas Sales Dept.',titleEn:'Manager'},
    {name:'山田',dept:'',title:''}]}};
  window.mdGet=(f,v)=>f==='customer'&&v===rec.value?rec:null; window.mdGetCanon=window.mdGet;
  document.getElementById('qf-customer').value='テスト商事株式会社';
  localStorage.setItem('quoteDocIncoDiagram_v1','0');
 });
 const f=n=>({fill:v=>p.evaluate(([n,v])=>{const e=document.querySelector(`#tableBody tr:not([data-virtual]):not([data-type]) [data-field="${n}"]`);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));},[n,v])});
 await f('nm').fill('海上運賃');await f('sv').fill('A海運');await f('un').fill("40'GP");await f('pq').fill('1');await f('pp').fill('1000');await f('mk').fill('100');
 await p.waitForTimeout(400);
 const set=(person,hj,he,en)=>p.evaluate(([a,b,c,d])=>{document.getElementById('qf-person').value=a;document.getElementById('qf-person-honor').value=b||'';document.getElementById('qf-person-honor-en').value=c||'';document.getElementById('qf-doc-en').value=d?'1':'0';},[person,hj,he,en]);
 const doc=()=>p.evaluate(()=>{const box=document.createElement('div');box.innerHTML=buildQuoteDocHTML();const r=box.querySelector('.qd-recipient, .qd-to, .qd-cust')||box;return box.textContent.replace(/\s+/g,' ');});
 ok('画面：ご担当者の下に敬称（日本語・英語）の選択がある',await p.evaluate(()=>!!document.getElementById('qf-person-honor')&&!!document.getElementById('qf-person-honor-en')&&!!document.getElementById('qf-person-honor').closest('.quote-main')));
 await set('山田');let t=await doc();
 ok('自動：マスターに敬称が無ければ「様」',/テスト商事株式会社\s*山田 様/.test(t),t.slice(0,200));
 await set('幸崎');t=await doc();
 ok('マスターの敬称（殿）を使う',/海外営業部 第2課\s*課長 幸崎 殿/.test(t)&&!/幸崎 様/.test(t),t.slice(0,200));
 await set('幸崎','様');t=await doc();
 ok('見積ごとの選択がマスターより先（様）',/課長 幸崎 様/.test(t),t.slice(0,200));
 await set('幸崎','none');t=await doc();
 ok('「付けない」：敬称なし',/課長 幸崎/.test(t)&&!/幸崎 (様|殿)/.test(t),t.slice(0,200));
 await set('山田','御中');t=await doc();
 ok('「御中」：会社名の後ろに御中、氏名には付けない',/テスト商事株式会社 御中\s*山田/.test(t)&&!/山田 様/.test(t),t.slice(0,200));
 await set('山田 様','殿');t=await doc();
 ok('名前に敬称を手で書いてあれば足さない',/山田 様/.test(t)&&!/様 殿|様 様/.test(t),t.slice(0,200));
 await set('','');t=await doc();
 ok('会社だけ：御中',/テスト商事株式会社 御中/.test(t),t.slice(0,200));
 // 英語
 await set('幸崎','','',true);t=await doc();
 ok('英語：会社の英語名称・英語の部署・Attn: Mr. 英語表記, 役職',/Test Trading Co\., Ltd\.\s*Overseas Sales Dept\.\s*Attn: Mr\. Taro Kozaki, Manager/.test(t),t.slice(0,300));
 ok('英語：日本語の敬称・部署は出さない',!/殿|海外営業部|幸崎/.test(t.slice(0,400)),t.slice(0,300));
 await set('幸崎','','Ms.',true);t=await doc();
 ok('英語：見積ごとの英語の敬称が先',/Attn: Ms\. Taro Kozaki/.test(t),t.slice(0,300));
 await set('幸崎','','none',true);t=await doc();
 ok('英語：付けない',/Attn: Taro Kozaki, Manager/.test(t)&&!/Mr\. Taro/.test(t),t.slice(0,300));
 await set('Smith','','',true);t=await doc();
 ok('英語：敬称が未設定なら Mr./Ms.（マスターに無い人は名前は入力のまま）',/Test Trading Co\., Ltd\.\s*Attn: Mr\.\/Ms\. Smith/.test(t),t.slice(0,300));
 await set('Mr./Ms. Smith','','',true);t=await doc();
 ok('英語：名前に Mr./Ms. を手で書いてあれば重ねない',/Attn: Mr\.\/Ms\. Smith/.test(t)&&!/Mr\.\/Ms\. Mr/.test(t),t.slice(0,300));
 await set('Smith','','none',true);t=await doc();
 ok('英語：「付けない」を選べば敬称なし',/Attn: Smith/.test(t),t.slice(0,300));
 // メール本文
 await set('幸崎','','',false);
 let m=await p.evaluate(()=>quoteEmailText(false));
 ok('メール本文（日本語）：マスターの敬称（殿）',m.includes('テスト商事株式会社　幸崎 殿'),m.slice(0,120));
 m=await p.evaluate(()=>quoteEmailText(true));
 ok('メール本文（英語）：Attn: Mr. Taro Kozaki',/Attn: Mr\. Taro Kozaki, Manager/.test(m),m.slice(0,200));
 // ファイル名・プレビュー
 await set('幸崎','none');
 ok('ファイル名：「付けない」なら敬称なし',await p.evaluate(()=>{const v=document.getElementById('qdFileName')||null;return window.formatRecipientPerson('テスト商事株式会社','幸崎')==='幸崎';}));
 await set('幸崎','');
 ok('1 行の担当者名：マスターの敬称（殿）',await p.evaluate(()=>window.formatRecipientPerson('テスト商事株式会社','幸崎')==='幸崎 殿'));
 // マスターの担当者の行
 const row=await p.evaluate(()=>{const w=document.createElement('div');w.id='mdTestWrap';document.body.appendChild(w);statsAddContactRow('mdTestWrap');const r=w.querySelector('.md-contact-row');const res={honor:!!r.querySelector('select.md-contact-honor'),honorEn:!!r.querySelector('select.md-contact-honoren'),nameEn:!!r.querySelector('.md-contact-nameen'),deptEn:!!r.querySelector('.md-contact-depten'),titleEn:!!r.querySelector('.md-contact-titleen')};w.remove();return res;});
 ok('マスター：担当者の行に敬称・英語表記・英語の部署／役職の欄',Object.values(row).every(Boolean),row);
 return fail;
};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:+process.env.W||1400,height:1000},locale:'ja-JP'});
 await ctx.addInitScript(m=>{try{localStorage.setItem('fwd.uiMode',m)}catch(e){}},process.env.MODE||'detail');
 if(process.env.THEME) await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:true,doc:true}))}catch(e){}});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(600);
 await p.addStyleTag({content:'*{caret-color:transparent!important;} *,*::before,*::after{animation:none!important;transition:none!important;}'});
 await p.evaluate(()=>{const t=document.querySelector('[onclick*="quote-make"]');t&&t.click();});await p.waitForTimeout(1000);
 await p.evaluate(()=>window.qpShowEditor&&window.qpShowEditor());await p.waitForTimeout(500);
 await p.evaluate(()=>{setTransport('fcl')});
 const fail=await run(p);
 console.log('errors',JSON.stringify(errs));console.log(fail||errs.length?'FAILED':'ALL PASS');await b.close();srv.close();})();