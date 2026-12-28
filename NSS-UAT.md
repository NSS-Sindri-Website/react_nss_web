# NSS BIT Sindri — UAT setup

This release is intended for the `uat` branch and Vercel **Preview → uat** only. Do not copy UAT environment variables to the production scope or merge into `master` before acceptance.

## Configuration

- Existing Firebase project: `nss-bit-sindri`. Firestore data lives under `nssWorkspaces/uat`; existing Realtime Database contact data is not migrated or modified.
- Configure the server environment variables listed in `.env.example`. Keep the service account JSON (base64) and Cloudinary secret in encrypted Vercel environment variables. Never commit either credential.
- The Firebase email/password provider must be enabled; client Firestore rules should remain closed. The server service account requires Firestore data read/write, not project owner or editor privileges. The namespace is enforced by application configuration, not IAM per-document filtering.
- Set `NSS_BOOTSTRAP_EMAIL` to the authorized NSS Gmail account. Register that email from `/nss-admin`, verify the email and sign in. The first verified login creates the initial Super Admin. Create the permanent President and office role IDs in Users & access; approvers must be distinct accounts from the applicant and each other.
- Keep Cloudinary receipt assets authenticated; banner assets are public by design. Current per-file request limit is 2.6 MB, so use compressed media and receipts. The Cloudinary account may impose additional format and delivery limits, including PDF delivery.

## Migration

The migration panel is Super Admin-only. It imports a pinned baseline, verifies original image Git blob SHA and size, skips already imported records, and saves progress in Firestore. The source manifests retain the existing public historical content; unknown registration fields are blank. Missing original image references and ambiguous volunteer matches require review; no replacement identity or date is invented. Upload the separately prepared, SHA-256 validated private member manifest via the authenticated Migration panel before starting; it is never included in the public repository. Run the migration to completion before testing the dynamic public website.

## UAT checklist

- Gallery create, edit, archive, publish and reorder; public gallery only shows published, unarchived records.
- Event CRUD, year/term filtering, public directory, volunteers, optional alumni and LinkedIn visibility.
- Treasurer creates income and itemized budget/bill requests; President approves then Super Admin approves, with recorded names and timestamps. Treasurer posts payment only once. Term/custom report reconciles ledger totals, categories, pending bills and event variance.
- Certificate IDs are unique; approvals and restricted register CSV downloads require the two individuals. Export links expire. Browser screenshot or copy prevention cannot be guaranteed.
- Event Manager creates scheduled banner (IST, link, image/GIF/video and optional attachment); only eligible published versions appear once per browser on the homepage.
- President/Super Admin may send password reset emails to active users, including each other; account owners choose their own password. Test emails with consenting UAT users, not real users who do not expect a reset.
- Confirm old public URLs, mobile navigation, upload behavior, public/private data separation, logout, and authorization failures before deployment acceptance.

## Local tests

`node --test server/*.test.cjs migration/*.test.cjs` verifies domain logic and migration integrity. Run `npm ci` and `npm run build` against the actual repository with its package lock and assets before acceptance; these tests do not replace a deployed browser/integration test.

## Office-role handover

- `/nss-admin`: verified Super Admin email and permanent President ID. `/nss-user`: all other fixed office-role IDs. Neither portal nor `/verify` is advertised in public navigation. The previous `/admin` path redirects.
- President and Super Admin create and rotate office credentials, except the Super Admin must create or transfer the President office; the President can rotate their own password without changing holder or term. The Super Admin remains a verified Firebase email account; reset uses email.
- Role passwords are salted scrypt hashes in a separate Firestore collection. Session tokens are random, stored as hashes, expire after eight hours, and are invalidated by rotation, logout or a new login. Five incorrect attempts cause a 15-minute account lockout. Role identities persist across terms; audit history retains the actor name at action time. Role holders must not share credentials concurrently.
