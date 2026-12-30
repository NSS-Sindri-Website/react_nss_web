# NSS BIT Sindri — Developer handover, administration and release runbook

## 1. Scope and architecture

This repository is the public NSS BIT Sindri site and role-based office application. React 17 + React Router 6 + Create React App provide the SPA. Existing styles, public logos and legacy page assets remain in the repository. Vercel serves the SPA and the Node serverless `/api/nss` endpoint. Firebase Auth provides verified Super Admin email login; permanent office role authentication uses server-side salted scrypt password hashes and random hashed sessions. Firestore stores operational data. Cloudinary stores media and authenticated receipts. Google Drive certificate links remain external references. No secret is bundled into React.

```text
Browser (public site / authenticated office)
   | HTTPS JSON, Bearer token for private requests
   v
api/nss.js -> server/nss-api.cjs -> server/nss-domain.cjs
   |                  |                    authorization + validation
   |                  +-> role-auth.cjs (office sessions)
   |                  +-> contacts.cjs (private inbox + public submit)
   |                  +-> production-sync.cjs (UAT-only read source and mirror)
   |                  +-> storage-usage.cjs (aggregate read-only metrics)
   +-> firebase-rest.cjs -> Firebase project nss-bit-sindri, isolated namespaces
   +-> cloudinary.cjs   -> original media, signed private receipts
```

Environment separation: the same Firebase project is used, but data is isolated by Firestore document namespace. UAT is `nssWorkspaces/uat`; production is `nssWorkspaces/prod`. The server rejects a Vercel Production deployment pointing at UAT and rejects a Preview deployment configured with production namespace. An explicit, guarded read-only context supports production reads from UAT. Application isolation is not equivalent to IAM per-document policy; configure least-privilege service credentials and review data access policies. Future code pushes must NEVER reseed either namespace automatically.

## 2. Repo map

| Path | Purpose |
|---|---|
| `src/index.js`, `src/App.js`, `src/Routelinkas.js` | Entry point, router, code-split public pages and office portals |
| `src/Conponent/Homecompo.js`, Navbar, Footer | Homepage, existing brand and navigation; lazy director/prof-in-charge rendering |
| `src/NssPublic.js`, `src/NssTheme.css` | Dynamic gallery, public events/member cards, alumni badges, post-bearer carousel and web theme |
| `src/NssBanner.js`, `src/NssBannerAdmin.js` | Scheduled homepage popup, media/link/animation, password-reset panel |
| `src/ContactUs.js`, `src/ContactUs.css` | Public contact form; sends validated request to server; no direct database read |
| `src/NssAdmin.js`, `src/NssAdmin.css` | Office navigation, forms, tables/cards, content CRUD, membership, attendance, service report, funds, reports, approvals and account management |
| `src/NssContacts.js` | Private contact inbox with search/date/paging, edit/delete reasons and legacy import |
| `src/NssUserManual.js`, `src/nssManualData.js` | Highlighted English role guides, component shortcuts, approval rules and cross-role reference |
| `src/NssProductionSync.js` | UAT-only Super Admin preview/confirm/apply of production business data |
| `src/NssStorageUsage.js` | UAT-only aggregate Firebase and Cloudinary reference comparison |
| `src/NssAuditTrail.js` | Cursor-based audit history, actor and IST date filters, Super Admin-only deletion |
| `src/NssList.js`, `src/list-window.js` | Search, filters, client-side bounded pagination (20/50/100), print handling |
| `src/nssClient.js`, `src/NssLoading.js` | API client, auth calls, caching, invalidation, media URL transforms, visible loading state |
| `src/report-pdf.js` | Downloadable multi-page financial PDF, independent of browser printing |
| `api/nss.js` | HTTP method routing, request/response envelope, verified private actor, public config/content/contact submission |
| `server/nss-api.cjs` | Business service, server authorization, optimistic writes, approval application, reports |
| `server/nss-domain.cjs` | Shared role grants, INR paise rules, date/window validation, approval transitions, report/hour calculations |
| `server/role-auth.cjs` | Permanent role credentials, password rotation, sessions, temporary access |
| `server/firebase-rest.cjs` | Firestore REST adapter, scoped Google OAuth2 tokens, pagination, transaction-like commits, QA/read contexts |
| `server/cloudinary.cjs`, `server/banner.cjs` | Server-side uploads, signed private access and banner validation |
| `server/contacts.cjs` | Validation, rate limiting, legacy RTDB import, contact CRUD/approval proposals |
| `server/production-sync.cjs`, `server/seed-production.cjs` | One-time protected cutover utility and repeatable prod-to-UAT business mirror |
| `server/storage-usage.cjs` | Aggregate storage diagnostics; no raw record values returned |
| `server/integration-qa.cjs`, `server/*.test.cjs` | Isolated synthetic integration checks and Node regression tests |
| `migration/run.cjs`, `migration/*.json` | Pinned legacy migration, image Git blob integrity verification and manifests; private member input remains outside public repo |
| `.env.example`, `vercel.json`, `firebase.json`, `.firebaserc` | Environment names, SPA rewrites, noindex office routes, Firebase config |

