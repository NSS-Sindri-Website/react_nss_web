'use strict';
const crypto=require('node:crypto'),db=require('./firebase-rest.cjs'),{invariant}=require('./nss-domain.cjs');
// Only business data. Sessions, credentials, invites, logs, rate limits and export snapshots are environment-specific.
const collections=Object.freeze(['assets','gallery','events','volunteers','notices','sponsors','hero','documents','banners','budgetCategories','ledger','attendance','volunteerService','serviceHoursSettings','migrationStatus','approvals','certificateReservations','certificateMemberReservations','certificates','contacts','legacyMemberReview']);
const phrase='SYNC PRODUCTION TO UAT';
function authorize(actor){invariant(actor?.active===true&&actor.roles.includes('super_admin'),'Only Super Admin can sync production data',403);invariant(db.config().namespace==='uat'&&process.env.VERCEL_ENV==='preview','Sync is restricted to the UAT preview',403);}
function canonical(value){if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));return value;}
const businessDigest=row=>{const {officialId,billReference,...data}=row;return digest(data);};
const digest=value=>crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
async function ready(){const marker=await db.getFromNamespace('prod','system','productionReady');invariant(marker?.data?.ready===true,'Production namespace is not initialized and verified; sync is disabled',409);}
function diff(prod,uat){
 const source=new Map(prod.map(x=>[x.id,x])),target=new Map(uat.map(x=>[x.id,x]));
 const additions=prod.filter(x=>!target.has(x.id)),updates=prod.filter(x=>target.has(x.id)&&businessDigest(x.data)!==businessDigest(target.get(x.id).data)),removals=uat.filter(x=>!source.has(x.id));
 const versions=[...uat].sort((a,b)=>a.id.localeCompare(b.id)).map(x=>[x.id,x.updateTime,digest(x.data)]),sourceData=[...prod].sort((a,b)=>a.id.localeCompare(b.id)).map(x=>[x.id,digest(x.data)]);
 return {additions,updates,removals,target,fingerprint:digest({sourceData,versions}),counts:{add:additions.length,update:updates.length,remove:removals.length,unchanged:prod.length-additions.length-updates.length}};
}
const systemDoc=c=>({serviceHoursSettings:'serviceHours',migrationStatus:'legacyMigration'})[c];
const actualCollection=c=>systemDoc(c)?'system':c;
async function readCollection(c,namespace){if(systemDoc(c)){const row=namespace?await db.getFromNamespace(namespace,'system',systemDoc(c)):await db.get('system',systemDoc(c));return row?[row]:[];}return namespace?db.listFromNamespace(namespace,c):db.list(c);}
async function plan(c){invariant(collections.includes(c),'Invalid sync collection');const [prod,uat]=await Promise.all([readCollection(c,'prod'),readCollection(c)]);return diff(prod,uat);}
async function preview(actor){authorize(actor);await ready();const result=[];for(const c of collections){const d=await plan(c);result.push({collection:c,...d.counts,fingerprint:d.fingerprint});}return {collections:result,source:'prod',destination:'uat'};}
async function apply(actor,{collection,confirmation,fingerprint}){
 authorize(actor);invariant(confirmation===phrase,'Type the exact sync confirmation phrase');invariant(typeof fingerprint==='string'&&/^[a-f0-9]{64}$/.test(fingerprint),'Preview is required');await ready();
 const result=await plan(collection);invariant(result.fingerprint===fingerprint,'Production or UAT records changed since preview. Preview again.',409);
 const actual=actualCollection(collection);const writes=[...result.additions.map(row=>db.create(actual,row.id,row.data)),...result.updates.map(row=>db.replace(actual,row.id,row.data,result.target.get(row.id).updateTime)),...result.removals.map(row=>db.remove(actual,row.id,row.updateTime))];
 // Each batch is optimistic and atomic; no writes to source or Cloudinary. If interrupted, preview again.
 for(let i=0;i<writes.length;i+=400)await db.commit(writes.slice(i,i+400));
 if(!actor.roles.includes('super_admin'))await db.commit([db.create('audit',crypto.randomUUID(),{action:'production_sync',target:collection,targetId:'prod to uat',uid:actor.uid,name:actor.name,at:new Date().toISOString(),...result.counts})]);
 return {collection,...result.counts};
}
module.exports={collections,phrase,diff,preview,apply,digest,readCollection,actualCollection};
