import React from 'react';
import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import '@testing-library/jest-dom';
import ProductionSync,{canManageUat} from './NssProductionSync';
import NssStorageUsage from './NssStorageUsage';
import {api,authRequest} from './nssClient';
jest.mock('./nssClient',()=>({api:jest.fn(),authRequest:jest.fn()}));

const superAdmin={uat:true,roles:['super_admin'],baseRoles:['super_admin'],authType:'firebase',email:'super@example.test'};
const rows=[{collection:'gallery',add:1,update:2,remove:3,unchanged:4}];
const plan=operation=>({operation,source:operation==='sync'?'prod':null,destination:'uat',collections:rows,fingerprint:'exact-preview-fingerprint',confirmationPhrase:'CONFIRM '+operation.toUpperCase(),reauthAvailable:true,sharedCloudinary:true,physicalMediaDeletion:false});
const challenge={challengeId:'fixture-challenge',expiresIn:120};
const fresh={idToken:'synthetic-fresh-id-token'};
const previewBtn=op=>screen.getByRole('button',{name:op==='clear'?'Clear UAT data — preview':'Sync from production — preview'});
const verifyBtn=()=>screen.getByRole('button',{name:'Verify password'});
const applyBtn=op=>screen.getByRole('button',{name:op==='clear'?'Clear UAT':'Sync production to UAT',exact:true});
const confirmationInput=op=>screen.getByLabelText('Type CONFIRM '+op.toUpperCase()+' to confirm');
const passwordInput=()=>screen.getByLabelText('Current Super Admin password');
async function verify(op){
 fireEvent.click(previewBtn(op));
 await waitFor(()=>expect(verifyBtn()).toBeDisabled());
 fireEvent.change(confirmationInput(op),{target:{value:'WRONG'}});
 expect(verifyBtn()).toBeDisabled();expect(passwordInput()).toBeDisabled();
 fireEvent.change(confirmationInput(op),{target:{value:'CONFIRM '+op.toUpperCase()}});
 expect(verifyBtn()).toBeDisabled();
 fireEvent.change(passwordInput(),{target:{value:'synthetic-test-password'}});
 fireEvent.click(verifyBtn());
 await waitFor(()=>expect(applyBtn(op)).toBeEnabled());
 expect(screen.queryByLabelText('Current Super Admin password')).not.toBeInTheDocument();
}
beforeEach(()=>{api.mockReset();authRequest.mockReset();});
afterEach(cleanup);
test('maintenance visibility rejects production and non-original Super Admin roles',()=>{
 for(const user of [{uat:false,roles:['super_admin']},{uat:true,roles:['president']},{uat:true,roles:['technical_head']},{uat:true,roles:['super_admin'],baseRoles:['vice_president']},{uat:true,roles:'super_admin'},null]){
  expect(canManageUat(user)).toBeFalsy();
  const {unmount}=render(<ProductionSync token="fixture" user={user}/>);
  expect(screen.queryByRole('heading',{name:'UAT data maintenance'})).not.toBeInTheDocument();unmount();
 }
 expect(canManageUat(superAdmin)).toBe(true);
 expect(api).not.toHaveBeenCalled();
});
test('Storage usage mounts maintenance only for a UAT Super Admin',async()=>{
 api.mockResolvedValue(null);
 const {rerender}=render(<NssStorageUsage token="fixture" user={{uat:false,roles:['super_admin']}}/>);
 expect(screen.queryByRole('heading',{name:'UAT data maintenance'})).not.toBeInTheDocument();
 rerender(<NssStorageUsage token="fixture" user={superAdmin}/>);
 expect(screen.getByRole('heading',{name:'UAT data maintenance'})).toBeInTheDocument();
 expect(screen.getByText('Shared Cloudinary account:')).toBeInTheDocument();
 await waitFor(()=>expect(api).toHaveBeenCalledWith(null,'fixture',{action:'storageUsage'}));
});
for(const op of ['clear','sync']){
 test(op+' requires review, confirmation, fresh Firebase password reauthentication and explicit separate apply',async()=>{
  const completed=jest.fn(),p=plan(op);
  authRequest.mockResolvedValueOnce(fresh);
  api.mockResolvedValueOnce(p).mockResolvedValueOnce(challenge).mockResolvedValueOnce({...p,completed:true,physicalMediaDeleted:0});
  render(<ProductionSync token="fixture" user={superAdmin} onCompleted={completed}/>);
  await verify(op);
  expect(authRequest).toHaveBeenCalledWith('signInWithPassword',{email:superAdmin.email,password:'synthetic-test-password',returnSecureToken:true});
  expect(api).toHaveBeenCalledTimes(2);
  fireEvent.click(applyBtn(op));
  await waitFor(()=>expect(completed).toHaveBeenCalledTimes(1));
  expect(api.mock.calls.map(c=>c[2])).toEqual([
   {action:'uatMaintenancePreview',operation:op},
   {action:'uatMaintenanceChallenge',operation:op,fingerprint:p.fingerprint,confirmation:p.confirmationPhrase,reauthToken:fresh.idToken},
   {action:'uatMaintenanceApply',operation:op,fingerprint:p.fingerprint,confirmation:p.confirmationPhrase,challengeId:challenge.challengeId}
  ]);
  expect(JSON.stringify(api.mock.calls)).not.toContain('synthetic-test-password');
  expect(screen.getByRole('status')).toHaveTextContent('completed');
 });
}
test('unavailable atomic gateway fails closed; no password or apply controls',async()=>{
 api.mockResolvedValueOnce({...plan('clear'),reauthAvailable:false});
 render(<ProductionSync token="fixture" user={superAdmin}/>);
 fireEvent.click(previewBtn('clear'));
 expect(await screen.findByText(/Secure maintenance is unavailable/)).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Verify password'})).not.toBeInTheDocument();
 expect(api).toHaveBeenCalledTimes(1);expect(authRequest).not.toHaveBeenCalled();
});
test('missing verified email session has no reauth or apply controls',async()=>{
 api.mockResolvedValueOnce(plan('clear'));
 render(<ProductionSync token="fixture" user={{...superAdmin,email:''}}/>);
 fireEvent.click(previewBtn('clear'));
 expect(await screen.findByText(/Secure maintenance is unavailable/)).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Verify password'})).not.toBeInTheDocument();
 expect(authRequest).not.toHaveBeenCalled();
});
test('wrong destination is rejected before any sensitive action',async()=>{
 api.mockResolvedValueOnce({...plan('clear'),destination:'prod'});
 render(<ProductionSync token="fixture" user={superAdmin}/>);
 fireEvent.click(previewBtn('clear'));
 expect(await screen.findByRole('alert')).toHaveTextContent('verified UAT-only preview');
 expect(api).toHaveBeenCalledTimes(1);
});
test('no-op preview cannot request reauth or a write',async()=>{
 api.mockResolvedValueOnce({...plan('clear'),collections:[{collection:'gallery',add:0,update:0,remove:0,unchanged:0}]});
 render(<ProductionSync token="fixture" user={superAdmin}/>);
 fireEvent.click(previewBtn('clear'));
 expect(await screen.findByText('No UAT changes needed.')).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Verify password'})).not.toBeInTheDocument();
 expect(api).toHaveBeenCalledTimes(1);
});
test('failed password is cleared, no challenge or write is sent',async()=>{
 api.mockResolvedValueOnce(plan('clear'));authRequest.mockRejectedValueOnce(Error('Incorrect email or password'));
 render(<ProductionSync token="fixture" user={superAdmin}/>);
 fireEvent.click(previewBtn('clear'));await waitFor(()=>expect(verifyBtn()).toBeDisabled());
 fireEvent.change(confirmationInput('clear'),{target:{value:'CONFIRM CLEAR'}});
 fireEvent.change(passwordInput(),{target:{value:'synthetic-test-password'}});fireEvent.click(verifyBtn());
 expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password');
 expect(passwordInput()).toHaveValue('');expect(api).toHaveBeenCalledTimes(1);
});
test('cancel discards in-memory authorization without apply',async()=>{
 authRequest.mockResolvedValueOnce(fresh);api.mockResolvedValueOnce(plan('sync')).mockResolvedValueOnce(challenge);
 render(<ProductionSync token="fixture" user={superAdmin}/>);
 await verify('sync');
 fireEvent.click(screen.getByRole('button',{name:'Cancel preview'}));
 expect(screen.queryByRole('button',{name:'Sync production to UAT',exact:true})).not.toBeInTheDocument();
 expect(api).toHaveBeenCalledTimes(2);
});
test('server denial never claims success',async()=>{
 authRequest.mockResolvedValueOnce(fresh);api.mockResolvedValueOnce(plan('clear')).mockResolvedValueOnce(challenge).mockRejectedValueOnce(Error('Authorization expired'));
 const done=jest.fn();render(<ProductionSync token="fixture" user={superAdmin} onCompleted={done}/>);
 await verify('clear');fireEvent.click(applyBtn('clear'));
 expect(await screen.findByRole('alert')).toHaveTextContent('Authorization expired');
 expect(done).not.toHaveBeenCalled();
});
test('mismatched completion counts never claims success',async()=>{
 const p=plan('clear'),done=jest.fn();
 authRequest.mockResolvedValueOnce(fresh);api.mockResolvedValueOnce(p).mockResolvedValueOnce(challenge).mockResolvedValueOnce({...p,completed:true,physicalMediaDeleted:0,collections:[{...rows[0],remove:4}]});
 render(<ProductionSync token="fixture" user={superAdmin} onCompleted={done}/>);
 await verify('clear');fireEvent.click(applyBtn('clear'));
 expect(await screen.findByRole('alert')).toHaveTextContent('did not confirm successful maintenance');
 expect(done).not.toHaveBeenCalled();
});


