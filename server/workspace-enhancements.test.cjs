'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const db=require('./firebase-rest.cjs'),api=require('./nss-api.cjs'),d=require('./nss-domain.cjs'),roles=require('./role-auth.cjs');
const actor=(uid,role)=>({uid,roles:[role],active:true,name:uid});
const president=actor('p','president'),admin=actor('s','super_admin'),vp=actor('v','vice_president'),alumni=actor('a','alumni_incharge');
function memory(){const original={get:db.get,list:db.list,whereEqual:db.whereEqual,create:db.create,replace:db.replace,commit:db.commit},data=new Map();let seq=0;const key=(c,id)=>c+'/'+id;
 db.get=async(c,id)=>data.get(key(c,id))||null;db.list=async c=>[...data.entries()].filter(([k])=>k.startsWith(c+'/')).map(([,v])=>v);
 db.whereEqual=async(c,field,value)=>(await db.list(c)).filter(x=>x.data[field]===value);
 db.create=(c,id,value)=>({c,id,value,create:true});db.replace=(c,id,value,version)=>({c,id,value,version});
 db.commit=async writes=>{for(const w of writes){const old=data.get(key(w.c,w.id));if(w.create?!!old:old?.updateTime!==w.version)throw new d.DomainError('Record changed; reload',409)}
  for(const w of writes)data.set(key(w.c,w.id),{id:w.id,data:w.value,updateTime:String(++seq).padStart(8,'0')});};
 return {data,seed:(c,id,value)=>data.set(key(c,id),{id,data:value,updateTime:String(++seq).padStart(8,'0')}),restore:()=>Object.assign(db,original)};}
