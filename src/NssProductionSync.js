import React,{useEffect,useRef,useState} from 'react';
import {api,authRequest} from './nssClient';

export const canManageUat=user=>user?.uat===true&&Array.isArray(user?.roles)&&user.roles.includes('super_admin')&&(user.baseRoles===undefined||(Array.isArray(user.baseRoles)&&user.baseRoles.includes('super_admin')));
const operations={clear:{label:'Clear UAT data',apply:'Clear UAT',explanation:'Remove UAT business records and their media references. UAT users, system settings, sign-in, sessions, audit history, operational logs, export snapshots and official sequences remain. Business approvals and related reservations are included in maintenance. Production records and shared Cloudinary originals are not removed.'},sync:{label:'Sync from production',apply:'Sync production to UAT',explanation:'Replace UAT business records with the current production snapshot: add new records, update changed records and remove UAT-only records. UAT users, system settings, sessions, audit history, operational logs, export snapshots and official sequences are preserved; business approvals and related reservations are included. Production is read-only. Shared originals are referenced, not uploaded again.'}};
const countKeys=['add','update','remove','unchanged'];
const validPlan=(p,operation)=>p?.operation===operation&&p.destination==='uat'&&p.source===(operation==='sync'?'prod':null)&&p.sharedCloudinary===true&&p.physicalMediaDeletion===false&&typeof p.fingerprint==='string'&&p.fingerprint.length>0&&typeof p.confirmationPhrase==='string'&&p.confirmationPhrase.length>0&&Array.isArray(p.collections)&&p.collections.every(r=>typeof r.collection==='string'&&countKeys.every(k=>Number.isSafeInteger(r[k])&&r[k]>=0));
const sameCounts=(a,b)=>a.length===b.length&&a.every((row,i)=>row.collection===b[i].collection&&countKeys.every(k=>row[k]===b[i][k]));
const validResult=(r,p)=>validPlan(r,p.operation)&&r.completed===true&&r.physicalMediaDeleted===0&&r.fingerprint===p.fingerprint&&sameCounts(r.collections,p.collections);
const validChallenge=x=>typeof x?.challengeId==='string'&&x.challengeId.length>0&&Number.isSafeInteger(x.expiresIn)&&x.expiresIn>0;
export default function ProductionSync({token,user,onCompleted}){
 const [plan,setPlan]=useState(null),[confirmation,setConfirmation]=useState(''),[challenge,setChallenge]=useState(null),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[error,setError]=useState(''),[now,setNow]=useState(Date.now());
 const lock=useRef(false),active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 useEffect(()=>{if(!challenge)return;const tick=()=>setNow(Date.now());tick();const id=setInterval(tick,1000);return()=>clearInterval(id)},[challenge]);
 const allowed=canManageUat(user);
 const counts=plan?.collections.reduce((a,r)=>({add:a.add+r.add,update:a.update+r.update,remove:a.remove+r.remove}),{add:0,update:0,remove:0});
 const changed=Boolean(counts&&(counts.add||counts.update||counts.remove));
 const expiry=challenge?Math.max(0,Math.ceil((challenge.expiresAt-now)/1000)):0;
 const phraseMatches=Boolean(plan&&confirmation===plan.confirmationPhrase);
 const emailReady=typeof user?.email==='string'&&user.email.includes('@')&&user.authType==='firebase';
 const reauthReady=plan?.reauthAvailable===true&&emailReady;
 const clearState=()=>{setPlan(null);setChallenge(null);setConfirmation('');setPassword('')};
 const begin=()=>{if(!allowed||!token||lock.current)return false;lock.current=true;setBusy(true);setError('');setStatus('');return true};
 const finish=()=>{lock.current=false;if(active.current)setBusy(false)};
 async function preview(operation){
  if(!begin())return;
  clearState();
  try{const p=await api(null,token,{action:'uatMaintenancePreview',operation});if(!validPlan(p,operation))throw Error('The server did not return a verified UAT-only preview. No action performed.');if(active.current)setPlan(p)}
  catch(e){if(active.current)setError(e.message)}
  finally{finish()}
 }
 async function reauthenticate(e){
  e.preventDefault();
  if(!changed||!phraseMatches||!reauthReady||challenge||!password||!begin())return;
  const enteredPassword=password;setPassword('');
  try{
   const auth=await authRequest('signInWithPassword',{email:user.email,password:enteredPassword,returnSecureToken:true});
   if(!active.current)return;
   if(typeof auth?.idToken!=='string'||!auth.idToken)throw Error('Password verification was not completed.');
   const result=await api(null,token,{action:'uatMaintenanceChallenge',operation:plan.operation,fingerprint:plan.fingerprint,confirmation,reauthToken:auth.idToken});
   if(!validChallenge(result))throw Error('No verified authorization challenge was returned. Preview again.');
   if(active.current){setChallenge({...result,expiresAt:Date.now()+result.expiresIn*1000});setNow(Date.now());setStatus('Password verified for this operation only. Nothing has been changed.');}
  }catch(e){if(active.current)setError(e.message)}
  finally{finish()}
 }
 async function apply(e){
  e.preventDefault();
  if(!changed||!phraseMatches||!reauthReady||!challenge||challenge.expiresAt<=Date.now()||!begin())return;
  try{
   const result=await api(null,token,{action:'uatMaintenanceApply',operation:plan.operation,fingerprint:plan.fingerprint,confirmation,challengeId:challenge.challengeId});
   if(!validResult(result,plan))throw Error('The server did not confirm successful maintenance. Refresh and preview before retrying.');
   if(active.current){const label=operations[plan.operation].apply;clearState();setStatus(label+' completed. Production records and shared media originals were not deleted.');if(onCompleted)onCompleted();}
  }catch(e){if(active.current){setPassword('');setError(e.message+' Preview again if the authorization expired, the plan changed or the result is uncertain.');}}
  finally{finish()}
 }
 if(!allowed||!token)return null;
 return <section className="nss-editor" aria-label="UAT data maintenance" aria-busy={busy}>
  <h2>UAT data maintenance</h2>
  <p>Super Admin only. Review changes, type the exact confirmation phrase, then verify your current password for each operation. Your password is sent only to the existing Firebase authentication service, never to the NSS data API.</p>
  <div className="nss-message nss-storage-warning" role="note"><strong>Shared Cloudinary account:</strong> UAT and production may reference the same originals. Editing or deleting a shared original would affect both websites. These operations only change UAT database records and their references; no physical Cloudinary deletion is performed. Production data and files are protected.</div>
  <div className="nss-inline-actions">{Object.entries(operations).map(([op,info])=><button key={op} type="button" className="nss-button secondary" disabled={busy} onClick={()=>preview(op)}>{info.label} — preview</button>)}</div>
  {error&&<p role="alert" className="nss-message">{error}</p>}
  {status&&<p role="status">{status}</p>}
  {plan&&<>
   <h3>{operations[plan.operation].label}: review</h3>
   <p>{operations[plan.operation].explanation}</p>
   <p className="nss-help">Pause other UAT edits while reviewing. The server will verify the exact plan again before any change.</p>
   <div className="nss-stat-grid">{[['Add',counts.add],['Update',counts.update],['Remove from UAT',counts.remove]].map(([label,n])=><div className="nss-stat" key={label}><span>{label}</span><strong>{n}</strong></div>)}</div>
   <div className="nss-table-wrap"><table className="nss-table nss-responsive-table"><thead><tr>{['Collection','Add','Update','Remove','Unchanged'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead><tbody>{plan.collections.map(r=><tr key={r.collection}>{[['Collection',r.collection],['Add',r.add],['Update',r.update],['Remove',r.remove],['Unchanged',r.unchanged]].map(([label,value])=><td key={label} data-label={label}><div className="nss-cell-value">{value}</div></td>)}</tr>)}</tbody></table></div>
   {!changed&&<p role="status">No UAT changes needed.</p>}
   {!reauthReady&&<p role="alert">Secure maintenance is unavailable: use your verified Super Admin email login and ensure the transactional UAT gateway is configured. No data can be changed.</p>}
   {changed&&reauthReady&&<>
    <label className="nss-field"><span>Type <strong>{plan.confirmationPhrase}</strong> to confirm</span><input value={confirmation} onChange={e=>setConfirmation(e.target.value)} autoComplete="off" spellCheck={false} disabled={busy||!!challenge}/></label>
    {!challenge?<form onSubmit={reauthenticate}>
     <label className="nss-field"><span>Current Super Admin password</span><input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} disabled={busy||!phraseMatches} required/></label>
     <button type="submit" className="nss-button secondary" disabled={busy||!phraseMatches||!password}>Verify password</button>
    </form>:<div>
     <p>{expiry?('Verified for '+Math.floor(expiry/60)+':'+String(expiry%60).padStart(2,'0')):'Authorization expired. Preview again and verify your password.'}</p>
     <button type="button" className="nss-button nss-danger" disabled={busy||!expiry||!phraseMatches} onClick={apply}>{operations[plan.operation].apply}</button>
    </div>}
   </>}
   <button type="button" className="nss-button secondary" disabled={busy} onClick={()=>{clearState();setStatus('');setError('')}}>Cancel preview</button>
  </>}
 </section>
}
