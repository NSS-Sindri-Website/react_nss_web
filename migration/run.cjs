'use strict';
// Run from a controlled environment with server-only credentials. Never targets production.
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const db=require('../server/firebase-rest.cjs');
const cloud=require('../server/cloudinary.cjs');
const assets=require('./assets.json'),events=require('./events.json'),gallery=require('./gallery.json'),issues=require('./issues.json'),summary=require('./summary.json');
const memberManifestSha='eb23e5fe429fa5c69c97e1f96e8a490691461673c561022bc80b0cea2cc3b0af';
const {invariant}=require('../server/nss-domain.cjs');
function gitBlobHash(bytes){return crypto.createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');}
function validateAsset(buffer,asset){invariant(buffer.length===asset.bytes&&gitBlobHash(buffer)===asset.sha,`Source asset integrity check failed: ${asset.path}`);return buffer;}
async function sourceBytes(asset){
 try{return validateAsset(await fs.readFile(path.resolve(__dirname,'..',asset.path)),asset);}catch(e){if(e.code!=='ENOENT')throw e;}
 const prefix=`https://raw.githubusercontent.com/NSS-Sindri-Website/react_nss_web/${summary.baselineCommit}/`;
 invariant(asset.sourceUrl.startsWith(prefix),'Unexpected source host or revision');
 const response=await fetch(asset.sourceUrl,{redirect:'error'});invariant(response.ok,`Source download failed: ${asset.path}`);return validateAsset(Buffer.from(await response.arrayBuffer()),asset);
}
async function createOnce(collection,id,record){const existing=await db.get(collection,id);if(existing)return false;await db.commit([db.create(collection,id,record)]);return true;}
const uniqueAssets=[...new Map(assets.map(x=>[x.sha,x])).values()];
const assetByPath=new Map(assets.map(x=>[x.path,x]));
const stageCounts=[['assets',uniqueAssets.length],['volunteers',summary.members],['events',events.length],['gallery',gallery.length],['legacyMemberReview',summary.legacyAggregateEntries]].map(([name,count])=>({name,count}));
function parsePrivateManifest(raw){invariant(typeof raw==='string'&&Buffer.byteLength(raw)<300000&&crypto.createHash('sha256').update(raw).digest('hex')===memberManifestSha,'Private migration manifest does not match verified source');const data=JSON.parse(raw);invariant(data.members.length===summary.members&&data.postBearers.length===summary.postBearers&&data.legacyRegister.length===summary.legacyAggregateEntries,'Private manifest count mismatch');return data;}
async function loadMembers(raw){invariant(db.config().namespace==='uat','Migration refuses non-UAT namespaces');parsePrivateManifest(raw);const p=await db.get('system','memberInput');if(!p)await createOnce('system','memberInput',{raw,sha256:memberManifestSha});else invariant(p.data.sha256===memberManifestSha,'Private manifest already differs');return current();}
async function privateMembers(){const x=await db.get('system','memberInput');return x?parsePrivateManifest(x.data.raw):null;}
async function ensureAsset(asset){const id=`legacy-${asset.sha}`;let file=(await db.get('assets',id))?.data;if(!file){const bytes=await sourceBytes(asset);file=await cloud.upload(bytes,{id:`nss/uat/legacy/${asset.sha}`,filename:path.basename(asset.path)});file={...file,id,sourceSha:asset.sha,sourceBytes:asset.bytes};await createOnce('assets',id,file);}invariant(file.sourceSha===asset.sha&&file.sourceBytes===asset.bytes&&file.url,'Existing migration asset does not match manifest');return file;}
async function photo(record){const source=assetByPath.get(record.assetPath);const f=source?(await db.get('assets',`legacy-${source.sha}`))?.data:null;invariant(!source||f?.sourceSha===source.sha,'Referenced asset has not been migrated');return {...record,photoUrl:f?.url||'',assetId:f?.id||null,photoNeedsReview:!!record.photoRef&&!f};}
async function current(){invariant(db.config().namespace==='uat','Migration refuses non-UAT namespaces');const done=await db.get('system','legacyMigration');if(done?.data.complete)return {complete:true,...summary};const x=await db.get('system','migrationProgress');const privateInput=await db.get('system','memberInput');return {complete:false,needsMembers:!privateInput,stage:x?.data.stage??0,index:x?.data.index??0,stages:stageCounts};}
async function step(expectedStage,expectedIndex){invariant(db.config().namespace==='uat','Migration refuses non-UAT namespaces');const x=await db.get('system','migrationProgress');const s=x?.data.stage??0,i=x?.data.index??0;invariant(s===expectedStage&&i===expectedIndex,'Migration progress changed; reload',409);const memberInput=await privateMembers();invariant(memberInput,'Upload the verified private member manifest before migration',409);const stages=[['assets',uniqueAssets],['volunteers',memberInput.members],['events',events],['gallery',gallery],['legacyMemberReview',memberInput.legacyRegister]],lead=new Map(memberInput.postBearers.map(x=>[x.volunteerId,x]));if(s>=stages.length){await createOnce('system','legacyMigration',{...summary,complete:true,issues,verifiedAssetPaths:assets.length,uniqueAssets:uniqueAssets.length,completedAt:new Date().toISOString()});return current();}
 const [collection,records]=stages[s],end=Math.min(records.length,i+(s===0?3:20));for(const r of records.slice(i,end)){
 if(collection==='assets'){await ensureAsset(r);continue;}let data=r;if(collection!=='legacyMemberReview')data={...(await photo(r)),migrationSource:summary.baselineCommit};if(collection==='volunteers')data={...data,postBearer:lead.has(r.id),postBearerOrder:lead.get(r.id)?.order??null,publicLinkedin:false,publicCareer:false};if(collection==='events')data={...data,approvedBudgetItems:[]};await createOnce(collection,r.id,data);
 }
 const next={stage:end===records.length?s+1:s,index:end===records.length?0:end,updatedAt:new Date().toISOString()};await db.commit([x?db.replace('system','migrationProgress',next,x.updateTime):db.create('system','migrationProgress',next)]);return current();
}
async function run(){let state=await current();while(!state.complete)state=await step(state.stage,state.index);console.log(JSON.stringify(state));}
if(require.main===module)run().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={gitBlobHash,validateAsset,sourceBytes,run,current,step,loadMembers,parsePrivateManifest};