test('July 1 IST automatically changes completed four-year batches to alumni',()=>{
 assert.equal(d.effectiveMembership(2022,'active',new Date('2026-06-30T18:29:59Z')),'active');
 assert.equal(d.effectiveMembership(2022,'active',new Date('2026-06-30T18:30:00Z')),'alumni');
 assert.equal(d.effectiveMembership(2023,'active',new Date('2026-12-28T00:00:00Z')),'active');
});
test('VP rights, certificate access and no credential or approval privilege',()=>{
 for(const p of ['content','volunteers','financeRead','financeWrite','certificates','banners','officeRead'])assert.equal(d.hasPermission(vp,p),true);
 for(const p of ['users','passwordReset','approval'])assert.equal(d.hasPermission(vp,p),false);
 assert.equal(d.hasPermission(alumni,'certificates'),false);assert.equal(d.hasPermission(actor('sec','secretary'),'certificates'),true);
});
test('VP content request stays unpublished until distinct President and Super Admin approvals; stale changes rejected',async()=>{
 const m=memory();try{for(const a of [vp,alumni,actor('p','president'),admin,actor('cm','content_manager'),actor('tech','technical_head'),actor('sponsor','sponsorship_head'),actor('treasury','treasurer')])m.seed('users',a.uid,a);const r=await api.act('save',{collection:'notices',data:{title:'New notice',description:'Test',eventDate:'2026-12-29',published:true}},vp);
 assert.equal(r.pendingApproval,true);assert.equal((await db.list('notices')).length,0);
 await assert.rejects(api.act('approvalDecide',{id:r.id,decision:'approve'},vp),/Access denied/);
 await api.act('approvalDecide',{id:r.id,decision:'approve',forwardToSuperAdmin:true},president);assert.equal((await db.list('notices')).length,0);
 await api.act('approvalDecide',{id:r.id,decision:'approve'},admin);const [notice]=await db.list('notices');assert.equal(notice.data.title,'New notice');
 const edit=await api.act('save',{collection:'notices',id:notice.id,version:notice.updateTime,data:{...notice.data,title:'Pending edit'}},vp);
 await api.act('save',{collection:'notices',id:notice.id,version:notice.updateTime,data:{...notice.data,title:'Latest edit'}},admin);
 await api.act('approvalDecide',{id:edit.id,decision:'approve',forwardToSuperAdmin:true},president);
 await assert.rejects(api.act('approvalDecide',{id:edit.id,decision:'approve'},admin),/Record changed/);assert.equal((await db.get('notices',notice.id)).data.title,'Latest edit');
 }finally{m.restore()}
});
test('attendance validates selected batch and updates existing record without duplicate',async()=>{
 const m=memory();try{for(const a of [vp,alumni,actor('p','president'),admin,actor('cm','content_manager'),actor('tech','technical_head'),actor('sponsor','sponsorship_head'),actor('treasury','treasurer')])m.seed('users',a.uid,a);m.seed('events','event',{title:'Camp',eventDate:'2026-12-28'});m.seed('volunteers','mem',{name:'Member',batch:2024});m.seed('volunteers','other',{name:'Other',batch:2025});
 const v={eventId:'event',batch:2024,entries:[{volunteerId:'mem',present:true}]};
 await assert.rejects(api.act('attendanceBulk',{...v,entries:[{volunteerId:'other',present:true}]},admin),/Invalid attendance member/);
 let r=await api.act('attendanceBulk',v,alumni);assert.equal(r.pendingApproval,true);assert.equal((await db.list('attendance')).length,0);
 await api.act('approvalBulk',{ids:[r.id],decision:'approve',forwardToSuperAdmin:true},president);await api.act('approvalBulk',{ids:[r.id],decision:'approve'},admin);
 assert.equal((await db.list('attendance')).length,1);assert.equal((await db.list('attendance'))[0].data.present,true);
 await api.act('attendanceBulk',{...v,entries:[{volunteerId:'mem',present:false}]},admin);
 assert.equal((await db.list('attendance')).length,1);assert.equal((await db.list('attendance'))[0].data.present,false);
 }finally{m.restore()}
});
test('temporary users have at most four slots, expiry enforced even for a live session; chair credentials prohibited',async()=>{
 const m=memory();try{const base={name:'Temporary test',role:'event_manager',password:'Test-Temporary2026!'};
 await assert.rejects(roles.createTemporary(base,vp),/Access denied/);
 await assert.rejects(roles.createTemporary({...base,role:'president'},admin),/non-leadership/);
 const users=[];for(let i=0;i<4;i++)users.push(await roles.createTemporary(base,admin));
 assert.equal(new Set(users.map(x=>x.id)).size,4);assert.equal(users[0].temporary,true);
 await assert.rejects(roles.createTemporary(base,admin),/Four temporary/);
 const session=await roles.login({username:users[0].id,password:base.password,portal:'user'});assert.equal((await roles.actor(session.token)).uid,users[0].uid);
 const usr=await db.get('users',users[0].id);m.seed('users',users[0].id,{...usr.data,expiresAt:Date.now()-1});
 assert.equal(roles.activeUser((await db.get('users',users[0].id)).data),false);
 await assert.rejects(roles.actor(session.token),/inactive or expired/);
 await assert.rejects(roles.login({username:users[0].id,password:base.password,portal:'user'}),/correct NSS/);
 const slot=await db.get('system','tempSlot0');m.seed('system','tempSlot0',{...slot.data,expiresAt:Date.now()-1});
 const next=await roles.createTemporary(base,admin);assert.notEqual(next.id,users[0].id);
 }finally{m.restore()}
});
test('budget category proposal requires approvals and cannot be created with duplicate case',async()=>{
 const m=memory();try{for(const a of [vp,alumni,actor('p','president'),admin,actor('cm','content_manager'),actor('tech','technical_head'),actor('sponsor','sponsorship_head'),actor('treasury','treasurer')])m.seed('users',a.uid,a);const r=await api.act('categoryAdd',{name:'Blood testing'},vp);assert.equal(r.pendingApproval,true);assert.equal((await db.list('budgetCategories')).length,0);
 await api.act('approvalDecide',{id:r.id,decision:'approve',forwardToSuperAdmin:true},president);await api.act('approvalDecide',{id:r.id,decision:'approve'},admin);
 assert.equal((await db.list('budgetCategories'))[0].data.name,'Blood testing');
 await assert.rejects(api.act('categoryAdd',{name:'blood testing'},admin),/Category already exists/);
 }finally{m.restore()}
});
test('default membership is second-year June 1 to final-year June 30 inclusive',()=>{
 assert.deepEqual(d.membershipWindow({batch:2017}),{joinedDate:'2018-06-01',leftDate:'2021-06-30'});
 assert.equal(d.eligibleMember({batch:2017},'2018-05-31'),false);
 assert.equal(d.eligibleMember({batch:2017},'2018-06-01'),true);
 assert.equal(d.eligibleMember({batch:2017},'2021-06-30'),true);
 assert.equal(d.eligibleMember({batch:2017},'2021-07-01'),false);
 assert.equal(d.eligibleMember({batch:2017,joinedDate:'2018-09-01',leftDate:'2020-12-31'},'2018-08-31'),false);
 assert.throws(()=>d.membershipWindow({batch:2017,leftDate:'2021-06-31'}),/Invalid calendar date/);
 assert.throws(()=>d.membershipWindow({batch:2017,joinedDate:'2021-07-01'}),/Leaving date/);
});
test('strength counts historic, active and future memberships by batch without exposing volunteer details',async()=>{
 const m=memory();try{
 m.seed('volunteers','old',{name:'Private name',batch:2017});
 m.seed('volunteers','active',{name:'Private current name',batch:2024});
 m.seed('volunteers','future',{name:'Private future name',batch:2026});
 m.seed('volunteers','archived',{name:'Private archive',batch:2024,archived:true});
 const report=d.strengthReport((await db.list('volunteers')).map(r=>r.data),'2026-12-28');
 assert.equal(report.total,3);assert.equal(report.current,1);assert.equal(report.completed,1);assert.equal(report.notYetJoined,1);
 assert.equal(report.batches.find(x=>x.batch===2024).current,1);assert.ok(!JSON.stringify(report).includes('Private'));
 const apiReport=await api.listPrivate('strength',actor('event','event_manager'));assert.equal(apiReport.total,3);assert.ok(!JSON.stringify(apiReport).includes('Private'));
 const rows=await api.listPrivate('volunteers',admin);assert.equal(rows.find(x=>x.id==='old').joinedDate,'2018-06-01');
 assert.equal(rows.find(x=>x.id==='old').leftDate,'2021-06-30');
 }finally{m.restore()}
});
test('attendance rejects pre-induction, post-graduation, archived, cancelled and forged event dates',async()=>{
 const m=memory();try{
 m.seed('volunteers','old',{name:'Past member',batch:2017});
 m.seed('volunteers','custom',{name:'Early exit',batch:2017,leftDate:'2020-12-31'});
 m.seed('events','before',{title:'Before',eventDate:'2018-05-31'});
 m.seed('events','on',{title:'On leave day',eventDate:'2021-06-30'});
 m.seed('events','after',{title:'After',eventDate:'2021-07-01'});
 m.seed('events','cancel',{title:'Cancelled',eventDate:'2019-06-01',status:'cancelled'});
 const v={batch:2017,entries:[{volunteerId:'old',present:true}]};
 for(const eventId of ['before','after'])await assert.rejects(api.act('attendanceBulk',{...v,eventId},admin),/Invalid attendance member/);
 await assert.rejects(api.act('attendanceBulk',{...v,eventId:'on',date:'2021-06-29'},admin),/Event date changed/);
 await assert.rejects(api.act('attendanceBulk',{...v,eventId:'on',entries:[{volunteerId:'custom',present:true}]},admin),/Invalid attendance member/);
 await assert.rejects(api.act('attendanceBulk',{...v,eventId:'cancel'},admin),/unavailable/);
 await api.act('attendanceBulk',{...v,eventId:'on'},admin);
 assert.equal((await db.list('attendance')).length,1);
 }finally{m.restore()}
});
test('volunteer service hours use completed weeks plus 12 hours for each attended event day',()=>{
 const member={id:'m',name:'Test member',batch:2017,joinedDate:'2018-06-01',leftDate:'2018-06-07'};
 const events=[{id:'two',title:'Two-day camp',eventDate:'2018-06-02',endDate:'2018-06-03'},{id:'late',title:'After leaving',eventDate:'2018-06-08'},{id:'cancel',title:'Cancelled',eventDate:'2018-06-04',status:'cancelled'},{id:'absent',title:'Not attended',eventDate:'2018-06-05'}];
 const attendance=[{volunteerId:'m',eventId:'two',present:true,version:'2'},{volunteerId:'m',eventId:'two',present:false,version:'1'},{volunteerId:'m',eventId:'late',present:true},{volunteerId:'m',eventId:'cancel',present:true},{volunteerId:'m',eventId:'absent',present:false}];
 const r=d.volunteerServiceReport({member,events,attendance,asOf:'2018-06-07'});
 assert.equal(r.durationDays,7);assert.equal(r.completedWeeks,1);assert.equal(r.regularHours,3);assert.equal(r.eventHours,24);assert.equal(r.totalHours,27);assert.equal(r.events.length,1);
 const override=d.volunteerServiceReport({member,events,attendance,asOf:'2018-06-07',defaultHours:5,service:{weeklyHours:2.5}});
 assert.equal(override.regularHours,2.5);assert.equal(override.totalHours,26.5);
 const partial=d.volunteerServiceReport({member,events,attendance,asOf:'2018-06-02'});
 assert.equal(partial.completedWeeks,0);assert.equal(partial.eventHours,12);
 assert.throws(()=>d.weeklyHoursValue(168.1));assert.throws(()=>d.weeklyHoursValue(-1));assert.equal(d.weeklyHoursValue(0.29),0.29);
});
test('leadership separately reviews volunteers, controls hours, and reports respect role and attendance scope',async()=>{
 const m=memory();try{
 m.seed('volunteers','mem',{name:'Volunteer',batch:2017,joinedDate:'2018-06-01',leftDate:'2018-06-07'});
 m.seed('volunteers','other',{name:'Other',batch:2017});
 m.seed('events','event',{title:'Camp',eventDate:'2018-06-02',endDate:'2018-06-03'});
 m.seed('attendance','a',{eventId:'event',volunteerId:'mem',present:true,date:'2018-06-02'});
 m.seed('attendance','b',{eventId:'event',volunteerId:'other',present:true,date:'2018-06-02'});
 await assert.rejects(api.act('serviceHoursDefault',{weeklyHours:5},vp),/Access denied/);
 await assert.rejects(api.act('serviceReview',{volunteerId:'mem',role:'super_admin',comment:'Pretend review'},president),/another role/);
 await api.act('serviceHoursDefault',{weeklyHours:5},admin);
 await api.act('serviceHoursMember',{volunteerId:'mem',weeklyHours:4},president);
 await api.act('serviceReview',{volunteerId:'mem',role:'president',comment:'Good participation'},president);
 await api.act('serviceReview',{volunteerId:'mem',role:'super_admin',comment:'Verified service'},admin);
 const r=await api.act('volunteerServiceReport',{volunteerId:'mem'},alumni);
 assert.equal(r.defaultHours,5);assert.equal(r.weeklyHours,4);assert.equal(r.totalHours,28);assert.equal(r.reviews.president.uid,'p');assert.equal(r.reviews.super_admin.uid,'s');assert.equal(r.events.length,1);
 await assert.rejects(api.act('volunteerServiceReport',{volunteerId:'mem'},actor('t','treasurer')),/Access denied/);
 assert.equal((await api.act('attendanceForEvent',{eventId:'event'},alumni)).length,2);
 await api.act('serviceHoursMember',{volunteerId:'mem',weeklyHours:null},admin);
 const updated=await api.act('volunteerServiceReport',{volunteerId:'mem'},admin);assert.equal(updated.regularHours,5);assert.equal(updated.totalHours,29);
 }finally{m.restore()}
});
test('homepage API returns only published post bearers and bounded compact events/gallery',async()=>{
 const m=memory();try{
 m.seed('system','legacyMigration',{complete:true});
 m.seed('volunteers','leader',{name:'Leader',batch:2024,published:true,postBearer:true,postBearerOrder:2,rollNumber:'PRIVATE'});
 m.seed('volunteers','other',{name:'Other',batch:2024,published:true,postBearer:false});
 m.seed('volunteers','draft',{name:'Draft',batch:2024,published:false,postBearer:true});
 for(let i=0;i<15;i++){m.seed('events','e'+i,{title:'Event '+i,eventDate:'2026-12-'+String(i+1).padStart(2,'0'),published:true,approvedBudgetItems:[{category:'private'}]});m.seed('gallery','g'+i,{caption:'Photo '+i,photoUrl:'https://example.invalid/photo.jpg',order:i,published:true});}
 const leaders=await api.publicContent('volunteers','leaders');assert.equal(leaders.length,1);assert.equal(leaders[0].name,'Leader');assert.ok(!('rollNumber' in leaders[0]));
 const events=await api.publicContent('events','compact');assert.equal(events.length,6);assert.equal(events[0].title,'Event 14');assert.ok(!('approvedBudgetItems' in events[0]));
 const gallery=await api.publicContent('gallery','compact');assert.equal(gallery.length,12);assert.equal(gallery[0].caption,'Photo 0');
 const aggregate=await api.publicContent('home');assert.deepEqual(aggregate,{events,volunteers:leaders,gallery,notices:[],sponsors:[],hero:[]});
 await assert.rejects(api.publicContent('home','compact'),/Invalid home view/);
 assert.equal((await api.publicContent('volunteers')).length,2);assert.equal((await api.publicContent('events')).length,15);
 await assert.rejects(api.publicContent('volunteers','compact'),/Invalid public view/);
 }finally{m.restore()}
});

