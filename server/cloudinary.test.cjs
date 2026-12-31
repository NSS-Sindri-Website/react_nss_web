'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const cloud=require('./cloudinary.cjs');

test('Cloudinary upload uses the authorized dynamic asset folder and signs all fields',async()=>{
 const saved={...process.env}, fetchBefore=global.fetch;
 Object.assign(process.env,{NSS_DATA_NAMESPACE:'uat',NSS_CLOUDINARY_CLOUD_NAME:'test-cloud',NSS_CLOUDINARY_API_KEY:'test-key',NSS_CLOUDINARY_API_SECRET:'test-secret'});
 const id='nss/uat/legacy/example', bytes=Buffer.from('test');
 try{
  let calls=0;
  global.fetch=async(url,{body})=>{
   calls++;
   assert.equal(url,'https://api.cloudinary.com/v1_1/test-cloud/image/upload');
   assert.equal(body.get('asset_folder'),'nss/uat');
   assert.equal(body.get('public_id'),id);
   const fields=Object.fromEntries(['asset_folder','public_id','overwrite','timestamp','type'].map(k=>[k,body.get(k)]));
   assert.equal(body.get('signature'),cloud.signature(fields,'test-secret'));
   return {ok:true,json:async()=>({public_id:id,type:'upload',resource_type:'image',bytes:bytes.length,secure_url:'https://example.invalid/asset',asset_id:'asset'})};
  };
  assert.equal((await cloud.upload(bytes,{id})).publicId,id);
  await assert.rejects(cloud.upload(bytes,{id:'nss/production/legacy/example'}),/Invalid asset namespace/);
  assert.equal(calls,1);
  global.fetch=async()=>({ok:false,status:403});
  await assert.rejects(cloud.upload(bytes,{id}),/HTTP 403/);
 }finally{
  global.fetch=fetchBefore;
  for(const key of ['NSS_DATA_NAMESPACE','NSS_CLOUDINARY_CLOUD_NAME','NSS_CLOUDINARY_API_KEY','NSS_CLOUDINARY_API_SECRET']){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}
 }
});
test('provider error categorization is useful and never echoes raw response credentials',async()=>{const r={status:403,json:async()=>({error:{message:'Folder access denied for api key SECRET_EXAMPLE'}})};assert.equal(await cloud.failure(r,'upload'),'Cloudinary upload failed (HTTP 403): folder access denied')});

test('quota diagnostics distinguish reported, estimated, absent, malformed and denied data',async()=>{
 const keys=['NSS_CLOUDINARY_CLOUD_NAME','NSS_CLOUDINARY_API_KEY','NSS_CLOUDINARY_API_SECRET'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]])),previous=global.fetch;
 try{
  keys.forEach(k=>process.env[k]='synthetic');
  const mock=async x=>{global.fetch=async(url,options)=>{assert.equal(url,'https://api.cloudinary.com/v1_1/synthetic/usage');assert.match(options.headers.Authorization,/^Basic /);return {ok:true,json:async()=>x}};return cloud.usage()};
  const valid=await mock({plan:'Free',credits:{usage:20,limit:25}});assert.equal(valid.percent,80);assert.equal(valid.scope,'product_environment');assert.equal(valid.estimated,false);
  const missing=await mock({plan:'Free',credits:{usage:20}});assert.equal(missing.credits,20);assert.equal(missing.quota,null);assert.equal(missing.percent,null);
  for(const bad of ['', '   ', false, true, 'bad', -1, [], {}]){
   const out=await mock({plan:'Free',credits:{usage:bad,limit:25},storage:{usage:1e9},bandwidth:{usage:1e9},transformations:{usage:1000}});assert.equal(out.credits,null);assert.equal(out.percent,null);assert.equal(out.estimated,false);
   const badQuota=await mock({credits:{usage:20,limit:bad}});assert.equal(badQuota.quota,null);assert.equal(badQuota.percent,null);
  }
  const zero=await mock({credits:{usage:0,limit:25}});assert.equal(zero.percent,0);
  const numeric=await mock({credits:{usage:'18.75',limit:'25'}});assert.equal(numeric.percent,75);
  const estimate=await mock({plan:'Free',credits:{limit:25},storage:{usage:1e9},bandwidth:{usage:1e9},transformations:{usage:1000}});assert.equal(estimate.credits,3);assert.equal(estimate.estimated,true);assert.equal(estimate.percent,null);
  const estimateMissing=await mock({plan:'Free',storage:{usage:1e9},bandwidth:{usage:1e9},transformations:{usage:1000}});assert.equal(estimateMissing.credits,3);assert.equal(estimateMissing.quota,null);
  global.fetch=async()=>({ok:false,status:403,json:async()=>({error:{message:'Provider permission denied for SECRET_FIXTURE'}})});const denied=await cloud.usage();assert.equal(denied.error,'Cloudinary usage failed (HTTP 403): provider permission denied');assert.ok(!JSON.stringify(denied).includes('SECRET_FIXTURE'));
 }finally{global.fetch=previous;for(const k of keys)if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k]}
});
