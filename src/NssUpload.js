import React from 'react';
// Re-encode oversize still images locally before transmission. Originals are not modified.
export async function fitUploadImage(file,limit,progress=()=>{}){
 if(file.size<=limit)return file;
 if(!/image\/(jpeg|png|webp)/i.test(file.type)&&!/\.(jpe?g|png|webp)$/i.test(file.name))return file;
 progress(0,'Compressing image');
 const url=URL.createObjectURL(file);
 try{
  const image=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('Unable to decode image'));img.src=url});
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  if(!ctx)throw Error('Image compression unavailable');
  let scale=Math.min(1,2400/Math.max(image.naturalWidth,image.naturalHeight));
  for(let i=0;i<5;i++){
   canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
   for(const quality of [0.88,0.76,0.64]){const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));if(blob&&blob.size<=limit)return new File([blob],file.name.replace(/\.[^.]+$/,'.jpg'),{type:'image/jpeg',lastModified:file.lastModified});}
   scale*=0.75;
  }
  throw Error('Image remains too large after compression; choose a smaller photo.');
 }finally{URL.revokeObjectURL(url)}
}
export async function optimizeVolunteerPhoto(file,progress=()=>{}){
 if(!/image\/(jpeg|png|webp)/i.test(file.type)&&!/\.(jpe?g|png|webp)$/i.test(file.name))throw Error('Choose a JPG, PNG or WebP photo.');
 progress(0,'Optimizing photo');const url=URL.createObjectURL(file);
 try{const img=await new Promise((resolve,reject)=>{const x=new Image();x.onload=()=>resolve(x);x.onerror=()=>reject(Error('Unable to decode photo'));x.src=url});const scale=Math.min(1,1440/Math.max(img.naturalWidth,img.naturalHeight));if(scale===1&&file.size<=300000)return file;
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');if(!ctx)throw Error('Photo optimization unavailable');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
 for(const quality of [0.88,0.80,0.72]){let blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',quality));if(!blob||blob.type!=='image/webp')blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));if(blob&&blob.size<=450000){if(scale===1&&file.size<blob.size)return file;const ext=blob.type==='image/webp'?'webp':'jpg';return new File([blob],file.name.replace(/\.[^.]+$/,'')+'.'+ext,{type:blob.type,lastModified:file.lastModified});}}
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.80));if(blob&&blob.size<=2000000)return new File([blob],file.name.replace(/\.[^.]+$/,'')+'.jpg',{type:'image/jpeg',lastModified:file.lastModified});throw Error('Unable to optimize volunteer photo within 2 MB.');
 }finally{URL.revokeObjectURL(url)}
}
export async function uploadWithProgress(file,token,{privateFile=false,context='',action='upload',attachment=false}={},progress=()=>{}){const limit=privateFile||attachment?1000000:context==='hero'?5000000:context==='gallery'?4000000:context==='volunteers'?2000000:2600000;if(!file.size)throw Error('File is empty');if(file.size>limit)throw Error('Maximum file size is '+(limit/1000000)+' MB. Choose a smaller file.');if(!privateFile&&!attachment&&context==='volunteers')file=await optimizeVolunteerPhoto(file,progress);if(!privateFile&&!attachment&&['hero','gallery'].includes(context))file=await fitUploadImage(file,2600000,progress);if(file.size>limit)throw Error(limit===1000000?'Compress receipt / PDF to 1 MB or less.':'Maximum image or media size is 2.6 MB.');progress(0,'Reading file');const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Unable to read selected file'));reader.readAsDataURL(file)});return new Promise((resolve,reject)=>{const xhr=new XMLHttpRequest();xhr.open('POST','/api/nss');xhr.timeout=60000;xhr.setRequestHeader('Content-Type','application/json');xhr.setRequestHeader('Authorization','Bearer '+token);xhr.upload.onprogress=e=>{if(e.lengthComputable)progress(Math.min(99,Math.round(e.loaded/e.total*100)),'Uploading')};xhr.upload.onload=()=>progress(99,'Processing');xhr.onerror=()=>reject(Error('Connection failed. Retry the upload.'));xhr.ontimeout=()=>reject(Error('Upload timed out. Retry the upload.'));xhr.onload=()=>{let r;try{r=JSON.parse(xhr.responseText)}catch{reject(Error('Upload service unavailable (HTTP '+xhr.status+')'));return}if(xhr.status<200||xhr.status>=300){reject(Error(r.error||'Upload failed (HTTP '+xhr.status+')'));return}if(!r.data?.id||(!privateFile&&!r.data.url)){reject(Error('Upload response is incomplete'));return}progress(100,'Uploaded');resolve(r.data)};xhr.send(JSON.stringify({action,private:privateFile,context,attachment,filename:file.name,base64}))})}
export function UploadStatus({items=[]}){return items.length>0&&<ul className="nss-upload-status" aria-live="polite">{items.map(item=><li key={item.key} className={item.error?'failed':item.percent===100?'complete':''}><span className="nss-upload-icon" aria-hidden="true">{item.error?'!':item.percent===100?'✓':item.name.toLowerCase().endsWith('.pdf')?'PDF':'↑'}</span><div><strong>{item.name}</strong>{item.error?<small role="alert">{item.error}</small>:<><progress max="100" value={item.percent||0}/><small>{item.phase||'Waiting'} - {item.percent||0}%</small></>}</div></li>)}</ul>}