test('synthetic portrait create, crop-save, fresh public refresh, stale-write denial and archive cleanup',async()=>{
 const m=memory();try{
  m.seed('system','legacyMigration',{complete:true});
  m.seed('assets','fixture-image',{access:'upload',resource:'image',url:'https://example.invalid/synthetic.png'});
  const draft={name:'QA Synthetic Volunteer',batch:2023,assetId:'fixture-image',published:true,postBearer:true,photoFit:'cover',photoX:50,photoY:35,photoZoom:1};
  const created=await api.act('save',{collection:'volunteers',data:draft},admin);
  const id=created.id,x=await db.get('volunteers',id);
  const first=(await api.publicContent('volunteers','leaders')).find(v=>v.id===id);
  assert.equal(first.photoZoom,1);assert.equal(first.photoY,35);
  await api.act('save',{collection:'volunteers',id,version:x.updateTime,data:{...x.data,photoFit:'contain',photoX:36,photoY:67,photoZoom:1.35}},admin);
  const refreshed=(await api.publicContent('volunteers')).find(v=>v.id===id);
  assert.deepEqual([refreshed.photoFit,refreshed.photoX,refreshed.photoY,refreshed.photoZoom],['contain',36,67,1.35]);
  assert.equal(refreshed.photoUrl,first.photoUrl);
  const home=(await api.publicContent('volunteers','leaders')).find(v=>v.id===id);
  assert.equal(home.photoZoom,1.35);
  await assert.rejects(api.act('save',{collection:'volunteers',id,version:x.updateTime,data:draft},admin),/Record changed/);
  await assert.rejects(api.act('save',{collection:'volunteers',id,data:draft},actor('t','treasurer')),/Access denied/);
  const current=await db.get('volunteers',id);
  await api.act('save',{collection:'volunteers',id,version:current.updateTime,data:{...current.data,archived:true,published:false}},admin);
  assert.equal((await api.publicContent('volunteers')).length,0);
  assert.equal((await api.publicContent('volunteers','leaders')).length,0);
 }finally{m.data.clear();m.restore()}
});
test('public resources have bounded cache; post-save fresh reads and private calls bypass cache',async()=>{
 const m=memory();try{m.seed('system','legacyMigration',{complete:true});const handler=require('../api/nss.js');
 const invoke=async query=>{const headers={};let status,body;const res={setHeader:(k,v)=>headers[k]=v,status:n=>{status=n;return res},json:v=>{body=v;return res}};await handler({method:'GET',query,headers:{}},res);return {headers,status,body}};
 for(const q of [{public:'volunteers',fresh:'1'},{public:'volunteers',view:'leaders',fresh:'1'},{public:'home',fresh:'1'},{public:'banners'}]){const r=await invoke(q);assert.equal(r.status,200);assert.equal(r.headers['Cache-Control'],'no-store')}
 for(const q of [{public:'gallery'},{public:'volunteers'},{public:'volunteers',view:'leaders'},{public:'home'}]){const r=await invoke(q);assert.equal(r.status,200);assert.equal(r.headers['Cache-Control'],'public, max-age=0, s-maxage=30, must-revalidate');}
 const denied=await invoke({collection:'volunteers'});assert.equal(denied.status,401);assert.equal(denied.headers['Cache-Control'],'no-store');
 }finally{m.data.clear();m.restore()}
});

