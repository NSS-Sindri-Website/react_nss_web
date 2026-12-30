# Role access management

The new Manage access page is visible to Super Admin only. It reads effective values from the authenticated API and prechecks the current role settings. The policy is separate per UAT and production in the existing document store as `system/roleAccessPolicyV1`; no schema or gateway change is expected. Missing policy means the exact original grants. Invalid stored policy blocks private non-Super-Admin requests rather than silently restoring grants. Super Admin retains full immutable access.

## Workflow

1. Sign in to the correct workspace with the original verified Firebase Super Admin account.
2. Open Manage access and choose a role.
3. Check/uncheck configurable module permissions (Finance write requires Finance read).
4. Review changed permissions and their before/after values; type REVIEW ROLE ACCESS.
5. Enter the current account password. The browser sends it only to the existing Firebase sign-in provider; the NSS API receives only a short-lived verified ID token.
6. Type APPLY ROLE ACCESS and apply. A single atomic compare-and-set updates the exact policy revision and consumes the one-time, two-minute challenge. A role access audit record is created in the same transaction.
7. Review the resulting checkboxes. Existing accounts are evaluated against current access on each private API request, including requester permission revalidation before final approval of workspace changes, bills, budgets, certificates, exports and term-close requests. Client UI refreshes permissions on focus/30 seconds; stale grants cannot authorize server calls.

## Fixed behavior

Super Admin, approval authority, user administration, password recovery, audit deletion, role creation/transfer, leadership delegation, direct publishing rules, and UAT data sync/reset are protected. Dashboard, own approvals, strength and manual retain the original active-account access. Contacts, approval-wide visibility, audit reads, office directory, and storage diagnostics are configurable sensitive reads; expanding approval visibility does not itself expand which bills someone may pay. Public content remains public. Granting a module does not change the role's publishing/approval pathway. Modules share existing permission keys; e.g. Events, Gallery, Documents and Upcoming events use content, and Volunteers, Attendance and Volunteer Service Report use volunteers. An account with more than one legitimate role receives their union, including temporary President delegation until expiry.

## QA/release

Local synthetic tests use an in-memory CAS store and mocked Firebase sign-in. No real password, provider traffic, member record, or live writes are used. Deploy reviewed source to UAT first, validate baseline defaults, review UI without saving a real policy, verify exact scoped synthetic enable/disable on fixture roles or an isolated test namespace, then deploy production only if native transactional storage and runtime smoke tests pass. Do not copy policy or confirmation documents between namespaces as part of data sync. Existing production records and account roles are not migrated. Rollback source alone reverts the authorization behavior to original grants; if a policy has been edited subsequently, do not silently roll back source because that would restore defaults. Review the policy separately before any rollback.

## Permission matrix display

The Access column contains the unchanged configurable capability switches. Read and Write/Approval required columns are explanatory summaries for the selected role and current local draft. Read refers to workspace data, not public content. Direct means no additional publishing approval for that operation, Required means submit for approval, Mixed means some operations (such as mark-read or content-manager gallery edits) are direct and others require approval. Stage rules means the protected leadership decision flow still applies. An unchecked content capability may still allow a limited events list through finance/volunteer permissions; approval visibility defaults to own requests unless all-approval visibility is granted. Payment requires an already-approved bill and eligible payer; certificates/exports remain approval based even for leadership. Actual multi-role/delegation and per-record checks remain server authoritative. No new flags, grant semantics, or approval rules are introduced.
