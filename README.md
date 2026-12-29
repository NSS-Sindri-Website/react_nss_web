# NSS BIT Sindri — website and office workspace

React web application for NSS BIT Sindri, with a public website, authenticated role-based office workspace, Firebase data storage, Cloudinary media, and a server-side approval system.

**Developer and release documentation:** [NSS-UAT.md](NSS-UAT.md)  
**Current release policy:** develop and verify on `uat`; production is released only after successful UAT acceptance and one-time verified data initialization. Subsequent code releases do not copy or overwrite database data.

## Main entry points

- Public website: `/`; events `/Eventdiscription`; gallery `/GalleryFullPage`; members `/Members`; contact form `/ContactUs`.
- President and Super Admin: `/nss-login?tab=admin`.
- Other authorized office user roles: `/nss-login?tab=user`.
- The office workspace includes a role-aware English [User Manual](USER-MANUAL.md).
- Production sync is UAT-only and Super Admin-only. Storage usage is visible to Super Admin, President, Vice President and Technical Head.

## Developer setup

Use the repository's committed lockfile and the Node/package-manager version configured in Vercel. From the full checkout: `npm ci`, `npm start`, `npm run build`. Backend regression tests: `node --test server/*.test.cjs migration/*.test.cjs`. A static React development server does not provide the Vercel API automatically; use a properly configured local Vercel environment or UAT for integration tests. Never point a developer environment at production credentials/data.

See [NSS-UAT.md](NSS-UAT.md) for the architecture, component and API reference, permissions, database schema, migration, testing and release/rollback steps. Never commit service credentials, private contact/member records, or real receipt files.



## Consolidated workspace enhancements
- Login: /nss-login, Admin and User tabs; old URLs redirect without changing role authorization.
- Gallery: direct multi-upload, no crop controls, bulk selection/deletion by Content Manager, President or Super Admin. Original shared Cloudinary files are not destroyed by record deletion.
- Events: five distinct photographs maximum, crop/fit/zoom adjustment, public detail dialog with content and photographs. Legacy single photographs remain supported.
- Media: hero originals max 5 MB (4 slides), gallery originals max 4 MB (100 records), event images max 2.6 MB (5 per event), other public images and banner media max 2.6 MB; private receipts, PDFs and banner attachments maximum 1 MB. Upload validation is enforced server-side. New Cloudinary originals are content-addressed by SHA-256 and access/resource class across both environments; existing originals remain referenced, not duplicated during sync.
- President delegation: active permanent Vice President role account may be granted President permissions for 1–7 days or revoked immediately. The server checks expiration on every authenticated request. Delegated access cannot extend itself or transfer the President or Technical Head account.
- Storage: Technical Head, Vice President, President and Super Admin; database breakdown plus Cloudinary quota (account API if available; estimated quota clearly marked). Warning at 75%. Only UAT compares both data environments.
- Audit: Super Admin operations do not create NSS audit records, including deletion; only Super Admin can delete existing audit records. Existing historical records are retained unless explicitly deleted. Approval identities and required business metadata remain intact.
- Backup automation is intentionally deferred.

### Public content and office approvals

The public home API includes upcoming-event notices and sponsors; the sponsors collection is namespaced in MySQL and shares Cloudinary URLs with other public assets. The Sponsorship Head has sponsor-specific access and follows the standard approval workflow. Approval listing and attachment access are enforced on the server, with read-all reserved for President, Super Admin, Vice President and Secretary.

Hero slides are stored in the namespaced `hero` collection, included in the cached home response and production-to-UAT sync; images use existing Cloudinary storage. Hero deletion removes metadata only, never a shared asset.

### December 30 release
Hero uses only published admin images (no legacy copy or fallback), responsive contain framing, dot navigation, and desktop/mobile previews. Hero/gallery originals above 2.6 MB within their respective size limits are locally optimized before upload to fit the Vercel request envelope. Existing records are preserved even if above a new count limit; additions stop until slots become available. Approvals display compact summary and expand for attendance, details and history. Changes requested can be resent with a required comment; an explicitly rejected request may be reopened once, and the second rejection is final.

Public first visit per browser tab session shows the approved 1-second NSS logo splash, with red progress bar, smooth fade, and reduced-motion handling. The admin login and internal navigation do not replay this screen.


### Approval and media update
Pending applicants can take back a request and resend it with a comment, or delete it. President and Super Admin can delete approval-list entries; published data stays intact and approved unpaid bills must be paid first. Audit viewing: Super Admin, President, Vice President, Secretary, Treasurer and Auditor only; Super Admin alone can delete audit entries. Volunteer photos accept up to 2 MB and are optimized locally to at most 1440px, usually WebP. MySQL stores records/metadata; Cloudinary stores uploaded image/document binaries. The public welcome screen shows both existing institutional logos for three seconds, once per browser session.

### Official business references
Official IDs use NSS-PREFIX-YEAR-SEQUENCE. VOL and certificate use admission batch; new other records use creation year (IST), legacy records use available historical date. IDs are generated and retained by the MySQL gateway in the same database transaction as a business write. The original storage keys and relationship fields never change. Approvals for bills receive APR and BIL references. Existing records are backfilled with unchanged storage keys and versions. Authentication/session IDs and system keys are intentionally excluded. Separate workspace counters are never reset or reused.