test('editing browser requests uncached public data after a successful synthetic write',async()=>{
 const previousFetch=global.fetch,previousStorage=global.localStorage,requests=[],storage=new Map();
 try{
  global.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  global.fetch=async(url,opts)=>{requests.push({url,method:opts.method});return {ok:true,json:async()=>({data:[]})}};
  const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/nssClient.js'),'utf8');
  const {api:client}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
  await client({public:'volunteers'});assert.ok(!requests.at(-1).url.includes('fresh='));
  await client(null,'synthetic-fixture-token',{action:'report',term:'2026-2027'});await client({public:'volunteers'});assert.ok(!requests.at(-1).url.includes('fresh='));
  await client(null,'synthetic-fixture-token',{action:'save',collection:'volunteers',data:{name:'Synthetic Fixture'}});
  await client({public:'volunteers'});assert.match(requests.at(-1).url,/fresh=1/);
  await client({public:'volunteers',view:'leaders'});assert.match(requests.at(-1).url,/fresh=1/);
  await client({collection:'volunteers'},'synthetic-fixture-token');assert.ok(!requests.at(-1).url.includes('fresh='));
 }finally{global.fetch=previousFetch;if(previousStorage===undefined)delete global.localStorage;else global.localStorage=previousStorage;}
});

test('synthetic bill, budget, dual approval, payment, report and restricted export end to end',async()=>{
 const m=memory();try{
  const treasurer=actor('treasury','treasurer');
  m.seed('users',treasurer.uid,treasurer);m.seed('users',alumni.uid,alumni);
  m.seed('events','qa-event',{title:'Synthetic blood donation',eventDate:'2026-09-15',published:false});
  m.seed('assets','qa-receipt',{access:'authenticated',resource:'image',url:'https://example.invalid/receipt.png'});
  m.seed('volunteers','qa-member',{name:'Synthetic Member',batch:2024,rollNumber:'QA-001',published:false});
  const budget=await api.act('approvalSubmit',{kind:'event_budget',details:{eventId:'qa-event',items:[{category:'Medical supplies',amountPaise:200000}]}},treasurer);
  await api.act('approvalDecide',{id:budget.id,decision:'approve',forwardToSuperAdmin:true},president);
  assert.equal((await db.get('events','qa-event')).data.approvedBudgetItems,undefined);
  await api.act('approvalDecide',{id:budget.id,decision:'approve'},admin);
  assert.equal((await db.get('events','qa-event')).data.approvedBudgetItems[0].amountPaise,200000);
  await api.act('income',{payer:'Synthetic sponsor',category:'Donation',amountPaise:500000,date:'2026-09-14',mode:'Cash',attachments:[]},admin);
  const bill=await api.act('approvalSubmit',{kind:'bill',details:{eventId:'qa-event',category:'Medical supplies',description:'Synthetic bill',vendor:'Synthetic vendor',amountPaise:125000,date:'2026-09-15',attachments:['qa-receipt']}},treasurer);
  await assert.rejects(api.act('pay',{id:bill.id,date:'2026-09-15',mode:'Cash'},treasurer),/Approval is required/);
  await api.act('approvalDecide',{id:bill.id,decision:'approve',forwardToSuperAdmin:true},president);
  await assert.rejects(api.act('pay',{id:bill.id,date:'2026-09-15',mode:'Cash'},treasurer),/Approval is required/);
  await api.act('approvalDecide',{id:bill.id,decision:'approve'},admin);
  const unposted=await api.act('report',{term:'2026-2027'},treasurer);assert.equal(unposted.spentPaise,0);assert.equal(unposted.outstanding.length,1);
  await api.act('pay',{id:bill.id,date:'2026-09-16',mode:'Cash'},treasurer);
  await assert.rejects(api.act('pay',{id:bill.id,date:'2026-09-16',mode:'Cash'},treasurer),/already posted/);
  const report=await api.act('report',{term:'2026-2027'},treasurer);
  assert.equal(report.incomePaise,500000);assert.equal(report.spentPaise,125000);assert.equal(report.closingPaise,375000);assert.equal(report.eventsCount,1);assert.equal(report.outstanding.length,0);assert.equal(report.eventDetails[0].variancePaise,75000);
  const exp=await api.act('approvalSubmit',{kind:'export',details:{batch:2024,reason:'Synthetic QA only'}},alumni);
  await assert.rejects(api.act('exportDownload',{id:exp.id},alumni),/not found/i);
  await api.act('approvalDecide',{id:exp.id,decision:'approve',forwardToSuperAdmin:true},president);await api.act('approvalDecide',{id:exp.id,decision:'approve'},admin);
  await assert.rejects(api.act('exportDownload',{id:exp.id},admin),/not available/i);
  const snapshot=await api.act('exportDownload',{id:exp.id},alumni);assert.equal(snapshot.records.length,1);assert.equal(snapshot.records[0].rollNumber,'QA-001');
 }finally{m.data.clear();m.restore()}
});

