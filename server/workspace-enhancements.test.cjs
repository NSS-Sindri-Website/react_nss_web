'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const db=require('./firebase-rest.cjs'),api=require('./nss-api.cjs'),d=require('./nss-domain.cjs'),roles=require('./role-auth.cjs');
const actor=(uid,role)=>({uid,roles:[role],active:true,name:uid});
const president=actor('p','president'),admin=actor('s','super_admin'),vp=actor('v','vice_president'),alumni=actor('a','alumni_incharge');
function memory(){const original={get:db.get,list:db.list,create:db.create,replace:db.replace,commit:db.commit},data=new Map();let seq=0;const key=(c,id)=>c+'/'+id;
 db.get=async(c,id)=>data.get(key(c,id))||null;db.list=async c=>[...data.entries()].filter(([k])=>k.startsWith(c+'/')).map(([,v])=>v);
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
 const m=memory();try{const r=await api.act('save',{collection:'notices',data:{title:'New notice',description:'Test',eventDate:'2026-12-29',published:true}},vp);
 assert.equal(r.pendingApproval,true);assert.equal((await db.list('notices')).length,0);
 await assert.rejects(api.act('approvalDecide',{id:r.id,decision:'approve'},vp),/Access denied/);
 await api.act('approvalDecide',{id:r.id,decision:'approve'},president);assert.equal((await db.list('notices')).length,0);
 await api.act('approvalDecide',{id:r.id,decision:'approve'},admin);const [notice]=await db.list('notices');assert.equal(notice.data.title,'New notice');
 const edit=await api.act('save',{collection:'notices',id:notice.id,version:notice.updateTime,data:{...notice.data,title:'Pending edit'}},vp);
 await api.act('save',{collection:'notices',id:notice.id,version:notice.updateTime,data:{...notice.data,title:'Latest edit'}},admin);
 await api.act('approvalDecide',{id:edit.id,decision:'approve'},president);
 await assert.rejects(api.act('approvalDecide',{id:edit.id,decision:'approve'},admin),/Record changed/);assert.equal((await db.get('notices',notice.id)).data.title,'Latest edit');
 }finally{m.restore()}
});
test('attendance validates selected batch and updates existing record without duplicate',async()=>{
 const m=memory();try{m.seed('events','event',{title:'Camp',eventDate:'2026-12-28'});m.seed('volunteers','mem',{name:'Member',batch:2024});m.seed('volunteers','other',{name:'Other',batch:2025});
 const v={eventId:'event',batch:2024,entries:[{volunteerId:'mem',present:true}]};
 await assert.rejects(api.act('attendanceBulk',{...v,entries:[{volunteerId:'other',present:true}]},admin),/Invalid attendance member/);
 let r=await api.act('attendanceBulk',v,alumni);assert.equal(r.pendingApproval,true);assert.equal((await db.list('attendance')).length,0);
 await api.act('approvalBulk',{ids:[r.id],decision:'approve'},president);await api.act('approvalBulk',{ids:[r.id],decision:'approve'},admin);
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
 const m=memory();try{const r=await api.act('categoryAdd',{name:'Blood testing'},vp);assert.equal(r.pendingApproval,true);assert.equal((await db.list('budgetCategories')).length,0);
 await api.act('approvalDecide',{id:r.id,decision:'approve'},president);await api.act('approvalDecide',{id:r.id,decision:'approve'},admin);
 assert.equal((await db.list('budgetCategories'))[0].data.name,'Blood testing');
 await assert.rejects(api.act('categoryAdd',{name:'blood testing'},admin),/Category already exists/);
 }finally{m.restore()}
});
