// 御見積書を出す画面（Design 58・案A＋形のカード・2026-12）：
// 上の白い帯／白いパネル／形のカード／小計の 4 つのボタン／案件ごとの保存／見積書に出ていないもの／薄く出す／変わった所を光らせる／スマホ
//   node scripts/design-tests/qd58-test.js   （THEME=1 Industry／W=390 スマホ／EDITOR=v2 新画面／OUT=<dir> で画面を撮る）
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const q=process.env.EDITOR==='v2'?'?editor=v2':'';
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html${q}`;
 const W=+(process.env.W||1400), PHONE=W<=600;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:W,height:PHONE?820:1000},locale:'ja-JP',deviceScaleFactor:process.env.OUT?2:1});
 if(process.env.THEME) await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:true,doc:true}))}catch(e){}});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());p.setDefaultTimeout(8000);
 let fail=0;const ok=(n,c,x)=>{if(!c)fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
 const shot=async n=>{if(!process.env.OUT)return;fs.mkdirSync(process.env.OUT,{recursive:true});await p.screenshot({path:path.join(process.env.OUT,`qd58-${n}-${process.env.THEME?'ind':'cls'}-${W}.png`)});};
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(600);
 await p.evaluate(()=>{const t=document.querySelector('[onclick*="quote-make"]');t&&t.click();});await p.waitForTimeout(1000);
 await p.evaluate(()=>window.qpNewQuote());await p.waitForTimeout(600);
 await p.evaluate(()=>{const r=document.getElementById('qf-ref');if(r){r.value='99-261206-001';}const c=document.getElementById('qf-customer');if(c){c.value='サンプル商事';}});
 const rows=[['海上運賃','A海運',2,200000,0,'FCL案'],['BAF','A海運',2,15000,0,'FCL案'],['海上運賃（LCL）','A海運',3,12000,0,'LCL案'],['THC','B港運',2,50000,0,''],['ドキュメント費','B港運',1,5000,0,'']];
 for(let i=0;i<rows.length;i++){
  if(i>0){await p.evaluate(()=>window.addRow());await p.waitForTimeout(60);}
  await p.evaluate(([i,r])=>{const tr=[...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')][i];const set=(n,v)=>{const e=tr.querySelector('[data-field="'+n+'"]');if(!e)return;e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));};set('nm',r[0]);set('sv',r[1]);set('pq',String(r[2]));set('pp',String(r[3]));set('mk',String(r[4]));set('pt',r[5]);},[i,rows[i]]);
 }
 await p.evaluate(()=>{window.renderSubconGroups&&window.renderSubconGroups();});await p.waitForTimeout(600);
 // ドキュメント費を「見積書に出さない」に
 await p.evaluate(()=>{const tr=[...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')][4];window.toggleRowHideQuoteById(tr.id);});
 await p.waitForTimeout(200);
 await p.evaluate(()=>window.openQuoteDoc());await p.waitForTimeout(600);

 // ---- 1. 上の帯 ----
 const top=await p.evaluate(()=>{const t=document.querySelector('#quoteDocOverlay .qd-top');const vis=e=>!!e&&e.offsetParent!==null&&getComputedStyle(e).display!=='none';
  return {inTop:['qdMail','qdExcel','qdCheck','qdClose','qdPrint'].every(id=>t.contains(document.getElementById(id))),
   order:[...t.querySelectorAll('button')].filter(vis).map(b=>b.id),sub:(document.getElementById('qdTopSub')||{}).textContent,
   print:document.getElementById('qdPrint').textContent.trim(),tag:!!document.querySelector('#qdCheck .qd-in-tag'),
   h:t.getBoundingClientRect().height,noFoot:!document.querySelector('#quoteDocOverlay .qd-panel-foot'),
   wrap:[...t.querySelectorAll('.qd-tb')].filter(vis).every(b=>getComputedStyle(b).whiteSpace==='nowrap')};});
 ok('出力のボタン 5 つは上の帯に（id はそのまま）・パネルの下のボタン欄は無い',top.inTop&&top.noFoot,top);
 if(!PHONE){
  ok('上の帯：左からメール本文・Excel・社内チェック表・閉じる・PDF 出力',JSON.stringify(top.order)==='["qdMail","qdExcel","qdCheck","qdClose","qdPrint"]',top.order);
  ok('上の帯は 60px・題の下に「見積書番号 ・ お客様名」',Math.round(top.h)===60&&/99-261206-001 ・ サンプル商事/.test(top.sub),top);
  ok('［PDF 出力］は「（印刷）」なし・社内チェック表に「社内用」の札・文字は折り返さない',top.print==='🖨️ PDF 出力'&&top.tag&&top.wrap,top);
  const pan=await p.evaluate(()=>{const e=document.querySelector('#quoteDocOverlay .qd-panel');const cs=getComputedStyle(e);return {bg:cs.backgroundColor,w:Math.round(e.getBoundingClientRect().width)};});
  ok('右のパネルは白い地',pan.bg==='rgb(255, 255, 255)',pan);
 }

 // ---- 2-2 形 ----
 if(PHONE){await p.evaluate(()=>document.getElementById('qdSetBtn').click());await p.waitForTimeout(200);}
 const F=await p.evaluate(()=>({cards:[...document.querySelectorAll('#qdForms .qd-fcard')].map(c=>c.textContent.replace(/\s+/g,'')),
   cmpOff:document.querySelector('#qdForms [data-form="compare"]').getAttribute('aria-disabled'),sel:window.qd58Selected()}));
 ok('形のカード 6 枚（いつもの・シンプル・案を比べる・英語・くわしく・＋今の形を保存）',F.cards.length===6&&/いつもの/.test(F.cards[0])&&/今の形を保存/.test(F.cards[5]),F.cards);
 ok('案が 1 つだけなので［案を比べる］は押せない',F.cmpOff==='true',F);
 ok('おまかせの案件は「いつもの」と同じ見た目なので、いつものが選ばれて見える',F.sel==='std',F);
 const st=()=>p.evaluate(()=>{const d=document.getElementById('qdPreview');return {mode:document.getElementById('qf-subtotal-mode').value,pn:document.getElementById('qf-pattern-names').value,form:document.getElementById('qf-doc-form').value,
   ptSub:d.querySelectorAll('tr.qd-pattern-sub').length,ptHead:d.querySelectorAll('tr.qd-pattern-head').length,seg:[...document.querySelectorAll('.qd-seg .is-on')].map(b=>b.textContent),
   diff:(document.querySelector('#qdForms .qd-fcard.is-on .qd-fdiff')||{}).textContent||'',on:(document.querySelector('#qdForms .qd-fcard.is-on')||{}).dataset?.form,tag:(document.querySelector('.qd-chg-tag')||{}).textContent||''};});
 await p.evaluate(()=>document.querySelector('#qdForms [data-form="simple"]').click());await p.waitForTimeout(900);
 let s=await st();
 ok('［シンプル］：小計なし・案の名前なし（案件に保存）',s.mode==='none'&&s.pn==='0'&&s.form==='simple'&&s.ptSub===0&&s.ptHead===0,s);
 ok('変えたことを黄色い札で知らせる（形を「シンプル」にしました）',/形を「シンプル」にしました/.test(s.tag),s.tag);
 await p.evaluate(()=>document.querySelector('#qdForms [data-form="std"]').click());await p.waitForTimeout(400);
 const hl=await p.evaluate(()=>document.querySelectorAll('#qdPreview .qd-hl').length);
 s=await st();
 ok('［いつもの］：小計は案ごと・案の名前あり',s.mode==='pattern'&&s.pn===''&&s.ptSub>=2&&s.ptHead>=2&&s.seg.join()==='案ごと',s);
 ok('増えた行（案の見出し・小計）が光る',hl>=2,hl);
 await shot('std');
 await p.waitForTimeout(1700);
 ok('1.5 秒で光は消える',await p.evaluate(()=>document.querySelectorAll('#qdPreview .qd-hl').length)===0);
 // 小計の 4 つのボタン
 await p.evaluate(()=>[...document.querySelectorAll('.qd-seg [data-st]')].find(b=>b.dataset.st==='all').click());await p.waitForTimeout(400);
 s=await st();
 ok('小計［両方］→ 保存値 all・ボタンが選ばれる',s.mode==='all'&&s.seg.join()==='両方',s);
 ok('形のカードに「形から 1 つ変更」',/形から 1 つ変更/.test(s.diff)&&s.on==='std',s);
 ok('札：小計を「両方」にしました',/小計を「両方」にしました/.test(s.tag),s.tag);
 await p.evaluate(()=>[...document.querySelectorAll('.qd-seg [data-st]')].find(b=>b.dataset.st==='pattern').click());await p.waitForTimeout(300);

 // ---- 案件ごとの保存（合計・図解・英語） ----
 const sw=async(id,v)=>{await p.evaluate(([id,v])=>{const c=document.getElementById(id);c.checked=v;c.dispatchEvent(new Event('change',{bubbles:true}));},[id,v]);await p.waitForTimeout(900);};
 await sw('qdShowTotal',false);
 ok('合計・税サマリを OFF → 案件に保存（qf-doc-total＝0）・御見積額が消える',await p.evaluate(()=>document.getElementById('qf-doc-total').value==='0'&&!/御見積額/.test(document.getElementById('qdPreview').textContent)));
 await sw('qdShowTotal',true);
 await sw('qdIncoDiagram',true);
 ok('貿易条件の図解 → 案件に保存（qf-doc-inco＝1）',await p.evaluate(()=>document.getElementById('qf-doc-inco').value==='1'&&window.incoDiagramEnabled()));
 await sw('qdIncoDiagram',false);
 await sw('qdLangEn',true);
 ok('英語で出す → 案件に保存（qf-doc-en＝1）・未訳の数を出す',await p.evaluate(()=>document.getElementById('qf-doc-en').value==='1'&&/未訳 \d+件/.test(document.getElementById('qdJeCnt').textContent)));
 await sw('qdLangEn',false);
 ok('案件に値が無ければ、今までの端末の値を使う',await p.evaluate(()=>{const f=document.getElementById('qf-doc-total');const keep=f.value;f.value='';localStorage.setItem('quoteDocHideTotal_v1','1');const a=window.__qd.loadHideTotal();localStorage.setItem('quoteDocHideTotal_v1','0');const b=window.__qd.loadHideTotal();f.value=keep;return a===true&&b===false;}));
 ok('保存先の札は見出しに 1 回だけ（行ごとの「この案件／この端末」の札は無い）',await p.evaluate(()=>document.querySelectorAll('#quoteDocOverlay .qd-grp-show .qd-scope').length===0&&/この案件に保存/.test(document.querySelector('.qd-grp-show .qd-h2').textContent)));
 ok('「言語」の組は無くなり、英語はスイッチの 1 行に',await p.evaluate(()=>!document.querySelector('[data-qd-grp="lang"]')&&!!document.querySelector('.qd-grp-show #qdLangEn')&&!!document.querySelector('.qd-grp-show #qdJeBtn')));

 // ---- 2-4 見積書に出ていないもの ----
 let it=await p.evaluate(()=>window.qd58Items());
 ok('出ていないもの：見積書に出さない行（ドキュメント費）を数える',it.some(x=>x.kind==='row'&&/ドキュメント費/.test(x.name)&&x.canShow),it);
 ok('出ていないもの：客先表示名が空のサブコン（2 社）は［出す］なし',it.filter(x=>x.kind==='alias').length===2&&it.filter(x=>x.kind==='alias').every(x=>!x.canShow),it);
 ok('見出しに件数',await p.evaluate(()=>/見積書に出ていないもの\s*\d+/.test(document.querySelector('#qdHid .qd-hid-t').textContent)));
 await p.evaluate(()=>document.getElementById('qdHidTog').click());await p.waitForTimeout(150);
 ok('開くと 1 行ずつ［出す］［場所 ›］',await p.evaluate(()=>document.querySelectorAll('#qdHidList .qd-hi').length>=3&&document.querySelectorAll('#qdHidList [data-hloc]').length>=3));
 await p.evaluate(()=>document.getElementById('qdGhostBtn').click());await p.waitForTimeout(200);
 const gh=await p.evaluate(()=>({g:[...document.querySelectorAll('#qdPreview tr.qd-ghost')].map(t=>t.textContent),band:document.querySelectorAll('#qdPreview tr.qd-ghost-band').length}));
 ok('［用紙に薄く出す］：隠した行が用紙の元の場所に薄く出る',gh.g.some(t=>/ドキュメント費/.test(t))&&gh.band>=1,gh);
 await shot('ghost');
 await p.evaluate(()=>window.qd58BeforePrint());
 ok('PDF 出力の前に、薄く出した行は消える',await p.evaluate(()=>document.querySelectorAll('#qdPreview .qd-ghost').length===0));
 const row=await p.evaluate(()=>[...document.querySelectorAll('#qdHidList .qd-hi')].findIndex(e=>/ドキュメント費/.test(e.textContent)));
 await p.evaluate(i=>document.querySelectorAll('#qdHidList .qd-hi')[i].querySelector('[data-hact]').click(),row);await p.waitForTimeout(1000);
 it=await p.evaluate(()=>window.qd58Items());
 ok('［出す］で見積書に戻る（行の 👁 と同じ値）',!it.some(x=>x.kind==='row')&&await p.evaluate(()=>/ドキュメント費/.test(document.getElementById('qdPreview').textContent)),it);

 // ---- 今の形を保存 ----
 await p.evaluate(()=>document.querySelector('#qdForms [data-form-add]').click());await p.waitForTimeout(150);
 await p.fill('#qdFormPop input','A社向け');await p.press('#qdFormPop input','Enter');await p.waitForTimeout(200);
 ok('［＋ 今の形を保存］で自分の形が足される・選ばれる',await p.evaluate(()=>window.qd58Forms().some(f=>f.name==='A社向け')&&/A社向け/.test(document.querySelector('#qdForms .qd-fcard.is-on').textContent)));
 ok('⭐ お客様の帯（お客様がマスターに無いときは押せない）',await p.evaluate(()=>document.getElementById('qdFavCust').disabled&&/覚える/.test(document.getElementById('qdFavWrap').textContent)));

 // ---- 自分の設定（この端末だけ） ----
 ok('自分の設定：発行元・出力したあと',await p.evaluate(()=>/自分の設定/.test(document.querySelector('.qd-mine-h').textContent)&&JSON.stringify([...document.querySelectorAll('details.qd-grp-fold')].map(d=>d.dataset.qdGrp))==='["issuer","after"]'));

 if(PHONE){
  const ph=await p.evaluate(()=>{const vis=e=>!!e&&e.offsetParent!==null&&getComputedStyle(e).display!=='none';const bar=document.getElementById('qdPhBar');return {
   bar:getComputedStyle(bar).display!=='none',btns:[...bar.querySelectorAll(':scope > button')].filter(e=>getComputedStyle(e).display!=='none').map(b=>b.textContent.trim()),h:Math.round(bar.querySelector('button').getBoundingClientRect().height),
   formsPh:document.getElementById('qdFormsPh').contains(document.getElementById('qdForms')),close:vis(document.getElementById('qdClose')),mail:vis(document.getElementById('qdMail')),
   sheet:Math.round(document.querySelector('#quoteDocOverlay .qd-panel').getBoundingClientRect().height)};});
  ok('スマホ：下の 1 段［⚙ 設定］［PDF 出力］［⋯］（48px）',ph.bar&&JSON.stringify(ph.btns)==='["⚙ 設定","🖨️ PDF 出力","⋯"]'&&ph.h===48,ph);
  ok('スマホ：形のカードは用紙の上・上は ✕ だけ（メール本文などは ⋯ の中）',ph.formsPh&&ph.close&&!ph.mail,ph);
  ok('スマホ：設定のシートは画面の半分くらいまで',ph.sheet<=460,ph);
  await shot('sheet');
  await p.evaluate(()=>document.getElementById('qdSetBtn').click());
  await p.evaluate(()=>document.getElementById('qdMoreBtn').click());await p.waitForTimeout(100);
  ok('スマホ：⋯ の中にメール本文・Excel・社内チェック表・閉じる',await p.evaluate(()=>[...document.querySelectorAll('#qdMoreMenu button')].map(b=>b.textContent.replace(/\s+/g,'')).join()==='✉️メール本文,📊Excel,🧮社内チェック表社内用,閉じる'));
  await p.keyboard.press('Escape');
  ok('スマホ：Esc で ⋯ を閉じる（画面は閉じない）',await p.evaluate(()=>document.getElementById('qdMoreMenu').hidden&&document.getElementById('quoteDocOverlay').classList.contains('open')));
  await shot('phone');
 } else {
  await shot('pc');
 }
 await p.evaluate(()=>window.closeQuoteDoc&&window.closeQuoteDoc());
 await p.evaluate(()=>window.qpNewQuote());await p.waitForTimeout(500);
 ok('新しい見積では、案件ごとの設定（合計・図解・英語・形）は空に戻る',await p.evaluate(()=>['qf-doc-total','qf-doc-inco','qf-doc-en','qf-doc-form'].every(id=>document.getElementById(id).value==='')));
 ok('JS エラーなし',errs.length===0,errs);
 await b.close();srv.close();process.exit(fail?1:0);
})();
