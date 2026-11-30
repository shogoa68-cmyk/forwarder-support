// 📰 業界ニュース分析：記事へのフィードバック（👍👀💼👎）と「❤️ チームの関心」（js/industry-news.js）。
// 偽の Supabase（rpc・insert・delete・update つき）で、押す／外す・人数・メモ・集計・並び順・表が無いとき・失敗したときを確かめる。記事は架空。
//   node scripts/design-tests/news-reactions-test.js（既定 Industry）／THEME=classic／W=390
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
  const A=[];let n=0;
  const add=(d,o)=>A.push(Object.assign({id:id(++n),pub_date:ymd(d),edition:'',section:'',title:'記事'+n,summary:'1\n2\n3',points:[],sales_angle:'',importance:2,topics:['人事・その他'],companies:[],ports:[],routes:[],regions:[],url:'',drive_url:''},o));
  add(0,{title:'航路の記事A',topics:['航路・サービス'],companies:['○○海運'],ports:['釜山'],routes:['日本―ベトナム']});
  add(0,{title:'人事の記事',topics:['人事・その他']});
  add(0,{title:'運賃の記事',topics:['運賃・市況'],ports:['上海']});
  add(2,{title:'航路の記事B',topics:['航路・サービス'],companies:['○○海運']});
  add(120,{title:'昔の記事',topics:['運賃・市況']});
  // 他の人の反応（集計）：航路A に 👍2・💼1、人事に 👎3、昔の記事に 👍5
  const counts=[{a:id(1),k:'useful',n:2},{a:id(1),k:'talked',n:1},{a:id(2),k:'skip',n:3},{a:id(5),k:'useful',n:5},{a:id(3),k:'watch',n:1}];
  const talked=[{a:id(1),note:'△△商事に釜山経由の案内',at:new Date().toISOString()}];
  window.__rx=[];window.__mine=(o.mine||[]).slice();
  const T={news_articles:A,news_digests:[]};
  const q=tb=>{const st={tb,op:'select',eq:[],gte:null,row:null};const api={select(){return api},gte(k,v){st.gte=[k,v];return api},order(){return api},limit(){return api},in(){return api},
   eq(k,v){st.eq.push([k,v]);return api},insert(r){st.op='insert';st.row=r;return api},delete(){st.op='delete';return api},update(r){st.op='update';st.row=r;return api},
   then(res){
    if(st.tb==='news_reactions'){
     if(o.noRx){res({data:null,error:{message:'relation "news_reactions" does not exist'}});return;}
     window.__rx.push({op:st.op,row:st.row,eq:st.eq});
     if(o.failWrite&&st.op!=='select'){res({data:null,error:{message:'permission denied'}});return;}
     const m=r=>st.eq.every(([k,v])=>r[k]===v);
     if(st.op==='select'){res({data:window.__mine.slice(),error:null});return;}
     if(st.op==='insert'){window.__mine.push({article_id:st.row.article_id,kind:st.row.kind,note:null});res({data:null,error:null});return;}
     if(st.op==='delete'){window.__mine=window.__mine.filter(r=>!m(r));res({data:null,error:null});return;}
     if(st.op==='update'){window.__mine.filter(m).forEach(r=>Object.assign(r,st.row));res({data:null,error:null});return;}
    }
    let d=(T[st.tb]||[]).slice();if(st.gte)d=d.filter(r=>r[st.gte[0]]>=st.gte[1]);res({data:d,error:null});}};return api;};
  const rpc=async(fn,args)=>{window.__rpc=args;if(o.noRx)return {data:null,error:{message:'Could not find the function public.news_reaction_summary',code:'PGRST202'}};return {data:{ok:true,counts,talked},error:null};};
  window.cloudGetClient=()=>({from:q,rpc,auth:{getSession:async()=>({data:{session:{access_token:'tok'}}})}});
  window.cloudCurrentUser=()=>({email:'me@x.jp'});
  window.quoteShowToast=(m)=>{window.__toast=m;};
  try{localStorage.removeItem('inTodaySort_v1');}catch(e){}
  if(window.industryNews){const s=window.industryNews.state;s.loadedAt=0;s.rows=[];s.state='';s.view='today';s.date='';s.facet=null;s.todaySort='topic';s.rx.state='';s.rx.noteFor='';}
 },o||{});
 const open=async()=>{await p.evaluate(()=>{window.switchCategory&&window.switchCategory('industry');});await p.evaluate(()=>window.industryNewsReload());await p.waitForTimeout(250);};
 await setup({mine:[{article_id:'00000000-0000-4000-8000-000000000003',kind:'watch',note:null}]});await open();
 const card=t=>`[...document.querySelectorAll('.in-card')].find(c=>c.querySelector('.in-title-btn').textContent===${JSON.stringify(t)})`;
 const info=t=>p.evaluate(s=>{const c=eval(s);if(!c)return null;return [...c.querySelectorAll('.in-rx-btn')].map(b=>b.dataset.k+':'+(b.classList.contains('is-on')?'on':'off')+':'+((b.querySelector('.in-rx-n')||{}).textContent||'0'));},card(t));
 ok('記事のカードに 4 つのボタン（人数つき）',JSON.stringify(await info('航路の記事A'))===JSON.stringify(['useful:off:2','watch:off:0','talked:off:1','skip:off:0']),await info('航路の記事A'));
 ok('自分が押したものは押された見た目（aria-pressed）',(await info('運賃の記事'))[1]==='watch:on:1'&&await p.evaluate(s=>eval(s).querySelector('[data-k=watch]').getAttribute('aria-pressed')==='true',card('運賃の記事')),await info('運賃の記事'));
 ok('集計は 180 日分を頼む',await p.evaluate(()=>/^\d{4}-\d{2}-\d{2}$/.test(window.__rpc.p_since)),null);
 // 押す
 await p.evaluate(s=>eval(s).querySelector('[data-k=useful]').click(),card('航路の記事A'));await p.waitForTimeout(100);
 ok('👍 を押すと人数が増えて押された見た目',(await info('航路の記事A'))[0]==='useful:on:3',await info('航路の記事A'));
 ok('保存（insert）は記事と種類だけ',await p.evaluate(()=>{const x=window.__rx.filter(r=>r.op==='insert').pop();return !!x&&x.row.kind==='useful'&&x.row.article_id.endsWith('001');}),null);
 await p.evaluate(s=>eval(s).querySelector('[data-k=useful]').click(),card('航路の記事A'));await p.waitForTimeout(100);
 ok('もう一度押すと外れて人数が戻る（delete）',(await info('航路の記事A'))[0]==='useful:off:2'&&await p.evaluate(()=>window.__rx.some(r=>r.op==='delete')),await info('航路の記事A'));
 // 💼 とメモ
 await p.evaluate(s=>eval(s).querySelector('[data-k=talked]').click(),card('人事の記事'));await p.waitForTimeout(100);
 ok('💼 を押すとメモの欄が開き、焦点が入る',await p.evaluate(()=>!!document.querySelector('.in-rx-note')&&document.activeElement.classList.contains('in-rx-noteq')),null);
 await p.fill('.in-rx-noteq','□□工業に話した');await p.keyboard.press('Enter');await p.waitForTimeout(120);
 ok('メモを保存すると、カードにメモが出る（update は note だけ）',await p.evaluate(s=>/□□工業/.test((eval(s).querySelector('.in-rx-memo')||{}).textContent||'')&&window.__rx.some(r=>r.op==='update'&&JSON.stringify(Object.keys(r.row))==='["note"]'),card('人事の記事')),null);
 // 詳細の窓
 await p.evaluate(s=>eval(s).querySelector('.in-title-btn').click(),card('航路の記事A'));await p.waitForTimeout(100);
 ok('詳細の窓にもボタン',await p.evaluate(()=>document.querySelectorAll('#inModal .in-rx-btn').length===4),null);
 await p.evaluate(()=>document.querySelector('#inModal [data-k=watch]').click());await p.waitForTimeout(100);
 ok('窓の中で押すと、窓とカードの両方が変わる',await p.evaluate(s=>document.querySelector('#inModal [data-k=watch]').classList.contains('is-on')&&eval(s).querySelector('[data-k=watch]').classList.contains('is-on'),card('航路の記事A')),null);
 await p.keyboard.press('Escape');await p.waitForTimeout(80);
 await p.screenshot({path:OUT+'/news-reactions-today-'+(process.env.THEME||'industry')+'-'+W+'.png'});
 // 並び順
 await p.selectOption('[data-in="todaysort"]','interest');await p.waitForTimeout(100);
 const order=await p.evaluate(()=>[...document.querySelectorAll('.in-h2')].map(h=>h.textContent.replace(/\s*\d+$/,'')));
 ok('「チームの関心が高い順」でテーマの並びが変わる（航路が先）',/航路/.test(order[0]),order);
 ok('並び順はこの端末に覚える',await p.evaluate(()=>localStorage.getItem('inTodaySort_v1')==='interest'),null);
 // チームの関心
 await p.evaluate(()=>window.industryNews.setView('interest'));await p.waitForTimeout(100);
 const iv=await p.evaluate(()=>({tiles:[...document.querySelectorAll('.in-tile')].map(t=>t.textContent),rows:[...document.querySelectorAll('.in-itable tbody th')].map(t=>t.textContent),skip:[...document.querySelectorAll('.in-itable .in-skipn')].map(t=>t.textContent),segs:document.querySelectorAll('.in-itable .in-seg').length,talk:[...document.querySelectorAll('.in-talked li')].map(l=>l.textContent),rank:(document.querySelector('.in-rank')||{}).textContent||'',names:/me@x\.jp/.test(document.getElementById('inRoot').innerHTML)}));
 ok('タイル：反応があった記事の本数（30 日・昔の記事は除く）',/^3\s*\/ 4 本/.test(iv.tiles[0]),iv.tiles);
 ok('テーマごとの関心：関心の多い航路が一番上・👎 は別の列に人数',/航路/.test(iv.rows[0])&&iv.skip.some(t=>/👎 3/.test(t)),iv);
 ok('棒は種類ごとの区切り（凡例つき）',iv.segs>=3&&await p.evaluate(()=>!!document.querySelector('.in-legend')),iv.segs);
 ok('関心の高い会社に ○○海運',/○○海運/.test(iv.rank),iv.rank);
 ok('お客様に話した記録：他の人のメモと自分のメモ（名前は出さない）',iv.talk.some(t=>/△△商事/.test(t))&&iv.talk.some(t=>/□□工業/.test(t))&&!iv.names,iv.talk);
 await p.selectOption('[data-in="ipr"]','180');await p.waitForTimeout(80);
 ok('期間を 180 日にすると昔の記事も数える',await p.evaluate(()=>/^4\s*\/ 5 本/.test(document.querySelector('.in-tile').textContent)),null);
 await p.screenshot({path:OUT+'/news-reactions-'+(process.env.THEME||'industry')+'-'+W+'.png',fullPage:false});
 await p.evaluate(()=>document.querySelector('.in-itable .in-link').click());await p.waitForTimeout(80);
 ok('テーマを押すと、そのテーマの記事を探す',await p.evaluate(()=>window.industryNews.state.view==='search'&&!!window.industryNews.state.facet),null);
 // 💼 を外すと自分のメモは記録から消える
 await p.evaluate(()=>{window.industryNews.state.facet=null;window.industryNews.setView('today');});await p.waitForTimeout(80);
 await p.evaluate(s=>eval(s).querySelector('[data-k=talked]').click(),card('人事の記事'));await p.waitForTimeout(100);
 await p.evaluate(()=>window.industryNews.setView('interest'));await p.waitForTimeout(80);
 ok('💼 を外すと自分のメモは記録から消える',await p.evaluate(()=>![...document.querySelectorAll('.in-talked li')].some(l=>/□□工業/.test(l.textContent))),null);
 // 失敗
 await setup({failWrite:true});await open();
 await p.evaluate(()=>window.industryNews.setView('today'));await p.waitForTimeout(50);
 await p.evaluate(s=>eval(s).querySelector('[data-k=useful]').click(),card('運賃の記事'));await p.waitForTimeout(150);
 ok('保存に失敗したら元に戻し、知らせる',(await info('運賃の記事'))[0]==='useful:off:0'&&/保存できません/.test(await p.evaluate(()=>window.__toast||'')),await info('運賃の記事'));
 // 表が無い
 await setup({noRx:true});await open();
 ok('表が無いときはボタンを出さない（記事は見える）',await p.evaluate(()=>document.querySelectorAll('.in-card').length>0&&!document.querySelector('.in-rx')),null);
 await p.evaluate(()=>window.industryNews.setView('interest'));await p.waitForTimeout(50);
 ok('チームの関心には準備の案内',await p.evaluate(()=>/news-reactions\.sql/.test(document.querySelector('.in-body').textContent)),null);
 ok('JS エラーなし',!errs.length,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');await b.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
