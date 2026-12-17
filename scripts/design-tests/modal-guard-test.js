// 入力中の窓（モーダル）が勝手に閉じないこと（js/modal-guard.js・stats.js の新規登録の確認）
//   node scripts/design-tests/modal-guard-test.js     （THEME=1 で Industry・W=390 でスマホ幅）
const { chromium } = (()=>{try{return require('playwright-core')}catch(e){return require('playwright')}})();
const http=require('http'),fs=require('fs'),path=require('path');
const out=[];const ok=(n,c,x)=>{const l=(c?'PASS ':'FAIL ')+n+(c?'':' → '+JSON.stringify(x));out.push(l);console.log(l);};
(async()=>{
 const root=path.resolve(__dirname,'..','..');
 const srv=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(q.url.split('?')[0]));if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});fs.createReadStream(f).pipe(r);}).listen(0);
 await new Promise(r=>srv.on('listening',r));
 const URL=`http://127.0.0.1:${srv.address().port}/${encodeURIComponent('フォワーダー支援')}/index.html`;
 const b=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
 const W=+process.env.W||1400;
 const ctx=await b.newContext({viewport:{width:W,height:W<600?800:1000},locale:'ja-JP',hasTouch:W<600});
 if(process.env.THEME) await ctx.addInitScript(()=>{try{localStorage.setItem('forwarderTheme_v1',JSON.stringify({site:true,doc:true}))}catch(e){}});
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(8000);
 await p.goto(URL);await p.waitForTimeout(2500);
 const wait=ms=>p.waitForTimeout(ms);
 const isOpen=()=>p.evaluate(()=>!!document.getElementById('masterNewModal'));
 const open=async()=>{await p.evaluate(()=>{document.querySelectorAll('.confirm-overlay').forEach(x=>x.remove());if(document.getElementById('masterNewModal'))window.statsMasterCloseRegister();window.statsMasterToggleRegister();});await wait(300);};
 const corner=async()=>{await p.mouse.click(6,6);await wait(300);};   // 外側（暗い所）
 const hintShown=()=>p.evaluate(()=>{const h=document.querySelector('.mg-hint');return !!h&&h.isConnected&&h.style.opacity!=='0';});

 await open();ok('新規登録の窓が開く',await isOpen());
 ok('窓の外側は暗い背景として見分けられる',await p.evaluate(()=>window.modalGuard.isBackdrop(document.getElementById('masterNewModal'))));
 await corner();ok('何も入力していなければ、外側を押すと今までどおり閉じる',!(await isOpen()));

 await open();await p.locator('#masterNewValue').pressSequentially('ABC 物流');await wait(100);
 await corner();ok('入力したあとは、外側を押しても閉じない',await isOpen());
 ok('「入力中なので閉じませんでした」の案内が出る',await hintShown());
 ok('入力した文字は残っている',(await p.inputValue('#masterNewValue'))==='ABC 物流');
 await p.focus('#masterNewValue');await p.keyboard.press('Escape');await wait(300);
 ok('入力したあとは、Esc でも閉じない',await isOpen());

 // ✕ を押すと確かめる
 await p.click('#masterNewModal .md-modal-close');await wait(300);
 ok('入力したあとに ✕ を押すと「捨てて閉じますか？」と聞く',await p.evaluate(()=>!!document.querySelector('.confirm-overlay')&&/捨てて閉じ/.test(document.querySelector('.confirm-overlay').textContent)));
 await p.locator('.confirm-overlay button',{hasText:'入力にもどる'}).click();await wait(300);
 ok('［入力にもどる］なら窓も入力も残る',await isOpen()&&(await p.inputValue('#masterNewValue'))==='ABC 物流');
 await p.click('#masterNewModal .master-new-cancel');await wait(300);
 ok('［キャンセル］でも確かめる',await p.evaluate(()=>!!document.querySelector('.confirm-overlay')));
 await p.locator('.confirm-overlay button',{hasText:'捨てて閉じる'}).click();await wait(300);
 ok('［捨てて閉じる］で閉じる',!(await isOpen()));

 // 入力を消して元に戻したら、外側で閉じる
 await open();await p.locator('#masterNewValue').pressSequentially('X');await p.keyboard.press('Backspace');await wait(100);
 await corner();ok('入力を消して空に戻したら、外側で閉じる（入力中ではない）',!(await isOpen()));
 await open();await p.click('#masterNewModal .md-modal-close');await wait(300);
 ok('何も入力していなければ ✕ はすぐ閉じる（確認なし）',!(await isOpen())&&!(await p.evaluate(()=>!!document.querySelector('.confirm-overlay'))));

 // 文字をなぞって選び、外で離す
 await open();await p.fill('#masterNewValue','');
 const r=await p.locator('#masterNewValue').boundingBox();
 await p.mouse.move(r.x+10,r.y+r.height/2);await p.mouse.down();await p.mouse.move(6,6,{steps:5});await p.mouse.up();await wait(300);
 ok('窓の中で押し始めて外で離しても閉じない（文字の選択など）',await isOpen());

 // 日本語の変換中の Esc
 await p.evaluate(()=>{const i=document.getElementById('masterNewValue');i.focus();i.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true,isComposing:true}));});await wait(200);
 ok('日本語の変換中の Esc では閉じない',await isOpen());
 await p.evaluate(()=>{const i=document.getElementById('masterNewValue');i.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'あ'}));i.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));});await wait(200);
 ok('変換を終えた直後に届く Esc（Mac の Safari など）でも閉じない',await isOpen());
 await wait(300);await p.focus('#masterNewValue');await p.keyboard.press('Escape');await wait(300);
 ok('何も入力していなければ、ふつうの Esc では閉じる',!(await isOpen()));

 // 続けて登録で欄が空に戻ったら、入力中ではなくなる
 await open();await p.locator('#masterNewValue').pressSequentially('Y');
 await p.evaluate(()=>{document.getElementById('masterNewValue').value='';window.modalGuard.reset(document.getElementById('masterNewModal'));});
 ok('reset で入力中ではなくなる',!(await p.evaluate(()=>window.modalGuard.isDirty(document.getElementById('masterNewModal')))));
 await p.evaluate(()=>window.statsMasterCloseRegister());

 // ほかの窓（リンク集の追加）にも効く
 const bmOpen=()=>p.evaluate(()=>document.getElementById('bmAddModal').classList.contains('open'));
 await p.evaluate(()=>openAddBmModal());await wait(400);
 if(await bmOpen()){
  await corner();ok('ほかの窓（リンク集の追加）：未入力なら外側で閉じる',!(await bmOpen()));
  await p.evaluate(()=>openAddBmModal());await wait(400);
  const inp=p.locator('#bmAddModal input[type=text], #bmAddModal input:not([type]), #bmAddModal input[type=url]').first();
  await inp.click();await inp.pressSequentially('テスト');await wait(100);
  await corner();ok('ほかの窓（リンク集の追加）：入力したら外側で閉じない',await bmOpen());
  await p.evaluate(()=>document.getElementById('bmAddModal').classList.remove('open'));await wait(200);
  await p.evaluate(()=>openAddBmModal());await wait(400);
  await corner();ok('閉じて開き直した窓は、前の入力を「入力中」に数えない',!(await bmOpen()),await p.evaluate(()=>[...document.querySelectorAll('#bmAddModal input')].map(i=>[i.value,i.defaultValue])));
 } else ok('リンク集の追加の窓が開く',false,null);

 // 確認画面（uiConfirm）は対象外：外側を押すと「やめる」
 await p.evaluate(()=>{window.__r='x';uiConfirm({title:'テスト'}).then(v=>window.__r=v);});await wait(300);
 await corner();ok('確認画面は今までどおり外側で「やめる」',await p.evaluate(()=>window.__r===false));

 // マウスの横の「戻る」ボタン・ページを離れるときの確認
 await open();
 const side=await p.evaluate(()=>{const r={};['mousedown','mouseup','auxclick'].forEach(t=>{const e=new MouseEvent(t,{button:3,bubbles:true,cancelable:true});document.getElementById('masterNewValue').dispatchEvent(e);r[t]=e.defaultPrevented;});return r;});
 ok('窓を開いている間は、マウスの「戻る」ボタンを止める',side.mousedown&&side.mouseup&&side.auxclick,side);
 const bu0=await p.evaluate(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;});
 ok('何も入力していなければ、ページを離れるときの確認は出さない',!bu0);
 await p.locator('#masterNewValue').pressSequentially('Z社');
 const bu1=await p.evaluate(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;});
 ok('入力中の窓があるままページを離れようとすると、確認を出す',bu1);
 await p.evaluate(()=>window.statsMasterCloseRegister());await wait(200);
 const side2=await p.evaluate(()=>{const e=new MouseEvent('mouseup',{button:3,bubbles:true,cancelable:true});document.body.dispatchEvent(e);return e.defaultPrevented;});
 ok('窓を閉じたあとは、マウスの「戻る」ボタンは今までどおり',!side2);

 ok('JS エラーなし',!errs.length,errs);
 const fails=out.filter(l=>l.startsWith('FAIL')).length;console.log('\nFAIL='+fails);await b.close();srv.close();process.exit(fails?1:0);
})();
