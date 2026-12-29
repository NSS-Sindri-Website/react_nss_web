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
- Gallery: multi-upload as drafts, adjustment controls, bulk selection/deletion by Content Manager, President or Super Admin. Original shared Cloudinary files are not destroyed by record deletion.
- Events: seven distinct photographs maximum, crop/fit/zoom adjustment, public detail dialog with content and photographs. Legacy single photographs remain supported.
- Media: public images and banner media maximum 2.6 MB; private receipts, PDFs and banner attachments maximum 1 MB. Upload validation is enforced server-side. New Cloudinary originals are content-addressed by SHA-256 and access/resource class across both environments; existing originals remain referenced, not duplicated during sync.
- President delegation: active permanent Vice President role account may be granted President permissions for 1–7 days or revoked immediately. The server checks expiration on every authenticated request. Delegated access cannot extend itself or transfer the President or Technical Head account.
- Storage: Technical Head, Vice President, President and Super Admin; database breakdown plus Cloudinary quota (account API if available; estimated quota clearly marked). Warning at 75%. Only UAT compares both data environments.
- Audit: Super Admin operations do not create NSS audit records, including deletion; only Super Admin can delete existing audit records. Existing historical records are retained unless explicitly deleted. Approval identities and required business metadata remain intact.
- Backup automation is intentionally deferred.

### Public content and office approvals

The public home API includes upcoming-event notices and sponsors; the sponsors collection is namespaced in MySQL and shares Cloudinary URLs with other public assets. The Sponsorship Head has sponsor-specific access and follows the standard approval workflow. Approval listing and attachment access are enforced on the server, with read-all reserved for President, Super Admin, Vice President and Secretary.

Hero slides are stored in the namespaced `hero` collection, included in the cached home response and production-to-UAT sync; images use existing Cloudinary storage. Hero deletion removes metadata only, never a shared asset.
