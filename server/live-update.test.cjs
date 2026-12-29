'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=path.join(__dirname,'../src');
test('cached reads deduplicate, mutation invalidates, stale inflight cannot refill cache and logout clears sensitive data',async()=>{
 const prevFetch=global.fetch,prevStorage=global.localStorage,prevWindow=global.window,storage=new Map(),events=new Map();
 global.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
 global.window={addEventListener:(n,fn)=>events.set(n,fn)};
 let requests=0,deferred,hold=false;
 global.fetch=async(url,opts)=>{requests++;if(opts.method==='POST')return {ok:true,json:async()=>({data:{success:true}})};if(hold){hold=false;return new Promise(resolve=>{deferred=resolve})}return {ok:true,json:async()=>({data:[{name:'Synthetic '+requests}]})}};
 try{const code=fs.readFileSync(path.join(source,'nssClient.js'),'utf8'),m=await import('data:text/javascript;base64,'+Buffer.from(code+'\n// live-cache-qa').toString('base64'));
 const q={collection:'volunteers'},token='synthetic-only';const [a,b]=await Promise.all([m.api(q,token),m.api(q,token)]);assert.equal(requests,1);assert.deepEqual(a,b);await m.api(q,token);assert.equal(requests,1);assert.deepEqual(m.peekApi(q,token),a);
 await m.api(null,token,{action:'save',collection:'volunteers'});assert.equal(m.peekApi(q,token),undefined);
 hold=true;const old=m.api(q,token);await m.api(null,token,{action:'reorder',collection:'volunteers'});const recent=await m.api(q,token);deferred({ok:true,json:async()=>({data:[{name:'stale'}]})});await old;assert.deepEqual(m.peekApi(q,token),recent);
 let notified=0;const stop=m.subscribePublic(()=>notified++);await m.api({public:'gallery'});events.get('storage')({key:'nss-public-refresh-until'});assert.equal(notified,1);assert.equal(m.peekApi({public:'gallery'}),undefined);stop();
 m.clearSessionCache(token);assert.equal(m.peekApi(q,token),undefined);
 }finally{global.fetch=prevFetch;if(prevStorage===undefined)delete global.localStorage;else global.localStorage=prevStorage;if(prevWindow===undefined)delete global.window;else global.window=prevWindow}
});
test('public and admin internal hyperlinks use SPA links, not document navigation',()=>{
 const paths=['NssPublic.js','NssAdmin.js','Conponent/Events.js','Conponent/PostBearer.js','NewCarousel.js','Conponent/Navbar.js','Conponent/Homecompo.js'];
 for(const f of paths){const s=fs.readFileSync(path.join(source,f),'utf8');assert.doesNotMatch(s,/<a\b[^>]*href=["']\//,f);assert.doesNotMatch(s,/location\.reload\s*\(/,f)}
 const routes=fs.readFileSync(path.join(source,'Routelinkas.js'),'utf8');assert.match(routes,/<Suspense fallback=\{<NssLoading label="Loading page/);assert.match(routes,/<Navbar\s*\/>/);
});
