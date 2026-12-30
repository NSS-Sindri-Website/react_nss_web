'use strict';
const d=require('./nss-domain.cjs'),{invariant}=d;
const TTL=72*60*60*1000;
const defs=Object.freeze({
 events:{perm:'content'},gallery:{perm:'content'},documents:{perm:'content'},notices:{perm:'content'},
 volunteers:{perm:'volunteers'},attendance:{perm:'volunteers'},serviceReport:{perm:'volunteers',leaderWrite:true},
 hero:{perm:'hero'},banners:{perm:'banners'},sponsors:{perm:'sponsors'},contacts:{perm:'contacts',nonLeaderApproval:true},
 funds:{perm:'financeRead',writePerm:'financeWrite',nonLeaderApproval:true},reports:{perm:'financeRead',readOnly:true},
 certificates:{perm:'certificates',mandatory:true},memberExport:{perm:'exportRequest',mandatory:true},
 allApprovals:{perm:'approvalReadAll',readOnly:true},audit:{perm:'auditRead',readOnly:true},office:{perm:'officeRead',readOnly:true},storage:{perm:'storageRead',readOnly:true}
});
const keys=Object.keys(defs), leader=r=>['super_admin','president'].includes(r);
function defaultModules(role,flags){return Object.fromEntries(keys.map(k=>{const m=defs[k],read=!!flags[m.perm],write=read&&!m.readOnly&&(!m.leaderWrite||leader(role))&&(!m.writePerm||!!flags[m.writePerm]);return [k,{read,write,approval:write&&(m.mandatory||(!leader(role)&&!(k==='gallery'&&role==='content_manager')))}]}));}
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
function validateModules(role,row){invariant(exact(row,keys),'Invalid module matrix',503);for(const k of keys){const v=row[k],m=defs[k];invariant(exact(v,['read','write','approval'])&&Object.values(v).every(x=>typeof x==='boolean')&&(!v.write||v.read)&&(!v.approval||v.write)&&(!v.write||!m.readOnly)&&(!v.write||!m.leaderWrite||leader(role)&&!v.approval)&&(!v.write||!(m.mandatory||m.nonLeaderApproval&&!leader(role))||v.approval),'Invalid module access: '+k,503);}return row;}
function active(row,now=Date.now()){return row&&now<row.expiresAt;}
function validateOverrides(rows,roles,now=Date.now()){invariant(rows&&typeof rows==='object'&&!Array.isArray(rows)&&Object.keys(rows).every(k=>roles.includes(k)),'Invalid role overrides',503);for(const [r,x] of Object.entries(rows)){invariant(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)),'Invalid role module overrides',503);const validation=defaultModules(r,Object.fromEntries(Object.values(defs).map(d=>[d.perm,false])));for(const [k,entry] of Object.entries(x)){invariant(exact(entry,['flags','startedAt','expiresAt'])&&Number.isSafeInteger(entry.startedAt)&&entry.startedAt>0&&entry.startedAt<=now&&entry.expiresAt===entry.startedAt+TTL,'Invalid module expiry',503);validation[k]=entry.flags;}validateModules(r,validation);}return rows;}
function union(sets){return Object.fromEntries(keys.map(k=>{const a=sets.map(x=>x[k]),read=a.some(v=>v.read),write=a.some(v=>v.write);return [k,{read,write,approval:write&&!a.some(v=>v.write&&!v.approval)}]}));}
function legacyFlags(modules,baseline){const out={...baseline};
 for(const p of new Set(Object.values(defs).map(x=>x.perm)))out[p]=keys.some(k=>defs[k].perm===p&&modules[k].read);
 out.financeWrite=modules.funds.write;
 return out;
}
function assertFresh(actor){invariant(!actor?.moduleAccessExpiresAt||Date.now()<actor.moduleAccessExpiresAt,'Temporary access expired. Refresh and retry.',409);}
function requireAccess(actor,k,mode){assertFresh(actor);if(!actor?.moduleAccess)return;invariant(actor.moduleAccess[k]?.[mode]===true,'Access denied',403);}
function direct(actor,k,fallback){return actor?.moduleAccess?actor.moduleAccess[k]?.write===true&&actor.moduleAccess[k]?.approval===false:fallback;}
module.exports={TTL,defs,keys,defaultModules,validateModules,validOverrides:validateOverrides,active,union,legacyFlags,requireAccess,direct,assertFresh};
