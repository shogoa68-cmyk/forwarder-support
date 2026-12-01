// パターン見出しで「見積書から外す」にしたパターンの明細は、サブコンの小計（見出しの売値・↳ 小計）に数えない。
//   node scripts/design-tests/pattern-exclude-sum-test.js      （THEME=1 で Industry・EDITOR=v2 で新画面）
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const out=[];const ok=(n,c,x)=>{const l=(c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x));out.push(l);console.log(l);};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const q=process.env.EDITOR==='v2'?'?editor=v2':'';
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html${q}`;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:1400,height:1000},locale:'ja-JP'});
 if(process.env.THEME) await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:true,doc:true}))}catch(e){}});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(600);
 await p.evaluate(()=>{const t=document.querySelector('[onclick*="quote-make"]');t&&t.click();});await p.waitForTimeout(1000);
 await p.evaluate(()=>window.qpShowEditor&&window.qpShowEditor());await p.waitForTimeout(500);
 // サブコン「テスト海運」に パターン X（1,000）・パターン Y（2,000）・パターン X（500）
 const rows=[['運賃A','X',1000],['運賃B','Y',2000],['運賃C','X',500]];
 for(let i=0;i<rows.length;i++){
  if(i>0){await p.evaluate(()=>window.addRow());await p.waitForTimeout(80);}
  await p.evaluate(([i,r])=>{const tr=document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')[i];
   const S=(n,v)=>{const el=tr.querySelector(`[data-field="${n}"]`);if(!el)return;el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};
   S('nm',r[0]);S('sv','テスト海運');S('pt',r[1]);S('pq','1');S('pc','JPY');S('bc','JPY');S('pp',String(r[2]));S('mk','0');},[i,rows[i]]);
 }
 await p.waitForTimeout(1500);
 const num=s=>+(String(s||'').replace(/[^0-9]/g,''))||0;
 const sums=()=>p.evaluate(()=>{window.updateTotals&&window.updateTotals();
  const h=[...document.querySelectorAll('#tableBody tr.subcon-group-header')].find(t=>/テスト海運/.test(t.textContent));
  const sub=[...document.querySelectorAll('#tableBody tr[data-sub-sum]')].find(t=>/テスト海運/.test(t.textContent))||document.querySelector('#tableBody tr[data-sub-sum]');
  const pts=[...document.querySelectorAll('#tableBody tr[data-pt-sum]')].map(t=>({k:t.dataset.ptKey,v:(t.querySelector('.subcon-subtotal-sum')||{}).textContent}));
  return {head:h&&h.querySelector('.subcon-group-sum')?.textContent,sub:sub&&sub.querySelector('.subcon-subtotal-sum')?.textContent,pts,tot:document.getElementById('tot-bill')?.textContent};});
 let s=await sums();
 ok('はじめはサブコンの見出しの売値が 3 行の合計（3,500）',num(s.head)===3500,s);
 // パターン X を見積書から外す
 const comp=await p.evaluate(()=>{const h=[...document.querySelectorAll('#tableBody tr[data-sub-group]')].find(t=>t.dataset.ptKey==='X');return h.dataset.svKey+'\x00'+h.dataset.ptKey;});
 await p.evaluate(c=>window.togglePatternExclude(c),comp);await p.waitForTimeout(500);
 s=await sums();
 ok('パターン X を外すと、サブコンの見出しの売値は Y だけ（2,000）',num(s.head)===2000,s);
 if(s.sub!=null) ok('サブコンの「↳ 小計」も Y だけ（2,000）',num(s.sub)===2000,s);
 const px=s.pts.find(x=>x.k==='X');
 ok('外したパターン X 自身の小計には金額が残る（1,500）',!px||num(px.v)===1500,s);
 // 戻す
 await p.evaluate(c=>window.togglePatternExclude(c),comp);await p.waitForTimeout(500);
 s=await sums();
 ok('見積書に戻すと、サブコンの見出しの売値は 3,500 に戻る',num(s.head)===3500,s);
 // 行ごとの 👁（見積書に出さない）は従来どおり数えない
 await p.evaluate(()=>{const tr=[...document.querySelectorAll('#tableBody tr:not([data-virtual]):not([data-type])')].find(t=>t.querySelector('[data-field="nm"]').value==='運賃B');tr.querySelector('.row-hidequote-btn').click();});await p.waitForTimeout(500);
 s=await sums();
 ok('行の「見積書に出さない」は従来どおりサブコンの小計に数えない（1,500）',num(s.head)===1500,s);
 out.push(errs.length?'FAIL JS エラー '+JSON.stringify(errs):'PASS JS エラーなし');
 await b.close();srv.close();
 const fails=out.filter(l=>l.startsWith('FAIL')).length;console.log('\nFAIL='+fails);process.exit(fails?1:0);})();
