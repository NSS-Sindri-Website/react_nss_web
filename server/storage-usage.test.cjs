'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),d=require('./nss-domain.cjs'),db=require('./firebase-rest.cjs'),storage=require('./storage-usage.cjs'),role=require('./role-auth.cjs');
test('Technical Head sees operational components and storage but has no approval or credential authority',()=>{
 const actor={active:true,roles:['technical_head']};
 for(const p of ['content','volunteers','financeRead','financeWrite','certificates','exportRequest','officeRead','banners','storageRead'])assert.ok(d.hasPermission(actor,p),p);
 for(const p of ['approval','passwordReset','users','approvalReadAll'])assert.ok(!d.hasPermission(actor,p),p);
 assert.equal(role.roleId('technical_head'),'nss-technical-head');assert.throws(()=>role.canManage({active:true,roles:['president']},'technical_head',{creating:true}),/Only Super Admin/);
 assert.equal(d.hasPermission({active:true,roles:['president']},'storageRead'),true);assert.equal(d.hasPermission({active:true,roles:['vice_president']},'storageRead'),true);
});
test('storage diagnostics deduplicate shared physical originals and return aggregate metrics only',async()=>{
 const a=storage.assets([{id:'one',data:{publicId:'shared',bytes:100}},{id:'two',data:{publicId:'shared',bytes:100}},{id:'three',data:{publicId:'unique',bytes:50}}]),b=storage.assets([{id:'one',data:{publicId:'shared',bytes:100}},{id:'four',data:{publicId:'unknown'}}]);
 assert.equal(a.bytes,150);assert.equal(b.bytes,100);assert.equal(b.unknown,1);assert.deepEqual(storage.sharedAssets(a,b),{count:1,bytes:100});
 const old=process.env.VERCEL_ENV,saved={config:db.config,list:db.list,listFromNamespace:db.listFromNamespace,getFromNamespace:db.getFromNamespace};try{process.env.VERCEL_ENV='preview';db.config=()=>({namespace:'uat'});db.list=async c=>c==='assets'?[{id:'asset',data:{publicId:'shared',bytes:100}}]:c==='contacts'?[{id:'qa',data:{name:'Synthetic secret marker'}}]:[];db.listFromNamespace=async(ns,c)=>c==='assets'?[{id:'asset',data:{publicId:'shared',bytes:100}}]:[];db.getFromNamespace=async()=>({data:{ready:true}});
 await assert.rejects(storage.diagnostics({active:true,roles:['content_manager']}),/Access denied/);const result=await storage.diagnostics({active:true,roles:['technical_head']});assert.equal(result.sharedMedia.bytes,100);assert.equal(result.uat.cloudinary.knownOriginalBytes,100);assert.ok(result.uat.firebase.documents>=2);assert.ok(!JSON.stringify(result).includes('Synthetic secret marker'));
 }finally{Object.assign(db,saved);if(old===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=old}
});
