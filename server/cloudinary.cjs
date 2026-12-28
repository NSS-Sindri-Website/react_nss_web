'use strict';
const crypto=require('node:crypto');
const {invariant,DomainError}=require('./nss-domain.cjs');
function config(){
 const {NSS_CLOUDINARY_CLOUD_NAME:cloud,NSS_CLOUDINARY_API_KEY:key,NSS_CLOUDINARY_API_SECRET:secret}=process.env;
 invariant(cloud&&/^[a-zA-Z0-9_-]+$/.test(cloud)&&key&&secret,'Cloudinary not configured',503);
 return {cloud,key,secret};
}
function signature(params,secret){return crypto.createHash('sha256').update(Object.keys(params).sort().map(k=>`${k}=${params[k]}`).join('&')+secret).digest('hex');}
async function upload(buffer,{id,filename,access='upload',resource='image'}={}){
 const {cloud,key,secret}=config();
 invariant(Buffer.isBuffer(buffer)&&buffer.length>0&&buffer.length<=10*1024*1024,'Image/file exceeds upload limit');
 invariant(/^nss\/[a-z0-9_/-]+$/.test(id),'Invalid asset ID');
 invariant(['upload','authenticated'].includes(access)&&['image','raw','video'].includes(resource),'Invalid storage type');
 const parts=id.split('/');
 invariant(parts.length>=4&&parts[1]===(process.env.NSS_DATA_NAMESPACE||'uat'),'Invalid asset namespace');
 // Dynamic-folder mode separates asset_folder from the delivery public_id.
 // Keep all API writes inside the explicitly authorized environment folder.
 const params={asset_folder:parts.slice(0,2).join('/'),public_id:id,overwrite:'false',timestamp:String(Math.floor(Date.now()/1000)),type:access};
 const form=new FormData();for(const [k,v] of Object.entries(params))form.set(k,v);
 form.set('api_key',key);form.set('signature',signature(params,secret));form.set('file',new Blob([buffer]),filename||'upload');
 const r=await fetch(`https://api.cloudinary.com/v1_1/${cloud}/${resource}/upload`,{method:'POST',body:form});
 if(!r.ok)throw new DomainError(`Cloudinary upload failed (HTTP ${r.status})`,503);
 const body=await r.json();
 invariant(body.public_id===id&&body.type===access&&body.resource_type===resource,'Unexpected cloud asset response',503);
 invariant(body.bytes===buffer.length,'Cloud asset size does not match uploaded data',503);
 return {publicId:body.public_id,assetId:body.asset_id,version:body.version,format:body.format||'',bytes:body.bytes,resource,access,...(access==='upload'?{url:body.secure_url}:{})};
}
function downloadUrl(asset){const {cloud,key,secret}=config();invariant(asset?.access==='authenticated'&&asset.assetId,'Invalid private asset');const t=Math.floor(Date.now()/1000),params={asset_id:asset.assetId,timestamp:String(t),expires_at:String(t+90),attachment:'true'};return `https://api.cloudinary.com/v1_1/${cloud}/asset/download?`+new URLSearchParams({...params,api_key:key,signature:signature(params,secret)});}
module.exports={config,signature,upload,downloadUrl};
