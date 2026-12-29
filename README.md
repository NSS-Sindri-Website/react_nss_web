# NSS BIT Sindri — website and office workspace

React web application for NSS BIT Sindri, with a public website, authenticated role-based office workspace, Firebase data storage, Cloudinary media, and a server-side approval system.

**Developer and release documentation:** [NSS-UAT.md](NSS-UAT.md)  
**Current release policy:** develop and verify on `uat`; production is released only after successful UAT acceptance and one-time verified data initialization. Subsequent code releases do not copy or overwrite database data.

## Main entry points

- Public website: `/`; events `/Eventdiscription`; gallery `/GalleryFullPage`; members `/Members`; contact form `/ContactUs`.
- President and Super Admin: `/nss-admin`.
- Other authorized office user roles: `/nss-user`.
- The office workspace includes a role-aware English [User Manual](USER-MANUAL.md).
- Production sync and Storage usage are UAT-only. The former is restricted to Super Admin; the latter to Super Admin and Technical Head.

## Developer setup

Use the repository's committed lockfile and the Node/package-manager version configured in Vercel. From the full checkout: `npm ci`, `npm start`, `npm run build`. Backend regression tests: `node --test server/*.test.cjs migration/*.test.cjs`. A static React development server does not provide the Vercel API automatically; use a properly configured local Vercel environment or UAT for integration tests. Never point a developer environment at production credentials/data.

See [NSS-UAT.md](NSS-UAT.md) for the architecture, component and API reference, permissions, database schema, migration, testing and release/rollback steps. Never commit service credentials, private contact/member records, or real receipt files.

