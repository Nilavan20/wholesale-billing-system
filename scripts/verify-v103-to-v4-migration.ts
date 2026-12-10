/**
 * Stage 3.2: Verify Real v1.0.3 (schema v2) Database Migration to Current Stage 3 Build (schema v4)
 * using the packaged `release/win-unpacked/Water Business Manager.exe` in an isolated workspace.
 *
 * Run with:
 *   npx tsx scripts/verify-v103-to-v4-migration.ts
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SOURCE_V103_BACKUP =
  'C:\\Users\\LOQ\\.gemini\\antigravity\\brain\\ea5141fd-1ab6-484a-be9e-f1657dfbe69e\\scratch\\stage32-backup\\v103-source-backup.db';
const PACKAGED_EXE = path.resolve('release', 'win-unpacked', 'Water Business Manager.exe');

if (!fs.existsSync(SOURCE_V103_BACKUP)) {
  const installedV103Db = path.join(process.env.APPDATA || '', 'Water Business Manager', 'wholesale-billing.db');
  assert.ok(fs.existsSync(installedV103Db), `Missing installed v1.0.3 DB at ${installedV103Db}`);
  fs.mkdirSync(path.dirname(SOURCE_V103_BACKUP), { recursive: true });
  const srcDb = new DatabaseSync(installedV103Db);
  srcDb.exec(`VACUUM INTO '${SOURCE_V103_BACKUP.replace(/'/g, "''")}';`);
  srcDb.close();
}
assert.ok(fs.existsSync(SOURCE_V103_BACKUP), `Missing v1.0.3 backup at ${SOURCE_V103_BACKUP}`);
assert.ok(fs.existsSync(PACKAGED_EXE), `Missing packaged EXE at ${PACKAGED_EXE}`);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wbm-stage32-'));
const isolatedWorkspace = path.join(tmpRoot, 'isolated-v103-upgrade');
fs.mkdirSync(isolatedWorkspace, { recursive: true });
const testDbPath = path.join(isolatedWorkspace, 'wholesale-billing.db');

async function waitForHealth(baseUrl: string, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/api/health`);
}

async function apiReq(baseUrl: string, route: string, method = 'GET', body?: unknown, token?: string) {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}/api${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function captureLogicalSnapshot(dbFile: string) {
  const rdb = new DatabaseSync(dbFile, { readOnly: true });
  try {
    const integrity = (rdb.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check;
    const fkViolations = rdb.prepare('PRAGMA foreign_key_check').all();
    const svRow = rdb.prepare("SELECT value FROM app_meta WHERE key = 'schema_version'").get() as { value?: string } | undefined;
    const tables = (
      rdb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>
    ).map((r) => r.name);
    const counts: Record<string, number> = {};
    for (const t of tables) {
      counts[t] = Number((rdb.prepare(`SELECT COUNT(*) AS c FROM "${t}"`).get() as { c: number }).c ?? 0);
    }
    const staff = rdb.prepare('SELECT id, name, role, is_active FROM staff ORDER BY id').all();
    const shop = rdb.prepare('SELECT id, name_en, address_en, phone FROM shop_details WHERE id = 1').get();
    const products = rdb.prepare('SELECT type_id, sku, name_en, selling_price_cents, stock_qty FROM products ORDER BY type_id').all();
    const stockBatches = rdb.prepare('SELECT id, product_type_id, received_qty, remaining_qty, buying_cost_cents FROM stock_batches ORDER BY id').all();
    const stockMovements = rdb.prepare('SELECT id, product_type_id, movement_type, quantity_change FROM stock_movements ORDER BY id').all();
    const customers = rdb.prepare('SELECT id, name, balance_cents, credit_limit_cents FROM customers ORDER BY id').all();
    const invoices = rdb.prepare('SELECT id, invoice_number, customer_id, status, invoice_total_cents, invoice_paid_cents, invoice_due_cents FROM invoices ORDER BY id').all();
    const payments = rdb.prepare('SELECT id, customer_id, invoice_id, amount_cents, method, kind FROM payments ORDER BY id').all();
    const goodsReturns = rdb.prepare('SELECT id, invoice_id, product_type_id, qty_returned, credit_cents FROM goods_returns ORDER BY id').all();
    const auditCount = counts.audit_log ?? 0;

    return {
      integrity,
      fkViolationCount: fkViolations.length,
      schemaVersion: Number(svRow?.value ?? 0),
      tables,
      counts,
      staff,
      shop,
      products,
      stockBatches,
      stockMovements,
      customers,
      invoices,
      payments,
      goodsReturns,
      auditCount,
    };
  } finally {
    rdb.close();
  }
}

async function launchPackagedExe(userDataDir: string) {
  const cleanEnv: Record<string, string | undefined> = { ...process.env, WBM_USER_DATA_DIR: userDataDir };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  const proc = spawn(PACKAGED_EXE, [], {
    env: cleanEnv as NodeJS.ProcessEnv,
    stdio: 'ignore',
    windowsHide: true,
  });
  const baseUrl = 'http://127.0.0.1:3000';
  await waitForHealth(baseUrl, 25000);
  return { proc, baseUrl };
}

async function closeProc(proc: ReturnType<typeof spawn>) {
  const p = new Promise((resolve) => proc.once('exit', resolve));
  try {
    proc.kill();
  } catch {}
  await Promise.race([p, new Promise((r) => setTimeout(r, 5000))]);
}

try {
  console.log('Running Stage 3.2 Real v1.0.3 (v2) -> Stage 3 (v4) Migration Verification...\n');

  // 1. Copy real v1.0.3 backup to isolated workspace and add an employee account if missing
  fs.copyFileSync(SOURCE_V103_BACKUP, testDbPath);
  {
    const prepDb = new DatabaseSync(testDbPath);
    const empCount = Number((prepDb.prepare("SELECT COUNT(*) AS c FROM staff WHERE role = 'employee'").get() as { c: number }).c ?? 0);
    if (empCount === 0) {
      // Seed realistic employee account in v2 DB before migration
      const ts = '2026-12-10 15:10:00 +05:30';
      prepDb.prepare(
        `INSERT INTO staff (id, name, name_ta, role, pin_salt, pin_hash, is_active, failed_attempts, locked_until_ms, onboarding_completed, created_at, updated_at)
         VALUES ('STF-EMP-V103', 'Cashier V103', '', 'employee', 'salt', 'hash', 1, 0, NULL, 1, ?, ?)`,
      ).run(ts, ts);
    }
    prepDb.close();
  }

  const preSnap = captureLogicalSnapshot(testDbPath);
  assert.equal(preSnap.integrity, 'ok');
  assert.equal(preSnap.schemaVersion, 2);
  assert.ok(preSnap.staff.length >= 2);
  assert.ok(preSnap.products.length >= 2);
  assert.ok(preSnap.customers.length >= 2);
  assert.ok(preSnap.invoices.length >= 2);
  assert.ok(preSnap.payments.length >= 2);
  assert.ok(preSnap.goodsReturns.length >= 1);
  console.log(`  [PASS] 1. Pre-migration v1.0.3 snapshot captured (schema v${preSnap.schemaVersion}, invoices=${preSnap.invoices.length}, payments=${preSnap.payments.length}, returns=${preSnap.goodsReturns.length})`);

  // 2. Launch packaged Stage 3 win-unpacked EXE against isolated workspace -> triggers v2 -> v4 migration
  const app1 = await launchPackagedExe(isolatedWorkspace);
  const deep1 = await (await fetch(`${app1.baseUrl}/api/health/deep`)).json();
  assert.equal(deep1.ok, true);
  assert.equal(deep1.integrityOk, true);
  assert.equal(deep1.schemaVersion, 4);

  // Usability: log in with original Owner account (1234), inspect products, customers, invoices
  const login1 = await apiReq(app1.baseUrl, '/auth/login', 'POST', { pin: '1234', role: 'owner' });
  assert.equal(login1.status, 200);
  const tok1 = login1.json.access_token as string;

  const bizInfo1 = await apiReq(app1.baseUrl, '/businesses', 'GET');
  assert.equal(bizInfo1.status, 200);
  assert.equal(bizInfo1.json.businesses.length, 1);
  const businessId = bizInfo1.json.activeBusinessId as string;
  const deviceId = bizInfo1.json.deviceId as string;
  assert.match(businessId, /^[0-9a-f-]{36}$/i);
  assert.match(deviceId, /^[0-9a-f-]{36}$/i);

  const migratedDbPath = path.join(isolatedWorkspace, 'businesses', businessId, 'wholesale-billing.db');
  assert.ok(fs.existsSync(migratedDbPath), `Expected migrated DB at ${migratedDbPath}`);

  // Verify products, customers, invoices via API
  const prodsApi = await apiReq(app1.baseUrl, '/products/list', 'GET', undefined, tok1);
  const custsApi = await apiReq(app1.baseUrl, '/customers/list', 'GET', undefined, tok1);
  const invsApi = await apiReq(app1.baseUrl, '/invoices/list', 'GET', undefined, tok1);
  const prodList = Array.isArray(prodsApi.json) ? prodsApi.json : prodsApi.json.products;
  const custList = Array.isArray(custsApi.json) ? custsApi.json : custsApi.json.customers;
  const invList = Array.isArray(invsApi.json) ? invsApi.json : invsApi.json.invoices;
  assert.equal(prodList.length, preSnap.products.length);
  assert.equal(custList.length, preSnap.customers.length);
  assert.equal(invList.length, preSnap.invoices.length);

  // Capture post-migration snapshot BEFORE new operations and compare against preSnap
  const postMigSnap = captureLogicalSnapshot(migratedDbPath);
  assert.equal(postMigSnap.integrity, 'ok');
  assert.equal(postMigSnap.fkViolationCount, 0);
  assert.equal(postMigSnap.schemaVersion, 4);
  assert.deepEqual(postMigSnap.staff, preSnap.staff);
  assert.deepEqual(postMigSnap.shop, preSnap.shop);
  assert.deepEqual(postMigSnap.products, preSnap.products);
  assert.deepEqual(postMigSnap.stockBatches, preSnap.stockBatches);
  assert.deepEqual(postMigSnap.stockMovements, preSnap.stockMovements);
  assert.deepEqual(postMigSnap.customers, preSnap.customers);
  assert.deepEqual(postMigSnap.invoices, preSnap.invoices);
  assert.deepEqual(postMigSnap.payments, preSnap.payments);
  assert.deepEqual(postMigSnap.goodsReturns, preSnap.goodsReturns);
  assert.equal(postMigSnap.auditCount, preSnap.auditCount);
  console.log('  [PASS] 2. Packaged EXE migrated v2 -> v4 cleanly; all records, balances, stock & invoice numbers match 100%');

  // Create 1 new invoice + 1 new payment, restart packaged EXE, verify persistence & atomic outbox
  const targetCust = custList.find((c: any) => c.name === 'UPGRADE CUSTOMER B') || custList[0];
  const targetProd = prodList.find((p: any) => p.name === 'TEST WATER 19L') || prodList[0];
  const newInv = await apiReq(
    app1.baseUrl,
    '/sales/create',
    'POST',
    {
      customer_id: targetCust.id,
      payment_type: 'credit',
      payment_method: 'cash',
      cash_received: 0,
      items: [{ type_id: targetProd.type_id, quantity: 1 }],
    },
    tok1,
  );
  assert.equal(newInv.status, 201);
  assert.match(newInv.json.receipt.invoice_number, /^INV-\d{8}-[0-9A-F]{32}-\d{4}$/);

  const newPay = await apiReq(
    app1.baseUrl,
    '/payments/receive',
    'POST',
    { customer_id: targetCust.id, amount: 50, payment_method: 'cash', notes: 'Stage 3.2 usability payment' },
    tok1,
  );
  assert.equal(newPay.status, 201);

  await closeProc(app1.proc);

  // Restart packaged EXE and verify persistence + permanent device ID + atomic outbox
  const app2 = await launchPackagedExe(isolatedWorkspace);
  const bizInfo2 = await apiReq(app2.baseUrl, '/businesses', 'GET');
  assert.equal(bizInfo2.json.deviceId, deviceId, 'Device ID must be preserved across restart');
  assert.equal(bizInfo2.json.activeBusinessId, businessId);

  const login2 = await apiReq(app2.baseUrl, '/auth/login', 'POST', { pin: '1234', role: 'owner' });
  assert.equal(login2.status, 200);
  const syncSt = await apiReq(app2.baseUrl, '/sync/local-status', 'GET', undefined, login2.json.access_token);
  assert.equal(syncSt.status, 200);
  assert.equal(syncSt.json.pendingCount, 2, 'Both new invoice and payment must be in sync_outbox');

  const invsAfterRestart = await apiReq(app2.baseUrl, '/invoices/list', 'GET', undefined, login2.json.access_token);
  const invRowsAfter = Array.isArray(invsAfterRestart.json) ? invsAfterRestart.json : invsAfterRestart.json.invoices;
  assert.equal(invRowsAfter.length, preSnap.invoices.length + 1);
  await closeProc(app2.proc);

  // Inspect schema_migrations, sync_state, sync_outbox, sync_conflicts directly
  {
    const mdb = new DatabaseSync(migratedDbPath, { readOnly: true });
    const migs = mdb.prepare('SELECT version, name, integrity_ok FROM schema_migrations ORDER BY version').all() as Array<{ version: number; name: string; integrity_ok: number }>;
    assert.ok(migs.some((m) => m.version === 3 && m.name === 'multi-business-and-sync-prep-v3' && m.integrity_ok === 1));
    assert.ok(migs.some((m) => m.version === 4 && m.name === 'sync-foundation-v4' && m.integrity_ok === 1));
    const syncState = mdb.prepare('SELECT * FROM sync_state').get() as Record<string, unknown>;
    assert.equal(syncState.business_id, businessId);
    assert.equal(syncState.device_id, deviceId);
    const outboxOps = (mdb.prepare('SELECT operation_type FROM sync_outbox ORDER BY seq').all() as Array<{ operation_type: string }>).map((r) => r.operation_type);
    assert.deepEqual(outboxOps, ['INVOICE_CREATED', 'PAYMENT_RECEIVED']);
    assert.equal((mdb.prepare('SELECT COUNT(*) AS c FROM sync_conflicts').get() as { c: number }).c, 0);
    assert.equal((mdb.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check, 'ok');
    assert.equal(mdb.prepare('PRAGMA foreign_key_check').all().length, 0);
    mdb.close();
  }
  console.log('  [PASS] 3. Post-migration usability, restart persistence, schema_migrations (v3, v4), sync_state & atomic outbox verified');

  // 3. Migration safety tests (idempotency, corrupt DB, unsupported version, failed migration rollback)
  process.env.WBM_WORKSPACES_DIR = path.join(tmpRoot, 'safety-tests');
  const { closeAllDatabases, CURRENT_SCHEMA_VERSION, db, getSchemaVersion, initDatabase, runSchemaMigrations } = await import(
    '../src/server/db.ts'
  );
  initDatabase();
  assert.equal(getSchemaVersion(), CURRENT_SCHEMA_VERSION);
  assert.equal(runSchemaMigrations(), CURRENT_SCHEMA_VERSION, 'Repeated migration must be idempotent');

  // Unsupported future schema version
  db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('schema_version', '999')").run();
  assert.throws(() => runSchemaMigrations(), /ERR_UNSUPPORTED_SCHEMA_VERSION/);
  db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('schema_version', ?)").run(String(CURRENT_SCHEMA_VERSION));

  // Failed v5 migration rolls back cleanly without altering schema_version or data
  db.prepare("INSERT INTO shop_details (id, name_en) VALUES (1, 'Rollback Safe') ON CONFLICT(id) DO UPDATE SET name_en = 'Rollback Safe'").run();
  assert.throws(
    () =>
      runSchemaMigrations([
        {
          version: 5,
          name: 'failing-v5',
          up: () => {
            db.prepare("UPDATE shop_details SET name_en = 'CORRUPTED BY FAILED MIG' WHERE id = 1").run();
            throw new Error('Simulated migration failure');
          },
        },
      ]),
    /Simulated migration failure/,
  );
  assert.equal(getSchemaVersion(), CURRENT_SCHEMA_VERSION, 'Failed migration must roll back schema_version');
  assert.equal(
    (db.prepare('SELECT name_en FROM shop_details WHERE id = 1').get() as { name_en: string }).name_en,
    'Rollback Safe',
    'Failed migration must roll back business changes',
  );
  closeAllDatabases();

  // Corrupt DB halts safely
  const corruptDir = path.join(tmpRoot, 'corrupt-db-test');
  fs.mkdirSync(corruptDir, { recursive: true });
  fs.writeFileSync(path.join(corruptDir, 'wholesale-billing.db'), 'INVALID SQLITE BYTES');
  process.env.WBM_WORKSPACES_DIR = corruptDir;
  assert.throws(() => initDatabase(), /ERR_DB_INTEGRITY_FAILED/);
  closeAllDatabases();
  console.log('  [PASS] 4. Idempotency, unsupported schema guard, rollback on failed migration & corrupt DB halt verified');

  console.log('\nALL STAGE 3.2 REAL v1.0.3 -> v4 MIGRATION TESTS PASSED!');
} finally {
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    // ignore
  }
}
