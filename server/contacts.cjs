'use strict';
const crypto=require('node:crypto'),db=require('./firebase-rest.cjs'),d=require('./nss-domain.cjs');
const {invariant,cleanText,DomainError}=d;
const matrixAccess=require('./role-access-matrix.cjs');
const now=()=>new Date().toISOString(),hash=value=>crypto.createHash('sha256').update(value).digest('hex');
function active(actor){invariant(actor?.active===true&&Array.isArray(actor.roles)&&actor.roles.some(r=>d.ROLES.includes(r)),'Access denied',403);d.requirePermission(actor,'contacts');}
function canDelete(actor){return actor.roles.some(r=>['president','super_admin','vice_president'].includes(r))}
function normalize(v){
 invariant(v&&typeof v==='object'&&!Array.isArray(v),'Invalid contact');
 const name=cleanText(v.name??'',120,true),number=cleanText(v.number??'',40,true),email=cleanText(v.email??'',254,true).toLowerCase(),message=cleanText(v.message??'',4000,true);
 invariant(/^[+0-9() .-]+$/.test(number)&&number.replace(/\D/g,'').length>=7&&number.replace(/\D/g,'').length<=15,'Enter a valid phone number');
 invariant(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Enter a valid email address');
 return {name,number,email,message};
}
async function submit(v,clientKey){
 // Honeypot and bounded input; no public read or record ID returned.
 if(typeof v.website==='string'&&v.website.trim())return {success:true};
 const data=normalize(v),id=crypto.randomUUID(),at=now(),bucket=Math.floor(Date.now()/3600000);
 const rateId=hash('contact:'+String(clientKey||'unknown').slice(0,200));
 for(let retry=0;retry<3;retry++){
  const previous=await db.get('contactRate',rateId),count=previous?.data.bucket===bucket?previous.data.count:0;
  invariant(count<5,'Too many messages. Please try again later.',429);
  const rate={bucket,count:count+1,updatedAt:at};
  try{await db.commit([previous?db.replace('contactRate',rateId,rate,previous.updateTime):db.create('contactRate',rateId,rate),db.create('contacts',id,{...data,createdAt:at,updatedAt:at,source:'website',deleted:false})]);return {success:true};}
  catch(e){if(e.status!==409||retry===2)throw e;}
 }
}
async function list(actor){active(actor);return (await db.list('contacts')).filter(x=>!x.data.deleted).map(x=>({...x.data,id:x.id,version:x.data.contentVersion||x.updateTime})).sort((a,b)=>String(b.createdAt||b.updatedAt).localeCompare(String(a.createdAt||a.updatedAt)));}
async function markRead(v,actor){
 active(actor);invariant(typeof v.id==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(v.id),'Invalid contact ID');invariant(typeof v.read==='boolean','Invalid read status');
 for(let attempt=0;attempt<3;attempt++){const x=await db.get('contacts',v.id);invariant(x&&!x.data.deleted,'Contact not found',404);if(Boolean(x.data.read)===v.read)return {id:x.id,read:v.read,version:x.data.contentVersion||x.updateTime};try{matrixAccess.requireAccess(actor,'contacts','write');await db.commit([db.replace('contacts',x.id,{...x.data,contentVersion:x.data.contentVersion||x.updateTime,read:v.read,readAt:v.read?now():null},x.updateTime)]);const saved=await db.get('contacts',x.id);return {id:x.id,read:Boolean(saved.data.read),version:saved.data.contentVersion||saved.updateTime}}catch(e){if(e.status!==409||attempt===2)throw e;}}
}
async function prepare(action,v,actor){
 active(actor);invariant(['contactEdit','contactDelete'].includes(action),'Invalid contact action');
 if(action==='contactDelete')invariant(canDelete(actor),'Only President, Super Admin or Vice President may request deletion',403);
 invariant(typeof v.id==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(v.id),'Invalid contact ID');
 const reason=cleanText(v.reason??'',500,true),x=await db.get('contacts',v.id);
 invariant(x&&!x.data.deleted,'Contact not found',404);invariant(typeof v.version==='string'&&v.version===(x.data.contentVersion||x.updateTime),'Contact changed; refresh and review again',409);
 const at=now(),data=action==='contactEdit'?normalize(v.data):null;
 const next=action==='contactDelete'?{deleted:true,source:x.data.source,createdAt:x.data.createdAt||null,updatedAt:at,deletedBy:actor.uid,deletedAt:at,reason}:{...x.data,...data,legacyNeedsReview:false,contentVersion:crypto.randomUUID(),updatedAt:at,updatedBy:actor.uid};
 const payload={id:x.id,version:x.data.contentVersion||x.updateTime,reason,...(data?{data}:{})};
 const entry={action:action==='contactEdit'?'contact_edit':'contact_delete',target:'contacts',targetId:x.id,uid:actor.uid,name:actor.name,at,reason};
 return {payload,description:(action==='contactEdit'?'Edit contact: ':'Delete contact: ')+reason,writes:[db.replace('contacts',x.id,next,x.updateTime),...(actor.roles.includes('super_admin')?[]:[db.create('audit',crypto.randomUUID(),entry)])]};
}
const pushChars='-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
function legacyDate(key){if(typeof key!=='string'||key.length!==20)return null;let n=0;for(const c of key.slice(0,8)){const i=pushChars.indexOf(c);if(i<0)return null;n=n*64+i;}return n>=Date.UTC(2010,0,1)&&n<=Date.now()+86400000?new Date(n).toISOString():null;}
function legacyRecord(record){if(!record||typeof record!=='object'||Array.isArray(record))return null;const keys=['name','number','email','message'];if(!keys.some(k=>typeof record[k]==='string'))return null;const data=Object.fromEntries(keys.map(k=>[k,typeof record[k]==='string'?record[k]:'']));if(Object.values(data).some(v=>v.length>10000))return null;try{return {...normalize(data),legacyNeedsReview:false}}catch{return {...data,legacyNeedsReview:true}}}
async function importLegacy(actor,cursor=null,provided){
 active(actor);invariant(actor.roles.includes('super_admin'),'Only Super Admin can import legacy contacts',403);
 invariant(db.config().namespace==='uat','Legacy import is restricted to UAT',403);
 const source=provided===undefined?await db.readLegacyContacts():provided;invariant(source===null||(typeof source==="object"&&!Array.isArray(source)),"Expected the exported contactus JSON object");invariant(provided===undefined||Buffer.byteLength(JSON.stringify(provided))<=1000000,"Contact export exceeds 1 MB");if(provided!==undefined)invariant(Object.keys(source||{}).length===0||Object.values(source).some(r=>legacyRecord(r)), "Export the contactus node, not the entire database");const all=Object.entries(source||{}).sort(([a],[b])=>a.localeCompare(b));invariant(all.length<=5000,'Legacy contacts exceed safe import limit',413);
 invariant(cursor===null||(typeof cursor==='string'&&cursor.length<=150),'Invalid import cursor');
 const remaining=all.filter(([key])=>cursor===null||key.localeCompare(cursor)>0),records=remaining.slice(0,100);
 let imported=0,existing=0,skipped=0,reviewRequired=0;const at=now();
 const checked=await Promise.all(records.map(async ([key,record])=>{const id='legacy-'+hash(key).slice(0,40);if(await db.get('contacts',id))return {existing:true};const data=legacyRecord(record);if(!data)return {skipped:true};return {id,data:{...data,createdAt:legacyDate(key),updatedAt:at,source:'legacy_rtdb',deleted:false}}}));
 const pending=[];for(const item of checked){if(item.existing)existing++;else if(item.skipped)skipped++;else {pending.push(item);if(item.data.legacyNeedsReview)reviewRequired++;}}
 if(pending.length){await db.commit(pending.map(item=>db.create('contacts',item.id,item.data)));imported=pending.length;}

 if(remaining.length<=records.length){const marker=await db.get('system','legacyContactsMigration'),data={complete:true,source:'legacy_rtdb',checkedAt:at,sourceRecords:all.length,unreadableRecords:all.filter(([,r])=>!legacyRecord(r)).length};await db.commit([marker?db.replace('system','legacyContactsMigration',data,marker.updateTime):db.create('system','legacyContactsMigration',data)]);}
 if(!actor.roles.includes('super_admin'))await db.commit([db.create('audit',crypto.randomUUID(),{action:'contact_import',target:'contacts',targetId:String(imported)+' imported',uid:actor.uid,name:actor.name,at:now(),imported,existing,skipped})]);
 return {imported,existing,skipped,reviewRequired,nextCursor:remaining.length>records.length?records.at(-1)[0]:null};
}
module.exports={normalize,submit,list,markRead,prepare,canDelete,legacyDate,importLegacy};
