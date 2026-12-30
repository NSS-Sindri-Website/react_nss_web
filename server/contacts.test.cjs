'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),db=require('./firebase-rest.cjs'),api=require('./nss-api.cjs'),contacts=require('./contacts.cjs');
const raw={name:'Synthetic Test',number:'+91 9000000000',email:'fixture@example.invalid',message:'Synthetic message'};
const actor=role=>({active:true,uid:role,name:role,roles:[role]});
function memory(){const docs=new Map();let version=0;const saved={get:db.get,list:db.list,create:db.create,replace:db.replace,commit:db.commit,config:db.config,readLegacyContacts:db.readLegacyContacts};const key=(c,id)=>c+'/'+id;
 db.get=async(c,id)=>docs.has(key(c,id))?docs.get(key(c,id)):null;
 db.list=async c=>[...docs.entries()].filter(([k])=>k.startsWith(c+'/')).map(([,v])=>v);
 db.create=(c,id,data)=>({c,id,data,create:true});db.replace=(c,id,data,updateTime)=>({c,id,data,updateTime});
 db.commit=async writes=>{for(const w of writes){const old=docs.get(key(w.c,w.id));if(w.create?!!old:old?.updateTime!==w.updateTime)throw Object.assign(Error('Conflict'),{status:409});}for(const w of writes)docs.set(key(w.c,w.id),{id:w.id,data:w.data,updateTime:String(++version)});return {}};
 db.config=()=>({namespace:'uat'});return {docs,restore:()=>Object.assign(db,saved)};
}
test('public submissions validate, never expose contact data, and rate-limit',async()=>{
 const m=memory();try{assert.throws(()=>contacts.normalize({...raw,email:'not email'}),/valid email/);assert.throws(()=>contacts.normalize({...raw,number:'123'}),/valid phone/);assert.deepEqual(await contacts.submit({...raw,website:'bot'},'qa'),{success:true});assert.equal((await db.list('contacts')).length,0);
 for(let i=0;i<5;i++)assert.deepEqual(await contacts.submit(raw,'qa'),{success:true});await assert.rejects(contacts.submit(raw,'qa'),/Too many/);assert.equal((await db.list('contacts')).length,5);await assert.rejects(contacts.list(null),/Access denied/);await assert.rejects(api.publicContent('contacts'),/Invalid|Unknown|public/i);
 for(const role of require('./nss-domain.cjs').ROLES)assert.equal((await api.listPrivate('contacts',actor(role))).length,5);
 }finally{m.restore()}
});
test('contact changes and deletion enforce reason, permissions, version, and both approvals',async()=>{
 const m=memory();try{await db.commit(['secretary','vice_president'].map(r=>db.create('users',r,actor(r))));await contacts.submit(raw,'qa');const [r]=await contacts.list(actor('secretary'));const v={id:r.id,version:r.version,reason:'Correction requested',data:{...raw,message:'Corrected synthetic'}};await assert.rejects(api.act('contactEdit',{...v,reason:''},actor('secretary')),/text length/);await assert.rejects(api.act('contactDelete',v,actor('treasurer')),/Only President/);
 const q=await api.act('contactEdit',v,actor('secretary'));assert.equal(q.pendingApproval,true);assert.equal((await contacts.list(actor('secretary')))[0].message,raw.message);await api.act('approvalDecide',{id:q.id,decision:'approve',forwardToSuperAdmin:true},actor('president'));assert.equal((await contacts.list(actor('secretary')))[0].message,raw.message);await api.act('approvalDecide',{id:q.id,decision:'approve'},actor('super_admin'));const [changed]=await contacts.list(actor('vice_president'));assert.equal(changed.message,'Corrected synthetic');
 await assert.rejects(api.act('contactEdit',v,actor('president')),/Contact changed/);const deletion=await api.act('contactDelete',{id:r.id,version:changed.version,reason:'Synthetic removal'},actor('vice_president'));assert.equal(deletion.pendingApproval,true);await api.act('approvalDecide',{id:deletion.id,decision:'approve',forwardToSuperAdmin:true},actor('president'));await api.act('approvalDecide',{id:deletion.id,decision:'approve'},actor('super_admin'));assert.equal((await contacts.list(actor('president'))).length,0);const tombstone=(await db.get('contacts',r.id)).data;assert.equal(tombstone.deleted,true);assert.equal(tombstone.email,undefined);assert.ok((await db.list('audit')).some(r=>r.data.reason==='Synthetic removal'));
 await contacts.submit(raw,'another');const [second]=await contacts.list(actor('president'));const direct=await api.act('contactEdit',{id:second.id,version:second.version,reason:'Direct correction',data:{...raw,message:'Direct'}},actor('president'));assert.equal(direct.success,true);
 }finally{m.restore()}
});
test('legacy import is restricted, idempotent, and never changes original source',async()=>{
 const m=memory();try{db.readLegacyContacts=async()=>({'-AA-fixture':raw,'-BB-invalid':{...raw,email:'bad'}});await assert.rejects(contacts.importLegacy(actor('president')),/Only Super Admin/);const first=await contacts.importLegacy(actor('super_admin'));assert.deepEqual(first,{imported:2,existing:0,skipped:0,reviewRequired:1,nextCursor:null});const second=await contacts.importLegacy(actor('super_admin'));assert.equal(second.existing,2);assert.equal(second.imported,0);
 }finally{m.restore()}
});
test('HTTP public contact submission is write-only and rejects foreign origins',async()=>{
 const m=memory(),handler=require('../api/nss.js');function res(){return {headers:{},setHeader(k,v){this.headers[k]=v},status(code){this.code=code;return this},json(body){this.body=body;return this}}}
 try{const response=res();await handler({method:'POST',headers:{origin:'https://example.invalid',host:'example.invalid','x-vercel-forwarded-for':'synthetic'},body:{action:'contactSubmit',...raw}},response);assert.equal(response.code,200);assert.deepEqual(response.body,{data:{success:true}});assert.equal(response.headers['Cache-Control'],'no-store');
 const wrong=res();await handler({method:'POST',headers:{origin:'https://foreign.invalid',host:'example.invalid'},body:{action:'contactSubmit',...raw}},wrong);assert.equal(wrong.code,403);
 const publicRead=res();await handler({method:'GET',query:{public:'contacts'},headers:{}},publicRead);assert.equal(publicRead.code,404);assert.ok(!JSON.stringify(publicRead.body).includes(raw.email));
 }finally{m.restore()}
});
test('contact read/unread state persists for authenticated office roles, never changes message or logs approval',async()=>{const m=memory();try{await contacts.submit(raw,'read-qa');const [r]=await db.list('contacts');await assert.rejects(api.act('contactRead',{id:r.id,read:true},null),/Access denied/);const first=await api.act('contactRead',{id:r.id,read:true},actor('treasurer'));assert.equal(first.read,true);assert.equal((await db.get('contacts',r.id)).data.message,raw.message);assert.equal((await contacts.list(actor('president')))[0].read,true);assert.equal((await api.act('contactRead',{id:r.id,read:false},actor('content_manager'))).read,false);assert.equal((await db.list('audit')).length,0);await assert.rejects(api.act('contactRead',{id:r.id,read:'yes'},actor('president')),/Invalid read status/)}finally{m.restore()}});