test('phone number stays private, validates optional formats, and persists in approved edits',async()=>{
 const m=memory();try{for(const a of [vp,alumni,actor('p','president'),admin,actor('cm','content_manager'),actor('tech','technical_head'),actor('sponsor','sponsorship_head'),actor('treasury','treasurer')])m.seed('users',a.uid,a);
 const created=await api.act('save',{collection:'volunteers',data:{name:'Synthetic',batch:2024,phoneNumber:'+91 00000 00000',published:true}},admin);
 let stored=await db.get('volunteers',created.id);assert.equal(stored.data.phoneNumber,'+91 00000 00000');
 assert.equal(d.publicVolunteer(stored.data).phoneNumber,undefined);
 await assert.rejects(api.act('save',{collection:'volunteers',id:stored.id,version:stored.updateTime,data:{...stored.data,phoneNumber:'not a number'}},admin),/valid phone number/);
 const req=await api.act('save',{collection:'volunteers',id:stored.id,version:stored.updateTime,data:{...stored.data,phoneNumber:'0000000000'}},alumni);
 assert.equal(req.pendingApproval,true);assert.equal((await db.get('volunteers',stored.id)).data.phoneNumber,'+91 00000 00000');
 await api.act('approvalDecide',{id:req.id,decision:'approve',forwardToSuperAdmin:true},president);await api.act('approvalDecide',{id:req.id,decision:'approve'},admin);
 assert.equal((await db.get('volunteers',stored.id)).data.phoneNumber,'0000000000');
 }finally{m.restore()}
});
test('reorder returns changed versions for repeat edits and only writes changed records, all four lists',async()=>{
 const m=memory();try{for(const a of [vp,alumni,actor('p','president'),admin,actor('cm','content_manager'),actor('tech','technical_head'),actor('sponsor','sponsorship_head'),actor('treasury','treasurer')])m.seed('users',a.uid,a);
 for(const c of ['gallery','events','volunteers']){
  for(let i=0;i<3;i++)m.seed(c,c+i,{name:'QA '+i,title:'QA '+i,batch:2024,postBearer:i!==2,postBearerOrder:i,order:i,published:true});
  const first=await api.listPrivate(c,admin),versions=Object.fromEntries(first.map(r=>[r.id,r.version])),ids=[c+1,c+0,c+2];
  const r=await api.act('reorder',{collection:c,ids,versions},admin);
  assert.deepEqual(r.updates.map(x=>x.id),ids.slice(0,2));
  const next={...versions,...Object.fromEntries(r.updates.map(x=>[x.id,x.version]))};
  const second=await api.act('reorder',{collection:c,ids:[c+0,c+1,c+2],versions:next},admin);
  assert.equal(second.updates.length,2);
  await assert.rejects(api.act('reorder',{collection:c,ids,versions},admin),/Order changed/);
 }
 const members=await api.listPrivate('volunteers',admin),leaders=members.filter(r=>r.postBearer),versions=Object.fromEntries(leaders.map(r=>[r.id,r.version]));
 const r=await api.act('reorder',{collection:'volunteers',field:'postBearerOrder',ids:['volunteers1','volunteers0'],versions},admin);
 assert.equal(r.updates.length,2);assert.equal((await db.get('volunteers','volunteers0')).data.order,0);assert.equal((await db.get('volunteers','volunteers0')).data.postBearerOrder,1);
 const current=Object.fromEntries(r.updates.map(x=>[x.id,x.version]));
 const pending=await api.act('reorder',{collection:'volunteers',field:'postBearerOrder',ids:['volunteers0','volunteers1'],versions:current},vp);
 assert.equal(pending.pendingApproval,true);assert.equal((await db.get('volunteers','volunteers0')).data.postBearerOrder,1);
 await api.act('approvalDecide',{id:pending.id,decision:'approve',forwardToSuperAdmin:true},president);await api.act('approvalDecide',{id:pending.id,decision:'approve'},admin);
 assert.equal((await db.get('volunteers','volunteers0')).data.postBearerOrder,0);
 await assert.rejects(api.act('reorder',{collection:'gallery',field:'postBearerOrder',ids:[]},admin),/Invalid order field/);
 }finally{m.restore()}
});

