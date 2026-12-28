'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {publicFields,emailKey,act,listPrivate}=require('./nss-api.cjs');
test('public projection never returns private register or budget data',()=>{const x=publicFields('volunteers',{id:'v',name:'A',published:true,batch:2023,rollNumber:'123',certificateUrl:'secret',certificateId:'private'});assert.equal(x.name,'A');assert.ok(!('rollNumber'in x));assert.ok(!('certificateUrl'in x));const e=publicFields('events',{id:'e',title:'camp',published:true,approvedBudgetItems:[{amountPaise:100}],secret:'secret'});assert.deepEqual(e,{id:'e',title:'camp'});});
test('email invitation IDs normalize case',()=>{assert.equal(emailKey('test@example.com'),emailKey('Test@example.com'));assert.throws(()=>emailKey('bad'));});
test('role access rejects before any database calls',async()=>{const a={active:true,uid:'x',roles:['content_manager']};await assert.rejects(act('income',{},a),/Access denied/);await assert.rejects(listPrivate('volunteers',a),/Access denied/);await assert.rejects(act('invite',{},a),/Access denied/);});
