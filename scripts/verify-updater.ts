/**
 * Automated verification script for the Electron auto-updater, Ed25519 manifest
 * signatures, release channels, secure IPC, pre-update backups, restore staging,
 * and schema_version migrations.
 *
 * Run with:
 *   npx tsx scripts/verify-updater.ts
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);

// Isolated disposable SQLite database for backup, restore & migration tests
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbm-updater-test-'));
const dbPath = path.join(testDir, 'wholesale-billing.db');
process.env.DB_PATH = dbPath;

const {
  CURRENT_SCHEMA_VERSION,
  initDatabase,
  db,
  getSchemaVersion,
  runSchemaMigrations,
  createDatabaseBackup,
  createPreUpdateBackup,
  listDatabaseBackups,
  stageDatabaseRestore,
} = await import('../src/server/db.ts');
const { signManifestBytes, verifyManifestBytes } = await import('./sign-manifest.mjs');
const { createUpdaterController } = require('../electron/updater.cjs');
const { migrateLegacyUserData, waitForServerReady } = require('../electron/startup-helpers.cjs');

class MockAutoUpdater extends EventEmitter {
  autoDownload = false;
  autoInstallOnAppQuit = true;
  allowDowngrade = true;
  channel = 'latest';
  allowPrerelease = false;
  quitAndInstallCalls: Array<{ isSilent: boolean; isForceRunAfter: boolean }> = [];
  downloadUpdateCalls = 0;
  nextCheckBehavior: () => Promise<any> = async () => null;

  async checkForUpdates() {
    this.emit('checking-for-update');
    return await this.nextCheckBehavior();
  }

  async downloadUpdate() {
    this.downloadUpdateCalls++;
    this.emit('download-progress', { percent: 45.4, transferred: 454, total: 1000 });
    this.emit('update-downloaded', { version: '1.0.1' });
  }

  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean) {
    this.quitAndInstallCalls.push({ isSilent, isForceRunAfter });
  }
}

async function run() {
  console.log('Running Water Business Manager updater, security & recovery tests...\n');

  // 1. Package & Electron security configuration check
  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
  const publishCfg = Array.isArray(pkg.build.publish) ? pkg.build.publish[0] : pkg.build.publish;
  assert.equal(publishCfg.provider, 'github');
  assert.equal(publishCfg.owner, 'Nilavan20');
  assert.equal(publishCfg.repo, 'wholesale-billing-system');
  assert.equal(publishCfg.releaseType, 'release');
  assert.ok(pkg.build.win.target.includes('nsis'));
  assert.ok(pkg.build.files.includes('electron/preload.cjs'));
  assert.ok(pkg.build.files.includes('electron/startup-helpers.cjs'));
  assert.ok(pkg.build.files.includes('electron/updater.cjs'));
  assert.ok(pkg.build.files.includes('electron/updater-public-key.cjs'));
  assert.equal(pkg.name, 'water-business-manager');

  const mainSource = fs.readFileSync(path.resolve('electron/main.cjs'), 'utf8');
  assert.match(mainSource, /contextIsolation:\s*true/);
  assert.match(mainSource, /nodeIntegration:\s*false/);
  assert.match(mainSource, /preload:\s*path\.join\(__dirname,\s*'preload\.cjs'\)/);
  const { CANONICAL_APP_NAME } = require('../electron/startup-helpers.cjs');
  assert.equal(CANONICAL_APP_NAME, 'Water Business Manager');
  assert.match(mainSource, /app\.setName\((?:CANONICAL_APP_NAME|'Water Business Manager')\)/);
  assert.match(mainSource, /if\s*\(!gotLock\)\s*\{[\s\S]*app\.quit\(\);[\s\S]*\}\s*else\s*\{[\s\S]*app\.whenReady\(\)/);

  const updaterSource = fs.readFileSync(path.resolve('electron/updater.cjs'), 'utf8');
  assert.doesNotMatch(updaterSource, /verifyUpdateCodeSignature\s*:\s*false/);
  console.log('  [PASS] Package publish config & Electron security settings verified');

  // 2. Database initialization, realistic business data, schema_version, and pre-update backup
  initDatabase();
  assert.equal(getSchemaVersion(), CURRENT_SCHEMA_VERSION);

  db.prepare(
    `INSERT INTO staff (id, name, name_ta, role, pin_salt, pin_hash, is_active, failed_attempts, created_at, updated_at)
     VALUES ('STF-1', 'Test Owner', '', 'owner', 'salt', 'hash', 1, 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run();
  db.prepare(
    `INSERT INTO customers (id, name, name_ta, phone, address, balance_cents, credit_limit_cents, is_archived, created_at, updated_at)
     VALUES ('CUST-1', 'Lanka Traders', '', '0771234567', 'Colombo', 25000, 100000, 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run();
  db.prepare(
    `INSERT INTO products (type_id, sku, name_en, name_ta, sold_by, selling_price_cents, default_buying_cost_cents, is_returnable, stock_qty, low_stock_threshold, is_archived, created_at, updated_at)
     VALUES ('PROD-19L', 'SKU-19L', '19L Water Can', '', 'can', 35000, 15000, 1, 50, 10, 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run();
  db.prepare(`INSERT OR REPLACE INTO app_meta (key, value) VALUES ('initialized', 'true')`).run();

  const backupRes = createPreUpdateBackup('1.0.0', '1.0.1');
  assert.equal(backupRes.ok, true);
  assert.ok(backupRes.path && fs.existsSync(backupRes.path));
  assert.ok(fs.statSync(backupRes.path!).size > 0);
  const backupsList = listDatabaseBackups();
  assert.ok(backupsList.some((b) => b.filename === path.basename(backupRes.path!)));
  console.log('  [PASS] Realistic business data seeded & pre-update SQLite backup verified');

  // 3. Backup restore staging & SQLite integrity verification
  const restoreRes = stageDatabaseRestore(path.basename(backupRes.path!));
  assert.equal(restoreRes.ok, true);
  assert.ok(restoreRes.stagedPath && fs.existsSync(restoreRes.stagedPath));
  assert.ok(restoreRes.safetyBackupPath && fs.existsSync(restoreRes.safetyBackupPath));
  const badRestore = stageDatabaseRestore('../evil.db');
  assert.equal(badRestore.ok, false);
  console.log('  [PASS] Backup integrity check, safety snapshot, and restore staging verified');

  // 4. Sequential transactional schema migration (vN -> vN+1) preserves business data
  const nextSchemaVer = CURRENT_SCHEMA_VERSION + 1;
  const newVersion = runSchemaMigrations([
    { version: CURRENT_SCHEMA_VERSION, name: 'baseline', up: () => {} },
    {
      version: nextSchemaVer,
      name: 'add-test-meta-flag',
      up: () => {
        db.prepare(`INSERT OR REPLACE INTO app_meta (key, value) VALUES ('migrated_next', 'yes')`).run();
      },
    },
  ]);
  assert.equal(newVersion, nextSchemaVer);
  assert.equal(getSchemaVersion(), nextSchemaVer);
  const custRow = db.prepare(`SELECT balance_cents FROM customers WHERE id = 'CUST-1'`).get() as { balance_cents: number };
  assert.equal(custRow.balance_cents, 25000);
  db.prepare(`INSERT OR REPLACE INTO app_meta (key, value) VALUES ('schema_version', ?)`).run(String(CURRENT_SCHEMA_VERSION));
  console.log('  [PASS] Transactional v1 -> v2 schema migration preserves customer & product data');

  // 5. Ed25519 manifest signing & tamper rejection
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const manifestBytes = Buffer.from(
    'version: 1.0.1\npath: Water-Business-Manager-Setup-1.0.1.exe\nfiles:\n  - url: Water-Business-Manager-Setup-1.0.1.exe\n    sha512: abc123\n    size: 148000000\n',
    'utf8',
  );
  const sig = signManifestBytes(manifestBytes, privateKey);
  assert.equal(verifyManifestBytes(manifestBytes, sig, publicKey), true);
  assert.equal(verifyManifestBytes(Buffer.from('version: 1.0.1\nsha512: tampered\n'), sig, publicKey), false);
  console.log('  [PASS] Ed25519 manifest signature creation & tamper rejection verified');

  // 6. Updater IPC, channels (stable default -> beta), and Ed25519 rejection on tampered remote manifest
  const handlers = new Map<string, (...args: any[]) => any>();
  const mockIpcMain = {
    handle(channel: string, fn: (...args: any[]) => any) {
      handlers.set(channel, fn);
    },
  };
  const mockWindow = {
    isDestroyed: () => false,
    webContents: { isDestroyed: () => false, send() {} },
  };
  const mockAutoUpdater = new MockAutoUpdater();
  let backupShouldFail = false;
  let remoteTampered = true;
  const configPath = path.join(testDir, 'updater-config.json');

  const controller = createUpdaterController({
    app: { getVersion: () => '1.0.0', isPackaged: true },
    ipcMain: mockIpcMain,
    autoUpdater: mockAutoUpdater,
    getMainWindow: () => mockWindow,
    publicKeyPem: publicKey,
    configPath,
    fetchBuffer: async (url: string) => {
      if (url.endsWith('.sig')) return Buffer.from(sig, 'utf8');
      return remoteTampered ? Buffer.from('tampered-manifest', 'utf8') : manifestBytes;
    },
    beforeInstall: async ({ currentVersion, availableVersion }: any) => {
      if (backupShouldFail) return { ok: false, error: 'Simulated disk full' };
      return createPreUpdateBackup(currentVersion, availableVersion);
    },
  });
  controller.registerIpc();

  assert.equal(controller.getState().channel, 'stable');
  assert.equal(mockAutoUpdater.channel, 'latest');
  assert.equal(mockAutoUpdater.allowPrerelease, false);
  assert.equal(controller.getState().manifestSigningEnabled, true);
  assert.deepEqual(
    [...handlers.keys()].sort(),
    ['updater:check', 'updater:get-state', 'updater:install', 'updater:postpone', 'updater:set-channel'],
  );

  // Tampered manifest is rejected before autoUpdater.checkForUpdates()
  const tamperedRes = await controller.checkForUpdates({ manual: true });
  assert.equal(tamperedRes.ok, false);
  assert.match(tamperedRes.error || '', /Update could not be verified\. Installation blocked\./);

  // Channel switching (stable -> beta -> stable)
  const betaState = await handlers.get('updater:set-channel')!({}, 'beta');
  assert.equal(betaState.channel, 'beta');
  assert.equal(mockAutoUpdater.channel, 'beta');
  assert.equal(mockAutoUpdater.allowPrerelease, true);
  await handlers.get('updater:set-channel')!({}, 'stable');
  assert.equal(mockAutoUpdater.channel, 'latest');
  assert.equal(mockAutoUpdater.allowPrerelease, false);
  console.log('  [PASS] Release channels & tampered remote manifest rejection verified');

  // 7. TOCTOU protection: mismatched version, path, url, size, hash, or file count aborts before downloadUpdate()
  remoteTampered = false;
  const toctouCases = [
    { version: '1.0.2', path: 'Water-Business-Manager-Setup-1.0.1.exe', files: [{ url: 'Water-Business-Manager-Setup-1.0.1.exe', sha512: 'abc123', size: 148000000 }] },
    { version: '1.0.1', path: 'evil.exe', files: [{ url: 'Water-Business-Manager-Setup-1.0.1.exe', sha512: 'abc123', size: 148000000 }] },
    { version: '1.0.1', path: 'Water-Business-Manager-Setup-1.0.1.exe', files: [{ url: 'https://evil.example/setup.exe', sha512: 'abc123', size: 148000000 }] },
    { version: '1.0.1', path: 'Water-Business-Manager-Setup-1.0.1.exe', files: [{ url: 'Water-Business-Manager-Setup-1.0.1.exe', sha512: 'abc123', size: 999 }] },
    { version: '1.0.1', path: 'Water-Business-Manager-Setup-1.0.1.exe', files: [{ url: 'Water-Business-Manager-Setup-1.0.1.exe', sha512: 'DIFFERENT_HASH', size: 148000000 }] },
    { version: '1.0.1', path: 'Water-Business-Manager-Setup-1.0.1.exe', files: [] },
  ];
  for (const badInfo of toctouCases) {
    mockAutoUpdater.nextCheckBehavior = async () => {
      mockAutoUpdater.emit('update-available', { version: '1.0.1' });
      return { updateInfo: badInfo };
    };
    const toctouRes = await controller.checkForUpdates({ manual: true });
    assert.equal(toctouRes.ok, false);
    assert.match(toctouRes.error || '', /Update could not be verified\. Installation blocked\./);
    assert.equal(mockAutoUpdater.downloadUpdateCalls, 0);
  }

  // Valid manifest + matching updateInfo -> downloadUpdate() -> downloaded -> postpone -> install
  mockAutoUpdater.nextCheckBehavior = async () => {
    mockAutoUpdater.emit('update-available', { version: '1.0.1' });
    return {
      updateInfo: {
        version: '1.0.1',
        path: 'Water-Business-Manager-Setup-1.0.1.exe',
        files: [{ url: 'Water-Business-Manager-Setup-1.0.1.exe', sha512: 'abc123', size: 148000000 }],
      },
    };
  };
  const okCheck = await controller.checkForUpdates({ manual: false });
  assert.equal(okCheck.ok, true);
  assert.equal(mockAutoUpdater.downloadUpdateCalls, 1);
  assert.equal(controller.getState().status, 'downloaded');

  const postponedState = await handlers.get('updater:postpone')!();
  assert.equal(postponedState.postponed, true);
  await controller.checkForUpdates({ manual: false });
  assert.equal(controller.getState().postponed, true);

  backupShouldFail = true;
  const abortedInstall = await handlers.get('updater:install')!();
  assert.equal(abortedInstall.ok, false);
  assert.equal(mockAutoUpdater.quitAndInstallCalls.length, 0);

  backupShouldFail = false;
  const okInstall = await handlers.get('updater:install')!();
  assert.equal(okInstall.ok, true);
  assert.equal(mockAutoUpdater.quitAndInstallCalls.length, 1);
  assert.deepEqual(mockAutoUpdater.quitAndInstallCalls[0], { isSilent: true, isForceRunAfter: true });
  console.log('  [PASS] Download, postpone, backup guard & restart-to-install verified');

  controller.dispose();

  // 8. Startup helpers: waitForServerReady, port-occupied fallback, and legacy userData migration
  const http = await import('node:http');
  const blocker = http.createServer((_req, res) => res.end('busy'));
  await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  const occupiedPort = (blocker.address() as { port: number }).port;

  const { startDesktopServer } = await import('../electron/server-entry.ts');
  const distDir = path.resolve('dist');
  const desktopHandle = await startDesktopServer(distDir, occupiedPort);
  try {
    assert.notEqual(desktopHandle.port, occupiedPort);
    const ready = await waitForServerReady(desktopHandle.url, 3000, 50);
    assert.equal(ready, true);
    const htmlRes = await fetch(desktopHandle.url);
    assert.equal(htmlRes.status, 200);
    const htmlText = await htmlRes.text();
    assert.match(htmlText, /Water Business Manager/i);
  } finally {
    await new Promise<void>((resolve) => desktopHandle.server.close(() => resolve()));
    await new Promise<void>((resolve) => blocker.close(() => resolve()));
  }

  await assert.rejects(
    () => waitForServerReady('http://127.0.0.1:1', 250, 50),
    /Embedded server failed readiness check/,
  );

  // Legacy userData migration: copies real SQLite DB non-destructively, never overwrites existing destination
  const legacyDir = path.join(testDir, 'legacy-react-example');
  const newUserDir = path.join(testDir, 'new-Water Business Manager');
  fs.mkdirSync(legacyDir, { recursive: true });
  createDatabaseBackup(path.join(legacyDir, 'wholesale-billing.db'));
  fs.writeFileSync(path.join(legacyDir, 'updater-config.json'), JSON.stringify({ channel: 'stable' }));

  const firstMig = migrateLegacyUserData({ userDataDir: newUserDir, legacyUserDataDir: legacyDir });
  assert.equal(firstMig.migrated, true);
  assert.ok(fs.existsSync(path.join(newUserDir, 'wholesale-billing.db')));
  assert.ok(fs.existsSync(path.join(legacyDir, 'wholesale-billing.db'))); // original preserved
  assert.ok(firstMig.backupCopy && fs.existsSync(firstMig.backupCopy));

  // Second run must NOT overwrite valid destination
  const secondMig = migrateLegacyUserData({ userDataDir: newUserDir, legacyUserDataDir: legacyDir });
  assert.equal(secondMig.migrated, false);
  assert.equal(secondMig.reason, 'destination-exists');
  console.log('  [PASS] Startup readiness, port-occupied fallback & non-destructive userData migration verified');

  console.log('\nALL UPDATER, SECURITY & RECOVERY TESTS PASSED!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
