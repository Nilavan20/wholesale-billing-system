# Water Business Manager — Release & Database Safety Process

## 1. Canonical Database Identity & Storage Locations

| Environment | Database Location | Notes |
|---|---|---|
| **Packaged Windows App (NSIS / Installed)** | `%APPDATA%\Water Business Manager\wholesale-billing.db` | Permanent canonical identity (`CANONICAL_APP_NAME = "Water Business Manager"`, `appId = "com.waterbusinessmanager.app"`). Independent of `package.json` `name`. |
| **Development (`start-desktop.bat` / `npm run dev`)** | `<repo>\data\wholesale-billing.db` | Isolated from production `%APPDATA%`. |
| **Isolated Automated Tests** | `<tmpdir>\...\wholesale-billing.db` via `DB_PATH` & `WBM_USER_DATA_DIR` | Never touches production or dev databases. |

### Legacy Database Migration Rules (`electron/startup-helpers.cjs`)
1. If the canonical database (`%APPDATA%\Water Business Manager\wholesale-billing.db`) exists and passes `PRAGMA integrity_check`, it is **always preserved** and **never** overwritten by legacy folders.
2. If the canonical database is corrupted, startup **halts** with a recovery error instead of silently creating an empty replacement database.
3. If the canonical database does not exist, startup checks legacy folders (`%APPDATA%\react-example`, `%APPDATA%\water-business-manager`):
   - Exactly one valid candidate with business data → copied WAL-safely via SQLite `VACUUM INTO` to `%APPDATA%\Water Business Manager\backups\migrated-from-<legacy>-<ts>.db` and then to `wholesale-billing.db`, verifying `PRAGMA integrity_check` and matching record counts. Legacy files are preserved untouched.
   - Multiple conflicting legacy databases → startup **halts** cleanly so no wrong database is guessed.

---

## 2. Schema Migrations & Backups (`src/server/db.ts`)
- Every schema change increments `CURRENT_SCHEMA_VERSION` and adds a sequential, idempotent migration in `SCHEMA_MIGRATIONS`.
- `runSchemaMigrations()`:
  1. Runs `PRAGMA integrity_check` **before** migrating.
  2. Refuses to downgrade (`currentVersion > CURRENT_SCHEMA_VERSION` throws `ERR_UNSUPPORTED_SCHEMA_VERSION`).
  3. Takes a verified `VACUUM INTO` backup (`pre-migration-vX-to-vY-*.db`) before migrating populated databases.
  4. Executes each migration inside `BEGIN IMMEDIATE` and records it in `schema_migrations`.
  5. Runs `PRAGMA integrity_check` **after** migrating.
- `createPreUpdateBackup()` verifies `PRAGMA integrity_check` and compares record counts (`staff`, `products`, `customers`, `invoices`, `payments`) before closing the DB for installer launch.
- `runDailyAutoBackup(7)` retains up to 7 daily `VACUUM INTO` backups (never deleting the last remaining backup).

---

## 3. Private Repository vs Update Delivery Architecture
- `electron-updater` and `fetchBuffer` make **unauthenticated** HTTPS requests to GitHub Releases.
- **Important:** If `Nilavan20/wholesale-billing-system` is **Private**, unauthenticated clients will receive HTTP `404` (`No published releases found yet on GitHub.`).
- **Recommended production setup keeping source private:**
  1. Keep `Nilavan20/wholesale-billing-system` **Private** for source code.
  2. Create a **Public releases-only repository** (e.g. `Nilavan20/water-business-manager-releases`) containing only compiled installers, `.blockmap`, `latest.yml`, and `latest.yml.sig`, **or** host a lightweight authenticated update proxy (e.g. GitHub App backend issuing short-lived pre-signed download URLs).
  3. Never embed GitHub PATs or Ed25519 private keys in the Electron binary.

## 4. Public Repository and Update Delivery Architecture

- Source repository: `Nilavan20/wholesale-billing-system` (Public).
- Update provider: GitHub Releases.
- Updater: `electron-updater` with signed update manifests.
- Clients can access published release metadata and installer assets without GitHub authentication.
- Ed25519 signature verification remains mandatory.
- Never embed GitHub PATs, private signing keys or permanent credentials in the Electron binary.
- Keep the Ed25519 private signing key exclusively in GitHub Actions Secrets.
- Keep the public verification key inside the application.
- Verify that the published `latest.yml` and `latest.yml.sig` are accessible without authentication.
- Verify installer download redirects and asset downloads from a clean, unauthenticated Windows environment.
- Do not introduce a separate release repository or update proxy unless future requirements justify it.

**Security consideration:** Because the source repository is public, anyone can inspect and clone the source code. Audit the repository history, committed configuration, build artifacts and source files for exposed credentials, API keys, customer data and secrets. Rotate any exposed credentials.

---

## 4. Developer Release Checklist

1. Work on a feature/fix branch off `nithilaa`; ensure `git status` is clean.
2. Run all verification suites:
   - `npm run lint`
   - `npm run build:desktop`
   - `npm run test:updater`
   - `npx tsx scripts/verify-upgrade.ts`
   - `npx tsx scripts/verify-all-gates.ts`
   - `npx tsx scripts/verify-onboarding.ts`
   - `npx electron-builder --win dir --publish never`
   - `npx tsx scripts/verify-parity.ts`
3. Increment version (never reuse an existing version or overwrite an existing tag) in:
   - `package.json`
   - `package-lock.json`
   - `src/components/Shell.tsx`
4. Commit and push to `origin nithilaa`.
5. Create and push tag `vX.Y.Z` (stable) or `vX.Y.Z-beta.N` (beta).
6. Confirm `.github/workflows/release.yml` passes:
   - Tag belongs to `origin/nithilaa` (never `main`).
   - Installer SHA-512 matches `latest.yml`.
   - `latest.yml.sig` verifies against `electron/updater-public-key.cjs`.
   - All 4 assets (`Water-Business-Manager-Setup-X.Y.Z.exe`, `.blockmap`, `latest.yml`, `latest.yml.sig`) are uploaded to the new GitHub Release.
7. Test an actual upgrade from the previous installed version to `vX.Y.Z` and confirm all business records, balances, and `schema_version` are preserved.

## 5. Rollback Policy
- Never automatically downgrade a SQLite schema when rolling back a binary.
- Restore from `%APPDATA%\Water Business Manager\backups\pre-update-*.db` only if moving back to an older schema version.
