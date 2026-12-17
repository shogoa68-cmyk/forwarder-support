// 📰 業界ニュースの記事を、お客様・サブコン・代理店の「ニュース」タブに紐づける（候補 → 📌 残す／✕ 関係ない）。記事・会社はすべて架空。
//   node scripts/design-tests/master-news-articles-test.js（既定 Industry）／THEME=classic／W=390／SHOT=画像のパス
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
let fail=0,pass=0;const ok=(n,c,x)=>{if(!c)fail++;else pass++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const W=+process.env.W||1400;
 const br=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await br.newContext({viewport:{width:W,height:900},locale:'ja-JP',deviceScaleFactor:process.env.SHOT?2:1});
 if(process.env.THEME==='classic') await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:false,doc:false}))}catch(e){}});
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 const setup=async(noSql)=>p.evaluate(noSql=>{
  const ymd=d=>{const x=new Date(Date.now()-d*86400000);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const base={edition:'1面',section:'コンテナ',summary:'まとめ',points:[],sales_angle:'',importance:2,topics:['航路・サービス'],routes:[],regions:[],companies:[],ports:[],url:'',drive_url:''};
  const A=[Object.assign({},base,{id:id(1),pub_date:ymd(1),title:'△△物産、ベトナム新工場の稼働を前倒し',companies:['△△物産'],importance:3}),
           Object.assign({},base,{id:id(2),pub_date:ymd(5),title:'家電各社、年末の出荷を上積み',companies:['サンカクブッサン']}),
           Object.assign({},base,{id:id(3),pub_date:ymd(9),title:'△△物産、物流子会社を統合へ',companies:['△△物産']}),
           Object.assign({},base,{id:id(4),pub_date:ymd(2),title:'関係のない記事',companies:['別の会社']}),
           Object.assign({},base,{id:id(5),pub_date:ymd(3),title:'□□運輸が新サービス',companies:['□□運輸']})];
  const T={news_articles:A,news_digests:[],master_news:[{id:'n0',field:'customer',name:'△△物産',kind:'move',news_date:ymd(20),title:'本社を移転',body:null,url:null,created_by:'me@x.jp',created_at:'2026-01-01'}]};
  if(!noSql) T.master_news_dismiss=[];
  window.__T=T;
  const q=tb=>{let op='select',row=null,f=[];const api={select(){return api},gte(){return api},order(){return api},limit(){return api},in(){return api},
    eq(k,v){f.push([k,v]);return api},insert(r){op='insert';row=r;return api},delete(){op='delete';return api},update(r){op='update';row=r;return api},
    then(res){const t=T[tb];if(!t){res({data:null,error:{message:'relation "'+tb+'" does not exist'}});return;}
     if(op==='insert'){if(noSql&&tb==='master_news'&&row.article_id){res({data:null,error:{message:"Could not find the 'article_id' column of 'master_news' in the schema cache"}});return;}t.push(Object.assign({id:'n'+Math.random(),created_at:new Date().toISOString()},row));res({data:null,error:null});return;}
     if(op==='delete'){T[tb]=t.filter(x=>!f.every(([k,v])=>x[k]===v));res({data:null,error:null});return;}
     res({data:t.filter(x=>f.every(([k,v])=>x[k]===v)).slice(),error:null});}};return api;};
  window.cloudGetClient=()=>({from:q,rpc:async()=>({data:null,error:{message:'x'}}),auth:{getSession:async()=>({data:{session:{access_token:'t'}}})}});
  window.cloudCurrentUser=()=>({email:'me@x.jp'});
  window.nameCanon=(f,v)=>v==='サンカクブッサン'?'△△物産':v;
  window.cloudGetAllRows=()=>[];
  window.industryNews.state.loadedAt=0;
 },noSql);
 await setup(false);
 const mount=async(field,name)=>p.evaluate(async([field,name])=>{let el=document.getElementById('tPanel');if(el)el.remove();el=document.createElement('div');el.id='tPanel';el.style.cssText='max-width:620px;margin:20px;background:#fff;padding:12px';document.body.prepend(el);await window.mnMountPanel(el,field,name,()=>{});await new Promise(r=>setTimeout(r,300));},[field,name]);
 const read=()=>p.evaluate(()=>{const el=document.getElementById('tPanel');return{cands:[...el.querySelectorAll('.mn-cand .mn-cand-t')].map(x=>x.textContent),why:[...el.querySelectorAll('.mn-cand-why')].map(x=>x.textContent),items:[...el.querySelectorAll('.mn-item')].map(x=>x.textContent),dis:(el.querySelector('.mn-dis summary')||{}).textContent||'',head:(el.querySelector('.mn-cands-h')||{}).textContent||''};});
 await mount('customer','△△物産');
 let r=await read();
 ok('お客様：社名が出た記事 3 本が候補（別名の社名も・関係のない記事は出ない・新しい順）',r.cands.length===3&&/前倒し/.test(r.cands[0])&&/上積み/.test(r.cands[1])&&/統合/.test(r.cands[2]),r);
 ok('候補に理由「記事に社名」・件数',/記事に社名「△△物産」/.test(r.why[0])&&/記事に社名「サンカクブッサン」/.test(r.why[1])&&/候補 3 本/.test(r.head),r);
 ok('候補は人が書いたニュースより上',await p.evaluate(()=>{const el=document.getElementById('tPanel');return el.querySelector('.mn-cands').compareDocumentPosition(el.querySelector('.mn-item'))&Node.DOCUMENT_POSITION_FOLLOWING;}),null);
 if(process.env.SHOT) await p.screenshot({path:process.env.SHOT.replace(/\.png$/,'')+'-候補.png',clip:await p.evaluate(()=>{const b=document.getElementById('tPanel').getBoundingClientRect();return{x:0,y:b.top-10,width:Math.min(innerWidth,b.width+40),height:b.height+20};})});
 // 📌 残す
 await p.click('#tPanel .mn-cand [data-mn="pin"]');await p.waitForTimeout(400);
 r=await read();
 const saved=await p.evaluate(()=>window.__T.master_news.find(n=>n.article_id));
 ok('📌 残すと master_news に見出し・日付・記事の id だけ（本文・要約・リンクは写さない）',saved&&/前倒し/.test(saved.title)&&saved.field==='customer'&&saved.name==='△△物産'&&!saved.body&&!saved.url&&saved.kind==='news'&&saved.created_by==='me@x.jp',saved);
 ok('残した記事は候補から消え、時系列に「📰 業界紙から」で出る',r.cands.length===2&&r.items.some(t=>/業界紙から/.test(t)&&/前倒し/.test(t)&&/残した人/.test(t)),r);
 // ✕ 関係ない
 await p.click('#tPanel .mn-cand [data-mn="dismiss"]');await p.waitForTimeout(400);
 r=await read();
 const dis=await p.evaluate(()=>window.__T.master_news_dismiss.slice());
 ok('✕ 関係ないで候補から消え、記録が残る（チーム共有）',r.cands.length===1&&dis.length===1&&dis[0].name==='△△物産'&&dis[0].dismissed_by==='me@x.jp'&&/関係ないにした記事 1 本/.test(r.dis),{r,dis});
 // 開き直しても出ない
 await mount('customer','△△物産');r=await read();
 ok('開き直しても、残した・関係ないにした記事は候補に出ない',r.cands.length===1&&/統合/.test(r.cands[0]),r);
 // 候補に戻す
 await p.evaluate(()=>{document.querySelector('#tPanel .mn-dis').open=true;});await p.click('#tPanel .mn-dis [data-mn="undis"]');await p.waitForTimeout(400);
 r=await read();
 ok('「候補に戻す」でまた候補に出る',r.cands.length===2,r);
 // 外す
 await p.click('#tPanel .mn-item [data-mn="unpin"]');await p.waitForTimeout(300);
 await p.evaluate(()=>{const b=[...document.querySelectorAll('button')].find(x=>/^外す$/.test(x.textContent.trim())&&x.offsetParent&&!x.closest('#tPanel'));if(b)b.click();});await p.waitForTimeout(400);
 r=await read();
 ok('残した記事を「外す」（確認つき）と、また候補に出る',r.cands.length===3&&!r.items.some(t=>/業界紙から/.test(t)),r);
 // サブコン
 await mount('sv','□□運輸');r=await read();
 ok('サブコンでも社名の出た記事が候補',r.cands.length===1&&/新サービス/.test(r.cands[0]),r);
 await mount('sv','記事に出ない会社');r=await read();
 ok('記事の無い会社には候補の箱を出さない',!r.head&&r.cands.length===0,r);
 // 記事を読む
 await mount('customer','△△物産');
 await p.click('#tPanel .mn-cand [data-mn="read"]');await p.waitForTimeout(800);
 ok('「記事を読む」で業界ニュースの画面にその記事が開く',await p.evaluate(()=>!!document.querySelector('#tab-industry.active')&&/前倒し/.test((document.getElementById('inModal')||{}).textContent||'')),null);
 await p.evaluate(()=>{window.industryNews.close({now:true});});
 // SQL 未実行
 await setup(true);await mount('customer','△△物産');
 const toasts=[];await p.exposeFunction('__toast',m=>toasts.push(m));await p.evaluate(()=>{window.quoteShowToast=m=>window.__toast(m);});
 await p.click('#tPanel .mn-cand [data-mn="pin"]');await p.waitForTimeout(400);
 await p.click('#tPanel .mn-cand [data-mn="dismiss"]');await p.waitForTimeout(400);
 r=await read();
 ok('SQL 未実行：候補は出る・押すと準備の案内（壊れない）',r.cands.length===3&&toasts.filter(t=>/master-news-articles\.sql/.test(t)).length===2,{r,toasts});
 ok('JS エラーなし',!errs.length,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');
 await br.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
