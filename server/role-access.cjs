'use strict';
// Document store policy, isolated by the existing workspace namespace.
const crypto=require('node:crypto');
const db=require('./firebase-rest.cjs'),d=require('./nss-domain.cjs');
const {invariant}=d;
const m=require('./role-access-matrix.cjs');
const ID='roleAccessPolicyV1',AUTH='roleAccessConfirmations',TTL=120000;
const FIRST='REVIEW ROLE ACCESS',FINAL='APPLY ROLE ACCESS';
const fixed=new Set(['approval','users','passwordReset']);
const permissions=Object.keys(d.PERMISSIONS);
const editable=permissions.filter(k=>!fixed.has(k));
const roleNames=d.ROLES.filter(r=>r!=='super_admin');
const digest=v=>crypto.createHash('sha256').update(v).digest('hex');
const norm=v=>typeof v==='string'?v.trim().toLowerCase():'';
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const defaults=()=>Object.fromEntries(roleNames.map(r=>[r,Object.fromEntries(editable.map(k=>[k,d.PERMISSIONS[k].includes(r)]))]));
function validate(matrix){invariant(exact(matrix,roleNames)&&roleNames.every(r=>exact(matrix[r],editable)&&editable.every(k=>typeof matrix[r][k]==='boolean')&&(!matrix[r].financeWrite||matrix[r].financeRead)),'Invalid role access policy',503);return matrix;}
function roleFlags(r,matrix){return Object.fromEntries(permissions.map(k=>[k,r==='super_admin'||(fixed.has(k)?d.PERMISSIONS[k].includes(r):matrix[r]?.[k]===true)]));}
async function policy(){const row=await db.get('system',ID);if(!row)return {row:null,version:'default',matrix:defaults(),overrides:{}};invariant([1,2].includes(row.data?.schema)&&typeof row.updateTime==='string'&&row.updateTime.length>0,'Invalid role access policy',503);const matrix=validate(row.data.matrix),overrides=row.data.schema===2?m.validOverrides(row.data.overrides,roleNames):{};return {row,version:row.updateTime,matrix,overrides};}
function modulesFor(p,r,now=Date.now()){const out=m.defaultModules(r,roleFlags(r,p.matrix));for(const k of m.keys){const override=p.overrides?.[r]?.[k];if(m.active(override,now))out[k]=override.flags;}return out;}
function expiryMap(p,r,now=Date.now()){return Object.fromEntries(m.keys.map(k=>[k,m.active(p.overrides?.[r]?.[k],now)?p.overrides[r][k].expiresAt:null]));}
function currentFlags(p,r,now=Date.now()){const base=roleFlags(r,p.matrix);return Object.values(expiryMap(p,r,now)).some(Boolean)?m.legacyFlags(modulesFor(p,r,now),base):base;}
async function enrich(actor){let p;try{p=await policy()}catch(e){if(actor.roles.includes('super_admin'))return {...actor,permissions:[...permissions],accessPolicyError:true};throw e;}const now=Date.now();return {...actor,permissions:permissions.filter(k=>actor.roles.some(r=>currentFlags(p,r,now)[k])),rolePermissions:Object.fromEntries(actor.roles.map(r=>[r,permissions.filter(k=>currentFlags(p,r,now)[k])])),moduleAccess:m.union(actor.roles.map(r=>modulesFor(p,r,now))),moduleAccessActive:actor.roles.some(r=>Object.values(expiryMap(p,r,now)).some(Boolean)),moduleAccessExpiresAt:Math.min(...actor.roles.flatMap(r=>Object.values(expiryMap(p,r,now)).filter(Boolean)),Number.MAX_SAFE_INTEGER),accessPolicyVersion:p.version};}
function authorize(a){invariant(a?.active===true&&a?.roles?.includes('super_admin')&&(a.baseRoles||a.roles).includes('super_admin')&&a.verifiedEmail===true&&a.authType!=='role'&&typeof a.uid==='string'&&a.uid.length>0&&norm(a.email)!==''&&Number.isSafeInteger(a.authTime)&&a.authTime>0&&a.authTime<=Math.floor(Date.now()/1000),'Only verified Firebase Super Admin can manage access',403);}
function view(p){const now=Date.now();return {version:p.version,roles:Object.fromEntries(d.ROLES.map(r=>[r,currentFlags(p,r,now)])),modules:Object.fromEntries(d.ROLES.map(r=>[r,modulesFor(p,r,now)])),baselineModules:Object.fromEntries(d.ROLES.map(r=>[r,m.defaultModules(r,roleFlags(r,p.matrix))])),expires:Object.fromEntries(roleNames.map(r=>[r,expiryMap(p,r,now)])),moduleDefs:m.defs,serverNow:now,editable,protected:permissions.filter(k=>fixed.has(k)),first:FIRST,final:FINAL};}
async function read(a){authorize(a);return view(await policy());}
function plan(p,v){const now=Date.now();invariant(v.version===p.version,'Role access changed. Reload and review again.',409);invariant(roleNames.includes(v.role),'Protected role',403);invariant(v.moduleFlags,'Use the new access matrix to review temporary changes',409);m.validateModules(v.role,v.moduleFlags);const row=modulesFor(p,v.role,now),prior=expiryMap(p,v.role,now);invariant(exact(v.activeExpiresAt,m.keys)&&m.keys.every(k=>v.activeExpiresAt[k]===prior[k]),'Temporary access expired. Reload and review again.',409);const moduleFlags=Object.fromEntries(m.keys.map(k=>[k,{read:v.moduleFlags[k].read,write:v.moduleFlags[k].write,approval:v.moduleFlags[k].approval}]));const changes=m.keys.flatMap(k=>['read','write','approval'].filter(s=>row[k][s]!==moduleFlags[k][s]).map(s=>({permission:k+'.'+s,before:row[k][s],after:moduleFlags[k][s]})));invariant(changes.length>0,'No changes selected');const fingerprint=digest(JSON.stringify([p.version,v.role,prior,moduleFlags]));return {version:p.version,role:v.role,moduleFlags,changes,fingerprint,activeExpiresAt:prior,durationHours:72};}
async function preview(a,v){authorize(a);return plan(await policy(),v);}
function matches(v,p){invariant(v.first===FIRST&&v.fingerprint===p.fingerprint,'Fresh review and exact first confirmation required',403);}
async function challenge(a,v){authorize(a);const p=plan(await policy(),v);matches(v,p);invariant(typeof v.reauthToken==='string'&&v.reauthToken.length>0&&v.reauthToken.length<12000,'Password verification required',403);const id=digest(a.uid),old=await db.get(AUTH,id);invariant(!old||Date.now()-Number(old.data.issuedAt)>=15000,'Wait before reauthenticating again',429);const fresh=await db.verifyIdToken(v.reauthToken),proofHash=digest(v.reauthToken),t=Date.now(),at=fresh.authTime;invariant(fresh.uid===a.uid&&fresh.verifiedEmail===true&&norm(fresh.email)===norm(a.email)&&fresh.authProvider==='password'&&Number.isSafeInteger(at)&&at>a.authTime&&at<=Math.floor(t/1000)&&t-at*1000<TTL&&(!old||old.data.proofHash!==proofHash&&at>old.data.authTime),'Fresh same-account password verification required',403);
const rec={uid:a.uid,email:norm(a.email),sessionAuthTime:a.authTime,authTime:at,proofHash,fingerprint:p.fingerprint,challengeId:crypto.randomUUID(),issuedAt:t,expiresAt:at*1000+TTL,status:'pending'};
await db.commit([old?db.replace(AUTH,id,rec,old.updateTime):db.create(AUTH,id,rec)]);return {challengeId:rec.challengeId,expiresAt:rec.expiresAt};}
async function apply(a,v){authorize(a);const current=await policy(),p=plan(current,v);matches(v,p);invariant(v.final===FINAL,'Exact final confirmation required',403);const id=digest(a.uid),old=await db.get(AUTH,id),r=old?.data;
invariant(r?.status==='pending'&&r.uid===a.uid&&r.email===norm(a.email)&&r.sessionAuthTime===a.authTime&&r.fingerprint===p.fingerprint&&r.challengeId===v.challengeId&&r.expiresAt>Date.now(),'Invalid, consumed or expired confirmation',403);
const ts=Date.now(),updatedAt=new Date(ts).toISOString(),expiresAt=ts+m.TTL,changedModules=new Set(p.changes.map(c=>c.permission.split('.')[0]));
invariant(m.keys.every(k=>expiryMap(current,p.role,ts)[k]===p.activeExpiresAt[k]),'Temporary access expired. Reload and review again.',409);
const changed=Object.fromEntries([...changedModules].map(k=>[k,{flags:p.moduleFlags[k],startedAt:ts,expiresAt}]));
const overrides={...current.overrides,[p.role]:{...current.overrides?.[p.role],...changed}};
m.validOverrides(overrides,roleNames,ts);
const record={schema:2,matrix:current.matrix,overrides,updatedBy:a.uid,updatedAt};
const auditId=crypto.randomUUID();await db.commit([current.row?db.replace('system',ID,record,current.row.updateTime):db.create('system',ID,record),db.replace(AUTH,id,{...r,status:'consumed',consumedAt:updatedAt},old.updateTime),db.create('audit',auditId,{id:auditId,uid:a.uid,name:a.name||'Super Admin',action:'role_access_change',target:'roles',targetId:p.role,changes:p.changes,expiresAt,at:updatedAt})]);return view(await policy());}
module.exports={roleFlags,defaults,policy,enrich,read,preview,challenge,apply,editable};