Legacy public routes remain as fallback where appropriate. Old event/member data and images are not automatically deleted from GitHub. Missing original media/unknown dates are flagged; do not fabricate replacements.

## 3. Access and permissions

All sign-ins use a role ID created by leadership except the verified Super Admin email account. All roles use `/nss-login`: Admin tab for President and Super Admin, User tab for other roles. Legacy URLs redirect. No admin/verify link should appear in public navigation. Server permissions, not UI hiding, enforce access.

| Role | Read/write scope | Approval and restrictions |
|---|---|---|
| Super Admin | All authorized office components; storage and UAT sync | Final approval, audit deletion, credential management |
| President | All ordinary office operational components, account management, audit read | First-stage approval; routine edits direct; cannot delete audit history or see storage dashboard |
| Vice President | Broad content, members, attendance, finance, certificates, banners, office/audit read | Edits require the required approval; can propose contact deletion; no credential/approval decisions |
| Technical Head | Same broad operational scope and all approval records; storage diagnostics in UAT | All ordinary edits require the required approval; no credentials, approval decisions, audit/contact deletion or production sync |
| Secretary | Content, certificates, finance read | Proposed edits/requests require the required approval |
| Treasurer | Finance read/write, reports | Income/category changes need both; budget/bill approvals required before posting payment |
| Content Manager | Gallery, events, notices, documents | Proposals require the required approval |
| Alumni Incharge | Members, attendance, service reports, member export requests | Proposals and private CSV export require the required approval |
| Auditor | Finance ledger, reports and relevant approvals, plus common read modules | Read-only finance |
| Event Manager | Scheduled public homepage popups | Proposed edits require the required approval |

All active office roles have Dashboard, Our Strength, User Manual, Contacts and their scoped Approvals. Role-based user ID: `nss-president`, `nss-vice-president`, `nss-technical-head`, etc. President/Super Admin manage regular office credentials; only Super Admin manages Technical Head credentials and creates/transfers President. Technical Head and leadership roles cannot be temporary roles. Four temporary accounts maximum concurrently, each expires after four days. Session expiration is eight hours (or temporary expiry earlier); rotation/log out/new sign-in revoke previous session. Five failed attempts lock that account for 15 minutes. Password policy: 12–128 characters, letter, digit, symbol. Credential hashes and sessions are never synchronized between environments. Verified email reset is distinct from role password rotation.

## 4. Data collections

Within `nssWorkspaces/{namespace}`, business data is stored using stable document IDs:

| Collection | Important fields / behavior |
|---|---|
| gallery, events, volunteers, notices, documents, banners | Published/archive flags, order, data and optimistic update version. Gallery/events/volunteers reorder only changed positions. |
| volunteers | name, batch, branch, rollNumber, private phoneNumber, NSS role, membership status, joinedDate, leftDate, LinkedIn/career fields, portrait framing, private certificate reference |
| events | title, description, dates, status, image fit/focal position, approved itemized budget |
| assets | Cloudinary publicId, assetId, original bytes, format, access type and public URL where appropriate |
| budgetCategories | Canonical expense categories |
| ledger | Posted income and expenses; whole integer paise; payment record linked to approved bill |
| approvals | kind, applicant, status, details, revision, distinct approvers, remarks and history |
| attendance | Stable event/member record, present/absent; membership-date eligibility validated server-side |
| volunteerService | Weekly-hour override and leadership reviews |
| certificates, certificateReservations, certificateMemberReservations | Unique certificate and member reservations, issued certificate public-verification record |
| contacts | Private name, phone, email, message, received/updated dates, origin; delete creates PII-free tombstone and audit reason |
| legacyMemberReview | Historical duplicate/match review |

