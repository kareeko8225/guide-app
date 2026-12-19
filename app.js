// app.js: 閲覧・self メモ編集。書き込みは editor.js と inbox.js の許可パスのみ。
// 外部への送信先は https://api.github.com のみ。ダミーデータは同一オリジンの相対パスで読む。
(function () {
'use strict';
var I = window.GuideInbox; var P = window.GuideParser; var E = window.GuideEditor;
var API_BASE = 'https://api.github.com';
var DEFAULT_REPO = 'kareeko8225/guide-data';
var DB_NAME = 'guide-app'; var STORE_SETTINGS = 'settings'; var STORE_CACHE = 'cache'; var STORE_META = 'meta';
var state = { repo: DEFAULT_REPO, token: '', mode: 'github', characters: [], files: {}, appendix: [], lastSync: null, offline: false, records: {}, edit: false, current: '', variant: '', page: 'list', target: null, busy: false, ready: false };
var $ = function (id) { return document.getElementById(id); };
function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function setStatus(msg, offline) { var s = $('statusBar'); s.textContent = msg; s.classList.toggle('offline', !!offline); }
// ---- IndexedDB ----
function openDb() { return new Promise(function (res, rej) { var r = indexedDB.open(DB_NAME, 2); r.onupgradeneeded = function () { var db = r.result; if (!db.objectStoreNames.contains(STORE_SETTINGS)) db.createObjectStore(STORE_SETTINGS); if (!db.objectStoreNames.contains(STORE_CACHE)) db.createObjectStore(STORE_CACHE); if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META); ['drafts','mock'].forEach(function(n){if(!db.objectStoreNames.contains(n))db.createObjectStore(n);}); }; r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
function idbGet(db, store, key) { return new Promise(function (res, rej) { var t = db.transaction(store, 'readonly'); var q = t.objectStore(store).get(key); q.onsuccess = function () { res(q.result); }; q.onerror = function () { rej(q.error); }; }); }
function idbPut(db, store, key, value) { return new Promise(function (res, rej) { var t = db.transaction(store, 'readwrite'); var q = t.objectStore(store).put(value, key); t.oncomplete = function () { res(); }; t.onabort = t.onerror = function () { rej(t.error || q.error); }; }); }
function idbDelete(db, store, key) { return new Promise(function (res, rej) { var t = db.transaction(store, 'readwrite'); var q = t.objectStore(store).delete(key); t.oncomplete = function () { res(); }; t.onabort = t.onerror = function () { rej(t.error || q.error); }; }); }
var dbPromise = null;
function getDb() { if (!dbPromise) dbPromise = openDb(); return dbPromise; }
// ---- GitHub API / cache ----
function scope() { return state.mode === 'dummy' ? 'dummy' : 'github:' + state.repo; }
function ids() { return state.characters.map(c=>c.id); }
function today() { let d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function apiError(status, detail) {
  var messages={401:'PAT が無効または期限切れです。接続設定から再入力／再発行してください。',403:'権限不足またはAPI制限です。Contents 読み書き・Metadata 読み取り、期限を確認し再入力／再発行してください。',404:'リポジトリ／ファイルが見つからないか、PAT の対象リポジトリ権限がありません。',409:'競合しました。',422:'GitHub が変更を拒否しました（sha競合または入力・権限・ブランチ設定）。'};
  var e=new Error('HTTP '+status+'：'+(messages[status]||'GitHub API エラー')+(detail?' '+detail:''));e.status=status;return e;
}
function ghFetch(path, options={}, missing=false, context={repo:state.repo,token:state.token}) {
  if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(context.repo)||context.repo.split('/').some(x=>x==='.'||x==='..'))return Promise.reject(Error('リポジトリ名が不正です'));
  var url=API_BASE+'/repos/'+context.repo+path;
  var headers={'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
  if(context.token)headers.Authorization='Bearer '+context.token;
  if(options.body)headers['Content-Type']='application/json';
  return fetch(url,{...options,headers,redirect:'error',cache:'no-store',credentials:'omit'}).then(async resp=>{
    if(resp.status===404&&missing)return null;
    if(!resp.ok){let detail='';try{detail=(await resp.json()).message||'';}catch(_){}throw apiError(resp.status,detail);}
    return resp.json();
  });
}
function decode(data){if(!data||data.encoding!=='base64'||typeof data.content!=='string'||!data.sha)throw Error('UTF-8ファイルを取得できません');return {sha:data.sha,text:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Uint8Array.from(atob(data.content.replace(/\s/g,'')),c=>c.charCodeAt(0)))};}
function encode(text){let bytes=new TextEncoder().encode(text),str='';for(let i=0;i<bytes.length;i+=8192)str+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(str);}
function contents(path){return '/contents/'+path.split('/').map(encodeURIComponent).join('/');}
async function ghGetText(path,sha){var db=await getDb(), key=scope()+':'+path,cached=await idbGet(db,STORE_CACHE,key);if(cached&&cached.sha===sha)return cached;var rec=decode(await ghFetch(contents(path)+'?ref=main'));await idbPut(db,STORE_CACHE,key,rec);return rec;}
async function restoreSnapshot(){let snap=await idbGet(await getDb(),STORE_META,scope()+':snapshot');if(!snap)return false;state.characters=snap.characters;state.files=snap.files;state.records=snap.records;state.lastSync=new Date(snap.lastSync);return true;}
async function snapshot(){await idbPut(await getDb(),STORE_META,scope()+':snapshot',{characters:state.characters,files:state.files,records:state.records,lastSync:(state.lastSync||new Date()).getTime()});}
async function loadFromGitHub(){
 state.ready=false; state.characters=[];state.files={};state.records={};state.offline=false;state.mode='github';setStatus('GitHub から同期しています…');
 try{
  let tree=await ghFetch('/git/trees/main?recursive=1');if(tree.truncated)throw Error('ファイル一覧が途中で切れました');
  let byPath=Object.fromEntries((tree.tree||[]).filter(x=>x.type==='blob').map(x=>[x.path,x.sha]));
  if(!byPath['characters.json'])throw Error('characters.json がありません');
  let chars=JSON.parse((await ghGetText('characters.json',byPath['characters.json'])).text).sort((a,b)=>a.order-b.order), keys=chars.map(c=>c.id);
  let wanted=Object.keys(byPath).filter(p=>{if(I.allowed(p))return true;if(/^collected\/(integrated|rizeas)\//.test(p))return keys.some(id=>p.endsWith('/'+id+'.md'));if(APPENDIX_FILES.some(a=>p==='appendix/'+a[0]))return true;try{E.pathInfo(p,keys);return true;}catch(_){return false;}});
  let files={},records={};for(let i=0;i<wanted.length;i+=12)await Promise.all(wanted.slice(i,i+12).map(async p=>{let rec=await ghGetText(p,byPath[p]);files[p]=rec.text;if(I.allowed(p)||p.startsWith('self/'))records[p]=rec;}));
  state.characters=chars;state.files=files;state.records=records;state.lastSync=new Date();await snapshot();state.ready=true;setStatus('同期しました（'+state.lastSync.toLocaleString('ja-JP')+'）。キャラ '+chars.length+' 体。');
 }catch(err){state.offline=true;if(!await restoreSnapshot())throw err;state.ready=true;setStatus('同期失敗：キャッシュ表示・保存停止。'+err.message,true);}
 await restoreSelection(); await sendPending();
}
function makeStore(inbox=false){
 const context={repo:state.repo,token:state.token}, keys=ids(), mock=state.mode==='dummy';
 function check(path){if(inbox)I.guard(path);else E.pathInfo(path,keys);}
 async function write(path,text,sha,message){
  check(path);
  const remove=text===null;
  if(remove){
   if(!inbox||!sha)throw Error('inbox と元shaが必要です');
  }else if(inbox){
   const f=I.parse(text);
   if(sha!==null||f.lineage!=='self'||f.author!=='me')throw Error('本人の新規メモのみ保存できます');
  }else E.validate(text,path,keys);
  if(mock){
   const db=await getDb();
   return new Promise((resolve,reject)=>{
    const tx=db.transaction('mock','readwrite'),os=tx.objectStore('mock'),q=os.get('files');
    let rec,err;
    q.onsuccess=()=>{
     const all=q.result||{};
     if((all[path]?.sha??null)!==sha){err=apiError(409);tx.abort();return;}
     if(remove)delete all[path];
     else all[path]=rec={text,sha:crypto.randomUUID(),message};
     os.put(all,'files');
    };
    tx.oncomplete=()=>resolve(rec);
    tx.onerror=tx.onabort=()=>reject(err||tx.error||Error('モック保存失敗'));
   });
  }
  if(context.repo!==DEFAULT_REPO)throw Error('書き込み先は '+DEFAULT_REPO+' に限定しています');
  if(!context.token)throw Error('PAT を再入力してください');
  if(!navigator.onLine||(state.offline&&(!inbox||remove)))throw Error('オフライン／同期失敗');
  const body={message,branch:'main'};
  if(!remove)body.content=encode(text);
  if(sha!==null){if(!sha)throw Error('元sha必須');body.sha=sha;}
  const data=await ghFetch(contents(path),{method:remove?'DELETE':'PUT',body:JSON.stringify(body)},false,context);
  if(remove)return;
  if(!data.content?.sha)throw Error('保存応答のshaがありません。同期して確認してください');
  return {text,sha:data.content.sha};
 }
 return {
  async get(path){
   check(path);
   if(mock)return (await idbGet(await getDb(),'mock','files'))?.[path]||null;
   const data=await ghFetch(contents(path)+'?ref=main',{},true,context);
   return data?decode(data):null;
  },
  put:write,
  remove:(path,sha,message)=>write(path,null,sha,message)
 };
}
async function remember(path,rec){state.records[path]=rec;state.files[path]=rec.text;if(state.mode==='github'){await idbPut(await getDb(),STORE_CACHE,scope()+':'+path,rec);await snapshot();}}
function online(){return navigator.onLine&&!state.offline&&state.ready;}
// ---- ダミーモード（トークンなし。架空キャラ3体） ----
function dummyFetch(path) {
  if (window.__DUMMY_FILES__ && window.__DUMMY_FILES__[path] != null) return Promise.resolve(window.__DUMMY_FILES__[path]);
  return fetch(path).then(function (r) { if (!r.ok) throw new Error('ダミーデータが読めません：' + path); return r.text(); });
}
function loadDummy() {
  setStatus('ダミーモードで表示しています（架空データ。GitHub には接続しません）。');
  state.mode = 'dummy'; state.characters = []; state.files = {}; state.records={}; state.offline = false; state.ready=false;
  return dummyFetch('dummy-data/characters.json').then(function (t) {
    state.characters = JSON.parse(t).slice().sort(function (a, b) { return a.order - b.order; });
    var paths = [];
    state.characters.forEach(function (ch) { paths.push('dummy-data/collected/integrated/' + ch.id + '.md'); paths.push('dummy-data/collected/rizeas/' + ch.id + '.md'); });
    ['dummy-data/appendix/appendix-1.md', 'dummy-data/appendix/appendix-2.md', 'dummy-data/appendix/appendix-3.md', 'dummy-data/appendix/integrated-context.md', 'dummy-data/appendix/rizeas-context.md'].forEach(function (p) { paths.push(p); });
    return Promise.all(paths.map(function (p) { return dummyFetch(p).then(function (t) { state.files[p] = t; }).catch(function () { state.files[p] = ''; }); }));
  }).then(async function () { state.records=await idbGet(await getDb(),'mock','files')||{}; state.ready=true; await restoreSelection(); await sendPending(); setStatus('ダミーモード（端末内モック保存・GitHub には接続しません）。'); });
}
function fileText(lineage, id) {
  var prefix = state.mode === 'dummy' ? 'dummy-data/' : '';
  return state.files[prefix + 'collected/' + lineage + '/' + id + '.md'] || '';
}
function appendixText(name) { var prefix = state.mode === 'dummy' ? 'dummy-data/' : ''; return state.files[prefix + 'appendix/' + name] || ''; }
// ---- 画面 ----
function showPanel(name) { if(name!=='inbox')$('inboxPanel').replaceChildren(); state.page=name; $('inboxPanel').hidden=name!=='inbox'; $('editorPanel').hidden=name!=='editor'; $('listPanel').hidden = name !== 'list'; $('charPanel').hidden = name !== 'char' && name !== 'guide'; $('appendixPanel').hidden = name !== 'appendix'; $('settingsPanel').hidden = name !== 'settings'; }
function badge(text, cls) { var s = el('span', 'badge ' + cls, text); return s; }
function renderList() { refreshToolbar();
  var q = $('searchInput').value || '';
  var grid = $('charGrid'); grid.innerHTML = '';
  var list = state.characters.filter(function (ch) { return P.matchesCharacter(ch, q); });
  $('charCount').textContent = list.length + ' / ' + state.characters.length + ' 体';
  if (!list.length) { grid.appendChild(el('p', 'hint', '該当するキャラがありません。')); return; }
  list.forEach(function (ch) {
    var b = el('button', 'card'); b.setAttribute('role', 'listitem');
    b.appendChild(el('span', 'no', 'No.' + ch.no));
    b.appendChild(el('div', 'name', ch.name));
    b.appendChild(el('div', 'alias', (ch.aliases || []).slice(0, 3).join(' / ')));
    var r = P.parseCharacterFile(fileText('rizeas', ch.id));
    var g = P.parseCharacterFile(fileText('integrated', ch.id));
    if (isLucina() && r.badges.unrecorded) b.appendChild(badge('りぜあす：未収録', 'b-empty'));
    else if (isLucina() && r.badges.totalUnconfirmed) b.appendChild(badge('りぜあす：確認できず ' + r.badges.totalUnconfirmed + '件', 'b-warn'));
    if (g.badges.totalUnconfirmed) b.appendChild(badge('統合版：確認できず ' + g.badges.totalUnconfirmed + '件', 'b-warn'));
    var memo=readMemo(vsPath(state.current,ch.id)); if(memo) b.appendChild(badge(memo.fm.state==='no-diff'?'差分なし':'自分メモあり',memo.fm.state==='no-diff'?'b-nodiff':'b-memo'));
    b.addEventListener('click', function () { renderCharacter(ch); });
    grid.appendChild(b);
  });
}
function sourceTable(src) {
  var wrap = el('div');
  if (src.rows.length) {
    var table = el('table', 'sources');
    var tr = el('tr'); ['媒体', 'タイトル', '投稿者', 'URL', '公開日メモ'].forEach(function (h) { tr.appendChild(el('th', null, h)); }); table.appendChild(tr);
    src.rows.forEach(function (r) {
      var row = el('tr');
      if (r.ok) {
        row.appendChild(el('td', null, r.medium)); row.appendChild(el('td', null, r.title)); row.appendChild(el('td', null, r.author));
        var td = el('td'); var a = el('a', null, '開く'); a.href = r.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; td.appendChild(a); row.appendChild(td);
        row.appendChild(el('td', null, r.date));
      } else { var td2 = el('td'); td2.colSpan = 5; td2.textContent = r.raw; row.appendChild(td2); }
      table.appendChild(row);
    });
    wrap.appendChild(table);
  }
  if (src.inSection.length) {
    wrap.appendChild(el('h4', null, '節内の出典（sources 節が空の場合などに他節から拾ったもの）'));
    var table2 = el('table', 'sources');
    var tr2 = el('tr'); ['媒体', 'タイトル', '投稿者', 'URL', '由来の節'].forEach(function (h) { tr2.appendChild(el('th', null, h)); }); table2.appendChild(tr2);
    src.inSection.forEach(function (r) {
      var row = el('tr');
      if (r.ok) { row.appendChild(el('td', null, r.medium)); row.appendChild(el('td', null, r.title)); row.appendChild(el('td', null, r.author)); var td = el('td'); var a = el('a', null, '開く'); a.href = r.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; td.appendChild(a); row.appendChild(td); row.appendChild(el('td', null, P.SECTION_LABELS[r.sectionId] || r.sectionId)); }
      else { var td2 = el('td'); td2.colSpan = 5; td2.textContent = r.raw; row.appendChild(td2); }
      table2.appendChild(row);
    });
    wrap.appendChild(table2);
  }
  src.notes.forEach(function (n) { wrap.appendChild(el('p', 'note', n)); });
  if (!src.rows.length && !src.inSection.length && !src.notes.length) wrap.appendChild(el('p', 'empty', '出典はありません。'));
  return wrap;
}
function sectionBlock(parsed, lineage, label, cls) {
  var box = el('div', 'block ' + cls);
  var head = el('h4'); head.appendChild(el('span', null, label + '　'));
  head.appendChild(badge(lineage === 'rizeas' ? 'りぜあす（ルキナ視点）' : '統合版', lineage === 'rizeas' ? 'b-rizeas' : 'b-integrated'));
  box.appendChild(head);
  return box;
}
function renderCharacter(ch) {
 state.target=ch;showPanel('char');refreshToolbar();let panel=$('charPanel');panel.innerHTML='';
 panel.append(el('h2',null,'No.'+ch.no+'　'+ch.name),btn('← 一覧に戻る',()=>{renderList();showPanel('list');}));
 let paths=[vsPath(state.current,ch.id),vsPath('_common',ch.id)],labels=['自分メモ（'+selfName(state.current)+'）','自分メモ（共通）'];
 let memos=paths.map(readMemo), r=P.parseCharacterFile(fileText('rizeas',ch.id)),g=P.parseCharacterFile(fileText('integrated',ch.id));
 if(state.edit){paths.forEach((p,i)=>{if(!p)return; if(!memos[i]){panel.append(btn(i?'共通メモを作る':'この相手の自分メモを作る',()=>createFile(p,'active')),btn(i?'共通：差分なし':'差分なし',()=>createFile(p,'no-diff')));}else if(memos[i].fm.state!=='no-diff'){panel.append(btn(labels[i]+'：追加節',()=>addCustom(p)));}});}
 memos.forEach((m,i)=>{if(m&&m.fm.state==='no-diff')panel.append(el('p','block memo','汎用の対策で十分（'+(i?'共通':selfName(state.current))+'）'));});
 if(isLucina()&&r.badges.unrecorded)panel.append(badge('りぜあす版：未収録（全節が空です）','b-empty'));
 let total=(isLucina()?r.badges.totalUnconfirmed:0)+g.badges.totalUnconfirmed;if(total)panel.append(badge('確認できず：合計 '+total+'件（本文のみ）','b-warn'));
 panel.append(btn('付録を見る',renderAppendix));
 let order=[...new Set([...P.SECTION_ORDER,...memos.flatMap(m=>m?m.sections.map(x=>x.id):[])])];
 order.forEach(sid=>{
  let rs=isLucina()?r.sections.find(s=>s.id===sid):null,gs=g.sections.find(s=>s.id===sid),ms=memos.map(m=>m&&m.fm.state==='active'?m.sections.find(s=>s.id===sid):null);
  if(!rs&&!gs&&!ms.some(x=>x&&(state.edit||E.visibleBody(x.body)))&&!(state.edit&&E.VS.includes(sid)&&memos.some(m=>m&&m.fm.state==='active')))return;
  let sec=el('section','section');sec.append(el('h3',null,E.LABEL[sid]||P.SECTION_LABELS[sid]||(ms.find(Boolean)||{}).heading||sid));
  ms.forEach((x,i)=>{if(memos[i]&&memos[i].fm.state==='active'&&(state.edit&&(E.VS.includes(sid)||x)||x&&E.visibleBody(x.body)))sec.append(memoBlock(paths[i],sid,x,labels[i]));});
  if(sid==='sources'){
   if(rs){let box=sectionBlock(r,'rizeas','りぜあす版の出典','rizeas');box.append(sourceTable(r.sources));sec.append(box);}
   if(gs){let box=sectionBlock(g,'integrated','統合版の出典','integrated');box.append(sourceTable(g.sources));sec.append(box);}
  }else{[[rs,r,'rizeas'],[gs,g,'integrated']].forEach(([x,parsed,lineage])=>{if(!x)return;let box=sectionBlock(parsed,lineage,P.SECTION_LABELS[sid]||sid,lineage);if(P.isEmptySection(x))box.append(el('p','empty','（未記入）'));else box.append(markdown(x.text));let n=parsed.badges.perSection[sid]?.unconfirmed;if(n)box.append(badge('確認できず '+n+'件','b-warn'));if(state.edit&&paths[0]&&E.VS.includes(sid)&&(!memos[0]||memos[0].fm.state==='active'))box.append(btn('この節にメモ',()=>openEditor(paths[0],sid)));sec.append(box);});}
  panel.append(sec);
 });
 Object.keys(state.records).filter(p=>p.endsWith('/vs/'+ch.id+'.md')&&!paths.includes(p)).forEach(p=>{let m=readMemo(p);if(!m||!E.recorded(state.records[p].text))return;let d=el('details','section');d.append(el('summary',null,'他の自キャラ：'+selfName(m.fm.self)));if(m.fm.state==='no-diff')d.append(el('p',null,'汎用の対策で十分（'+selfName(m.fm.self)+'）'));else m.sections.filter(x=>E.visibleBody(x.body)).forEach(x=>d.append(memoBlock(p,x.id,x,x.heading)));panel.append(d);});
 window.scrollTo(0,0);
}
var APPENDIX_FILES = [['appendix-1.md', '付録1'], ['appendix-2.md', '付録2'], ['appendix-3.md', '付録3'], ['integrated-context.md', '統合版の背景'], ['rizeas-context.md', 'りぜあす版の背景']];
function renderAppendix() {
  if(state.busy)return; showPanel('appendix');
  var list = $('appendixList'); list.innerHTML = '';
  APPENDIX_FILES.forEach(function (pair) {
    var b = el('button', null, pair[1] + '（' + pair[0] + '）');
    b.addEventListener('click', function () {
      var view = $('appendixView'); view.innerHTML = '';
      view.appendChild(el('h3', null, pair[1]));
      var md = el('div', 'md'); md.innerHTML = P.renderMarkdown(appendixText(pair[0])); view.appendChild(md);
    });
    list.appendChild(b);
  });
}
// ---- Self guide / editor ----
function btn(label,fn){let b=el('button',null,label);b.type='button';b.addEventListener('click',()=>{if(state.busy)return;Promise.resolve().then(fn).catch(e=>{setStatus(e.message,true);});});return b;}
function markdown(text){let d=el('div','md');d.innerHTML=P.renderMarkdown(text);return d;}
function vsPath(self,opp){return self?'self/'+self+'/vs/'+opp+'.md':null;}
function guidePath(self){return self?'self/'+self+'/guide.md':null;}
function readMemo(path){if(!path||!state.records[path])return null;try{return E.validate(state.records[path].text,path,ids());}catch(e){return null;}}
function isLucina(){return state.current==='marth'&&state.variant==='lucina';}
function selfName(id){let c=state.characters.find(x=>x.id===id);return id==='_common'?'共通':(id===state.current&&id==='marth'?(isLucina()?'ルキナ':'マルス'):c?c.name:id||'未選択');}
async function restoreSelection(){let v=await idbGet(await getDb(),STORE_SETTINGS,scope()+':selection');state.current=v&&ids().includes(v.id)?v.id:ids().includes('marth')?'marth':ids()[0]||'';state.variant=v&&v.id===state.current?v.variant:state.current==='marth'?'lucina':'';refreshToolbar();}
async function selectSelf(value){let [id,variant='']=value.split(':');if(!ids().includes(id))return;state.current=id;state.variant=variant;await idbPut(await getDb(),STORE_SETTINGS,scope()+':selection',{id,variant});rerender();}
function refreshToolbar(){
 $('inboxBtn').hidden=!state.edit||!state.ready;
 $('quick').disabled=!state.ready||state.busy;
 let sel=$('selfSelect');sel.innerHTML='';state.characters.forEach(c=>{let options=c.id==='marth'?[['marth:marth','マルス'],['marth:lucina','ルキナ']]:[[c.id,c.name]];options.forEach(([v,n])=>{let opt=el('option',null,n+(state.records[guidePath(c.id)]?' ★':''));opt.value=v;sel.append(opt);});});sel.value=state.current==='marth'?'marth:'+(state.variant||'marth'):state.current;sel.disabled=!state.ready||state.busy;$('navGuide').disabled=!state.ready||state.busy;$('syncBtn').disabled=state.mode!=='github'||!state.token||state.busy;$('editToggle').textContent=state.edit?'編集モード → 閲覧':'閲覧モード → 編集';$('editToggle').setAttribute('aria-pressed',String(state.edit));$('modeLabel').textContent=state.mode==='dummy'?'ダミー：端末内モック（GitHub送信なし）':state.offline?'オフライン／同期失敗：保存停止':'GitHub：self/・inbox/';}
function rerender(){refreshToolbar();if(state.page==='inbox')showPanel('list');if(state.page==='char'&&state.target)renderCharacter(state.target);else if(state.page==='guide')renderGuide();else if(state.page==='editor'){returnFromEditor();}else renderList();}
function memoBlock(path,sid,s,label){let box=el('div','block memo');box.append(el('h4',null,label));if(s&&E.visibleBody(s.body))box.append(markdown(s.body));else if(state.edit)box.append(el('p','empty','（未記入）'));if(state.edit){box.append(btn(s?'この節を編集':'この節を作る',()=>openEditor(path,sid)));if(s&&sid!=='practice'&&E.visibleBody(s.body))box.append(btn('この節の本文を削除',()=>openEditor(path,sid,true)));}return box;}
function renderGuide(){showPanel('guide');refreshToolbar();let panel=$('charPanel'),path=guidePath(state.current),m=readMemo(path);panel.innerHTML='';panel.append(el('h2',null,selfName(state.current)+'：自キャラガイド'),btn('← 一覧に戻る',()=>{renderList();showPanel('list');}));if(!m){panel.append(el('p','hint','自キャラガイドはまだありません。'));if(state.edit&&path)panel.append(btn('自キャラ追加（選択中のキャラ）',()=>createFile(path,'active')));}else{let order=[...E.GUIDE,...m.sections.map(s=>s.id).filter(id=>!E.GUIDE.includes(id))];order.forEach(id=>{let x=m.sections.find(s=>s.id===id);let sec=el('section','section');sec.append(memoBlock(path,id,x,E.LABEL[id]||(x&&x.heading)||id));panel.append(sec);});if(state.edit)panel.append(btn('追加節を作る',()=>addCustom(path)));}
 panel.append(el('h3',null,'記入済みの相手別メモ'));state.characters.forEach(c=>{let p=vsPath(state.current,c.id),m=readMemo(p);if(!m||!E.recorded(state.records[p].text))return;let d=el('details','section');d.append(el('summary',null,c.name+(m.fm.state==='no-diff'?'：差分なし':'')),btn('相手ページを開く',()=>renderCharacter(c)));if(m.fm.state==='no-diff')d.append(el('p',null,'汎用の対策で十分（'+selfName(state.current)+'）'));else m.sections.filter(x=>E.visibleBody(x.body)).forEach(x=>d.append(memoBlock(p,x.id,x,x.heading)));panel.append(d);});}
async function lock(fn){if(state.busy)return;state.busy=true;let controls=[...document.querySelectorAll('button,select,input,textarea')].filter(x=>!x.disabled);controls.forEach(x=>x.disabled=true);try{return await fn();}finally{state.busy=false;controls.forEach(x=>x.disabled=false);refreshToolbar();}}
async function createFile(path,kind){if(!state.edit||!state.ready)return;if(!confirm((state.mode==='dummy'?'端末内モック':'GitHub')+' に新規ファイルを1件保存しますか？\n'+path))return;await lock(async()=>{let rec=await E.create({store:makeStore(),path,ids:ids(),state:kind,date:today(),online:online()});await remember(path,rec);setStatus((state.mode==='dummy'?'モック：':'GitHub：')+'作成しました。');});rerender();}
function addCustom(path){let slug=prompt('追加節ID（x- に続く英小文字・数字・ハイフン）','x-');if(!slug)return;if(!/^x-[a-z0-9-]+$/.test(slug))throw Error('節IDは x-<slug> 形式です');let m=readMemo(path);if(m&&m.sections.some(s=>s.id===slug))throw Error('既存の節IDです');let heading=prompt('見出し',slug);if(!heading)return;return openEditor(path,slug,false,heading);}
let session=null, draftQueue=Promise.resolve();
function draftKey(path,id){return scope()+':'+path+'#'+id;}
function normalized(s){return s.replace(/\r\n|\r/g,'\n');}
function putDraft(sess){let value={base:sess.base,input:sess.input,heading:sess.heading};draftQueue=draftQueue.catch(()=>{}).then(async()=>idbPut(await getDb(),'drafts',sess.key,value));return draftQueue;}
function dropDraft(sess){draftQueue=draftQueue.catch(()=>{}).then(async()=>idbDelete(await getDb(),'drafts',sess.key));return draftQueue;}
function returnFromEditor(){if(!session){renderList();showPanel('list');return;}let prev=session.from,ch=session.ch;session=null;if(prev==='guide')renderGuide();else if(ch)renderCharacter(ch);else{renderList();showPanel('list');}}
async function openEditor(path,id,clear=false,heading){if(!state.edit||!state.ready)return;let p=E.pathInfo(path,ids());if(!p.order.includes(id)&&!/^x-[a-z0-9-]+$/.test(id))throw Error('編集できない節');let key=draftKey(path,id);await draftQueue.catch(()=>{});let draft=await idbGet(await getDb(),'drafts',key);let base=draft?draft.base:state.records[path]||null;let source=base?base.text:E.template(path,ids(),'active',today());let old=E.sectionBody(source,id)||'';if(E.scan(source).fm.state==='no-diff')throw Error('差分なしのファイルは本文編集できません');let input=draft?draft.input:id==='practice'?'':normalized(old);if(clear){if(!confirm('この節の本文を空にします。保存するまでは反映しません。'))return;input='';}session={path,id,key,base,source,old,input,heading:draft?.heading||heading,from:state.page,ch:state.target};showPanel('editor');renderEditor(draft?'下書きを復元しました。':'');if(clear)await putDraft(session);}
function preserveEol(old,input,fallback){let raw=old.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g).filter(Boolean),a=raw.map(x=>x.replace(/\r\n$|[\r\n]$/,'')),end=raw.map(x=>(x.match(/\r\n$|[\r\n]$/)||[''])[0]);let b=input.split('\n'),prefix=0,suffix=0;while(prefix<Math.min(a.length,b.length)&&a[prefix]===b[prefix])prefix++;while(suffix<Math.min(a.length-prefix,b.length-prefix)&&a[a.length-1-suffix]===b[b.length-1-suffix])suffix++;return b.map((line,i)=>{if(i===b.length-1)return line;let j=i<prefix?i:i>=b.length-suffix?a.length-(b.length-i):i<a.length-suffix?i:-1;return line+(end[j]||fallback);}).join('');}
function actualBody(sess){if(sess.id==='practice'){if(!sess.input.trim())return sess.old;let sep=sess.old&&!/[\r\n]$/.test(sess.old)?E.scan(sess.source).eol:'';return sess.old+sep+sess.input.replace(/\n/g,E.scan(sess.source).eol)+E.scan(sess.source).eol;}if(sess.input===normalized(sess.old))return sess.old;return preserveEol(sess.old,sess.input,E.scan(sess.source).eol);}
function renderEditor(message){let sess=session,panel=$('editorPanel');panel.innerHTML='';panel.append(el('h2',null,'節の編集：'+(E.LABEL[sess.id]||sess.heading||sess.id)),el('p','hint',sess.path+'#'+sess.id+' ／ '+(state.mode==='dummy'?'端末内モック':'GitHub')),btn('← 戻る（下書きを保持）',returnFromEditor));if(sess.id==='practice'){panel.append(el('p','hint','過去の記録は変更できません。日付と状態を付けて追記します。'),markdown(sess.old));}
 let tabs=el('div','editor-tabs'),body=el('div','editor-columns'),ta=el('textarea'),preview=el('div','md preview'),note=el('p','hint',message||'入力は端末内の下書きに保存。GitHubへの保存はボタンのみ。');ta.value=sess.input;ta.setAttribute('aria-label','Markdown本文');ta.placeholder=sess.id==='practice'?today()+'｜取り組み中｜課題・結果':'Markdown本文（小見出しは ###）';preview.innerHTML=P.renderMarkdown(actualBody(sess));function tab(v){body.dataset.tab=v;}tabs.append(btn('入力',()=>tab('input')),btn('プレビュー',()=>tab('preview')));body.dataset.tab='input';body.append(ta,preview);panel.append(tabs,body,note);ta.addEventListener('input',()=>{sess.input=ta.value;preview.innerHTML=P.renderMarkdown(actualBody(sess));note.textContent='下書き保存中…';putDraft(sess).then(()=>note.textContent='下書きを端末内に保存しました。',e=>note.textContent='下書き保存失敗：'+e.message);});
 let echo=E.echoBody(E.pathInfo(sess.path,ids()).opp);if(echo&&sess.id!=='practice')panel.append(btn('エコー内訳小見出しを挿入',()=>{let existing=echo.split('\n').filter(x=>x&&!ta.value.split('\n').includes(x));if(!existing.length)return;ta.value+=(ta.value&&!ta.value.endsWith('\n')?'\n':'')+existing.join('\n\n')+'\n';ta.dispatchEvent(new Event('input'));}));if(sess.id==='practice')panel.append(btn('日付・状態の書式を挿入',()=>{ta.value+=(ta.value?'\n':'')+today()+'｜取り組み中｜';ta.dispatchEvent(new Event('input'));}));let summary=el('input');summary.type='text';summary.placeholder='コミット要約（省略可）';panel.append(summary,btn('保存',()=>saveEditor(summary.value||'メモを更新',note)),btn('下書きを破棄',async()=>{if(confirm('端末内の下書きを破棄しますか？')){await dropDraft(sess);returnFromEditor();}}));}
async function saveEditor(summary,note){let sess=session;if(!state.edit||!sess)return;try{await lock(async()=>{await putDraft(sess);if(!online())throw Error('オフライン／同期失敗：下書きのみ。再同期してください。');let store=makeStore(),body=actualBody(sess),date=today(),result;
 if(!sess.base){let fresh=await store.get(sess.path);if(fresh){showConflict(sess,{latest:fresh,remote:E.sectionBody(fresh.text,sess.id),local:body});return;}let text=E.patch(sess.source,sess.path,ids(),sess.id,body,date,sess.heading);if(text===sess.source&&!sess.heading){await dropDraft(sess);note.textContent='変更なし：コミットしません。';return;}try{let rec=await store.put(sess.path,text,null,'edit('+sess.path+'#'+sess.id+'): '+summary.replace(/[\r\n]/g,' '));result={status:'saved',record:rec};}catch(e){if(![409,422].includes(e.status))throw e;let latest=await store.get(sess.path);if(!latest)throw e;showConflict(sess,{latest,remote:E.sectionBody(latest.text,sess.id),local:body});return;}}
 else result=await E.save({store,path:sess.path,ids:ids(),id:sess.id,base:sess.base,body,date,heading:sess.heading,summary,online:true});
 if(result.status==='conflict'){showConflict(sess,result);return;}if(result.record&&result.status==='saved')await remember(sess.path,result.record);await dropDraft(sess);setStatus(result.status==='saved'?(state.mode==='dummy'?'モック保存完了（GitHub送信なし）':'GitHub に保存しました。')+(result.retried?'（他節の更新を保持して再試行）':''):'変更なし：PUTなし');returnFromEditor();});}catch(e){note.textContent=e.message;setStatus(e.message,true);}}
function showConflict(sess,result){let panel=$('editorPanel');panel.innerHTML='';panel.append(el('h2',null,'競合：自動上書きしません'),el('p','hint','両方を確認して選択してください。自分の本文を選んだ場合も、次の保存ボタンを押すまで書き込みません。'));let cols=el('div','conflict-columns');[['GitHub／モックの最新本文',result.remote],['自分の下書き',result.local]].forEach(([name,body])=>{let box=el('div','block');box.append(el('h3',null,name),el('pre',null,body===null?'（節またはファイルなし）':body));cols.append(box);});panel.append(cols);if(result.latest){let latest=result.latest;panel.append(btn('最新を採用（下書きを破棄）',async()=>{await remember(sess.path,latest);await dropDraft(sess);returnFromEditor();}));if(sess.id!=='practice'&&E.scan(latest.text).fm.state==='active'||sess.id!=='practice'&&!E.scan(latest.text).fm.opp){panel.append(btn('自分の本文を採用して編集に戻る',async()=>{sess.base=latest;sess.source=latest.text;sess.old=E.sectionBody(latest.text,sess.id)||'';sess.input=normalized(result.local);await putDraft(sess);renderEditor('最新shaに基づきます。保存はまだ行っていません。');}));}if(sess.id==='practice')panel.append(btn('最新記録に自分の追記を足す（確認して保存）',async()=>{sess.base=latest;sess.source=latest.text;sess.old=E.sectionBody(latest.text,sess.id)||'';await putDraft(sess);renderEditor('最新の記録を確認し、追記内容を確認してください。');}));}panel.append(btn('戻る（下書きを保持）',returnFromEditor));}

async function outbox(){
 const db=await getDb(),prefix=scope()+':pending:';
 return {
  put:(key,item)=>idbPut(db,STORE_META,key,item),
  add:item=>idbPut(db,STORE_META,prefix+Date.now()+':'+crypto.randomUUID(),item),
  async pending(){
   const keys=await new Promise((resolve,reject)=>{
    const q=db.transaction(STORE_META).objectStore(STORE_META).getAllKeys(IDBKeyRange.bound(prefix,prefix+'\uffff'));
    q.onsuccess=()=>resolve(q.result);
    q.onerror=()=>reject(q.error);
   });
   const entries=await Promise.all(keys.map(async k=>[k,await idbGet(db,STORE_META,k)]));
   return entries.filter(([,v])=>!v.sent);
  }
 };
}
async function sendPending(){
 const queue=await outbox();
 async function count(){
  const n=(await queue.pending()).length;
  $('pending').textContent=n?'（後送待ち '+n+'件）':'';
 }
 await count();
 try{
  const run=()=>I.flush(queue,makeStore(true),()=>navigator.onLine&&(state.mode==='dummy'||!!state.token),remember);
  if(navigator.locks)await navigator.locks.request('guide-inbox:'+scope(),run);
  else await run();
 }catch(e){setStatus('メモは端末に保留中です。'+e.message,true);}
 finally{await count();}
}
function resumePending(){
 if(state.busy){setTimeout(resumePending,500);return;}
 if(state.ready)lock(sendPending).then(()=>{if(state.page==='inbox')renderInbox();}).catch(e=>setStatus(e.message,true));
}
function fields(self,opp,triage){
 const box=el('div','memo-fields');
 function choice(title,empty,value){
  const label=el('label',null,title),select=el('select');
  select.add(new Option(empty,''));
  for(const ch of state.characters)select.add(new Option(ch.name,ch.id));
  select.value=ids().includes(value)?value:'';
  label.append(select);box.append(label);
  return select;
 }
 const mine=choice('自キャラ',triage?'共通':'不明',self);
 const enemy=choice('相手',triage?'なし（自キャラガイド）':'なし（general）',opp);
 return {box,mine,enemy};
}
function openQuick(){
 if(!state.ready||state.busy)return;
 const dialog=$('quickDialog'),input=el('textarea'),error=el('p');
 const opp=state.page==='char'?state.target.id:state.page==='editor'?E.pathInfo(session.path,ids()).opp:'';
 const {box,mine,enemy}=fields(state.current,opp,false);
 input.placeholder='対戦直後の気づき（Markdown）';
 input.setAttribute('aria-label','メモ本文');
 dialog.replaceChildren(el('h2',null,'クイックメモ'),input,box,error,
  btn('メモを保存',async()=>{
   try{
    await lock(async()=>{
     const item=I.proposal(input.value,mine.value,enemy.value);
     await (await outbox()).add(item);
     dialog.close();
     setStatus('メモを端末に保存しました。');
     await sendPending();
     if(state.page==='inbox')renderInbox();
    });
   }catch(e){if(dialog.open)error.textContent=e.message;else setStatus(e.message,true);}
  }),btn('キャンセル',()=>dialog.close()));
 dialog.showModal();input.focus();
}
function renderInbox(){
 if(!state.edit||!state.ready)return;
 showPanel('inbox');
 const panel=$('inboxPanel'),items=[];
 panel.replaceChildren(el('h2',null,'inbox ・ 未振り分け'));
 for(const [source,record] of Object.entries(state.records)){
  if(!I.allowed(source))continue;
  try{items.push({source,record,note:I.parse(record.text)});}
  catch(e){panel.append(el('p','hint',source+'：'+e.message));}
 }
 items.sort((a,b)=>Date.parse(b.note.created)-Date.parse(a.note.created));
 if(!items.length&&panel.children.length===1)panel.append(el('p','hint','振り分け待ちのメモはありません。'));
 for(const item of items)panel.append(inboxCard(item));
}
function inboxCard({source,record,note}){
 const card=el('article'),feedback=el('div'),section=el('select');
 const {box,mine,enemy}=fields(note.self,note.opp,true);
 const label=el('label',null,'節ID');
 label.append(section);box.append(label);
 const path=()=>enemy.value?vsPath(mine.value||'_common',enemy.value):guidePath(mine.value);
 function update(){
  section.replaceChildren();
  if(!path()){section.add(new Option('自キャラまたは相手を選択',''));return;}
  const fixed=E.pathInfo(path(),ids()).order;
  const extra=readMemo(path())?.sections.filter(s=>s.id.startsWith('x-'))||[];
  for(const id of fixed)section.add(new Option(E.LABEL[id]+' ('+id+')',id));
  for(const s of extra)section.add(new Option(s.heading+' ('+s.id+')',s.id));
 }
 mine.onchange=enemy.onchange=update;update();
 async function act(drop){
  if(!state.edit||state.page!=='inbox')return;
  feedback.replaceChildren();
  try{
   await lock(async()=>{
    if(!online())throw Error('オンラインで再同期してください');
    const inbox=makeStore(true);
    if(drop){
     if(!confirm('このメモを振り分けずに削除しますか？'))return;
     await inbox.remove(source,record.sha,'drop('+source+')');
    }else{
     if(!path()||!section.value)throw Error('自キャラまたは相手を選択してください');
     const dest=path();
     const result=await I.triage({source,record,path:dest,id:section.value,ids:ids(),date:today(),
      records:state.records,store:makeStore(),inbox,remember,
      confirmDelete:where=>confirm('取り込み済みの可能性があります。'+where+' に記録があります。追記せず inbox のみ削除しますか？')});
     if(result.status==='cancelled')return;
     if(result.status==='conflict'){
      feedback.append(el('h3',null,'競合 ・ 最新と追記案を確認してください'),
       el('strong',null,'最新'),el('pre',null,result.remote??'節なし'),
       el('strong',null,'追記案'),el('pre',null,result.local));
      if(result.latest){
       await remember(dest,result.latest);
       feedback.append(el('p',null,'もう一度振り分けると最新の本文に追記します。'));
      }
      return;
     }
    }
    delete state.records[source];delete state.files[source];
    renderInbox();
    if(state.mode==='github'){
     await idbDelete(await getDb(),STORE_CACHE,scope()+':'+source);
     await snapshot();
    }
   });
  }catch(e){feedback.append(el('p','status offline',e.message));}
 }
 card.append(badge(note.badge,'lineage'),el('span',null,' '+selfName(note.self==='*'?'_common':note.self)+' ／ '+(note.opp?selfName(note.opp):'相手なし')),
  el('small',null,' ・ '+new Date(note.created).toLocaleString('ja-JP')),el('pre',null,note.body),
  box,btn('振り分け',()=>act(false)),btn('却下',()=>act(true)),feedback);
 return card;
}

function bind() {
 $('quick').onclick=openQuick;
 $('inboxBtn').onclick=()=>{if(!state.busy)renderInbox();};
 window.addEventListener('online',resumePending);

  $('editToggle').addEventListener('click',()=>{if(state.busy)return;state.edit=!state.edit;rerender();});
  $('selfSelect').addEventListener('change',()=>{if(!state.busy)selectSelf($('selfSelect').value).catch(e=>setStatus(e.message,true));});
  $('navGuide').addEventListener('click',()=>{if(!state.busy&&state.ready)renderGuide();});
  $('syncBtn').addEventListener('click',()=>{if(!state.busy&&state.mode==='github'&&state.token)lock(loadFromGitHub).then(()=>{renderList();showPanel('list');}).catch(e=>setStatus(e.message,true));});
  $('navList').addEventListener('click', function () { if(!state.busy){renderList();showPanel('list');} });
  $('navAppendix').addEventListener('click', renderAppendix);
  $('navSettings').addEventListener('click', function () { if(!state.busy)showPanel('settings'); });
  $('navDummy').addEventListener('click', function () { lock(loadDummy).then(renderList).then(function () { showPanel('list'); }).catch(e=>setStatus(e.message,true)); });
  $('homeLink').addEventListener('click', function (ev) { ev.preventDefault(); if(!state.busy){renderList();showPanel('list');} });
  $('searchInput').addEventListener('input', renderList);
  $('dummyBtn').addEventListener('click', function () { lock(loadDummy).then(renderList).then(function () { showPanel('list'); }).catch(e=>setStatus(e.message,true)); });
  $('saveTokenBtn').addEventListener('click', function () {
    var repo = $('repoInput').value.trim() || DEFAULT_REPO;
    var token = $('tokenInput').value.trim();
    if (!token) { $('tokenState').textContent = 'トークンを入力してください。'; return; }
    if(state.busy)return; state.repo = repo; state.token = token; state.mode = 'github'; state.ready=false; state.offline=true;
    getDb().then(function (db) { return Promise.all([idbPut(db, STORE_SETTINGS, 'repo', repo), idbPut(db, STORE_SETTINGS, 'token', token)]); }).then(function () {
      $('tokenState').textContent = 'トークンを保存しました。読み込みます…';
      return lock(loadFromGitHub);
    }).then(function () { renderList(); showPanel('list'); $('tokenInput').value=''; $('tokenState').textContent = state.offline?'同期失敗：保存停止':'接続しました。'; }).catch(function (err) { setStatus('読み込みに失敗しました：' + err.message); $('tokenState').textContent = err.message; });
  });
  $('deleteTokenBtn').addEventListener('click', function () {
    if(state.busy)return;
    getDb().then(function (db) { return idbDelete(db, STORE_SETTINGS, 'token'); }).then(function () { state.token = ''; state.offline=true; $('tokenInput').value = ''; $('tokenState').textContent = 'トークンを削除しました。'; refreshToolbar(); });
  });
}
function init() {
  bind(); refreshToolbar();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) { navigator.serviceWorker.register('sw.js').catch(function () {}); }
  getDb().then(function (db) { return Promise.all([idbGet(db, STORE_SETTINGS, 'repo'), idbGet(db, STORE_SETTINGS, 'token'), idbGet(db, STORE_META, 'lastSync')]); }).then(function (vals) {
    if (vals[0]) { state.repo = vals[0]; $('repoInput').value = vals[0]; }
    if (vals[1]) { state.token = vals[1]; $('tokenState').textContent = '保存済みのトークンがあります（表示しません）。'; }
    if (state.token) { return lock(loadFromGitHub).then(function () { renderList(); showPanel('list'); }); }
    setStatus('初回は接続設定で fine-grained PAT を入力するか、ダミーモードでお試しください。');
    showPanel('settings');
  }).catch(function (err) { setStatus('初期化に失敗しました：' + err.message); showPanel('settings'); });
}
document.addEventListener('DOMContentLoaded', init);
})();
