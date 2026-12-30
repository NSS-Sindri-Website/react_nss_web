import React,{useEffect,useRef,useState} from 'react';
import {api,authRequest} from './nssClient';

const labels={content:'Events, gallery, documents and notices',volunteers:'Volunteers, attendance and service reports',financeRead:'Finance and reports (read)',financeWrite:'Finance changes and payments (requires finance read)',approval:'Approve or publish requests (leadership only)',certificates:'Certificate requests',exportRequest:'Member export requests',users:'User and role administration',auditRead:'Audit trail (sensitive read only)',officeRead:'Office account directory (sensitive read only)',passwordReset:'Password administration / delegation',banners:'Event popups',storageRead:'Storage diagnostics (sensitive read only)',approvalReadAll:'All approval records (sensitive read only; no extra payment authority)',sponsors:'Sponsors',hero:'Homepage hero',contacts:'Contacts (private messages and permitted edits)'};
const title=r=>r.replace(/_/g,' ').replace(/\b\w/g,x=>x.toUpperCase());
// These are summaries of existing server paths, not new permission flags.
// Only the access checkbox is editable. Approval and write status are derived.
export function accessSummary(key,flags,role){
 const granted=flags[key]===true, leader=flags.approval===true, sa=role==='super_admin', publisher=role==='content_manager';
 const no={read:'No',write:'No',approval:'—',note:''};
 const common=leader?'Direct':'Required';
 if(key==='content'&&!granted&&(flags.financeRead||flags.volunteers))return {...no,read:'Events only',note:'Event list via finance or attendance; no content edits.'};
 if(key==='auditRead'&&sa)return {read:granted?'Yes':'No',write:'Delete only',approval:'Direct',note:'Super Admin only; audit records cannot be edited.'};
 if(key==='approvalReadAll')return {read:granted?'All requests':'Own only',write:'No',approval:'—',note:'Visibility only; does not grant approval or payment authority.'};
 if(!granted)return no;
 switch(key){
 case 'content':return {read:'Yes',write:'Yes',approval:leader?'Direct':publisher?'Mixed':'Required',note:leader?'Publish directly; leadership may delete gallery images.':publisher?'Gallery edits/reorder direct; other content changes require approval.':'Published content changes require approval; gallery delete restricted.'};
 case 'volunteers':return {read:'Yes',write:'Yes',approval:common,note:'Volunteer edits and attendance; service-hours controls are independently protected.'};
 case 'financeRead':return {read:'Yes',write:'No',approval:'—',note:'Finance reports and records only; configure finance changes below.'};
 case 'financeWrite':return {read:flags.financeRead?'Yes':'No',write:flags.financeRead?'Yes':'Invalid draft',approval:flags.financeRead?(leader?'Mixed':'Required'):'—',note:'Income/category follow publishing rules; bill, budget and term close require approval. Payment requires an approved bill and eligible payer.'};
 case 'approval':return {read:flags.approvalReadAll?'All requests':'Own only',write:'Decisions',approval:'Stage rules',note:'Leadership decision authority fixed; President / Super Admin approval stages remain enforced.'};
 case 'certificates':return {read:'Eligible members',write:'Request only',approval:'Required',note:'Certificate issues require approved requests.'};
 case 'exportRequest':return {read:'Approved own export',write:'Request only',approval:'Required',note:'Member export available only after approval and before expiry.'};
 case 'users':return {read:'Yes',write:'Yes',approval:'Direct',note:'Protected user administration; additional Super Admin requires secure manual onboarding.'};
 case 'auditRead':case 'officeRead':case 'storageRead':return {read:'Yes',write:'No',approval:'—',note:'Sensitive read-only capability.'};
 case 'passwordReset':return {read:'User list',write:'Restricted',approval:'Direct',note:'Password resets and delegation are protected by role and target restrictions.'};
 case 'banners':return {read:'Yes',write:'Yes',approval:common,note:leader?'Published popup edits/deletion direct.':'Published popup edits need approval; deletion leadership only.'};
 case 'sponsors':case 'hero':return {read:'Yes',write:'Yes',approval:common,note:'Published changes follow existing leadership approval rules.'};
 case 'contacts':return {read:'Yes',write:'Yes',approval:leader?'Direct':'Mixed',note:leader?'Mark read, edit, delete directly.':role==='vice_president'?'Mark read direct; edits and deletion requests need approval.':'Mark read direct; edits need approval; deletion restricted.'};
 default:return {...no,note:'Unknown permission; check server rules.'};
 }
}
const FIRST='REVIEW ROLE ACCESS',FINAL='APPLY ROLE ACCESS';
export default function NssManageAccess({token,user,onApplied}){
 const [data,setData]=useState(null),[role,setRole]=useState('technical_head'),[flags,setFlags]=useState({}),[plan,setPlan]=useState(null),[first,setFirst]=useState(''),[password,setPassword]=useState(''),[proof,setProof]=useState(null),[final,setFinal]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const active=useRef(true),lock=useRef(false);
 const sa=user.roles.includes('super_admin');
 function select(d,r){setRole(r);setFlags({...d.roles[r]});setPlan(null);setProof(null);setFirst('');setFinal('');setPassword('');}
 useEffect(()=>{active.current=true;if(sa)api(null,token,{action:'roleAccessRead'}).then(d=>{if(active.current){setData(d);select(d,'technical_head')}}).catch(e=>{if(active.current)setMessage(e.message)});return()=>{active.current=false}},[token,sa]);
 async function run(task){if(lock.current)return;lock.current=true;setBusy(true);setMessage('');try{await task()}catch(e){if(active.current)setMessage(e.message)}finally{lock.current=false;if(active.current)setBusy(false)}}
 function body(){return {version:data.version,role,flags:Object.fromEntries(data.editable.map(k=>[k,flags[k]]))}}
 function reviewed(){return {...body(),fingerprint:plan.fingerprint,first}}
 function review(){run(async()=>{const p=await api(null,token,{action:'roleAccessPreview',...body()});if(active.current){setPlan(p);setProof(null);setFirst('');setFinal('');}})}
 function verify(e){e.preventDefault();const entered=password;setPassword('');run(async()=>{const auth=await authRequest('signInWithPassword',{email:user.email,password:entered,returnSecureToken:true});const c=await api(null,token,{action:'roleAccessChallenge',...reviewed(),reauthToken:auth.idToken});if(active.current){setProof(c);setFinal('');}})}
 function apply(e){e.preventDefault();run(async()=>{const d=await api(null,token,{action:'roleAccessApply',...reviewed(),final,challengeId:proof.challengeId});if(active.current){setData(d);select(d,role);setMessage('Role access updated successfully. Existing accounts receive these permissions on their next request.');onApplied?.();}})}
 if(!sa)return <p role="alert">Only Super Admin can manage access.</p>;
 if(!data)return <p role={message?'alert':'status'}>{message||'Loading role access…'}</p>;
 const changed=data.editable.some(k=>flags[k]!==data.roles[role][k]);
 return <section className="nss-editor"><h2>Manage access</h2><p>Changes apply to all current and future accounts holding the selected role in this workspace only ({user.uat?'UAT':'Production'}). Role assignments and fixed leadership powers are not changed.</p>
 <label className="nss-field"><span>Role</span><select value={role} disabled={busy} onChange={e=>select(data,e.target.value)}>{Object.keys(data.roles).map(r=><option key={r} value={r}>{title(r)}</option>)}</select></label>
 <p><strong>Access matrix</strong> — the selected role alone; other assigned roles or active delegation may add permissions. Read describes workspace access, not public pages. Write and approval describe record-level actions, not temporary uploads. Only the Access checkbox is editable. Status reflects your draft until saved.</p>
 <div role="region" aria-label="Role access matrix" tabIndex={0} style={{overflowX:'auto',margin:'1rem 0'}}><table style={{width:'100%',minWidth:'620px',borderCollapse:'collapse',fontSize:'.92rem'}}><thead><tr>{['Module / capability','Access','Read','Write','Approval required'].map(h=><th key={h} scope="col" style={{textAlign:'left',padding:'.7rem .5rem',borderBottom:'2px solid #d6dce4'}}>{h}</th>)}</tr></thead><tbody>{Object.keys(flags).map(k=>{const locked=role==='super_admin'||!data.editable.includes(k),summary=accessSummary(k,flags,role),cell={padding:'.7rem .5rem',borderBottom:'1px solid #d6dce4',verticalAlign:'top'};return <tr key={k}><th scope="row" style={{...cell,textAlign:'left',minWidth:'190px',fontWeight:600}}><label htmlFor={'access-'+k}>{labels[k]||title(k)}{locked?' (protected)':''}</label>{summary.note&&<div style={{fontSize:'.8rem',fontWeight:400,marginTop:'.25rem'}}>{summary.note}</div>}</th><td style={cell}><input id={'access-'+k} type="checkbox" checked={flags[k]===true} disabled={locked||busy||!!plan} onChange={e=>{const checked=e.target.checked;setFlags(f=>({...f,[k]:checked}));}}/></td><td style={cell}>{summary.read}</td><td style={cell}>{summary.write}</td><td style={cell}>{summary.approval}</td></tr>})}</tbody></table></div>
 <p>Direct = no additional publishing approval; Required = approval request; Mixed = depends on operation; Stage rules = protected approval workflow. A dash means not applicable.</p>
 <p>Policy revision: {data.version==='default'?'Original defaults':data.version}</p><p>Fixed: role assignments, password resets, approval decision and publishing rules, audit deletion, environment reset/sync, and direct gallery deletion. Dashboard, own approvals, strength and manual remain available under existing rules.</p>
 {flags.financeWrite&&!flags.financeRead&&<p role="alert">Finance write requires finance read.</p>}
 {!plan&&<button className="nss-button" disabled={busy||!changed||(flags.financeWrite&&!flags.financeRead)} onClick={review}>Review changes</button>}
 {plan&&<div className="nss-editor"><h3>Before and after</h3><ul>{plan.changes.map(c=><li key={c.permission}>{labels[c.permission]}: {c.before?'Allowed':'Denied'} → {c.after?'Allowed':'Denied'}</li>)}</ul><button className="nss-button secondary" disabled={busy} onClick={()=>{setPlan(null);setProof(null);setFirst('');setFinal('');setPassword('')}}>Back to editing</button>
 {!proof?<form onSubmit={verify}><h3>Confirmation 1: review and verify identity</h3><label className="nss-field"><span>Type {FIRST}</span><input value={first} autoComplete="off" onChange={e=>setFirst(e.target.value)}/></label><label className="nss-field"><span>Your current Super Admin password</span><input type="password" value={password} autoComplete="current-password" onChange={e=>setPassword(e.target.value)}/></label><button className="nss-button" disabled={busy||first!==FIRST||!password}>Verify password</button></form>:<form onSubmit={apply}><h3>Confirmation 2: apply to this workspace</h3><p>This changes access immediately for every account holding {title(role)}. Confirmation expires shortly.</p><label className="nss-field"><span>Type {FINAL}</span><input value={final} onChange={e=>setFinal(e.target.value)} autoComplete="off"/></label><button className="nss-button" disabled={busy||final!==FINAL}>Apply role access</button></form>}</div>}
 {message&&<p role="status">{message}</p>}</section>;
}
