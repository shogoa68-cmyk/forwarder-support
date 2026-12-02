// 📖 用語集のタブ・記事の中の言葉のリンク・記事の関連の「チームの質問」。記事・質問はすべて架空。
//   node scripts/design-tests/glossary-test.js（既定 Industry）／THEME=classic／W=390／OUT=<dir> で画面を撮る

const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
let fail=0,pass=0;const ok=(n,c,x)=>{if(!c)fail++;else pass++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const W=+process.env.W||1400, OUT=process.env.OUT;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:W,height:900},locale:'ja-JP'});
 if(process.env.THEME==='classic') await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:false,doc:false}))}catch(e){}});
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 const setup=opt=>p.evaluate(opt=>{
  const ymd=d=>{const x=new Date(Date.now()-d*86400000);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const base={edition:'デイリー版1面',section:'コンテナ',points:[],sales_angle:'',importance:2,topics:['航路・サービス'],routes:[],url:'',drive_url:'',companies:[],ports:[],regions:[]};
  const A=[Object.assign({},base,{id:id(1),pub_date:ymd(0),title:'架空の航路の記事',summary:'TEU ベースで取扱量が増えた\nTEUS という社名はリンクしない。TEU は 2 回目もリンクしない\nBAF の改定が続く',points:['スエズ運河の通航が戻る'],sales_angle:'GRI の前に予約を勧める'}),
           Object.assign({},base,{id:id(2),pub_date:ymd(0),title:'質問の無い記事',summary:'特に用語の無い文'})];
  const T={news_articles:A,news_digests:[],
   news_questions:[{id:'q1',question:'架空の航路の見通しは？',asked_by:'b@x.jp',created_at:new Date().toISOString(),sources:[id(1)]},{id:'q2',question:'ほかの記事の質問',asked_by:'b@x.jp',created_at:new Date().toISOString(),sources:['00000000-0000-4000-8000-000000000099']}],
   glossary_terms:[{id:'g1',term:'スエズ運河',reading:'すえずうんが',aliases:[],category:'船・航路',short:'地中海と紅海を結ぶ運河（チームの説明）',body:'くわしい説明 https://example.com/a',no_link:false,created_by:'me@x.jp',updated_by:'b@x.jp',updated_at:new Date().toISOString()},
                   {id:'g2',term:'BAF',reading:'',aliases:[],category:'運賃・料金',short:'チームで直した BAF の説明',body:'',no_link:false,created_by:'b@x.jp',updated_by:'b@x.jp',updated_at:new Date().toISOString()}]};
  if(opt.noGloss) delete T.glossary_terms;
  window.__T=T;window.__writes=[];
  const q=tb=>{let op='select',payload=null,filt=null;const api={select(){return api},gte(){return api},order(){return api},limit(){return api},in(){return api},
   eq(k,v){filt=[k,v];return api},maybeSingle(){return api},
   insert(r){op='insert';payload=r;return api},update(r){op='update';payload=r;return api},delete(){op='delete';return api},
   then(res){const t=T[tb];if(!t){res({data:null,error:{message:'relation "'+tb+'" does not exist'}});return;}
    if(op==='insert'){const row=Object.assign({id:'n'+(t.length+1),created_by:'me@x.jp',updated_by:'me@x.jp'},payload);t.push(row);window.__writes.push(['insert',tb,payload]);res({data:[{id:row.id}],error:null});return;}
    if(op==='update'){const row=t.find(x=>x[filt[0]]===filt[1]);if(row)Object.assign(row,payload,{updated_by:'me@x.jp'});window.__writes.push(['update',tb,payload]);res({data:row?[{id:row.id}]:[],error:null});return;}
    if(op==='delete'){const i=t.findIndex(x=>x[filt[0]]===filt[1]);if(i>=0)t.splice(i,1);window.__writes.push(['delete',tb,filt[1]]);res({data:i>=0?[{id:filt[1]}]:[],error:null});return;}
    if(tb==='news_questions'&&filt){const row=t.find(x=>x.id===filt[1]);res({data:row?{answer:'架空の答え',followups:[]}:null,error:null});return;}
    res({data:t.slice(),error:null});}};return api;};
  window.cloudGetClient=()=>({from:q,rpc:async()=>({data:null,error:{message:'function does not exist',code:'PGRST202'}}),auth:{getSession:async()=>({data:{session:{access_token:'t'}}})}});
  window.cloudCurrentUser=opt.noLogin?()=>null:()=>({email:'me@x.jp'});
  window.uiConfirm=async()=>true;
  window.CLOUD_CONFIG=Object.assign({},window.CLOUD_CONFIG||{},{url:'https://fake.supabase.co',publishableKey:'pub'});
  const s=window.industryNews&&window.industryNews.state;if(s){s.loadedAt=0;s.rows=[];s.state='';s.view='today';s.team.loadedAt=0;s.team.state='';s.team.rows=[];s.team.open='';}
 },opt||{});
 await setup();
 const openInd=async()=>{await p.evaluate(()=>document.querySelector('.cat-btn[aria-controls="tab-industry"]').click());await p.waitForTimeout(400);await p.evaluate(()=>window.industryNews.setView('search'));await p.waitForTimeout(150);};
 const openA=t=>p.evaluate(t=>{[...document.querySelectorAll('#inRoot .in-row')].find(e=>e.textContent.includes(t)).click();},t);
 await openInd();await openA('架空の航路');await p.waitForTimeout(400);

 // 記事の中の言葉
 const g=await p.evaluate(()=>[...document.querySelectorAll('#inModal .gl-term')].map(e=>e.dataset.gl+'='+e.textContent));
 ok('記事の中の用語がリンクになる（TEU・BAF・スエズ運河・GRI）',['teu=TEU','baf=BAF','スエズ運河=スエズ運河','gri=GRI'].every(x=>g.includes(x)),g);
 ok('同じ用語は 1 つの記事で最初の 1 か所だけ・英字の一部（TEUS）はリンクしない',g.filter(x=>x.startsWith('teu=')).length===1&&!/TEUS/.test(g.join(',')),g);
 await p.evaluate(()=>document.querySelector('#inModal .gl-term[data-gl="baf"]').click());await p.waitForTimeout(150);
 const pop=await p.evaluate(()=>{const e=document.getElementById('glPop');return e?e.textContent:null;});
 ok('押すと吹き出しに説明（チームで直した説明が優先）',pop&&/チームで直した BAF の説明/.test(pop)&&/用語集でくわしく見る/.test(pop),pop);
 if(OUT) await p.screenshot({path:OUT+'/glossary-pop'+(W<600?'-phone':'')+'.png'});
 await p.keyboard.press('Escape');await p.waitForTimeout(100);
 ok('Esc で吹き出しだけ閉じる（記事は開いたまま）',await p.evaluate(()=>!document.getElementById('glPop')&&!!document.getElementById('inModal')),null);

 // 関連のチームの質問
 const rq=await p.evaluate(()=>[...document.querySelectorAll('#inModal .in-rel-tqb')].map(e=>e.textContent));
 ok('関連に「この記事をもとにしたチームの質問」（この記事を根拠にした質問だけ）',rq.length===1&&/架空の航路の見通し/.test(rq[0]),rq);
 if(OUT) { await p.evaluate(()=>document.querySelector('#inModal .in-rel').scrollIntoView()); await p.screenshot({path:OUT+'/glossary-rel'+(W<600?'-phone':'')+'.png'}); }
 await p.evaluate(()=>document.querySelector('#inModal .in-rel-tqb').click());await p.waitForTimeout(400);
 ok('押すと「チームの質問」でその質問が開く（記事は閉じる）',await p.evaluate(()=>!document.getElementById('inModal')&&window.industryNews.state.view==='ask'&&window.industryNews.state.team.open==='q1'&&!!document.querySelector('#inRoot .in-tqopen')),null);
 await openInd();await openA('質問の無い記事');await p.waitForTimeout(300);
 ok('質問の無い記事は「まだありません」',await p.evaluate(()=>/まだありません/.test(document.querySelector('#inModal .in-rel').textContent)),null);
 await p.evaluate(()=>document.querySelector('#inModal [data-in="askabout"]').click());await p.waitForTimeout(300);
 ok('「この記事について質問する」で質問の欄に題名が入る',await p.evaluate(()=>{const t=document.getElementById('inAskQ');return !!t&&t.value==='「質問の無い記事」について、'&&!document.getElementById('inModal');}),null);

 // 吹き出し → 用語集のタブ
 await openInd();await openA('架空の航路');await p.waitForTimeout(300);
 await p.evaluate(()=>document.querySelector('#inModal .gl-term[data-gl="スエズ運河"]').click());await p.waitForTimeout(100);
 await p.evaluate(()=>document.querySelector('#glPop .gl-pop-go').click());await p.waitForTimeout(400);
 const tab=await p.evaluate(()=>({act:document.getElementById('tab-glossary').classList.contains('active'),open:(document.querySelector('#glRoot .gl-card.is-open')||{}).textContent||'',drawer:!!document.getElementById('inModal')}));
 ok('［用語集でくわしく見る］で用語集のタブ・その用語が開く',tab.act&&/チームの説明/.test(tab.open)&&/くわしい説明/.test(tab.open)&&!tab.drawer,tab);
 ok('くわしい説明の URL はリンク・チームの用語は札と直した人',await p.evaluate(()=>{const c=document.querySelector('#glRoot .gl-card.is-open');return !!c.querySelector('a[href="https://example.com/a"][target="_blank"]')&&/チーム/.test(c.querySelector('.gl-src').textContent);}),null);

 // タブ：探す・分類
 const cnt=()=>p.evaluate(()=>document.querySelectorAll('#glRoot .gl-card').length);
 const all=await cnt();
 ok('標準の用語とチームの用語が一覧に出る（同じ名前は 1 つ）',all>=50&&await p.evaluate(()=>[...document.querySelectorAll('#glRoot .gl-card-h b')].filter(e=>e.textContent==='BAF').length===1),all);
 await p.fill('#glRoot .gl-q','スエズうんが');await p.waitForTimeout(150);
 ok('読み（カタカナ⇔ひらがな）でも探せる',await p.evaluate(()=>{const b=[...document.querySelectorAll('#glRoot .gl-card-h b')].map(e=>e.textContent);return b.length===1&&b[0]==='スエズ運河';}),null);
 await p.fill('#glRoot .gl-q','');await p.waitForTimeout(100);
 await p.evaluate(()=>[...document.querySelectorAll('#glRoot .gl-chip')].find(e=>/市況・指数/.test(e.textContent)).click());await p.waitForTimeout(100);
 ok('分類のチップで絞る',await p.evaluate(()=>{const b=[...document.querySelectorAll('#glRoot .gl-card-h b')].map(e=>e.textContent);return b.length>=2&&b.includes('SCFI')&&!b.includes('TEU');}),null);
 if(OUT) await p.screenshot({path:OUT+'/glossary-tab'+(W<600?'-phone':'')+'.png',fullPage:false});
 await p.evaluate(()=>document.querySelector('#glRoot [data-gl-cat=""]').click());await p.waitForTimeout(100);

 // 追加・直す・削除
 await p.fill('#glRoot .gl-q','架空語');await p.waitForTimeout(100);
 ok('見つからないときは「追加」の案内',await p.evaluate(()=>/見つかりませんでした/.test(document.getElementById('glRoot').textContent)&&!!document.querySelector('#glRoot [data-gl-act2="newq"]')),null);
 await p.evaluate(()=>document.querySelector('#glRoot [data-gl-act2="newq"]').click());await p.waitForTimeout(100);
 ok('追加の欄に探した言葉が入る',await p.evaluate(()=>document.querySelector('#glRoot .gl-form input[name="term"]').value==='架空語'),null);
 await p.fill('#glRoot .gl-form input[name="aliases"]','かくうご、仮の語');
 await p.fill('#glRoot .gl-form textarea[name="short"]','試験のための言葉');
 await p.evaluate(()=>document.querySelector('#glRoot .gl-form button[type="submit"]').click());await p.waitForTimeout(400);
 const w1=await p.evaluate(()=>window.__writes.slice(-1)[0]);
 ok('保存すると表に入る（別の書き方は配列）',w1&&w1[0]==='insert'&&w1[2].term==='架空語'&&JSON.stringify(w1[2].aliases)==='["かくうご","仮の語"]',w1);
 ok('保存した用語が開いて出る',await p.evaluate(()=>/試験のための言葉/.test((document.querySelector('#glRoot .gl-card.is-open')||{}).textContent||'')),null);
 ok('新しい用語も記事のリンクに使われる',await p.evaluate(()=>window.Glossary.linkify('仮の語が出る').includes('data-gl="架空語"')),null);
 await p.fill('#glRoot .gl-q','TEU');await p.waitForTimeout(100);
 await p.evaluate(()=>[...document.querySelectorAll('#glRoot .gl-card-h')].find(e=>e.querySelector('b').textContent==='TEU').click());await p.waitForTimeout(100);
 ok('標準の用語は「標準」の札・削除は出ない',await p.evaluate(()=>{const c=document.querySelector('#glRoot .gl-card.is-open');return /標準/.test(c.querySelector('.gl-src').textContent)&&!c.querySelector('[data-gl-act2="del"]')&&!!c.querySelector('[data-gl-act2="edit"]');}),null);
 await p.evaluate(()=>document.querySelector('#glRoot .gl-card.is-open [data-gl-act2="edit"]').click());await p.waitForTimeout(100);
 ok('標準の用語を直す欄：名前は変えられない・今の説明が入っている',await p.evaluate(()=>{const f=document.querySelector('#glRoot .gl-form');return f.querySelector('input[name="term"]').readOnly&&/20 フィート/.test(f.querySelector('textarea[name="short"]').value);}),null);
 await p.fill('#glRoot .gl-form textarea[name="short"]','チームの TEU の説明');
 await p.evaluate(()=>document.querySelector('#glRoot .gl-form button[type="submit"]').click());await p.waitForTimeout(400);
 ok('標準の用語を直すと、同じ名前でチームの説明として保存（上書き）',await p.evaluate(()=>{const w=window.__writes.slice(-1)[0];return w[0]==='insert'&&w[2].term==='TEU'&&window.Glossary.get('TEU').short==='チームの TEU の説明'&&window.Glossary.get('TEU').over;}),null);
 await p.evaluate(()=>document.querySelector('#glRoot .gl-card.is-open [data-gl-act2="del"]').click());await p.waitForTimeout(400);
 ok('［標準の説明に戻す］で、チームの説明を消して標準に戻る',await p.evaluate(()=>window.__writes.slice(-1)[0][0]==='delete'&&window.Glossary.get('TEU').src==='builtin'),null);

 // 閲覧のみ
 await p.evaluate(()=>{window._myRole='viewer';window.initGlossaryTab();});await p.waitForTimeout(150);
 ok('閲覧のみの人には追加・直すが出ない',await p.evaluate(()=>!document.querySelector('#glRoot [data-gl-act2="new"]')&&/閲覧のみ/.test(document.getElementById('glRoot').textContent)),null);
 await p.evaluate(()=>{window._myRole='member';});

 // 表が無い（SQL 未実行）・未ログイン
 await setup({noGloss:true});await p.evaluate(()=>window.Glossary.load(true));
 await p.evaluate(()=>window.initGlossaryTab());await p.waitForTimeout(200);
 ok('表が無いときは案内・標準の用語だけで動く',await p.evaluate(()=>/サーバー側の準備/.test(document.getElementById('glRoot').textContent)&&window.Glossary.get('BAF').src==='builtin'&&!document.querySelector('#glRoot [data-gl-act2="new"]')),null);
 await setup({noLogin:true});await p.evaluate(()=>window.Glossary.load(true));
 await p.evaluate(()=>window.initGlossaryTab());await p.waitForTimeout(200);
 ok('未ログインは標準の用語だけ・ログインの案内',await p.evaluate(()=>/ログインすると/.test(document.getElementById('glRoot').textContent)&&document.querySelectorAll('#glRoot .gl-card').length>=50),null);
 ok('「その他」のメニューに用語集',await p.evaluate(()=>!!document.querySelector('#catMorePanel .cat-btn[aria-controls="tab-glossary"]')),null);
 ok('JS エラーなし',errs.length===0,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');
 await b.close();srv.close();process.exit(fail?1:0);
})();
