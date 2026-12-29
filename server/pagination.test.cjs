'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const api=require('./nss-api.cjs'),db=require('./firebase-rest.cjs');
test('pagination clamps deleted pages and respects 20/50/100 sizes',async()=>{
 const src=fs.readFileSync(path.join(__dirname,'../src/list-window.js'),'utf8');const {pageWindow,filterRecords,recordDay}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
 const rows=Array.from({length:137},(_,i)=>({id:i,name:'Member '+i,kind:i%2?'income':'expense',date:'2026-12-29'}));
 for(const size of [20,50,100]){const p=pageWindow(rows,1,size);assert.equal(p.rows.length,size);assert.equal(p.total,137);assert.equal(pageWindow(rows,100,size).last,137)}
 assert.deepEqual(pageWindow([],1,20),{rows:[],page:1,pages:1,total:0,first:0,last:0});
 assert.equal(recordDay('2026-12-28T18:30:00.000Z'),'2026-12-29');assert.equal(recordDay('2026-12-28T18:29:59Z'),'2026-12-28');
 assert.equal(filterRecords(rows,{group:'income',groupField:'kind',from:'2026-12-29',to:'2026-12-29',dateField:'date'}).length,68);
 assert.equal(filterRecords(rows,{search:'member 136',fields:['name']}).length,1);
});
test('audit API rejects unauthorized access, validates sizes and uses inclusive IST ranges',async()=>{
 const original=db.auditPage,admin={active:true,uid:'a',roles:['super_admin']},volunteer={active:true,uid:'v',roles:['alumni_incharge']};
 let received;db.auditPage=async query=>{received=query;return {rows:[],nextCursor:null}};
 try{await assert.rejects(api.act('auditPage',{size:20},volunteer),/Access denied/);
 await assert.rejects(api.act('auditPage',{size:21},admin),/Invalid page size/);
 await assert.rejects(api.act('auditPage',{from:'2026-12-30',to:'2026-12-29'},admin),/Invalid date range/);
 await api.act('auditPage',{size:50,actor:' TEST Actor ',from:'2026-12-29',to:'2026-12-29'},admin);
 assert.equal(received.actor,'test actor');assert.equal(received.from,'2026-12-28T18:30:00.000Z');assert.equal(received.to,'2026-12-29T18:30:00.000Z');
 }finally{db.auditPage=original}
});
test('Firestore audit cursor is scoped, orders newest first, and avoids duplicate rows',async()=>{
 const crypto=require('node:crypto'),fetch=global.fetch,old=process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64,ns=process.env.NSS_DATA_NAMESPACE;
 const {privateKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64=Buffer.from(JSON.stringify({project_id:'nss-bit-sindri',client_email:'test-audit@example.invalid',private_key:privateKey.export({type:'pkcs8',format:'pem'})})).toString('base64');process.env.NSS_DATA_NAMESPACE='uat';
 const docs=Array.from({length:60},(_,i)=>({id:'a'+String(60-i).padStart(2,'0'),at:'2026-12-29T01:00:00.000Z',uid:'qa',name:i%3===0?'QA Actor':'Other'}));
 global.fetch=async(url,opts)=>{if(url==='https://oauth2.googleapis.com/token')return {ok:true,json:async()=>({access_token:'fake',expires_in:3600})};
 assert.match(url,/\/nssWorkspaces\/uat:runQuery$/);const q=JSON.parse(opts.body).structuredQuery;assert.equal(q.from[0].collectionId,'audit');assert.equal(q.orderBy[0].direction,'DESCENDING');assert.equal(q.orderBy[1].field.fieldPath,'__name__');
 const start=q.startAt?docs.findIndex(d=>q.startAt.values[1].referenceValue.endsWith('/'+d.id))+1:0;if(q.startAt)assert.equal(q.startAt.before,false);
 return {ok:true,json:async()=>docs.slice(start,start+q.limit).map(r=>({document:{name:'projects/nss-bit-sindri/databases/(default)/documents/nssWorkspaces/uat/audit/'+r.id,fields:db.fields(r),updateTime:'v1'}}))};
 };
 try{let a=await db.auditPage({size:20});let b=await db.auditPage({size:20,cursor:a.nextCursor});let c=await db.auditPage({size:20,cursor:b.nextCursor});assert.equal(new Set([...a.rows,...b.rows,...c.rows].map(x=>x.id)).size,60);assert.equal(c.nextCursor,null);const f=await db.auditPage({size:20,actor:'qa actor'});assert.equal(f.rows.length,20);assert.ok(f.rows.every(x=>x.name==='QA Actor'));}
 finally{global.fetch=fetch;if(old===undefined)delete process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64;else process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64=old;if(ns===undefined)delete process.env.NSS_DATA_NAMESPACE;else process.env.NSS_DATA_NAMESPACE=ns;}
});
test('only Super Admin may delete audit records; deletion is permanent without retained receipt',async()=>{
 const admin={active:true,uid:'s',name:'QA admin',roles:['super_admin']},president={active:true,uid:'p',roles:['president']};
 const originals={get:db.get,remove:db.remove,create:db.create,commit:db.commit};
 const records=new Map([['a',{action:'save'}],['b',{action:'audit_delete'}]]);let writes=[];
 db.get=async(c,id)=>records.has(id)?{id,data:records.get(id),updateTime:'v1'}:null;
 db.remove=(c,id,version)=>({remove:id,version});db.create=(c,id,data)=>({create:id,data});
 db.commit=async w=>{writes=w;for(const x of w)if(x.remove)records.delete(x.remove);else records.set(x.create,x.data)};
 try{await assert.rejects(api.act('auditDelete',{ids:['a']},president),/Only Super Admin/);assert.equal(records.size,2);const result=await api.act('auditDelete',{ids:['a','b']},admin);assert.equal(result.deleted,2);assert.equal(records.size,0);assert.equal(writes.length,2);assert.equal(writes[0].version,'v1');}
 finally{Object.assign(db,originals)}
});

test('audit read is limited to six requested roles',async()=>{const d=require('./nss-domain.cjs'),original=db.auditPage;db.auditPage=async()=>({rows:[]});try{const permitted=['super_admin','president','vice_president','secretary','treasurer','auditor'];for(const role of d.ROLES){const a={active:true,uid:'synthetic',roles:[role]};assert.equal(d.hasPermission(a,'auditRead'),permitted.includes(role));if(permitted.includes(role))await api.act('auditPage',{size:20},a);else await assert.rejects(api.act('auditPage',{size:20},a),/Access denied/);}}finally{db.auditPage=original}});
