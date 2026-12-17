// 窓（ポップアップ）の閉じるボタンが右上の角の ✕ にそろうこと（js/close-x.js・css/close-x.css）
//   node scripts/design-tests/close-x-test.js     （THEME=1 で Industry・W=390 でスマホ幅）
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const out=[];const ok=(n,c,x)=>{const l=(c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x));out.push(l);console.log(l);};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);}).listen(0);
 await new Promise(r=>srv.on('listening',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const W=+process.env.W||1400;
 const ctx=await b.newContext({viewport:{width:W,height:W<600?800:1000},locale:'ja-JP',hasTouch:W<600});
 await ctx.route(/supabase\.co/,r=>r.abort());
 if(process.env.THEME) await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:true,doc:true}))}catch(e){}});
 const SIZE=W<=600?44:36;
 const errs=[];
 // 窓を開いて、閉じるボタンの場所を測る
 const measure=async(p,fn,sel)=>{
  await p.evaluate(fn=>{try{window[fn]()}catch(e){}},fn);await p.waitForTimeout(700);
  return p.evaluate(sel=>{
   const ov=document.querySelector(sel);if(!ov)return null;
   const info=window.closeX.info(ov);
   const x=ov.querySelector('.wx-x, .wx-btn');if(!x)return {none:true};
   const br=info.box.getBoundingClientRect(),r=x.getBoundingClientRect();
   const xs=[...ov.querySelectorAll('.wx-x, .wx-btn')].filter(e=>e.getClientRects().length).length;
   // ✕ の下にもぐっている押せる物・見出し
   const under=[...info.box.querySelectorAll('button, a, input, select, h1, h2, h3, h4')].filter(e=>e!==x&&!e.contains(x)&&e.getClientRects().length&&(()=>{const q=/^H\d$/.test(e.tagName)?(()=>{const rg=document.createRange();rg.selectNodeContents(e);return rg.getBoundingClientRect();})():e.getBoundingClientRect();return q.right>r.left&&q.left<r.right&&q.bottom>r.top&&q.top<r.bottom;})()).map(e=>e.className||e.tagName);
   const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
   return {top:Math.round(r.top-Math.max(br.top,0)),right:Math.round(Math.min(br.right,innerWidth)-r.right),w:Math.round(r.width),h:Math.round(r.height),kind:x.classList.contains('wx-x')?'moved':'added',xs,under,front:!!hit&&(hit===x||x.contains(hit)),text:getComputedStyle(x,'::before').content};
  },sel);
 };
 const cases=[
  ['openPresetMgr','#presetMgrModal','added','プリセット管理（左下の［閉じる］だけだった）'],
  ['openRowPatternMgr','#rowPatternModal','added','行パターン管理（左下の［閉じる］だけだった）'],
  ['openPackingImport','#packingImportModal','moved','荷姿の貼り付け登録（✕ が見出しのまん中だった）'],
  ['openPreviewDirect','#previewOverlay','moved','社内チェック表（［閉じる］がボタンの列の途中だった）'],
  ['openQuoteDoc','#quoteDocOverlay','moved','御見積書を出す（［閉じる］がボタンの列の途中だった）'],
  ['openCompare','#compareOverlay','moved','比べる'],
  ['openFeedback','#fbOverlay','moved','ご意見'],
  ['openUserMgr','#umOverlay','moved','チーム管理'],
  ['openImportChooser','#importChooser','moved','取り込みの選択'],
  ['openEmailImport','#emailImportModal','moved','メール取込（全画面）'],
  ['openAddBmModal','#bmAddModal','moved','リンク集の追加'],
  ['openAddCalHolidayModal','#calAddModal','moved','休日の追加'],
 ];
 for(const [fn,sel,kind,name] of cases){
  const p=await ctx.newPage();p.on('pageerror',e=>errs.push(fn+': '+e.message));p.on('dialog',d=>d.dismiss());
  await p.goto(URL);await p.waitForTimeout(2200);
  const m=await measure(p,fn,sel);
  if(!m||m.none){ok(name+'：右上に ✕ がある',false,m);await p.close();continue;}
  ok(name+'：右上の角（上・右から 10px）に ✕',Math.abs(m.top-10)<=2&&Math.abs(m.right-10)<=2,m);
  ok(name+'：大きさは '+SIZE+'px',m.w===SIZE&&m.h===SIZE,m);
  ok(name+'：'+(kind==='moved'?'元の閉じるボタンを動かした':'✕ を足した（下の［閉じる］は残る）'),m.kind===kind,m);
  ok(name+'：✕ は 1 つだけ・いちばん手前',m.xs===1&&m.front,m);
  ok(name+'：✕ の下にもぐるボタン・見出しが無い',!m.under.length,m.under);
  // ✕ で閉じる
  await p.click(`${sel} .wx-x, ${sel} .wx-btn`);await p.waitForTimeout(500);
  const still=await p.evaluate(sel=>{const o=document.querySelector(sel);if(!o)return false;const cs=getComputedStyle(o);return o.getClientRects().length>0&&cs.display!=='none'&&cs.visibility!=='hidden'&&+cs.opacity>0&&o.getBoundingClientRect().height>100;},sel);
  ok(name+'：✕ を押すと閉じる',!still);
  await p.close();
 }
 // 下の［閉じる］は残っている
 {
  const p=await ctx.newPage();await p.goto(URL);await p.waitForTimeout(2200);
  await p.evaluate(()=>window.openPresetMgr());await p.waitForTimeout(700);
  ok('プリセット管理の下の［閉じる］は残っている',await p.evaluate(()=>{const b=document.querySelector('#presetMgrModal .btn-preset-close');return !!b&&b.getClientRects().length>0&&/閉じる/.test(b.textContent);}));
  // 文字の［閉じる］を動かしても、文字は残る（読み上げ・探すため）
  await p.evaluate(()=>window.openQuoteDoc&&(window.closePresetMgr&&window.closePresetMgr(),window.openQuoteDoc()));await p.waitForTimeout(800);
  ok('御見積書の［閉じる］は見た目が ✕ で、文字「閉じる」は残る',await p.evaluate(()=>{const x=document.querySelector('#quoteDocOverlay .wx-x');return !!x&&/閉じる/.test(x.textContent)&&getComputedStyle(x,'::before').content.includes('✕');}));
  await p.close();
 }
 ok('ページの例外なし',!errs.length,errs.slice(0,3));
 await b.close();srv.close();
 const f=out.filter(l=>l.startsWith('FAIL')).length;console.log(`\n${out.length-f}/${out.length} PASS`);process.exit(f?1:0);
})();
