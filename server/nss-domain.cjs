'use strict';

const ROLES = Object.freeze(['super_admin','president','secretary','treasurer','content_manager','alumni_incharge','auditor','event_manager','vice_president','technical_head','sponsorship_head']);
const PERMISSIONS = Object.freeze({
  content: ['technical_head','vice_president','super_admin','president','secretary','content_manager'],
  volunteers: ['technical_head','vice_president','super_admin','president','alumni_incharge'],
  financeRead: ['technical_head','vice_president','super_admin','president','treasurer','secretary','auditor'],
  financeWrite: ['technical_head','vice_president','super_admin','president','treasurer'],
  approval: ['president','super_admin'],
  certificates: ['technical_head','super_admin','president','secretary','vice_president'],
  exportRequest: ['technical_head','vice_president','super_admin','president','alumni_incharge'],
  users: ['super_admin'],
  auditRead: ['super_admin','president','vice_president','secretary','treasurer','auditor'],
  officeRead: ['technical_head','super_admin','president','vice_president'],
  passwordReset: ['super_admin','president'],
  banners: ['technical_head','vice_president','super_admin','president','event_manager'],
  storageRead: ['super_admin','technical_head','president','vice_president'],
  approvalReadAll: ['super_admin','president','vice_president','secretary'],
  sponsors: ['super_admin','president','sponsorship_head'],
  hero: ['super_admin','president','content_manager','technical_head'],
  contacts: ROLES,
});

