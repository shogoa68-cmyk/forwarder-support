// 📰 業界ニュース分析：既読・未読（ユーザーごと）と閲覧数（js/industry-news.js・docs/sql/news-reads.sql）。
// 偽の Supabase で、未読の印・開くと既読＋閲覧数・同じ人の開き直しは数えない・未読に戻す・この日をすべて既読・未読だけの絞り込み・
// 表が無いとき（SQL 未実行）・失敗したときを確かめる。記事は架空。
//   node scripts/design-tests/news-reads-test.js（既定 Industry）／THEME=classic／W=390
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const OUT=process.env.OUT||'';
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
  const add=(d,o2)=>A.push(Object.assign({id:id(++n),pub_date:ymd(d),edition:'',section:'',title:'記事'+n,summary:'1\n2\n3',points:[],sales_angle:'',importance:2,topics:['人事・その他'],companies:[],ports:[],routes:[],regions:[],url:'',drive_url:''},o2));
  add(0,{title:'航路の記事A',topics:['航路・サービス']});
  add(0,{title:'人事の記事',topics:['人事・その他']});
  add(0,{title:'運賃の記事',topics:['運賃・市況'],importance:3});
  add(3,{title:'昨日より前の記事',topics:['運賃・市況']});
  // チームの閲覧数：航路A＝5 回・3 人、運賃＝2 回・2 人
  window.__counts=[{a:id(1),v:5,u:3},{a:id(3),v:2,u:2}];
  // 自分の既読：運賃の記事だけ読んだ（1 回）
  window.__mine=[{article_id:id(3),is_read:true,views:1}];
  window.__calls=[];
  const T={news_articles:A,news_digests:[]};
  const missing={data:null,error:{message:'relation "news_reads" does not exist'}};
  const q=tb=>{const st={tb,gte:null};const api={select(){return api},gte(k,v){st.gte=[k,v];return api},order(){return api},limit(){return api},in(){return api},eq(){return api},
   then(res){
    if(st.tb==='news_reads'){ if(o.noRd){res(missing);return;} res({data:window.__mine.slice(),error:null});return; }
    if(st.tb==='news_reactions'){res({data:[],error:null});return;}
    let d=(T[st.tb]||[]).slice();if(st.gte)d=d.filter(r=>r[st.gte[0]]>=st.gte[1]);res({data:d,error:null});}};return api;};
  const rpc=async(fn,args)=>{window.__calls.push([fn,args]);
   if(fn==='news_reaction_summary')return {data:{ok:true,counts:[],talked:[]},error:null};
   if(o.noRd)return {data:null,error:{message:'Could not find the function public.'+fn,code:'PGRST202'}};
   if(fn==='news_read_summary')return {data:{ok:true,counts:window.__counts},error:null};
   if(o.failWrite)return {data:null,error:{message:'permission denied'}};
   if(fn==='news_mark_read'){args.p_ids.forEach(i=>{let m=window.__mine.find(x=>x.article_id===i);if(!m){m={article_id:i,is_read:true,views:0};window.__mine.push(m);}m.is_read=true;if(args.p_view)m.views++;});return {data:{ok:true,n:args.p_ids.length},error:null};}
   if(fn==='news_mark_unread'){const m=window.__mine.find(x=>x.article_id===args.p_id);if(m)m.is_read=false;return {data:{ok:true},error:null};}
   return {data:null,error:{message:'?'}};};
  window.cloudGetClient=()=>({from:q,rpc,auth:{getSession:async()=>({data:{session:{access_token:'tok'}}})}});
  window.cloudCurrentUser=()=>({email:'me@x.jp'});
  window.quoteShowToast=(m)=>{window.__toast=m;};
  try{localStorage.removeItem('inUnreadOnly_v1');}catch(e){}
  if(window.industryNews){const s=window.industryNews.state;s.loadedAt=0;s.rows=[];s.state='';s.view='today';s.date='';s.facet=null;s.unread=false;s.rd.state='';s.rd.viewed=new Map();s.rd.keep=new Set();}
 },o||{});
 const open=async()=>{await p.evaluate(()=>{if(window.industryNews&&document.getElementById('inModal'))window.industryNews.close&&window.industryNews.close();window.switchCategory&&window.switchCategory('industry');});await p.evaluate(()=>window.industryNewsReload());await p.waitForTimeout(250);};
 const row=t=>`(()=>{const r=window.industryNews.state.rows.find(x=>x.title===${JSON.stringify(t)});return r&&document.querySelector('#inRoot .in-row[data-id="'+r.id+'"], #inRoot .in-card[data-id="'+r.id+'"]');})()`;
 const st=t=>p.evaluate(s=>{const e=eval(s);if(!e)return null;return {unread:e.classList.contains('is-unread'),dot:!!e.querySelector('.in-unread'),views:((e.querySelector('.in-views')||{}).textContent||'')};},row(t));
 const openArt=t=>p.evaluate(t=>{const r=window.industryNews.state.rows.find(x=>x.title===t);window.industryNews.open(r.id);},t);
 await setup({});await open();
 let a=await st('航路の記事A');
 ok('読んでいない記事は未読の印（「未読」の札・左の線・太字）',a&&a.unread&&a.dot,a);
 ok('チームの閲覧数は読んだ人数（👁 3人）',a&&/👁\s*3人/.test(a.views),a);
 a=await st('運賃の記事');
 ok('読んだ記事は印なし',a&&!a.unread&&!a.dot,a);
 if(OUT)await p.screenshot({path:OUT+'/news-reads-today-'+(process.env.THEME||'industry')+'-'+W+'.png',fullPage:true});
 ok('「テーマごとの記事」の見出しの行に未読の本数と［未読だけ］［すべて既読にする］',await p.evaluate(()=>{const h=document.querySelector('#inRoot .in-thead');return !!h&&/未読 2 本/.test(h.textContent)&&!!h.querySelector('[data-in="readall"]')&&!!h.querySelector('[data-in="unreadtg"]')&&!/未読/.test(document.querySelector('#inRoot .in-digest-h').textContent);}),await p.evaluate(()=>(document.querySelector('#inRoot .in-thead')||{}).textContent));
 // 開く
 await openArt('航路の記事A');await p.waitForTimeout(150);
 a=await st('航路の記事A');
 if(OUT)await p.screenshot({path:OUT+'/news-reads-drawer-'+(process.env.THEME||'industry')+'-'+W+'.png'});
 ok('開くと既読になり、読んだ人数が 1 増える（👁 4人）',a&&!a.unread&&/👁\s*4人/.test(a.views),a);
 ok('保存は news_mark_read（記事 1 件・閲覧として）',await p.evaluate(()=>{const c=window.__calls.filter(x=>x[0]==='news_mark_read');const l=c[c.length-1];return c.length===1&&l[1].p_ids.length===1&&l[1].p_view===true;}),null);
 ok('記事の上に「✓ 読みました」と［↩ 未読に戻す］・下に「チームで 4 人が読みました（あなたを含む）・開いた回数 6 回」',await p.evaluate(()=>{const m=document.querySelector('#inModal .in-readband'),v=document.querySelector('#inModal .in-viewline');return !!m&&/読みました/.test(m.textContent)&&!!m.querySelector('[data-in="unread1"]')&&!!v&&/4 人/.test(v.textContent)&&/あなたを含む/.test(v.textContent)&&/6 回/.test(v.textContent);}),await p.evaluate(()=>[(document.querySelector('#inModal .in-readband')||{}).textContent,(document.querySelector('#inModal .in-viewline')||{}).textContent]));
 await p.keyboard.press('Escape');await p.waitForTimeout(350);
 await openArt('航路の記事A');await p.waitForTimeout(150);
 a=await st('航路の記事A');
 ok('すぐに開き直しても数は増えない（👁 4人 のまま）',a&&/👁\s*4人/.test(a.views)&&await p.evaluate(()=>/6 回/.test(document.querySelector('#inModal .in-viewline').textContent)),a);
 // 未読に戻す
 await p.evaluate(()=>document.querySelector('#inModal [data-in="unread1"]').click());await p.waitForTimeout(150);
 a=await st('航路の記事A');
 ok('［未読に戻す］で一覧に未読の印が戻る・人数はそのまま',a&&a.unread&&/👁\s*4人/.test(a.views),a);
 ok('保存は news_mark_unread',await p.evaluate(()=>window.__calls.some(x=>x[0]==='news_mark_unread')),null);
 ok('記事の中は「未読に戻しました」＋［↩ 取り消す］',await p.evaluate(()=>{const m=document.querySelector('#inModal .in-readband.is-undone');return !!m&&/未読に戻しました/.test(m.textContent)&&!!m.querySelector('[data-in="reread1"]');}),null);
 await p.evaluate(()=>document.querySelector('#inModal [data-in="reread1"]').click());await p.waitForTimeout(150);
 a=await st('航路の記事A');
 ok('［↩ 取り消す］でもう一度既読（閲覧数は増やさない）',a&&!a.unread&&await p.evaluate(()=>{const c=window.__calls.filter(x=>x[0]==='news_mark_read').pop();return c[1].p_view===false&&!!document.querySelector('#inModal .in-readband:not(.is-undone)');}),a);
 await p.evaluate(()=>document.querySelector('#inModal [data-in="unread1"]').click());await p.waitForTimeout(150);
 await p.keyboard.press('Escape');await p.waitForTimeout(350);
 // すべて既読
 await p.evaluate(()=>document.querySelector('[data-in="readall"]').click());await p.waitForTimeout(150);
 ok('「この日をすべて既読にする」で今日の記事の印が消える',await p.evaluate(()=>!document.querySelector('#inRoot .in-digest ~ * .in-row.is-unread, #inRoot .in-tbox .in-row.is-unread, #inRoot .in-card.is-unread')&&/すべて読みました/.test(document.querySelector('#inRoot .in-thead').textContent)&&!document.querySelector('#inRoot .in-thead [data-in="readall"]')),await p.evaluate(()=>document.querySelector('#inRoot .in-thead').textContent));
 ok('まとめて既読は閲覧として数えない（p_view=false）・閲覧数は変わらない',await p.evaluate(()=>{const c=window.__calls.filter(x=>x[0]==='news_mark_read').pop();return c[1].p_view===false&&c[1].p_ids.length===2;})&&/👁\s*4人/.test((await st('航路の記事A')).views),null);
 // 未読だけ
 await p.evaluate(()=>{window.industryNews.state.view='search';window.industryNews.state.period='all';});await p.evaluate(()=>window.industryNewsReload());await p.waitForTimeout(200);
 await p.evaluate(()=>document.querySelector('#inRoot .in-count-row [data-in="unreadtg"]').click());await p.waitForTimeout(150);
 ok('記事を探す：「未読だけ」で未読の記事だけ',await p.evaluate(()=>{const t=[...document.querySelectorAll('#inRoot .in-row .in-row-t')].map(e=>e.textContent);return t.length===1&&/昨日より前の記事/.test(t[0]);}),await p.evaluate(()=>[...document.querySelectorAll('#inRoot .in-row .in-row-t')].map(e=>e.textContent)));
 // 今日のまとめの「未読だけ」
 await setup({});await open();
 const titles=()=>p.evaluate(()=>[...document.querySelectorAll('#inRoot .in-tbox .in-row .in-row-t')].map(e=>e.textContent));
 ok('日付の横のチェックはやめ、ボタンに一本化',await p.evaluate(()=>!document.querySelector('#inRoot .in-daybar [data-in="unread"]')&&!!document.querySelector('#inRoot .in-thead [data-in="unreadtg"]')),null);
 await p.evaluate(()=>document.querySelector('#inRoot .in-thead [data-in="unreadtg"]').click());await p.waitForTimeout(150);
 let tt=await titles();
 ok('未読だけ：テーマごとの記事は未読の 2 本だけ・ボタンは「✓ 未読だけ」',tt.length===2&&/✓ 未読だけ/.test(await p.evaluate(()=>document.querySelector('#inRoot [data-in="unreadtg"]').textContent)),tt);
 ok('要注目のカードは読んだもの（運賃）も出して「✓ 読んだ」',await p.evaluate(()=>{const c=[...document.querySelectorAll('#inRoot .in-card')].find(e=>/運賃/.test(e.textContent));return !!c&&/✓ 読んだ/.test(c.textContent)&&!c.querySelector('.in-unread');}),null);
 await openArt('航路の記事A');await p.waitForTimeout(150);
 tt=await titles();
 ok('開いて読んだ記事は、その場では消えない（既読の見た目で残る）',tt.length===2&&tt.some(t=>/航路の記事A/.test(t))&&!(await st('航路の記事A')).unread,tt);
 await p.keyboard.press('Escape');await p.waitForTimeout(350);
 ok('選んだ状態は覚える（localStorage）',await p.evaluate(()=>localStorage.getItem('inUnreadOnly_v1')==='1'),null);
 await p.evaluate(()=>document.querySelector('[data-in="readall"]').click());await p.waitForTimeout(150);
 ok('全部読むと「すべて読みました」と、未読のある日への案内',await p.evaluate(()=>{const x=document.querySelector('#inRoot .in-allread-box');return !!x&&/すべて読みました/.test(x.textContent)&&/未読のある日へ/.test(x.textContent);}),await p.evaluate(()=>(document.querySelector('#inRoot .in-allread-box')||{}).textContent));
 await p.evaluate(()=>document.querySelector('#inRoot .in-allread-box [data-in="day"]').click());await p.waitForTimeout(150);
 tt=await titles();
 ok('案内のボタンで未読の残る日へ移る',tt.length===1&&/昨日より前の記事/.test(tt[0]),tt);
 await p.evaluate(()=>document.querySelector('#inRoot [data-in="unreadtg"]').click());await p.waitForTimeout(150);
 ok('外すとすべて表示に戻る',await p.evaluate(()=>localStorage.getItem('inUnreadOnly_v1')==='0'),null);
 // 失敗
 await setup({failWrite:true});await open();
 await openArt('人事の記事');await p.waitForTimeout(200);
 a=await st('人事の記事');
 ok('保存に失敗したら未読の印に戻る',a&&a.unread,a);
 await p.keyboard.press('Escape');await p.waitForTimeout(350);
 // 表が無い
 await setup({noRd:true});await open();
 ok('SQL 未実行のときは印・閲覧数・ボタンを出さない（記事は見られる）',await p.evaluate(()=>document.querySelectorAll('#inRoot .in-row').length>0&&!document.querySelector('#inRoot .in-unread, #inRoot .in-views, [data-in="readall"]')),null);
 await openArt('人事の記事');await p.waitForTimeout(150);
 ok('SQL 未実行のときは保存を呼ばない',await p.evaluate(()=>!window.__calls.some(x=>x[0]==='news_mark_read')&&!document.querySelector('#inModal .in-readband')),null);
 ok('画面のエラーなし',errs.length===0,errs);
 console.log(`\n${pass} PASS / ${fail} FAIL`);await b.close();srv.close();process.exit(fail?1:0);
})();
