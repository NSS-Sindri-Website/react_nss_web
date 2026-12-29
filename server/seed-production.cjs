'use strict';
// Operator-only, one-time cutover utility. Never exposed through an API.
const db=require('./firebase-rest.cjs'),sync=require('./production-sync.cjs'),{invariant}=require('./nss-domain.cjs');
async function plan(){
 invariant(!process.env.VERCEL_ENV&&process.env.NSS_DATA_NAMESPACE==='prod'&&process.env.NSS_ALLOW_PRODUCTION_SEED==='true','Run locally with explicit production seed authorization',403);
 invariant(!(await db.get('system','productionReady'))?.data?.ready,'Production already initialized; refusing reseed',409);
 invariant((await db.getFromNamespace('uat','system','legacyMigration'))?.data?.complete===true,'UAT data migration is incomplete',409);
 const contacts=await db.getFromNamespace('uat','system','legacyContactsMigration');invariant(contacts?.data?.complete===true&&contacts.data.unreadableRecords===0,'Legacy contact import must be completed and unreadable records reviewed before cutover',409);
 const rows=[];
 for(const collection of sync.collections){
  const [source,target]=await Promise.all([sync.readCollection(collection,'uat'),sync.readCollection(collection)]);
  const diff=sync.diff(source,target);
  invariant(diff.updates.length===0&&diff.removals.length===0,'Production has divergent records in '+collection+'; reconcile manually',409);
  rows.push({collection,diff});
 }
 return {rows,fingerprint:sync.digest(rows.map(({collection,diff})=>[collection,diff.fingerprint]))};
}
async function run(args){
 const p=await plan(),counts=p.rows.map(({collection,diff})=>({collection,...diff.counts}));
 if(args[0]!=='--apply'){console.log(JSON.stringify({counts,fingerprint:p.fingerprint},null,2));return;}
 invariant(args[1]===p.fingerprint,'Preview fingerprint changed; rerun plan',409);
 // During cutover freeze both workspaces. Existing identical business rows are never overwritten.
 for(const {collection,diff} of p.rows){const c=sync.actualCollection(collection);for(let i=0;i<diff.additions.length;i+=400)await db.commit(diff.additions.slice(i,i+400).map(x=>db.create(c,x.id,x.data)));}
 const verified=await plan();invariant(verified.rows.every(({diff})=>diff.additions.length===0&&diff.updates.length===0&&diff.removals.length===0),'Production verification failed; do not deploy',409);
 // Marker gates future UAT sync. No credentials, sessions or audit records are copied.
 await db.commit([db.create('system','productionReady',{ready:true,verifiedAt:new Date().toISOString(),source:'uat',businessCollections:sync.collections})]);
 console.log(JSON.stringify({verified:true,counts:verified.rows.map(({collection,diff})=>({collection,total:diff.counts.unchanged}))},null,2));
}
if(require.main===module)run(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={plan,run};
