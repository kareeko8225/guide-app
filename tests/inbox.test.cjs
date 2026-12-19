const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const E=require('../editor.js'),I=require('../inbox.js');
const ids=['dummy-a','dummy-b'],date='2026-01-02',path='self/dummy-a/vs/dummy-b.md';
const body='架空のメモ\n- **確認**',now=new Date('2026-01-01T01:02:03Z');
const item=I.proposal(body,...ids,now),source=item.stem+'.md';
function fixture(){
 const files={},calls=[],entries=new Map([[1,item]]);
 const queue={pending:()=>[...entries].filter(([,v])=>!v.sent),put:(k,v)=>entries.set(k,v)};
 const store={
  get:p=>files[p]||null,
  put(p,text,sha,message){
   assert.equal(sha,files[p]?.sha??null);
   calls.push(message);
   return files[p]={sha:String(calls.length),text};
  },
  remove(p,sha,message){
   assert.equal(sha,files[p].sha);calls.push(message);delete files[p];
  }
 };
 const remember=(p,r)=>files[p]=r;
 const flush=(online=true)=>I.flush(queue,store,()=>online,remember);
 const sort=(opts={})=>I.triage({source,record:files[source],path,id:'neutral',ids,date,
  records:files,store,inbox:store,remember,confirmDelete:()=>assert.fail(),...opts});
 return {files,queue,store,calls,flush,sort};
}
test('クイックメモ生成物・front matter・コミット',async()=>{
 const f=fixture();await f.flush();
 assert.deepEqual(Object.keys(f.files),[source]);
 assert.equal(f.files[source].text,fs.readFileSync(__dirname+'/samples/'+source,'utf8'));
 assert.deepEqual(I.parse(item.text),{schema:'1',kind:'proposal',lineage:'self',author:'me',
  self:ids[0],opp:ids[1],created:now.toISOString(),body,badge:'本人'});
 assert.deepEqual(f.calls,['add('+source+'): 架空のメモ']);
 const blank=I.proposal(body,'','',now);
 assert.match(blank.stem,/common-general$/);assert.equal(I.parse(blank.text).self,'*');
 assert.equal(I.parse(blank.text).opp,undefined);
 assert.throws(()=>I.proposal('## 節',...ids));
});
test('オフライン保留・復帰・同名でも上書きせず各1回',async()=>{
 const f=fixture();f.queue.put(2,item);f.queue.put(3,item);
 await f.flush(false);assert.equal(f.calls.length,0);
 await f.flush();await f.flush();
 assert.deepEqual(Object.keys(f.files),[source,item.stem+'-2.md',item.stem+'-3.md']);
 assert.equal(f.calls.length,3);
});
test('PUT 応答消失後も同じファイルを確認して送信済みにする',async()=>{
 const f=fixture(),put=f.store.put;
 f.store.put=(...args)=>{put(...args);throw Error('通信断');};
 await assert.rejects(f.flush(),/通信断/);await f.flush();
 assert.equal(f.calls.length,1);assert.equal(f.queue.pending().length,0);
});
test('対象節末尾の追記と updated 以外はバイト単位で維持',async()=>{
 const f=fixture();await f.flush();
 const before=E.template(path,ids,'active','2025-12-31').replace(/\n/g,'\r\n');
 f.files[path]={text:before,sha:'base'};
 await f.sort();
 const pos=E.getSection(before,'neutral').end;
 assert.equal(f.files[path].text,before.slice(0,pos).replace('2025-12-31',date)+body+'\r\n<!-- from: '+source+' -->\r\n'+before.slice(pos));
 assert.equal(f.files[source],undefined);
 assert.equal(f.calls.at(-1),'triage('+source+'): '+path+'#neutral');
});
test('新規 3a・共通 3b を作成し一覧から消える',async()=>{
 for(const [target,id] of [['self/dummy-a/guide.md','policy'],['self/_common/vs/dummy-b.md','other']]){
  const f=fixture();await f.flush();await f.sort({path:target,id});
  assert.deepEqual(Object.keys(f.files),[target]);
  assert.equal(E.sectionBody(f.files[target].text,id).split(body).length,2);
 }
});
test('削除失敗後は別の節を選んでも警告し、確認後は DELETE のみ',async()=>{
 const f=fixture();await f.flush();
 await assert.rejects(f.sort({inbox:{...f.store,remove(){throw Error('失敗');}}}),/失敗/);
 let warned;
 await f.sort({id:'other',confirmDelete:d=>{warned=d;return false;}});
 assert.equal(warned,path+'#neutral');assert.ok(f.files[source]);
 const count=f.calls.length;
 await f.sort({confirmDelete:()=>true});assert.equal(f.calls.length,count+1);
 assert.equal(f.files[path].text.split(body).length,2);
});
test('AI提案バッジと未採用データの分離',()=>{
 const ai=item.text.replace('lineage: self','lineage: ai').replace('author: me','author: muse');
 assert.equal(I.parse(ai).badge,'AI提案');
 assert.throws(()=>E.validate(ai,path,ids));
});
test('両方の書き込みガード',()=>{
 for(const p of ['collected/a.md','appendix/a.md','characters.json','archive/a.md','inbox/../a.md']){
  assert.throws(()=>I.guard(p));assert.throws(()=>E.pathInfo(p,ids));
 }
 assert.throws(()=>I.guard(path));assert.throws(()=>E.pathInfo(source,ids));
});
test('振り分けの競合は他節だけ1回再試行、同節では双方を返して保持',async()=>{
 for(const changed of ['other','neutral']){
  const f=fixture();await f.flush();
  const text=E.template(path,ids),base={text,sha:'old'};
  const latest={text:E.patch(text,path,ids,changed,'先行変更\n',date),sha:'new'};
  f.files[path]=latest;
  let attempts=0;
  const store={...f.store,put(p,t,sha,msg){
   attempts++;
   if(sha==='old')throw Object.assign(Error('競合'),{status:409});
   return f.store.put(p,t,sha,msg);
  }};
  const result=await f.sort({store,records:{[path]:base}});
  if(changed==='neutral'){
   assert.equal(result.status,'conflict');assert.equal(result.remote,'先行変更\n');
   assert.ok(result.local.includes(body));assert.ok(f.files[source]);assert.equal(attempts,1);
  }else{
   assert.equal(result.status,'done');assert.equal(attempts,2);
   assert.ok(f.files[path].text.includes('先行変更'));assert.ok(f.files[path].text.includes(body));
  }
 }
});
