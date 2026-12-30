import React from 'react';

export const sharedMediaNotice='Shared Cloudinary storage: UAT and Production may reference the same original files. Editing, overwriting or deleting an original directly in Cloudinary can affect both websites. This app only changes or removes the current environment’s record/reference; original files remain protected.';

export function SharedMediaWarning(){
 return <aside className="nss-message" role="note"><strong>Shared Cloudinary media</strong><br/>{sharedMediaNotice}</aside>;
}
export function confirmMediaChange(action){
 return window.confirm(action+'\n\n'+sharedMediaNotice+'\n\nContinue with this environment’s record only?');
}
const collections=new Set(['gallery','events','volunteers','hero','sponsors','documents','banners']);
export const isMediaCollection=c=>collections.has(c);
const mediaFields=['assetId','photoUrl','photoFit','photoPosition','photoX','photoY','photoZoom','eventPhotos','attachments','mediaId','mediaUrl','mediaType','attachmentId','attachmentUrl'];
export function mediaChanged(collection,before,after){
 if(!before||!isMediaCollection(collection))return false;
 return mediaFields.some(k=>JSON.stringify(before[k]??null)!==JSON.stringify(after?.[k]??null));
}
export function approvalHasMedia(record){
 const details=record?.details||{},p=details.payload||{},d=p.data||{};
 if(Array.isArray(details.attachments)&&details.attachments.length)return true;
 if(record?.kind!=='workspace_change')return false;
 if(details.action==='heroDelete')return true;
 if(typeof p.mediaChanged==='boolean')return p.mediaChanged;
 return details.action==='save'&&isMediaCollection(p.collection)&&(Boolean(p.version)||mediaFields.some(k=>Array.isArray(d[k])?d[k].length>0:Boolean(d[k])));
}