const summary=usage=>({backend:'MySQL',checkedAt:'2026-12-31T03:00:00Z',productionInitialized:true,prod:{firebase:{bytes:0,documents:0,complete:true,unavailable:[],breakdown:[]},cloudinary:{knownOriginalBytes:0,trackedAssets:0,complete:true,unknownSizeAssets:0}},accountUsage:usage});
test('unavailable quota is explicit and never renders a misleading zero-percent bar',async()=>{
 api.mockResolvedValue(summary({scope:'product_environment',plan:'Free',credits:20,quota:null,percent:null,estimated:false,storage:null,bandwidth:null,transformations:null}));
 render(<NssStorageUsage token="fixture" user={{uat:false,roles:['technical_head']}}/>);
 expect(await screen.findByRole('heading',{name:'Cloudinary product environment usage'})).toBeInTheDocument();
 expect(screen.getByText(/Verified credit percentage unavailable/)).toBeInTheDocument();expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();expect(screen.getByText(/unavailable quota measurements retry after 30 seconds/)).toBeInTheDocument();
});
test('verified 75 percent warns and refresh displays the newly measured summary',async()=>{
 const first=summary({scope:'product_environment',plan:'Free',credits:18.75,quota:25,percent:75,estimated:false,storage:0,bandwidth:0,transformations:0});
 api.mockResolvedValueOnce(first).mockResolvedValueOnce({...first,checkedAt:'2026-12-31T03:05:00Z',accountUsage:{...first.accountUsage,credits:10,percent:40}});
 render(<NssStorageUsage token="fixture" user={{uat:false,roles:['technical_head']}}/>);
 expect(await screen.findByText(/75.0%.*Needs attention/)).toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Refresh summary'}));
 expect(await screen.findByText(/40.0%/)).toBeInTheDocument();expect(screen.queryByText(/Needs attention/)).not.toBeInTheDocument();expect(api).toHaveBeenCalledTimes(2);
});