test('gallery deletion role scope, optimistic revision and no retained media deletion',async()=>{
 const m=memory(),originalRemove=db.remove,originalCommit=db.commit;
 db.remove=(c,id,version)=>({c,id,version,remove:true});
 db.commit=async writes=>{const removes=writes.filter(x=>x.remove);for(const x of removes)assert.equal((await db.get(x.c,x.id)).updateTime,x.version);await originalCommit(writes.filter(x=>!x.remove));for(const x of removes)m.data.delete(x.c+'/'+x.id)};
 try{m.seed('gallery','g',{id:'g',published:true,photoUrl:'https://res.cloudinary.com/example/image/upload/test.jpg'});const v=(await db.get('gallery','g')).updateTime;
 await assert.rejects(api.act('galleryDelete',{id:'g',version:v},vp),/restricted/);
 await assert.rejects(api.act('galleryDelete',{id:'g',version:'stale'},admin),/Record changed/);
 const r=await api.act('galleryDelete',{id:'g',version:v},actor('cm','content_manager'));assert.equal(r.deleted,true);assert.equal(await db.get('gallery','g'),null);
 }finally{db.remove=originalRemove;m.restore()}
});
test('President approval directly publishes content request when not forwarded',async()=>{const m=memory();try{for(const a of [vp,alumni,actor('p','president'),admin,actor('cm','content_manager'),actor('tech','technical_head'),actor('sponsor','sponsorship_head'),actor('treasury','treasurer')])m.seed('users',a.uid,a);const r=await api.act('save',{collection:'notices',data:{title:'Synthetic direct',description:'Test',eventDate:'2026-12-29',published:true}},vp);const done=await api.act('approvalDecide',{id:r.id,decision:'approve'},president);assert.equal(done.status,'approved');assert.equal((await db.list('notices')).length,1)}finally{m.restore()}});

