// 明細の数量をコンテナ本数に連動（案件ごとの切替［📄 単価見積｜🔗 本数と連動］・js/quote/ctn-link.js）
//   node scripts/design-tests/ctn-link-test.js       （THEME=1 で Industry・W=390 でスマホ幅・EDITOR=v1 で旧画面）
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const out=[];
const run=async(p)=>{
 const ok=(n,c,x)=>{const l=(c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x));out.push(l);console.log(l);};
 const rowsSel='#tableBody tr:not([data-virtual]):not([data-type])';
 const st=()=>p.evaluate(sel=>[...document.querySelectorAll(sel)].map(tr=>({nm:tr.querySelector('[data-field="nm"]').value,q:tr.querySelector('[data-field="pq"]').value,r:tr.dataset.outReason||'',ln:tr.classList.contains('row-ctn-linked')})),rowsSel);
 const by=(s,nm)=>s.find(x=>x.nm===nm);
 const total=()=>p.evaluate(()=>+document.getElementById('tot-subtotal').textContent.replace(/[^0-9]/g,''));
 const wait=ms=>p.waitForTimeout(ms||500);
 const chip=async(t,n)=>{await p.evaluate(([t,n])=>window.setContainerChip(t,n),[t,n]);await wait(600);};

 // 1) 切替がコンテナの欄の上にあり、最初は単価見積
 await p.evaluate(()=>{if(window.editorV2Go){window.editorV2Go(3,true);window.sbRefresh&&window.sbRefresh();}});await wait(400);
 const sw=await p.evaluate(()=>{const b=document.getElementById('ctnLinkBar');return {has:!!b,inCtn:!!(b&&b.closest('[data-field-id="container-type"]')),on:b&&b.querySelector('[data-ctn=""]').classList.contains('is-on'),v:document.getElementById('qf-ctn-link').value,vis:!!(b&&b.offsetParent)};});
 ok('切替［📄 単価見積｜🔗 本数と連動］がコンテナの欄の中にある',sw.has&&sw.inCtn&&sw.vis,sw);
 ok('最初は「単価見積」（隠し項目は空）',sw.on&&sw.v==='',sw);
 await chip("20'GP",2);
 let s=await st();
 ok('単価見積のままなら、20\'GP を 2 本にしても数量は変わらない',by(s,'海上運賃20').q==='1'&&by(s,'THC 40').r==='',s);
 const t0=await total();

 // 2) 本数と連動
 await p.evaluate(()=>document.querySelector('#ctnLinkBar [data-ctn="1"]').click());await wait(700);
 s=await st();
 ok('「本数と連動」で隠し項目が 1 になる',await p.evaluate(()=>document.getElementById('qf-ctn-link').value)==='1');
 ok('単位 20\'GP の行の数量が 2 になる',by(s,'海上運賃20').q==='2'&&by(s,'海上運賃20').ln,s);
 ok('単位 20\'（20 フィート全部）の行も 2',by(s,'THC 20').q==='2',s);
 ok('単位 CNTR の行は合計の 2',by(s,'SEAL').q==='2',s);
 ok('単位 TEU の行は 20\' 2 本＝2',by(s,'TEU料').q==='2',s);
 ok('単位 B/L の行は連動しない（数量はそのまま）',by(s,'DOC FEE').q==='1'&&!by(s,'DOC FEE').ln,s);
 ok('40\'GP が 0 本なので、単位「40\'GP.」の行は外れる（理由 container）',by(s,'海上運賃40').r==='container',s);
 ok('単位 40\' の行も外れる',by(s,'THC 40').r==='container',s);
 const pv=await p.evaluate(()=>{const r=collectAllRows().filter(x=>x._type==='data');const f=n=>r.find(x=>(x.nm||x.name||'')===n)||r.find(x=>JSON.stringify(x).includes(n));const a=f('海上運賃40');return {hide:a&&a._hideQuote,reason:a&&a._outReason};});
 ok('プレビューのデータでも 0 本の行は客先向けに出ない',pv.hide===true&&pv.reason==='container',pv);
 const t1=await total();
 ok('合計が変わる（20\' は 2 本分・40\' の行は外れる）',t1!==t0,{t0,t1});
 ok('切替の横に「連動中」の説明が出る',/連動中/.test(await p.evaluate(()=>document.getElementById('ctnLinkNote').textContent)));

 // 出力前の確認ガイド
 await p.evaluate(()=>{window.preOutputValidationGate('プレビュー表示',()=>{});});await wait(400);
 ok('出力前の確認ガイドに「コンテナが 0 本の種類のため…外れる行 2 件」が出る',await p.evaluate(()=>/コンテナが 0 本の種類のため、客先向けの出力と合計から外れる行が 2 件/.test(document.body.textContent)));
 await p.keyboard.press('Escape');await wait(200);

 // 3) 40'HQ を 1 本
 await chip("40'HQ",1);
 s=await st();
 ok('40\'HQ を 1 本にすると、単位 40\'（40 フィート全部）の行は 1 で出る',by(s,'THC 40').q==='1'&&by(s,'THC 40').r==='',s);
 ok('単位 40\'GP. の行は（GP は 0 本なので）外れたまま',by(s,'海上運賃40').r==='container',s);
 ok('CNTR は合計 3・TEU は 2＋2＝4',by(s,'SEAL').q==='3'&&by(s,'TEU料').q==='4',s);

 // 4) 単位を書き換えると連動し直す
 await p.evaluate(sel=>{const tr=[...document.querySelectorAll(sel)].find(t=>t.querySelector('[data-field="nm"]').value==='DOC FEE');const u=tr.querySelector('[data-field="un"]');u.value="40'HQ";u.dispatchEvent(new Event('input',{bubbles:true}));u.dispatchEvent(new Event('change',{bubbles:true}));},rowsSel);await wait(700);
 s=await st();
 ok('単位を 40\'HQ に変えた行は、すぐ本数（1）にそろう',by(s,'DOC FEE').q==='1'&&by(s,'DOC FEE').ln,s);

 // 5) 行ごとに連動を外す
 await p.evaluate(sel=>{const tr=[...document.querySelectorAll(sel)].find(t=>t.querySelector('[data-field="nm"]').value==='海上運賃40');window.ctnLinkToggleRow(tr);},rowsSel);await wait(600);
 s=await st();
 ok('連動を外した行は外れなくなる（数量は手のまま）',by(s,'海上運賃40').r===''&&!by(s,'海上運賃40').ln,s);
 const hasMenu=await p.evaluate(()=>typeof window.ctnRowLink==='function');
 ok('行の［⋯］の項目に使う関数がある',hasMenu);


 // 7) 保存して開き直しても残る
 const d=await p.evaluate(()=>gatherAllData());
 const ro=(d.rows||d.tableRows||[]).filter(r=>r&&r._type==='data');
 ok('保存データに切替（qf-ctn-link=1）と、外した行の印（ctnOff）が入る',JSON.stringify(d).includes('"qf-ctn-link":"1"')&&ro.some(r=>r.ctnOff),{n:ro.length});
 await p.evaluate(d=>_applyQuoteData(d),d);await wait(1800);
 s=await st();
 const sw2=await p.evaluate(()=>({v:document.getElementById('qf-ctn-link').value,on:document.querySelector('#ctnLinkBar [data-ctn="1"]').classList.contains('is-on')}));
 ok('開き直すと「本数と連動」のまま',sw2.v==='1'&&sw2.on,sw2);
 ok('開き直しても THC 40 は 1・外した行は外れない・20\' は 2',by(s,'THC 40').q==='1'&&by(s,'海上運賃40').r===''&&by(s,'THC 20').q==='2',s);

 // 8) LCL にすると、コンテナ単位の行は外れる
 await p.evaluate(()=>setTransport('lcl'));await wait(900);
 s=await st();
 ok('LCL にすると、コンテナ単位の行は外れる',by(s,'THC 20').r==='container'&&by(s,'SEAL').r==='container',s);
 await p.evaluate(()=>setTransport('fcl'));await wait(900);

 // 9) 単価見積に戻すと元どおり（外れない・数量はそのまま）
 await p.evaluate(()=>document.querySelector('#ctnLinkBar [data-ctn=""]').click());await wait(700);
 s=await st();
 ok('単価見積に戻すと、外れていた行も出る',s.every(x=>x.r!=='container')&&s.every(x=>!x.ln),s);

 // 10) 単位マスター：詳細に「コンテナの種類」の欄がある・読み方
 ok('単位マスターの詳細に「コンテナの種類（本数と連動）」の欄がある',await p.evaluate(()=>!!(window.MD_SCHEMA.un||[]).find(f=>f.key==='ctnType')));
 const rd=await p.evaluate(()=>['20GP',"40' HC",'40FT','45HC','ｺﾝﾃﾅ','VAN','B/L','KG','20’RF','40HQ.'].map(u=>{const t=window.ctnUnitTarget(u);return u+'='+(t?(t.all?'all':t.teu?'teu':t.size+(t.kind||'*')):'-');}));
 ok('書き方の読み方（20GP・40\' HC・40FT・45HC・VAN・20’RF・40HQ. を読み、B/L・KG は対象外）',JSON.stringify(rd)===JSON.stringify(['20GP=20GP',"40' HC=40HQ",'40FT=40*','45HC=45HQ','ｺﾝﾃﾅ=all','VAN=all','B/L=-','KG=-','20’RF=20RF','40HQ.=40HQ']),rd);
};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`+(process.env.EDITOR==='v1'?'?editor=v1':'');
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
 const rows=[['海上運賃20','ONE','ocean',"20'GP",1,500,4500,'JPY'],['海上運賃40','ONE','ocean',"40'GP.",1,1000,9000,'JPY'],['THC 20','ONE','export-local',"20'",1,33000,0,'JPY'],['THC 40','ONE','export-local',"40'",1,49000,0,'JPY'],['SEAL','ONE','export-local','CNTR',1,1500,0,'JPY'],['TEU料','ONE','export-local','TEU',1,100,0,'JPY'],['DOC FEE','ONE','export-local','B/L',1,6000,0,'JPY']];
 for(let i=0;i<rows.length;i++){
  if(i>0){await p.evaluate(()=>window.addRow());await p.waitForTimeout(80);}
  const r=rows[i];
  for(const [n,v] of [['nm',r[0]],['sv',r[1]],['cat',r[2]],['un',r[3]],['pq',String(r[4])],['pc',r[7]],['bc',r[7]],['pp',String(r[5])],['mk',String(r[6])]])await p.evaluate(([i,n,v])=>{const e=document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')[i].querySelector(`[data-field="${n}"]`);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));},[i,n,v]);
 }
 await p.waitForTimeout(1500);
 await p.evaluate(()=>document.getElementById('section-volume')?.scrollIntoView());await p.waitForTimeout(300);
 await run(p);
 if(process.env.SHOT){
   await p.evaluate(()=>document.querySelector('#ctnLinkBar [data-ctn="1"]').click());await p.waitForTimeout(600);
   await p.evaluate(sel=>{const tr=[...document.querySelectorAll(sel)].find(t=>t.querySelector('[data-field="nm"]').value==='海上運賃40');if(tr&&tr.dataset.ctnOff==='1')window.ctnLinkToggleRow(tr);
     [...document.querySelectorAll('body *')].filter(e=>/箇所の入力が必要です/.test(e.textContent)&&getComputedStyle(e).position==='fixed').forEach(e=>e.remove());
     document.querySelectorAll('.toast,.quote-toast,[class*="toast"]').forEach(e=>e.remove());},'#tableBody tr:not([data-virtual]):not([data-type])');await p.waitForTimeout(800);
   await p.evaluate(()=>{if(window.editorV2Go){window.editorV2Go(3,true);window.sbRefresh&&window.sbRefresh();}});await p.waitForTimeout(400);
   await p.evaluate(()=>document.getElementById('ctnLinkBar').scrollIntoView({block:'center'}));await p.waitForTimeout(300);
   await p.screenshot({path:process.env.SHOT+'-switch.png'});
   await p.evaluate(()=>{if(window.editorV2Go){window.editorV2Go(4,true);window.sbRefresh&&window.sbRefresh();}});await p.waitForTimeout(400);
   await p.evaluate(()=>document.getElementById('section-table').scrollIntoView());await p.waitForTimeout(400);
   await p.screenshot({path:process.env.SHOT+'-table.png'});
 }
 console.log('errors',JSON.stringify(errs));
 out.push(errs.length?'FAIL JS エラー':'PASS JS エラーなし');
 await b.close();srv.close();
 const fails=out.filter(l=>l.startsWith('FAIL')).length;console.log('\nFAIL='+fails);process.exit(fails?1:0);})();
