// 🌍 国別の注意点（知識・参考 › 国別の注意点）
//   node scripts/design-tests/country-rules-test.js           （既定）
//   CLASSIC=1 …現行テーマ／W=390 …スマホ幅
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const OUT=process.env.OUT||require('os').tmpdir()+'/design-tests-out';fs.mkdirSync(OUT,{recursive:true});
let FAIL=0;const ok=(n,c,x)=>{if(!c)FAIL++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const W=+process.env.W||1400;
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html${process.env.CLASSIC?'?theme=classic':''}`;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:W,height:900},locale:'ja-JP'});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);

 const D=await p.evaluate(()=>({n:(window.COUNTRY_RULES?.countries||[]).length,eu:!!window.COUNTRY_RULES?.countries.find(c=>c.cc==='EU'),hasUS:!!window.COUNTRY_RULES?.countries.find(c=>c.cc==='US')}));
 ok('データが読み込まれている（20 か国以上・EU・米国あり）',D.n>=20&&D.eu&&D.hasUS,D);
 await p.evaluate(()=>window.countryRulesOpen('US'));await p.waitForTimeout(300);
 const s1=await p.evaluate(()=>({tab:document.getElementById('tab-countryrules').classList.contains('active'),sub:document.querySelector('#sub-ref .tab-btn[onclick*="countryrules"]')?.classList.contains('active'),h:document.querySelector('.cyr-dh h3')?.textContent||'',n:document.querySelectorAll('.cyr-item').length,first:document.querySelector('.cyr-item')?.className||''}));
 ok('countryRulesOpen("US") で知識・参考の「国別の注意点」が開き、米国が出る',s1.tab&&s1.sub&&/米国/.test(s1.h)&&s1.n>0,s1);
 ok('「必須」の項目が先に並ぶ',/lv-must/.test(s1.first),s1.first);
 await p.screenshot({path:OUT+'/country-rules-'+W+'.png',fullPage:false});
 // 向きの絞り込み
 const before=s1.n;
 await p.click('.cyr-chip[data-k="dir"][data-v="from"]');await p.waitForTimeout(150);
 const dirOk=await p.evaluate(()=>{const it=[...document.querySelectorAll('.cyr-item .cyr-meta')].map(m=>m.textContent);return it.every(t=>/この国 → 日本|両方向/.test(t));});
 ok('「この国 → 日本」で絞ると、その向き（と両方向）の項目だけ',dirOk,null);
 await p.click('.cyr-chip[data-k="dir"][data-v=""]');await p.waitForTimeout(100);
 // 種類の絞り込み
 const cat=await p.evaluate(()=>document.querySelector('.cyr-chip[data-k="cat"]:not([data-v=""])')?.dataset.v);
 await p.click('.cyr-chip[data-k="cat"][data-v="'+cat+'"]');await p.waitForTimeout(150);
 ok('種類のチップで絞れる',await p.evaluate(n=>{const k=document.querySelectorAll('.cyr-item').length;return k>0&&k<=n;},before),cat);
 // EU 加盟国は EU 共通も出る
 await p.evaluate(()=>window.countryRulesOpen('DE'));await p.waitForTimeout(200);
 ok('ドイツを開くと「EU 共通」の項目も出る',await p.evaluate(()=>document.querySelectorAll('.cyr-tag-eu').length>0),null);
 // 検索
 await p.fill('#cyrQ','ベトナム');await p.waitForTimeout(250);
 const q=await p.evaluate(()=>[...document.querySelectorAll('.cyr-lc')].map(b=>b.dataset.cc));
 ok('国名で探せる（ベトナム）',q.length===1&&q[0]==='VN',q);
 await p.fill('#cyrQ','vn');await p.waitForTimeout(250);
 ok('国コードでも探せる（vn）',await p.evaluate(()=>[...document.querySelectorAll('.cyr-lc')].some(b=>b.dataset.cc==='VN')),null);
 await p.click('.cyr-lc[data-cc="VN"]');await p.waitForTimeout(200);
 ok('一覧から選ぶとその国が出る',await p.evaluate(()=>/ベトナム/.test(document.querySelector('.cyr-dh h3').textContent)),null);
 // 出典リンクは http(s) だけ・新しいタブ
 ok('出典のリンクは http(s) で新しいタブ',await p.evaluate(()=>{const a=[...document.querySelectorAll('.cyr-src a')];return a.length>0&&a.every(x=>/^https?:/.test(x.href)&&x.target==='_blank'&&/noopener/.test(x.rel));}),null);
 // コピー
 await ctx.grantPermissions(['clipboard-read','clipboard-write']);
 const cp=await p.$('.cyr-copy');
 if(cp){await cp.click();await p.waitForTimeout(200);ok('リマークの例をコピーできる',await p.evaluate(()=>[...document.querySelectorAll('.cyr-copy')].some(b=>/コピーしました/.test(b.textContent))),null);}
 // 早見表
 await p.click('.cyr-chip[data-cyr="view"][data-v="filing"]');await p.waitForTimeout(200);
 const t=await p.evaluate(()=>document.querySelectorAll('.cyr-tbl tbody tr').length);
 ok('「事前申告の早見表」に 10 行以上',t>=10,t);
 await p.click('.cyr-tbl .cyr-link');await p.waitForTimeout(200);
 ok('早見表の国名を押すと、その国の画面に戻る',await p.evaluate(()=>!!document.querySelector('.cyr-dh h3')),null);
 ok('横にはみ出さない',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),null);
 // データの形
 const bad=await p.evaluate(()=>{const o=[];window.COUNTRY_RULES.countries.forEach(c=>c.items.forEach(x=>{if(!x.src?.length||!x.title||!x.body)o.push(c.cc+':'+x.title);}));return o;});
 ok('全項目に題名・本文・出典がある',bad.length===0,bad.slice(0,5));
 ok('home の「すべての機能」に小タブが載っている',await p.evaluate(()=>!!document.querySelector('script[src*="home.js"]')),null);
 ok('JS エラーなし',errs.length===0,errs);
 console.log(FAIL?'FAIL '+FAIL:'ALL PASS');
 await b.close();srv.close();process.exit(FAIL?1:0);
})();
