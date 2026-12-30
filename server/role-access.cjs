'use strict';
// Document store policy, isolated by the existing workspace namespace.
const crypto=require('node:crypto');
const db=require('./firebase-rest.cjs'),d=require('./nss-domain.cjs');
const {invariant}=d;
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
async function policy(){const row=await db.get('system',ID);if(!row)return {row:null,version:'default',matrix:defaults()};invariant(row.data?.schema===1&&typeof row.updateTime==='string'&&row.updateTime.length>0,'Invalid role access policy',503);return {row,version:row.updateTime,matrix:validate(row.data.matrix)};}
async function enrich(actor){let m;try{m=await policy()}catch(e){if(actor.roles.includes('super_admin'))return {...actor,permissions:[...permissions],accessPolicyError:true};throw e;}return {...actor,permissions:permissions.filter(k=>actor.roles.some(r=>roleFlags(r,m.matrix)[k])),rolePermissions:Object.fromEntries(actor.roles.map(r=>[r,permissions.filter(k=>roleFlags(r,m.matrix)[k])])),accessPolicyVersion:m.version};}
function authorize(a){invariant(a?.active===true&&a?.roles?.includes('super_admin')&&(a.baseRoles||a.roles).includes('super_admin')&&a.verifiedEmail===true&&a.authType!=='role'&&typeof a.uid==='string'&&a.uid.length>0&&norm(a.email)!==''&&Number.isSafeInteger(a.authTime)&&a.authTime>0&&a.authTime<=Math.floor(Date.now()/1000),'Only verified Firebase Super Admin can manage access',403);}
function view(p){return {version:p.version,roles:Object.fromEntries(d.ROLES.map(r=>[r,roleFlags(r,p.matrix)])),editable,protected:permissions.filter(k=>fixed.has(k)),first: FIRST,final:FINAL};}
async function read(a){authorize(a);return view(await policy());}
function plan(p,v){invariant(v.version===p.version,'Role access changed. Reload and review again.',409);invariant(roleNames.includes(v.role)&&exact(v.flags,editable)&&editable.every(k=>typeof v.flags[k]==='boolean')&&(!v.flags.financeWrite||v.flags.financeRead),'Select every editable permission; finance write requires finance read');const flags=Object.fromEntries(editable.map(k=>[k,v.flags[k]]));const changes=editable.filter(k=>p.matrix[v.role][k]!==flags[k]).map(k=>({permission:k,before:p.matrix[v.role][k],after:flags[k]}));invariant(changes.length>0,'No changes selected');const fingerprint=digest(JSON.stringify([p.version,v.role,flags]));return {version:p.version,role:v.role,flags,changes,fingerprint};}
async function preview(a,v){authorize(a);return plan(await policy(),v);}
function matches(v,p){invariant(v.first===FIRST&&v.fingerprint===p.fingerprint,'Fresh review and exact first confirmation required',403);}
async function challenge(a,v){authorize(a);const p=plan(await policy(),v);matches(v,p);invariant(typeof v.reauthToken==='string'&&v.reauthToken.length>0&&v.reauthToken.length<12000,'Password verification required',403);const id=digest(a.uid),old=await db.get(AUTH,id);invariant(!old||Date.now()-Number(old.data.issuedAt)>=15000,'Wait before reauthenticating again',429);const fresh=await db.verifyIdToken(v.reauthToken),proofHash=digest(v.reauthToken),t=Date.now(),at=fresh.authTime;invariant(fresh.uid===a.uid&&fresh.verifiedEmail===true&&norm(fresh.email)===norm(a.email)&&fresh.authProvider==='password'&&Number.isSafeInteger(at)&&at>a.authTime&&at<=Math.floor(t/1000)&&t-at*1000<TTL&&(!old||old.data.proofHash!==proofHash&&at>old.data.authTime),'Fresh same-account password verification required',403);
const rec={uid:a.uid,email:norm(a.email),sessionAuthTime:a.authTime,authTime:at,proofHash,fingerprint:p.fingerprint,challengeId:crypto.randomUUID(),issuedAt:t,expiresAt:at*1000+TTL,status:'pending'};
await db.commit([old?db.replace(AUTH,id,rec,old.updateTime):db.create(AUTH,id,rec)]);return {challengeId:rec.challengeId,expiresAt:rec.expiresAt};}
async function apply(a,v){authorize(a);const current=await policy(),p=plan(current,v);matches(v,p);invariant(v.final===FINAL,'Exact final confirmation required',403);const id=digest(a.uid),old=await db.get(AUTH,id),r=old?.data;
invariant(r?.status==='pending'&&r.uid===a.uid&&r.email===norm(a.email)&&r.sessionAuthTime===a.authTime&&r.fingerprint===p.fingerprint&&r.challengeId===v.challengeId&&r.expiresAt>Date.now(),'Invalid, consumed or expired confirmation',403);
const updatedAt=new Date().toISOString(),matrix={...current.matrix,[p.role]:p.flags};validate(matrix);
const record={schema:1,matrix,updatedBy:a.uid,updatedAt};
const auditId=crypto.randomUUID();await db.commit([current.row?db.replace('system',ID,record,current.row.updateTime):db.create('system',ID,record),db.replace(AUTH,id,{...r,status:'consumed',consumedAt:updatedAt},old.updateTime),db.create('audit',auditId,{id:auditId,uid:a.uid,name:a.name||'Super Admin',action:'role_access_change',target:'roles',targetId:p.role,changes:p.changes,at:updatedAt})]);return view(await policy());}
module.exports={roleFlags,defaults,policy,enrich,read,preview,challenge,apply,editable};
