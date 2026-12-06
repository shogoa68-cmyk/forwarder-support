// 📰 業界ニュース分析：「💬 質問する」のトークン表示と「📚 チームの質問」（js/industry-news.js・保存先 docs/sql/news-questions.sql）。
// 偽の Supabase と偽の news-ask（fetch を差し替え）で、答えのトークン・料金の目安、チームの質問の一覧・合計・開く・探す・古い答え・削除・似た質問の案内・表が無いときを確かめる。記事・質問は架空。
//   node scripts/design-tests/news-questions-test.js（既定 Industry）／THEME=classic／W=390
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const OUT=process.env.OUT||require('os').tmpdir()+'/design-tests-out';fs.mkdirSync(OUT,{recursive:true});
let fail=0,pass=0;const ok=(n,c,x)=>{if(!c)fail++;else pass++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const W=+process.env.W||1400;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:W,height:900},locale:'ja-JP'});
 if(process.env.THEME==='classic') await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:false,doc:false}))}catch(e){}});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>{errs.push('dialog:'+d.message());d.dismiss();});p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 const setup=o=>p.evaluate(o=>{
  const ymd=d=>{const x=new Date(Date.now()-d*86400000);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const A=[{id:id(1),pub_date:ymd(0),edition:'',section:'',title:'東南アジア航路の新サービス',summary:'1\n2\n3',points:[],sales_angle:'',importance:3,topics:['航路・サービス'],companies:['○○海運'],ports:['ハイフォン'],routes:['日本―ベトナム'],regions:['東南アジア'],url:'',drive_url:''}];
  const qid=n=>'00000000-0000-4000-8000-0000000000'+n;
  window.__Q=[
   {id:qid('a1'),question:'東南アジア航路の最近の動きは？',asked_by:'b@x.jp',model:'claude-opus-5-5',input_tokens:12000,output_tokens:900,cache_read:0,cache_write:0,cost_usd:0.066,created_at:new Date(Date.now()-3600e3).toISOString(),sources:[id(1)]},
   {id:qid('a2'),question:'港の混雑で注意することは？',asked_by:'me@x.jp',model:'claude-opus-5-5',input_tokens:8000,output_tokens:500,cache_read:0,cache_write:0,cost_usd:0.042,created_at:new Date(Date.now()-2*86400e3).toISOString(),sources:[]},
   {id:qid('a3'),question:'昔の運賃の話',asked_by:'b@x.jp',model:'claude-opus-5-5',input_tokens:100,output_tokens:10,cache_read:0,cache_write:0,cost_usd:0.0006,created_at:new Date(Date.now()-120*86400e3).toISOString(),sources:[]},
  ];
  window.__ANS={[qid('a1')]:{answer:'釜山経由の新サービスが始まりました。',followups:['ほかの航路は？']},[qid('a2')]:{answer:'混雑の答え',followups:[]},[qid('a3')]:{answer:'昔の答え',followups:[]}};
  window.__ops=[];
  const T={news_articles:A,news_digests:[]};
  const q=tb=>{const st={tb,op:'select',eq:[],single:false};const api={select(){return api},gte(){return api},order(){return api},limit(){return api},in(){return api},maybeSingle(){st.single=true;return api},
   eq(k,v){st.eq.push([k,v]);return api},delete(){st.op='delete';return api},insert(){st.op='insert';return api},
   then(res){
    if(st.tb==='news_questions'){
     window.__ops.push({op:st.op,eq:st.eq,single:st.single});
     if(o.noQ){res({data:null,error:{message:'relation "news_questions" does not exist'}});return;}
     if(st.op==='delete'){const i=st.eq.find(e=>e[0]==='id')[1];const before=window.__Q.length;window.__Q=window.__Q.filter(r=>r.id!==i);res({data:before>window.__Q.length?[{id:i}]:[],error:null});return;}
     if(st.single){const i=st.eq.find(e=>e[0]==='id')[1];res({data:window.__ANS[i]||null,error:null});return;}
     res({data:window.__Q.slice(),error:null});return;
    }
    if(st.tb==='news_reactions'){res({data:[],error:null});return;}
    res({data:(T[st.tb]||[]).slice(),error:null});}};return api;};
  const rpc=async(fn)=>{if(fn==='news_question_usage')return o.noQ?{data:null,error:{code:'PGRST202',message:'not find'}}:{data:{ok:true,month:{n:2,in:20000,out:1400,usd:0.108},all:{n:3,in:20100,out:1410,usd:0.1086}},error:null};return {data:{ok:true,counts:[],talked:[]},error:null};};
  window.cloudGetClient=()=>({from:q,rpc,auth:{getSession:async()=>({data:{session:{access_token:'tok'}}})}});
  window.cloudCurrentUser=()=>({email:'me@x.jp'});
  window.cloudNameFor=e=>({'b@x.jp':'田中','me@x.jp':'自分'})[e]||'';
  window._fxRates={USD:150};
  window.quoteShowToast=(m)=>{window.__toast=m;};
  window.uiConfirm=async()=>true;
  window.__sent=[];
  window.fetch=async(url,init)=>{const body=JSON.parse(init.body);window.__sent.push(body);
   const J=(o2)=>({ok:true,status:200,json:async()=>o2});
   if(body.action==='status')return J({ok:true,ready:true});
   return J({ok:true,answer:'記事によると新サービスがあります。',sources:[A[0].id],followups:[],usage:{model:'claude-opus-5-5',input:11000,output:800,cacheRead:1000,cacheWrite:0,total:12800,usd:0.0602},saved:true,qid:'x'});};
  if(window.industryNews){const s=window.industryNews.state;s.loadedAt=0;s.rows=[];s.state='';s.view='today';s.status=null;s.usdJpy=0;s.ask.history=[];s.ask.tab='chat';s.ask.hint=null;s.team.loadedAt=0;s.team.state='';s.team.rows=[];s.team.open='';s.team.q='';s.team.answers=new Map();}
 },o||{});
 const open=async()=>{await p.evaluate(()=>{window.switchCategory&&window.switchCategory('industry');});await p.evaluate(()=>window.industryNewsReload());await p.waitForTimeout(150);await p.evaluate(()=>window.industryNews.setView('ask'));await p.waitForTimeout(250);};
 await setup({});await open();
 ok('質問するの中に「✏️ 新しく聞く｜📚 チームの質問 3」',await p.evaluate(()=>[...document.querySelectorAll('.in-asktabs [data-in=asktab]')].map(b=>b.textContent).join('|')==='✏️ 新しく聞く|📚 チームの質問 3'),await p.evaluate(()=>[...document.querySelectorAll('.in-asktabs [data-in=asktab]')].map(b=>b.textContent)));
 // 似た質問の案内
 await p.fill('#inAskQ','東南アジア航路の最近の動き');await p.waitForTimeout(450);
 ok('打っている間に似た質問を案内',await p.evaluate(()=>/似た質問/.test((document.getElementById('inQHint')||{}).textContent||'')&&document.querySelectorAll('#inQHint [data-in=tq]').length===1),await p.evaluate(()=>(document.getElementById('inQHintBox')||{}).innerHTML));
 ok('案内を出しても入力中の文は消えない',await p.evaluate(()=>document.getElementById('inAskQ').value==='東南アジア航路の最近の動き'),null);
 // 送る
 await p.fill('#inAskQ','ハイフォンの新サービスは？');await p.keyboard.press('Enter');await p.waitForTimeout(400);
 const u=await p.evaluate(()=>{const m=[...document.querySelectorAll('.in-msg')].pop();return {usage:(m.querySelector('.in-usage')||{}).textContent||'',saved:(m.querySelector('.in-saved')||{}).textContent||''};});
 ok('答えの下にトークンと料金の目安（円つき）',/12,800 トークン（読む 12,000・書く 800）/.test(u.usage)&&/\$0\.060/.test(u.usage)&&/約 ¥9/.test(u.usage),u);
 ok('「チームの質問に残しました」',/残しました/.test(u.saved),u);
 ok('送ったのは質問と記事の id だけ',await p.evaluate(()=>{const s=window.__sent.find(x=>x.action==='ask');return !!s&&JSON.stringify(Object.keys(s).sort())==='["action","history","ids","question"]';}),null);
 ok('右の欄は最近の 3 件と「すべて 3 ›」だけ（件数・費用は出さない）',await p.evaluate(()=>{const t=document.querySelector('.in-tside');return !!t&&/すべて 3 ›/.test(t.textContent)&&!/今月/.test(t.textContent)&&t.querySelectorAll('[data-in=tq]').length===3;}),null);
 // チームの質問
 await p.evaluate(()=>document.querySelector('[data-in=asktab][data-v=team]').click());await p.waitForTimeout(200);
 const tv=await p.evaluate(()=>({sum:(document.querySelector('.in-tsum')||{}).textContent||'',items:[...document.querySelectorAll('.in-tq-head')].map(h=>h.textContent),noAnswer:!window.__ops.some(o=>o.single)}));
 ok('一覧の下に今月の件数と料金（費用は開いた中に）',/今月 2 件 ・ 約 \$0\.108（約 ¥16）/.test(tv.sum),tv.sum);
 ok('1 件＝1 行：質問・根拠の本数・聞いた人・日時（費用とトークンは開いた中だけ）',tv.items.length===3&&/田中/.test(tv.items[0])&&/自分 ·/.test(tv.items[1])&&/根拠 1 本/.test(tv.items[0])&&!/¥|\$|🔢/.test(tv.items.join('')),tv.items);
 ok('一覧の 1 行は横並びで間延びしない（高さ 100px 未満・質問と聞いた人が同じ段）',await p.evaluate(()=>{const h=document.querySelector('.in-tq-head');const q=h.querySelector('.in-tq-q').getBoundingClientRect(),m=h.querySelector('.in-tq-meta').getBoundingClientRect();return getComputedStyle(h).flexDirection==='row'&&h.getBoundingClientRect().height<100&&(innerWidth<=600||(m.left>q.left&&Math.abs((m.top+m.bottom)/2-(h.getBoundingClientRect().top+h.getBoundingClientRect().bottom)/2)<20));}),await p.evaluate(()=>document.querySelector('.in-tq-head').getBoundingClientRect().height));
 ok('90 日より前の答えに「古い答え」',/古い答え/.test(tv.items[2])&&!/古い答え/.test(tv.items[0]),tv.items);
 ok('一覧では答えの本文を読まない（通信量のため）',tv.noAnswer,null);
 await p.evaluate(()=>document.querySelector('.in-tq-head').click());await p.waitForTimeout(200);
 ok('押すと一覧の代わりに答え・根拠の記事・トークンの箱が開く',await p.evaluate(()=>{const o=document.querySelector('.in-tqopen');return !!o&&!document.querySelector('.in-tqs')&&/釜山経由/.test(o.textContent)&&/根拠にした記事 1 本/.test(o.textContent)&&/東南アジア航路の新サービス/.test(o.textContent)&&/🔢/.test((o.querySelector('.in-tqo-foot')||{}).textContent||'')&&/に聞いた質問/.test(o.textContent)&&!!o.querySelector('[data-in=reask]')&&!!o.querySelector('[data-in=tqback]');}),null);
 ok('他の人の質問には削除が出ない',await p.evaluate(()=>!document.querySelector('.in-tqopen [data-in=tqdel]')),null);
 await p.screenshot({path:OUT+'/news-questions-'+(process.env.THEME||'industry')+'-'+W+'.png'});
 await p.evaluate(()=>document.querySelector('[data-in=tqback]').click());await p.waitForTimeout(150);
 ok('「‹ チームの質問にもどる」で一覧へ',await p.evaluate(()=>!!document.querySelector('.in-tqs')&&!document.querySelector('.in-tqopen')),null);
 // 探す
 await p.fill('[data-in=tqq]','港');await p.waitForTimeout(150);
 ok('質問の言葉で探せる',await p.evaluate(()=>document.querySelectorAll('.in-tq').length===1&&/港の混雑/.test(document.querySelector('.in-tq').textContent)),null);
 await p.fill('[data-in=tqq]','田中');await p.waitForTimeout(150);
 ok('聞いた人の名前でも探せる',await p.evaluate(()=>document.querySelectorAll('.in-tq').length===2),null);
 await p.fill('[data-in=tqq]','');await p.waitForTimeout(150);
 // 自分の質問を開いて削除
 await p.evaluate(()=>[...document.querySelectorAll('.in-tq-head')].find(h=>/港の混雑/.test(h.textContent)).click());await p.waitForTimeout(200);
 ok('自分の質問には削除が出る',await p.evaluate(()=>!!document.querySelector('.in-tqopen [data-in=tqdel]')),null);
 await p.evaluate(()=>document.querySelector('.in-tqopen [data-in=tqdel]').click());await p.waitForTimeout(250);
 ok('削除すると一覧から消える',await p.evaluate(()=>![...document.querySelectorAll('.in-tq-head')].some(h=>/港の混雑/.test(h.textContent))&&window.__ops.some(o=>o.op==='delete')),null);
 // 古い答えを聞き直す
 await p.evaluate(()=>[...document.querySelectorAll('.in-tq-head')].find(h=>/昔の運賃/.test(h.textContent)).click());await p.waitForTimeout(200);
 ok('古い答えには「古い答え」の札と「いまの記事で聞き直す」',await p.evaluate(()=>{const o=document.querySelector('.in-tqo-old');return !!o&&/古い答え/.test(o.textContent)&&/90 日より前/.test(o.textContent)&&!!o.querySelector('[data-in=reask]');}),null);
 await p.evaluate(()=>document.querySelector('.in-tqo-old [data-in=reask]').click());await p.waitForTimeout(150);
 ok('聞き直すと質問の欄に文が入る',await p.evaluate(()=>window.industryNews.state.ask.tab==='chat'&&document.getElementById('inAskQ').value==='昔の運賃の話'),null);
 // 同じ質問：30 日以内ならチームの答えへ案内・それより前は新しく聞く
 await p.evaluate(()=>{window.__sent=[];window.industryNews.state.ask.history=[];});
 await p.focus('#inAskQ');await p.keyboard.press('Enter');await p.waitForTimeout(400);
 ok('久しぶり（30 日より前）の同じ質問は AI に新しく聞く',await p.evaluate(()=>window.industryNews.state.ask.history.length===2&&!window.industryNews.state.ask.history[1].dup&&!document.querySelector('.in-dup')),null);
 await p.evaluate(()=>{window.__sent=[];window.industryNews.state.ask.history=[];window.industryNews.setView('ask');});await p.waitForTimeout(150);
 await p.fill('#inAskQ','東南アジア航路の最近の動きは？');await p.keyboard.press('Enter');await p.waitForTimeout(400);
 const dp=await p.evaluate(()=>({sent:window.__sent.filter(x=>x.action==='ask').length,t:(document.querySelector('.in-dup')||{}).textContent||''}));
 ok('最近の同じ質問は AI に聞かずチームの答えを出す',dp.sent===0&&/同じ質問/.test(dp.t)&&/田中/.test(dp.t)&&/釜山経由/.test(dp.t),dp);
 ok('「チームの質問で開く」「それでも新しく聞く」',await p.evaluate(()=>!!document.querySelector('.in-dup [data-in=tq]')&&!!document.querySelector('.in-dup [data-in=asknew]')),null);
 await p.evaluate(()=>document.querySelector('.in-dup [data-in=asknew]').click());await p.waitForTimeout(400);
 ok('「それでも新しく聞く」で AI に聞く',await p.evaluate(()=>window.__sent.some(x=>x.action==='ask'&&x.question==='東南アジア航路の最近の動きは？')&&!document.querySelector('.in-dup')),null);
 ok('会話の続きの質問は案内しない',await p.evaluate(()=>{window.__sent=[];return true;})&&await (async()=>{await p.fill('#inAskQ','港の混雑で注意することは？');await p.keyboard.press('Enter');await p.waitForTimeout(400);return p.evaluate(()=>window.__sent.some(x=>x.action==='ask')&&!document.querySelector('.in-dup'));})(),null);
 // 表が無い
 await setup({noQ:true});await open();
 await p.evaluate(()=>document.querySelector('[data-in=asktab][data-v=team]').click());await p.waitForTimeout(200);
 ok('表が無いときは準備の案内（news-questions.sql）',await p.evaluate(()=>/準備ができると/.test(document.querySelector('.in-body').textContent)&&!/\.sql/.test(document.querySelector('.in-body').textContent)),null);
 ok('JS エラーなし',!errs.length,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');await b.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
