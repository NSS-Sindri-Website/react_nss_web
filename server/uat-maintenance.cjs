'use strict';
// UAT-only business-data maintenance. Native SQL atomically checks target versions and consumes
// a single-use challenge authorized by fresh Firebase password reauthentication.
const crypto=require('node:crypto'),db=require('./firebase-rest.cjs'),sync=require('./production-sync.cjs');
const {invariant,DomainError}=require('./nss-domain.cjs');
const collections=Object.freeze(sync.collections.filter(c=>!['serviceHoursSettings','migrationStatus'].includes(c)));
const AUTH='uatMaintenanceAuth',ttl=120000,phrases=Object.freeze({clear:'CLEAR UAT BUSINESS DATA',sync:'SYNC PRODUCTION TO UAT'});
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
const uidKey=digest;
const normalize=email=>email.trim().toLowerCase();
function authorize(a){
 invariant(process.env.VERCEL_ENV==='preview'&&process.env.NSS_DATA_NAMESPACE==='uat'&&process.env.NSS_DATA_BACKEND==='mysql'&&db.config().namespace==='uat','Maintenance is restricted to isolated MySQL UAT',403);
 invariant(a?.active===true&&a?.roles?.includes('super_admin')&&(a.baseRoles||a.roles).includes('super_admin')&&a.verifiedEmail===true&&a.authType!=='role'&&typeof a.uid==='string'&&a.uid.length>0&&typeof a.email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email),'Only the verified-email Super Admin can maintain UAT',403);
 invariant(Number.isSafeInteger(a.authTime)&&a.authTime>0&&a.authTime<=Math.floor(Date.now()/1000),'Sign in again using your verified Firebase account',403);
}
function operationOf(v){invariant(v&&Object.hasOwn(phrases,v.operation),'Invalid UAT maintenance operation');return v.operation;}
function requestMatches(v,op){invariant(v.confirmation===phrases[op],'Type the exact maintenance confirmation phrase');invariant(typeof v.fingerprint==='string'&&/^[a-f0-9]{64}$/.test(v.fingerprint),'A fresh preview is required');}
async function nativeReady(){try{const h=await db.uatMaintenanceHealth();return h?.database==='uat'&&h.backend==='mysql'&&h.schema===1&&h.uatMaintenanceVersion===2;}catch{return false;}}
async function requireReady(){invariant(await nativeReady(),'Atomic UAT database maintenance gateway is not configured',503);}
async function plan(op){
 if(op==='sync')invariant((await db.getFromNamespace('prod','system','productionReady'))?.data?.ready===true,'Production database is not initialized and verified',409);
 const result=[];
 for(let i=0;i<collections.length;i+=5)result.push(...await Promise.all(collections.slice(i,i+5).map(async collection=>{
  const [source,target]=await Promise.all([op==='sync'?db.listFromNamespace('prod',collection):Promise.resolve([]),db.list(collection)]);
  return {collection,target,diff:sync.diff(source,target)};
 })));
 const expected=result.map(x=>({collection:x.collection,records:x.target.map(r=>[r.id,r.updateTime]).sort((a,b)=>a[0].localeCompare(b[0]))}));
 const count=result.reduce((n,x)=>n+x.diff.counts.add+x.diff.counts.update+x.diff.counts.remove,0);
 invariant(count<=5000&&expected.reduce((n,x)=>n+x.records.length,0)<=5000,'UAT dataset exceeds safe maintenance limit. Request a reviewed maintenance window.',413);
 return {result,expected,count,fingerprint:sync.digest({operation:op,collections:result.map(x=>[x.collection,x.diff.fingerprint])})};
}
function summary(op,p){return {operation:op,source:op==='sync'?'prod':null,destination:'uat',collections:p.result.map(x=>({collection:x.collection,...x.diff.counts})),fingerprint:p.fingerprint,confirmationPhrase:phrases[op],sharedCloudinary:true,physicalMediaDeletion:false};}
async function preview(a,v){authorize(a);const op=operationOf(v),p=await plan(op);return {...summary(op,p),reauthAvailable:await nativeReady()};}
async function challenge(a,v){
 authorize(a);const op=operationOf(v);requestMatches(v,op);await requireReady();
 invariant(typeof v.reauthToken==='string'&&v.reauthToken.length>0&&v.reauthToken.length<12000,'Reauthenticate with your Firebase password',403);
 const id=uidKey(a.uid),old=await db.get(AUTH,id);
 invariant(!old||Date.now()-Number(old.data.issuedAt||0)>=15000,'Wait 15 seconds before requesting another confirmation',429);
 // Only the existing IdentityToolkit token lookup validates token identity; never trust decoded
 // claims from a request without successful provider validation of that exact token first.
 const fresh=await db.verifyIdToken(v.reauthToken),proofHash=digest(v.reauthToken);
 invariant(fresh.uid===a.uid&&fresh.verifiedEmail===true&&typeof fresh.email==='string'&&normalize(fresh.email)===normalize(a.email),'Reauthenticate using the same verified Super Admin account',403);
 const authTime=fresh.authTime;
 invariant(fresh.authProvider==='password'&&Number.isSafeInteger(authTime)&&authTime>a.authTime&&authTime<=Math.floor(Date.now()/1000)&&Date.now()-authTime*1000<ttl,'Fresh password verification required. Sign in again to confirm.',403);
 invariant(!old||old.data.proofHash!==proofHash&&Number(old.data.authTime||0)<authTime,'This verification has already been used. Reauthenticate again.',403);
 const p=await plan(op);invariant(p.fingerprint===v.fingerprint,'Production or UAT changed since preview. Preview again.',409);invariant(p.count>0,'No maintenance changes required',409);
 const t=Date.now(),expiresAt=authTime*1000+ttl;
 invariant(expiresAt>t,'Verification expired. Reauthenticate again.',403);
 const record={uid:a.uid,email:normalize(a.email),operation:op,fingerprint:p.fingerprint,challengeId:crypto.randomUUID(),status:'pending',issuedAt:t,expiresAt,authTime,sessionAuthTime:a.authTime,proofHash};
 await db.commit([old?db.replace(AUTH,id,record,old.updateTime):db.create(AUTH,id,record)]);
 return {challengeId:record.challengeId,expiresIn:Math.floor((expiresAt-t)/1000)};
}
async function apply(a,v){
 authorize(a);const op=operationOf(v);requestMatches(v,op);await requireReady();
 invariant(typeof v.challengeId==='string'&&/^[0-9a-f-]{36}$/.test(v.challengeId),'A fresh password confirmation is required',403);
 const id=uidKey(a.uid),row=await db.get(AUTH,id),r=row?.data;
 invariant(r?.status==='pending'&&r.uid===a.uid&&r.email===normalize(a.email)&&r.sessionAuthTime===a.authTime&&r.challengeId===v.challengeId&&r.operation===op&&r.fingerprint===v.fingerprint&&r.expiresAt>Date.now(),'Invalid or expired verification. Reauthenticate again.',403);
 const p=await plan(op);invariant(p.fingerprint===v.fingerprint,'Production or UAT changed since preview. Preview and authenticate again.',409);invariant(p.count>0,'No maintenance changes required',409);
 const businessWrites=[];
 // All Cloudinary bytes are preserved. Only UAT business records and their media references change.
 for(const {collection,diff:d} of p.result)businessWrites.push(...d.additions.map(x=>db.create(collection,x.id,x.data)),...d.updates.map(x=>db.replace(collection,x.id,x.data,d.target.get(x.id).updateTime)),...d.removals.map(x=>db.remove(collection,x.id,x.updateTime)));
 const consumedAt=Date.now();invariant(consumedAt<r.expiresAt,'Verification expired. Reauthenticate again.',403);
 const consumed=db.replace(AUTH,id,{...r,status:'consumed',consumedAt},row.updateTime);
 const receipt=await db.commitUatMaintenance([...businessWrites,consumed],p.expected,op,p.fingerprint);
 invariant(receipt?.maintenanceVerified===true&&receipt.businessWrites===businessWrites.length&&receipt.writeResults?.length===businessWrites.length+1,'Unable to verify maintenance receipt. Preview again before retrying.',503);
 require('./storage-usage.cjs').invalidate();
 return {...summary(op,p),completed:true,physicalMediaDeleted:0};
}
module.exports={collections,phrases,preview,challenge,apply,plan,authorize};
