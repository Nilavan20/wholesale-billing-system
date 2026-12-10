const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const CANONICAL_APP_NAME = 'Water Business Manager';
const CANONICAL_APP_ID = 'com.waterbusinessmanager.app';
const LEGACY_USER_DATA_DIRS = ['react-example', 'water-business-manager'];

/**
 * Polls the embedded Express server's /api/health endpoint until it responds OK
 * or the timeout expires.
 */
async function waitForServerReady(baseUrl, timeoutMs = 10000, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs;
  const healthUrl = `${String(baseUrl).replace(/\/+$/, '')}/api/health`;
  let lastError = 'Server did not respond';

  while (Date.now() < deadline) {
    try {
      const res = await fetch(healthUrl, { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json().catch(() => null);
        if (json && json.ok === true) {
          return true;
        }
      }
      lastError = `Unexpected health status ${res.status}`;
    } catch (err) {
      lastError = err && err.message ? err.message : String(err);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new Error(`Embedded server failed readiness check at ${healthUrl}: ${lastError}`);
}

/**
 * Inspects a SQLite database file in strictly read-only mode to check integrity,
 * schema version, and business record counts without mutating it.
 */
function inspectSqliteFileReadOnly(dbPath) {
  if (!dbPath || !fs.existsSync(dbPath)) {
    return { exists: false, valid: false };
  }
  const stat = fs.statSync(dbPath);
  if (stat.size <= 0) {
    return { exists: true, valid: false, sizeBytes: 0, error: 'Empty database file' };
  }

  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const integrityRow = db.prepare('PRAGMA integrity_check;').get();
    const integrityOk = integrityRow && integrityRow.integrity_check === 'ok';
    if (!integrityOk) {
      return {
        exists: true,
        valid: false,
        sizeBytes: stat.size,
        error: `SQLite integrity_check failed: ${integrityRow && integrityRow.integrity_check}`,
      };
    }

    const tables = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
        .all()
        .map((r) => r.name),
    );

    let schemaVersion = 0;
    if (tables.has('app_meta')) {
      const sv = db.prepare("SELECT value FROM app_meta WHERE key = 'schema_version'").get();
      schemaVersion = Number(sv && sv.value ? sv.value : 0) || 0;
    }

    const safeCount = (tbl) =>
      tables.has(tbl) ? Number(db.prepare(`SELECT COUNT(*) AS c FROM "${tbl}"`).get().c || 0) : 0;

    const counts = {
      staff: safeCount('staff'),
      products: safeCount('products'),
      customers: safeCount('customers'),
      invoices: safeCount('invoices'),
      payments: safeCount('payments'),
      stockBatches: safeCount('stock_batches'),
    };

    let shopName = '';
    if (tables.has('shop_details')) {
      const sd = db.prepare('SELECT name_en FROM shop_details WHERE id = 1').get();
      if (sd && sd.name_en) shopName = String(sd.name_en);
    }

    return {
      exists: true,
      valid: true,
      sizeBytes: stat.size,
      mtimeMs: stat.mtimeMs,
      schemaVersion,
      shopName,
      counts,
      hasBusinessData:
        counts.staff > 0 || counts.products > 0 || counts.customers > 0 || counts.invoices > 0,
    };
  } catch (err) {
    return {
      exists: true,
      valid: false,
      sizeBytes: stat.size,
      error: err && err.message ? err.message : String(err),
    };
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Creates a WAL-safe standalone copy of `srcDbPath` at `destDbPath` using SQLite VACUUM INTO
 * (so any committed WAL frames are included), and verifies PRAGMA integrity_check on the copy.
 */
function copySqliteWalSafe(srcDbPath, destDbPath) {
  fs.mkdirSync(path.dirname(destDbPath), { recursive: true });
  if (fs.existsSync(destDbPath)) {
    fs.unlinkSync(destDbPath);
  }

  let srcDb;
  try {
    srcDb = new DatabaseSync(srcDbPath);
    const escaped = destDbPath.replace(/'/g, "''");
    srcDb.exec(`VACUUM INTO '${escaped}';`);
  } finally {
    if (srcDb) {
      try {
        srcDb.close();
      } catch {
        // ignore
      }
    }
  }

  const check = inspectSqliteFileReadOnly(destDbPath);
  if (!check.valid) {
    throw new Error(`WAL-safe SQLite copy failed integrity verification: ${check.error || 'unknown'}`);
  }
  return check;
}

/**
 * Non-destructively detects and migrates a legacy userData dataset (e.g. %APPDATA%\react-example)
 * into %APPDATA%\Water Business Manager ONLY when the canonical DB does not yet exist.
 *
 * Safety invariants:
 * - Never overwrites an existing valid canonical database.
 * - Stops startup with recoveryRequired=true if the canonical database is corrupted or if
 *   multiple conflicting legacy databases exist.
 * - Uses WAL-safe VACUUM INTO copy and verifies integrity + record counts before returning.
 * - Never deletes the original legacy database.
 */
function migrateLegacyUserData({ userDataDir, legacyUserDataDir, appDataDir }) {
  if (!userDataDir) return { migrated: false, reason: 'missing-paths' };

  const registryDb = path.join(userDataDir, 'device-registry.db');
  const destDb = path.join(userDataDir, 'wholesale-billing.db');

  // 1. Check canonical multi-business registry or single database first
  if (fs.existsSync(registryDb)) {
    const registryCheck = inspectSqliteFileReadOnly(registryDb);
    if (!registryCheck.valid) {
      return {
        migrated: false,
        recoveryRequired: true,
        reason: 'registry-corrupted',
        destDb: registryDb,
        error: registryCheck.error || 'Device registry database failed integrity_check.',
      };
    }
    return {
      migrated: false,
      reason: 'destination-exists',
      destDb: registryDb,
      canonicalInfo: registryCheck,
    };
  }

  if (fs.existsSync(destDb)) {
    const canonicalCheck = inspectSqliteFileReadOnly(destDb);
    if (!canonicalCheck.valid) {
      return {
        migrated: false,
        recoveryRequired: true,
        reason: 'canonical-corrupted',
        destDb,
        error: canonicalCheck.error || 'Canonical database failed integrity_check.',
      };
    }
    return {
      migrated: false,
      reason: 'destination-exists',
      destDb,
      canonicalInfo: canonicalCheck,
    };
  }

  // 2. Collect all candidate legacy paths (explicit legacyUserDataDir + known legacy folders)
  const candidateDirs = [];
  if (legacyUserDataDir && path.resolve(legacyUserDataDir) !== path.resolve(userDataDir)) {
    candidateDirs.push(legacyUserDataDir);
  }
  const resolvedAppData = appDataDir || path.dirname(userDataDir);
  for (const name of LEGACY_USER_DATA_DIRS) {
    const dir = path.join(resolvedAppData, name);
    if (
      path.resolve(dir) !== path.resolve(userDataDir) &&
      !candidateDirs.some((d) => path.resolve(d) === path.resolve(dir))
    ) {
      candidateDirs.push(dir);
    }
  }

  const inspected = candidateDirs
    .map((dir) => {
      const dbPath = path.join(dir, 'wholesale-billing.db');
      const info = inspectSqliteFileReadOnly(dbPath);
      return { dir, dbPath, info };
    })
    .filter((c) => c.info.exists);

  const validCandidates = inspected.filter((c) => c.info.valid && c.info.hasBusinessData);

  if (validCandidates.length === 0) {
    const corrupt = inspected.find((c) => !c.info.valid);
    if (corrupt) {
      return {
        migrated: false,
        recoveryRequired: true,
        reason: 'legacy-corrupted',
        candidates: inspected,
        error: `Legacy database at ${corrupt.dbPath} failed integrity check: ${corrupt.info.error}`,
      };
    }
    return { migrated: false, reason: 'no-legacy-db' };
  }

  if (validCandidates.length > 1) {
    return {
      migrated: false,
      recoveryRequired: true,
      reason: 'ambiguous-legacy-databases',
      candidates: validCandidates,
      error: 'Multiple legacy databases with business records were found; manual selection is required.',
    };
  }

  const chosen = validCandidates[0];
  fs.mkdirSync(userDataDir, { recursive: true });
  const backupsDir = path.join(userDataDir, 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });

  // Save a verified WAL-safe backup copy before placing the active DB
  const legacyTag = path.basename(chosen.dir).replace(/[^a-zA-Z0-9._-]/g, '_');
  const backupCopy = path.join(backupsDir, `migrated-from-${legacyTag}-${Date.now()}.db`);
  const backupInfo = copySqliteWalSafe(chosen.dbPath, backupCopy);

  const destInfo = copySqliteWalSafe(backupCopy, destDb);
  if (
    destInfo.counts.staff !== chosen.info.counts.staff ||
    destInfo.counts.invoices !== chosen.info.counts.invoices ||
    destInfo.counts.customers !== chosen.info.counts.customers ||
    destInfo.counts.products !== chosen.info.counts.products
  ) {
    throw new Error('Migrated database record-count verification mismatch.');
  }

  // Copy updater-config.json if present and not already at destination
  const legacyUpdaterCfg = path.join(chosen.dir, 'updater-config.json');
  const destUpdaterCfg = path.join(userDataDir, 'updater-config.json');
  if (fs.existsSync(legacyUpdaterCfg) && !fs.existsSync(destUpdaterCfg)) {
    fs.copyFileSync(legacyUpdaterCfg, destUpdaterCfg);
  }

  // Copy any existing backups non-destructively
  const legacyBackupsDir = path.join(chosen.dir, 'backups');
  if (fs.existsSync(legacyBackupsDir)) {
    for (const file of fs.readdirSync(legacyBackupsDir)) {
      const src = path.join(legacyBackupsDir, file);
      const dst = path.join(backupsDir, file);
      if (fs.statSync(src).isFile() && !fs.existsSync(dst)) {
        fs.copyFileSync(src, dst);
      }
    }
  }

  return {
    migrated: true,
    destDb,
    backupCopy,
    sourceDb: chosen.dbPath,
    recordCounts: backupInfo.counts,
  };
}

module.exports = {
  CANONICAL_APP_NAME,
  CANONICAL_APP_ID,
  LEGACY_USER_DATA_DIRS,
  waitForServerReady,
  inspectSqliteFileReadOnly,
  copySqliteWalSafe,
  migrateLegacyUserData,
};