System-only or environment-specific: `users`, `roleCredentials`, `invitations`, `audit`, `exportSnapshots`, `passwordResetLocks`, `contactRate`, `system` bootstrap/progress/temporary slots. Only selected business system docs (`system/serviceHours`, `system/legacyMigration`) are copied. Production marker `system/productionReady` is created only after verified initial copy. Export snapshots are private and expire after 24h; copied approval history does not recreate an export snapshot. Pending workspace proposals contain optimistic source versions, so they may need new proposals after an environment mirror.

Public projections from the API exclude private member data, contacts, receipts, audit history, users, and credential information. Contact submissions are private and never publicly listed.

## 5. API reference

JSON success: `{"data": ...}`; failures: `{"error":"..."}` with HTTP status. Private requests use Authorization: Bearer. All mutations validate role and data server-side. Use the correct portal; no direct Firestore browser writes.

| Method | Parameters/action | Purpose |
|---|---|---|
| GET | public=home/events/gallery/volunteers/notices/banners; view=compact/leaders when supported | Filtered public content. Home is bundled; dynamic public migration marker required. |
| GET | verify=BIT/NSS/YYYY/NNN | Public approved certificate lookup |
| GET | config=1 | Public Firebase web configuration only (no service credentials) |
| GET | me=1&portal=admin/user; collection=... | Authenticated actor, permitted private collection |
| POST | roleLogin, roleLogout, roleCreate, roleRotate, tempCreate, passwordReset | Authentication and office-account administration |
| POST | save, reorder, income, attendanceBulk, categoryAdd | Direct leader actions or dual-approval workspace proposals |
| POST | approvalSubmit, approvalDecide, approvalBulk, resubmit, pay | Business request, sequential decisions, payment; rejected request resubmit API exists for supported kinds but not complete UI |
| POST | report, attendanceForEvent, volunteerServiceReport | Financial/attendance/service reports |
| POST | serviceHoursDefault, serviceHoursMember, serviceReview | Leader-only service settings and review |
| POST | upload, bannerUpload, attachment | Media upload and private receipt link; 2.6 MB browser request limit |
| POST | exportDownload | Authorized approved register snapshot; 24-hour expiry |
| POST | auditPage, auditDelete | Actor/date cursor query; only Super Admin delete; protected deletion receipt |
| POST | contactSubmit | Public write-only validated message; exact origin check if supplied, honeypot and 5/hour client-key rate cap |
| POST | contactEdit, contactDelete | Versioned contact correction/deletion with mandatory reason; non-leader requests wait for dual approval |
| POST | contactImport | Super Admin-only UAT legacy RTDB copy, stable IDs, 100 per batch; original source untouched |
| POST | productionSyncPreview, productionSyncApply | Super Admin only, UAT preview only; read verified prod, apply fingerprinted differences to UAT |
| POST | storageUsage | UAT-only aggregate diagnostics, Super Admin and Technical Head only |
| POST | runIsolatedQa, migrationStatus/Step/Load | Restricted UAT maintenance/QA |

GET collection permissions are checked in listPrivate. Large lists are bounded; audit uses server cursor, other currently supported screens use client-side filtering/pagination. Public cache has short CDN and client TTL; revisions and same-browser cross-tab messages invalidate caches. Contact inbox polls while visible at 30-second intervals. No actual browser reload is required to save/edit/reorder.

## 6. Business workflows and formulas

Normal office roles: submit -> pending President -> approved, or pending Super Admin when forwarded. Approvers must be distinct from each other and the applicant. Rejection requires comments. Authorized routine President/Super Admin edits act directly. Budgets, bills, certificates and private member exports require approval; the President may forward to Super Admin for additional review. Contact corrections by ordinary roles require approval; Vice President may additionally request deletion. President/Super Admin can directly correct/delete a contact with reason. No other role may delete contacts. Direct and approved contact actions retain reason in audit. The legacy source is not deleted by the contact inbox. Approved bills are posted once only after actual payment. Record payment mode/date/reference separately. Rejected request correction UI remains an open improvement; do not create duplicate certificates/bills.

Term: April 1 to March 31. INR amounts stored as whole paise. Opening balance includes posted historical transactions; closing = opening + receipts - paid expenses. Budget vs actual by event/category; outstanding approved/unpaid bills remain separate. Income transaction ID/snapshot optional; bill receipt required. Reports automatic; native PDF and CSV export.

Default membership: 1 June of admission batch+1 until 30 June of batch+4 inclusive; alumni from July 1. Eligible attendance uses event date within membership window, non-archived member and non-cancelled event. Weekly service = completed weeks × configured hours (default 3), event service = 12 × eligible days of attended event. Portrait adjustments preserve original. LinkedIn icon grey when absent, blue when present. Public profile excludes private phone/roll/certificate details except authorized public certificate lookup.

