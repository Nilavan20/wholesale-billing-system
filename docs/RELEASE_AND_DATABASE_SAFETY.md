Five things to tighten
1. Legacy database selection: Define exactly what qualifies as a database containing business data. Record counts alone are insufficient. Compare shop identity, staff, invoices, payments, stock and customer relationships. Never automatically choose between conflicting candidates.

2. Backup verification: Compare more than five table counts. Include record identifiers, financial totals, foreign-key integrity and relevant settings. Use SQLite's backup API or VACUUM INTO with appropriate connection handling.

3. Public releases-only repository: This is a reasonable option for keeping source code private. However, remember that compiled installers and release metadata will be publicly downloadable. Anyone could obtain and inspect the application binary. Keep customer data and credentials out of it.

4. Rollback: A database backup must be associated with the application version and schema version that created it. Restoring an older schema should require explicit confirmation and a fresh backup of the current database.

5. Release branch enforcement: Checking that a tag exists is not enough. CI should verify that the tagged commit belongs to the approved nithilaa release history and reject unintended releases from main.

# One more important release rule
No release without upgrade verification

A release is not production-approved merely because GitHub Actions successfully built and published it.

It must also pass:
- Previous-version installation.
- Real updater download and signature verification.
- Actual installation and restart.
- Database integrity verification.
- Business-data preservation verification
