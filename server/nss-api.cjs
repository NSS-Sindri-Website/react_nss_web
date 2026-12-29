'use strict';
const crypto=require('node:crypto');
const db=require('./firebase-rest.cjs'),d=require('./nss-domain.cjs'),cloud=require('./cloudinary.cjs');
const banner=require('./banner.cjs'),roles=require('./role-auth.cjs');
const {invariant,DomainError,requirePermission,hasPermission,cleanText,isoDate,money}=d;
const uuid=()=>crypto.randomUUID(),now=()=>new Date().toISOString();
const str=(v,max=500,required=false)=>cleanText(v??'',max,required);
const bool=v=>v===true;
const int=(v,min,max)=>{invariant(Number.isInteger(v)&&v>=min&&v<=max,'Number out of range');return v;};
const key=v=>{invariant(typeof v==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(v),'Invalid record ID');return v;};
const required=async(c,id)=>{const x=await db.get(c,key(id));invariant(x,'Record not found',404);return x;};
const rows=async(c)=>(await db.list(c)).map(x=>({...x.data,id:x.id,version:x.updateTime}));
const matching=async(c,field,value)=>(await db.whereEqual(c,field,value)).map(x=>({...x.data,id:x.id,version:x.updateTime}));
function audit(actor,action,target,id){const x=uuid();return db.create('audit',x,{id:x,action,target,targetId:id,uid:actor.uid,name:actor.name,at:now()});}
const resourcePerm={gallery:'content',events:'content',volunteers:'volunteers',notices:'content',attendance:'volunteers',documents:'content',banners:'banners'};
async function actorFromToken(token){
 if(typeof token==='string'&&token.startsWith('nssrole.'))return roles.actor(token);
 const identity=await db.verifyIdToken(token);let user=await db.get('users',identity.uid);
 if(!user&&process.env.NSS_BOOTSTRAP_EMAIL&&identity.email.toLowerCase()===process.env.NSS_BOOTSTRAP_EMAIL.toLowerCase()){
  const bootstrap=await db.get('system','bootstrap');
  if(!bootstrap){await db.commit([db.create('system','bootstrap',{uid:identity.uid,at:now()}),db.create('users',identity.uid,{uid:identity.uid,active:true,roles:['super_admin'],name:identity.name,email:identity.email})]);user=await db.get('users',identity.uid);}
 }
 if(!user){const invitation=await db.get('invitations',emailKey(identity.email));if(invitation?.data.active===true&&!invitation.data.claimedUid){const rec={uid:identity.uid,email:identity.email,name:invitation.data.name||identity.name,roles:invitation.data.roles,active:true};await db.commit([db.create('users',identity.uid,rec),db.replace('invitations',invitation.id,{...invitation.data,claimedUid:identity.uid,claimedAt:now()},invitation.updateTime)]);user=await db.get('users',identity.uid);}}
 invariant(user?.data.active===true,'This account has not been granted access',403);
 return {...user.data,...identity,name:user.data.name||identity.name,roles:d.validRoles(user.data.roles),active:true};
}
function emailKey(email){invariant(typeof email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=200,'Invalid email');return crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex');}
async function photo(assetId,actor){if(!assetId)return {assetId:null,photoUrl:''};const a=(await required('assets',assetId)).data;invariant(a.access==='upload'&&a.url&&a.resource==='image'&&!a.purpose,'Not a public image');return {assetId,photoUrl:a.url};}
async function attachmentIds(list){invariant(Array.isArray(list)&&list.length<=15,'Invalid attachments');for(const id of list){const a=(await required('assets',id)).data;invariant(a.access==='authenticated','Receipts must be private');}return [...new Set(list)];}
async function sanitizeContent(c,v,old,actor){const base={order:int(Number(v.order??old?.order??0),0,100000),published:bool(v.published),archived:bool(v.archived)};
 if(c==='banners'){const asset=v.mediaId?(await required('assets',v.mediaId)).data:null;const attachment=v.attachmentId?(await required('assets',v.attachmentId)).data:null;return banner.bannerData(v,asset,attachment);}
 if(c==='gallery')return {...base,caption:str(v.caption,1000),featured:bool(v.featured),...(await photo(v.assetId,actor))};
 if(c==='events'){const eventDate=isoDate(v.eventDate),endDate=isoDate(v.endDate||v.eventDate);invariant(endDate>=eventDate,'Invalid event end date');return {...base,title:str(v.title,200,true),description:str(v.description,20000),eventDate,endDate,termId:d.termForDate(eventDate),status:['planned','completed','cancelled'].includes(v.status)?v.status:'planned',photoFit:v.photoFit==='cover'?'cover':'contain',photoPosition:['center','top','bottom','left','right'].includes(v.photoPosition)?v.photoPosition:'center',...(await photo(v.assetId,actor)),approvedBudgetItems:old?.approvedBudgetItems||[]};}
 if(c==='volunteers')return {...base,name:str(v.name,150,true),batch:int(Number(v.batch),1900,2200),rollNumber:str(v.rollNumber,50),phoneNumber:d.phoneNumber(v.phoneNumber??old?.phoneNumber),branch:str(v.branch,100),nssRole:str(v.nssRole,150),membershipStatus:['active','inactive','alumni',''].includes(v.membershipStatus)?v.membershipStatus:'',postBearer:bool(v.postBearer),postBearerOrder:int(Number(v.postBearerOrder||0),0,100000),linkedinUrl:d.linkedinUrl(v.linkedinUrl),publicLinkedin:bool(v.publicLinkedin),careerStatus:str(v.careerStatus,100),organization:str(v.organization,200),careerRole:str(v.careerRole,200),publicCareer:bool(v.publicCareer),...d.membershipWindow(v),...d.portraitFrame(v),...(await photo(v.assetId,actor)),certificateId:old?.certificateId||'',certificateStatus:old?.certificateStatus||'',certificateUrl:old?.certificateUrl||''};
 if(c==='notices')return {...base,title:str(v.title,200,true),description:str(v.description,10000),eventDate:isoDate(v.eventDate)};
 if(c==='attendance'){await required('volunteers',v.volunteerId);await required('events',v.eventId);return {volunteerId:v.volunteerId,eventId:v.eventId,present:bool(v.present),date:isoDate(v.date),remarks:str(v.remarks,500)};}
 if(c==='documents')return {title:str(v.title,200,true),description:str(v.description,1000),attachments:await attachmentIds(v.attachments||[]),date:isoDate(v.date),archived:bool(v.archived)};
 throw new DomainError('Unsupported resource');
}
const defaultCategories=['Refreshments','Transport','Printing & stationery','Medical supplies','Venue & equipment','Publicity','Other'];
async function budgetCategories(){const [categories,events,ledger]=await Promise.all([rows('budgetCategories'),rows('events'),rows('ledger')]);return [...new Set([...defaultCategories,...categories.map(r=>r.name),...events.flatMap(e=>(e.approvedBudgetItems||[]).map(i=>i.category)),...ledger.filter(r=>r.kind==='expense').map(r=>r.category)].filter(Boolean))];}
function canonicalCategory(value,options){const input=str(value,150,true),match=options.find(x=>x.toLowerCase()===input.toLowerCase());invariant(match,'Select an approved expense category');return match;}
function approvalPermission(kind){return ({bill:'financeWrite',event_budget:'financeWrite',certificate:'certificates',export:'exportRequest',term_close:'financeWrite'})[kind];}
async function approvalDetails(kind,v,actor){requirePermission(actor,approvalPermission(kind));
 if(kind==='bill'){if(v.eventId)await required('events',v.eventId);const attachments=await attachmentIds(v.attachments||[]);invariant(attachments.length>0,'At least one bill receipt is required');return {eventId:v.eventId||null,category:canonicalCategory(v.category,await budgetCategories()),description:str(v.description,2000,true),vendor:str(v.vendor,200),amountPaise:money(v.amountPaise),date:isoDate(v.date),attachments};}
 if(kind==='event_budget'){await required('events',v.eventId);invariant(Array.isArray(v.items)&&v.items.length>0&&v.items.length<=100,'Add budget items');const categories=await budgetCategories();return {eventId:v.eventId,items:v.items.map(i=>({category:canonicalCategory(i.category,categories),description:str(i.description,500),amountPaise:money(i.amountPaise,{allowZero:true})}))};}
 if(kind==='certificate'){const m=(await required('volunteers',v.volunteerId)).data;invariant(!m.certificateId,'Certificate has already been issued',409);return {volunteerId:v.volunteerId,name:m.name,batch:m.batch,certificateId:d.certificateId(m.batch,int(Number(v.sequence),1,999999)),certificateUrl:d.driveUrl(v.certificateUrl)};}
 if(kind==='export'){const batch=v.batch?int(Number(v.batch),1900,2200):null;return {batch,reason:str(v.reason,1000,true)};}
 if(kind==='term_close'){d.termBounds(v.term);return {term:v.term,remarks:str(v.remarks,1000,true)};}
 throw new DomainError('Invalid approval type');
}
async function submitApproval(kind,details,actor){const id=uuid(),rec=d.makeApprovalRecord({id,kind,createdBy:actor.uid,now:now(),details:await approvalDetails(kind,details,actor)});const writes=[db.create('approvals',id,rec),audit(actor,'submit','approvals',id)];if(kind==='certificate')writes.push(db.create('certificateReservations',rec.details.certificateId,{approvalId:id,volunteerId:rec.details.volunteerId}),db.create('certificateMemberReservations',rec.details.volunteerId,{approvalId:id,certificateId:rec.details.certificateId}));await db.commit(writes);return rec;}
async function decide(id,actor,decision,remarks){const x=await required('approvals',id),rec=d.approveRecord(x.data,actor,{decision,remarks,at:now()});const writes=[db.replace('approvals',x.id,rec,x.updateTime),audit(actor,decision,'approvals',id)];
 if(rec.status==='approved'&&rec.kind==='workspace_change'){const original={uid:rec.createdBy,name:rec.details.requestedBy,roles:rec.details.roles,active:true};const prepared=await prepareChange(rec.details.action,rec.details.payload,original);writes.push(...prepared.writes);}
 if(rec.status==='approved'&&rec.kind==='event_budget'){const e=await required('events',rec.details.eventId);writes.push(db.replace('events',e.id,{...e.data,approvedBudgetItems:rec.details.items,budgetApprovalId:id},e.updateTime));}
 if(rec.status==='approved'&&rec.kind==='certificate'){const m=await required('volunteers',rec.details.volunteerId);invariant(!m.data.certificateId,'Member already has an issued certificate',409);const reservation=await required('certificateReservations',rec.details.certificateId);invariant(reservation.data.approvalId===id,'Certificate reservation mismatch',409);writes.push(db.replace('volunteers',m.id,{...m.data,certificateId:rec.details.certificateId,certificateUrl:rec.details.certificateUrl,certificateStatus:'approved',certificateApprovalId:id},m.updateTime),db.create('certificates',rec.details.certificateId,{certificateId:rec.details.certificateId,name:m.data.name,batch:m.data.batch,issuedAt:now(),status:'approved'}));}
 if(rec.status==='approved'&&rec.kind==='export'){const selected=(await rows('volunteers')).filter(m=>!rec.details.batch||m.batch===rec.details.batch);invariant(selected.length<=900,'Export too large; narrow scope');const expiry=new Date(Date.now()+24*3600*1000).toISOString();const snapshot=selected.map(({name,batch,rollNumber,phoneNumber,branch,nssRole,membershipStatus,linkedinUrl,careerStatus,organization,careerRole,certificateId,certificateUrl,joinedDate,leftDate})=>({name,batch,rollNumber,phoneNumber:phoneNumber||"",branch,nssRole,...d.membershipWindow({batch,joinedDate,leftDate}),membershipStatus:d.effectiveMembership(batch,membershipStatus),linkedinUrl,careerStatus,organization,careerRole,certificateId,certificateUrl}));writes.push(db.create('exportSnapshots',id,{uid:rec.createdBy,expiresAt:expiry,scope:rec.details.batch,records:snapshot}));}
 await db.commit(writes);return rec;
}
// Prepare validated edits and optimistic preconditions before publishing or approval.
const leadership=a=>hasPermission(a,'approval');
async function prepareChange(action,v,actor){
 let writes=[],payload,description,record,reorderUpdates;
 if(action==='save'){
  const c=v.collection;invariant(resourcePerm[c]&&c!=='attendance','Invalid collection');requirePermission(actor,resourcePerm[c]);const id=v.id?key(v.id):uuid(),x=v.version?await required(c,id):null;
  invariant(!x||v.version===x.updateTime,'Record changed; reload',409);
  const data=await sanitizeContent(c,v.data||{},x?.data,actor);
  if(!x&&c==='gallery')data.order=(await rows(c)).reduce((n,r)=>Math.max(n,r.order||0),-1)+1;
  record={...x?.data,...data,id,updatedAt:now(),updatedBy:actor.uid};
  payload={collection:c,id,version:v.version||null,data};description=(x?'Edit ':'Create ')+c+': '+(data.title||data.name||data.caption||id);
  writes=[x?db.replace(c,id,record,x.updateTime):db.create(c,id,record),audit(actor,x?'edit':'create',c,id)];
 }else if(action==='reorder'){
  const c=v.collection;invariant(['gallery','events','volunteers'].includes(c),'Invalid collection');requirePermission(actor,resourcePerm[c]);
  invariant(Array.isArray(v.ids)&&v.ids.length<=400&&new Set(v.ids).size===v.ids.length,'Invalid order');
  const field=v.field||'order';invariant(field==='order'||(c==='volunteers'&&field==='postBearerOrder'),'Invalid order field');const all=(await rows(c)).filter(r=>field==='order'||r.postBearer===true),byId=new Map(all.map(r=>[r.id,r]));invariant(all.length===v.ids.length,'Reload the complete list before reordering',409);
  const versions={};reorderUpdates=[];for(let i=0;i<v.ids.length;i++){const id=key(v.ids[i]),x=byId.get(id);invariant(x&&(!v.versions||v.versions[id]===x.version),'Order changed; reload',409);versions[id]=x.version;const {version,...data}=x;if(data[field]!==i){reorderUpdates.push({id,[field]:i,writeIndex:writes.length});writes.push(db.replace(c,id,{...data,[field]:i},version));}}
  payload={collection:c,field,ids:v.ids,versions};description='Reorder '+c+' ('+field+')';writes.push(audit(actor,'reorder',c,'list'));
 }else if(action==='income'){
  requirePermission(actor,'financeWrite');const id=v.recordId?key(v.recordId):uuid();
  record={id,kind:'income',status:'posted',amountPaise:money(v.amountPaise),category:str(v.category,150,true),description:str(v.description,1000),payer:str(v.payer,200,true),date:isoDate(v.date),mode:str(v.mode,50,true),reference:str(v.reference,150),attachments:await attachmentIds(v.attachments||[]),createdBy:actor.uid,createdAt:now()};
  payload={...record,recordId:id};description='Income: '+record.payer+' / '+record.category;writes=[db.create('ledger',id,record),audit(actor,'income','ledger',id)];
 }else if(action==='categoryAdd'){
  requirePermission(actor,'financeWrite');const name=str(v.name,150,true);invariant(!(await budgetCategories()).some(x=>x.toLowerCase()===name.toLowerCase()),'Category already exists',409);const id=crypto.createHash('sha256').update(name.toLowerCase()).digest('hex');record={id,name};payload={name};description='Add budget category: '+name;writes=[db.create('budgetCategories',id,record),audit(actor,'category_add','budgetCategories',id)];
 }else if(action==='attendanceBulk'){
  requirePermission(actor,'volunteers');const event=await required('events',v.eventId),batch=int(Number(v.batch),1900,2200),date=isoDate(event.data.eventDate);invariant(!event.data.archived&&event.data.status!=='cancelled','Attendance is unavailable for this event');invariant(!v.date||v.date===date,'Event date changed; reload',409);
  invariant(Array.isArray(v.entries)&&v.entries.length>0&&v.entries.length<=400&&new Set(v.entries.map(x=>x.volunteerId)).size===v.entries.length,'Select up to 400 distinct members');
  const members=new Map((await rows('volunteers')).filter(x=>x.batch===batch&&d.eligibleMember(x,date)).map(x=>[x.id,x]));
  const existing=new Map((await matching('attendance','eventId',event.id)).sort((a,b)=>String(a.version).localeCompare(b.version)).map(x=>[x.volunteerId,x]));
  const entries=v.entries.map(x=>{const member=members.get(key(x.volunteerId));invariant(member&&typeof x.present==='boolean','Invalid attendance member');const prior=existing.get(member.id);invariant(!v.checkedVersions||(v.checkedVersions[member.id]||null)===(prior?.version||null),'Attendance changed; reload',409);const id=prior?.id||crypto.createHash('sha256').update(event.id+':'+member.id).digest('hex');const data={id,eventId:event.id,volunteerId:member.id,date,present:x.present,remarks:str(x.remarks,500)};writes.push(prior?db.replace('attendance',id,data,prior.version):db.create('attendance',id,data));return {...data,version:prior?.version||null};});
  payload={eventId:event.id,batch,date,entries:entries.map(({volunteerId,present,remarks})=>({volunteerId,present,remarks})),checkedVersions:Object.fromEntries(entries.map(x=>[x.volunteerId,x.version]))};description='Attendance: '+event.data.title+' / batch '+batch+' / '+entries.length+' members';writes.push(audit(actor,'attendance_bulk','attendance',event.id));
 }else throw new DomainError('Unknown change');
 return {writes,payload,description,record,reorderUpdates};
}
async function workspaceChange(action,v,actor){const p=await prepareChange(action,v,actor);if(leadership(actor)){const committed=await db.commit(p.writes);if(p.reorderUpdates){const updates=await Promise.all(p.reorderUpdates.map(async({writeIndex,...row})=>({...row,version:committed?.writeResults?.[writeIndex]?.updateTime||(await required(v.collection,row.id)).updateTime})));return {success:true,updates};}return p.record||{success:true};}const id=uuid(),rec=d.makeApprovalRecord({kind:'workspace_change',id,createdBy:actor.uid,now:now(),details:{action,payload:p.payload,description:p.description,requestedBy:actor.name,roles:actor.roles}});await db.commit([db.create('approvals',id,rec),audit(actor,'submit','approvals',id)]);return {pendingApproval:true,id,status:rec.status};}
const publicFields=(c,r)=>c==='volunteers'?{...d.publicVolunteer(r),postBearer:bool(r.postBearer),postBearerOrder:r.postBearerOrder??null}:Object.fromEntries(['id','title','description','caption','eventDate','endDate','termId','legacySession','originalDateText','photoUrl','photoFit','photoPosition','order','featured','status'].filter(k=>r[k]!==undefined).map(k=>[k,r[k]]));
async function publicRows(c,view){
 const records=await (view==='leaders'?matching('volunteers','postBearer',true):matching(c,'published',true));
 let result=records.filter(x=>x.published&&!x.archived).map(r=>publicFields(c,r)).sort((a,b)=>(a.order||0)-(b.order||0));
 if(view==='leaders')result=result.sort((a,b)=>(a.postBearerOrder??0)-(b.postBearerOrder??0));
 if(view==='compact'&&c==='events')result=result.sort((a,b)=>String(b.eventDate||'').localeCompare(a.eventDate||'')).slice(0,6);
 if(view==='compact'&&c==='gallery')result=result.filter(r=>r.photoUrl).slice(0,12);
 return result;
}
async function publicContent(c,view){
 if(c==='banners'){invariant(!view,'Invalid banner view');return banner.activeBanners(await rows(c));}
 if(c==='home'){
  invariant(!view,'Invalid home view');
  const [migration,events,volunteers,gallery]=await Promise.all([db.get('system','legacyMigration'),publicRows('events','compact'),publicRows('volunteers','leaders'),publicRows('gallery','compact')]);
  invariant(migration?.data.complete,'Content migration is not ready',503);
  return {events,volunteers,gallery};
 }
 invariant(['events','gallery','volunteers','notices'].includes(c),'Unknown public resource',404);
 invariant(!view||(c==='volunteers'&&view==='leaders')||(['events','gallery'].includes(c)&&view==='compact'),'Invalid public view');
 const [migration,result]=await Promise.all([db.get('system','legacyMigration'),publicRows(c,view)]);
 invariant(migration?.data.complete,'Content migration is not ready',503);
 return result;
}
async function listPrivate(c,actor){if(c==='strength'){invariant(actor?.active===true,'Access denied',403);return d.strengthReport(await rows('volunteers'));}if(c==='officeAccounts'){requirePermission(actor,'officeRead');return (await rows('users')).map(({id,name,roles,active,authType,term,temporary,expiresAt})=>({id,name,roles,active:active&&(!temporary||expiresAt>Date.now()),authType,term,temporary,expiresAt}));}if(c==='certificateMembers'){requirePermission(actor,'certificates');return (await rows('volunteers')).map(({id,name,batch,certificateId})=>({id,name,batch,certificateId}));}if(c==='budgetCategories'){requirePermission(actor,'financeRead');return rows(c);}if(c==='managedUsers'){requirePermission(actor,'passwordReset');return (await rows('users')).map(roles.publicUser);}if(c==='resetUsers'){requirePermission(actor,'passwordReset');return (await rows('users')).filter(r=>r.active&&r.authType!=='role').map(roles.publicUser);}if(c==='events'){invariant(hasPermission(actor,'content')||hasPermission(actor,'financeRead')||hasPermission(actor,'volunteers'),'Access denied',403);const records=await rows(c);return hasPermission(actor,'financeRead')?records:records.map(({approvedBudgetItems,budgetApprovalId,...x})=>x);}if(resourcePerm[c])requirePermission(actor,resourcePerm[c]);else if(c==='ledger')requirePermission(actor,'financeRead');else if(c==='audit')requirePermission(actor,'officeRead');else if(c==='users'||c==='invitations')requirePermission(actor,'users');else if(c==='legacyMemberReview')requirePermission(actor,'volunteers');else if(c==='approvals'){const a=await rows(c);return a.filter(r=>hasPermission(actor,'approval')||r.createdBy===actor.uid||(hasPermission(actor,'financeRead')&&['bill','event_budget','term_close'].includes(r.kind)));}else throw new DomainError('Unknown resource',404);return c==='users'?(await rows(c)).map(roles.publicUser):c==='volunteers'?(await rows(c)).map(r=>({...r,...d.membershipWindow(r),membershipStatus:d.effectiveMembership(r.batch,r.membershipStatus)})):rows(c);}
async function updateService(action,v,actor){
 requirePermission(actor,'approval');
 if(action==='serviceHoursDefault'){
  const hours=d.weeklyHoursValue(v.weeklyHours),x=await db.get('system','serviceHours'),data={weeklyHours:hours,updatedBy:actor.uid,updatedAt:now()};
  await db.commit([x?db.replace('system',x.id,data,x.updateTime):db.create('system','serviceHours',data),audit(actor,'update_default_weekly_hours','system','serviceHours')]);return data;
 }
 const member=await required('volunteers',v.volunteerId),x=await db.get('volunteerService',member.id),data={...x?.data,volunteerId:member.id,updatedAt:now(),updatedBy:actor.uid};
 if(action==='serviceHoursMember'){data.weeklyHours=v.weeklyHours===null?null:d.weeklyHoursValue(v.weeklyHours);}
 else {invariant(['president','super_admin'].includes(v.role)&&actor.roles.includes(v.role),'This review belongs to another role',403);const other=v.role==='president'?'super_admin':'president';invariant(data.reviews?.[other]?.uid!==actor.uid,'Two different reviewers are required',403);data.reviews={...data.reviews,[v.role]:{comment:str(v.comment,3000,true),uid:actor.uid,name:actor.name,role:v.role,reviewedAt:now()}};}
 await db.commit([x?db.replace('volunteerService',member.id,data,x.updateTime):db.create('volunteerService',member.id,data),audit(actor,action,'volunteerService',member.id)]);
 return {success:true};
}
async function act(action,v,actor){
 if(action==='runIsolatedQa'){requirePermission(actor,'users');return require('./integration-qa.cjs').run(act,publicContent);} 
 if(action==='attendanceForEvent'){requirePermission(actor,'volunteers');const event=await required('events',v.eventId);return matching('attendance','eventId',event.id);}
 if(action==='volunteerServiceReport'){
  requirePermission(actor,'volunteers');const member=await required('volunteers',v.volunteerId);
  const [events,attendance,settings,service]=await Promise.all([rows('events'),matching('attendance','volunteerId',member.id),db.get('system','serviceHours'),db.get('volunteerService',member.id)]);
  return d.volunteerServiceReport({member:{...member.data,id:member.id},events,attendance,defaultHours:settings?.data.weeklyHours??3,service:service?.data||{}});
 }
 if(['serviceHoursDefault','serviceHoursMember','serviceReview'].includes(action))return updateService(action,v,actor);
 if(action==='tempCreate')return roles.createTemporary(v,actor);
 if(action==='roleCreate'||action==='roleRotate')return roles.createOrRotate(v,actor,action==='roleCreate');
 if(action==='passwordReset'){requirePermission(actor,'passwordReset');const x=await required('users',v.id||actor.uid);invariant(x.data.active&&x.data.email&&x.data.authType!=='role','Use office account password rotation',404);const bucket=Math.floor(Date.now()/300000),lock=crypto.createHash('sha256').update(x.id+':'+bucket).digest('hex');await db.commit([db.create('passwordResetLocks',lock,{uid:x.id,requestedBy:actor.uid,at:now()}),audit(actor,'password_reset_requested','users',x.id)]);const apiKey=process.env.NSS_FIREBASE_WEB_API_KEY;invariant(apiKey,'Authentication configuration unavailable',503);const r=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key='+encodeURIComponent(apiKey),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestType:'PASSWORD_RESET',email:x.data.email})});invariant(r.ok,'Reset email could not be sent; try again later',503);return {success:true};}
 if(action==='bannerUpload'){requirePermission(actor,'banners');invariant(typeof v.base64==='string'&&v.base64.length<=3500000,'File exceeds 2.6 MB');const b=Buffer.from(v.base64,'base64'),filename=str(v.filename,200,true),id=uuid();invariant(b.length>0&&b.length<=2600000,'File exceeds 2.6 MB');const fmt=b.subarray(0,6).toString(),jpg=b[0]===255&&b[1]===216&&b[2]===255,png=b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),gif=fmt==='GIF87a'||fmt==='GIF89a',webp=b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP',mp4=b.subarray(4,8).toString()==='ftyp',webm=b.subarray(0,4).equals(Buffer.from([26,69,223,163])),pdf=b.subarray(0,5).toString()==='%PDF-';const attachment=v.attachment===true;invariant(jpg||png||gif||webp||mp4||webm||(attachment&&pdf),'Use JPG, PNG, WebP, GIF, MP4, WebM or PDF attachment');const resource=mp4||webm?'video':'image';const asset=await cloud.upload(b,{id:'nss/'+db.config().namespace+'/banners/'+id,filename,resource,access:'upload'});const row={...asset,id,filename,purpose:attachment?'banner_attachment':'banner',owner:actor.uid,createdAt:now()};await db.commit([db.create('assets',id,row),audit(actor,'banner_upload','assets',id)]);return row;}
 if(['migrationStatus','migrationStep','migrationLoad'].includes(action)){requirePermission(actor,'users');const migration=require('../migration/run.cjs');return action==='migrationStatus'?migration.current():action==='migrationLoad'?migration.loadMembers(v.manifest):migration.step(int(v.stage,0,10),int(v.index,0,10000));}
 if(['save','reorder','income','attendanceBulk','categoryAdd'].includes(action))return workspaceChange(action,v,actor);
 if(action==='invite'){requirePermission(actor,'users');const email=str(v.email,200,true).toLowerCase(),id=emailKey(email),old=await db.get('invitations',id);invariant(!old?.data.claimedUid,'Already claimed; edit the user instead',409);const data={email,name:str(v.name,150),roles:d.validRoles(v.roles),active:true,createdAt:now()};invariant(!data.roles.includes('super_admin'),'Additional super admin assignment requires secure manual onboarding');await db.commit([old?db.replace('invitations',id,data,old.updateTime):db.create('invitations',id,data),audit(actor,'invite','invitations',id)]);return {success:true};}
 if(action==='userUpdate'){requirePermission(actor,'users');const x=await required('users',v.id);invariant(x.id!==actor.uid&&!x.data.roles.includes('super_admin')&&x.data.authType!=='role','Office roles are fixed; use the handover panel');const roles=d.validRoles(v.roles);invariant(!roles.includes('super_admin'),'Additional super admin assignment requires secure manual onboarding');await db.commit([db.replace('users',x.id,{...x.data,active:bool(v.active),roles},x.updateTime),audit(actor,'role_change','users',x.id)]);return {success:true};}
 if(action==='upload'){const privateFile=bool(v.private);if(privateFile)invariant(hasPermission(actor,'financeWrite')||hasPermission(actor,'content'),'Access denied',403);else invariant(hasPermission(actor,'content')||hasPermission(actor,'volunteers'),'Access denied',403);invariant(typeof v.base64==='string'&&v.base64.length<3650000,'File exceeds 2.6 MB limit');const b=Buffer.from(v.base64,'base64'),filename=str(v.filename,200,true),id=uuid();const jpg=b[0]===255&&b[1]===216&&b[2]===255,png=b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),webp=b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP',pdf=b.subarray(0,5).toString()==='%PDF-';invariant(jpg||png||webp||(privateFile&&pdf),'Only JPG, PNG, WebP and private PDF are supported');const asset=await cloud.upload(b,{id:`nss/${db.config().namespace}/${privateFile?'private':'public'}/${id}`,filename,access:privateFile?'authenticated':'upload',resource:'image'});const r={...asset,id,filename,owner:actor.uid,createdAt:now()};await db.commit([db.create('assets',id,r),audit(actor,'upload','assets',id)]);return r;}
 if(action==='approvalSubmit')return submitApproval(v.kind,v.details||{},actor);
 if(action==='approvalDecide')return decide(v.id,actor,v.decision,v.remarks);
 if(action==='approvalBulk'){invariant(Array.isArray(v.ids)&&v.ids.length>0&&v.ids.length<=25&&new Set(v.ids).size===v.ids.length,'Choose up to 25 distinct requests');const result=[];for(const id of v.ids){try{result.push({id,result:await decide(id,actor,v.decision,v.remarks)});}catch(e){result.push({id,error:e instanceof DomainError?e.message:'Unable to process'});}}return result;}
 if(action==='resubmit'){const x=await required('approvals',v.id);const details=await approvalDetails(x.data.kind,v.details||{},actor);if(x.data.kind==='certificate')invariant(details.certificateId===x.data.details.certificateId&&details.volunteerId===x.data.details.volunteerId,'Reserved certificate ID and member cannot be changed');const record=d.resubmitRecord(x.data,actor,details,now());await db.commit([db.replace('approvals',x.id,record,x.updateTime),audit(actor,'resubmit','approvals',x.id)]);return record;}
 if(action==='attachment'){invariant(['ledger','approvals','documents'].includes(v.collection),'Invalid attachment context');const x=await required(v.collection,v.id);if(v.collection==='ledger')requirePermission(actor,'financeRead');if(v.collection==='documents')requirePermission(actor,'content');if(v.collection==='approvals')invariant(hasPermission(actor,'approval')||x.data.createdBy===actor.uid||(hasPermission(actor,'financeRead')&&['bill','event_budget','term_close'].includes(x.data.kind)),'Access denied',403);const attachments=v.collection==='approvals'?x.data.details?.attachments:x.data.attachments;invariant(Array.isArray(attachments)&&attachments.includes(v.assetId),'Attachment not in record',404);const asset=(await required('assets',v.assetId)).data;await db.commit([audit(actor,'attachment_download',v.collection,v.id)]);return {url:cloud.downloadUrl(asset)};}
 if(action==='pay'){const x=await required('approvals',v.id),id=`payment-${x.id}`,row=d.paymentFromBill(x.data,actor,{id,paidDate:v.date,mode:v.mode,reference:v.reference,at:now()});await db.commit([db.create('ledger',id,row),db.replace('approvals',x.id,{...x.data,paymentId:id,paidAt:row.createdAt},x.updateTime),audit(actor,'payment','ledger',id)]);return row;}
 if(action==='report'){requirePermission(actor,'financeRead');const range=v.term?d.termBounds(v.term):{from:v.from,to:v.to};const [events,ledger,approvals]=await Promise.all([rows('events'),rows('ledger'),rows('approvals')]);return d.report({...range,events,ledger,approvals});}
 if(action==='exportDownload'){requirePermission(actor,'exportRequest');const x=await required('exportSnapshots',v.id);invariant(x.data.uid===actor.uid&&now()<x.data.expiresAt,'Export not available or expired',403);await db.commit([audit(actor,'download','exports',x.id)]);return x.data;}
 throw new DomainError('Unknown action',404);
}
module.exports={actorFromToken,act,listPrivate,publicContent,publicFields,emailKey};