## 7. Environment variables and security

See .env.example. Set `NSS_DATA_NAMESPACE=uat` in Vercel Preview for uat and `NSS_DATA_NAMESPACE=prod` only for Production after cutover. Configure server-only `NSS_FIREBASE_SERVICE_ACCOUNT_B64`, `NSS_FIREBASE_WEB_API_KEY`, `NSS_BOOTSTRAP_EMAIL`, `NSS_CLOUDINARY_CLOUD_NAME`, `NSS_CLOUDINARY_API_KEY`, `NSS_CLOUDINARY_API_SECRET`. No values in GitHub or client bundles. Use dedicated authorized server identities and minimum permissions. RTDB migration additionally requires OAuth-authorized read access to the existing contactus path; check IAM/rules before migration, never expose the path publicly or widen rules to public read. The former legacy contact form wrote directly to RTDB; new form writes private Firestore contacts. The old source is retained until a verified cutover and audit.

Cloudinary assets use nss/{namespace}/... IDs and separate folders for uploads. Shared media references seeded from UAT are kept as-is, without duplication or re-upload. Signed receipt downloads are short-lived. Do not automatically purge Cloudinary originals during environment sync; an asset could still be referenced by either environment. Review unreferenced objects separately and back up before deleting.

Firebase project and Cloudinary account are shared; UAT and production storage figures are **logical estimates**: UTF-8 document JSON sizes, known original bytes in asset metadata, and cross-environment shared bytes, deduplicated by publicId/assetId. Indexes, provider metadata, transforms, backups, orphaned assets and billed account totals are not measured. Partial collections/unknown media sizes are explicitly marked. Provider dashboards remain authoritative for billing. Diagnostic requests are read-only, aggregate results cached five minutes; only Super Admin / Technical Head see them in UAT.

## 8. Existing data migration and first production cutover (one-time)

1. Confirm actual UAT Git commit build status Ready, not a previous alias build. Verify full desktop/mobile workflows and performance with synthetic fixtures. Do not perform destructive tests on real records.
2. Validate public legacy migration marker, member count, event/gallery counts, missing photo review, original image hashes, Cloudinary references, finance and certificate linkage; separately migrate old RTDB contact records using Contacts > Import legacy contacts (Super Admin). Re-run safely to verify no duplicate IDs. Original RTDB data stays untouched; recoverable legacy records are imported with a review flag; unreadable records block the initial cutover until reviewed. Identify and retire any separately hosted legacy inbox after confirming path and access; no public inbox route was found in the current React source.
3. Back up both existing data stores and document collection counts and asset references. Freeze business writes in UAT and the old production workflow during cutover. The old site and namespace must not be changed during testing.
4. Perform one-time initial data copy using `server/seed-production.cjs` with explicitly authorized service credentials in a trusted local environment: set `NSS_DATA_NAMESPACE=prod` and `NSS_ALLOW_PRODUCTION_SEED=true`, unset VERCEL_ENV. Run `node server/seed-production.cjs` for counts and fingerprint; inspect the plan. Only after verifying release gates, run `node server/seed-production.cjs --apply <fingerprint>`. The script refuses already-initialized or divergent production data, requires completed UAT content and legacy contact migration, copies only missing stable IDs, verifies equality, and creates productionReady marker. Never put this script behind a web route. No credential/session copy; bootstrap production Super Admin and create permanent role accounts with securely issued passwords. Freeze both databases while copying; interrupted copy can be resumed only if existing rows match.
5. Configure encrypted Production environment variables to point to prod, verify source/destination, merge the reviewed UAT change once to the production branch. Verify actual new production deployment status, public content, admin auth, role access, existing data and media, then test production contact submission using approved synthetic test handling. No subsequent release runs seed automatically.
6. Rollback code/build to previous verified deployment if necessary; data rollback requires reviewed backup/recovery, not a blind overwrite of a live database. Do not claim successful release until verified.

## 9. Future UAT refresh from production

Super Admin in UAT > Production sync > Preview production update. Inspect per-collection additions, modifications, deletions, unchanged and type the exact confirmation phrase. Apply reads verified production only; UAT uses stable IDs and per-collection fingerprints, optimistic writes, and bounded batches. No duplicates, no media reupload. It deletes UAT business records absent in production, so preserve any UAT-only testing data you need before syncing. Credentials, sessions, audit history, temporary slots, rate limits and private export snapshots remain isolated. Sync never runs during code deployment. Pause writes in both workspaces during the refresh for a consistent point-in-time view. If source/destination changed or partial failure occurs, stop and re-preview. The operation refuses missing productionReady marker. Storage dashboard reports referenced media, not physical cleanup.

