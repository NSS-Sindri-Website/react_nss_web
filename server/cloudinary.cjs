'use strict';
const crypto=require('node:crypto');
const {invariant,DomainError}=require('./nss-domain.cjs');
function config(){
 const {NSS_CLOUDINARY_CLOUD_NAME:cloud,NSS_CLOUDINARY_API_KEY:key,NSS_CLOUDINARY_API_SECRET:secret}=process.env;
 invariant(cloud&&/^[a-zA-Z0-9_-]+$/.test(cloud)&&key&&secret,'Cloudinary not configured',503);
 return {cloud,key:key.trim(),secret:secret.trim()};
}
function signature(params,secret){return crypto.createHash('sha256').update(Object.keys(params).sort().map(k=>`${k}=${params[k]}`).join('&')+secret).digest('hex');}
function sharedAssetId(buffer,resource,access){return 'nss/shared/'+access+'/'+resource+'/'+crypto.createHash('sha256').update(buffer).digest('hex');}
async function upload(buffer,{id,filename,access='upload',resource='image'}={}){
 const {cloud,key,secret}=config();
 invariant(Buffer.isBuffer(buffer)&&buffer.length>0&&buffer.length<=10*1024*1024,'Image/file exceeds upload limit');
 invariant(/^nss\/[a-z0-9_/-]+$/.test(id),'Invalid asset ID');
 invariant(['upload','authenticated'].includes(access)&&['image','raw','video'].includes(resource),'Invalid storage type');
 const parts=id.split('/'),namespace=process.env.NSS_DATA_NAMESPACE||'uat';
 invariant(['uat','prod'].includes(namespace),'Invalid media workspace');
 invariant(parts.length>=4&&(parts[1]===namespace||id===sharedAssetId(buffer,resource,access)),'Invalid asset namespace');
 // Dynamic-folder mode separates asset_folder from the delivery public_id.
 // Keep all API writes inside the explicitly authorized environment folder.
 const params={asset_folder:'nss/'+namespace,public_id:id,overwrite:'false',timestamp:String(Math.floor(Date.now()/1000)),type:access};
 const form=new FormData();for(const [k,v] of Object.entries(params))form.set(k,v);
 form.set('api_key',key);form.set('signature',signature(params,secret));form.set('file',new Blob([buffer]),filename||'upload');
 let r;try{r=await fetch(`https://api.cloudinary.com/v1_1/${cloud}/${resource}/upload`,{method:'POST',body:form,signal:AbortSignal.timeout(15000)});}catch{throw new DomainError('Cloudinary upload connection failed; retry or contact Technical Head',503);}
 if(!r.ok)throw new DomainError(await failure(r,'upload'),503);
 const body=await r.json();
 invariant(body.public_id===id&&body.type===access&&body.resource_type===resource,'Unexpected cloud asset response',503);
 invariant(body.bytes===buffer.length,'Cloud asset size does not match uploaded data',503);
 return {publicId:body.public_id,assetId:body.asset_id,version:body.version,format:body.format||'',bytes:body.bytes,resource,access,...(access==='upload'?{url:body.secure_url}:{})};
}
async function failure(response,action){
 let reason='';try{const body=await response.json();const msg=String(body?.error?.message||'').toLowerCase();if(/folder/.test(msg)&&/permission|access|authoriz|forbid|not allowed/.test(msg))reason='folder access denied';else if(/signature|api.key|credential/.test(msg))reason='credential or signature rejected';else if(/permission|authoriz|forbid|access denied|not allowed/.test(msg))reason='provider permission denied';else if(/quota|limit|credits/.test(msg))reason='provider limit reached';else if(/pdf|file type|format/.test(msg))reason='file format restricted';}catch{}
 return 'Cloudinary '+action+' failed (HTTP '+response.status+')'+(reason?': '+reason:'');
}
// The Admin API reports the selected product environment, not necessarily the whole account.
const usageNumber=v=>{if(typeof v!=="number"&&(typeof v!=="string"||!/^\d+(?:\.\d+)?$/.test(v.trim())))return null;const n=Number(v);return Number.isFinite(n)&&n>=0?n:null;};
async function usage(){
 try{
  const {cloud,key,secret}=config();
  const r=await fetch('https://api.cloudinary.com/v1_1/'+cloud+'/usage',{headers:{Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64')},signal:AbortSignal.timeout(8000)});
  if(!r.ok)return {error:await failure(r,'usage'),scope:'product_environment'};
  const x=await r.json();
  const storage=usageNumber(x.storage?.usage),bandwidth=usageNumber(x.bandwidth?.usage),transformations=usageNumber(x.transformations?.usage),plan=typeof x.plan==='string'?x.plan:'';
  const used=usageNumber(x.credits?.usage),limit=usageNumber(x.credits?.limit);
  // Preserve the existing optional component-based estimate, but never infer the quota.
  // A malformed explicitly supplied credit figure must not be silently interpreted as zero.
  const estimate=x.credits?.usage==null&&/free/i.test(plan)&&[storage,bandwidth,transformations].every(v=>v!==null);
  const credits=estimate?usageNumber((storage+bandwidth)/1e9+transformations/1000):used,quota=limit>0?limit:null;
  const percent=!estimate&&credits!==null&&quota!==null?usageNumber(credits/quota*100):null;
  return {scope:'product_environment',plan,storage,bandwidth,transformations,credits,quota,estimated:estimate,percent};
 }catch(e){return {scope:'product_environment',error:e instanceof DomainError?'Cloudinary credentials are not configured':'Cloudinary usage request unavailable'}}
}
function downloadUrl(asset){const {cloud,key,secret}=config();invariant(asset?.access==='authenticated'&&asset.assetId,'Invalid private asset');const t=Math.floor(Date.now()/1000),params={asset_id:asset.assetId,timestamp:String(t),expires_at:String(t+90),attachment:'true'};return `https://api.cloudinary.com/v1_1/${cloud}/asset/download?`+new URLSearchParams({...params,api_key:key,signature:signature(params,secret)});}
module.exports={usage,sharedAssetId,config,signature,upload,downloadUrl,failure};
