const fs = require('node:fs');
const path = require('node:path');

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
 * Non-destructively copies a legacy %APPDATA%\react-example userData dataset into
 * %APPDATA%\Water Business Manager ONLY if the new destination DB does not yet exist.
 * Never overwrites an existing DB and never deletes the original DB.
 */
function migrateLegacyUserData({ userDataDir, legacyUserDataDir }) {
  if (!userDataDir || !legacyUserDataDir) return { migrated: false, reason: 'missing-paths' };
  if (path.resolve(userDataDir) === path.resolve(legacyUserDataDir)) {
    return { migrated: false, reason: 'same-dir' };
  }

  const destDb = path.join(userDataDir, 'wholesale-billing.db');
  const legacyDb = path.join(legacyUserDataDir, 'wholesale-billing.db');

  if (fs.existsSync(destDb)) {
    return { migrated: false, reason: 'destination-exists' };
  }
  if (!fs.existsSync(legacyDb)) {
    return { migrated: false, reason: 'no-legacy-db' };
  }

  const stat = fs.statSync(legacyDb);
  if (stat.size <= 0) {
    return { migrated: false, reason: 'empty-legacy-db' };
  }

  fs.mkdirSync(userDataDir, { recursive: true });
  const backupsDir = path.join(userDataDir, 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });

  // Save a verified backup copy before placing the active DB
  const backupCopy = path.join(backupsDir, `migrated-from-react-example-${Date.now()}.db`);
  fs.copyFileSync(legacyDb, backupCopy);
  if (!fs.existsSync(backupCopy) || fs.statSync(backupCopy).size !== stat.size) {
    throw new Error('Legacy userData backup verification failed.');
  }

  fs.copyFileSync(legacyDb, destDb);

  // Copy updater-config.json if present and not already at destination
  const legacyUpdaterCfg = path.join(legacyUserDataDir, 'updater-config.json');
  const destUpdaterCfg = path.join(userDataDir, 'updater-config.json');
  if (fs.existsSync(legacyUpdaterCfg) && !fs.existsSync(destUpdaterCfg)) {
    fs.copyFileSync(legacyUpdaterCfg, destUpdaterCfg);
  }

  // Copy any existing backups non-destructively
  const legacyBackupsDir = path.join(legacyUserDataDir, 'backups');
  if (fs.existsSync(legacyBackupsDir)) {
    for (const file of fs.readdirSync(legacyBackupsDir)) {
      const src = path.join(legacyBackupsDir, file);
      const dst = path.join(backupsDir, file);
      if (fs.statSync(src).isFile() && !fs.existsSync(dst)) {
        fs.copyFileSync(src, dst);
      }
    }
  }

  return { migrated: true, destDb, backupCopy };
}

module.exports = {
  waitForServerReady,
  migrateLegacyUserData,
};
