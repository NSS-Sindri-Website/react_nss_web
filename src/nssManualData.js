/* Human-readable office guide. Keep permission keys aligned with nss-domain.cjs. */
export const roleGuides={
 president:{name:'President',id:'nss-president',portal:'admin',summary:'Lead the office, oversee operations and finances, manage credentials, and review first-stage approvals.',steps:['Open Dashboard and Our Strength to review the current term and volunteer count.','Use the relevant component to edit content, members, attendance, income and categories. These direct edits do not enter the dual approval queue.','Open Approvals, inspect proposed changes and receipts, then approve eligible requests or request changes with a reason. Super Admin completes the second stage.','Review budgets, certificates, member export requests and financial reports. A bill is not paid merely because it is approved.','Use Users & access for office account creation and password rotation. Keep the permanent user ID; share new passwords privately. The President cannot transfer their own account to another holder.','Use Audit trail for actor/date review. Only Super Admin can delete audit records.']},
 vice_president:{name:'Vice President',id:'nss-vice-president',portal:'user',summary:'Coordinate all operational sections and prepare changes for leadership approval.',steps:['Review Dashboard, Our Strength, Office accounts and Audit trail.','Maintain gallery, events, notices, documents, volunteers, attendance and event popups. Save submits a proposed change.','Prepare income, categories, budgets, bills, certificate and member export requests; follow the approval status.','Review financial and volunteer service reports. Record actual payment only when the bill has both approvals.','The Vice President cannot decide approval stages, manage credentials, change leadership service-hour settings or delete audit history.']},
 secretary:{name:'Secretary',id:'nss-secretary',portal:'user',summary:'Maintain official content and prepare certificate requests; review financial information.',steps:['Update Gallery, Events, Notices and Documents; check titles, dates, captions and public visibility.','Save each proposed edit and monitor Approvals before expecting it to go live.','In Certificates, choose a volunteer, enter a unique sequence and a valid Google Drive file link; submit for both approvals.','Read Funds and Reports for coordination. Financial write and payment actions are not available.']},
 treasurer:{name:'Treasurer',id:'nss-treasurer',portal:'user',summary:'Maintain accurate income, budgets, receipts, expense payments and financial reports.',steps:['In Funds, record income with date, source, payer, amount and payment mode; transaction ID and payment snapshot are optional.','Add consistent budget categories and prepare itemized event budgets.','Submit an expense bill with date, event or general expense, category, description, amount and at least one receipt.','Wait for President and Super Admin approval. After actual payment, choose Record paid, enter its date, mode and optional reference; post once only.','In Reports, select April–March term or a custom range; reconcile balances, categories, event budgets, paid expenditure and outstanding bills. Export PDF or CSV when appropriate.']},
 content_manager:{name:'Content Manager',id:'nss-content-manager',portal:'user',summary:'Maintain public gallery, events, notices and documents.',steps:['Create or edit a gallery image, caption and publication state. Use drag handles or arrows to propose a display order.','Create an event with title, dates and description; upload an image and adjust fit or focal position.','Maintain notices and public document listings. Never upload private receipts or member records as public content.','Save and inspect Approvals. Publish or archive changes only through the authorized approval process.']},
 alumni_incharge:{name:'Alumni Incharge',id:'nss-alumni-incharge',portal:'user',summary:'Maintain volunteer and alumni records, attendance, service reports and authorized exports.',steps:['Open Volunteers; filter by batch and use the edit icon or expand a mobile record. Record name, batch, roll number, branch, role, membership dates and authorized private contact details.','If authorized, add LinkedIn and career/study details. Use the photo editor to fit, crop, position and preview the original image before saving.','Default membership runs from 1 June of batch + 1 through 30 June of batch + 4. Alumni classification begins on 1 July of the graduation year.','Open Attendance, select event and batch, select eligible volunteers, mark presence or absence and submit. Review the event attendance breakdown.','Open Volunteer Service Report, select a member and review regular/event service hours and leadership reviews. Default regular service is 3 hours per completed week; eligible attended event days add 12 hours each.','Request member export with a reason. Once both leaders approve, the requester can download an approved CSV for 24 hours. Handle it privately.']},
 auditor:{name:'Auditor',id:'nss-auditor',portal:'user',summary:'Review posted financial records and supporting approval evidence without editing finance.',steps:['Review Funds and the posted ledger. Inspect relevant bills, receipts and approval history in Approvals.','Select the term or date range in Reports; compare income, expenses, category totals, budgets, pending bills and balances.','Export permitted financial reports for reconciliation. Raise discrepancies with the Treasurer and President.','This role cannot edit finance, decide approvals or access the administrative Audit trail.']},
 event_manager:{name:'Event Manager',id:'nss-event-manager',portal:'user',summary:'Prepare scheduled public homepage event announcements.',steps:['Open Event popups and select New event popup. Enter title, description, start/end time in IST and priority.','Choose animation and add an optional HTTPS link, button label and media. Supported banner media: JPG, PNG, GIF, WebP, MP4 and WebM (maximum 2.6 MB per file). Optional public attachment supports PDF, image and video.','Preview, set Published if ready, then save. Wait for both approvals before expecting the popup to appear.','Verify the approved popup on the public homepage within its schedule; visitors see each active version once. Archive old announcements through the same workflow.']}
};
export const components=[
 ['Dashboard',null,'Workspace overview and shortcuts.','read'],
 ['Our Strength',null,'Total, current, completed and future members, grouped by batch.','read'],
 ['Gallery','content','Create, edit, publish, archive and reorder public images.','change'],
 ['Events','content','Maintain event dates, descriptions, photos and display order.','change'],
 ['Notices','content','Maintain public announcements.','change'],
 ['Documents','content','Maintain approved public document listings.','change'],
 ['Volunteers','volunteers','Member register, phone number (private), batch, photo, LinkedIn and career details.','change'],
 ['Attendance','volunteers','Select an event and batch, mark eligible volunteers and review attendance.','change'],
 ['Volunteer Service Report','volunteers','Review membership duration, attended events, hours and leadership reviews.','service'],
 ['Funds','financeRead','Posted income, expense ledger, budgets, bills and category management.','finance'],
 ['Reports','financeRead','Automatic financial reports by April–March term or date range; PDF and CSV.','read'],
 ['Certificates','certificates','Request unique certificate ID and Drive link verification.','dual'],
 ['Event popups','banners','Schedule public homepage banners and media.','change'],
 ['Approvals',null,'Track own requests and permitted finance records; eligible leaders decide.','review'],
 ['Users & access','passwordReset','Create/rotate permanent role credentials; create limited temporary accounts.','direct'],
 ['Password reset','passwordReset','Send a secure reset email for verified email accounts.','direct'],
 ['Office accounts','officeRead','Read office account holders, roles, term and status.','read'],
 ['Audit trail','officeRead','Review activity by actor/date; use available pagination.','audit']
];
export function approvalLabel(mode,leader,financeWrite){
 if(mode==='change')return leader?'Direct save':'Requires dual approval';
 if(mode==='dual')return 'Requires dual approval';
 if(mode==='finance')return financeWrite?'Mixed: income/categories, budgets/bills, payment':'Read only';
 if(mode==='review')return leader?'First-stage decisions (President)':'Track requests';
 if(mode==='service')return leader?'Read / direct leadership review':'Read only';
 if(mode==='audit')return 'Read only (President / VP)';
 if(mode==='direct')return 'Direct authorized action';
 return 'Read only';
}
export const approvalStages=[
 ['1. Submit','Authorized user saves a proposed change or submits a budget, bill, certificate or export request.'],
 ['2. Pending President','President reviews details, supporting evidence and remarks. Approve or Request changes. Applicants cannot approve their own requests.'],
 ['3. Pending Super Admin','After President approval, a different Super Admin reviews and makes the final decision.'],
 ['4. Approved','Workspace edits are applied, budgets updated, certificates issued or approved export snapshot created. Bills become eligible for payment recording, not automatically paid.']
];
