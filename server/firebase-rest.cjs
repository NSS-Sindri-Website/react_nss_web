'use strict';
// Server-side only. No service credentials are sent to browser code.
const crypto=require('node:crypto');
const {AsyncLocalStorage}=require('node:async_hooks');
const qaContext=new AsyncLocalStorage(),readContext=new AsyncLocalStorage();
const {DomainError,invariant}=require('./nss-domain.cjs');
const sql=require('./mysql-storage.cjs');
const mysqlEnabled=()=>process.env.NSS_DATA_BACKEND==='mysql';
let cachedToken=null;const pendingTokens=new Map();
function config(){
  const namespace=qaContext.getStore()?.namespace||readContext.getStore()||process.env.NSS_DATA_NAMESPACE||'uat';
  invariant(/^[a-z][a-z0-9_-]{0,32}$/.test(namespace),'Invalid data namespace',503);
  if(process.env.VERCEL_ENV==='production')invariant(namespace==='prod','Production namespace must be prod',503);
  if(process.env.VERCEL_ENV==='preview'&&!readContext.getStore()&&!qaContext.getStore())invariant(namespace==='uat','Preview namespace must be uat',503);
  const encoded=process.env.NSS_FIREBASE_SERVICE_ACCOUNT_B64;
  // Production MySQL still uses canonical document names as a wire format,
  // but neither data service nor verified-email login requires a Firebase SA.
  const prodMysql=process.env.VERCEL_ENV==='production'&&mysqlEnabled()&&process.env.NSS_DATA_NAMESPACE==='prod'&&namespace==='prod';
  let sa=null;
  if(encoded){
    try{sa=JSON.parse(Buffer.from(encoded,'base64').toString('utf8'));}catch{throw new DomainError('Invalid Firebase configuration',503);}
    invariant(sa?.project_id==='nss-bit-sindri'&&sa.client_email&&sa.private_key,'Unexpected Firebase service account project',503);
  }else invariant(prodMysql,'Firebase service account not configured',503);
  return {sa,namespace,base:`projects/${sa?.project_id||'nss-bit-sindri'}/databases/(default)/documents`};
}
function dataServiceAccount(){
 const {sa,namespace}=config();
 invariant(!(process.env.VERCEL_ENV==='production'&&mysqlEnabled()&&namespace==='prod'),'Firebase data access is disabled for production MySQL',403);
 invariant(sa,'Firebase service account not configured',503);
 return sa;
}
function signedAssertion(sa,scope="https://www.googleapis.com/auth/datastore"){
 const now=Math.floor(Date.now()/1000), enc=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url');
 const body=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iss:sa.client_email,scope,aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
 const signature=crypto.sign('RSA-SHA256',Buffer.from(body),sa.private_key).toString('base64url');return body+'.'+signature;
}
async function accessToken(){
 const sa=dataServiceAccount();if(cachedToken&&cachedToken.email===sa.client_email&&cachedToken.expires>Date.now()+60000)return cachedToken.token;
 if(pendingTokens.has(sa.client_email))return pendingTokens.get(sa.client_email);
 const pending=(async()=>{
  const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:signedAssertion(sa)})});
  if(!r.ok)throw new DomainError('Firebase authentication unavailable',503);
  const v=await r.json();cachedToken={email:sa.client_email,token:v.access_token,expires:Date.now()+v.expires_in*1000};return cachedToken.token;
 })().finally(()=>pendingTokens.delete(sa.client_email));
 pendingTokens.set(sa.client_email,pending);return pending;
}
function value(v){
 if(v===null)return {nullValue:null};if(typeof v==='boolean')return {booleanValue:v};if(typeof v==='string')return {stringValue:v};
 if(typeof v==='number'){invariant(Number.isFinite(v),'Invalid number');return Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v};}
 if(Array.isArray(v))return {arrayValue:{values:v.map(value)}};
 if(typeof v==='object')return {mapValue:{fields:fields(v)}};throw new DomainError('Unsupported Firestore value');
}
function fields(v){return Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).map(([k,x])=>[k,value(x)]));}
function decode(v){if('nullValue' in v)return null;if('stringValue' in v)return v.stringValue;if('booleanValue' in v)return v.booleanValue;if('integerValue' in v)return Number(v.integerValue);if('doubleValue' in v)return v.doubleValue;if('timestampValue' in v)return v.timestampValue;if('arrayValue' in v)return (v.arrayValue.values||[]).map(decode);if('mapValue' in v)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,decode(x)]));return null;}
function fromDocument(d){return {data:Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,decode(v)])),updateTime:d.updateTime,id:d.name.split('/').pop()};}
function name(collection,id){invariant(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(collection)&&typeof id==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(id),'Invalid collection or document key');const {base,namespace}=config();return `${base}/nssWorkspaces/${namespace}/${collection}/${id}`;}
function collectionName(collection){return name(collection,'placeholder').replace(/\/placeholder$/,'');}
async function request(method,resource,body){
 const response=await fetch('https://firestore.googleapis.com/v1/'+resource,{method,headers:{Authorization:`Bearer ${await accessToken()}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(response.status===404)return null;if(!response.ok){if([409,412].includes(response.status))throw new DomainError('Record changed; reload before retry',409);if(response.status===429)throw new DomainError('Firebase quota exhausted; retry after quota reset',503);throw new DomainError('Firebase request failed',response.status===403?403:503);}
 return response.json();
}
async function get(collection,id){if(mysqlEnabled()){name(collection,id);return sql.send(config().namespace,'get',{collection,id},!!readContext.getStore());}let r=await request('GET',name(collection,id));return r?fromDocument(r):null;}
async function list(collection,max=3000){if(mysqlEnabled()){collectionName(collection);return sql.send(config().namespace,'list',{collection,max},!!readContext.getStore());}let pageToken='',rows=[];do{const r=await request('GET',collectionName(collection)+'?'+new URLSearchParams({pageSize:'300',...(pageToken?{pageToken}:{})}));rows.push(...(r?.documents||[]).map(fromDocument));pageToken=r?.nextPageToken||'';invariant(rows.length<=max,'Collection exceeds safe report limit',413);}while(pageToken);return rows;}
async function whereEqual(collection,field,equals,max=3000){
 invariant(/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(field),'Invalid query field');
 if(mysqlEnabled()){collectionName(collection);return sql.send(config().namespace,'whereEqual',{collection,field,equals,max},!!readContext.getStore());}
 const parent=collectionName(collection).replace(/\/[^/]+$/,'');
 const response=await request('POST',parent+':runQuery',{structuredQuery:{from:[{collectionId:collection}],where:{fieldFilter:{field:{fieldPath:field},op:'EQUAL',value:value(equals)}},limit:max+1}});
 const result=(response||[]).filter(x=>x.document).map(x=>fromDocument(x.document));invariant(result.length<=max,'Collection exceeds safe report limit',413);return result;
}
// Sorted Firestore cursor: date filtering uses the existing single-field at index.
async function auditPage({size,actor='',from='',to='',cursor=null}){
 if(mysqlEnabled())return sql.send(config().namespace,'auditPage',{size,actor,from,to,cursor},!!readContext.getStore());
 const parent=collectionName('audit').replace(/\/[^/]+$/,'');
 const where=[];if(from)where.push({fieldFilter:{field:{fieldPath:'at'},op:'GREATER_THAN_OR_EQUAL',value:{stringValue:from}}});if(to)where.push({fieldFilter:{field:{fieldPath:'at'},op:'LESS_THAN',value:{stringValue:to}}});
 const base={from:[{collectionId:'audit'}],orderBy:[{field:{fieldPath:'at'},direction:'DESCENDING'},{field:{fieldPath:'__name__'},direction:'DESCENDING'}],...(where.length?{where:where.length===1?where[0]:{compositeFilter:{op:'AND',filters:where}}}:{})};
 const result=[];let last=cursor,more=true,scanned=0;
 // Actor search is case insensitive; bounded scans avoid an unindexed compound query.
 while(result.length<size&&more&&scanned<500){
  const limit=actor?100:Math.min(101,size-result.length+1);
  const q={...base,limit,...(last?{startAt:{values:[{stringValue:last.at},{referenceValue:name('audit',last.id)}],before:false}}:{})};
  const wire=await request('POST',parent+':runQuery',{structuredQuery:q});
  const batch=(wire||[]).filter(x=>x.document).map(x=>fromDocument(x.document));more=batch.length===limit;
  for(let i=0;i<batch.length;i++){const x=batch[i];last={id:x.id,at:x.data.at};scanned++;const r={...x.data,id:x.id};if(!actor||[r.name,r.uid].some(v=>String(v||'').toLowerCase().includes(actor)))result.push(r);if(result.length===size){more=more||i<batch.length-1;break;}}
  if(!batch.length)more=false;
 }
 return {rows:result,nextCursor:more?last:null,scanned};
}
function create(collection,id,data){return {update:{name:name(collection,id),fields:fields(data)},currentDocument:{exists:false}};}
function replace(collection,id,data,updateTime){invariant(updateTime,'An update requires a verified previous version',409);return {update:{name:name(collection,id),fields:fields(data)},currentDocument:{updateTime}};}
function remove(collection,id,updateTime){invariant(updateTime,'A deletion requires a verified previous version',409);return {delete:name(collection,id),currentDocument:{updateTime}};}
async function commit(writes){if(Array.isArray(writes)&&!writes.length)return {writeResults:[]};
 invariant(!readContext.getStore(),'Cross-namespace access is read-only',403);
 invariant(Array.isArray(writes)&&writes.length>0&&writes.length<=450,'Invalid number of writes');
 const qa=qaContext.getStore();if(qa){const prefix=config().base+'/nssWorkspaces/'+qa.namespace+'/';for(const w of writes){const target=w.update?.name||w.delete;invariant(typeof target==='string'&&target.startsWith(prefix),'QA write escaped isolated workspace',403);if(w.update)qa.documents.add(target);}}
 if(mysqlEnabled()){const namespace=config().namespace;return sql.send(namespace,'commit',{writes:writes.map(w=>sql.parseWrite(w,namespace,decode))});}
 return request('POST',config().base+':commit',{writes});
}
async function uatMaintenanceHealth(){invariant(process.env.VERCEL_ENV==='preview'&&process.env.NSS_DATA_NAMESPACE==='uat'&&mysqlEnabled()&&config().namespace==='uat'&&!readContext.getStore()&&!qaContext.getStore(),'UAT maintenance is restricted to the isolated MySQL preview',403);return sql.send('uat','health');}
async function commitUatMaintenance(writes,expected,operation,fingerprint){
 invariant(process.env.VERCEL_ENV==='preview'&&process.env.NSS_DATA_NAMESPACE==='uat'&&mysqlEnabled()&&config().namespace==='uat'&&!readContext.getStore()&&!qaContext.getStore(),'UAT maintenance is restricted to the isolated MySQL preview',403);
 invariant(Array.isArray(writes)&&writes.length>1&&writes.length<=5001,'Invalid maintenance write count',413);
 const data={writes:writes.map(w=>sql.parseWrite(w,'uat',decode)),expected,operation,fingerprint};
 invariant(Buffer.byteLength(JSON.stringify(data),'utf8')<=11*1024*1024,'Maintenance payload exceeds safe size. Request a reviewed maintenance window.',413);
 return sql.send('uat','uatMaintenanceCommit',data);
}
async function withQaWorkspace(fn){
 invariant(process.env.VERCEL_ENV==='preview'&&!qaContext.getStore()&&config().namespace==='uat','Integration QA is restricted to the UAT preview',403);
 const scope={namespace:'qa-'+crypto.randomBytes(10).toString('hex'),documents:new Set()};
 return qaContext.run(scope,async()=>{let result,error;try{result=await fn();}catch(e){error=e;}
 const documents=[...scope.documents];
 try{if(documents.length)await commit(documents.map(deletePath=>({delete:deletePath})));const collections=[...new Set(documents.map(p=>p.split('/').at(-2)))];const remaining=await Promise.all(collections.map(c=>list(c)));invariant(remaining.every(r=>r.length===0),'Isolated QA cleanup verification failed',500);}catch(e){throw new DomainError('Isolated QA cleanup failed: '+scope.namespace,500);}
 if(error)throw error;return {...result,cleaned:documents.length,workspace:scope.namespace};});
}
async function verifyIdToken(token){
 invariant(typeof token==='string'&&token.length>0&&token.length<12000,'Invalid login token',401);
 const key=process.env.NSS_FIREBASE_WEB_API_KEY;invariant(key,'Firebase web API key not configured',503);
 const response=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(key),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token})});
 if(!response.ok)throw new DomainError('Session expired or invalid',401);
 const body=await response.json(),u=body.users?.[0];invariant(u&&u.localId&&u.emailVerified===true&&!u.disabled,'A verified active email is required',403);
 // Provider has already validated this exact token via accounts:lookup above.
 // Extract auth_time only if the signed claims describe the same verified identity/project.
 // The metadata is optional for ordinary legacy login; destructive reauth fails closed without it.
 let authTime=null,authProvider=null;
 try{
  const parts=token.split('.');invariant(parts.length===3,'Invalid token claims');
  const claims=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
  const seconds=Math.floor(Date.now()/1000);
  if(claims.sub===u.localId&&(!claims.user_id||claims.user_id===u.localId)&&claims.aud==='nss-bit-sindri'&&claims.iss==='https://securetoken.google.com/nss-bit-sindri'&&Number.isSafeInteger(claims.auth_time)&&claims.auth_time>0&&Number.isSafeInteger(claims.iat)&&claims.auth_time<=claims.iat&&claims.iat<=seconds+5&&Number.isSafeInteger(claims.exp)&&claims.exp>seconds){authTime=claims.auth_time;authProvider=typeof claims.firebase?.sign_in_provider==='string'?claims.firebase.sign_in_provider:null;}
 }catch{}
 return {uid:u.localId,email:u.email,name:u.displayName||u.email,verifiedEmail:u.emailVerified===true,authTime,authProvider};
}
async function readLegacyContacts(){
 const sa=dataServiceAccount();const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:signedAssertion(sa,"https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email")})});
 invariant(r.ok,"Legacy contact authorization unavailable",503);const token=(await r.json()).access_token;
 const response=await fetch("https://nss-bit-sindri-default-rtdb.asia-southeast1.firebasedatabase.app/contactus.json",{headers:{Authorization:"Bearer "+token}});
 invariant(response.ok,"Legacy contacts could not be read. Check Realtime Database read permission.",503);const data=await response.json();invariant(data===null||(typeof data==="object"&&!Array.isArray(data)),"Unexpected legacy contact format",503);return data;
}
function permittedReadNamespace(namespace){return !qaContext.getStore()&&(namespace==="prod"||(namespace==="uat"&&process.env.NSS_DATA_NAMESPACE==="prod"&&!process.env.VERCEL_ENV&&process.env.NSS_ALLOW_PRODUCTION_SEED==="true"));}
function listFromNamespace(namespace,collection){invariant(permittedReadNamespace(namespace),"Invalid source namespace",403);return readContext.run(namespace,()=>list(collection));}
function getFromNamespace(namespace,collection,id){invariant(permittedReadNamespace(namespace),"Invalid source namespace",403);return readContext.run(namespace,()=>get(collection,id));}

function strictDecode(v){
 invariant(v&&typeof v==='object','Invalid Firebase field',503);
 if('integerValue' in v){const n=Number(v.integerValue);invariant(Number.isSafeInteger(n),'Unsupported integer precision; manual migration required',409);return n;}
 if('arrayValue' in v)return (v.arrayValue.values||[]).map(strictDecode);
 if('mapValue' in v)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,strictDecode(x)]));
 invariant(['nullValue','booleanValue','stringValue','doubleValue','timestampValue'].some(k=>k in v),'Unsupported Firebase field type; migration stopped',409);
 return decode(v);
}
async function firestoreSnapshotCollections(readTime){
 invariant(config().namespace==='uat'&&!qaContext.getStore()&&!readContext.getStore(),'Snapshot is restricted to UAT',403);
 let pageToken='',all=[];do{const r=await request('POST',config().base+'/nssWorkspaces/uat:listCollectionIds',{pageSize:100,readTime,...(pageToken?{pageToken}:{})});all.push(...(r?.collectionIds||[]));pageToken=r?.nextPageToken||'';invariant(all.length<=100,'Too many collections; review migration inventory',413);}while(pageToken);
 return [...new Set(all)].sort();
}
async function firestoreSnapshotCollection(collection,readTime){
 invariant(config().namespace==='uat'&&!qaContext.getStore()&&!readContext.getStore(),'Snapshot is restricted to UAT',403);let pageToken='',rows=[];
 do{const r=await request('GET',collectionName(collection)+'?'+new URLSearchParams({pageSize:'300',readTime,...(pageToken?{pageToken}:{})}));rows.push(...(r?.documents||[]).map(x=>({id:x.name.split('/').pop(),data:Object.fromEntries(Object.entries(x.fields||{}).map(([k,v])=>[k,strictDecode(v)]))})));pageToken=r?.nextPageToken||'';invariant(rows.length<=20000,'Too many documents; manual migration required',413);}while(pageToken);
 return rows;
}

module.exports={firestoreSnapshotCollections,firestoreSnapshotCollection,listFromNamespace,getFromNamespace,readLegacyContacts,auditPage,config,fields,decode,fromDocument,name,collectionName,get,list,whereEqual,create,replace,remove,commit,verifyIdToken,withQaWorkspace,uatMaintenanceHealth,commitUatMaintenance};

