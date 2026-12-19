// Run against a local server. External requests are intercepted.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const I=require('../inbox.js');
async function setup(t){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
 t.after(()=>browser.close());
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
 const p=await context.newPage();p.setDefaultTimeout(5000);
 const errors=[];
 p.on('pageerror',e=>errors.push(e));
 t.after(()=>assert.deepEqual(errors,[]));
 await p.route('https://**',r=>r.abort());
 await p.goto('http://localhost:8000/');
 await p.waitForSelector('#settingsPanel');
 return p;
}
async function quick(p){
 await p.click('#quick');
 await p.fill('#quickDialog textarea','オフラインの架空メモ');
 await p.getByText('メモを保存',{exact:true}).click();
}
test('端末モック・オフライン後送・振り分け・却下',async t=>{
 const p=await setup(t);
 await p.click('#navDummy');
 await p.locator('.card').nth(1).click();
 assert.equal(await p.isVisible('#inboxBtn'),false);
 await p.context().setOffline(true);
 await quick(p);
 await p.getByText(/後送待ち 1件/).first().waitFor();
 await p.context().setOffline(false);
 await p.waitForFunction(()=>!document.querySelector('#pending').textContent);
 await p.evaluate(()=>window.dispatchEvent(new Event('online')));
 await p.click('#editToggle');await p.click('#inboxBtn');
 assert.equal(await p.locator('#inboxPanel article').count(),1);
 assert.deepEqual(await p.locator('#inboxPanel article select').evaluateAll(nodes=>nodes.map(n=>n.value)),['dummy-a','dummy-b','threats']);
 await p.getByText('振り分け',{exact:true}).click();
 await p.waitForSelector('#inboxPanel article',{state:'detached'});
 await p.click('#navList');await p.locator('.card').nth(1).click();
 assert.equal((await p.innerText('#charPanel')).split('オフラインの架空メモ').length,2);
 await quick(p);await p.click('#inboxBtn');
 p.once('dialog',d=>d.dismiss());
 await p.getByText('却下',{exact:true}).click();
 assert.equal(await p.locator('#inboxPanel article').count(),1);
 p.once('dialog',d=>d.accept());
 await p.getByText('却下',{exact:true}).click();
 await p.waitForSelector('#inboxPanel article',{state:'detached'});
});
test('APIモック・AI提案の隔離・削除失敗後の確認',async t=>{
 const p=await setup(t);
 const item=I.proposal('架空AI本文','dummy-a','dummy-b');
 const source=item.stem+'.md',dest='self/dummy-a/vs/dummy-b.md';
 const files={'characters.json':JSON.stringify(require('../dummy-data/characters.json')),
  [source]:item.text.replace('lineage: self','lineage: ai').replace('author: me','author: codex')};
 const calls=[];
 let fail=true;
 await p.route('https://api.github.com/**',async r=>{
  const req=r.request(),url=new URL(req.url()),path=url.pathname.split('/contents/')[1];
  if(!path)return r.fulfill({json:{tree:Object.keys(files).map(path=>({type:'blob',sha:'initial',path}))}});
  if(req.method()==='GET')return files[path]?r.fulfill({json:{sha:'initial',encoding:'base64',content:Buffer.from(files[path]).toString('base64')}}):r.fulfill({status:404,json:{}});
  const data=req.postDataJSON();
  calls.push([req.method(),path,data.sha,data.message]);
  if(req.method()==='PUT'){
   files[path]=Buffer.from(data.content,'base64').toString();
   return r.fulfill({json:{content:{sha:'updated'}}});
  }
  if(fail){fail=false;return r.fulfill({status:409,json:{}});}
  delete files[path];return r.fulfill({json:{}});
 });
 await p.fill('#tokenInput','mock');await p.click('#saveTokenBtn');
 await p.locator('.card').nth(1).click();
 assert.doesNotMatch(await p.innerText('#charPanel'),/架空AI本文/);
 await p.click('#editToggle');await p.click('#inboxBtn');
 await p.getByText('AI提案',{exact:true}).waitFor();
 await p.getByText('振り分け',{exact:true}).click();
 await p.locator('#inboxPanel article .offline').waitFor();
 let warning;
 p.once('dialog',d=>{warning=d.message();return d.accept();});
 await p.getByText('振り分け',{exact:true}).click();
 await p.waitForSelector('#inboxPanel article',{state:'detached'});
 assert.match(warning,/取り込み済みの可能性/);
 assert.deepEqual(calls.map(c=>c.slice(0,3)),[['PUT',dest,undefined],['PUT',dest,'updated'],['DELETE',source,'initial'],['DELETE',source,'initial']]);
 assert.equal(calls.at(-1)[3],'triage('+source+'): '+dest+'#threats');
 assert.equal(files[dest].split('架空AI本文').length,2);
});
test('再起動後に IndexedDB から保留メモを1件だけ復元',async t=>{
 const p=await setup(t);
 await p.click('#navDummy');
 await p.context().setOffline(true);
 await quick(p);
 await p.getByText(/後送待ち/).first().waitFor();
 await p.close();
 const next=await p.context().newPage();
 next.setDefaultTimeout(5000);
 await next.context().setOffline(false);
 await next.goto('http://localhost:8000/');
 await next.click('#navDummy');await next.click('#editToggle');await next.click('#inboxBtn');
 assert.equal(await next.locator('#inboxPanel article').count(),1);
 await next.getByText('オフラインの架空メモ',{exact:true}).waitFor();
});
test('回5 ブラウザテスト全件',async t=>{
 const p=await setup(t);
 await p.goto('http://localhost:8000/tests/run.html');
 await p.waitForSelector('html[data-done=true]');
 assert.match(await p.innerText('#results'),/12\/12 PASS/);
});
