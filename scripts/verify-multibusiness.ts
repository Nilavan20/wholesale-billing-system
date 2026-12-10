/**
 * Stage 2 Multi-Business Workspace, Isolation & v1.0.3 Migration Test Suite.
 *
 * Run with:
 *   npx tsx scripts/verify-multibusiness.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wbm-multibiz-'));
const workspaceDir = path.join(tmpRoot, 'workspace-fresh');
process.env.WBM_WORKSPACES_DIR = workspaceDir;

const {
  closeAllDatabases,
  CURRENT_SCHEMA_VERSION,
  db,
  getActiveDbFile,
  getSchemaVersion,
  hashPin,
  initDatabase,
} = await import('../src/server/db.ts');
const {
  getActiveBusinessId,
  getDeviceId,
  listBusinesses,
  listUserBusinessMappings,
} = await import('../src/server/registry.ts');
const { createApiRouter } = await import('../src/server/routes.ts');

async function req(
  baseUrl: string,
  route: string,
  method = 'GET',
  body?: unknown,
  token?: string,
): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function startTestServer() {
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter());
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  return { server, baseUrl: `http://127.0.0.1:${port}/api` };
}

try {
  console.log('Running Stage 2 Multi-Business Workspace & Migration tests...\n');

  // 1. Fresh installation & Business A creation
  initDatabase();
  assert.equal(getSchemaVersion(), CURRENT_SCHEMA_VERSION);
  assert.ok(fs.existsSync(path.join(workspaceDir, 'device-registry.db')), 'device-registry.db must exist');
  const deviceId1 = getDeviceId();
  assert.match(deviceId1, /^[0-9a-f-]{36}$/i);

  let srv = await startTestServer();
  const status0 = await req(srv.baseUrl, '/auth/status');
  assert.equal(status0.status, 200);
  assert.equal(status0.json.initialized, false);
  assert.equal(status0.json.deviceId, deviceId1);

  const bootA = await req(srv.baseUrl, '/auth/bootstrap-owner', 'POST', {
    ownerName: 'Owner Alpha',
    shopNameEn: 'Alpha Water Co',
    pin: '1111',
  });
  assert.equal(bootA.status, 201);
  const tokenA = bootA.json.access_token as string;
  const bizAId = getActiveBusinessId()!;
  assert.match(bizAId, /^[0-9a-f-]{36}$/i);
  assert.ok(
    fs.existsSync(path.join(workspaceDir, 'businesses', bizAId, 'wholesale-billing.db')),
    'Business A must have its own SQLite DB',
  );
  console.log('  [PASS] 1. Fresh installation & Business A creation verified');

  // 2. Staff roles (Manager & Employee) in Business A + identical product/customer & invoice in Business A
  const mgrA = await req(
    srv.baseUrl,
    '/staff',
    'POST',
    { name: 'Manager A', role: 'manager', pin: '2222' },
    tokenA,
  );
  assert.equal(mgrA.status, 201);
  const empA = await req(
    srv.baseUrl,
    '/staff',
    'POST',
    { name: 'Cashier A', role: 'employee', pin: '3333' },
    tokenA,
  );
  assert.equal(empA.status, 201);

  const empALogin = await req(srv.baseUrl, '/auth/login', 'POST', { pin: '3333', staffId: empA.json.id });
  assert.equal(empALogin.status, 200);
  const empAToken = empALogin.json.access_token as string;
  // Employee cannot access owner-only /staff
  const empForbidden = await req(srv.baseUrl, '/staff', 'GET', undefined, empAToken);
  assert.equal(empForbidden.status, 403);

  const prodA = await req(
    srv.baseUrl,
    '/products/create',
    'POST',
    { name: '19 L Water Can', sku: 'CAN-19L', unit: 'can', selling_price: 350, buying_price: 150, opening_qty: 40 },
    tokenA,
  );
  assert.equal(prodA.status, 201);
  const custA = await req(
    srv.baseUrl,
    '/customers/create',
    'POST',
    { name: 'Ravi Stores', phone: '0771111111', credit_limit: 5000 },
    tokenA,
  );
  assert.equal(custA.status, 201);
  const invA = await req(
    srv.baseUrl,
    '/sales/create',
    'POST',
    {
      customer_id: custA.json.id,
      payment_type: 'cash',
      payment_method: 'cash',
      cash_received: 700,
      items: [{ type_id: prodA.json.type_id, quantity: 2 }],
    },
    tokenA,
  );
  assert.equal(invA.status, 201);
  console.log('  [PASS] 2. Business A roles, product, customer & invoice verified');

  // 3. Create Business B & verify strict cross-business isolation
  const createB = await req(srv.baseUrl, '/businesses/create', 'POST', {
    nameEn: 'Beta Water Co',
    ownerName: 'Owner Beta',
    pin: '4444',
  });
  assert.equal(createB.status, 201, `createB failed: ${JSON.stringify(createB.json)}`);
  const tokenB = createB.json.access_token as string;
  const bizBId = createB.json.business.businessId as string;
  assert.notEqual(bizBId, bizAId);
  assert.ok(
    fs.existsSync(path.join(workspaceDir, 'businesses', bizBId, 'wholesale-billing.db')),
    'Business B must have its own SQLite DB',
  );
  assert.equal(listBusinesses().length, 2);

  // Old Business A token MUST be rejected when Business B is active!
  const crossAccess = await req(srv.baseUrl, '/products/list', 'GET', undefined, tokenA);
  assert.equal(crossAccess.status, 401, 'Business A session token must NOT work in Business B');

  // Business B must have 0 products, 0 customers, 0 invoices
  const prodsB0 = await req(srv.baseUrl, '/products/list', 'GET', undefined, tokenB);
  assert.equal((Array.isArray(prodsB0.json) ? prodsB0.json : prodsB0.json.products).length, 0);

  // Identical product/customer names in Business B with different prices/balances
  const prodB = await req(
    srv.baseUrl,
    '/products/create',
    'POST',
    { name: '19 L Water Can', sku: 'CAN-19L', unit: 'can', selling_price: 420, buying_price: 200, opening_qty: 15 },
    tokenB,
  );
  assert.equal(prodB.status, 201);
  const custB = await req(
    srv.baseUrl,
    '/customers/create',
    'POST',
    { name: 'Ravi Stores', phone: '0772222222', credit_limit: 2000 },
    tokenB,
  );
  assert.equal(custB.status, 201);
  const invB = await req(
    srv.baseUrl,
    '/sales/create',
    'POST',
    {
      customer_id: custB.json.id,
      payment_type: 'credit',
      payment_method: 'cash',
      cash_received: 0,
      items: [{ type_id: prodB.json.type_id, quantity: 1 }],
    },
    tokenB,
  );
  assert.equal(invB.status, 201);
  console.log('  [PASS] 3. Business B isolation, identical names & separate invoices verified');

  // 4. Tutorial isolation inside Business B does not affect Business A or Business B real records
  const tutStart = await req(srv.baseUrl, '/tutorial/start', 'POST', {}, tokenB);
  assert.equal(tutStart.status, 200);
  assert.ok(fs.existsSync(`${getActiveDbFile()}.tutorial`));
  const tutProds = await req(srv.baseUrl, '/products/list', 'GET', undefined, tokenB);
  assert.equal((Array.isArray(tutProds.json) ? tutProds.json : tutProds.json.products).length, 0);
  const tutClean = await req(srv.baseUrl, '/tutorial/cleanup', 'POST', {}, tokenB);
  assert.equal(tutClean.status, 200);
  assert.equal(fs.existsSync(`${getActiveDbFile()}.tutorial`), false);
  console.log('  [PASS] 4. Tutorial isolation within active business verified');

  // 5. Restart persistence (active_business_id & device_id preserved)
  srv.server.close();
  closeAllDatabases();
  initDatabase();
  assert.equal(getDeviceId(), deviceId1, 'Device ID must persist across restarts');
  assert.equal(getActiveBusinessId(), bizBId, 'Selected active business must persist across restarts');
  srv = await startTestServer();
  const statusAfterRestart = await req(srv.baseUrl, '/auth/status');
  assert.equal(statusAfterRestart.json.shopNameEn, 'Beta Water Co');
  assert.equal(statusAfterRestart.json.businesses.length, 2);

  // Switch back to Business A and confirm its exact stock (40 - 2 = 38) & 1 invoice
  const swA = await req(srv.baseUrl, '/businesses/switch', 'POST', { businessId: bizAId });
  assert.equal(swA.status, 200);
  const loginA2 = await req(srv.baseUrl, '/auth/login', 'POST', { pin: '1111', role: 'owner' });
  assert.equal(loginA2.status, 200);
  const prodsA2 = await req(srv.baseUrl, '/products/list', 'GET', undefined, loginA2.json.access_token);
  const listA2 = Array.isArray(prodsA2.json) ? prodsA2.json : prodsA2.json.products;
  assert.equal(listA2.length, 1);
  assert.equal(listA2[0].stock, 38);
  assert.ok(listUserBusinessMappings(bizAId).length >= 3);
  console.log('  [PASS] 5. Restart persistence & switching back to Business A verified');

  srv.server.close();
  closeAllDatabases();

  // 6. Existing v1.0.3 single-DB migration & preservation + rollback backup
  const migDir = path.join(tmpRoot, 'workspace-v103-migration');
  fs.mkdirSync(migDir, { recursive: true });
  const legacySingleDb = path.join(migDir, 'wholesale-billing.db');
  {
    const ldb = new DatabaseSync(legacySingleDb);
    ldb.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL, integrity_ok INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE staff (id TEXT PRIMARY KEY, name TEXT NOT NULL, name_ta TEXT NOT NULL DEFAULT '', role TEXT NOT NULL, pin_salt TEXT NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1, failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until_ms INTEGER, onboarding_completed INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, staff_id TEXT NOT NULL, created_at TEXT NOT NULL, last_seen_ms INTEGER NOT NULL);
      CREATE TABLE shop_details (id INTEGER PRIMARY KEY, name_en TEXT NOT NULL DEFAULT '', name_ta TEXT NOT NULL DEFAULT '', address_en TEXT NOT NULL DEFAULT '', address_ta TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', tax_id TEXT NOT NULL DEFAULT '', updated_at TEXT);
      CREATE TABLE products (type_id TEXT PRIMARY KEY, sku TEXT NOT NULL UNIQUE, name_en TEXT NOT NULL, name_ta TEXT NOT NULL DEFAULT '', sold_by TEXT NOT NULL, selling_price_cents INTEGER, default_buying_cost_cents INTEGER, is_returnable INTEGER NOT NULL DEFAULT 0, stock_qty INTEGER NOT NULL DEFAULT 0, low_stock_threshold INTEGER NOT NULL DEFAULT 10, used_empties_count INTEGER, damaged_empties_count INTEGER, is_archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE starter_slot_bindings (slot_key TEXT PRIMARY KEY, product_type_id TEXT, excluded_type_ids_json TEXT NOT NULL DEFAULT '[]', updated_at TEXT NOT NULL);
      CREATE TABLE stock_batches (id TEXT PRIMARY KEY, batch_number INTEGER NOT NULL DEFAULT 1, product_type_id TEXT NOT NULL, received_qty INTEGER NOT NULL, remaining_qty INTEGER NOT NULL, buying_cost_cents INTEGER NOT NULL, selling_price_cents INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', created_by_id TEXT, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE stock_movements (id TEXT PRIMARY KEY, product_type_id TEXT NOT NULL, batch_id TEXT, batch_number INTEGER NOT NULL DEFAULT 0, movement_type TEXT NOT NULL, quantity_change INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', staff_id TEXT, staff_name TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE customers (id TEXT PRIMARY KEY, name TEXT NOT NULL, name_ta TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', balance_cents INTEGER NOT NULL DEFAULT 0, credit_limit_cents INTEGER NOT NULL DEFAULT 0, is_archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE customer_can_holdings (customer_id TEXT NOT NULL, product_type_id TEXT NOT NULL, qty_held INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY (customer_id, product_type_id));
      CREATE TABLE invoices (id TEXT PRIMARY KEY, invoice_number TEXT NOT NULL UNIQUE, customer_id TEXT NOT NULL, staff_id TEXT NOT NULL, staff_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', cancel_reason TEXT, canceled_at TEXT, business_date_colombo TEXT NOT NULL, subtotal_cents INTEGER NOT NULL, discount_cents INTEGER NOT NULL, invoice_total_cents INTEGER NOT NULL, payment_method TEXT NOT NULL, tendered_cents INTEGER NOT NULL, invoice_paid_cents INTEGER NOT NULL, old_debt_applied_cents INTEGER NOT NULL, change_cents INTEGER NOT NULL, invoice_due_cents INTEGER NOT NULL, total_internal_cost_cents INTEGER NOT NULL, snapshot_json TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE goods_returns (id TEXT PRIMARY KEY, invoice_id TEXT NOT NULL, customer_id TEXT NOT NULL, product_type_id TEXT NOT NULL, qty_returned INTEGER NOT NULL, credit_cents INTEGER NOT NULL, cost_reversed_cents INTEGER NOT NULL DEFAULT 0, restocked INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL, staff_id TEXT NOT NULL, staff_name TEXT NOT NULL, business_date_colombo TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE payments (id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, invoice_id TEXT, amount_cents INTEGER NOT NULL, method TEXT NOT NULL, kind TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', reversed_payment_id TEXT, staff_id TEXT NOT NULL, staff_name TEXT NOT NULL, business_date_colombo TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE can_movements (id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, product_type_id TEXT NOT NULL, movement_type TEXT NOT NULL, qty INTEGER NOT NULL, invoice_id TEXT, note TEXT NOT NULL DEFAULT '', staff_id TEXT NOT NULL, staff_name TEXT NOT NULL, business_date_colombo TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE idempotency_keys (operation_id TEXT PRIMARY KEY, staff_id TEXT NOT NULL, endpoint TEXT NOT NULL, payload_hash TEXT NOT NULL, status_code INTEGER NOT NULL, response_json TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE setup_requests (id TEXT PRIMARY KEY, slot_key TEXT NOT NULL, product_name TEXT NOT NULL, request_type TEXT NOT NULL DEFAULT 'setup', note TEXT NOT NULL DEFAULT '', requested_by_id TEXT NOT NULL, requested_by_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', resolved_by_name TEXT, created_at TEXT NOT NULL, resolved_at TEXT);
      CREATE TABLE audit_log (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, actor_id TEXT, actor_name TEXT NOT NULL, actor_role TEXT NOT NULL, action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, before_json TEXT, after_json TEXT, reason TEXT);
    `);
    const { salt, hash } = hashPin('9876');
    const ts = '2026-12-09 10:00:00 +05:30';
    ldb.prepare(`INSERT INTO app_meta VALUES ('schema_version', '2')`).run();
    ldb.prepare(`INSERT INTO shop_details (id, name_en, phone, updated_at) VALUES (1, 'Legacy v103 Water', '0779999999', ?)`).run(ts);
    ldb.prepare(`INSERT INTO staff (id, name, role, pin_salt, pin_hash, is_active, onboarding_completed, created_at, updated_at) VALUES ('STF-L1', 'Legacy Owner', 'owner', ?, ?, 1, 1, ?, ?)`).run(salt, hash, ts, ts);
    ldb.prepare(`INSERT INTO products (type_id, sku, name_en, sold_by, selling_price_cents, default_buying_cost_cents, is_returnable, stock_qty, created_at, updated_at) VALUES ('PRD-L1', '19L', '19 L Can', 'can', 35000, 15000, 1, 50, ?, ?)`).run(ts, ts);
    ldb.prepare(`INSERT INTO customers (id, name, phone, balance_cents, credit_limit_cents, created_at, updated_at) VALUES ('CUST-L1', 'Legacy Customer', '0778888888', 45000, 100000, ?, ?)`).run(ts, ts);
    ldb.prepare(`INSERT INTO invoices (id, invoice_number, customer_id, staff_id, staff_name, status, business_date_colombo, subtotal_cents, discount_cents, invoice_total_cents, payment_method, tendered_cents, invoice_paid_cents, old_debt_applied_cents, change_cents, invoice_due_cents, total_internal_cost_cents, snapshot_json, created_at) VALUES ('INV-L1', 'INV-20261209-0001', 'CUST-L1', 'STF-L1', 'Legacy Owner', 'active', '2026-12-09', 70000, 0, 70000, 'cash', 25000, 25000, 0, 0, 45000, 30000, '{}', ?)`).run(ts);
    ldb.prepare(`INSERT INTO payments (id, customer_id, invoice_id, amount_cents, method, kind, staff_id, staff_name, business_date_colombo, created_at) VALUES ('PAY-L1', 'CUST-L1', 'INV-L1', 25000, 'cash', 'invoice_payment', 'STF-L1', 'Legacy Owner', '2026-12-09', ?)`).run(ts);
    ldb.close();
  }

  process.env.WBM_WORKSPACES_DIR = migDir;
  // Reset cachedWorkspaceRoot via closeDeviceRegistry() already called in closeAllDatabases()
  initDatabase();

  const migratedBizs = listBusinesses();
  assert.equal(migratedBizs.length, 1);
  assert.equal(migratedBizs[0].nameEn, 'Legacy v103 Water');
  assert.equal(getSchemaVersion(), CURRENT_SCHEMA_VERSION);
  assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM invoices`).get() as { c: number }).c, 1);
  assert.equal((db.prepare(`SELECT balance_cents FROM customers WHERE id = 'CUST-L1'`).get() as { balance_cents: number }).balance_cents, 45000);
  assert.ok(fs.existsSync(legacySingleDb), 'Original v1.0.3 database must remain preserved');
  const backupFiles = fs.readdirSync(path.join(migDir, 'backups')).filter((f) => f.startsWith('pre-multibiz-migration-'));
  assert.equal(backupFiles.length, 1, 'Verified pre-migration WAL-safe backup must exist');
  closeAllDatabases();
  console.log('  [PASS] 6. Existing v1.0.3 single-DB migration, backup & preservation verified');

  // 7. Corrupted legacy DB halts safely instead of initializing an empty business
  const corruptDir = path.join(tmpRoot, 'workspace-corrupt');
  fs.mkdirSync(corruptDir, { recursive: true });
  fs.writeFileSync(path.join(corruptDir, 'wholesale-billing.db'), 'CORRUPT BYTES');
  process.env.WBM_WORKSPACES_DIR = corruptDir;
  assert.throws(() => initDatabase(), /ERR_DB_INTEGRITY_FAILED/);
  assert.equal(listBusinesses().length, 0, 'Corrupted migration must never silently create an empty business');
  closeAllDatabases();
  console.log('  [PASS] 7. Corrupted database halts safely without silent empty init verified');

  console.log('\nALL STAGE 2 MULTI-BUSINESS & MIGRATION TESTS PASSED!');
} finally {
  closeAllDatabases();
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    // ignore
  }
}
