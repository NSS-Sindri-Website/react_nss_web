'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),db=require('./firebase-rest.cjs'),sync=require('./production-sync.cjs'),seed=require('./seed-production.cjs');
const fixture=(id,data,updateTime='v1')=>({id,data,updateTime});
test('production diff updates by stable ID, adds new, removes missing, excludes credential and session stores',()=>{
 const p=[fixture('same',{b:2,a:1}),fixture('changed',{value:3}),fixture('new',{value:4})],u=[fixture('same',{a:1,b:2}),fixture('changed',{value:2}),fixture('old',{value:5})];
 const diff=sync.diff(p,u);assert.deepEqual(diff.counts,{add:1,update:1,remove:1,unchanged:1});assert.equal(diff.additions[0].id,'new');assert.equal(diff.updates[0].id,'changed');assert.equal(diff.removals[0].id,'old');assert.equal(sync.diff(p,[...u].reverse()).fingerprint,diff.fingerprint);assert.notEqual(sync.diff(p,[...u,fixture('extra',{})]).fingerprint,diff.fingerprint);
 for(const c of ['users','roleCredentials','audit','exportSnapshots','contactRate','system'])assert.ok(!sync.collections.includes(c));
});
test('sync requires Super Admin, ready production, matching preview and only targets UAT',async()=>{
 const old=process.env.VERCEL_ENV,save={config:db.config,getFromNamespace:db.getFromNamespace,listFromNamespace:db.listFromNamespace,list:db.list,create:db.create,replace:db.replace,remove:db.remove,commit:db.commit};let marker=false,source=[fixture('same',{v:2}),fixture('new',{v:1})],target=[fixture('same',{v:1}),fixture('gone',{v:1})],writes=[];
 try{process.env.VERCEL_ENV='preview';db.config=()=>({namespace:'uat'});db.getFromNamespace=async(ns,c,id)=>{assert.equal(ns,'prod');return marker?fixture(id,{ready:true}):null};db.listFromNamespace=async(ns,c)=>{assert.equal(ns,'prod');return c==='gallery'?source:[]};db.list=async c=>c==='gallery'?target:[];db.create=(c,id,data)=>({c,id,data,op:'create'});db.replace=(c,id,data,version)=>({c,id,data,version,op:'replace'});db.remove=(c,id,version)=>({c,id,version,op:'delete'});db.commit=async w=>{writes.push(...w)};
 const admin={active:true,uid:'test',name:'Test',roles:['super_admin']};await assert.rejects(sync.preview({...admin,roles:['president']}),/Only Super Admin/);await assert.rejects(sync.preview(admin),/not initialized/);marker=true;await assert.rejects(sync.apply(admin,{collection:'gallery',confirmation:'wrong',fingerprint:'x'}),/confirmation/);const fingerprint=sync.diff(source,target).fingerprint;await assert.rejects(sync.apply(admin,{collection:'gallery',confirmation:sync.phrase,fingerprint:'0'.repeat(64)}),/changed since preview/);assert.equal(writes.length,0);
 const result=await sync.apply(admin,{collection:'gallery',confirmation:sync.phrase,fingerprint});assert.equal(result.add,1);assert.equal(result.update,1);assert.equal(result.remove,1);assert.deepEqual(writes.filter(x=>x.c==='gallery').map(x=>[x.op,x.id]),[['create','new'],['replace','same'],['delete','gone']]);assert.ok(!writes.some(x=>x.c==='audit'),'Super Admin sync does not create audit records');
 await assert.rejects(seed.plan(),/explicit production seed authorization/);
 }finally{Object.assign(db,save);if(old===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=old}
});
test('first production seed is one-time, blocks divergence, verifies stable-ID equality and preserves environment-only stores',async()=>{
 const old=Object.fromEntries(['VERCEL_ENV','NSS_DATA_NAMESPACE','NSS_ALLOW_PRODUCTION_SEED'].map(k=>[k,process.env[k]])),save={get:db.get,getFromNamespace:db.getFromNamespace,listFromNamespace:db.listFromNamespace,list:db.list,create:db.create,commit:db.commit};
 const source=new Map([['system/legacyMigration',fixture('legacyMigration',{complete:true})],['system/legacyContactsMigration',fixture('legacyContactsMigration',{complete:true,unreadableRecords:0})],['gallery/a',fixture('a',{caption:'Synthetic'})]]),target=new Map();
 const collection=(m,c)=>[...m.entries()].filter(([k])=>k.startsWith(c+'/')).map(([,v])=>v);
 try{delete process.env.VERCEL_ENV;process.env.NSS_DATA_NAMESPACE='prod';process.env.NSS_ALLOW_PRODUCTION_SEED='true';
 db.get=async(c,id)=>target.get(c+'/'+id)||null;db.getFromNamespace=async(ns,c,id)=>{assert.equal(ns,'uat');return source.get(c+'/'+id)||null};db.list=async c=>collection(target,c);db.listFromNamespace=async(ns,c)=>{assert.equal(ns,'uat');return collection(source,c)};db.create=(c,id,data)=>({c,id,data});db.commit=async writes=>{for(const w of writes){const key=w.c+'/'+w.id;assert.ok(!target.has(key));target.set(key,fixture(w.id,w.data,'created'))}};
 const planned=await seed.plan();assert.ok(planned.rows.some(r=>r.collection==='gallery'&&r.diff.counts.add===1));await assert.rejects(seed.run(['--apply','bad']),/fingerprint/);assert.equal(target.size,0);target.set('gallery/a',fixture('a',{caption:'Divergent'}));await assert.rejects(seed.plan(),/divergent/);target.delete('gallery/a');
 const log=console.log;try{console.log=()=>{};await seed.run(['--apply',planned.fingerprint]);}finally{console.log=log}
 assert.deepEqual(target.get('gallery/a').data,source.get('gallery/a').data);assert.equal(target.get('system/legacyMigration').data.complete,true);assert.equal(target.get('system/productionReady').data.ready,true);assert.equal(target.has('system/legacyContactsMigration'),false);assert.equal(target.has('users/a'),false);await assert.rejects(seed.plan(),/already initialized/);
 }finally{Object.assign(db,save);for(const [k,v] of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v}}
});

test('workspace sequences remain independent during future production refresh',()=>{assert.equal(sync.diff([fixture('same',{name:'Member',officialId:'NSS-VOL-2024-001'})],[fixture('same',{name:'Member',officialId:'NSS-VOL-2024-002'})]).counts.unchanged,1);});
