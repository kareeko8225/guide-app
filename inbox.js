(function(root){
'use strict';
const E=typeof module==='undefined'?root.GuideEditor:require('./editor.js');

function allowed(path){
 return /^inbox\/\d{8}-\d{6}-[a-z0-9-]+-[a-z0-9-]+\.md$/.test(path);
}
function guard(path){
 if(!allowed(path))throw Error('inbox 書き込み範囲外');
}
function parse(text){
 const {fm,headEnd}=E.scan(text),body=text.slice(headEnd);
 if(fm.schema!=='1'||fm.kind!=='proposal'||!['self','ai'].includes(fm.lineage)||
    !['me','muse','codex','chatgpt'].includes(fm.author)||!fm.self||
    !Number.isFinite(Date.parse(fm.created))||!body.trim())throw Error('メモの形式が不正です');
 E.checkBody(body);
 return {...fm,body,badge:fm.lineage==='ai'?'AI提案':'本人'};
}
function proposal(body,self,opp,now=new Date()){
 const created=now.toISOString();
 const stamp=created.slice(0,19).replace(/[-:]/g,'').replace('T','-');
 const stem='inbox/'+stamp+'-'+(self||'common')+'-'+(opp||'general');
 guard(stem+'.md');
 const text=['---','schema: 1','lineage: self','kind: proposal','author: me',
  'self: '+(self||'"*"'),...(opp?['opp: '+opp]:[]),'created: '+created,'---',body].join('\n');
 parse(text);
 return {stem,text};
}

// Persist the candidate before PUT. A lost response must retry the same path.
async function flush(queue,store,online,remember){
 for(const [key,item] of await queue.pending()){
  if(!online())break;
  const {stem,text}=item;
  const summary=Array.from(parse(text).body.trim().split(/[\r\n]/)[0]).slice(0,20).join('');
  for(let n=item.n||1;;n++){
   const path=stem+(n===1?'':'-'+n)+'.md';
   guard(path);
   let rec=await store.get(path);
   if(rec){
    if(n!==item.n||rec.text!==text)continue;
   }else{
    await queue.put(key,{...item,n});
    try{rec=await store.put(path,text,null,'add('+path+'): '+summary);}
    catch(err){
     if(![409,422].includes(err.status))throw err;
     if(!await store.get(path))throw err;
     continue;
    }
   }
   await queue.put(key,{sent:path});
   await remember(path,rec);
   break;
  }
 }
}
function marker(source){return '<!-- from: '+source+' -->';}
function previous(records,source){
 for(const [path,rec] of Object.entries(records)){
  if(!path.startsWith('self/')||!rec.text.includes(marker(source)))continue;
  const section=E.scan(rec.text).sections.find(s=>s.body.includes(marker(source)));
  if(section)return path+'#'+section.id;
 }
}
async function triage({source,record,path,id,ids,date,records,store,inbox,remember,confirmDelete}){
 guard(source);
 E.pathInfo(path,ids);
 if(!record?.sha||(await inbox.get(source))?.sha!==record.sha)throw Error('メモが変更されました。再同期してください');
 const note=parse(record.text);
 let dest=previous(records,source);
 // A previous PUT can have succeeded without returning a response.
 const current=await store.get(path);
 if(current)dest=previous({[path]:current},source)||dest;
 if(!dest){
  let base=records[path]||current;
  if(!base){
   base=await E.create({store,path,ids,date});
   await remember(path,base);
  }

  const old=E.sectionBody(base.text,id)||'', eol=E.scan(base.text).eol;
  const sep=old&&!/[\r\n]$/.test(old)?eol:'';
  const body=old+sep+note.body+(/[\r\n]$/.test(note.body)?'':eol)+marker(source)+eol;
  const result=await E.save({store,path,id,ids,base,body,date,summary:'inbox から追記',canRetry:latest=>!latest.text.includes(marker(source))});
  if(result.status==='conflict')return result;
  await remember(path,result.record);
  dest=path+'#'+id;

 }else if(!confirmDelete(dest))return {status:'cancelled'};
 await inbox.remove(source,record.sha,'triage('+source+'): '+dest);
 return {status:'done'};
}
const api={allowed,guard,parse,proposal,flush,triage,previous};
if(typeof module!=='undefined')module.exports=api;else root.GuideInbox=api;
})(globalThis);
