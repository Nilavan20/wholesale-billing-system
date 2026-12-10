/**
 * Comprehensive Automated Upgrade, Migration, Backup & Updater Reliability Suite.
 *
 * Tests all customer upgrade paths using isolated temporary directories and
 * disposable SQLite databases (never touching production %APPDATA% or <repo>/data).
 *
 * Run with:
 *   npx tsx scripts/verify-upgrade.ts
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const require = createRequire(import.meta.url);
const {
  migrateLegacyUserData,
  inspectSqliteFileReadOnly,
} = require('../electron/startup-helpers.cjs');
const {
  createUpdaterController,
  formatUpdaterError,
  assertApprovedUpdateUrl,
} = require('../electron/updater.cjs');

const testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wbm-upgrade-suite-'));
const mainDbPath = path.join(testRoot, 'canonical-test', 'wholesale-billing.db');
process.env.DB_PATH = mainDbPath;

const {
  initDatabase,
  db,
  CURRENT_SCHEMA_VERSION,
  getSchemaVersion,
  runSchemaMigrations,
  createPreUpdateBackup,
  runDailyAutoBackup,
  stageDatabaseRestore,
  runPostUpdateHealthCheck,
  hashPin,
  closeAllDatabases,
} = await import('../src/server/db.ts');

function createRealisticV1Db(dbFilePath: string, shopName: string, keepWalOpen = false): DatabaseSync | null {
  fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
  const d = new DatabaseSync(dbFilePath);
  d.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE staff (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, name_ta TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL, pin_salt TEXT NOT NULL, pin_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1, failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until_ms INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE shop_details (
      id INTEGER PRIMARY KEY CHECK(id=1), name_en TEXT NOT NULL DEFAULT '', name_ta TEXT NOT NULL DEFAULT '',
      address_en TEXT NOT NULL DEFAULT '', address_ta TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '', tax_id TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE products (
      type_id TEXT PRIMARY KEY, sku TEXT NOT NULL, name_en TEXT NOT NULL, name_ta TEXT NOT NULL DEFAULT '',
      sold_by TEXT NOT NULL, selling_price_cents INTEGER NOT NULL, default_buying_cost_cents INTEGER,
      is_returnable INTEGER NOT NULL DEFAULT 0, stock_qty INTEGER NOT NULL DEFAULT 0,
      low_stock_threshold INTEGER NOT NULL DEFAULT 10, used_empties_count INTEGER,
      damaged_empties_count INTEGER, is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE stock_batches (
      id TEXT PRIMARY KEY, batch_number INTEGER NOT NULL DEFAULT 1, product_type_id TEXT NOT NULL,
      received_qty INTEGER NOT NULL, remaining_qty INTEGER NOT NULL, buying_cost_cents INTEGER NOT NULL,
      selling_price_cents INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '',
      created_by_id TEXT, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE stock_movements (
      id TEXT PRIMARY KEY, product_type_id TEXT NOT NULL, batch_id TEXT, batch_number INTEGER NOT NULL DEFAULT 0,
      movement_type TEXT NOT NULL, quantity_change INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '',
      staff_id TEXT, staff_name TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE customers (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, name_ta TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
      balance_cents INTEGER NOT NULL DEFAULT 0, credit_limit_cents INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE customer_can_holdings (
      customer_id TEXT NOT NULL, product_type_id TEXT NOT NULL, qty_held INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL, PRIMARY KEY (customer_id, product_type_id)
    );
    CREATE TABLE can_movements (
      id TEXT PRIMARY KEY, customer_id TEXT, product_type_id TEXT NOT NULL, movement_type TEXT NOT NULL,
      quantity INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', staff_id TEXT, staff_name TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE invoices (
      id TEXT PRIMARY KEY, invoice_number TEXT NOT NULL UNIQUE, customer_id TEXT NOT NULL,
      staff_id TEXT NOT NULL, staff_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
      cancel_reason TEXT, canceled_at TEXT, business_date_colombo TEXT NOT NULL,
      subtotal_cents INTEGER NOT NULL, discount_cents INTEGER NOT NULL DEFAULT 0,
      invoice_total_cents INTEGER NOT NULL, payment_method TEXT NOT NULL,
      tendered_cents INTEGER NOT NULL DEFAULT 0, invoice_paid_cents INTEGER NOT NULL DEFAULT 0,
      old_debt_applied_cents INTEGER NOT NULL DEFAULT 0, change_cents INTEGER NOT NULL DEFAULT 0,
      invoice_due_cents INTEGER NOT NULL DEFAULT 0, total_internal_cost_cents INTEGER NOT NULL DEFAULT 0,
      snapshot_json TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE payments (
      id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, invoice_id TEXT, amount_cents INTEGER NOT NULL,
      method TEXT NOT NULL, kind TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
      reversed_payment_id TEXT, staff_id TEXT NOT NULL, staff_name TEXT NOT NULL,
      business_date_colombo TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE goods_returns (id TEXT PRIMARY KEY, invoice_id TEXT NOT NULL, customer_id TEXT NOT NULL, product_type_id TEXT NOT NULL, quantity INTEGER NOT NULL, unit_price_cents INTEGER NOT NULL, credit_cents INTEGER NOT NULL, restocked INTEGER NOT NULL, reason TEXT NOT NULL, staff_id TEXT NOT NULL, staff_name TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE setup_requests (id TEXT PRIMARY KEY, product_name TEXT NOT NULL, request_type TEXT NOT NULL, requested_by_id TEXT NOT NULL, requested_by_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', resolved_by_id TEXT, resolved_at TEXT, created_at TEXT NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, staff_id TEXT NOT NULL, created_at TEXT NOT NULL, expires_at_ms INTEGER NOT NULL, revoked_at TEXT);
    CREATE TABLE idempotency_keys (key TEXT PRIMARY KEY, route TEXT NOT NULL, staff_id TEXT NOT NULL, payload_hash TEXT NOT NULL, status_code INTEGER NOT NULL, response_json TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE starter_slot_bindings (slot_key TEXT PRIMARY KEY, product_type_id TEXT NOT NULL UNIQUE, updated_at TEXT NOT NULL);
    CREATE TABLE audit_log (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, actor_id TEXT, actor_name TEXT NOT NULL, actor_role TEXT NOT NULL, action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, before_json TEXT, after_json TEXT, reason TEXT);
  `);

  const ts = '2026-12-06 10:00:00 +05:30';
  const { salt, hash } = hashPin('1234');
  d.prepare(`INSERT INTO app_meta (key, value) VALUES ('schema_version', '1'), ('trial_mode', '0')`).run();
  d.prepare(`INSERT INTO shop_details (id, name_en, phone, updated_at) VALUES (1, ?, '0771234567', ?)`).run(shopName, ts);
  d.prepare(`INSERT INTO staff (id, name, role, pin_salt, pin_hash, is_active, created_at, updated_at) VALUES ('STF-OWN', 'Owner One', 'owner', ?, ?, 1, ?, ?)`).run(salt, hash, ts, ts);
  d.prepare(`INSERT INTO products (type_id, sku, name_en, sold_by, selling_price_cents, default_buying_cost_cents, is_returnable, stock_qty, created_at, updated_at) VALUES ('PRD-19L', 'SKU-19L', '19 L Water Can', 'can', 35000, 15000, 1, 40, ?, ?)`).run(ts, ts);
  d.prepare(`INSERT INTO stock_batches (id, batch_number, product_type_id, received_qty, remaining_qty, buying_cost_cents, selling_price_cents, note, created_by_id, created_by_name, created_at) VALUES ('BAT-1', 1, 'PRD-19L', 40, 40, 15000, 35000, 'Init', 'STF-OWN', 'Owner One', ?)`).run(ts);
  d.prepare(`INSERT INTO customers (id, name, phone, balance_cents, credit_limit_cents, created_at, updated_at) VALUES ('CUST-1', 'Alpha Mart', '0771111111', 35000, 100000, ?, ?)`).run(ts, ts);
  d.prepare(`INSERT INTO invoices (id, invoice_number, customer_id, staff_id, staff_name, status, business_date_colombo, subtotal_cents, discount_cents, invoice_total_cents, payment_method, tendered_cents, invoice_paid_cents, invoice_due_cents, total_internal_cost_cents, snapshot_json, created_at) VALUES ('INV-1', 'INV-20261206-0001', 'CUST-1', 'STF-OWN', 'Owner One', 'active', '2026-12-06', 70000, 0, 70000, 'cash', 35000, 35000, 35000, 30000, '{}', ?)`).run(ts);
  d.prepare(`INSERT INTO payments (id, customer_id, invoice_id, amount_cents, method, kind, note, staff_id, staff_name, business_date_colombo, created_at) VALUES ('PAY-1', 'CUST-1', 'INV-1', 35000, 'cash', 'invoice_payment', 'Part pay', 'STF-OWN', 'Owner One', '2026-12-06', ?)`).run(ts);

  if (keepWalOpen) {
    return d;
  }
  d.close();
  return null;
}

try {
  console.log('Running Water Business Manager upgrade & data-preservation test suite...\n');

  // 1. Fresh install -> latest version + post-update health check
  initDatabase();
  assert.equal(getSchemaVersion(), CURRENT_SCHEMA_VERSION);
  const h0 = runPostUpdateHealthCheck();
  assert.equal(h0.ok, true);
  assert.equal(h0.integrityOk, true);
  assert.equal(h0.essentialTablesOk, true);
  console.log('  [PASS] Fresh install & post-update health check verified');

  // 2. Legacy react-example WAL database -> canonical Water Business Manager migration
  const migAppData1 = path.join(testRoot, 'mig-case-1');
  const legacyDir1 = path.join(migAppData1, 'react-example');
  const canonicalDir1 = path.join(migAppData1, 'Water Business Manager');
  const walHolder = createRealisticV1Db(path.join(legacyDir1, 'wholesale-billing.db'), 'Legacy Springs Shop', true);
  // Write an extra uncheckpointed WAL record while connection is open
  walHolder!.prepare(`INSERT INTO customers (id, name, phone, balance_cents, credit_limit_cents, created_at, updated_at) VALUES ('CUST-WAL', 'WAL Customer', '0772222222', 15000, 50000, '2026-12-06 10:05:00 +05:30', '2026-12-06 10:05:00 +05:30')`).run();

  const migRes1 = migrateLegacyUserData({
    userDataDir: canonicalDir1,
    legacyUserDataDir: legacyDir1,
    appDataDir: migAppData1,
  });
  walHolder!.close();

  assert.equal(migRes1.migrated, true);
  assert.equal(migRes1.recordCounts.customers, 2, 'WAL-resident customer MUST be preserved during legacy migration');
  assert.equal(migRes1.recordCounts.invoices, 1);
  assert.equal(migRes1.recordCounts.payments, 1);
  assert.equal(fs.existsSync(path.join(legacyDir1, 'wholesale-billing.db')), true, 'Original legacy DB must stay untouched');
  const canonicalCheck = inspectSqliteFileReadOnly(path.join(canonicalDir1, 'wholesale-billing.db'));
  assert.equal(canonicalCheck.valid, true);
  assert.equal(canonicalCheck.shopName, 'Legacy Springs Shop');
  console.log('  [PASS] Legacy WAL database -> canonical migration preserves all WAL records & original file');

  // 3. Both legacy and canonical present -> NEVER overwrite canonical
  const migAppData2 = path.join(testRoot, 'mig-case-2');
  const legacyDir2 = path.join(migAppData2, 'react-example');
  const canonicalDir2 = path.join(migAppData2, 'Water Business Manager');
  createRealisticV1Db(path.join(legacyDir2, 'wholesale-billing.db'), 'Old Wrong Shop');
  createRealisticV1Db(path.join(canonicalDir2, 'wholesale-billing.db'), 'Authoritative Real Shop');

  const migRes2 = migrateLegacyUserData({
    userDataDir: canonicalDir2,
    legacyUserDataDir: legacyDir2,
    appDataDir: migAppData2,
  });
  assert.equal(migRes2.migrated, false);
  assert.equal(migRes2.reason, 'destination-exists');
  assert.equal(inspectSqliteFileReadOnly(path.join(canonicalDir2, 'wholesale-billing.db')).shopName, 'Authoritative Real Shop');
  console.log('  [PASS] Existing canonical database is never overwritten when legacy DB also exists');

  // 4. Multiple conflicting legacy DBs -> stop cleanly (recoveryRequired=true)
  const migAppData3 = path.join(testRoot, 'mig-case-3');
  createRealisticV1Db(path.join(migAppData3, 'react-example', 'wholesale-billing.db'), 'Shop A');
  createRealisticV1Db(path.join(migAppData3, 'water-business-manager', 'wholesale-billing.db'), 'Shop B');
  const migRes3 = migrateLegacyUserData({
    userDataDir: path.join(migAppData3, 'Water Business Manager'),
    appDataDir: migAppData3,
  });
  assert.equal(migRes3.migrated, false);
  assert.equal(migRes3.recoveryRequired, true);
  assert.equal(migRes3.reason, 'ambiguous-legacy-databases');
  console.log('  [PASS] Ambiguous multi-legacy databases halt safely with recoveryRequired=true');

  // 5. Corrupted canonical DB -> stop cleanly (recoveryRequired=true)
  const migAppData4 = path.join(testRoot, 'mig-case-4');
  const corruptCanon = path.join(migAppData4, 'Water Business Manager', 'wholesale-billing.db');
  fs.mkdirSync(path.dirname(corruptCanon), { recursive: true });
  fs.writeFileSync(corruptCanon, 'NOT A VALID SQLITE FILE');
  const migRes4 = migrateLegacyUserData({
    userDataDir: path.join(migAppData4, 'Water Business Manager'),
    appDataDir: migAppData4,
  });
  assert.equal(migRes4.migrated, false);
  assert.equal(migRes4.recoveryRequired, true);
  assert.equal(migRes4.reason, 'canonical-corrupted');
  console.log('  [PASS] Corrupted canonical database halts safely instead of resetting to empty');

  // 6. Seed real business data into mainDb, test pre-update backup, daily backup, repeated migrations & unsupported schema
  const { salt, hash } = hashPin('1234');
  const ts = '2026-12-08 09:00:00 +05:30';
  db.prepare(`UPDATE shop_details SET name_en = 'Upgrade Verify Shop' WHERE id = 1`).run();
  db.prepare(`INSERT INTO staff (id, name, role, pin_salt, pin_hash, is_active, onboarding_completed, created_at, updated_at) VALUES ('STF-U1', 'Owner', 'owner', ?, ?, 1, 1, ?, ?)`).run(salt, hash, ts, ts);
  db.prepare(`INSERT INTO products (type_id, sku, name_en, sold_by, selling_price_cents, default_buying_cost_cents, is_returnable, stock_qty, created_at, updated_at) VALUES ('PRD-U1', 'SKU-U1', '19 L Can', 'can', 35000, 15000, 1, 30, ?, ?)`).run(ts, ts);
  db.prepare(`INSERT INTO customers (id, name, phone, balance_cents, credit_limit_cents, created_at, updated_at) VALUES ('CUST-U1', 'Customer U1', '0770000000', 25000, 100000, ?, ?)`).run(ts, ts);

  const preUpd = createPreUpdateBackup('1.0.2', '1.0.3');
  assert.equal(preUpd.ok, true);
  assert.ok(preUpd.path && fs.existsSync(preUpd.path));

  const dailyPath = runDailyAutoBackup(7);
  assert.ok(dailyPath && fs.existsSync(dailyPath), 'Daily auto backup must run on initialized shops');

  // Repeated migration is idempotent
  const verAgain = runSchemaMigrations();
  assert.equal(verAgain, CURRENT_SCHEMA_VERSION);

  // Unsupported newer schema version stops safely
  db.prepare(`INSERT OR REPLACE INTO app_meta (key, value) VALUES ('schema_version', '999')`).run();
  assert.throws(() => runSchemaMigrations(), /ERR_UNSUPPORTED_SCHEMA_VERSION/);
  db.prepare(`INSERT OR REPLACE INTO app_meta (key, value) VALUES ('schema_version', ?)`).run(String(CURRENT_SCHEMA_VERSION));

  // Corrupt restore file rejected
  const corruptBackupName = 'corrupt-test.db';
  fs.writeFileSync(path.join(path.dirname(mainDbPath), 'backups', corruptBackupName), 'corrupt');
  const badRestore = stageDatabaseRestore(corruptBackupName);
  assert.equal(badRestore.ok, false);
  console.log('  [PASS] Pre-update backup, daily auto-backup, idempotent migration, unsupported schema guard & corrupt restore block verified');

  // 7. Updater error classification, approved host validation & interrupted/offline check
  assert.equal(
    formatUpdaterError(new Error('net::ERR_CONNECTION_RESET')),
    'Update failed because the internet connection was interrupted. Working offline normally.',
  );
  assert.equal(
    formatUpdaterError(new Error('ERR_MANIFEST_SIGNATURE_INVALID: tampered')),
    'Update could not be verified. Installation blocked.',
  );
  assert.equal(
    formatUpdaterError(new Error('HTTP 401 unauthorized')),
    'Update server rejected access (authentication required).',
  );
  assert.equal(
    formatUpdaterError(new Error('ENOSPC: no space left on device')),
    'Update failed because there is not enough free disk space.',
  );
  assert.doesNotThrow(() => assertApprovedUpdateUrl('https://github.com/Nilavan20/wholesale-billing-system/releases/latest/download/latest.yml'));
  assert.throws(() => assertApprovedUpdateUrl('http://github.com/Nilavan20/x'), /ERR_UNAPPROVED_UPDATE_HOST/);
  assert.throws(() => assertApprovedUpdateUrl('https://evil.example.com/latest.yml'), /ERR_UNAPPROVED_UPDATE_HOST/);

  const offlineCtrl = createUpdaterController({
    app: { isPackaged: true, getVersion: () => '1.0.2', getPath: () => testRoot },
    ipcMain: { handle: () => {} },
    autoUpdater: { on: () => {}, checkForUpdates: async () => ({}), quitAndInstall: () => {} },
    getMainWindow: () => null,
    fetchBuffer: async () => {
      throw new Error('net::ERR_CONNECTION_RESET');
    },
    configPath: path.join(testRoot, 'updater-config.json'),
  });
  const offRes = await offlineCtrl.checkForUpdates({ manual: true });
  assert.equal(offRes.ok, false);
  assert.equal(
    offRes.error,
    'Update failed because the internet connection was interrupted. Working offline normally.',
  );
  console.log('  [PASS] Updater error classification, host allowlist, and interrupted-network handling verified');

  console.log('\nALL UPGRADE, MIGRATION & PRESERVATION TESTS PASSED!');
} finally {
  closeAllDatabases();
  try {
    fs.rmSync(testRoot, { recursive: true, force: true });
  } catch {
    // ignore cleanup error on Windows
  }
}