class DomainError extends Error {
  constructor(message, status=400) { super(message); this.status=status; }
}
const invariant = (condition,message,status) => { if (!condition) throw new DomainError(message,status); };
function hasPermission(actor, permission) {
  return Boolean(actor && actor.active === true && Array.isArray(actor.roles) && (Object.hasOwn(PERMISSIONS,permission) && (Array.isArray(actor.permissions)?actor.permissions.includes(permission):PERMISSIONS[permission].some(r=>actor.roles.includes(r)))));
}
function requirePermission(actor,permission) { invariant(hasPermission(actor,permission),'Access denied',403); }
function isoDate(value) {
  invariant(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value),'Date must be YYYY-MM-DD');
  const d = new Date(`${value}T00:00:00.000Z`);
  invariant(!Number.isNaN(d.getTime()) && d.toISOString().slice(0,10)===value,'Invalid calendar date');
  return value;
}
function termForDate(value, startMonth=4) {
  const s=isoDate(value);
  invariant(Number.isInteger(startMonth)&&startMonth>=1&&startMonth<=12,'Invalid term start month');
  const [year,month]=s.split('-').map(Number);
  const y=month>=startMonth?year:year-1;
  return `${y}-${y+1}`;
}
function termBounds(term,startMonth=4) {
  invariant(/^\d{4}-\d{4}$/.test(term),'Invalid term');
  const [year,end]=term.split('-').map(Number);
  invariant(end===year+1&&Number.isInteger(startMonth)&&startMonth>=1&&startMonth<=12,'Invalid term');
  return {from:`${year}-${String(startMonth).padStart(2,'0')}-01`,to:new Date(Date.UTC(end,startMonth-1,0)).toISOString().slice(0,10)};
}
function money(value,{allowZero=false}={}) {
  invariant(Number.isSafeInteger(value) && (allowZero?value>=0:value>0),'Amount must be positive whole paise');
  return value;
}
function cleanText(value,max=1024,required=false) {
  invariant(typeof value==='string','Invalid text');
  const s=value.trim(); invariant(s.length<=max&&(!required||s.length>0),'Invalid text length'); return s;
}
function validRoles(roles) { invariant(Array.isArray(roles)&&roles.length&&roles.every(r=>ROLES.includes(r)),'Invalid role'); return [...new Set(roles)]; }
function makeApprovalRecord({kind,id,createdBy,now,details}) {
  invariant(['bill','event_budget','certificate','export','term_close','workspace_change'].includes(kind),'Invalid approval type');
  invariant(id&&createdBy&&now,'Missing approval identifiers');
  return {kind,id,createdBy,createdAt:now,details,revision:1,status:'pending_president',approvals:[],history:[{action:'submitted',uid:createdBy,at:now}]};
}
function approveRecord(record,actor,{decision,remarks='',at,forwardToSuperAdmin=false}) {
  requirePermission(actor,'approval');
  invariant(record&&!record.deletedAt&&['pending_president','pending_super_admin'].includes(record.status),'Record is not awaiting approval',409);
  invariant(actor.uid&&actor.uid!==record.createdBy,'An applicant cannot approve their own request',403);
  invariant(['approve','request_changes','reject'].includes(decision),'Invalid decision');
  const role=record.status==='pending_president'?'president':'super_admin';
  invariant(actor.roles.includes(role),'This stage belongs to another approver',403);
  invariant(!record.approvals.some(a=>a.uid===actor.uid),'Two different users must approve',403);
  if(decision!=='approve')invariant(typeof remarks==='string'&&remarks.trim().length>0,'Enter a reason for the requested changes');const comment=cleanText(remarks,2000);
  const a={uid:actor.uid,name:cleanText(actor.name||actor.email||'Authorized user',150,true),role,decision,remarks:comment,at};
  const rejectionCount=(record.rejectionCount||0)+(decision==='reject'?1:0);
  const status=decision==='request_changes'?'changes_requested':decision==='reject'?(rejectionCount>=2?'rejected_final':'rejected'):role==='president'&&forwardToSuperAdmin===true?'pending_super_admin':'approved';
  return {...record,status,rejectionCount,approvals:[...record.approvals,a],history:[...record.history,{...a,action:decision}],updatedAt:at};
}
function resubmitRecord(record,actor,details,at,remarks='') {
  invariant(!record.deletedAt&&['changes_requested','rejected','withdrawn'].includes(record.status),'Only returned or first-rejected requests may be resubmitted',409);
  const comment=cleanText(remarks,2000,true);
  invariant(actor.active&&record.createdBy===actor.uid,'Only the original submitter can resubmit',403);
  return {...record,details,revision:record.revision+1,status:'pending_president',approvals:[],history:[...record.history,{action:record.status==='rejected'?'reopened':'resubmitted',uid:actor.uid,name:actor.name||'Requester',at,remarks:comment}],updatedAt:at};
}
function paymentFromBill(record,actor,{id,paidDate,mode,reference='',at}) {
  requirePermission(actor,'financeWrite');
  invariant(record.kind==='bill'&&record.status==='approved','Approval is required before recording payment',409);
  invariant(!record.paymentId,'Payment was already posted',409);
  const d=record.details;
  return {id,kind:'expense',billId:record.id,eventId:d.eventId||null,category:d.category,description:d.description,amountPaise:money(d.amountPaise),date:isoDate(paidDate),mode:cleanText(mode,30,true),reference:cleanText(reference,150),status:'posted',createdBy:actor.uid,createdAt:at};
}
function report({events=[],ledger=[],approvals=[],from,to,openingPaise=0}) {
  isoDate(from); isoDate(to); invariant(from<=to,'Report range is inverted');
  let opening=money(openingPaise,{allowZero:true}),received=0,spent=0;const incomeBySource=Object.create(null),expenseByEvent=Object.create(null),expenseByCategory=Object.create(null);
  for (const t of ledger) {
    if(t.status!=='posted')continue; const amount=money(t.amountPaise),date=isoDate(t.date),direction=t.kind==='income'?1:t.kind==='expense'?-1:0;
    invariant(direction!==0,'Invalid posted transaction');
    if(date<from){opening+=direction*amount;continue;} if(date>to)continue;
    if(direction===1){received+=amount;const key=t.category||'Other';incomeBySource[key]=(incomeBySource[key]||0)+amount;}
    else {spent+=amount;const event=t.eventId||'general',category=t.category||'Other';expenseByEvent[event]=(expenseByEvent[event]||0)+amount;expenseByCategory[category]=(expenseByCategory[category]||0)+amount;}
  }
  const selected=events.filter(e=>e.eventDate&&e.eventDate>=from&&e.eventDate<=to&&e.status!=='cancelled');
  const included=events.filter(e=>selected.includes(e)||Object.hasOwn(expenseByEvent,e.id));
  const breakdown=included.map(e=>({id:e.id,...(e.officialId?{officialId:e.officialId}:{}),title:e.title,eventDate:e.eventDate||'',inPeriod:selected.includes(e),budgetPaise:(e.approvedBudgetItems||[]).reduce((a,x)=>a+money(x.amountPaise,{allowZero:true}),0),spentPaise:expenseByEvent[e.id]||0}));
  for(const [id,amount] of Object.entries(expenseByEvent))if(!breakdown.some(x=>x.id===id))breakdown.push({id,title:id==='general'?'General expenses':'Unlinked historical event',eventDate:'',inPeriod:false,budgetPaise:0,spentPaise:amount});
  const transactions=ledger.filter(t=>t.status==='posted'&&t.date>=from&&t.date<=to).map(t=>({id:t.id,...(t.officialId?{officialId:t.officialId}:{}),date:t.date,kind:t.kind,category:t.category||'',description:t.description||'',payer:t.payer||'',eventTitle:events.find(e=>e.id===t.eventId)?.title||'',amountPaise:t.amountPaise,mode:t.mode||'',reference:t.reference||''})).sort((a,b)=>a.date.localeCompare(b.date));
  const eventDetails=breakdown.flatMap(e=>{const by=new Map();const source=events.find(x=>x.id===e.id);for(const x of source?.approvedBudgetItems||[]){const a=by.get(x.category)||{event:e.title,category:x.category,budgetPaise:0,spentPaise:0};a.budgetPaise+=x.amountPaise;by.set(x.category,a);}for(const t of ledger.filter(t=>t.status==='posted'&&t.kind==='expense'&&t.date>=from&&t.date<=to&&(t.eventId||'general')===e.id)){const key=t.category||'Other',a=by.get(key)||{event:e.title,category:key,budgetPaise:0,spentPaise:0};a.spentPaise+=t.amountPaise;by.set(key,a);}return [...by.values()].map(x=>({...x,variancePaise:x.budgetPaise-x.spentPaise}));});
  const outstanding=approvals.filter(r=>r.kind==='bill'&&!r.deletedAt&&!r.paymentId&&['pending_president','pending_super_admin','approved'].includes(r.status)&&r.details?.date>=from&&r.details.date<=to).map(r=>({id:r.id,...(r.billReference?{officialId:r.billReference}:{}),eventTitle:events.find(e=>e.id===r.details.eventId)?.title||'General',description:r.details.description,amountPaise:r.details.amountPaise,date:r.details.date,status:r.status}));
  return {from,to,openingPaise:opening,incomePaise:received,spentPaise:spent,closingPaise:opening+received-spent,eventsCount:selected.length,incomeBySource,expenseByEvent,expenseByCategory,breakdown,eventDetails,transactions,outstanding,undatedEvents:events.filter(e=>!e.eventDate).length};
}
function certificateId(year,sequence) {
  invariant(Number.isInteger(year)&&year>=1900&&year<=2200&&Number.isInteger(sequence)&&sequence>0&&sequence<=999,'Invalid certificate sequence');
  return `BIT/NSS/${year}/${String(sequence).padStart(3,'0')}`;
}
function certificateKey(id){
  invariant(typeof id==='string'&&(/^(BIT\/NSS\/\d{4}\/(?!000)\d{3}|NSS-BITS-\d{4}-\d{5,6})$/.test(id)),'Invalid certificate ID');
  return id.replace(/\//g,'-');
}
function driveUrl(value) {
  let u;try{u=new URL(value);}catch{throw new DomainError('Invalid certificate URL');}
  invariant(u.protocol==='https:'&&u.hostname==='drive.google.com'&&!u.username&&!u.password&&u.pathname.startsWith('/file/d/'),'Certificate needs a Google Drive file link');return u.toString();
}
function linkedinUrl(value) {
  if(!value)return '';let u;try{u=new URL(value);}catch{throw new DomainError('Invalid LinkedIn URL');}
  invariant(u.protocol==='https:'&&['linkedin.com','www.linkedin.com','in.linkedin.com'].includes(u.hostname)&&u.pathname.startsWith('/in/')&&!u.username&&!u.password,'Use a LinkedIn profile link');return u.toString();
}
const istFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
function dateIST(at=new Date()){const parts=Object.fromEntries(istFormatter.formatToParts(at).map(x=>[x.type,x.value]));return parts.year+'-'+parts.month+'-'+parts.day;}
function membershipWindow(member){
 const batch=Number(member.batch);invariant(Number.isInteger(batch)&&batch>=1900&&batch<=2200,'Invalid batch year');
 const joinedDate=member.joinedDate?isoDate(member.joinedDate):String(batch+1)+'-06-01';
 const leftDate=member.leftDate?isoDate(member.leftDate):String(batch+4)+'-06-30';
 invariant(joinedDate<=leftDate,'Leaving date must be on or after joining date');
 return {joinedDate,leftDate};
}
function eligibleMember(member,date){if(member.archived||!date)return false;const window=membershipWindow(member);return window.joinedDate<=date&&date<=window.leftDate;}
function strengthReport(members,date=dateIST()){isoDate(date);const groups=new Map();for(const member of members){if(member.archived)continue;const batch=Number(member.batch),window=membershipWindow(member);const row=groups.get(batch)||{batch,total:0,current:0,notYetJoined:0,completed:0};row.total++;if(date<window.joinedDate)row.notYetJoined++;else if(date>window.leftDate)row.completed++;else row.current++;groups.set(batch,row);}
 const batches=[...groups.values()].sort((a,b)=>b.batch-a.batch);const totals=batches.reduce((out,r)=>({total:out.total+r.total,current:out.current+r.current,notYetJoined:out.notYetJoined+r.notYetJoined,completed:out.completed+r.completed}),{total:0,current:0,notYetJoined:0,completed:0});return {asOf:date,...totals,batches};
}
function weeklyHoursValue(value){invariant(typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=168&&Math.abs(Math.round(value*100)-value*100)<1e-7,'Weekly hours must be between 0 and 168, with at most two decimal places');return value;}
const daysBetween=(from,to)=>Math.max(0,Math.round((Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000)+1);
const roundHours=v=>Math.round(v*100)/100;
function volunteerServiceReport({member,events=[],attendance=[],defaultHours=3,service={},asOf=dateIST()}){
 isoDate(asOf);const window=membershipWindow(member),through=asOf<window.leftDate?asOf:window.leftDate;
 const durationDays=daysBetween(window.joinedDate,window.leftDate),elapsedDays=daysBetween(window.joinedDate,through),completedWeeks=Math.floor(elapsedDays/7);
 const weeklyHours=weeklyHoursValue(service.weeklyHours??defaultHours),regularHours=roundHours(completedWeeks*weeklyHours);
 const byEvent=new Map(attendance.filter(a=>a.volunteerId===member.id).sort((a,b)=>String(a.version||'').localeCompare(String(b.version||''))).map(a=>[a.eventId,a]));
 const attended=[];for(const event of events){const record=byEvent.get(event.id);if(record?.present!==true||event.archived||event.status==='cancelled'||!event.eventDate||!eligibleMember(member,event.eventDate)||event.eventDate>asOf)continue;
  const from=isoDate(event.eventDate),end=isoDate(event.endDate||from);if(end<from)continue;const cutoff=[end,through].sort()[0],days=daysBetween(from,cutoff);if(!days)continue;attended.push({id:event.id,title:event.title,eventDate:from,endDate:end,countedThrough:cutoff,days,hours:days*12});}
 attended.sort((a,b)=>a.eventDate.localeCompare(b.eventDate));const eventHours=attended.reduce((n,e)=>n+e.hours,0);
 return {member:{id:member.id,...(member.officialId?{officialId:member.officialId}:{}),name:member.name,batch:member.batch,branch:member.branch||'',rollNumber:member.rollNumber||'',nssRole:member.nssRole||'',...window},asOf,through,durationDays,elapsedDays,completedWeeks,defaultHours,weeklyHours,memberOverride:service.weeklyHours??null,regularHours,eventHours,totalHours:roundHours(regularHours+eventHours),events:attended,reviews:service.reviews||{}};
}
function effectiveMembership(batch,stored='',at=new Date()){
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(at);
 const fields=Object.fromEntries(date.map(x=>[x.type,x.value])),cutoff=Number(fields.year)-(Number(fields.month)>=7?4:5);
 return Number.isInteger(Number(batch))&&Number(batch)>=1900&&Number(batch)<=cutoff?'alumni':stored;
}
// Safe, bounded, non-destructive member portrait framing.
function portraitFrame(v={}) {
  const limit=(value,min,max,fallback)=>value===undefined||value===null||value===''||!Number.isFinite(Number(value))?fallback:Math.min(max,Math.max(min,Number(value)));
  return {photoFit:v.photoFit==='contain'?'contain':'cover',photoX:Math.round(limit(v.photoX,0,100,50)),photoY:Math.round(limit(v.photoY,0,100,35)),photoZoom:Math.round(limit(v.photoZoom,1,2.5,1)*100)/100};
}
function publicVolunteer(v) {
  if(v.published!==true||v.archived===true)return null;
  return {id:v.id,name:v.name,batch:v.batch,membershipStatus:effectiveMembership(v.batch,v.membershipStatus),nssRole:v.nssRole||'',photoUrl:v.photoUrl||'',...portraitFrame(v),assetPath:v.assetPath||null,order:v.order||0,linkedinUrl:v.publicLinkedin===true?v.linkedinUrl||'':'',careerStatus:v.publicCareer===true?v.careerStatus||'':'',organization:v.publicCareer===true?v.organization||'':'',careerRole:v.publicCareer===true?v.careerRole||'':''};
}
function phoneNumber(value){const phone=cleanText(value??'',32);invariant(!phone||(/^[+0-9() .-]+$/.test(phone)&&phone.replace(/\D/g,'').length>=7&&phone.replace(/\D/g,'').length<=15),'Enter a valid phone number');return phone;}
module.exports={phoneNumber,portraitFrame,weeklyHoursValue,volunteerServiceReport,dateIST,membershipWindow,eligibleMember,strengthReport,effectiveMembership,ROLES,PERMISSIONS,DomainError,invariant,hasPermission,requirePermission,isoDate,termForDate,termBounds,money,cleanText,validRoles,makeApprovalRecord,approveRecord,resubmitRecord,paymentFromBill,report,certificateId,certificateKey,driveUrl,linkedinUrl,publicVolunteer};
