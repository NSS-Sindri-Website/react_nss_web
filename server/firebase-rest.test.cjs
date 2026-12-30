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

test('isolated QA workspace scopes writes, cleans fixtures and refuses production context',async()=>{
 const crypto=require('node:crypto'),old=process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64,ns=process.env.NSS_DATA_NAMESPACE,env=process.env.VERCEL_ENV,fetch=global.fetch;
 const {privateKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64=Buffer.from(JSON.stringify({project_id:'nss-bit-sindri',client_email:'test-qa@example.invalid',private_key:privateKey.export({type:'pkcs8',format:'pem'})})).toString('base64');process.env.NSS_DATA_NAMESPACE='uat';process.env.VERCEL_ENV='preview';
 const docs=new Set();let qaPrefix;global.fetch=async(url,options)=>{if(url==='https://oauth2.googleapis.com/token')return{ok:true,json:async()=>({access_token:'fake-qa-token',expires_in:3600})};if(url.endsWith(':commit')){for(const w of JSON.parse(options.body).writes){const target=w.update?.name||w.delete;assert.ok(target.includes('/nssWorkspaces/qa-'));assert.ok(target.startsWith(qaPrefix));if(w.update)docs.add(target);else docs.delete(target)}return{ok:true,json:async()=>({})}}assert.ok(url.includes('/nssWorkspaces/qa-'));return{ok:true,json:async()=>({documents:[]})}};
 try{const original=rest.name('assets','fixture');const result=await rest.withQaWorkspace(async()=>{qaPrefix=rest.name('assets','fixture').split('/assets/')[0];assert.notEqual(rest.name('assets','fixture'),original);assert.match(rest.config().namespace,/^qa-[a-f0-9]{20}$/);await rest.commit([rest.create('assets','fixture',{synthetic:true})]);await assert.rejects(rest.commit([{delete:original}]),/escaped isolated workspace/);return{checks:['scope']}});assert.equal(result.cleaned,1);assert.equal(docs.size,0);assert.equal(rest.name('assets','fixture'),original);process.env.VERCEL_ENV='production';await assert.rejects(rest.withQaWorkspace(async()=>({})),/restricted to the UAT preview/);}finally{global.fetch=fetch;for(const [k,v] of [['NSS_FIREBASE_SERVICE_ACCOUNT_B64',old],['NSS_DATA_NAMESPACE',ns],['VERCEL_ENV',env]])if(v===undefined)delete process.env[k];else process.env[k]=v;}
});

test('missing Firebase service account is allowed only for explicitly configured production MySQL prod',()=>{
 const keys=['NSS_FIREBASE_SERVICE_ACCOUNT_B64','NSS_DATA_BACKEND','NSS_DATA_NAMESPACE','VERCEL_ENV'];
 const restore=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 const mockAccount=Buffer.from(JSON.stringify({project_id:'nss-bit-sindri',client_email:'fixture@example.invalid',private_key:'synthetic'})).toString('base64');
 try{
  delete process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64;
  for(const [environment,backend,namespace] of [[undefined,'mysql','prod'],['preview','mysql','uat'],['production','firestore','prod'],['production','mysql','uat'],['production','mysql',undefined],['production','mysql','qa-aaaaaaaaaaaaaaaaaaaa'],['preview','mysql','prod']]){
   for(const [k,v] of [['VERCEL_ENV',environment],['NSS_DATA_BACKEND',backend],['NSS_DATA_NAMESPACE',namespace]])if(v===undefined)delete process.env[k];else process.env[k]=v;
   assert.throws(()=>rest.config(),e=>e.status===503);
  }
  Object.assign(process.env,{VERCEL_ENV:'production',NSS_DATA_BACKEND:'mysql',NSS_DATA_NAMESPACE:'prod'});
  assert.deepEqual(rest.config(),{sa:null,namespace:'prod',base:'projects/nss-bit-sindri/databases/(default)/documents'});
  process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64='malformed';assert.throws(()=>rest.config(),/Invalid Firebase configuration/);
  process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64=Buffer.from('null').toString('base64');assert.throws(()=>rest.config(),/Unexpected Firebase service account project/);
  process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64=mockAccount;
  assert.equal(rest.config().sa.project_id,'nss-bit-sindri');
  process.env.VERCEL_ENV='preview';process.env.NSS_DATA_NAMESPACE='uat';assert.equal(rest.config().namespace,'uat');
 }finally{for(const [k,v] of Object.entries(restore))if(v===undefined)delete process.env[k];else process.env[k]=v;}
});

test('production MySQL without Firebase SA supports API homepage, verified identity, writes, gateway health and fails closed for legacy data',async()=>{
 const crypto=require('node:crypto'),sql=require('./mysql-storage.cjs'),handler=require('../api/nss.js');
 const keys=['NSS_FIREBASE_SERVICE_ACCOUNT_B64','NSS_DATA_BACKEND','NSS_DATA_NAMESPACE','VERCEL_ENV','NSS_MYSQL_GATEWAY_URL','NSS_MYSQL_PROD_KEY','NSS_MYSQL_PROD_READ_KEY','NSS_FIREBASE_WEB_API_KEY'];
 const restore=Object.fromEntries(keys.map(k=>[k,process.env[k]])),oldFetch=global.fetch;
 const key='ab'.repeat(32),endpoint='https://gateway.example.invalid/database.php',calls=[],wire=[];
 const res=()=>({headers:{},setHeader(k,v){this.headers[k]=v},status(code){this.code=code;return this},json(body){this.body=body;return this}});
 const row=(id,data)=>({id,data,updateTime:'fixture-version'});
 Object.assign(process.env,{VERCEL_ENV:'production',NSS_DATA_BACKEND:'mysql',NSS_DATA_NAMESPACE:'prod',NSS_MYSQL_GATEWAY_URL:endpoint,NSS_MYSQL_PROD_KEY:key,NSS_MYSQL_PROD_READ_KEY:'cd'.repeat(32),NSS_FIREBASE_WEB_API_KEY:'fixture-web-key'});
 delete process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64;
 global.fetch=async(url,opts)=>{
  if(String(url).startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup?')){
   assert.equal(JSON.parse(opts.body).idToken,'synthetic-token');calls.push('identity');return{ok:true,json:async()=>({users:[{localId:'fixture-user',email:'fixture@example.invalid',emailVerified:true,displayName:'Synthetic'}]})};
  }
  assert.equal(url,endpoint,'Unexpected external network request');
  const h=opts.headers,expected=crypto.createHmac('sha256',Buffer.from(key,'hex')).update(h['X-NSS-Time']+'\n'+h['X-NSS-Nonce']+'\n'+opts.body).digest('hex');
  assert.equal(h['X-NSS-Signature'],expected);assert.match(h['X-NSS-Nonce'],/^[a-f0-9]{32}$/);
  const request=JSON.parse(opts.body);assert.equal(request.namespace,'prod');calls.push(request.operation);wire.push(request);
  const {operation,data}=request;let result;
  if(operation==='health')result={ready:true};
  else if(operation==='get')result=data.collection==='system'&&data.id==='legacyMigration'?row(data.id,{complete:true}):data.collection==='users'?row(data.id,{uid:data.id,active:true,roles:['super_admin'],name:'Synthetic'}):null;
  else if(operation==='list'||operation==='whereEqual')result=[];
  else if(operation==='commit')result={writeResults:[]};
  else throw Error('unexpected operation '+operation);
  return {ok:true,json:async()=>({ok:true,data:result})};
 };
 try{
  assert.deepEqual(await sql.send('prod','health'),{ready:true});
  const home=res();await handler({method:'GET',query:{public:'home'},headers:{}},home);
  assert.equal(home.code,200);assert.deepEqual(home.body.data.events,[]);
  const login=res();await handler({method:'GET',query:{me:'1',portal:'admin'},headers:{authorization:'Bearer synthetic-token'}},login);
  assert.equal(login.code,200);assert.deepEqual(login.body.data.roles,['super_admin']);assert.ok(calls.includes('identity'));
  const submit=res();await handler({method:'POST',headers:{host:'example.invalid'},body:{action:'contactSubmit',name:'Synthetic',number:'0000000000',email:'fixture@example.invalid',message:'Synthetic fixture'}},submit);
  assert.equal(submit.code,200);assert.equal(submit.body.data.success,true);
  const changes=wire.find(r=>r.operation==='commit').data.writes;
  assert.deepEqual(changes.map(x=>x.collection),['contactRate','contacts']);assert.ok(changes.every(x=>x.kind==='create'));
  const unauthorized=res();await handler({method:'GET',query:{collection:'contacts'},headers:{}},unauthorized);assert.equal(unauthorized.code,401);
  const before=calls.length;
  await assert.rejects(rest.readLegacyContacts(),e=>e.status===403);
  await assert.rejects(rest.firestoreSnapshotCollections(new Date().toISOString()),e=>e.status===403);
  await assert.rejects(rest.firestoreSnapshotCollection('contacts',new Date().toISOString()),e=>e.status===403);
  await assert.rejects(rest.withQaWorkspace(async()=>{}),e=>e.status===403);
  assert.throws(()=>rest.getFromNamespace('uat','contacts','fixture'),e=>e.status===403);
  await assert.rejects(rest.commit([{delete:'projects/nss-bit-sindri/databases/(default)/documents/nssWorkspaces/uat/contacts/fixture',currentDocument:{updateTime:'v1'}}]),e=>e.status===403);
  assert.equal(calls.length,before,'Denied paths never reached network');
  process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64=Buffer.from(JSON.stringify({project_id:'nss-bit-sindri',client_email:'fixture@example.invalid',private_key:'synthetic'})).toString('base64');
  await assert.rejects(rest.readLegacyContacts(),e=>e.status===403);assert.equal(calls.length,before);
 }finally{global.fetch=oldFetch;for(const [k,v] of Object.entries(restore))if(v===undefined)delete process.env[k];else process.env[k]=v;}
});
