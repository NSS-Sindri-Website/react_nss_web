'use strict';
const {invariant,cleanText}=require('./nss-domain.cjs');
const animations=['fade','slide','zoom','none'];
function instant(s){
  invariant(typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s),'Choose date and time in IST');
  const t=Date.parse(s+':00+05:30');
  invariant(Number.isFinite(t)&&new Date(t+19800000).toISOString().slice(0,16)===s,'Invalid schedule date or time');
  return new Date(t).toISOString();
}
function httpsLink(s){if(!s)return '';let u;try{u=new URL(s)}catch{invariant(false,'Invalid link')}
  invariant(u.protocol==='https:'&&!u.username&&!u.password,'Use a secure HTTPS link');return u.toString();}
function bannerData(v,asset,attachment){
  invariant(animations.includes(v.animation),'Choose an animation');
  const startsAt=instant(v.startLocal),endsAt=instant(v.endLocal);invariant(endsAt>startsAt,'End date must follow start date');
  const priority=Number(v.priority||0);invariant(Number.isInteger(priority)&&priority>=0&&priority<=999,'Priority must be 0–999');
  invariant(!asset||(asset.access==='upload'&&['image','video'].includes(asset.resource)&&asset.purpose==='banner'&&asset.url),'Invalid banner media');
  invariant(!attachment||(attachment.access==='upload'&&attachment.purpose==='banner_attachment'&&attachment.url),'Invalid attachment');
  return {title:cleanText(v.title||'',160,true),description:cleanText(v.description||'',1500),startLocal:v.startLocal,endLocal:v.endLocal,startsAt,endsAt,animation:v.animation,priority,published:v.published===true,archived:v.archived===true,link:httpsLink(v.link),linkLabel:cleanText(v.linkLabel||'Learn more',50,true),mediaId:v.mediaId||null,mediaUrl:asset?.url||'',mediaType:asset?.resource||'',mediaFormat:asset?.format||'',attachmentId:v.attachmentId||null,attachmentUrl:attachment?.url||'',attachmentName:attachment?.filename||''};
}
function activeBanners(records,at=new Date().toISOString()){return records.filter(r=>r.published&&!r.archived&&r.startsAt<=at&&at<r.endsAt).sort((a,b)=>b.priority-a.priority||String(b.updatedAt).localeCompare(String(a.updatedAt))).map(r=>Object.fromEntries(['id','title','description','startsAt','endsAt','animation','link','linkLabel','mediaUrl','mediaType','mediaFormat','attachmentUrl','attachmentName','updatedAt'].map(k=>[k,r[k]])));}
module.exports={instant,httpsLink,bannerData,activeBanners};