test('approval visibility is limited to leadership and secretary; other roles only see their own requests',async()=>{const m=memory();try{m.seed('approvals','a',{createdBy:'requester',kind:'bill'});m.seed('approvals','b',{createdBy:'other',kind:'workspace_change'});for(const role of ['super_admin','president','vice_president','secretary'])assert.equal((await api.listPrivate('approvals',actor(role,role))).length,2);for(const role of ['treasurer','technical_head','auditor','sponsorship_head','content_manager','event_manager','alumni_incharge']){const records=await api.listPrivate('approvals',actor('requester',role));assert.deepEqual(records.map(x=>x.id),['a']);}}finally{m.restore()}});
test('sponsorship workflow validates logo, limits access, approves and publishes after correction',async()=>{const m=memory();try{for(const a of [vp,alumni,actor('p','president'),admin,actor('cm','content_manager'),actor('tech','technical_head'),actor('sponsor','sponsorship_head'),actor('treasury','treasurer')])m.seed('users',a.uid,a);const sponsor=actor('sponsor','sponsorship_head'),president=actor('presi','president');m.seed('system','legacyMigration',{complete:true});m.seed('assets','logo',{access:'upload',resource:'image',url:'https://example.invalid/logo.png'});await assert.rejects(api.act('save',{collection:'sponsors',data:{name:'No logo',published:true}},sponsor),/Upload a sponsor logo/);await assert.rejects(api.act('save',{collection:'sponsors',data:{name:'Not allowed',assetId:'logo'}},actor('t','treasurer')),/Access denied/);const request=await api.act('save',{collection:'sponsors',data:{name:'Original',assetId:'logo',published:true}},sponsor);assert.ok(request.pendingApproval);assert.equal((await api.publicContent('sponsors')).length,0);await assert.rejects(api.act('approvalDecide',{id:request.id,decision:'reject',remarks:''},president),/Enter a reason/);await api.act('approvalDecide',{id:request.id,decision:'request_changes',remarks:'Update the name'},president);const resubmitted=await api.act('resubmit',{id:request.id,remarks:'Corrected name',details:{data:{name:'Corrected sponsor',assetId:'logo',published:true}}},sponsor);assert.equal(resubmitted.revision,2);assert.equal(resubmitted.status,'pending_president');assert.equal(resubmitted.history[1].remarks,'Update the name');await api.act('approvalDecide',{id:request.id,decision:'approve'},president);const rows=await api.publicContent('sponsors');assert.equal(rows.length,1);assert.equal(rows[0].name,'Corrected sponsor');}finally{m.restore()}});

test('hero roles, approval, original image and public settings',async()=>{const m=memory();try{for(const a of [vp,alumni,actor('p','president'),admin,actor('cm','content_manager'),actor('tech','technical_head'),actor('sponsor','sponsorship_head'),actor('treasury','treasurer')])m.seed('users',a.uid,a);m.seed('system','legacyMigration',{complete:true});m.seed('assets','heroasset',{access:'upload',resource:'image',url:'https://example.invalid/hero.png'});const cm=actor('cm','content_manager'),tech=actor('tech','technical_head');const payload={collection:'hero',data:{assetId:'heroasset',caption:'Synthetic hero',published:true,animation:'slide',duration:7,autoScroll:true}};await assert.rejects(api.act('save',payload,vp),/Access denied/);await assert.rejects(api.act('save',{...payload,data:{...payload.data,duration:1}},admin),/Number out of range/);const request=await api.act('save',payload,cm);assert.ok(request.pendingApproval);assert.deepEqual(await api.publicContent('hero'),[]);await api.act('approvalDecide',{id:request.id,decision:'approve'},president);const [slide]=await api.publicContent('hero');assert.equal(slide.animation,'slide');assert.equal(slide.duration,7);assert.equal(slide.photoUrl,'https://example.invalid/hero.png');assert.equal(slide.autoScroll,true);const x=await db.get('hero',slide.id);const edit=await api.act('save',{collection:'hero',id:slide.id,version:x.updateTime,data:{...x.data,duration:12}},tech);assert.equal(edit.pendingApproval,true);assert.equal((await api.publicContent('hero'))[0].duration,7);await api.act('approvalDecide',{id:edit.id,decision:'approve'},president);assert.equal((await api.publicContent('hero'))[0].duration,12)}finally{m.restore()}});
test('approval presentation resolves only related event and volunteer name, branch and term',async()=>{const m=memory();try{m.seed('events','event-a',{title:'Synthetic event',eventDate:'2026-10-14',termId:'2026-2027'});m.seed('volunteers','member-a',{name:'Synthetic member',branch:'Mechanical',batch:2023,phoneNumber:'private'});m.seed('approvals','a',{createdBy:'requester',kind:'workspace_change',details:{action:'attendanceBulk',payload:{eventId:'event-a',entries:[{volunteerId:'member-a',present:true}]}}});const [record]=await api.listPrivate('approvals',actor('requester','alumni_incharge'));assert.deepEqual(record.display.event,{name:'Synthetic event',date:'2026-10-14',term:'2026-2027'});assert.deepEqual(record.display.attendance,[{name:'Synthetic member',branch:'Mechanical',batch:2023,attendance:'Present',remarks:''}]);assert.equal((await api.listPrivate('approvals',actor('other','content_manager'))).length,0);assert.ok(!JSON.stringify(record.display).includes('private'))}finally{m.restore()}});