## 10. Tests and release gates

Run:
```sh
npm ci
npm run build
node --test server/*.test.cjs migration/*.test.cjs
```
Use Vercel UAT Ready build for actual browser smoke and integration. Tests use local synthetic or isolated namespaces; never use or expose personal records. Check login/role gating, temporary expiry, password rotation, content CRUD/reorder and SPA navigation, mobile card layouts, home carousel/director layout, crop/save and public refresh, contacts validation/private read/approval/delete, budget/bill/receipt approvals and payment idempotency, reports/PDF, attendance eligibility/service hours, certificates/export, audit filters/delete, storage role protection and prod-sync dry runs. Do not run a real destructive sync solely for QA. Check mobile (320/375/390/768px) and desktop, measure cold/warm loading and API latency consistently, verify before/after. Verify actual commit/build, migrate all accessible legacy data, and record remaining blockers before deploying production.

As of this code revision, automated synthetic tests pass locally; deployed browser validation of the latest version is still required. Earlier Vercel preview failures must be resolved before production. A successful Git push is not proof of build or deployment success.


### Latest approval and data isolation policy
President approval publishes a request unless the President chooses Forward to Super Admin. Forwarded requests remain pending until Super Admin approves; self-approval remains disallowed. Content Manager may directly create, update, reorder and delete gallery records; President and Super Admin can also delete. Deleting a gallery record does not destroy shared media. Only Super Admin may delete audit entries, including legacy deletion receipts; no replacement receipt is written.

## MySQL migration (staged UAT only)

The cPanel gateway is an HTTPS server-to-server bridge, with HMAC-authenticated requests, separate database users, replay protection on writes, optimistic concurrency, and UAT/production isolation. See cpanel/schema.sql and gateway-config.example.php. The config belongs outside public_html with restricted permissions; never commit real credentials. Firebase Auth remains the verified email identity provider. Cloudinary originals are retained by reference.

1. Set UAT-only NSS_MYSQL_GATEWAY_URL, NSS_MYSQL_UAT_KEY, NSS_MYSQL_PROD_READ_KEY, and NSS_MYSQL_MIGRATION_ALLOWED=true in Vercel. Do not set NSS_DATA_BACKEND yet.
2. Confirm UAT editing is paused. Super Admin's temporary Dashboard panel reads a bounded consistent Firestore snapshot, copies stable IDs, resets role sessions, verifies every document fingerprint and rejects divergent destinations. Source remains untouched.
3. After verified snapshot plus successful isolation tests, set NSS_DATA_BACKEND=mysql and remove migration flag, redeploy UAT. Confirm records, public images, live workflows, storage and regression tests. Never switch to empty SQL. Old deployments and source remain rollback references; do not allow edits on both sides.
4. Production initial copy is separately authorized and verified; use distinct write credentials and namespace prod. UAT receives only production SELECT credentials. Never automatically sync during routine release.

### Verified UAT migration record — 29 December 2026 (IST)

The live Super Admin migration verified a consistent source snapshot of 983 documents across 10 collections: assets 364, attendance 29, audit 10, events 52, gallery 64, legacyMemberReview 149, roleCredentials 2 (sessions reset), system 5, users 3, and volunteers 305. Source Firestore and Cloudinary originals remain unchanged. The required-collection marker guard prevents an incomplete MySQL destination from serving UAT requests. The production database is not initialized by this migration.


## Consolidated workspace enhancements
- Login: /nss-login, Admin and User tabs; old URLs redirect without changing role authorization.
- Gallery: multi-upload as drafts, adjustment controls, bulk selection/deletion by Content Manager, President or Super Admin. Original shared Cloudinary files are not destroyed by record deletion.
- Events: seven distinct photographs maximum, crop/fit/zoom adjustment, public detail dialog with content and photographs. Legacy single photographs remain supported.
- Media: public images and banner media maximum 2.6 MB; private receipts, PDFs and banner attachments maximum 1 MB. Upload validation is enforced server-side. New Cloudinary originals are content-addressed by SHA-256 and access/resource class across both environments; existing originals remain referenced, not duplicated during sync.
- President delegation: active permanent Vice President role account may be granted President permissions for 1–7 days or revoked immediately. The server checks expiration on every authenticated request. Delegated access cannot extend itself or transfer the President or Technical Head account.
- Storage: Technical Head, Vice President, President and Super Admin; database breakdown plus Cloudinary quota (account API if available; estimated quota clearly marked). Warning at 75%. Only UAT compares both data environments.
- Audit: Super Admin operations do not create NSS audit records, including deletion; only Super Admin can delete existing audit records. Existing historical records are retained unless explicitly deleted. Approval identities and required business metadata remain intact.
- Backup automation is intentionally deferred.

