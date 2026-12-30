# UAT data maintenance — deployment and operation

The controls are available only to the verified Firebase Super Admin in the actual MySQL UAT Preview. They are never available in Production, arbitrary previews/QA namespaces, or delegated roles. The original per-collection apply route is disabled.

## User workflow

1. Open UAT Admin → Storage usage → UAT data maintenance. Select **Clear UAT data — preview** or **Sync from production — preview**. No data changes occur during preview.
2. Review add/update/remove counts for every business collection and the exact confirmation phrase. Clear removes only UAT business records; sync reads Production via its read-only key and mirrors business records into UAT. Users, roles, credentials, sessions, audit history, system settings, sequences and operational data are preserved.
3. Enter the exact phrase and verify the current Super Admin password. Password goes directly to the existing Firebase Identity Toolkit authentication endpoint; only a freshly validated, same-account token reaches NSS. No email OTP/sender/provider is used.
4. Apply explicitly within the short authorization window. The one-time authorization is tied to the preview fingerprint and original session, consumed within the atomic native UAT transaction. If records or verification change, preview and verify again. Never retry an uncertain response without a fresh preview.
5. Cloudinary originals are shared, content-addressed and immutable; clearing removes UAT references only. No physical original is deleted or overwritten. Production is not modified. Direct provider editing/removal is outside this workflow and can affect both sites.

## Release gates

- Reviewed, backed-up exact `gateway.php` installed at the existing signed cPanel ingress. Keep credentials and official ID helper private; no schema, grants, or configuration change required. The existing Primary index must be `(workspace,collection_name,document_id)`, InnoDB, and the namespace-specific keys must be unchanged.
- `php -l gateway.php` and `php uat-maintenance-fixtures.php /absolute/path/gateway.php` run against the staged source in private development. Fixture tests use a PDO double (no real SQL or HTTP). An isolated real InnoDB acceptance is distinct from mock tests. Never run Clear/Sync against business records as QA.
- Signed UAT health must return database `uat`, backend `mysql`, schema `1`, `uatMaintenanceVersion:2`. Signed Production health remains unchanged. Anonymous ingress stays denied; Production cannot use the maintenance op. If capability missing or incorrect, UI and server fail closed.
- Review UAT build before Production promotion, verify fresh public API and admin navigation (production admin host resolves to the canonical public www site), and preserve prior deployment/host files for rollback. Rolling back UI alone does not restore business data; use the pre-operation data recovery process separately if required.
