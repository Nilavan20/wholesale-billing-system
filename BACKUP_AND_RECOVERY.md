# Water Business Manager — Backup & Recovery Guide

## 1. Where Backups Are Stored
Each business has its own isolated SQLite database and backup directory outside the installation folder:

```text
%APPDATA%\Water Business Manager\businesses\<business-id>\backups\
```

Each verified backup consists of:
- `business-<short-id>-<YYYYMMDD-HHMMSS>-<kind>-<rand>.db` — WAL-safe snapshot created via SQLite `VACUUM INTO`
- `<filename>.meta.json` — metadata sidecar (`backupId`, `kind`, `businessId`, `deviceId`, `appVersion`, `schemaVersion`, `createdAt`, `sizeBytes`, `sha256`, `integrityOk`, `fkOk`, `counts`)
- `restore-audit.jsonl` — append-only external audit log of backup/restore events preserved even if the main database is replaced

Tutorial databases (`.tutorial`) are strictly isolated and never mixed into business backups.

---

## 2. How Automatic Backups Work
- **Daily Automatic Backup:** Runs once per day on application startup (never creating duplicate daily backups on repeated same-day restarts). Retains the latest **7 verified daily backups** per business and never deletes the last valid backup or backups belonging to another business.
- **Pre-Migration Backup:** Taken automatically before any schema upgrade (`pre-migration-*`). Preserved by retention.
- **Pre-Update Backup:** Taken automatically before applying an application update (`pre-update-*`). Preserved by retention.
- **Pre-Restore Safety Backup:** Taken automatically before any restore operation (`pre_restore-*`). Preserved by retention.

---

## 3. How to Create a Manual Backup (Owner Only)
1. Sign in as **Owner** and open **Settings & Security**.
2. Under **Backup & Restore**, click **Create Backup** to save a verified local snapshot in the business `backups/` folder.
3. Click **Download Backup (.db)** to export a copy to any folder or USB drive.

---

## 4. How to Restore a Backup (Owner Only)
1. Sign in as **Owner** → **Settings & Security** → **Backup & Restore**.
2. Click **Refresh Backup List**, select the verified backup, click **Restore Backup**, and confirm.
3. The system automatically:
   - Verifies SQLite integrity (`PRAGMA integrity_check`), foreign keys (`PRAGMA foreign_key_check`), required tables, schema compatibility, and matching `business_id` (preventing cross-business restore).
   - Creates and verifies a `pre_restore` safety backup of the current database.
   - Stages and migrates a separate temporary copy, re-verifies it, closes SQLite handles cleanly, and swaps it in with rollback protection.

---

## 5. Crash Recovery & Durable Restore Journal

Every restore writes an atomic journal (`backups/restore-journal.json`, written via temp file + `fsync` + `rename`) **before** each destructive filesystem step:

- `PREPARED` → `SAFETY_BACKUP_CREATED` → `STAGED_DATABASE_VERIFIED` → `ACTIVE_DATABASE_MOVED` → `STAGED_DATABASE_INSTALLED` → `DATABASE_REOPENED` → `RESTORE_COMPLETED` (or `RESTORE_ROLLED_BACK` / `RESTORE_FAILED`).

### Startup Recovery Behavior
If Windows terminates the application mid-restore, the next startup runs deterministic, idempotent recovery (`recoverInterruptedRestoreOnStartup`) **before** opening SQLite:
- **Terminated before moving active DB (`PREPARED` / `SAFETY_BACKUP_CREATED` / `STAGED_DATABASE_VERIFIED`):** Verifies the original database, cleans up `.staging-restore`, preserves both original DB and backups, and marks `RESTORE_ROLLED_BACK`.
- **Terminated after moving active DB (`ACTIVE_DATABASE_MOVED`):** Verifies `.rollback-backup`, restores it as the active database, preserves `.staging-restore` in `backups/interrupted-staged-*.db` for inspection, and marks `RESTORE_ROLLED_BACK`.
- **Terminated after installing staged DB (`STAGED_DATABASE_INSTALLED` / `DATABASE_REOPENED`):** Verifies the installed database (`PRAGMA integrity_check`, `PRAGMA foreign_key_check`, `business_id`, `schema_version`). If valid, completes the restore (`RESTORE_COMPLETED`); if invalid, recovers `.rollback-backup`.
- **Journal missing/malformed or both active and rollback invalid:** Halts startup cleanly (`ERR_RESTORE_RECOVERY_REQUIRED`), never creates an empty replacement database, and preserves every file in `businesses/<business-id>/` and `backups/`.

### Rollback & Manual Recovery Files
- Temporary rollback file during swap: `businesses/<business-id>/wholesale-billing.db.rollback-backup`
- Pre-restore safety snapshot (always retained): `businesses/<business-id>/backups/business-...-pre_restore-....db`
- External audit trail (survives DB replacement): `businesses/<business-id>/backups/restore-audit.jsonl`

If both the active database and `.rollback-backup` are damaged, copy the latest verified `.db` from `backups/` (or your USB backup) over `wholesale-billing.db` after removing any stale `-wal`/`-shm` and `.rollback-backup` files, or import it via `importPortableBackup()`.

---

## 6. Moving Backups Between Computers (Portability)
- Always copy **both** the `.db` file and its `.meta.json` sidecar (downloaded via `/api/admin/backup` and `/api/admin/backups/:filename/meta`, or copied from `backups/`) to your USB drive.
- On restore/import, the application recalculates SHA-256 against `.meta.json` and verifies `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, `schema_version`, and `business_id`.
- `importPortableBackup()` preserves the business's permanent `business_id` while assigning the new Windows PC its own permanent `device_id`. Backups from Business B are never allowed to overwrite Business A.

---

## 7. External Backup Recommendations & Tested Guarantees
> **Important:** Local backups stored on the same computer do **not** protect against physical hard-drive failure, theft, ransomware, or OS reinstallation. Periodically copy your backups (`.db` + `.meta.json`) to an **external USB drive** or trusted offline storage media.

*Note: Automated crash-recovery tests verify deterministic child-process termination (`SIGKILL`) at all restore checkpoints; physical power-loss on unbuffered disk hardware is a hardware-level risk mitigated by `VACUUM INTO`, `fsync` on the restore journal, and external USB backups.*
