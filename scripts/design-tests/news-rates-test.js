// 💹 運賃チャート（js/industry-rate-chart.js・業界ニュース分析の見方）。偽の Supabase と偽の案件で、
// アプリの見積の海上運賃（日本→ベトナム・40'HC）と記事の運賃・指数の数字（metrics）の線・絞り込み・向きの比較・表・空のときを確かめる。数字はすべて架空。
//   node scripts/design-tests/news-rates-test.js（既定 Industry）／THEME=classic／W=390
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
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 const setup=o=>p.evaluate(o=>{
  const ymd=m=>{const d=new Date();d.setDate(10);d.setMonth(d.getMonth()-m);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-10';};
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const A=[
   {id:id(1),pub_date:ymd(0),title:'運賃市況の記事',summary:'1\n2\n3',points:[],sales_angle:'',importance:2,topics:['運賃・市況'],companies:[],ports:[],routes:['上海―東南アジア'],regions:['東南アジア'],
    metrics:o.noMet?[]:[{name:'SCFI',route:'上海→東南アジア',value:500,unit:'USD/TEU',date:ymd(0)},{name:'WCI',route:'上海→欧州',value:3000,unit:'USD/FEU',date:ymd(0)},{name:'TAC 航空運賃指数',route:'香港→東南アジア',value:5,unit:'USD/kg',date:ymd(0)}]},
   {id:id(2),pub_date:ymd(2),title:'先々月の市況',summary:'1',points:[],sales_angle:'',importance:2,topics:['運賃・市況'],companies:[],ports:[],routes:[],regions:['東南アジア'],
    metrics:o.noMet?[]:[{name:'SCFI',route:'上海→東南アジア',value:400,unit:'USD/TEU',date:ymd(2)},{name:'TAC 航空運賃指数',route:'香港→東南アジア',value:4,unit:'USD/kg',date:ymd(2)}]},
  ];
  const T={news_articles:A,news_digests:[]};
  const q=tb=>{const st={tb,gte:null,cols:''};const api={select(c){st.cols=c||'';return api},gte(k,v){st.gte=[k,v];return api},order(){return api},limit(){return api},in(){return api},eq(){return api},
   then(res){if(st.tb==='news_articles'&&o.noCol&&/metrics/.test(st.cols)){res({data:null,error:{message:'column news_articles.metrics does not exist'}});return;}
    let d=(T[st.tb]||[]).slice();if(o.noCol)d=d.map(r=>{const x={...r};delete x.metrics;return x;});if(st.gte)d=d.filter(r=>r[st.gte[0]]>=st.gte[1]);res({data:d,error:null});}};return api;};
  window.cloudGetClient=()=>({from:q,rpc:async()=>({data:{ok:true,counts:[],talked:[]},error:null}),auth:{getSession:async()=>({data:{session:{access_token:'t'}}})}});
  window.cloudCurrentUser=()=>({email:'me@x.jp'});
  // 明細：cells[1]=カテゴリ [4]=品名 [5]=数量 [6]=単位 [8]=仕入通貨 [9]=売通貨 [10]=仕入単価 [11]=売単価
  const row=(un,pp,bp,cur)=>{const c=new Array(34).fill('');c[1]='ocean';c[4]='海上運賃';c[5]='1';c[6]=un;c[7]='1';c[8]=cur||'USD';c[9]=cur||'USD';c[10]=String(pp);c[11]=String(bp);return {_type:'data',cells:c};};
  const air=(un,pp,bp)=>{const r=row(un,pp,bp);r.cells[1]='air';r.cells[4]='航空運賃';return r;};
  const cs=(n,st,pol,pod,m,rows)=>({id:'c'+n,name:'案件'+n,status:st,pol,pod,updated_at:new Date().toISOString(),data:{fields:{'qf-date':ymd(m)},rows}});
  window.cloudGetAllRows=()=>[
   cs(1,'提示済み','TOKYO','HAIPHONG',0,[row("40'HC",1000,1200),row("20'GP",600,700)]),
   cs(2,'受注','YOKOHAMA','HO CHI MINH',0,[row('40HQ',1100,1400)]),
   cs(3,'提示済み','TOKYO','HAIPHONG',2,[row('40HC',800,1000)]),
   cs(4,'下書き中','TOKYO','HAIPHONG',0,[row('40HC',9999,9999)]),
   cs(5,'提示済み','TOKYO','BUSAN',0,[row('40HC',300,400)]),
   cs(6,'提示済み','TOKYO','HAIPHONG',0,[air('KG',3,4),air('CBM',99,99)]),
   cs(7,'提示済み','TOKYO','HAIPHONG',2,[air('C/W',2.5,3)]),
  ];
  window.statsGetMasters=()=>[];
  const s=window.industryNews.state;s.loadedAt=0;s.rows=[];s.state='';s.view='today';
  const R=window.IndustryRateChart.state;Object.assign(R,{kind:'sea',pol:'JP',pod:'VN',unit:'40HC',status:'presented',gran:'month',span:12,ccy:'USD',series:'',mode:'split'});
 },o||{});
 const open=async()=>{await p.evaluate(()=>window.switchCategory&&window.switchCategory('industry'));await p.evaluate(()=>window.industryNewsReload());await p.evaluate(()=>window.industryNews.setView('rates'));await p.waitForTimeout(200);};
 await setup({});await open();
 ok('見方のタブに「💹 運賃チャート」',await p.evaluate(()=>[...document.querySelectorAll('.in-tab')].some(t=>/運賃チャート/.test(t.textContent))),null);
 const A=await p.evaluate(()=>{const a=window.IndustryRateChart.appData();return {sell:a.sell.filter(v=>v!=null),cost:a.cost.filter(v=>v!=null),total:a.total,units:a.units.map(x=>x[0])};});
 ok('日本→ベトナム・40\'HC：提示・受注の 2 か月分（下書き中・韓国向け・20\'GP は除く・40HQ も同じ単位）',A.total===3&&A.sell.length===2,A);
 ok('今月の売単価は平均（1200 と 1400 → 1300）・仕入は 1050',A.sell[1]===1300&&A.cost[1]===1050,A);
 ok('単位の選択肢はコンテナの種類にまとめる（40\'HC・40HQ→40\' ドライ、20\'GP→20\' ドライ・以前の 40HC は 40DRY へ）',A.units.join()==='20DRY,40DRY',A.units);
 const G=await p.evaluate(()=>{const g=window.IndustryRateChart.unitGroup;return ["20'GP","20'","20FT","20’DRY","40'GP/HC","40'","40’DRY","40ST","20'RF","40'RF/RFH","40'RF(HQ)","40'FR（フラットラック）","45HC","R/T","W/M","CBM or KT","B/L","CNTR","SHPT",""].map(g).join();});
 ok('単位の書き方 約 40 種類を 7 つにまとめる（B/L・CNTR・空欄は数えない）',G==='20DRY,20DRY,20DRY,20DRY,40DRY,40DRY,40DRY,40DRY,20RF,40RF,40RF,SPECIAL,SPECIAL,LCL,LCL,LCL,,,,',G);
 ok('まとめて数えた書き方を下に出す',await p.evaluate(()=>/まとめた単位の書き方（全部の案件）：.*40HQ/.test(document.querySelector('.in-body').textContent)),null);
 const v=await p.evaluate(()=>({app:!!document.querySelector('#rcApp'),mkt:!!document.querySelector('#rcMkt'),lines:document.querySelectorAll('#rcApp .rc-line:not(.rc-gap)').length,mline:document.querySelectorAll('#rcMkt .rc-line:not(.rc-gap)').length,leg:document.querySelectorAll('.rc-legend').length,ser:[...document.querySelectorAll('[data-rc=series] option')].map(o=>o.textContent)}));
 ok('上下 2 段：アプリ（売・仕入の 2 本）と市況（1 本）・凡例つき',v.app&&v.mkt&&v.lines===2&&v.mline===1&&v.leg>=2,v);
 ok('市況の線は東南アジアの SCFI が先（WCI も選べる）',/SCFI/.test(v.ser[0])&&v.ser.some(s=>/WCI/.test(s)),v.ser);
 const tb=await p.evaluate(()=>[...document.querySelectorAll('.rc-table tbody tr')].map(r=>[...r.cells].map(c=>c.textContent)).filter(c=>c[1]!=='—'));
 ok('表で見る：今月 1,300・1,050・2 行・市況 500',tb.some(c=>/1,300/.test(c[1])&&/1,050/.test(c[2])&&c[3]==='2'&&c[4]==='500'),tb);
 ok('答えのカード 3 枚：今月の売 1,300（前月から ▲ +）・仕入 1,050・市況 500・件数が少ないので「目安」の札',await p.evaluate(()=>{const c=[...document.querySelectorAll('.rc-card')].map(e=>e.textContent);return c.length===3&&/1,300/.test(c[0])&&/▲/.test(c[0])&&/1,050/.test(c[1])&&/500/.test(c[2])&&/件数 3・目安/.test(document.querySelector('.rc-few').textContent);}),await p.evaluate(()=>[...document.querySelectorAll('.rc-card')].map(e=>e.textContent)));
 // 乗せると値
 const box=await p.evaluate(()=>{const r=document.getElementById('rcApp').getBoundingClientRect();return {x:r.right-130,y:r.top+60};});
 await p.evaluate(()=>document.getElementById('rcApp').scrollIntoView({block:'center'}));const box2=await p.evaluate(()=>{const r=document.getElementById('rcApp').getBoundingClientRect();const s=document.getElementById('rcApp');const fx=(+s.dataset.w-+s.dataset.r)/+s.dataset.w;return {x:r.left+r.width*fx-2,y:r.top+r.height*0.4};});await p.mouse.move(box2.x,box2.y);await p.waitForTimeout(80);
 ok('グラフに乗せると、その時期の値が出る',await p.evaluate(()=>{const t=document.querySelector('#rcApp').parentNode.querySelector('.rc-tip');return !!t&&!t.hidden&&/売/.test(t.textContent)&&/明細/.test(t.textContent);}),null);
 // 受注だけ
 await p.evaluate(()=>document.querySelector('.rc-more').open=true);await p.selectOption('[data-rc=status]','won');await p.waitForTimeout(100);
 ok('「受注だけ」にすると 1 行（1400）',await p.evaluate(()=>{const a=window.IndustryRateChart.appData();return a.total===1&&a.sell.filter(v=>v!=null)[0]===1400;}),null);
 await p.evaluate(()=>document.querySelector('.rc-more').open=true);await p.selectOption('[data-rc=status]','presented');await p.waitForTimeout(80);
 // 通貨
 await p.selectOption('[data-rc=ccy]','JPY');await p.waitForTimeout(80);
 ok('円にすると今の為替で換算',await p.evaluate(()=>{const a=window.IndustryRateChart.appData();return Math.abs(a.sell.filter(v=>v!=null)[1]-window.toJPY(1300,'USD'))<1;}),null);
 await p.selectOption('[data-rc=ccy]','USD');await p.waitForTimeout(80);
 // 向きを比べる
 await p.evaluate(()=>document.querySelector('[data-rc=mode][data-v=index]').click());await p.waitForTimeout(80);
 ok('「向きを比べる」：1 つのグラフに 3 本（最初の時点＝100）',await p.evaluate(()=>document.querySelectorAll('#rcIdx .rc-line:not(.rc-gap)').length===3&&/100/.test(document.querySelector('.rc-panel .in-sub').textContent)),null);
 ok('向きの線：売は 1000→1300 で 130',await p.evaluate(()=>{const l=window.IndustryRateChart.last().lines[0].v.filter(v=>v!=null);return Math.round(l[0])===100&&Math.round(l[1])===130;}),null);
 await p.screenshot({path:OUT+'/news-rates-index-'+(process.env.THEME||'industry')+'-'+W+'.png',fullPage:true});
 await p.evaluate(()=>document.querySelector('[data-rc=mode][data-v=split]').click());await p.waitForTimeout(80);
 await p.screenshot({path:OUT+'/news-rates-'+(process.env.THEME||'industry')+'-'+W+'.png',fullPage:true});
 // 自社の見積と市況のひと言（市況 400→500＝+25%・売 1000→1300＝+30%）
 const vd=await p.evaluate(()=>{const e=document.querySelector('.rc-verdict');return e?{t:e.textContent,c:e.className}:null;});
 ok('ひと言：市況と自社の売単価の上がり方・粗利率の目安',vd&&/市況は \+25%/.test(vd.t)&&/自社の売単価は \+30%/.test(vd.t)&&/粗利率の目安 19\.2%/.test(vd.t),vd);
 ok('ひと言：市況より上げているときは注意の色と案内',vd&&/is-high/.test(vd.c)&&/市況より上げています/.test(vd.t),vd);
 // 航空（1kg あたり）
 await p.evaluate(()=>document.querySelector('[data-rc=kind][data-v=air]').click());await p.waitForTimeout(150);
 const air=await p.evaluate(()=>{const a=window.IndustryRateChart.appData();return {sell:a.sell.filter(v=>v!=null),total:a.total,unit:!!document.querySelector('[data-rc=unit]'),fixed:(document.querySelector('.rc-unit-fixed')||{}).textContent,ser:[...document.querySelectorAll('[data-rc=series] option')].map(o=>o.textContent),vd:(document.querySelector('.rc-verdict')||{}).textContent||''};});
 ok('航空：単位が KG・C/W の行だけ（CBM は除く）・2 か月分（3→4）',air.total===2&&air.sell.join(',')==='3,4',air);
 ok('航空：単位の選択は無く「1kg あたり」',!air.unit&&/1kg あたり/.test(air.fixed||''),air);
 ok('航空：市況の線は航空の指数が先',/TAC/.test(air.ser[0]||''),air.ser);
 ok('航空：ひと言（市況 +25%・自社 +33%）',/市況は \+25%/.test(air.vd)&&/自社の売単価は \+33%/.test(air.vd),air.vd);
 await p.screenshot({path:OUT+'/news-rates-air-'+(process.env.THEME||'industry')+'-'+W+'.png',fullPage:true});
 await p.evaluate(()=>document.querySelector('[data-rc=kind][data-v=sea]').click());await p.waitForTimeout(150);
 // 別の国
 await p.selectOption('[data-rc=pod]','KR');await p.waitForTimeout(80);
 ok('揚げ地を韓国にすると、その 1 行',await p.evaluate(()=>window.IndustryRateChart.appData().total===1),null);
 await p.selectOption('[data-rc=unit]','20DRY');await p.waitForTimeout(80);
 ok('合う明細が無いときは案内（グラフは出さない）',await p.evaluate(()=>!document.querySelector('#rcApp')&&/明細が、この期間にありません/.test(document.querySelector('.in-body').textContent)),null);
 ok('関係しそうな運賃・市況の記事',await p.evaluate(()=>/関係しそうな運賃・市況の記事/.test(document.querySelector('.in-body').textContent)),null);
 // 記事に数字が無い
 await setup({noMet:true});await open();
 ok('記事に数字が無いときは「貯まると線が出る」の案内',await p.evaluate(()=>!document.querySelector('#rcMkt')&&/取り込みで/.test(document.querySelector('.in-body').textContent)&&!!document.querySelector('#rcApp')),null);
 // 列がまだ無い（SQL を流し直す前）
 await setup({noCol:true});await open();
 ok('数字の列がまだ無くても記事は読める・SQL の案内',await p.evaluate(()=>window.industryNews.state.state==='ok'&&/準備ができると/.test(document.querySelector('.in-body').textContent)&&!/\.sql/.test(document.querySelector('.in-body').textContent)),null);
 ok('JS エラーなし',!errs.length,errs);
 console.log(pass+' 項目 OK / '+fail+' 件 NG');await b.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
