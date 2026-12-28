'use strict';
const db=require('../server/firebase-rest.cjs');
const roleAuth=require('../server/role-auth.cjs');
const {act,actorFromToken,listPrivate,publicContent}=require('../server/nss-api.cjs');
const {DomainError,invariant}=require('../server/nss-domain.cjs');
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 try{
  if(req.method==='GET'){
   const q=req.query||{};
   if(q.public){const data=await publicContent(q.public,q.view);if(q.public!=='banners'&&q.public!=='volunteers')res.setHeader('Cache-Control','public, max-age=0, s-maxage=30, must-revalidate');return res.status(200).json({data});}
   if(q.verify){invariant(typeof q.verify==='string'&&/^NSS-BITS-\d{4}-\d{5,6}$/.test(q.verify),'Invalid certificate ID');const x=await db.get('certificates',q.verify);return res.status(200).json({data:x?.data?.status==='approved'?x.data:null});}
   if(q.config){return res.status(200).json({data:{apiKey:process.env.NSS_FIREBASE_WEB_API_KEY||'',authDomain:'nss-bit-sindri.firebaseapp.com',projectId:'nss-bit-sindri'}});}
   const a=await actorFromToken((req.headers.authorization||'').replace(/^Bearer /,''));
   if(q.me){if(q.portal)invariant(roleAuth.portalAllowed(a.roles,q.portal),'Use the correct NSS sign-in portal',403);return res.status(200).json({data:{uid:a.uid,name:a.name,email:a.email,roles:a.roles,authType:a.authType||'firebase'}});}
   return res.status(200).json({data:await listPrivate(q.collection,a)});
  }
  invariant(req.method==='POST','Method not allowed',405);
  // Bearer-token authorization; no cookie credentials or cross-origin grants.
  const body=typeof req.body==='string'?JSON.parse(req.body):req.body;invariant(body&&typeof body==='object'&&!Array.isArray(body),'Invalid request');
  if(body.action==='roleLogin')return res.status(200).json({data:await roleAuth.login(body)});
  const token=(req.headers.authorization||'').replace(/^Bearer /,'');
  if(body.action==='roleLogout')return res.status(200).json({data:await roleAuth.logout(token)});
  const a=await actorFromToken(token);
  return res.status(200).json({data:await act(body.action,body,a)});
 }catch(e){return res.status(e instanceof DomainError?e.status:500).json({error:e instanceof DomainError?e.message:'Unable to process request'});}
};
