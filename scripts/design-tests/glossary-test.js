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
  T.glossary_checks=[];
  if(opt.noGloss) delete T.glossary_terms;
  if(opt.noChecks) delete T.glossary_checks;
  window.__T=T;window.__writes=[];
  const q=tb=>{let op='select',payload=null,filt=null,cols='';const api={select(c){cols=String(c||'');return api},gte(){return api},order(){return api},limit(){return api},in(){return api},
   eq(k,v){filt=[k,v];return api},maybeSingle(){return api},
   insert(r){op='insert';payload=r;return api},update(r){op='update';payload=r;return api},delete(){op='delete';return api},
   then(res){const t=T[tb];if(!t){res({data:null,error:{message:'relation "'+tb+'" does not exist'}});return;}
    if(opt.noAiCol&&op==='select'&&/ai_draft/.test(cols)){res({data:null,error:{message:'column glossary_terms.ai_draft does not exist'}});return;}
    if(opt.noAiCol&&op==='insert'&&payload&&'ai_draft' in payload){res({data:null,error:{message:'column ai_draft does not exist'}});return;}
    if(op==='insert'){const row=Object.assign({id:'n'+(t.length+1),created_by:'me@x.jp',updated_by:'me@x.jp',user_email:'me@x.jp',updated_at:new Date().toISOString()},payload);t.push(row);window.__writes.push(['insert',tb,payload]);res({data:[{id:row.id}],error:null});return;}
    if(op==='update'){const row=t.find(x=>x[filt[0]]===filt[1]);if(row)Object.assign(row,payload,{updated_by:'me@x.jp',updated_at:new Date().toISOString()});window.__writes.push(['update',tb,payload]);res({data:row?[{id:row.id}]:[],error:null});return;}
    if(op==='delete'){const i=t.findIndex(x=>x[filt[0]]===filt[1]);if(i>=0)t.splice(i,1);window.__writes.push(['delete',tb,filt[1]]);res({data:i>=0?[{id:filt[1]}]:[],error:null});return;}
    if(tb==='news_questions'&&filt){const row=t.find(x=>x.id===filt[1]);res({data:row?{answer:'架空の答え',followups:[]}:null,error:null});return;}
    res({data:t.slice(),error:null});}};return api;};
  window.cloudGetClient=()=>({from:q,rpc:async()=>({data:null,error:{message:'function does not exist',code:'PGRST202'}}),auth:{getSession:async()=>({data:{session:{access_token:'t'}}})}});
  window.cloudCurrentUser=opt.noLogin?()=>null:()=>({email:'me@x.jp'});
  window.uiConfirm=async()=>true;
  window.__fn=[];window.__fnReply=opt.fnReply||null;
  if(!window.__origFetch) window.__origFetch=window.fetch;
  window.fetch=async(u,o)=>{if(String(u).includes('/functions/v1/news-ask')){const b=JSON.parse(o.body);window.__fn.push(b);const r=window.__fnReply||{ok:true,draft:{reading:'かくうしすう',short:'AI が書いた架空の指数の説明',body:'AI が書いたくわしい説明',category:'市況・指数',confidence:'low',note:'元の記事で確かめてください'},usage:{model:'claude-opus-5-5',total:1234,usd:0.01}};return new Response(JSON.stringify(r),{status:r.ok===false?400:200,headers:{'Content-Type':'application/json'}});}return window.__origFetch(u,o);};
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


 // 見つけた言葉を用語集へ（文字を選ぶ → ボタン → その場で登録）
 const sel=(t)=>p.evaluate(t=>{const root=document.querySelector('#inModal .in-drawer-body');const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;while((n=w.nextNode())){const i=n.data.indexOf(t);if(i>=0&&!n.parentElement.closest('button')){const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+t.length);const s=getSelection();s.removeAllRanges();s.addRange(r);return true;}}return false;},t);
 await openInd();await openA('架空の航路');await p.waitForTimeout(300);
 ok('記事に「文字を選ぶと登録できる」の案内',await p.evaluate(()=>!!document.querySelector('#inModal [data-in="gladd"]')),null);
 ok('記事の中の言葉を選べる（試験の準備）',await sel('取扱量'),null);await p.waitForTimeout(400);
 const pk=await p.evaluate(()=>{const e=document.getElementById('glPick');return e?e.textContent:null;});
 ok('用語集に無い言葉を選ぶと［用語集に登録］のボタン',pk&&/「取扱量」を用語集に登録/.test(pk),pk);
 if(W<600){
  ok('スマホは選んだ文字の近くではなく画面の下の帯（OS のメニューと重ならない）',await p.evaluate(()=>{const e=document.getElementById('glPick');const r=e.getBoundingClientRect();return e.classList.contains('is-dock')&&r.bottom<=innerHeight&&r.bottom>innerHeight-80&&r.width>innerWidth-40;}),null);
  await p.evaluate(()=>{const b=document.querySelector('#inModal .in-drawer-body');b&&b.dispatchEvent(new Event('scroll'));window.dispatchEvent(new Event('scroll'));});
  ok('スマホの帯はスクロールしても消えない',await p.evaluate(()=>!!document.getElementById('glPick')),null);
 } else ok('PC は選んだ文字の近くに出す（帯にしない）',await p.evaluate(()=>!document.getElementById('glPick').classList.contains('is-dock')),null);
 if(OUT) await p.screenshot({path:OUT+'/glossary-pick'+(W<600?'-phone':'')+'.png'});
 await p.evaluate(()=>document.querySelector('#glPick [data-gl-pick="add"]').click());await p.waitForTimeout(150);
 ok('押すと登録の窓・用語が入りひと言に焦点・記事は開いたまま',await p.evaluate(()=>{const f=document.querySelector('#glAdd form');return !!f&&f.querySelector('[name="term"]').value==='取扱量'&&document.activeElement===f.querySelector('[name="short"]')&&!!document.getElementById('inModal')&&!document.getElementById('glPick');}),null);
 if(OUT) await p.screenshot({path:OUT+'/glossary-add'+(W<600?'-phone':'')+'.png'});
 await p.evaluate(()=>document.querySelector('#glAdd [type="submit"]').click());await p.waitForTimeout(150);
 ok('ひと言が空なら登録しない（案内が出る）',await p.evaluate(()=>!!document.getElementById('glAdd')&&!document.querySelector('#glAdd .gl-add-msg').hidden),null);
 await p.keyboard.press('Escape');await p.waitForTimeout(100);
 ok('Esc で窓だけ閉じる（記事は開いたまま）',await p.evaluate(()=>!document.getElementById('glAdd')&&!!document.getElementById('inModal')),null);
 await sel('取扱量');await p.waitForTimeout(400);
 await p.evaluate(()=>document.querySelector('#glPick [data-gl-pick="add"]').click());await p.waitForTimeout(150);
 await p.fill('#glAdd [name="short"]','運んだ荷物の量（試験の説明）');
 await p.evaluate(()=>document.querySelector('#glAdd [type="submit"]').click());await p.waitForTimeout(500);
 const w2=await p.evaluate(()=>window.__writes.slice(-1)[0]);
 ok('登録すると表に入る',w2&&w2[0]==='insert'&&w2[2].term==='取扱量'&&w2[2].short==='運んだ荷物の量（試験の説明）',w2);
 ok('登録した言葉が、開いている記事ですぐ押せる',await p.evaluate(()=>!document.getElementById('glAdd')&&!!document.querySelector('#inModal .gl-term[data-gl="取扱量"]')),null);
 await sel('通航');await p.waitForTimeout(400);
 ok('用語集にある言葉を選ぶと［説明を見る］',await sel('TEU').then(()=>p.waitForTimeout(400)).then(()=>p.evaluate(()=>/説明を見る/.test((document.getElementById('glPick')||{}).textContent||''))),null);
 await p.evaluate(()=>document.querySelector('#glPick [data-gl-pick="see"]').click());await p.waitForTimeout(150);
 ok('押すとその場で説明の吹き出し',await p.evaluate(()=>/20 フィート/.test((document.getElementById('glPop')||{}).textContent||'')),null);
 await p.keyboard.press('Escape');await p.waitForTimeout(100);
 await p.evaluate(()=>window.Glossary.openAdd('取扱量'));await p.waitForTimeout(100);
 await p.fill('#glAdd [name="short"]','もう一度');
 await p.evaluate(()=>document.querySelector('#glAdd [type="submit"]').click());await p.waitForTimeout(300);
 ok('同じ名前はもう一度登録しない（案内）',await p.evaluate(()=>/もう用語集にあります/.test(document.querySelector('#glAdd').textContent)&&!window.__writes.some(w=>w[2]&&w[2].short==='もう一度')),null);
 await p.evaluate(()=>{document.querySelector('#glAdd [name="term"]').value='新しい語';document.querySelector('#glAdd [name="short"]').value='途中まで';document.querySelector('#glAdd [data-gl-add="more"]').click();});await p.waitForTimeout(400);
 ok('［くわしく書く］で用語集のタブの追加の欄へ（入れた内容のまま）',await p.evaluate(()=>{const f=document.querySelector('#glRoot .gl-form');return document.getElementById('tab-glossary').classList.contains('active')&&!!f&&f.querySelector('[name="term"]').value==='新しい語'&&f.querySelector('[name="short"]').value==='途中まで';}),null);
 await p.evaluate(()=>document.querySelector('#glRoot [data-gl-act2="cancel"]').click());

 // 🤖 AI に下書きを作らせる・⭕／❌ のファクトチェック
 await p.evaluate(()=>window.Glossary.openAdd('架空の指数','架空の指数が先週から上がった（試験の文）'));await p.waitForTimeout(150);
 ok('登録の窓に［AI に下書きを作らせる］',await p.evaluate(()=>!!document.querySelector('#glAdd [data-gl-add="ai"]')),null);
 await p.evaluate(()=>document.querySelector('#glAdd [data-gl-add="ai"]').click());await p.waitForTimeout(400);
 const fb=await p.evaluate(()=>window.__fn.slice(-1)[0]);
 ok('AI に送るのは用語・その文・分類の候補・いまある用語の名前と別の書き方だけ',fb&&fb.action==='term'&&fb.term==='架空の指数'&&/先週から上がった/.test(fb.context)&&Array.isArray(fb.cats)&&Object.keys(fb).sort().join()==='action,cats,context,known,term'&&fb.known.length>=50&&fb.known.every(k=>Object.keys(k).sort().join()==='a,t')&&fb.known.some(k=>k.t==='THC'&&k.a.includes('ターミナル・ハンドリング・チャージ')),{keys:fb&&Object.keys(fb)});
 const fl=await p.evaluate(()=>{const f=document.querySelector('#glAdd form');return {s:f.short.value,b:f.body.value,r:f.reading.value,c:f.category.value,ai:f.ai.value,n:(f.querySelector('.gl-ai-note')||{}).textContent||''};});
 ok('下書きが欄に入り、「AI の下書き」の案内・自信がないときの注意・使った量が出る',fl.s==='AI が書いた架空の指数の説明'&&fl.b==='AI が書いたくわしい説明'&&fl.r==='かくうしすう'&&fl.c==='市況・指数'&&fl.ai==='claude-opus-5-5'&&/AI の下書きです/.test(fl.n)&&/自信がありません/.test(fl.n)&&/1,?234/.test(fl.n),fl);
 if(OUT) await p.screenshot({path:OUT+'/glossary-ai'+(W<600?'-phone':'')+'.png'});
 await p.evaluate(()=>document.querySelector('#glAdd [type="submit"]').click());await p.waitForTimeout(500);
 const w3=await p.evaluate(()=>window.__writes.slice(-1)[0]);
 ok('保存すると「AI が支援」の印つきで表に入る',w3&&w3[0]==='insert'&&w3[2].term==='架空の指数'&&w3[2].ai_draft===true&&w3[2].ai_model==='claude-opus-5-5',w3);
 ok('人だけで書いた用語には AI の印を送らない',await p.evaluate(()=>{const w=window.__writes.find(x=>x[2]&&x[2].term==='取扱量');return !!w&&!('ai_draft' in w[2]);}),null);
 await p.evaluate(()=>window.Glossary.openTerm('架空の指数'));await p.waitForTimeout(400);
 const card=()=>p.evaluate(()=>{const c=document.querySelector('#glRoot .gl-card.is-open');return c?{h:c.querySelector('.gl-card-h').textContent,fc:(c.querySelector('.gl-fc')||{}).textContent||'',ok:(c.querySelector('.gl-fc-b.is-ok')||{}).getAttribute&&c.querySelector('.gl-fc-b.is-ok').getAttribute('aria-pressed')}:null;});
 let cd=await card();
 ok('用語集に「AI 支援・確認待ち」の札と、AI が支援した旨の表示',cd&&/AI 支援/.test(cd.h)&&/確認待ち/.test(cd.h)&&/AI が作成を支援しました/.test(cd.fc),cd);
 ok('「🤖 AI 支援」の絞り込み（確認待ちの数つき）',await p.evaluate(()=>/AI 支援 1（確認待ち 1）/.test((document.querySelector('#glRoot [data-gl-cat="__ai"]')||{}).textContent||'')),null);
 await p.evaluate(()=>document.querySelector('#glRoot .gl-card.is-open .gl-fc-b.is-ok').click());await p.waitForTimeout(400);
 cd=await card();
 ok('⭕ を押すと付く（自分の 1 つ・数が出る）',await p.evaluate(()=>{const t=window.__T.glossary_checks;return t.length===1&&t[0].verdict==='ok';})&&cd.ok==='true'&&/⭕1 ❌0/.test(cd.h),cd);
 if(OUT) await p.screenshot({path:OUT+'/glossary-fc'+(W<600?'-phone':'')+'.png'});
 await p.evaluate(()=>document.querySelector('#glRoot .gl-card.is-open .gl-fc-b.is-ok').click());await p.waitForTimeout(400);
 ok('もう一度押すと取り消し',await p.evaluate(()=>window.__T.glossary_checks.length===0),null);
 await p.evaluate(()=>document.querySelector('#glRoot .gl-card.is-open .gl-fc-b.is-ng').click());await p.waitForTimeout(150);
 ok('❌ を押すと「どこが違うか」の欄',await p.evaluate(()=>!!document.querySelector('#glRoot .gl-fc-form textarea')),null);
 await p.fill('#glRoot .gl-fc-form textarea','数字が古い');
 await p.evaluate(()=>document.querySelector('#glRoot .gl-fc-form [type="submit"]').click());await p.waitForTimeout(400);
 cd=await card();
 ok('❌ とメモが付き、だれの指摘か出る',await p.evaluate(()=>{const t=window.__T.glossary_checks;return t.length===1&&t[0].verdict==='ng'&&t[0].note==='数字が古い';})&&/❌ me.*数字が古い/.test(cd.fc)&&/❌1/.test(cd.h),cd);
 await p.evaluate(()=>window.__T.glossary_checks.push({id:'c9',term_id:window.Glossary.get('架空の指数').id,user_email:'b@x.jp',verdict:'ok',note:'',updated_at:new Date().toISOString()}));
 await p.evaluate(()=>window.Glossary.load(true).then(()=>window.initGlossaryTab()));await p.waitForTimeout(100);
 ok('ほかの人の確認も数える（⭕1・❌1）',/⭕1 ❌1/.test((await card()).h),null);
 ok('記事の吹き出しにも AI 支援と ⭕／❌（間違いの指摘あり）',await p.evaluate(()=>{const b=document.createElement('button');b.className='gl-term';b.dataset.gl='架空の指数';document.body.appendChild(b);b.click();const t=(document.getElementById('glPop')||{}).textContent||'';window.Glossary.closePop();b.remove();return /AI が作成を支援/.test(t)&&/⭕ 1・❌ 1（間違いの指摘あり）/.test(t);}),null);
 await p.evaluate(()=>{const r=window.__T.glossary_terms.find(x=>x.term==='架空の指数');r.updated_at=new Date(Date.now()+60000).toISOString();});
 await p.evaluate(()=>window.Glossary.load(true).then(()=>window.initGlossaryTab()));await p.waitForTimeout(100);
 cd=await card();
 ok('説明を直したあとは、前の確認を「直す前」として数えない',/確認待ち/.test(cd.h)&&/説明を直す前の確認：⭕ 1・❌ 1/.test(cd.fc),cd);
 await p.evaluate(()=>document.querySelector('#glRoot .gl-card.is-open .gl-fc-b.is-ok').click());await p.waitForTimeout(400);
 ok('直す前に付けた自分の確認は、押すと付け直し（新しい確認になる）',await p.evaluate(()=>{const m=window.__T.glossary_checks.find(x=>x.user_email==='me@x.jp');return m.verdict==='ok'&&window.__T.glossary_checks.length===2;}),null);
 // 用語集の画面の追加の欄からも
 await p.evaluate(()=>{window.__fnReply={ok:false,error:'bad_action',message:'x'};document.querySelector('#glRoot [data-gl-act2="new"]').click();});await p.waitForTimeout(100);
 await p.fill('#glRoot .gl-form input[name="term"]','架空語2');
 await p.evaluate(()=>document.querySelector('#glRoot .gl-form [data-gl-act2="ai"]').click());await p.waitForTimeout(300);
 ok('用語集の画面の追加の欄にも AI ボタン・準備がまだのときは案内',await p.evaluate(()=>/準備中/.test((document.querySelector('#glRoot .gl-ai-note')||{}).textContent||'')),null);
 await p.evaluate(()=>{window.__fnReply=null;document.querySelector('#glRoot [data-gl-act2="cancel"]').click();});

 // 書けない人は「追加をお願いする」（💡 アイデアの下書き）
 await p.evaluate(()=>{window._myRole='viewer';window.__idea=0;window.fbOpenIdea=()=>{window.__idea++;};});
 await openInd();await openA('架空の航路');await p.waitForTimeout(300);
 await sel('通航');await p.waitForTimeout(400);
 ok('閲覧のみの人は［追加をお願いする］',await p.evaluate(()=>/「通航」の追加をお願いする/.test((document.getElementById('glPick')||{}).textContent||'')),null);
 await p.evaluate(()=>document.querySelector('#glPick [data-gl-pick="ask"]').click());await p.waitForTimeout(200);
 ok('押すと 💡 アイデアの入力を開く（登録の窓は出ない）',await p.evaluate(()=>window.__idea===1&&!document.getElementById('glAdd')),null);
 await p.evaluate(()=>{window._myRole='member';});
 await p.keyboard.press('Escape');await p.waitForTimeout(200);

 // 🔁 表記ゆれ・同じ意味の用語の確認
 const dup=()=>p.evaluate(()=>{const d=document.querySelector('#glAdd .gl-dup');return d?{t:d.textContent,alias:!!d.querySelector('[data-gl-dup="alias"]'),sep:!!d.querySelector('[data-gl-dup="sep"]'),open:!!d.querySelector('[data-gl-dup="open"]')}:null;});
 await p.evaluate(()=>window.Glossary.openAdd('ＢＬ'));await p.waitForTimeout(150);
 let dd=await dup();
 if(OUT) await p.screenshot({path:OUT+'/glossary-dup'+(W<600?'-phone':'')+'.png'});
 ok('記号・全角半角だけ違う言葉（ＢＬ と B/L）は、開いたときに「同じ意味のようです」',dd&&/『B\/L』と同じ意味/.test(dd.t)&&dd.alias&&dd.sep,dd);
 await p.fill('#glAdd [name="short"]','重ねて登録');
 const nw=await p.evaluate(()=>window.__writes.length);
 await p.evaluate(()=>document.querySelector('#glAdd [type="submit"]').click());await p.waitForTimeout(300);
 ok('選ばずに［登録する］を押しても登録しない',await p.evaluate(n=>window.__writes.length===n&&!!document.getElementById('glAdd'),nw),null);
 await p.evaluate(()=>document.querySelector('#glAdd [data-gl-dup="alias"]').click());await p.waitForTimeout(500);
 const wb=await p.evaluate(()=>window.__writes.slice(-1)[0]);
 ok('［B/L の別の書き方に足す］＝標準の用語をチームの説明として写し、別の書き方に足す（新しい用語は作らない）',wb&&wb[0]==='insert'&&wb[2].term==='B/L'&&wb[2].aliases.includes('船荷証券')&&wb[2].aliases.includes('ＢＬ')&&/船会社が荷物/.test(wb[2].short)&&!(await p.evaluate(()=>!!document.getElementById('glAdd'))),wb);
 ok('足した言葉は、もう B/L の別の書き方',await p.evaluate(()=>{const t=window.Glossary.get('B/L');return t.src==='team'&&t.aliases.includes('ＢＬ')&&!window.Glossary.get('ＢＬ');}),null);
 await p.evaluate(()=>window.Glossary.openAdd('ターミナルハンドリングチャージ'));await p.waitForTimeout(150);dd=await dup();
 ok('もう別の書き方にある言葉は「見る」だけ（足すボタンは出ない）',dd&&/別の書き方として登録されています/.test(dd.t)&&!dd.alias&&dd.open,dd);
 await p.evaluate(()=>document.querySelector('#glAdd [data-gl-dup="sep"]').click());await p.waitForTimeout(100);
 ok('［別の用語として登録する］で確認が消え、そのまま登録できる',await p.evaluate(async()=>{const f=document.querySelector('#glAdd form');f.short.value='別の意味の説明';const n=window.__writes.length;f.querySelector('[type="submit"]').click();await new Promise(r=>setTimeout(r,400));return !document.querySelector('.gl-dup')&&window.__writes.length===n+1&&window.__writes.slice(-1)[0][2].term==='ターミナルハンドリングチャージ';}),null);
 await p.evaluate(()=>window.Glossary.openAdd('Terminal-Handling  Charge'));await p.waitForTimeout(150);dd=await dup();
 ok('読み・正式名と同じ言葉も見つける',dd&&/『THC』と同じ意味/.test(dd.t)&&/読み・正式名/.test(dd.t),dd);
 await p.keyboard.press('Escape');await p.waitForTimeout(100);
 await p.evaluate(()=>window.Glossary.openAdd('スエズウンガ'));await p.waitForTimeout(150);
 await p.evaluate(()=>document.querySelector('#glAdd [data-gl-dup="alias"]').click());await p.waitForTimeout(500);
 const wc=await p.evaluate(()=>window.__writes.slice(-1)[0]);
 ok('チームの用語には、その行の別の書き方を書き足す（カタカナ⇔ひらがなの読みでも見つける）',wc&&wc[0]==='update'&&JSON.stringify(wc[2])===JSON.stringify({aliases:['スエズウンガ']}),wc);
 await p.evaluate(()=>{window.__fnReply={ok:true,draft:{reading:'',short:'架空の荷役の料金',body:'',category:'運賃・料金',confidence:'mid',note:'',same_as:'THC',same_reason:'ターミナルでの荷役料金の言い換え'},usage:null};window.Glossary.openAdd('架空ターミナル料','架空ターミナル料が上がる（試験の文）');});await p.waitForTimeout(150);
 ok('規則で見つからない言葉は、開いたときは何も出ない',!(await dup()),null);
 await p.evaluate(()=>document.querySelector('#glAdd [data-gl-add="ai"]').click());await p.waitForTimeout(400);dd=await dup();
 ok('AI が同じ意味の用語を答えたら、理由つきで確かめてもらう',dd&&/『THC』と同じ意味/.test(dd.t)&&/AI の判断/.test(dd.t)&&/言い換え/.test(dd.t)&&dd.alias,dd);
 ok('AI の判断のときも、選ばずには登録しない',await p.evaluate(async()=>{const n=window.__writes.length;document.querySelector('#glAdd [type="submit"]').click();await new Promise(r=>setTimeout(r,300));return window.__writes.length===n;}),null);
 await p.evaluate(()=>{window.__fnReply=null;});
 await p.keyboard.press('Escape');await p.waitForTimeout(100);
 await p.evaluate(()=>window.initGlossaryTab());await p.waitForTimeout(300);
 await p.evaluate(()=>{document.querySelector('#glRoot [data-gl-act2="new"]').click();const i=document.querySelector('#glRoot .gl-form [name="term"]');i.value='baf';i.dispatchEvent(new Event('input',{bubbles:true}));});await p.waitForTimeout(150);
 ok('用語集の画面の［＋ 用語を追加］でも、打つと確かめる',await p.evaluate(()=>/もう用語集にあります/.test((document.querySelector('#glRoot .gl-form .gl-dup')||{}).textContent||'')),null);
 await p.evaluate(()=>{const i=document.querySelector('#glRoot .gl-form [name="term"]');i.value='T.H.C';i.dispatchEvent(new Event('input',{bubbles:true}));});await p.waitForTimeout(100);
 ok('打ち直すと出し直す（T.H.C → THC と同じ）',await p.evaluate(()=>/『THC』と同じ意味/.test((document.querySelector('#glRoot .gl-form .gl-dup')||{}).textContent||'')),null);
 await p.evaluate(()=>document.querySelector('#glRoot [data-gl-act2="cancel"]').click());

 // 閲覧のみ
 await p.evaluate(()=>{window._myRole='viewer';window.initGlossaryTab();});await p.waitForTimeout(150);
 ok('閲覧のみの人には追加・直すが出ない',await p.evaluate(()=>!document.querySelector('#glRoot [data-gl-act2="new"]')&&/閲覧のみ/.test(document.getElementById('glRoot').textContent)),null);
 await p.evaluate(()=>{window._myRole='member';});

 // 表が無い（SQL 未実行）・未ログイン

 await setup({noAiCol:true});await p.evaluate(()=>window.Glossary.load(true));
 await p.evaluate(()=>window.initGlossaryTab());await p.waitForTimeout(200);
 ok('AI の列がまだ無いとき（glossary-ai.sql 未実行）：用語は読めて AI ボタンは出ない',await p.evaluate(()=>window.Glossary.state()==='ok'&&window.Glossary.get('スエズ運河').src==='team'&&(document.querySelector('#glRoot [data-gl-act2="new"]').click(),!document.querySelector('#glRoot [data-gl-act2="ai"]'))),null);
 await setup({noChecks:true});await p.evaluate(()=>{window.__T.glossary_terms[0].ai_draft=true;});await p.evaluate(()=>window.Glossary.load(true));
 await p.evaluate(()=>window.Glossary.openTerm('スエズ運河'));await p.waitForTimeout(300);
 ok('確認の表が無いときは ⭕／❌ の代わりに案内',await p.evaluate(()=>{const c=document.querySelector('#glRoot .gl-card.is-open .gl-fc');return !!c&&/glossary-ai\.sql/.test(c.textContent)&&!c.querySelector('.gl-fc-b');}),null);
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
