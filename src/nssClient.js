const inflight=new Map(),cache=new Map(),publicListeners=new Set(),privateListeners=new Set();
const freshnessKey="nss-public-refresh-until",privateKey="nss-private-refresh";let generation=0;
const readKey=(query,token)=>JSON.stringify([query,token||'']);
const cacheable=(q,t)=>!!q&&!q.fresh&&((!!q.public&&q.public!=='banners')||!!(t&&q.collection));
const readOnlyActions=new Set(['roleAccessRead','roleAccessPreview','roleAccessChallenge','mysqlMigrationBegin','mysqlMigrationCopy','mysqlMigrationFinalize','storageUsage','delegationStatus','productionSyncPreview','uatMaintenancePreview','uatMaintenanceChallenge','report','auditPage','attendanceForEvent','volunteerServiceReport','exportDownload','attachment','runIsolatedQa','runMediaQa','migrationStatus']);
function needsFreshPublic(){try{return Number(localStorage.getItem(freshnessKey)||0)>Date.now()}catch{return false}}
function clearMatching(predicate){generation++;for(const [k,v] of cache)if(predicate(v))cache.delete(k)}
function invalidatePublic(){clearMatching(v=>v.public);try{localStorage.setItem(freshnessKey,String(Date.now()+120000))}catch{}publicListeners.forEach(fn=>fn());}
function invalidatePrivate(){clearMatching(v=>!v.public);try{localStorage.setItem(privateKey,String(Date.now()))}catch{}}
if(typeof window!=='undefined')window.addEventListener('storage',e=>{if(e.key===freshnessKey){clearMatching(v=>v.public);publicListeners.forEach(fn=>fn())}else if(e.key===privateKey){clearMatching(v=>!v.public);privateListeners.forEach(fn=>fn())}});
export function subscribePublic(fn){publicListeners.add(fn);return()=>publicListeners.delete(fn)}
export function subscribePrivate(fn){privateListeners.add(fn);return()=>privateListeners.delete(fn)}
export function clearSessionCache(token){clearMatching(v=>v.token===token)}
export function peekApi(query,token){return cache.get(readKey(query,token))?.data}
export function api(query,token,body){
 if(body)return request(query,token,body).then(data=>{if(token&&!readOnlyActions.has(body.action))invalidatePrivate();if(token&&["save","reorder","galleryDelete","galleryBulkDelete","heroDelete","bannerDelete","approvalDecide","approvalBulk","migrationStep","productionSyncApply","uatMaintenanceApply"].includes(body.action))invalidatePublic();return data});
 const key=readKey(query,token),saved=cache.get(key);if(cacheable(query,token)&&saved&&saved.expires>Date.now())return Promise.resolve(saved.data);
 const epoch=generation,flightKey=key+':'+epoch;if(inflight.has(flightKey))return inflight.get(flightKey);
 const actual=query?.public&&needsFreshPublic()?{...query,fresh:"1"}:query;
 const promise=request(actual,token,body).then(data=>{if(cacheable(query,token)&&epoch===generation){cache.set(key,{data,expires:Date.now()+(query.public?20000:10000),public:!!query.public,token});while(cache.size>40)cache.delete(cache.keys().next().value)}return data}).finally(()=>inflight.delete(flightKey));
 inflight.set(flightKey,promise);return promise;
}
async function request(query,token,body){
 const r=await fetch('/api/nss'+(query?'?'+new URLSearchParams(query):''),{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 let x;try{x=await r.json();}catch{throw new Error('NSS service is unavailable');}if(!r.ok)throw Object.assign(new Error(x.error||'Request failed'),{status:r.status});return x.data;
}
export async function authRequest(action,body){
 const cfg=await api({config:'1'});if(!cfg.apiKey)throw new Error('Authentication setup is pending');
 const r=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:'+action+'?key='+encodeURIComponent(cfg.apiKey),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const x=await r.json();if(!r.ok){const msg=x.error?.message||'Authentication failed';throw new Error(({INVALID_LOGIN_CREDENTIALS:'Incorrect email or password',EMAIL_EXISTS:'Account already exists. Sign in instead.',OPERATION_NOT_ALLOWED:'Email login is not configured',TOO_MANY_ATTEMPTS_TRY_LATER:'Try again later'})[msg]||'Authentication failed. Check your details.');}return x;
}
export const paise=v=>{const s=String(v).trim();if(!/^\d+(\.\d{1,2})?$/.test(s))throw new Error('Enter an INR amount with up to two decimal places');const [x,y='']=s.split('.');const n=Number(x)*100+Number(y.padEnd(2,'0'));if(!Number.isSafeInteger(n))throw new Error('Amount too large');return n;};
export const inr=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format((n||0)/100);
export const today=()=>{const d=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const parts=Object.fromEntries(d.map(x=>[x.type,x.value]));return parts.year+'-'+parts.month+'-'+parts.day;};
export function membershipDefaults(batch){const b=Number(batch);return Number.isInteger(b)&&b>=1900&&b<=2200?{joinedDate:(b+1)+'-06-01',leftDate:(b+4)+'-06-30'}:{joinedDate:'',leftDate:''};}
export function eligibleMember(member,date){const defaults=membershipDefaults(member.batch);return !!date&&!member.archived&&(member.joinedDate||defaults.joinedDate)<=date&&date<=(member.leftDate||defaults.leftDate);}
export function downloadCsv(rows,filename){if(!rows.length)throw new Error('No records to export');const columns=Object.keys(rows[0]);const cell=v=>'"'+String(v??'').replace(/^[=+\-@\t\r]/,"'$&").replace(/"/g,'""')+'"';const csv=[columns.map(cell).join(','),...rows.map(r=>columns.map(k=>cell(r[k])).join(','))].join('\r\n');const url=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export function imageUrl(url,width=640){return typeof url==='string'&&url.startsWith('https://res.cloudinary.com/')?url.replace('/image/upload/','/image/upload/f_auto,q_auto,c_limit,w_'+width+'/'):url;}

export function portraitStyle(r={}){const bound=(value,min,max,fallback)=>value===undefined||value===null||value===''||!Number.isFinite(Number(value))?fallback:Math.min(max,Math.max(min,Number(value)));const x=bound(r.photoX,0,100,50),y=bound(r.photoY,0,100,35),zoom=bound(r.photoZoom,1,2.5,1),position=x+'% '+y+'%';return {objectFit:r.photoFit==='contain'?'contain':'cover',objectPosition:position,transform:'scale('+zoom+')',transformOrigin:position};}
