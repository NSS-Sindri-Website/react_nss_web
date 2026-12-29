'use strict';
const db=require('./firebase-rest.cjs');let recent=new Map();
const expired=(row,at=Date.now())=>row.data?.target==='gallery'&&row.data?.action==='upload'&&Number.isFinite(Date.parse(row.data.at))&&Date.parse(row.data.at)<=at-30*86400000;
async function prune(){const ns=db.config().namespace;if(ns.startsWith('qa-'))return 0;const t=Date.now();if(t-(recent.get(ns)||0)<3600000)return 0;const records=await db.whereEqual('audit','target','gallery');const due=records.filter(r=>expired(r,t));for(let i=0;i<due.length;i+=100)await db.commit(due.slice(i,i+100).map(r=>db.remove('audit',r.id,r.updateTime)));recent.set(ns,t);return due.length}
module.exports={expired,prune};
