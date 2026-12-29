'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),domain=require('./nss-domain.cjs');
async function load(){const src=fs.readFileSync(path.join(__dirname,'../src/nssManualData.js'),'utf8');return import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'))}
test('manual contains every office role except Super Admin and component grants match the server',async()=>{
 const {roleGuides,components,approvalLabel}=await load();
 assert.deepEqual(Object.keys(roleGuides).sort(),domain.ROLES.filter(r=>r!=='super_admin').sort());
 for(const [role,guide] of Object.entries(roleGuides)){
  assert.equal(guide.id,'nss-'+role.replaceAll('_','-'));assert.equal(guide.portal,role==='president'?'admin':'user');assert.ok(guide.steps.length>=3);
  const actor={active:true,roles:[role]};const accessible=components.filter(([,p])=>!p||domain.hasPermission(actor,p));
  for(const [,permission,,mode] of accessible){
   if(mode==='change')assert.equal(approvalLabel(mode,role==='president',false),role==='president'?'Direct save':'Requires President approval');
   if(mode==='dual')assert.equal(approvalLabel(mode,role==='president',false),'Requires President approval');
   if(permission)assert.ok(domain.PERMISSIONS[permission]);
  }
  assert.equal(accessible.some(([label])=>label==='Users & access'),role==='president');
 }
});
test('manual tab wired to role-aware guide; approval stages and mobile styles are present',async()=>{
 const {approvalStages}=await load();assert.equal(approvalStages.length,4);assert.match(approvalStages[1][0],/President/);assert.match(approvalStages[2][0],/Super Admin/);
 const read=f=>fs.readFileSync(path.join(__dirname,'../src',f),'utf8');
 assert.match(read('NssAdmin.js'),/menu==='User Manual'\?<NssUserManual user=\{user\} allowed=\{allowed\}/);
 const ui=read('NssUserManual.js');assert.match(ui,/user\.roles\.includes\(role\)/);assert.match(ui,/YOUR ROLE/);assert.match(ui,/Changes requested/);assert.match(ui,/not currently exposed/);assert.match(ui,/Action-by-action approval rules/);
 assert.match(read('NssAdmin.css'),/\.nss-manual-current\{/);
});

