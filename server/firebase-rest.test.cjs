'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const rest=require('./firebase-rest.cjs');
test('Firestore serialization preserves whole paise, nested fields and null',()=>{const data={amountPaise:12345,active:true,roles:['president'],details:{event:null,remarks:'verified'}};const wire={name:'projects/p/databases/(default)/documents/nssWorkspaces/uat/test/x',fields:rest.fields(data),updateTime:'v1'};assert.deepEqual(rest.fromDocument(wire),{id:'x',data,updateTime:'v1'});});
test('server refuses unconfigured Firebase service credentials',()=>{const old=process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64;delete process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64;try{assert.throws(()=>rest.config(),/not configured/);}finally{if(old!==undefined)process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64=old;}});
test('attendance query targets one workspace and one field using Firestore structured query',async()=>{
 const crypto=require('node:crypto'),old=process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64,ns=process.env.NSS_DATA_NAMESPACE,fetch=global.fetch;
 const {privateKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});const key=privateKey.export({type:'pkcs8',format:'pem'});
 process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64=Buffer.from(JSON.stringify({project_id:'nss-bit-sindri',client_email:'test-query@example.invalid',private_key:key})).toString('base64');process.env.NSS_DATA_NAMESPACE='uat';
 let checked=false,tokenCalls=0;global.fetch=async(url,options)=>{
  if(url==='https://oauth2.googleapis.com/token'){tokenCalls++;return {ok:true,json:async()=>({access_token:'fake-test-token',expires_in:3600})};}
  assert.match(url,/\/nssWorkspaces\/uat:runQuery$/);assert.equal(options.method,'POST');const q=JSON.parse(options.body).structuredQuery;
  assert.deepEqual(q.from,[{collectionId:'attendance'}]);assert.equal(q.where.fieldFilter.field.fieldPath,'volunteerId');assert.deepEqual(q.where.fieldFilter.value,{stringValue:'member'});assert.equal(q.where.fieldFilter.op,'EQUAL');checked=true;
  return {ok:true,json:async()=>[{document:{name:'projects/nss-bit-sindri/databases/(default)/documents/nssWorkspaces/uat/attendance/a',fields:rest.fields({volunteerId:'member',present:true}),updateTime:'v1'}}]};
 };
 try{const [rows]=await Promise.all(Array.from({length:3},()=>rest.whereEqual('attendance','volunteerId','member')));assert.equal(tokenCalls,1);assert.equal(checked,true);assert.equal(rows[0].data.present,true);}
 finally{global.fetch=fetch;if(old===undefined)delete process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64;else process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64=old;if(ns===undefined)delete process.env.NSS_DATA_NAMESPACE;else process.env.NSS_DATA_NAMESPACE=ns;}
});
