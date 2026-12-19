/* Round 5: lossless self memo editing, independent of DOM / transport. */
(function(root){'use strict';
const GUIDE=['policy','approach','combos','kill','recovery','my-weakness','practice'];
const VS=['threats','weakness','edgeguard','defense','neutral','other'];
const LABEL={policy:'基本方針',approach:'差し込み・牽制',combos:'％帯別コンボと締め',kill:'撃墜の作り方',recovery:'復帰と崖上がりの型','my-weakness':'自分の弱点とカバー',practice:'練習課題',threats:'警戒すべき主力技・行動',weakness:'弱点・隙',edgeguard:'復帰阻止の狙い方',defense:'ガードや被弾時の注意点',neutral:'基本の立ち回り方針',other:'その他'};
const ECHO={samus:['サムス','ダークサムス'],peach:['ピーチ','デイジー'],marth:['マルス','ルキナ'],roy:['ロイ','クロム'],pit:['ピット','ブラックピット'],simon:['シモン','リヒター']};
const own=(obj,k)=>Object.prototype.hasOwnProperty.call(obj,k);
function pathInfo(path,ids){
 const m=/^self\/([a-z0-9-]+|_common)\/(?:guide\.md|vs\/([a-z0-9-]+)\.md)$/.exec(path);
 if(!m||m[0]!==path||(!m[2]&&m[1]==='_common')|| (m[1]!=='_common'&&!ids.includes(m[1])) || (m[2]&&!ids.includes(m[2]))) throw Error('書き込み範囲外または未知のID: '+path);
 return {self:m[1],opp:m[2],order:m[2]?VS:GUIDE};
}
function lines(text){let a=[],r=/[^\r\n]*(?:\r\n|\n|\r|$)/g,m;while((m=r.exec(text))&&m[0])a.push({start:m.index,end:r.lastIndex,raw:m[0].replace(/\r\n$|[\r\n]$/,'')});return a;}
function scan(text){
 const a=lines(text), fm=Object.create(null), fields=Object.create(null), sections=[];
 if(!a.length||a[0].raw.replace(/^\uFEFF/,'').trim()!=='---')throw Error('front matter がありません');
 let i=1;for(;i<a.length&&a[i].raw.trim()!=='---';i++){
  const l=a[i],m=/^([\w-]+):([ \t]*)(.*)$/.exec(l.raw);if(!m){if(!l.raw.trim()||/^\s*#/.test(l.raw))continue;throw Error('不正な front matter');}
  if(own(fm,m[1]))throw Error('front matter 重複');
  const v=/^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|.*?)([ \t]+#.*|[ \t]*)$/.exec(m[3]);
  if(!v)throw Error('不正な front matter 値');
  fm[m[1]]=v[1].replace(/^(['"])(.*)\1$/,'$2');fields[m[1]]={start:l.start+m[1].length+1+m[2].length,end:l.start+m[1].length+1+m[2].length+v[1].length,raw:v[1]};
 }
 if(i===a.length)throw Error('front matter 未終了');
 const headEnd=a[i].end;let fence=null;
 for(i++;i<a.length;i++){
  const l=a[i],f=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(l.raw);
  if(fence){if(f&&f[1][0]===fence[0]&&f[1].length>=fence.length&&!f[2].trim())fence=null;continue;}
  if(f){fence=f[1];continue;}
  const h=/^ {0,3}##[ \t]+(\S.*?)\s*$/.exec(l.raw);if(!h)continue;
  const n=a[++i],m=n&&/^\s*<!--\s*id\s*:\s*([a-z0-9-]+)\s*-->\s*$/.exec(n.raw);
  if(!m||sections.some(s=>s.id===m[1]))throw Error('節ID欠落または重複');
  if(sections.length)sections[sections.length-1].end=l.start;
  sections.push({id:m[1],heading:h[1],headingStart:l.start,start:n.end,end:text.length,header:text.slice(l.start,n.end)});
 }
 if(fence)throw Error('閉じていないコードフェンス');
 for(const s of sections)s.body=text.slice(s.start,s.end);
 return {fm,fields,sections,headEnd,eol:(text.match(/\r\n|\n|\r/)||['\n'])[0]};
}
function validate(text,path,ids){const p=pathInfo(path,ids),s=scan(text),f=s.fm;
 if(!f.schema||f.lineage!=='self'||f.kind!=='memo'||f.self!==p.self||!f.updated|| (p.opp?(f.opp!==p.opp||!['active','no-diff'].includes(f.state)):own(f,'opp')||own(f,'state')))throw Error('ファイルの front matter とパスが不一致');
 let last=-1;for(const x of s.sections){let n=p.order.indexOf(x.id);if(n<0&&!/^x-[a-z0-9-]+$/.test(x.id))throw Error('許可されない節ID: '+x.id);if(n>=0){if(n<=last)throw Error('固定節順の違反');last=n;}}
 return s;
}
function echoBody(opp){return own(ECHO,opp)?ECHO[opp].map(n=>'### 対'+n+'\n\n').join(''):'';}
function template(path,ids,state='active',date='2026-12-17'){
 const p=pathInfo(path,ids);if(!['active','no-diff'].includes(state))throw Error('不正な状態');
 return ['---','schema: 1','lineage: self','kind: memo','self: '+p.self,...(p.opp?['opp: '+p.opp,'state: '+state]:[]),'updated: '+date,'---','',...p.order.map(id=>'## '+LABEL[id]+'\n<!-- id: '+id+' -->\n'+(id==='practice'?'<!-- 追記例: YYYY-MM-DD｜取り組み中／できた｜課題・結果 -->\n':p.opp&&state==='active'?echoBody(p.opp):'')+'\n')].join('\n');
}
function getSection(text,id){return scan(text).sections.find(s=>s.id===id);}
function visibleBody(body){return body.replace(/<!--[\s\S]*?-->/g,'').replace(/^\s*### 対[^\r\n]*$/gm,'').trim();}
function recorded(text){if(!text)return false;const s=scan(text);return s.fm.state==='no-diff'||s.sections.some(x=>visibleBody(x.body));}
function sectionBody(text,id){return getSection(text,id)?.body??null;}
function checkBody(body){if(typeof body!=='string')throw Error('本文が不正');let fence=null;for(const l of lines(body)){let f=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(l.raw);if(fence){if(f&&f[1][0]===fence[0]&&f[1].length>=fence.length&&!f[2].trim())fence=null;continue;}if(f){fence=f[1];continue;}if(/^ {0,3}##[ \t]+\S/.test(l.raw)||/^\s*<!--\s*id\s*:/.test(l.raw))throw Error('本文内では ### 以下の小見出しを使ってください');}if(fence)throw Error('コードフェンスを閉じてください');}
function patch(text,path,ids,id,body,date,heading){
 const p=pathInfo(path,ids),s=validate(text,path,ids);if(!p.order.includes(id)&&!/^x-[a-z0-9-]+$/.test(id))throw Error('許可されない節ID');
 checkBody(body);const old=s.sections.find(x=>x.id===id);if(old&&old.body===body)return text;
 if(s.fm.state==='no-diff')throw Error('差分なしファイルは本文編集できません');
 if(id==='practice'&&old&&!body.startsWith(old.body))throw Error('練習課題は追記のみです');
 if(id==='practice'&&body!==old?.body&&!/^\d{4}-\d{2}-\d{2}｜(?:取り組み中|できた)｜/.test(body.slice(old?.body.length||0).trimStart()))throw Error('追記は YYYY-MM-DD｜取り組み中 または できた｜内容 の形式で入力してください');
 let next;if(old){if(old.end<text.length&&body&&!/[\r\n]$/.test(body))body+=s.eol;
  if(old.start===old.end&&old.start===text.length&&!/[\r\n]$/.test(text)&&body)body=s.eol+body;
  next=text.slice(0,old.start)+body+text.slice(old.end);
 }else{const rank=p.order.indexOf(id),after=s.sections.find(x=>p.order.indexOf(x.id)>rank&&rank>=0);const pos=after?after.headingStart:text.length;const title=LABEL[id]||heading||id;if(/[\r\n]/.test(title)||!title.trim())throw Error('不正な見出し');if(pos&&!/[\r\n]$/.test(text.slice(0,pos)))throw Error('末尾改行がないため他節を保持したまま追加できません');const prefix='';next=text.slice(0,pos)+prefix+'## '+title+s.eol+'<!-- id: '+id+' -->'+s.eol+body+(body&&!/[\r\n]$/.test(body)?s.eol:'')+text.slice(pos);}
 if(next===text)return text;
 const u=s.fields.updated, quote=/^['"]/.test(u.raw)?u.raw[0]:'';next=next.slice(0,u.start)+quote+date+quote+next.slice(u.end);validate(next,path,ids);return next;
}
function conflict(latest,base,id,body){return {status:'conflict',latest,base,remote:latest?sectionBody(latest.text,id):null,local:body};}
async function save({store,path,ids,id,base,body,date,heading,summary='メモを更新',online=true,canRetry=()=>true}){
 pathInfo(path,ids);if(!base||!base.sha)throw Error('元shaがありません');const before=sectionBody(base.text,id);const next=patch(base.text,path,ids,id,body,date,heading);if(next===base.text)return {status:'unchanged',record:base};if(!online)throw Error('オフライン：下書きのみ保存しました');
 const message='edit('+path+'#'+id+'): '+summary.replace(/[\r\n]/g,' ').trim();
 let firstError;try{return {status:'saved',record:await store.put(path,next,base.sha,message)};}catch(e){if(![409,422].includes(e.status))throw e;firstError=e;}
 const latest=await store.get(path);if(!latest)return conflict(null,base,id,body);if(latest.sha===base.sha)throw firstError;
 validate(latest.text,path,ids);const remote=sectionBody(latest.text,id);
 if(!canRetry(latest)||remote!==before||getSection(latest.text,id)?.header!==getSection(base.text,id)?.header||scan(latest.text).fm.state!==scan(base.text).fm.state)return conflict(latest,base,id,body);
 const merged=patch(latest.text,path,ids,id,body,date,heading);
 if(merged===latest.text)return {status:'unchanged',record:latest};
 try{return {status:'saved',record:await store.put(path,merged,latest.sha,message),retried:true};}catch(e){if(![409,422].includes(e.status))throw e;const newest=await store.get(path);if(newest&&newest.sha===latest.sha)throw e;return conflict(newest,base,id,body);}
}
async function create({store,path,ids,state='active',date,online=true}){pathInfo(path,ids);if(!online)throw Error('オフライン：新規作成はできません');const text=template(path,ids,state,date);if(await store.get(path))throw Error('既存ファイルがあります。同期してください');return store.put(path,text,null,'edit('+path+'#'+(path.endsWith('/guide.md')?'policy':'threats')+'): '+(state==='no-diff'?'差分なしを作成':'テンプレートを作成'));}
const api={checkBody,GUIDE,VS,LABEL,ECHO,pathInfo,scan,validate,template,getSection,sectionBody,visibleBody,recorded,patch,save,create,echoBody};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.GuideEditor=api;
})(typeof window==='undefined'?globalThis:window);
