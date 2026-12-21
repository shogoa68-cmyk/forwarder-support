// 情報共有 › 📰 ニュースの投稿（js/news-feed.js）。偽の Supabase（master_news だけ）で、投稿→タイムライン→絞り込み→編集→削除、
// 未登録の名前の扱い、マスター詳細のニュース欄（mnFor）に同じ投稿が出ることを確かめる。
//   node scripts/design-tests/news-feed-test.js     （現行）
//   THEME=1 node scripts/design-tests/news-feed-test.js（Industry）   W=390 でスマホ幅
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const OUT=process.env.OUT||require('os').tmpdir()+'/design-tests-out';fs.mkdirSync(OUT,{recursive:true});
let fail=0;const ok=(n,c,x)=>{if(!c)fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:+process.env.W||1400,height:900},locale:'ja-JP'});
 if(process.env.THEME) await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:true,doc:true}))}catch(e){}});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 // 偽のログイン・偽の master_news・偽のマスター
 await p.evaluate(()=>{
  const rows=[{id:'n0',field:'sv',name:'ABC運輸',kind:'move',news_date:'2026-10-02',title:'倉庫を移転',body:'新住所は大井',url:null,created_by:'tanaka@x.jp',created_at:'2026-10-02T00:00:00Z'}];
  window.__rows=rows;let seq=1;
  const q=(op,val)=>{const st={op,val,eq:null};const api={select(){return api},order(){return api},limit(){return api},eq(k,v){st.eq=[k,v];return api},
   then(res,rej){try{let out={data:null,error:null};
    if(st.op==='select')out.data=rows.slice();
    else if(st.op==='insert'){const r=Object.assign({id:'n'+(seq++),created_at:new Date().toISOString()},st.val);rows.push(r);}
    else if(st.op==='update'){const r=rows.find(x=>x[st.eq[0]]===st.eq[1]);Object.assign(r,st.val);}
    else if(st.op==='delete'){const i=rows.findIndex(x=>x[st.eq[0]]===st.eq[1]);if(i>=0)rows.splice(i,1);}
    res(out);}catch(e){rej(e)}}};return api;};
  const tbl={select:()=>q('select'),insert:v=>q('insert',v),update:v=>q('update',v),delete:()=>q('delete')};
  window.cloudGetClient=()=>({from:()=>tbl});
  window.cloudCurrentUser=()=>({email:'me@x.jp'});
  window._nameFor=e=>({'me@x.jp':'自分','tanaka@x.jp':'田中'})[e]||e;
  const M={customer:['山田商事'],sv:['ABC運輸']};
  window.statsMasterState=(f,v)=>M[f].includes(v)?'master':'none';
  window.statsLoadMasterCache=async()=>{};
  window.__jump=null;window.statsJumpToMaster=(f,n,o)=>{window.__jump=[f,n,o];};
 });
 await p.evaluate(()=>switchCategory('news',document.querySelector('.cat-btn[aria-controls="tab-news"]')));await p.waitForTimeout(500);
 const s0=await p.evaluate(()=>({form:!!document.querySelector('#nfRoot .nf-form'),items:document.querySelectorAll('#nfRoot .nf-item').length,txt:document.querySelector('#nfRoot .nf-item').textContent,list:document.querySelector('.nf-f-name').getAttribute('list')}));
 ok('投稿フォームと、既存のニュース（タイムライン）が出る',s0.form&&s0.items===1&&/倉庫を移転/.test(s0.txt)&&/ABC運輸/.test(s0.txt)&&/田中/.test(s0.txt),s0);
 ok('名前の欄はお客様のマスター候補を引く（既定はお客様）',s0.list==='custSuggestions',s0);
 // 未登録の名前
 await p.fill('.nf-f-name','未登録社');await p.waitForTimeout(100);
 ok('マスターに無い名前は注意と「＋ マスター登録」が出る',await p.evaluate(()=>/未登録/.test(document.querySelector('.nf-name-hint').textContent)&&!!document.querySelector('[data-nf="reg"]')),null);
 await p.fill('.nf-f-title','テスト');await p.click('[data-nf="save"]');await p.waitForTimeout(300);
 ok('未登録の名前では投稿しない（保存されない）',await p.evaluate(()=>window.__rows.length===1),null);
 // 投稿
 await p.fill('.nf-f-name','山田商事');await p.waitForTimeout(100);
 ok('登録済みの名前なら注意は出ない',await p.evaluate(()=>document.querySelector('.nf-name-hint').textContent.trim()===''),null);
 await p.fill('.nf-f-date','2026-11-18');await p.selectOption('.nf-f-kind','contact');
 await p.fill('.nf-f-title','担当が佐藤さんに変更');await p.fill('.nf-f-body','前任の鈴木さんは異動');
 await p.click('[data-nf="save"]');await p.waitForTimeout(400);
 const s1=await p.evaluate(()=>({rows:window.__rows.length,last:window.__rows[window.__rows.length-1],first:document.querySelector('#nfRoot .nf-item').textContent,months:[...document.querySelectorAll('.nf-month')].map(e=>e.textContent),title:document.querySelector('.nf-f-title').value,mn:(window.mnFor('customer','山田商事')||[]).length}));
 ok('投稿すると master_news に お客様・山田商事・担当変更 で保存される',s1.rows===2&&s1.last.field==='customer'&&s1.last.name==='山田商事'&&s1.last.kind==='contact'&&s1.last.created_by==='me@x.jp',s1.last);
 ok('タイムラインの先頭に出て（新しい順）、月の見出しがつく',/担当が佐藤さんに変更/.test(s1.first)&&s1.months.length===2&&/2026年11月/.test(s1.months[0]),s1);
 ok('投稿後はフォームが空に戻る',s1.title==='',s1);
 ok('同じ投稿がマスター詳細のニュース（mnFor）にも出る＝マスターに紐づく',s1.mn===1,s1);
 // 「その他」（マスターに紐づかない）
 await p.click('.nf-seg[data-v="other"]');await p.waitForTimeout(150);
 const o0=await p.evaluate(()=>({list:document.querySelector('.nf-f-name').getAttribute('list'),ph:document.querySelector('.nf-f-name').placeholder,note:document.querySelector('.nf-note').textContent}));
 ok('「その他」を選ぶと、名前はマスター候補を引かない自由入力（任意）',!o0.list&&/任意/.test(o0.ph)&&/紐づかず/.test(o0.note),o0);
 await p.fill('.nf-f-name','横浜税関');await p.waitForTimeout(100);
 ok('「その他」は未登録の注意を出さない',await p.evaluate(()=>document.querySelector('.nf-name-hint').textContent.trim()===''),null);
 await p.fill('.nf-f-title','年末年始の通関体制');await p.click('[data-nf="save"]');await p.waitForTimeout(400);
 const o1=await p.evaluate(()=>({last:window.__rows[window.__rows.length-1],tag:(document.querySelector('.nf-target-other')||{}).textContent||'',btn:!!document.querySelector('.nf-target-other[data-nf]')}));
 ok('「その他」で投稿すると field=other・名前そのままで保存され、押せない札で出る',o1.last.field==='other'&&o1.last.name==='横浜税関'&&/横浜税関/.test(o1.tag)&&!o1.btn,o1);
 await p.click('.nf-seg[data-v="other"]');await p.waitForTimeout(100);
 await p.fill('.nf-f-title','業界全体の運賃改定');await p.click('[data-nf="save"]');await p.waitForTimeout(400);
 ok('「その他」は対象の名前が空でも投稿できる',await p.evaluate(()=>{const r=window.__rows[window.__rows.length-1];return r.field==='other'&&r.name===''&&r.title==='業界全体の運賃改定';}),null);
 // 種類「社内連絡」
 ok('種類に「社内連絡」がある',await p.evaluate(()=>[...document.querySelectorAll('.nf-f-kind option')].some(o=>o.value==='internal'&&/社内連絡/.test(o.textContent))&&[...document.querySelectorAll('.nf-kind option')].some(o=>o.value==='internal')),null);
 await p.click('.nf-seg[data-v="other"]');await p.waitForTimeout(100);
 await p.selectOption('.nf-f-kind','internal');await p.fill('.nf-f-title','年末年始の営業日のお知らせ');await p.click('[data-nf="save"]');await p.waitForTimeout(400);
 ok('「社内連絡」で投稿すると kind=internal で保存され、札が出る',await p.evaluate(()=>{const r=window.__rows[window.__rows.length-1];const b=document.querySelector('.nf-item .mn-badge-internal');return r.kind==='internal'&&!!b&&/社内連絡/.test(b.textContent);}),null);
 await p.selectOption('.nf-kind','internal');await p.waitForTimeout(150);
 ok('種類「社内連絡」で絞ると 1 件だけ',await p.evaluate(()=>document.querySelectorAll('.nf-item').length===1&&/年末年始/.test(document.querySelector('.nf-item').textContent)),null);
 // 種類「🤝 面談」（2026-12）：選ぶと、くわしい内容が空ならひな形が入る。別の種類に戻すと（手を入れていなければ）消える
 await p.selectOption('.nf-kind','all');await p.waitForTimeout(100);
 ok('種類に「面談」がある（投稿・絞り込みの両方）',await p.evaluate(()=>[...document.querySelectorAll('.nf-f-kind option')].some(o=>o.value==='meeting'&&/🤝/.test(o.textContent)&&/面談/.test(o.textContent))&&[...document.querySelectorAll('.nf-kind option')].some(o=>o.value==='meeting')),null);
 await p.click('.nf-seg[data-v="customer"]');await p.waitForTimeout(100);
 await p.fill('.nf-f-name','山田商事');await p.selectOption('.nf-f-kind','meeting');await p.waitForTimeout(100);
 const m0=await p.evaluate(()=>document.querySelector('.nf-f-body').value);
 ok('「面談」を選ぶと、くわしい内容にひな形（先方・当社・次にやること）が入る',/先方：/.test(m0)&&/当社：/.test(m0)&&/次にやること/.test(m0),m0);
 await p.selectOption('.nf-f-kind','news');await p.waitForTimeout(100);
 ok('手を入れずに別の種類へ戻すと、ひな形は消える',await p.evaluate(()=>document.querySelector('.nf-f-body').value==='') ,null);
 await p.fill('.nf-f-body','メモ書き');await p.selectOption('.nf-f-kind','meeting');await p.waitForTimeout(100);
 ok('くわしい内容に何か書いてあれば、ひな形で上書きしない',await p.evaluate(()=>document.querySelector('.nf-f-body').value==='メモ書き'),null);
 await p.fill('.nf-f-title','佐藤部長と来期の打ち合わせ');await p.click('[data-nf="save"]');await p.waitForTimeout(400);
 ok('「面談」で投稿すると kind=meeting で保存され、🤝 面談の札が出る',await p.evaluate(()=>{const r=window.__rows[window.__rows.length-1];const b=document.querySelector('.nf-item .mn-badge-meeting');return r.kind==='meeting'&&r.field==='customer'&&r.name==='山田商事'&&!!b&&/面談/.test(b.textContent)&&getComputedStyle(b).backgroundColor!=='rgba(0, 0, 0, 0)';}),null);
 const mp=await p.evaluate(async()=>{const d=document.createElement('div');document.body.appendChild(d);await window.mnMountPanel(d,'customer','山田商事');const k=d.querySelector('.mn-f-kind');k.value='meeting';k.dispatchEvent(new Event('change',{bubbles:true}));const r={opt:!!k.querySelector('option[value="meeting"]'),body:d.querySelector('.mn-f-body').value,badge:!!d.querySelector('.mn-badge-meeting')};d.remove();return r;});
 ok('マスター詳細のニュース欄でも「面談」を選べて、ひな形が入り、面談の記録が並ぶ',mp.opt&&/先方：/.test(mp.body)&&mp.badge,mp);
 // 後の試験（編集・削除・件数）に影響しないよう、面談の投稿を消して読み直す
 await p.evaluate(async()=>{const i=window.__rows.findIndex(r=>r.kind==='meeting');window.__rows.splice(i,1);await window.mnLoad(true);});await p.selectOption('.nf-kind','internal');await p.waitForTimeout(100);
 await p.selectOption('.nf-kind','all');await p.waitForTimeout(100);
 await p.click('.nf-chip[data-v="other"]');await p.waitForTimeout(150);
 ok('「その他」で絞ると その他の 3 件だけ',await p.evaluate(()=>document.querySelectorAll('.nf-item').length===3&&/その他/.test(document.querySelector('.nf-chip[data-v="other"]').textContent)),null);
 await p.evaluate(async()=>{for(const r of window.__rows.filter(r=>r.field==='other'))await window.mnDelete(r.id);});await p.waitForTimeout(300);
 await p.click('.nf-chip[data-v="all"]');await p.waitForTimeout(100);
 await p.click('.nf-seg[data-v="customer"]');await p.waitForTimeout(100);
 // 絞り込み
 await p.click('.nf-chip[data-v="sv"]');await p.waitForTimeout(150);
 ok('「サブコン」で絞ると サブコンの 1 件だけ',await p.evaluate(()=>document.querySelectorAll('.nf-item').length===1&&/ABC運輸/.test(document.querySelector('.nf-item').textContent)),null);
 await p.click('.nf-chip[data-v="all"]');await p.waitForTimeout(100);
 await p.fill('.nf-q','鈴木');await p.waitForTimeout(150);
 ok('検索で本文の語に当たる 1 件だけ',await p.evaluate(()=>document.querySelectorAll('.nf-item').length===1&&document.activeElement.matches('.nf-q')),null);
 await p.fill('.nf-q','');await p.waitForTimeout(100);
 await p.selectOption('.nf-kind','move');await p.waitForTimeout(100);
 ok('種類で絞れる（事務所移転）',await p.evaluate(()=>document.querySelectorAll('.nf-item').length===1&&/倉庫を移転/.test(document.querySelector('.nf-item').textContent)),null);
 await p.selectOption('.nf-kind','all');await p.waitForTimeout(100);
 // 会社名を押すとマスター詳細へ
 await p.click('.nf-item .nf-target');await p.waitForTimeout(150);
 ok('会社名を押すと、その場でその会社のニュースを簡易表示',await p.evaluate(()=>{const e=document.querySelector('.mpk-pop');return !!e&&e.querySelector('.mpk-name').textContent==='山田商事'&&e.querySelectorAll('.mpk-item').length>=1&&window.__jump===null;}),null);
 await p.click('.mpk-go');await p.waitForTimeout(100);
 ok('［マスターの詳細で見る］でニュースのタブを指定して開く',await p.evaluate(()=>JSON.stringify(window.__jump)===JSON.stringify(['customer','山田商事','news'])),null);
 // 編集
 await p.click('.nf-item [data-nf="edit"]');await p.waitForTimeout(150);
 ok('編集では名前・種別は固定、見出しに今の値',await p.evaluate(()=>document.querySelector('.nf-f-name').disabled&&document.querySelector('.nf-f-title').value==='担当が佐藤さんに変更'),null);
 await p.fill('.nf-f-title','担当が佐藤さんに変更（11/18〜）');await p.click('[data-nf="save"]');await p.waitForTimeout(300);
 ok('更新できる',await p.evaluate(()=>window.__rows.find(r=>r.name==='山田商事').title==='担当が佐藤さんに変更（11/18〜）'&&/11\/18〜/.test(document.querySelector('.nf-item').textContent)),null);
 await p.screenshot({path:OUT+'/news-feed.png',fullPage:false});
 // 削除
 await p.click('.nf-item [data-nf="del"]');await p.waitForTimeout(300);
 const cf=await p.$('.confirm-overlay button.danger, .confirm-dialog .btn-danger, .confirm-dialog [data-ok], .confirm-ok');
 if(cf) await cf.click(); else await p.evaluate(()=>{const bs=[...document.querySelectorAll('button')].filter(b=>/削除する/.test(b.textContent)&&b.offsetParent);if(bs.length)bs[bs.length-1].click();});
 await p.waitForTimeout(400);
 ok('削除できる（確認のあと）',await p.evaluate(()=>window.__rows.length===1&&document.querySelectorAll('.nf-item').length===1),null);
 // 情報共有の入口から
 await p.evaluate(()=>switchCategory('share',document.querySelector('.cat-btn[aria-controls="tab-share"]')));await p.waitForTimeout(200);
 await p.click('#tab-share .sf-places summary');await p.waitForTimeout(100);await p.click('#tab-share .share-link >> nth=0');await p.waitForTimeout(400);
 ok('情報共有の入口の「ニュースの投稿」から開ける',await p.evaluate(()=>document.getElementById('tab-news').classList.contains('active')&&document.getElementById('catGrpShareBtn').classList.contains('active')),null);
 ok('JS エラーなし',errs.length===0,errs);
 await b.close();srv.close();process.exit(fail?1:0);
})();
