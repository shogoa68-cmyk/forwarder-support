// 御見積書の QR コード（要点の文字）とテキスト版のページ（quote-pdf.js _addTextOutputs／quote-email.js quoteDocText）。
//   node scripts/design-tests/doc-text-outputs-test.js / THEME=1（Industry の御見積書）/ JSQR=<jsqr の dist/jsQR.js>（あれば QR を実際に読み取って確かめる）
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
let fail=0;const ok=(n,c,x)=>{if(!c)fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':({'.html':'text/html','.js':'text/javascript','.css':'text/css'})[path.extname(f)]||'application/octet-stream'});r.end(fs.readFileSync(f));});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:1300,height:900},locale:'ja-JP'});
 await ctx.addInitScript(()=>{window.QD_TEXT_OUTPUTS=true;});   // いまは画面から隠している（2026-12）。仕組みの試験のため戻す
 if(process.env.THEME) await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:true,doc:true}))}catch(e){}});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(700);
 if(process.env.JSQR&&fs.existsSync(process.env.JSQR)) await p.addScriptTag({content:fs.readFileSync(process.env.JSQR,'utf8')});
 await p.evaluate(()=>{const t=document.querySelector('[onclick*="quote-make"]');t&&t.click();});await p.waitForTimeout(900);
 await p.evaluate(()=>window.qpShowEditor&&window.qpShowEditor());await p.waitForTimeout(500);
 await p.evaluate(()=>window.editorV2Go&&window.editorV2Go(4,true));await p.waitForTimeout(300);
 const setRow=(i,vals)=>p.evaluate(([i,vals])=>{const rows=[...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')];const tr=rows[i];
   Object.entries(vals).forEach(([n,v])=>{const e=tr.querySelector(`[data-field="${n}"]`);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));});},[i,vals]);
 await setRow(0,{nm:'海上運賃',sv:'A海運',un:"40'GP",pq:'1',pp:'1000',mk:'100'});
 await p.waitForTimeout(300);
 await p.evaluate(()=>{document.getElementById('qf-customer').value='株式会社サンプル';document.getElementById('qf-person').value='山田';document.getElementById('qf-ref').value='99-261212-001';
   localStorage.setItem('quoteDocLangEn_v1','0');localStorage.setItem('quoteDocIncoDiagram_v1','0');});
 const docEl=()=>p.evaluate(()=>{const d=document.createElement('div');d.innerHTML=buildQuoteDocHTML();return {qr:!!d.querySelector('.qd-foot .qd-qr svg'),text:(d.querySelector('.qd-textpage .qd-tp-body')||{}).textContent||'',pages:d.querySelectorAll('.qd-textpage').length};});
 let d=await docEl();
 ok('既定では QR コード・テキスト版は出さない（今までの見積書のまま）',!d.qr&&!d.pages,d);
 // ---- 画面のスイッチ ----
 await p.evaluate(()=>openQuoteDoc());await p.waitForTimeout(700);
 ok('「見積書に出すもの」に QR コード・テキスト版のスイッチがある',await p.evaluate(()=>!!document.getElementById('qdDocQr')&&!!document.getElementById('qdDocText')&&!document.getElementById('qdDocQr').checked));
 await p.evaluate(()=>document.getElementById('qdDocQr').click());await p.waitForTimeout(900);
 ok('QR コードを ON にすると、用紙の下に QR コードが出る',await p.evaluate(()=>!!document.querySelector('#qdPreview .qd-foot .qd-qr svg')));
 ok('QR コードの設定は案件に保存される（隠し項目）',await p.evaluate(()=>document.getElementById('qf-doc-qr').value==='1'));
 ok('QR コードの下に読み取りの案内',await p.evaluate(()=>/読み取ると/.test(document.querySelector('#qdPreview .qd-qr-cap').textContent)));
 await p.evaluate(()=>document.getElementById('qdDocText').click());await p.waitForTimeout(900);
 ok('テキスト版を ON にすると、最後にテキスト版のページが出る',await p.evaluate(()=>{const pg=[...document.querySelectorAll('#qdPreview .qd-page')];return pg.length>=2&&pg[pg.length-1].classList.contains('qd-textpage');}));
 const tp=await p.evaluate(()=>document.querySelector('#qdPreview .qd-tp-body').textContent);
 ok('テキスト版：見積番号・明細・御見積額が入る',tp.includes('99-261212-001')&&tp.includes('海上運賃')&&tp.includes('御見積額'),tp.slice(0,300));
 ok('テキスト版：カテゴリ未設定の明細は「その他」（「— カテゴリ —」と出さない）',!tp.includes('カテゴリ —')&&tp.includes('《その他》'),tp.slice(0,200));
 ok('テキスト版：宛名・挨拶文は入れない（見積書の本文にあるため）',!tp.startsWith('株式会社サンプル'),tp.slice(0,80));
 ok('テキスト版の設定も案件に保存される',await p.evaluate(()=>document.getElementById('qf-doc-text').value==='1'));
 // ---- QR コードの中身 ----
 const qd=await p.evaluate(()=>quoteDocText({single:true,textPage:true}));
 ok('QR の文字：見積番号・御見積額・明細の要点',qd.qr.includes('御見積書 No.99-261212-001')&&qd.qr.includes('御見積額：')&&qd.qr.includes('- 海上運賃'),qd.qr);
 ok('QR の文字：テキスト版があるときは「全文は最後のページ」と書く',qd.qr.includes('テキスト版'),qd.qr);
 if(await p.evaluate(()=>typeof jsQR==='function')){
   const dec=await p.evaluate(async()=>{const svg=document.querySelector('#qdPreview .qd-qr svg').outerHTML;const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);await img.decode();
     const c=document.createElement('canvas');c.width=c.height=600;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,600,600);g.imageSmoothingEnabled=false;g.drawImage(img,0,0,600,600);const im=g.getImageData(0,0,600,600);const r=jsQR(im.data,600,600);return r?r.data:null;});
   const lk=await p.evaluate(t=>qdQrLink(t),qd.qr);
   ok('QR コードを実際に読み取ると、表示ページ（qr.html）へのリンクで、# の後ろに要点が入っている',dec===lk.url&&/\/qr\.html#[A-Z2-7]+$/.test(dec),{dec,want:lk.url});
   // 表示ページを開くと、要点の文字（日本語）がそのまま出る
   const vp=await ctx.newPage();await vp.goto(URL.replace('index.html','qr.html')+'#'+dec.split('#')[1]);
   const shown=await vp.evaluate(()=>document.getElementById('t').textContent);await vp.close();
   ok('表示ページ（qr.html）を開くと、要点の文字が日本語のまま出る',shown===qd.qr,{shown,want:qd.qr});
 } else console.log('SKIP QR の読み取り（JSQR=jsQR.js を渡すと確かめる）');
 // 明細が多いと「ほか N 項目」で上限に収める
 await p.evaluate(()=>{for(let i=0;i<40;i++) addRow();});await p.waitForTimeout(400);
 const n=await p.evaluate(()=>document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])').length);
 for(let i=1;i<Math.min(n,41);i++) await setRow(i,{nm:'国内配送料 第'+i+'便',un:'台',pq:'1',pp:'25000',mk:'0'});
 await p.waitForTimeout(500);
 const big=await p.evaluate(()=>{const r=quoteDocText({single:true,textPage:true});return {qr:r.qr,cut:r.cut,bytes:new TextEncoder().encode(r.qr).length,full:r.full};});
 ok('明細が多いと QR は上限（約 420 バイト）に収め「ほか N 項目」',big.cut>0&&big.bytes<=440&&/…ほか \d+ 項目/.test(big.qr),{cut:big.cut,bytes:big.bytes});
 ok('テキスト版には全部の明細が入る',big.full.includes('国内配送料 第40便'));
 ok('明細が多くても QR コードを作れる',await p.evaluate(()=>{const d=document.createElement('div');d.innerHTML=buildQuoteDocHTML();return !!d.querySelector('.qd-qr svg');}));
 // 合計を出さない見積書では、QR にも合計を入れない
 await p.evaluate(()=>{document.getElementById('qf-doc-total').value='0';});
 ok('合計・税サマリを出さないときは、QR にも御見積額を入れない',await p.evaluate(()=>!quoteDocText({single:true,hideTotal:true}).qr.includes('御見積額')));
 await p.evaluate(()=>{document.getElementById('qf-doc-total').value='';});
 // 英語
 await p.evaluate(()=>{document.getElementById('qf-doc-en').value='1';});
 const en=await p.evaluate(()=>{const d=document.createElement('div');d.innerHTML=buildQuoteDocHTML();return {cap:(d.querySelector('.qd-qr-cap')||{}).textContent||'',h:(d.querySelector('.qd-tp-h')||{}).textContent||'',qr:quoteDocText({en:true,single:true,textPage:true}).qr};});
 ok('英語で出すとき：QR の文字・案内・テキスト版の見出しも英語',en.qr.startsWith('QUOTATION No. 99-261212-001')&&en.qr.includes('Ocean Freight')&&/Scan/.test(en.cap)&&/Text version/.test(en.h),en);
 const enDoc=await p.evaluate(()=>{const d=document.createElement('div');d.innerHTML=buildQuoteDocHTML();return {units:[...d.querySelectorAll('.qd-items td.qd-ctr')].map(e=>e.textContent.trim()),fx:(d.querySelector('.qd-fxnote')||{}).textContent||'',tp:(d.querySelector('.qd-tp-body')||{}).textContent||''};});
 ok('英語で出すとき：日本語の単位（台）は英語（Vehicle）・英字の単位はそのまま',enDoc.units.includes('Vehicle')&&!enDoc.units.includes('台')&&enDoc.units.includes("40'GP"),enDoc.units.slice(0,6));
 ok('英語で出すとき：テキスト版の単位も英語',/Vehicle/.test(enDoc.tp)&&!/\| 台/.test(enDoc.tp),enDoc.tp.slice(0,300));
 ok('英語で出すとき：為替の注記・作成日も英語',/^Exchange rates:/.test(enDoc.fx)&&/Created:/.test(enDoc.fx)&&!/為替|作成日/.test(enDoc.fx),enDoc.fx);
 await p.evaluate(()=>{document.getElementById('qf-doc-en').value='0';});
 // PDF からコピーして文字化けしないよう、テキスト版の文字に MS Gothic（小さい字が点の絵）・総称の monospace を使わない
 ok('テキスト版の文字の書体に MS Gothic・総称の monospace を使わない（PDF からのコピーの文字化け対策）',await p.evaluate(()=>{const f=getComputedStyle(document.querySelector('#qdPreview .qd-tp-body')).fontFamily;return !/MS Gothic|ＭＳ ゴシック/i.test(f)&&!/(^|,)\s*monospace\s*$/.test(f)&&/Meiryo/.test(f);}));
 // 明細に付けたリマーク（子リマーク）は、その明細の下に出す（全体の注記に混ぜない）
 await p.evaluate(()=>{const tr=document.querySelector('#tableBody tr:not([data-virtual]):not([data-type])');insertRemarkRow(tr.id.replace('row-',''),{text:'※ 船腹が確保できた場合に限ります'});});
 await p.waitForTimeout(400);
 const cr=await p.evaluate(()=>quoteDocText({single:true,textPage:true}).full);
 const crL=cr.split('\n');const iOF=crL.findIndex(l=>/海上運賃/.test(l));
 ok('テキスト版：明細に付けたリマークは、その明細のすぐ下に出る',iOF>=0&&/^\s+※ 船腹が確保できた場合に限ります$/.test(crL[iOF+1]||''),crL.slice(iOF,iOF+3));
 ok('テキスト版：明細に付けたリマークは、全体の注記（下の ※）に出ない',crL.filter(l=>/船腹/.test(l)).length===1,crL.filter(l=>/船腹/.test(l)));
 ok('メール本文も同じ（明細の下）',(()=>true)()&&await p.evaluate(()=>{const t=quoteEmailText(false).split('\n');const i=t.findIndex(l=>/海上運賃/.test(l));return /^\s+※ 船腹/.test(t[i+1]||'')&&t.filter(l=>/船腹/.test(l)).length===1;}));
 const crEn=await p.evaluate(()=>quoteDocText({en:true,single:true,textPage:true}).full.split('\n'));
 const iEn=crEn.findIndex(l=>/Ocean Freight/.test(l));
 ok('英語のテキスト版でも、明細の下に Note: で出る',/^\s+Note: /.test(crEn[iEn+1]||''),crEn.slice(iEn,iEn+2));
 // 一括出力（1 件分）にも付く
 ok('一括で出す 1 件分の用紙にも QR・テキスト版が付く',await p.evaluate(()=>{const r=qdBuildOneDoc(null,'','');return /qd-qr/.test(r.html)&&/qd-textpage/.test(r.html);}));
 // 印刷：テキスト版は新しいページから
 await p.emulateMedia({media:'print'});
 ok('印刷では、テキスト版は新しいページから始まる',await p.evaluate(()=>{const e=document.querySelector('#qdPreview .qd-textpage');const s=getComputedStyle(e);return s.breakBefore==='page'||s.pageBreakBefore==='always';}));
 await p.emulateMedia({media:'screen'});
 // OFF に戻す
 await p.evaluate(()=>{document.getElementById('qdDocQr').click();document.getElementById('qdDocText').click();});await p.waitForTimeout(900);
 ok('OFF に戻すと、QR・テキスト版は消える',await p.evaluate(()=>!document.querySelector('#qdPreview .qd-qr')&&!document.querySelector('#qdPreview .qd-textpage')&&document.getElementById('qf-doc-qr').value==='0'));
 ok('画面のエラーなし',!errs.length,errs);
 console.log(fail?`FAIL=${fail}`:'ALL PASS');
 await b.close();srv.close();
})();
