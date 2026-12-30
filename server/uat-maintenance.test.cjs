'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),db=require('./firebase-rest.cjs'),api=require('./nss-api.cjs'),service=require('./uat-maintenance.cjs');
const keys=['VERCEL_ENV','NSS_DATA_NAMESPACE','NSS_DATA_BACKEND'];
const sec=()=>Math.floor(Date.now()/1000);
const actor={uid:'synthetic-super-admin',email:'fixture@example.invalid',active:true,roles:['super_admin'],baseRoles:['super_admin'],verifiedEmail:true,authType:'firebase',authTime:sec()-500};
const freshToken='synthetic-fresh-token';
function fixture(){
 const env=Object.fromEntries(keys.map(k=>[k,process.env[k]]));Object.assign(process.env,{VERCEL_ENV:'preview',NSS_DATA_NAMESPACE:'uat',NSS_DATA_BACKEND:'mysql'});
 const originals={};for(const k of ['config','get','list','getFromNamespace','listFromNamespace','create','replace','remove','commit','commitUatMaintenance','uatMaintenanceHealth','verifyIdToken'])originals[k]=db[k];
 const originalFetch=global.fetch,prod=new Map(),uat=new Map(),nativeCalls=[];let seq=0,ready=true,native=true,verified={uid:actor.uid,email:actor.email,verifiedEmail:true,authTime:sec(),authProvider:'password'};
 const put=(table,c,id,data)=>table.set(c+'/'+id,{id,data:structuredClone(data),updateTime:'v'+(++seq)}),list=(table,c)=>[...table.entries()].filter(([k])=>k.startsWith(c+'/')).map(([,r])=>structuredClone(r));
 const lookup=(table,c,id)=>structuredClone(table.get(c+'/'+id)||null);
 const transaction=(ws,expected)=>{const shadow=new Map(uat);if(expected)for(const x of expected){const actual=list(uat,x.collection).map(r=>[r.id,r.updateTime]).sort();assert.deepEqual(actual,[...x.records].sort(),'target versions match under lock');}for(const w of ws){const key=w.c+'/'+w.id,prev=shadow.get(key);if(w.kind==='create')assert.ok(!prev);else assert.equal(prev?.updateTime,w.version);if(w.kind==='delete')shadow.delete(key);else put(shadow,w.c,w.id,w.data);}uat.clear();for(const [k,v] of shadow)uat.set(k,v);};
 db.config=()=>({namespace:process.env.NSS_DATA_NAMESPACE});db.get=async(c,id)=>lookup(uat,c,id);db.list=async c=>list(uat,c);
 db.getFromNamespace=async(ns,c,id)=>{assert.equal(ns,'prod');assert.equal(c,'system');assert.equal(id,'productionReady');return ready?{data:{ready:true}}:null};
 db.listFromNamespace=async(ns,c)=>{assert.equal(ns,'prod');return list(prod,c)};
 db.create=(c,id,data)=>({c,id,data,kind:'create'});db.replace=(c,id,data,version)=>({c,id,data,version,kind:'replace'});db.remove=(c,id,version)=>({c,id,version,kind:'delete'});
 db.commit=async writes=>transaction(writes);
 db.commitUatMaintenance=async(writes,expected,operation,fingerprint)=>{nativeCalls.push({writes:structuredClone(writes),expected,operation,fingerprint});transaction(writes,expected);return {maintenanceVerified:true,businessWrites:writes.length-1,writeResults:writes.map(()=>({}))};};
 db.uatMaintenanceHealth=async()=>native?{database:'uat',backend:'mysql',schema:1,uatMaintenanceVersion:2}:{};
 db.verifyIdToken=async token=>{assert.equal(token,freshToken);return structuredClone(verified);};
 global.fetch=async()=>{throw new Error('Unexpected network egress')};
 return {uat,prod,put,nativeCalls,ready:v=>ready=v,native:v=>native=v,verified:v=>verified={...verified,...v},auth:()=>list(uat,'uatMaintenanceAuth')[0],cleanup(){Object.assign(db,originals);global.fetch=originalFetch;for(const [k,v] of Object.entries(env)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}};
}
async function getChallenge(op){const p=await service.preview(actor,{operation:op}),params={operation:op,fingerprint:p.fingerprint,confirmation:p.confirmationPhrase};const c=await service.challenge(actor,{...params,reauthToken:freshToken});return {p,params,c};}
test('UAT-only and actual verified-email Super Admin; old route cannot bypass',async()=>{
 const f=fixture();try{
  for(const a of [{...actor,roles:['president']},{...actor,baseRoles:['technical_head']},{...actor,verifiedEmail:false},{...actor,authType:'role'},{...actor,active:false}])await assert.rejects(service.preview(a,{operation:'clear'}),/verified-email Super Admin/);
  await assert.rejects(service.preview({...actor,authTime:null},{operation:'clear'}),/Sign in again/);
  process.env.VERCEL_ENV='production';process.env.NSS_DATA_NAMESPACE='prod';await assert.rejects(service.preview(actor,{operation:'clear'}),/isolated MySQL UAT/);
  process.env.VERCEL_ENV='preview';process.env.NSS_DATA_NAMESPACE='qa-fixture';await assert.rejects(service.preview(actor,{operation:'clear'}),/isolated MySQL UAT/);
  await assert.rejects(api.act('productionSyncApply',{},actor),/reauthenticated UAT/);assert.equal(f.nativeCalls.length,0);
 }finally{f.cleanup()}
});
test('actual verified token email must match stored Super Admin email',async()=>{
 const f=fixture();try{
  db.verifyIdToken=async()=>({uid:actor.uid,email:actor.email,name:'Fixture',verifiedEmail:true,authTime:actor.authTime});
  f.put(f.uat,'users',actor.uid,{uid:actor.uid,email:'other@example.invalid',roles:['super_admin'],active:true});
  const wrong=await api.actorFromToken('synthetic-token');assert.equal(wrong.verifiedEmail,false);await assert.rejects(service.preview(wrong,{operation:'clear'}),/verified-email Super Admin/);
  f.put(f.uat,'users',actor.uid,{uid:actor.uid,email:actor.email,roles:['super_admin'],active:true});
  assert.equal((await api.actorFromToken('synthetic-token')).verifiedEmail,true);
 }finally{f.cleanup()}
});
test('Firebase auth_time metadata is only accepted after successful lookup, exact subject/project and verified email',async()=>{
 const oldFetch=global.fetch,oldKey=process.env.NSS_FIREBASE_WEB_API_KEY;process.env.NSS_FIREBASE_WEB_API_KEY='synthetic';
 const claims={sub:actor.uid,user_id:actor.uid,aud:'nss-bit-sindri',iss:'https://securetoken.google.com/nss-bit-sindri',auth_time:sec()-2,iat:sec(),exp:sec()+3600,firebase:{sign_in_provider:'password'}};
 const token=x=>'e30.'+Buffer.from(JSON.stringify(x)).toString('base64url')+'.fixture';
 try{
  let valid=true,verified=true;global.fetch=async(url,opts)=>{assert.ok(url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='));assert.ok(JSON.parse(opts.body).idToken);return {ok:valid,json:async()=>({users:[{localId:actor.uid,email:actor.email,emailVerified:verified}]})}};
  const p=await db.verifyIdToken(token(claims));assert.equal(p.authTime,claims.auth_time);assert.equal(p.authProvider,'password');
  for(const bad of [{sub:'different'},{aud:'wrong-project'},{iss:'https://wrong.invalid'},{auth_time:sec()+600},{exp:sec()-1}])assert.equal((await db.verifyIdToken(token({...claims,...bad}))).authTime,null);
  valid=false;await assert.rejects(db.verifyIdToken(token(claims)),/Session expired/);valid=true;verified=false;await assert.rejects(db.verifyIdToken(token(claims)),/verified active email/);
 }finally{global.fetch=oldFetch;if(oldKey===undefined)delete process.env.NSS_FIREBASE_WEB_API_KEY;else process.env.NSS_FIREBASE_WEB_API_KEY=oldKey}
});
test('unconfigured native gateway is fail-closed; wrong user, stale or non-password proof denied',async()=>{
 const f=fixture();try{
  f.put(f.uat,'gallery','a',{caption:'fixture'});const p=await service.preview(actor,{operation:'clear'}),params={operation:'clear',fingerprint:p.fingerprint,confirmation:p.confirmationPhrase,reauthToken:freshToken};
  f.native(false);assert.equal((await service.preview(actor,{operation:'clear'})).reauthAvailable,false);await assert.rejects(service.challenge(actor,params),/not configured/);f.native(true);
  f.verified({email:'other@example.invalid'});await assert.rejects(service.challenge(actor,params),/same verified Super Admin/);f.verified({email:actor.email,uid:'different'});await assert.rejects(service.challenge(actor,params),/same verified Super Admin/);f.verified({uid:actor.uid,authTime:actor.authTime});await assert.rejects(service.challenge(actor,params),/Fresh password/);f.verified({authTime:sec()-121});await assert.rejects(service.challenge(actor,params),/Fresh password/);f.verified({authTime:sec(),authProvider:'google.com'});await assert.rejects(service.challenge(actor,params),/Fresh password/);
  assert.equal(f.auth(),undefined);assert.equal(f.nativeCalls.length,0);
 }finally{f.cleanup()}
});
test('clear touches only direct business records and references, not production or environment controls; proof single-use',async()=>{
 const f=fixture();try{
  for(const c of service.collections){f.put(f.uat,c,'synthetic',{name:'fixture'});f.put(f.prod,c,'prod',{name:'prod'})}
  for(const c of ['users','roleCredentials','invitations','audit','system','officialSequence','exportSnapshots','contactRate'])f.put(f.uat,c,'preserved',{name:'control'});
  const beforeProd=structuredClone(f.prod),{p,params,c}=await getChallenge('clear');assert.equal(p.collections.length,19);assert.ok(p.collections.every(x=>x.remove===1));assert.equal(p.sharedCloudinary,true);assert.equal(p.physicalMediaDeletion,false);
  assert.ok(c.expiresIn<=120&&c.expiresIn>=110);assert.equal(f.auth().data.status,'pending');assert.notEqual(f.auth().data.proofHash,freshToken);assert.ok(!JSON.stringify(f.auth()).includes(freshToken));
  await assert.rejects(service.challenge(actor,{...params,reauthToken:freshToken}),/Wait 15 seconds/);
  const result=await service.apply(actor,{...params,challengeId:c.challengeId});assert.equal(result.completed,true);assert.equal(result.physicalMediaDeleted,0);assert.deepEqual(result.collections,p.collections);assert.deepEqual(f.prod,beforeProd);
  const n=f.nativeCalls[0];assert.equal(n.operation,'clear');assert.equal(n.expected.length,19);assert.equal(n.writes.filter(x=>x.kind==='delete').length,19);assert.equal(n.writes.at(-1).c,'uatMaintenanceAuth');assert.equal(n.writes.at(-1).data.status,'consumed');assert.equal(f.uat.size,9);
  await assert.rejects(service.apply(actor,{...params,challengeId:c.challengeId}),/Invalid or expired/);assert.equal(f.nativeCalls.length,1);
  const r=f.auth();f.put(f.uat,'uatMaintenanceAuth',r.id,{...r.data,issuedAt:Date.now()-16000});f.put(f.uat,'gallery','new',{caption:'new'});
  const p2=await service.preview(actor,{operation:'clear'});await assert.rejects(service.challenge(actor,{operation:'clear',confirmation:p2.confirmationPhrase,fingerprint:p2.fingerprint,reauthToken:freshToken}),/already been used/);
 }finally{f.cleanup()}
});
test('sync checks readiness, fingerprint, actor-session and operation, no partial or cross-workspace writes',async()=>{
 const f=fixture();try{
  f.put(f.prod,'gallery','same',{caption:'updated'});f.put(f.prod,'assets','new',{publicId:'nss/shared/upload/image/synthetic'});
  f.put(f.uat,'gallery','same',{caption:'old'});f.put(f.uat,'assets','remove',{publicId:'nss/shared/upload/image/old'});f.put(f.uat,'system','legacyMigration',{complete:true});
  f.ready(false);await assert.rejects(service.preview(actor,{operation:'sync'}),/not initialized/);f.ready(true);
  const {params,c,p}=await getChallenge('sync'),pre=structuredClone(f.prod);
  const clear=await service.preview(actor,{operation:'clear'});await assert.rejects(service.apply(actor,{operation:'clear',confirmation:clear.confirmationPhrase,fingerprint:clear.fingerprint,challengeId:c.challengeId}),/Invalid or expired/);
  await assert.rejects(service.apply({...actor,uid:'different'}, {...params,challengeId:c.challengeId}),/Invalid or expired/);
  await assert.rejects(service.apply({...actor,authTime:actor.authTime+1}, {...params,challengeId:c.challengeId}),/Invalid or expired/);
  const r=f.auth();f.put(f.uat,'uatMaintenanceAuth',r.id,{...r.data,expiresAt:Date.now()-1});await assert.rejects(service.apply(actor,{...params,challengeId:c.challengeId}),/Invalid or expired/);f.put(f.uat,'uatMaintenanceAuth',r.id,r.data);
  f.put(f.prod,'gallery','changed',{caption:'after preview'});await assert.rejects(service.apply(actor,{...params,challengeId:c.challengeId}),/changed since preview/);assert.equal(f.nativeCalls.length,0);
  f.prod.delete('gallery/changed');const result=await service.apply(actor,{...params,challengeId:c.challengeId});assert.deepEqual(result.collections,p.collections);assert.deepEqual(f.prod,pre);
  assert.equal(f.uat.get('gallery/same').data.caption,'updated');assert.equal(f.uat.has('assets/new'),true);assert.equal(f.uat.has('assets/remove'),false);assert.equal(f.uat.has('system/legacyMigration'),true);
 }finally{f.cleanup()}
});
