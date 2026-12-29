'use strict';
// Never exposes document contents through HTTP responses. Only a verified NSS bootstrap administrator
// may start this temporary UAT migration. This module never mutates Firebase or production.
const db=require('./firebase-rest.cjs'),sql=require('./mysql-storage.cjs'),{digest}=require('./production-sync.cjs'),{invariant}=require('./nss-domain.cjs');
const control='mysqlMigrationVerification';
const iso=()=>new Date().toISOString();
function auth(actor){
 invariant(process.env.VERCEL_ENV==='preview'&&db.config().namespace==='uat'&&process.env.NSS_MYSQL_MIGRATION_ALLOWED==='true','Migration disabled',403);
 invariant(actor?.active&&actor.roles.includes('super_admin'),'Only Super Admin may migrate',403);
 invariant(process.env.NSS_DATA_BACKEND!=='mysql','Offline migration is disabled after cutover',409);
}
function snapshotTime(v){invariant(typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.now()-Date.parse(v)<50*60000&&Date.parse(v)<=Date.now(),'Snapshot expired; begin again',409);return v;}
const cleanSession=(collection,record)=>collection==='roleCredentials'?{...record,sessionHash:'',sessionExpires:0}:record;
const fingerprint=rows=>digest(rows.map(x=>[x.id,x.data]).sort((a,b)=>a[0].localeCompare(b[0])));
async function begin(actor){
 auth(actor);await sql.send('uat','health');const readTime=iso(),collections=await db.firestoreSnapshotCollections(readTime);
 invariant(collections.includes('users')&&collections.includes('volunteers')&&collections.includes('system'),'Source inventory incomplete; migration stopped',409);
 invariant(!collections.includes(control),'Reserved migration collection present',409);
 return {readTime,collections};
}
async function copy(actor,collection,readTime){
 auth(actor);snapshotTime(readTime);invariant(typeof collection==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(collection)&&collection!==control,'Invalid collection');
 const source=(await db.firestoreSnapshotCollection(collection,readTime)).map(x=>({...x,data:cleanSession(collection,x.data)}));
 const target=await sql.send('uat','list',{collection,max:20000});const existing=new Map(target.map(x=>[x.id,x]));const ids=new Set(source.map(x=>x.id));
 invariant(target.every(x=>ids.has(x.id)),'MySQL contains records absent from snapshot; stopped without deleting',409);
 const missing=[];
 for(const x of source){const prior=existing.get(x.id);if(prior)invariant(digest(prior.data)===digest(x.data),'MySQL record differs from snapshot; reconcile without overwrite',409);else missing.push({collection,id:x.id,kind:'create',data:x.data,version:null});}
 // Size-limited atomic batches; stable IDs allow exact retry, not duplicate insertion.
 let batch=[],bytes=0;for(const row of missing){const n=Buffer.byteLength(JSON.stringify(row));if(batch.length&&(bytes+n>4*1024*1024||batch.length>=350)){await sql.send('uat','commit',{writes:batch});batch=[];bytes=0;}batch.push(row);bytes+=n;}if(batch.length)await sql.send('uat','commit',{writes:batch});
 const actual=await sql.send('uat','list',{collection,max:20000});invariant(fingerprint(actual)===fingerprint(source),'Migration checksum mismatch',409);
 const prior=await sql.send('uat','get',{collection:control,id:collection}),entry={readTime,count:source.length,fingerprint:fingerprint(source),checkedAt:iso()};
 await sql.send('uat','commit',{writes:[{collection:control,id:collection,kind:prior?'replace':'create',version:prior?.updateTime||null,data:entry}]});
 return {collection,source:source.length,copied:missing.length,verified:actual.length,fingerprint:entry.fingerprint};
}
async function finalize(actor,readTime){
 auth(actor);snapshotTime(readTime);const names=await db.firestoreSnapshotCollections(readTime),markers=await sql.send('uat','list',{collection:control,max:100});
 const byId=new Map(markers.map(x=>[x.id,x.data]));const results=[];
 for(const collection of names){const marker=byId.get(collection);invariant(marker?.readTime===readTime,'Collection has not been verified at this snapshot: '+collection,409);const rows=await sql.send('uat','list',{collection,max:20000});invariant(fingerprint(rows)===marker.fingerprint,'Destination changed after copy: '+collection,409);results.push({collection,count:rows.length});}
 const inventory=await sql.send('uat','inventory');invariant(inventory.every(x=>x.collection_name===control||names.includes(x.collection_name)),'Unexpected destination collection',409);
 return {verified:true,readTime,collections:results,total:results.reduce((n,x)=>n+x.count,0),note:'Source must remain frozen through the final cutover.'};
}
// Verified migration manifest: persistent records are evidence of the snapshot, not a mutable count limit.
const requiredCutoverCollections=['assets','attendance','audit','events','gallery','legacyMemberReview','roleCredentials','system','users','volunteers'];
let readyUntil=0,readyPending;
async function assertUatCutover(){
 if(process.env.VERCEL_ENV!=='preview'||process.env.NSS_DATA_BACKEND!=='mysql')return;
 if(Date.now()<readyUntil)return;if(readyPending)return readyPending;
 readyPending=(async()=>{const markers=await sql.send('uat','list',{collection:control,max:100});const byId=new Map(markers.map(x=>[x.id,x.data]));const entries=requiredCutoverCollections.map(c=>byId.get(c));const snapshot=entries[0]?.readTime;
 invariant(snapshot&&entries.every(x=>x?.readTime===snapshot&&Number.isSafeInteger(x.count)&&x.count>0&&/^[a-f0-9]{64}$/.test(x.fingerprint)),'MySQL migration verification is incomplete; UAT is not ready',503);readyUntil=Date.now()+5*60000;})().finally(()=>{readyPending=null});return readyPending;
}
module.exports={begin,copy,finalize,fingerprint,cleanSession,assertUatCutover};
