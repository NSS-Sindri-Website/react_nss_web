'use strict';
const db=require('./firebase-rest.cjs'),d=require('./nss-domain.cjs'),sync=require('./production-sync.cjs');
const sql=require('./mysql-storage.cjs');
const collections=[...new Set([...sync.collections.filter(c=>!['serviceHoursSettings','migrationStatus'].includes(c)),'system','users','roleCredentials','invitations','audit','exportSnapshots','passwordResetLocks','contactRate'])];
let cached=null,pending=null,generation=0;
function invalidate(){generation++;cached=null;pending=null;}
const validBytes=v=>Number.isSafeInteger(v)&&v>=0;
function assets(rows){const media=new Map();let unknown=0;for(const r of rows){const v=r.data||{},id=v.publicId||v.assetId||r.id;if(media.has(id))continue;const bytes=validBytes(v.bytes)?v.bytes:validBytes(v.sourceBytes)?v.sourceBytes:null;media.set(id,bytes);if(bytes===null)unknown++;}return {media,unknown,bytes:[...media.values()].reduce((a,b)=>a+(b||0),0)};}
function sharedAssets(a,b){const both=[...a.media.keys()].filter(id=>b.media.has(id));return {count:both.length,bytes:both.reduce((n,id)=>n+(a.media.get(id)??b.media.get(id)??0),0)};}
async function measure(namespace){
 const breakdown=[],errors=[];let assetRows=[];
 if(process.env.NSS_DATA_BACKEND==='mysql'){try{const rows=await sql.send(namespace,'inventory',{},namespace==='prod'&&db.config().namespace!=='prod');for(const r of rows)if(r.collection_name!=='mysqlMigrationVerification')breakdown.push({collection:r.collection_name,documents:Number(r.documents),bytes:Number(r.bytes)});}catch{errors.push('database inventory');}try{assetRows=namespace!==db.config().namespace?await db.listFromNamespace('prod','assets'):await db.list('assets');}catch{errors.push('assets');}}else for(let i=0;i<collections.length;i+=4){await Promise.all(collections.slice(i,i+4).map(async c=>{try{const rows=namespace!==db.config().namespace?await db.listFromNamespace('prod',c):await db.list(c);if(c==='assets')assetRows=rows;breakdown.push({collection:c,documents:rows.length,bytes:rows.reduce((n,x)=>n+Buffer.byteLength(JSON.stringify(x.data),'utf8'),0)});}catch{errors.push(c)}}))}
 breakdown.sort((a,b)=>a.collection.localeCompare(b.collection));
 const cloud=assets(assetRows),firebase={documents:breakdown.reduce((n,x)=>n+x.documents,0),bytes:breakdown.reduce((n,x)=>n+x.bytes,0),complete:errors.length===0,breakdown,unavailable:errors};
 return {firebase,cloud,cloudComplete:!errors.includes('assets')};
}
async function diagnostics(actor){
 d.requirePermission(actor,'storageRead');const current=db.config().namespace;d.invariant(['uat','prod'].includes(current),'Invalid storage namespace',403);
 // Retry failed or incomplete provider quota measurements sooner; retain request coalescing.
 if(cached&&Date.now()-cached.timestamp<(cached.result.accountUsage?.percent==null?30000:300000))return cached.result;if(pending)return pending;
 const started=generation;const request=(async()=>{const [uat,prod,marker,accountUsage]=await Promise.all([current==='uat'?measure('uat'):null,measure('prod'),(current==='uat'?db.getFromNamespace('prod','system','productionReady'):db.get('system','productionReady')).catch(()=>null),require('./cloudinary.cjs').usage()]);const shared=uat?sharedAssets(uat.cloud,prod.cloud):null;const format=x=>({firebase:x.firebase,cloudinary:{trackedAssets:x.cloud.media.size,knownOriginalBytes:x.cloud.bytes,unknownSizeAssets:x.cloud.unknown,complete:x.cloudComplete&&x.cloud.unknown===0}});const result={backend:process.env.NSS_DATA_BACKEND==='mysql'?'MySQL':'Firebase',checkedAt:new Date().toISOString(),productionInitialized:marker?.data?.ready===true,uat:uat?format(uat):null,prod:format(prod),sharedMedia:shared,accountUsage};if(started===generation)cached={timestamp:Date.now(),result};return result;})().finally(()=>{if(pending===request)pending=null});pending=request;return pending;
}
module.exports={assets,sharedAssets,diagnostics,collections,invalidate};