test('hero deletion requests require approval and do not remove shared assets',async()=>{const m=memory(),remove=db.remove,commit=db.commit;try{for(const a of [vp,alumni,actor('p','president'),admin,actor('cm','content_manager'),actor('tech','technical_head'),actor('sponsor','sponsorship_head'),actor('treasury','treasurer')])m.seed('users',a.uid,a);db.remove=(c,id,version)=>({c,id,version,remove:true});db.commit=async writes=>{const ordinary=writes.filter(w=>!w.remove),deleted=writes.filter(w=>w.remove);for(const w of deleted)assert.equal((await db.get(w.c,w.id)).updateTime,w.version);await commit(ordinary);for(const w of deleted)m.data.delete(w.c+'/'+w.id)};m.seed('hero','slide',{caption:'Synthetic',assetId:'asset',published:true});m.seed('assets','asset',{publicId:'shared'});const version=(await db.get('hero','slide')).updateTime;await assert.rejects(api.act('heroDelete',{id:'slide',version},actor('sponsor','sponsorship_head')),/Access denied/);const r=await api.act('heroDelete',{id:'slide',version},actor('cm','content_manager'));assert.equal(r.pendingApproval,true);assert.ok(await db.get('hero','slide'));await api.act('approvalDecide',{id:r.id,decision:'approve'},president);assert.equal(await db.get('hero','slide'),null);assert.ok(await db.get('assets','asset'))}finally{db.remove=remove;m.restore()}});

test('hero and gallery cap protects new records, existing images preserved',async()=>{const m=memory();try{m.seed('assets','a',{access:'upload',resource:'image',url:'https://example.invalid/a.jpg'});for(let i=0;i<4;i++)m.seed('hero','hero'+i,{photoUrl:'https://example.invalid/a.jpg'});for(let i=0;i<100;i++)m.seed('gallery','gallery'+i,{photoUrl:'https://example.invalid/a.jpg'});await assert.rejects(api.act('save',{collection:'hero',data:{assetId:'a',published:true}},admin),/Maximum 4/);await assert.rejects(api.act('save',{collection:'gallery',data:{assetId:'a',published:true}},admin),/Maximum 100/);assert.equal((await db.list('hero')).length,4);assert.equal((await db.list('gallery')).length,100)}finally{m.restore()}});

test('pending requester can withdraw, resubmit and delete; leadership delete preserves published records',async()=>{const m=memory();try{for(const a of [vp,alumni,actor('p','president'),admin,actor('cm','content_manager'),actor('tech','technical_head'),actor('sponsor','sponsorship_head'),actor('treasury','treasurer')])m.seed('users',a.uid,a);
 const req=await api.act('save',{collection:'notices',data:{title:'Synthetic notice',description:'QA',eventDate:'2026-12-31',published:true}},vp);
 await assert.rejects(api.act('approvalWithdraw',{id:req.id},alumni),/restricted/);
 await assert.rejects(api.act('approvalDelete',{id:req.id},alumni),/restricted/);
 await api.act('approvalWithdraw',{id:req.id},vp);assert.equal((await db.get('approvals',req.id)).data.status,'withdrawn');
 await assert.rejects(api.act('approvalDecide',{id:req.id,decision:'approve'},president),/not awaiting/);
 await assert.rejects(api.act('approvalDelete',{id:req.id},vp),/restricted/);
 await api.act('resubmit',{id:req.id,remarks:'Corrected'},vp);assert.equal((await db.get('approvals',req.id)).data.status,'pending_president');
 await api.act('approvalDelete',{id:req.id},vp);assert.ok((await db.get('approvals',req.id)).data.deletedAt);
 await assert.rejects(api.act('approvalDecide',{id:req.id,decision:'approve'},president),/not awaiting/);
 assert.equal((await db.list('notices')).length,0);
 const live=await api.act('save',{collection:'notices',data:{title:'Synthetic published',description:'QA',eventDate:'2026-12-31',published:true}},vp);
 await api.act('approvalDecide',{id:live.id,decision:'approve'},president);await api.act('approvalDelete',{id:live.id},president);
 assert.equal((await db.list('notices')).length,1);assert.ok((await db.get('approvals',live.id)).data.deletedAt);
 const second=await api.act('save',{collection:'notices',data:{title:'Another synthetic',description:'QA',eventDate:'2026-12-31',published:true}},vp);
 await api.act('approvalDelete',{id:second.id},admin);assert.ok((await db.get('approvals',second.id)).data.deletedAt);
 }finally{m.restore()}
});
test('withdrawn and deleted bills do not inflate outstanding balances',()=>{const details={date:'2026-12-31',amountPaise:100,description:'Synthetic'},r=d.report({from:'2026-12-01',to:'2026-12-31',approvals:[{id:'a',kind:'bill',status:'withdrawn',details},{id:'b',kind:'bill',status:'pending_president',deletedAt:'2026-12-30',details},{id:'c',kind:'bill',status:'approved',details}]});assert.deepEqual(r.outstanding.map(x=>x.id),['c']);});
