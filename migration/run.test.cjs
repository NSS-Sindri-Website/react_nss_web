'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const {gitBlobHash,validateAsset}=require('./run.cjs');
test('Git blob bytes are verified before migration',()=>{const b=Buffer.from('hello\n');assert.equal(gitBlobHash(b),'ce013625030ba8dba906f756967f9e9ca394464a');assert.equal(validateAsset(b,{bytes:6,sha:gitBlobHash(b)}),b);assert.throws(()=>validateAsset(Buffer.from('wrong'),{bytes:6,sha:gitBlobHash(b)}));});

test('private member migration rejects a modified or unverified manifest',()=>{assert.throws(()=>require('./run.cjs').parsePrivateManifest(JSON.stringify({members:[],postBearers:[],legacyRegister:[]})),/does not match/);});