### UAT December 29 follow-up
- Public published notices appear on the homepage. Uploads show network progress, server processing and per-file errors. Gallery upload audit records expire after 30 days; cleanup is triggered by authenticated workspace activity, throttled hourly. Gallery reorder/edit/delete do not create new audit records.
- Legacy contact imports require Super Admin in UAT. If RTDB access is denied, export only the contactus node and import the JSON in Contacts. Stable legacy IDs prevent duplicates; new website enquiries continue using the configured MySQL backend.

### Inbox and upload cleanup
- Oversized still images are resized and JPEG-compressed in the browser before upload. PDFs and videos retain explicit size limits. Contacts use shared, persistent read/unread status. Migration and test cards are removed from the regular UI; database isolation and migration safeguards remain intact.

### Media permission fix
- Shared content-hash public IDs remain unchanged; uploads use the current environment's authorized physical asset folder. No broader key permissions are required. Synthetic diagnostics on UAT are Super Admin only, and are hidden unless the explicit media-qa query is supplied on login.

### Upcoming events, sponsors and approval visibility

Homepage aggregates published notices and sponsor logos in the cached home response. The Sponsors collection uses the existing namespaced MySQL document store and shared Cloudinary image URLs. Sponsorship Head can submit logo/name/order changes for approval. President and Super Admin can publish directly. Approvals are read-all only for President, Super Admin, Vice President and Secretary; other roles list only records created by their own account. Returned workspace save requests can be revised using the original optimistic version, then resubmitted.

### Homepage hero and gallery

Hero uses the namespaced hero collection and shared Cloudinary assets; the default homepage image remains as a fallback when no slide is published. Content Manager and Technical Head changes require approval. Gallery uploads save directly with original aspect ratio. Approval list returns display names for referenced events and volunteers only after access filtering.

## December 30 update
Hero 4 images, 5 MB original size; Gallery 100 images, 4 MB original size; Events 5 images per event, 2.6 MB. Hero/gallery optimized locally to 2.6 MB for Vercel upload, oversized original files rejected before compression. Record limits are checked by the server with optimistic capacity guards; no automatic deletion of existing records. Approval decisions distinguish request_changes from reject; original requester must provide a comment when resending/reopening, and explicit second rejection is final. Attendance corrections preserve optimistic record versions and display names/branch only in expanded detail.

Public first visit per browser tab session shows the approved 1-second NSS logo splash, with red progress bar, smooth fade, and reduced-motion handling. The admin login and internal navigation do not replay this screen.


### Approval and media update
Pending applicants can take back a request and resend it with a comment, or delete it. President and Super Admin can delete approval-list entries; published data stays intact and approved unpaid bills must be paid first. Audit viewing: Super Admin, President, Vice President, Secretary, Treasurer and Auditor only; Super Admin alone can delete audit entries. Volunteer photos accept up to 2 MB and are optimized locally to at most 1440px, usually WebP. MySQL stores records/metadata; Cloudinary stores uploaded image/document binaries. The public welcome screen shows both existing institutional logos for three seconds, once per browser session.

### Official business references
Official IDs use NSS-PREFIX-YEAR-SEQUENCE. VOL and certificate use admission batch; new other records use creation year (IST), legacy records use available historical date. IDs are generated and retained by the MySQL gateway in the same database transaction as a business write. The original storage keys and relationship fields never change. Approvals for bills receive APR and BIL references. Existing records are backfilled with unchanged storage keys and versions. Authentication/session IDs and system keys are intentionally excluded. Separate workspace counters are never reset or reused.

MySQL production cutover uses the CLI-only cpanel/seed-production-mysql.php, preview and fingerprint-matched apply. Copy preserves document versions, canonical JSON, official IDs and counters and refuses nonempty production. The legacy Node script is for pre-MySQL Firestore only. Auth/session and environment diagnostic/audit collections are not copied.

Certificate reference uses the India calendar year of request, three-digit unique sequence (001–999), e.g. `BIT/NSS/2026/017`. Database and reservation keys are slash-safe; legacy URLs remain verifiable.
