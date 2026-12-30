'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const cloud=require('./cloudinary.cjs'),db=require('./firebase-rest.cjs'),api=require('./nss-api.cjs');
const actor={uid:'fixture-super-admin',name:'Fixture',roles:['super_admin'],active:true};
test('shared Cloudinary original is immutable across both environment uploads',async()=>{
 const oldFetch=global.fetch,keys=['NSS_DATA_NAMESPACE','NSS_CLOUDINARY_CLOUD_NAME','NSS_CLOUDINARY_API_KEY','NSS_CLOUDINARY_API_SECRET'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 const bytes=Buffer.from('synthetic identical image data'),id=cloud.sharedAssetId(bytes,'image','upload'),calls=[];
 try {
  Object.assign(process.env,{NSS_CLOUDINARY_CLOUD_NAME:'fixture-cloud',NSS_CLOUDINARY_API_KEY:'fixture-key',NSS_CLOUDINARY_API_SECRET:'fixture-secret'});
  global.fetch=async(url,{body})=>{
   calls.push(url);assert.equal(body.get('overwrite'),'false');
   assert.equal(body.get('asset_folder'),'nss/'+process.env.NSS_DATA_NAMESPACE);
   assert.equal(body.get('public_id'),id);
   return {ok:true,json:async()=>({public_id:id,asset_id:'fixture-asset',type:'upload',resource_type:'image',bytes:bytes.length,secure_url:'https://example.invalid/image'})};
  };
  for(const namespace of ['uat','prod']){
   process.env.NSS_DATA_NAMESPACE=namespace;
   assert.equal((await cloud.upload(bytes,{id})).publicId,id);
   await assert.rejects(cloud.upload(Buffer.from('different bytes'),{id}),/Invalid asset namespace/);
  }
  assert.equal(calls.length,2);
  assert.ok(calls.every(u=>u.endsWith('/upload')));
 }finally{global.fetch=oldFetch;for(const k of keys)old[k]===undefined?delete process.env[k]:process.env[k]=old[k];}
});
test('ordinary media edit/delete changes only current database records, never shared originals or other environment',async()=>{
 const original=Object.fromEntries(['get','remove','commit','replace'].map(k=>[k,db[k]])),oldFetch=global.fetch;
 const state=Object.fromEntries(['uat','prod'].map(ns=>[ns,new Map()]));
 const assetId='asset-old',newAssetId='asset-new',sharedId=cloud.sharedAssetId(Buffer.from('fixture'),'image','upload');
 const mk=(id,data)=>({id,updateTime:'v1',data});
 for(const ns of ['uat','prod']){
  const rows=state[ns];
  for(const collection of ['gallery','hero','banners']) {
    rows.set(collection+'/one',mk('one',{assetId,photoUrl:'https://example.invalid/old',mediaId:assetId,order:0,caption:'old',published:true}));
    rows.set(collection+'/two',mk('two',{assetId,photoUrl:'https://example.invalid/old',mediaId:assetId,order:0,caption:'old',published:true}));
  }
  rows.set('assets/'+assetId,mk(assetId,{publicId:sharedId,url:'https://example.invalid/old',access:'upload',resource:'image'}));
  rows.set('assets/'+newAssetId,mk(newAssetId,{publicId:'nss/shared/upload/image/fixture-new',url:'https://example.invalid/new',access:'upload',resource:'image'}));
 }
 const prod=JSON.stringify([...state.prod]);let writes=[],providerCalls=0;
 try {
  global.fetch=async()=>{providerCalls++;throw Error('External calls forbidden')};
  db.get=async(c,id)=>state.uat.get(c+'/'+id)||null;
  db.remove=(c,id,version)=>({c,id,version,remove:true});db.replace=(c,id,data,version)=>({c,id,data,version});
  db.commit=async list=>{for(const w of list){assert.equal(state.uat.get(w.c+'/'+w.id)?.updateTime,w.version);writes.push(w);if(w.remove)state.uat.delete(w.c+'/'+w.id);else state.uat.set(w.c+'/'+w.id,mk(w.id,w.data));}return{}};
  await api.act('save',{collection:'gallery',id:'one',version:'v1',data:{assetId:newAssetId,order:0,caption:'new',published:true}},actor);
  assert.equal(state.uat.get('gallery/one').data.assetId,newAssetId);
  await api.act('galleryDelete',{id:'one',version:'v1'},actor);
  await api.act('galleryBulkDelete',{records:[{id:'two',version:'v1'}]},actor);
  await api.act('heroDelete',{id:'one',version:'v1'},actor);
  await api.act('bannerDelete',{id:'one',version:'v1'},actor);
  assert.ok(state.uat.has('assets/'+assetId));assert.ok(state.uat.has('assets/'+newAssetId));
  assert.equal(JSON.stringify([...state.prod]),prod);
  assert.ok(writes.every(w=>['gallery','hero','banners'].includes(w.c)));
  assert.equal(providerCalls,0);
 }finally{Object.assign(db,original);global.fetch=oldFetch;}
});
test('shared-media warning is present before ordinary media edits and all gallery/hero/banner deletes',()=>{
 const src=name=>fs.readFileSync(path.join(__dirname,'../src',name),'utf8');
 const admin=src('NssAdmin.js'),banner=src('NssBannerAdmin.js'),helper=src('NssSharedMedia.js');
 assert.match(helper,/UAT and Production may reference the same original files/);
 assert.match(helper,/can affect both websites/);
 assert.match(helper,/original files remain protected/);
 assert.match(admin,/isMediaCollection\(collection\)&&<SharedMediaWarning\/>/);
 assert.match(admin,/mediaChanged\(collection,record,data\)&&!confirmMediaChange/);
 assert.match(admin,/confirmMediaChange\('Delete selected gallery records\?'\)/);
 assert.match(admin,/confirmMediaChange\('Remove this gallery image/);
 assert.match(admin,/confirmMediaChange\('Remove this hero slide/);
 assert.match(banner,/<SharedMediaWarning\/>/);
 assert.match(banner,/mediaChanged\('banners',before,record\)/);
 assert.match(banner,/confirmMediaChange\('Remove this popup/);
});

test('synthetic QA cannot destroy assets outside UAT isolation or on failed upload',async()=>{
 const qa=require('./media-qa.cjs'),oldFetch=global.fetch,keys=['NSS_DATA_NAMESPACE','NSS_CLOUDINARY_CLOUD_NAME','NSS_CLOUDINARY_API_KEY','NSS_CLOUDINARY_API_SECRET'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));let calls=[];
 try {
  Object.assign(process.env,{NSS_DATA_NAMESPACE:'prod',NSS_CLOUDINARY_CLOUD_NAME:'fixture-cloud',NSS_CLOUDINARY_API_KEY:'fixture-key',NSS_CLOUDINARY_API_SECRET:'fixture-secret'});
  global.fetch=async(url)=>{calls.push(url);return {ok:false,status:503}};
  await assert.rejects(qa.run(),/UAT-only/);assert.equal(calls.length,0);
  process.env.NSS_DATA_NAMESPACE='uat';
  const r=await qa.run();assert.equal(r.passed,false);assert.equal(calls.length,2);
  assert.ok(calls.every(x=>x.endsWith('/upload')));assert.ok(r.results.every(x=>x.id.startsWith('nss/uat/qa/')&&!x.cleaned));
 }finally{global.fetch=oldFetch;for(const k of keys)old[k]===undefined?delete process.env[k]:process.env[k]=old[k];}
});
test('shared storage warning covers finance receipts and approval changes, without certificates or ordinary text changes',()=>{
 const admin=fs.readFileSync(path.join(__dirname,'../src/NssAdmin.js'),'utf8');
 const helper=fs.readFileSync(path.join(__dirname,'../src/NssSharedMedia.js'),'utf8');
 assert.match(admin,/<SharedMediaWarning\/><UploadField token=\{token\} privateFile context='receipts'/);
 assert.match(admin,/approvalHasMedia\(r\)\?confirmMediaChange\(prompt\):window.confirm\(prompt\)/);
 assert.match(admin,/decision==='approve'&&approvalHasMedia/);
 assert.match(admin,/selected.some\(id=>approvalHasMedia/);
 assert.match(admin,/mediaChanged\(collection,before,data\)&&!confirmMediaChange\('Resubmit/);
 assert.match(helper,/record\?\.kind!=='workspace_change'\)return false/);
 assert.doesNotMatch(helper,/certificates/);
});
test('new approval payload computes actual media changes server-side, not from client flags',async()=>{
 const original=Object.fromEntries(['get','create','replace','commit'].map(k=>[k,db[k]]));
 const gallery={id:'one',updateTime:'v1',data:{assetId:'asset1',photoUrl:'https://example.invalid/1',photoFit:'contain',photoX:50,photoY:50,photoZoom:1,order:0,published:true,archived:false}};
 const assets={asset1:{id:'asset1',data:{url:'https://example.invalid/1',resource:'image',access:'upload'}},asset2:{id:'asset2',data:{url:'https://example.invalid/2',resource:'image',access:'upload'}}};
 const vp={uid:'fixture-vp',name:'VP',roles:['vice_president'],active:true};let payload;
 try{
  db.get=async(c,id)=>c==='gallery'?gallery:c==='assets'?assets[id]:null;
  db.create=(c,id,data)=>({c,id,data});db.replace=(c,id,data,version)=>({c,id,data,version});
  db.commit=async writes=>{payload=writes.find(x=>x.c==='approvals')?.data?.details?.payload;assert.ok(payload);};
  const submit=data=>api.act('save',{collection:'gallery',id:'one',version:'v1',data,mediaChanged:false},vp);
  await submit({...gallery.data,caption:'different caption'});assert.equal(payload.mediaChanged,false);
  await submit({...gallery.data,assetId:'asset2'});assert.equal(payload.mediaChanged,true);
  await submit({...gallery.data,assetId:null});assert.equal(payload.mediaChanged,true);
  gallery.data={...gallery.data,assetId:null,photoUrl:''};await submit({...gallery.data,caption:'text only'});assert.equal(payload.mediaChanged,false);
 }finally{Object.assign(db,original);}
});
