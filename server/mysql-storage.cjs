'use strict';
// Server-to-server HTTPS only. Never bundle this module into the browser.
const crypto=require('node:crypto');
const {invariant,DomainError}=require('./nss-domain.cjs');
const validNs=n=>n==='uat'||n==='prod'||/^qa-[a-f0-9]{20}$/.test(n);
const readOps=new Set(['get','list','whereEqual','auditPage','inventory','health']);
function credentials(namespace,operation,readOnly=false){
 invariant(validNs(namespace),'Invalid workspace',503);
 const isRead=readOps.has(operation);invariant(!readOnly||isRead,'Cross-namespace writes prohibited',403);
 const env=process.env.VERCEL_ENV;
 if(env==='production')invariant(namespace==='prod','Production cannot read or write UAT',403);
 if(env==='preview'&&namespace==='prod')invariant(readOnly&&isRead,'UAT cannot write production',403);
 const key=namespace==='prod'?(readOnly?process.env.NSS_MYSQL_PROD_READ_KEY:process.env.NSS_MYSQL_PROD_KEY):process.env.NSS_MYSQL_UAT_KEY;
 const url=process.env.NSS_MYSQL_GATEWAY_URL;invariant(typeof key==='string'&&/^[a-f0-9]{64}$/i.test(key)&&typeof url==='string','MySQL gateway credentials not configured',503);
 let endpoint;try{endpoint=new URL(url)}catch{throw new DomainError('Invalid MySQL gateway URL',503)}
 invariant(endpoint.protocol==='https:'&&!endpoint.username&&!endpoint.password&&!endpoint.search&&!endpoint.hash,'Gateway requires a dedicated HTTPS endpoint',503);
 return {key,url:endpoint.toString()};
}
function signedRequest(namespace,operation,data,key,now=Date.now(),nonce=crypto.randomBytes(16).toString('hex')){
 const timestamp=String(Math.floor(now/1000)),body=JSON.stringify({namespace,operation,data});
 const signature=crypto.createHmac('sha256',Buffer.from(key,'hex')).update(timestamp+'\n'+nonce+'\n'+body).digest('hex');
 return {body,headers:{'Content-Type':'application/json','X-NSS-Time':timestamp,'X-NSS-Nonce':nonce,'X-NSS-Signature':signature}};
}
async function send(namespace,operation,data={},readOnly=false){
 const {key,url}=credentials(namespace,operation,readOnly);const {headers,body}=signedRequest(namespace,operation,data,key);
 let response;try{response=await fetch(url,{method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(25000)})}catch{throw new DomainError('Database gateway unavailable',503)}
 let json;try{json=await response.json()}catch{throw new DomainError('Database gateway returned an invalid response',503)}
 if(!response.ok||!json.ok)throw new DomainError(response.status===409?'Record changed; reload before retry':response.status===413?'Collection exceeds safe report limit':response.status===403?'Database gateway access denied':'Database gateway request failed', [403,409,413].includes(response.status)?response.status:503);
 return json.data;
}
function parseWrite(w,namespace,decode){
 const target=w.update?.name||w.delete;
 const m=typeof target==='string'&&target.match(/^projects\/nss-bit-sindri\/databases\/\(default\)\/documents\/nssWorkspaces\/([a-z0-9_-]+)\/([A-Za-z][A-Za-z0-9_-]{0,63})\/([A-Za-z0-9_-]{1,150})$/);
 invariant(m&&m[1]===namespace,'Write escaped workspace',403);
 const p=w.currentDocument;
 if(w.update){invariant(p&&(p.exists===false||typeof p.updateTime==='string'),'Missing write precondition',409);return {collection:m[2],id:m[3],kind:p.exists===false?'create':'replace',version:p.updateTime||null,data:Object.fromEntries(Object.entries(w.update.fields||{}).map(([k,v])=>[k,decode(v)]))};}
 invariant(typeof p?.updateTime==='string'||namespace.startsWith('qa-'),'Deletion requires a verified version',409);
 return {collection:m[2],id:m[3],kind:'delete',version:p?.updateTime||null};
}
module.exports={send,credentials,signedRequest,parseWrite};
