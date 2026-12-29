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
