import React from 'react';
import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import '@testing-library/jest-dom';
import ManageAccess,{accessSummary} from './NssManageAccess';
import {api,authRequest} from './nssClient';
jest.mock('./nssClient',()=>({api:jest.fn(),authRequest:jest.fn()}));
const admin={roles:['super_admin'],email:'fixture@example.invalid',uat:true};
const view={version:'default',roles:{super_admin:{content:true,approval:true},technical_head:{content:true,approval:false}},editable:['content'],protected:['approval']};
beforeEach(()=>{api.mockReset();authRequest.mockReset();});afterEach(cleanup);
test('non-Super Admin cannot access UI or invoke API',()=>{render(<ManageAccess token="fixture" user={{roles:['president']}}/>);expect(screen.getByRole('alert')).toHaveTextContent('Only Super Admin');expect(api).not.toHaveBeenCalled();});
test('checked current access, immutable role gates, before/after, password only provider and double explicit confirm',async()=>{
 const updated={...view,version:'next',roles:{...view.roles,technical_head:{content:false,approval:false}}};
 api.mockImplementation((q,t,b)=>Promise.resolve(({roleAccessRead:view,roleAccessPreview:{fingerprint:'fixture-digest',changes:[{permission:'content',before:true,after:false}]},roleAccessChallenge:{challengeId:'fixture-challenge'},roleAccessApply:updated})[b.action]));
 authRequest.mockResolvedValue({idToken:'fresh-fixture-token'});const onApplied=jest.fn();render(<ManageAccess token="fixture" user={admin} onApplied={onApplied}/>);
 const content=await screen.findByLabelText('Events, gallery, documents and notices');expect(content).toBeChecked();expect(screen.getByLabelText(/Approve or publish/)).toBeDisabled();
 fireEvent.change(screen.getByLabelText('Role'),{target:{value:'super_admin'}});expect(screen.getByLabelText(/Events, gallery/)).toBeDisabled();fireEvent.change(screen.getByLabelText('Role'),{target:{value:'technical_head'}});
 fireEvent.click(screen.getByLabelText('Events, gallery, documents and notices'));fireEvent.click(screen.getByRole('button',{name:'Review changes'}));
 expect(await screen.findByText(/Allowed → Denied/)).toBeInTheDocument();const verify=screen.getByRole('button',{name:'Verify password'});expect(verify).toBeDisabled();
 fireEvent.change(screen.getByLabelText('Type REVIEW ROLE ACCESS'),{target:{value:'REVIEW ROLE ACCESS'}});fireEvent.change(screen.getByLabelText('Your current Super Admin password'),{target:{value:'test-only-password'}});
 fireEvent.click(verify);const apply=await screen.findByRole('button',{name:'Apply role access'});expect(apply).toBeDisabled();expect(authRequest).toHaveBeenCalledWith('signInWithPassword',{email:admin.email,password:'test-only-password',returnSecureToken:true});expect(JSON.stringify(api.mock.calls)).not.toContain('test-only-password');fireEvent.change(screen.getByLabelText('Type APPLY ROLE ACCESS'),{target:{value:'APPLY ROLE ACCESS'}});fireEvent.click(apply);await waitFor(()=>expect(onApplied).toHaveBeenCalledTimes(1));expect(screen.getByLabelText('Events, gallery, documents and notices')).not.toBeChecked();expect(api.mock.calls.at(-1)[2]).toMatchObject({action:'roleAccessApply',first:'REVIEW ROLE ACCESS',final:'APPLY ROLE ACCESS',challengeId:'fixture-challenge',fingerprint:'fixture-digest'});
});
test('sensitive module reads and private contacts are editable while approval authority is protected',async()=>{
 api.mockResolvedValue({...view,editable:['auditRead','officeRead','storageRead','approvalReadAll','contacts'],roles:{technical_head:{auditRead:false,officeRead:true,storageRead:true,approvalReadAll:false,contacts:true,approval:false}}});render(<ManageAccess token="fixture" user={admin}/>);expect(await screen.findByLabelText(/Audit trail.*sensitive/)).not.toBeDisabled();expect(screen.getByLabelText(/Office account directory/)).toBeChecked();expect(screen.getByLabelText(/Storage diagnostics/)).toBeChecked();expect(screen.getByLabelText(/All approval records/)).not.toBeDisabled();expect(screen.getByLabelText(/Contacts.*private/)).toBeChecked();expect(screen.getByLabelText(/Approve or publish/)).toBeDisabled();expect(screen.getByText('Policy revision: Original defaults')).toBeInTheDocument();
});

test('matrix reflects draft role, flags and fixed approval routing without extra API writes',async()=>{
 const roles={technical_head:{content:true,approval:false,financeRead:true,financeWrite:true,contacts:true,officeRead:true,approvalReadAll:false},content_manager:{content:true,approval:false,financeRead:false,financeWrite:false,contacts:true,officeRead:false,approvalReadAll:false},super_admin:{content:true,approval:true,financeRead:true,financeWrite:true,contacts:true,officeRead:true,approvalReadAll:true}};
 api.mockResolvedValue({...view,roles,editable:['content','financeRead','financeWrite','contacts','officeRead','approvalReadAll']});render(<ManageAccess token="fixture" user={admin}/>);
 const table=await screen.findByRole('table');expect(table).toHaveTextContent('Approval required');
 const row=screen.getByRole('row',{name:/Events, gallery/});expect(row).toHaveTextContent('Required');
 fireEvent.click(screen.getByLabelText('Events, gallery, documents and notices'));expect(row).toHaveTextContent('Events only');
 expect(api).toHaveBeenCalledTimes(1);
 fireEvent.change(screen.getByLabelText('Role'),{target:{value:'content_manager'}});expect(screen.getByRole('row',{name:/Events, gallery/})).toHaveTextContent('Mixed');
 fireEvent.change(screen.getByLabelText('Role'),{target:{value:'super_admin'}});expect(screen.getByRole('row',{name:/Events, gallery/})).toHaveTextContent('Direct');expect(screen.getByLabelText(/Events, gallery/)).toBeDisabled();
});
test('truthful edge states distinguish read-only, own approvals and approval-dependent actions',()=>{
 const flags={content:true,volunteers:true,financeRead:true,financeWrite:true,approval:false,contacts:true,hero:true,banners:true,exportRequest:true,certificates:true,officeRead:true,auditRead:false,storageRead:true};
 expect(accessSummary('contacts',flags,'technical_head')).toMatchObject({read:'Yes',write:'Yes',approval:'Mixed'});
 expect(accessSummary('hero',flags,'technical_head').approval).toBe('Required');
 expect(accessSummary('officeRead',flags,'technical_head').write).toBe('No');
 expect(accessSummary('approvalReadAll',flags,'technical_head').read).toBe('Own only');
 expect(accessSummary('auditRead',flags,'technical_head').read).toBe('No');
 expect(accessSummary('financeWrite',{...flags,approval:true},'president').approval).toBe('Mixed');
 expect(accessSummary('certificates',{...flags,approval:true},'president').approval).toBe('Required');
 expect(accessSummary('content',{...flags,content:false},'technical_head').read).toBe('Events only');
 expect(accessSummary('auditRead',{auditRead:true},'super_admin').write).toBe('Delete only');
});