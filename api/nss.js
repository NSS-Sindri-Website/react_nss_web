'use strict';
const db=require('../server/firebase-rest.cjs');
const roleAuth=require('../server/role-auth.cjs');
const contacts=require('../server/contacts.cjs');
const {act,actorFromToken,listPrivate,publicContent}=require('../server/nss-api.cjs');
const {DomainError,invariant,certificateKey}=require('../server/nss-domain.cjs');
const retention=require('../server/audit-retention.cjs');
const sqlMigration=require('../server/mysql-migration.cjs');
const migrating=()=>process.env.VERCEL_ENV==='preview'&&(process.env.NSS_DATA_NAMESPACE||'uat')==='uat'&&process.env.NSS_MYSQL_MIGRATION_ALLOWED==='true'&&process.env.NSS_DATA_BACKEND!=='mysql';
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 try{
  await sqlMigration.assertUatCutover();
  if(req.method==='GET'){
   const q=req.query||{};
   if(q.public){const data=await publicContent(q.public,q.view);if(q.public!=='banners'&&q.fresh!=='1')res.setHeader('Cache-Control','public, max-age=0, s-maxage=30, must-revalidate');return res.status(200).json({data});}
   if(q.verify){const x=await db.get('certificates',certificateKey(q.verify));return res.status(200).json({data:x?.data?.status==='approved'?x.data:null});}
   if(q.config){return res.status(200).json({data:{apiKey:process.env.NSS_FIREBASE_WEB_API_KEY||'',authDomain:'nss-bit-sindri.firebaseapp.com',projectId:'nss-bit-sindri'}});}
   const a=await actorFromToken((req.headers.authorization||'').replace(/^Bearer /,''));
   if(q.me){await retention.prune().catch(()=>{});if(q.portal)invariant(roleAuth.portalAllowed(a.baseRoles||a.roles,q.portal),'Use the correct NSS sign-in portal',403);return res.status(200).json({data:{uid:a.uid,name:a.name,email:a.email,roles:a.roles,permissions:a.permissions,rolePermissions:a.rolePermissions,moduleAccess:a.moduleAccess,accessPolicyVersion:a.accessPolicyVersion,baseRoles:a.baseRoles||a.roles,delegatedUntil:a.delegatedUntil||null,authType:a.authType||'firebase',temporary:a.temporary===true,expiresAt:a.expiresAt||null,uat:process.env.VERCEL_ENV==='preview'&&db.config().namespace==='uat',mysqlMigration:migrating()&&a.roles.includes('super_admin')}});}
   return res.status(200).json({data:await listPrivate(q.collection,a)});
  }
  invariant(req.method==='POST','Method not allowed',405);
  // Bearer-token authorization; no cookie credentials or cross-origin grants.
  const body=typeof req.body==='string'?JSON.parse(req.body):req.body;invariant(body&&typeof body==='object'&&!Array.isArray(body),'Invalid request');
  if(migrating()&&!['mysqlMigrationBegin','mysqlMigrationCopy','mysqlMigrationFinalize','roleLogin','roleLogout'].includes(body.action))throw new DomainError('UAT is temporarily read-only while the database migration is verified.',503);
  if(body.action==='contactSubmit'){
   invariant(JSON.stringify(body).length<=10000,'Contact message too large',413);
   const origin=req.headers.origin;if(origin){let host;try{host=new URL(origin).host}catch{}invariant(host&&host===req.headers.host,'Invalid contact origin',403);}
   const client=String(req.headers['x-vercel-forwarded-for']||req.headers['x-forwarded-for']||req.socket?.remoteAddress||'unknown').split(',')[0].trim();
   return res.status(200).json({data:await contacts.submit(body,client)});
  }
  if(body.action==='roleLogin')return res.status(200).json({data:await roleAuth.login(body)});
  const token=(req.headers.authorization||'').replace(/^Bearer /,'');
  if(body.action==='roleLogout')return res.status(200).json({data:await roleAuth.logout(token)});
  const a=await actorFromToken(token);
  await retention.prune().catch(()=>{});
  if(migrating()&&body.action==='mysqlMigrationBegin')return res.status(200).json({data:await sqlMigration.begin(a)});
  if(migrating()&&body.action==='mysqlMigrationCopy')return res.status(200).json({data:await sqlMigration.copy(a,body.collection,body.readTime)});
  if(migrating()&&body.action==='mysqlMigrationFinalize')return res.status(200).json({data:await sqlMigration.finalize(a,body.readTime)});
  return res.status(200).json({data:await act(body.action,body,a)});
 }catch(e){return res.status(e instanceof DomainError?e.status:500).json({error:e instanceof DomainError?e.message:'Unable to process request'});}
};

