// パターンを「見積書から外す」と、サブコン見出しの合計・右パネルの金額から外れる（明細の 👁 非表示と同じ扱い）。
//   node scripts/design-tests/pattern-exclude-sum-test.js   （THEME=1 で Industry・EDITOR=v1 で旧画面）
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const out=[];const ok=(n,c,x)=>{const l=(c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x));out.push(l);console.log(l);};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html${process.env.EDITOR?'?editor='+process.env.EDITOR:''}`;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:1400,height:1000},locale:'ja-JP'});
 if(process.env.THEME) await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:true,doc:true}))}catch(e){}});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(600);
 await p.evaluate(()=>{const t=document.querySelector('[onclick*="quote-make"]');t&&t.click();});await p.waitForTimeout(1000);
 await p.evaluate(()=>window.qpShowEditor&&window.qpShowEditor());await p.waitForTimeout(500);
 // サブコン A社：FCL案 2 行（1,000＋2,000）、LCL案 1 行（4,000）。すべて円・数量 1・仕入 = 売の半分
 const rows=[['海上運賃','A社','FCL案',500,500],['THC','A社','FCL案',1000,1000],['LCL運賃','A社','LCL案',2000,2000]];
 for(let i=0;i<rows.length;i++){
  if(i>0){await p.evaluate(()=>window.addRow());await p.waitForTimeout(80);}
  const r=rows[i];
  await p.evaluate(([i,r])=>{const tr=document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')[i];
   const S=(n,v)=>{const el=tr.querySelector(`[data-field="${n}"]`);el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};
   S('nm',r[0]);S('sv',r[1]);S('pt',r[2]);S('un','B/L');S('pq','1');S('pc','JPY');S('bc','JPY');S('pp',String(r[3]));S('mk',String(r[4]));},[i,r]);
 }
 await p.evaluate(()=>{window.renderSubconGroups&&window.renderSubconGroups();window.updateTotals&&window.updateTotals();});await p.waitForTimeout(900);
 const num=t=>+(String(t||'').split('〜')[0].replace(/[^0-9]/g,''))||0;
 const state=()=>p.evaluate(()=>{const h=document.querySelector('#tableBody tr.subcon-group-header .subcon-group-sum');
   const pts=[...document.querySelectorAll('#tableBody tr[data-pt-sum]')].map(r=>(r.querySelector('.subcon-subtotal-sum')||{}).textContent||'');
   const fin=(document.getElementById('qspFin')||{}).textContent||'';
   return {hdr:h?h.textContent:'',pts,tot:(document.getElementById('tot-bill-jpy')||document.querySelector('[id^="tot-"]')||{}).textContent||'',fin};});
 let s=await state();
 ok('初めはサブコンの合計に全パターン（7,000）が入る',num(s.hdr)===7000,s);
 // LCL案のパターンを「見積書から外す」
 const comp=await p.evaluate(()=>{const h=[...document.querySelectorAll('#tableBody tr.subcon-subgroup-header.is-pattern')].find(t=>t.dataset.ptKey==='LCL案');return h?h.dataset.svKey+'\x00'+h.dataset.ptKey:null;});
 ok('LCL案のパターン見出しがある',!!comp,comp);
 await p.evaluate(c=>window.togglePatternExclude(c),comp);await p.waitForTimeout(700);
 s=await state();
 ok('パターンを外すと、サブコンの合計から外れる（7,000 → 3,000）',num(s.hdr)===3000,s);
 ok('右パネルの金額にも外したパターンは入らない（¥4,000 が出ない・¥3,000 が出る）',!/4,000|7,000/.test(s.fin)&&/3,000/.test(s.fin),s.fin);
 // 明細の 👁 非表示と同じ数字になるか（参考：FCL案の THC を非表示 → 1,000）
 await p.evaluate(()=>{const tr=[...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')].find(t=>t.querySelector('[data-field="nm"]').value==='THC');tr.querySelector('.row-hidequote-btn').click();});await p.waitForTimeout(700);
 s=await state();
 ok('明細を非表示にしても同じように外れる（3,000 → 1,000）',num(s.hdr)===1000,s);
 await p.evaluate(c=>window.togglePatternExclude(c),comp);await p.waitForTimeout(700);
 s=await state();
 ok('パターンを戻すと合計に戻る（1,000 → 5,000）',num(s.hdr)===5000,s);
 out.push(errs.length?'FAIL JS エラー '+JSON.stringify(errs):'PASS JS エラーなし');console.log(out[out.length-1]);
 await b.close();srv.close();const fails=out.filter(l=>l.startsWith('FAIL')).length;console.log('\nFAIL='+fails);process.exit(fails?1:0);})();
