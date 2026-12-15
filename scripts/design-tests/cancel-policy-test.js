// 📜 船会社のキャンセル規定（js/cancel-policy.js）：リンク集の会社カードに表を出す・AI の下書き→確かめて保存・見積の BOOKMARK 小窓にも出す
//   node scripts/design-tests/cancel-policy-test.js          （現行）
//   THEME=1 node scripts/design-tests/cancel-policy-test.js  （Industry）
//   W=390 node scripts/design-tests/cancel-policy-test.js    （スマホ幅）
//   SHOT=<dir> で画面を保存
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
let fail=0;const ok=(n,c,x)=>{if(!c)fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x)));};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html?theme=${process.env.THEME?'industry':'classic'}`;
 const W=+process.env.W||1400;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const ctx=await b.newContext({viewport:{width:W,height:900},locale:'ja-JP'});
 await ctx.route(u=>!u.href.startsWith('http://127.0.0.1'),r=>r.abort());
 const p=await ctx.newPage();p.setDefaultTimeout(8000);
 const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.goto(URL,{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 await p.evaluate(()=>{
  const T={bookmarks:[{id:'b1',label:'スケジュール',url:'https://example.com/s',carrier:'ONE',carrier_type:'FCL',function:'スケジュール'},{id:'b2',label:'追跡',url:'https://example.com/t',carrier:'MSC',carrier_type:'FCL',function:'コンテナ追跡'}],
   carrier_cancel_policies:[{id:'p1',carrier:'MSC',scope:'輸出 FCL',effective_from:'2026-11-01',source_text:'Cancellation fee USD 150',source_url:'https://example.com/msc',summary:{summary:'7 日前までは無料',rows:[{when:'CY CUT の 6 日前以降',fee:'USD 150 / 本',note:''}],notes:['メールで連絡'],basis:['Cancellation fee USD 150']},status:'confirmed',confirmed_by:'a@b',confirmed_at:'2026-12-10T00:00:00Z'}],
   carrier_cancel_policy_history:[{action:'INSERT',changed_by:'a@b',changed_at:'2026-12-10T00:00:00Z',old_data:null,new_data:{scope:'輸出 FCL',summary:{rows:[1]}}}]};
  window.__writes=[];
  const mk=(t)=>{const st={t,op:'select',row:null};const q={select(){return q},order(){return q},in(){return q},or(){return q},eq(){return q},limit(){return q},
    insert(row){st.op='insert';st.row=row;return q},update(row){st.op='update';st.row=row;return q},delete(){st.op='delete';return q},upsert(){return q},
    then(res,rej){if(st.op!=='select'){window.__writes.push({t,op:st.op,row:st.row});if(t==='carrier_cancel_policies'&&st.op==='insert')T[t].push({id:'p'+Date.now(),...st.row});}
      return Promise.resolve({data:st.op==='select'?(T[t]||[]):null,error:null}).then(res,rej);}};return q;};
  window.SupabaseClient={auth:{getSession:async()=>({data:{session:{user:{email:'a@b'}}}}),onAuthStateChange(){return{data:{subscription:{unsubscribe(){}}}}}},from:mk,rpc:async()=>({data:[],error:null})};
  window.aiOcrStatus=async()=>({ready:true});
  window.aiOcrPost=async(body)=>{window.__ai=body;return {ok:true,summary:'CY CUT の 7 日前までは無料',scope:'輸出 FCL',effective:'2026-12-01',rows:[{when:'CY CUT の 6〜2 日前',fee:'USD 100 / 本',note:''},{when:'CY CUT の前日以降',fee:'USD 200 / 本',note:'リーファーは USD 300'}],notes:['電話は不可'],basis:['within 6 days prior to CY cut-off'],unreadable:[]};};
  window.uiConfirm=async(o)=>{window.__confirm=o;if(o.content){const c=o.content.querySelector('input[type=checkbox]');if(c)c.checked=true;}return true;};
 });
 await p.evaluate(()=>switchCategory('bookmark',document.querySelector('.cat-btn[aria-controls="tab-bookmark"]')));
 await p.waitForTimeout(1200);
 const tile=n=>p.evaluate(n=>{const h=[...document.querySelectorAll('#bmListWrap .bm-thead')].find(x=>x.dataset.bmTile===n);return h?h.closest('.bm-tile').querySelector('.cpol-row')?.innerText||'':null},n);
 const msc=await tile('MSC');
 ok('登録済みの会社カードに「📜 キャンセル規定」の表と確認済みの印が出る',/キャンセル規定/.test(msc)&&/USD 150/.test(msc)&&/確認済み/.test(msc)&&/輸出 FCL/.test(msc),msc);
 ok('注意点も出る',/メールで連絡/.test(msc),msc);
 const one=await tile('ONE');
 ok('規定の無い会社には「＋ 📜 キャンセル規定」だけ',/＋ 📜 キャンセル規定/.test(one)&&!/確認済み/.test(one),one);
 // 原文を見る
 await p.click('#bmListWrap [data-cpol-id="p1"] [data-cpol="src"]');await p.waitForTimeout(200);
 const src=await p.evaluate(()=>document.querySelector('#bmListWrap [data-cpol-id="p1"] .cpol-src')?.innerText||'');
 ok('［📄 原文を見る］で原文・URL・根拠が開く',/Cancellation fee USD 150/.test(src)&&/example.com\/msc/.test(src),src);
 const tileOpen=await p.evaluate(()=>{const h=[...document.querySelectorAll('#bmListWrap .bm-thead')].find(x=>x.dataset.bmTile==='MSC');return !h.closest('.bm-tile').classList.contains('collapsed')});
 ok('ボタンを押してもカードは畳まれない',tileOpen,null);
 // 追加
 await p.click('#bmListWrap [data-cpol="add"][data-cpol-carrier="ONE"]');await p.waitForTimeout(200);
 ok('登録画面が開く',await p.evaluate(()=>document.getElementById('cpolModal')?.classList.contains('open')&&/ONE/.test(document.getElementById('cpolTitle').textContent)),null);
 await p.fill('#cpolText','Booking cancelled within 6 days prior to CY cut-off: USD 100. Contact cs@one-line.com / 03-1234-5678');
 await p.click('[data-a="ai"]');await p.waitForTimeout(400);
 const sent=await p.evaluate(()=>window.__ai);
 ok('AI には readCancel で送り、メールアドレス・電話は伏せる',sent&&sent.action==='readCancel'&&!/cs@one-line/.test(sent.text)&&/<mail>/.test(sent.text)&&/<tel>/.test(sent.text),sent);
 const ed=await p.evaluate(()=>({rows:[...document.querySelectorAll('.cpol-etable tbody tr')].map(tr=>[...tr.querySelectorAll('input')].map(i=>i.value)),sum:document.getElementById('cpolSum').value,scope:document.getElementById('cpolScope').value,eff:document.getElementById('cpolEff').value,notes:document.getElementById('cpolNotes').value,tag:!!document.querySelector('.cpol-step .cpol-ai')}));
 ok('AI の下書きが表・ひとこと・範囲・適用日・注意点に入り、🤖 の印が付く',ed.rows.length===2&&ed.rows[1][1]==='USD 200 / 本'&&ed.rows[1][2]==='リーファーは USD 300'&&/7 日前/.test(ed.sum)&&ed.scope==='輸出 FCL'&&ed.eff==='2026-12-01'&&ed.notes==='電話は不可'&&ed.tag,ed);
 if(process.env.SHOT){await p.screenshot({path:path.join(process.env.SHOT,'登録画面'+(W<600?'-スマホ':'')+'.png')});}
 // 人が直す
 await p.fill('.cpol-etable tbody tr:nth-child(1) input[data-k="fee"]','USD 120 / 本');
 await p.click('.cpol-addrow');await p.waitForTimeout(100);
 ok('［＋ 行を追加］で行が増える',(await p.$$('.cpol-etable tbody tr')).length===3,null);
 await p.click('[data-a="save-ok"]');await p.waitForTimeout(500);
 const w=await p.evaluate(()=>window.__writes.filter(x=>x.t==='carrier_cancel_policies').pop());
 ok('［✓ 確かめて保存］で確認済みとして保存し、直した値・空の行は落とす',w&&w.op==='insert'&&w.row.status==='confirmed'&&w.row.confirmed_by==='a@b'&&w.row.summary.rows.length===2&&w.row.summary.rows[0].fee==='USD 120 / 本'&&w.row.carrier==='ONE'&&/cs@one-line/.test(w.row.source_text),w);
 ok('保存したら画面を閉じる',await p.evaluate(()=>!document.getElementById('cpolModal').classList.contains('open')),null);
 const one2=await tile('ONE');
 ok('保存した規定が ONE のカードに出る',/USD 120/.test(one2)&&/確認済み/.test(one2),one2);
 // 下書きで保存
 await p.click('#bmListWrap [data-cpol-id="p1"] [data-cpol="edit"]');await p.waitForTimeout(200);
 ok('［✎ 直す］で今の値が入った画面が開く',await p.evaluate(()=>document.querySelector('.cpol-etable input[data-k="fee"]').value==='USD 150 / 本'&&document.getElementById('cpolUrl').value==='https://example.com/msc'),null);
 await p.fill('#cpolUrl','javascript:alert(1)');
 await p.click('[data-a="save-ai"]');await p.waitForTimeout(300);
 ok('http(s) 以外の URL は保存しない',await p.evaluate(()=>document.getElementById('cpolModal').classList.contains('open')&&!window.__writes.some(x=>x.op==='update')),null);
 await p.fill('#cpolUrl','https://example.com/msc2');
 await p.click('[data-a="save-ai"]');await p.waitForTimeout(300);
 const u=await p.evaluate(()=>window.__writes.filter(x=>x.op==='update').pop());
 ok('［あとで確かめる］は「未確認」で保存する',u&&u.row.status==='ai'&&u.row.confirmed_by===null&&u.row.source_url==='https://example.com/msc2',u);
 // 履歴
 await p.click('#bmListWrap [data-cpol-id="p1"] [data-cpol="hist"]');await p.waitForTimeout(300);
 ok('［🕘 履歴］でだれが・いつ・何をしたかを出す',await p.evaluate(()=>/登録/.test(window.__confirm?.content?.innerText||'')&&/2026/.test(window.__confirm.content.innerText)),null);
 // 削除
 await p.click('#bmListWrap [data-cpol-id="p1"] [data-cpol="del"]');await p.waitForTimeout(300);
 ok('［🗑］は確認してから消す',await p.evaluate(()=>window.__confirm.danger===true&&window.__writes.some(x=>x.op==='delete')),null);
 // 見積の BOOKMARK 小窓
 await p.evaluate(()=>bmShowForCarrier('MSC',{currentTarget:document.querySelector('#bmListWrap')}));await p.waitForTimeout(700);
 const pop=await p.evaluate(()=>document.querySelector('.sv-bm-pop')?.innerText||'');
 ok('見積の「🔖 BOOKMARK」小窓にもキャンセル規定の要点が出る',/キャンセル規定/.test(pop)&&/USD 150/.test(pop),pop);
 ok('画面のエラーなし',errs.length===0,errs);
 if(process.env.SHOT){await p.keyboard.press('Escape');await p.evaluate(()=>{window.cpolLoad&&0;});const h=[...await p.$$('#bmListWrap .bm-tile')];if(h[0])await h[0].screenshot({path:path.join(process.env.SHOT,'会社カード'+(W<600?'-スマホ':'')+'.png')});}
 console.log((fail?'❌ ':'✅ ')+'NG '+fail);
 await b.close();srv.close();process.exit(fail?1:0);
})();
