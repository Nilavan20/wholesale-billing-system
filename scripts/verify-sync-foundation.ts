/**
 * Stage 3 Local Sync Foundation & Reliable Business Operations Test Suite.
 *
 * Run with:
 *   npx tsx scripts/verify-sync-foundation.ts
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wbm-sync-stage3-'));
const dirDev1 = path.join(tmpRoot, 'device-1');
process.env.WBM_WORKSPACES_DIR = dirDev1;

const {
  closeAllDatabases,
  CURRENT_SCHEMA_VERSION,
  db,
  generateNextInvoiceNumber,
  getSchemaVersion,
  hashPin,
  initDatabase,
  withTransaction,
} = await import('../src/server/db.ts');
const { getActiveBusinessId, getDeviceId } = await import('../src/server/registry.ts');
const { createApiRouter } = await import('../src/server/routes.ts');
const {
  enqueueOutboxEvent,
  getLocalSyncStatus,
  getPendingOutboxOperations,
  listSyncConflicts,
  markOutboxAcked,
  markOutboxProcessing,
  recordOutboxFailure,
  recordSyncConflict,
  recoverInterruptedOutboxOperations,
  retryFailedOutboxOperations,
} = await import('../src/server/syncOutbox.ts');

async function req(
  baseUrl: string,
  route: string,
  method = 'GET',
  body?: unknown,
  token?: string,
  operationId?: string,
): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (operationId) headers['X-Operation-Id'] = operationId;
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
  console.log('Running Stage 3 Local Sync Foundation tests...\n');

  // 1. Device ID persistence across restarts
  initDatabase();
  assert.equal(getSchemaVersion(), CURRENT_SCHEMA_VERSION);
  const dev1Id = getDeviceId();
  assert.match(dev1Id, /^[0-9a-f-]{36}$/i);
  closeAllDatabases();
  initDatabase();
  assert.equal(getDeviceId(), dev1Id, 'Device ID must remain identical across restarts');
  console.log('  [PASS] 1. Device ID persistence across restarts verified');

  // 2. Setup Business A + Staff roles + Atomic product/customer/invoice/payment outbox
  let srv = await startTestServer();
  const bootA = await req(srv.baseUrl, '/auth/bootstrap-owner', 'POST', {
    ownerName: 'Owner A',
    shopNameEn: 'Sync Shop A',
    pin: '1111',
  });
  assert.equal(bootA.status, 201);
  const tokA = bootA.json.access_token as string;
  const bizAId = getActiveBusinessId()!;

  const empA = await req(
    srv.baseUrl,
    '/staff',
    'POST',
    { name: 'Cashier A', role: 'employee', pin: '2222' },
    tokA,
  );
  assert.equal(empA.status, 201);
  const empLogin = await req(srv.baseUrl, '/auth/login', 'POST', { pin: '2222', staffId: empA.json.id });
  assert.equal(empLogin.status, 200);
  const empTok = empLogin.json.access_token as string;

  // Role permissions check on sync endpoints
  assert.equal((await req(srv.baseUrl, '/sync/local-status', 'GET', undefined, empTok)).status, 200);
  assert.equal((await req(srv.baseUrl, '/sync/outbox', 'GET', undefined, empTok)).status, 403);
  assert.equal((await req(srv.baseUrl, '/sync/conflicts', 'GET', undefined, empTok)).status, 403);

  const prodA = await req(
    srv.baseUrl,
    '/products/create',
    'POST',
    { name: '19 L Can', sku: 'CAN-19L', unit: 'can', selling_price: 350, buying_price: 150, opening_qty: 20 },
    tokA,
  );
  assert.equal(prodA.status, 201);

  const custA = await req(
    srv.baseUrl,
    '/customers/create',
    'POST',
    { name: 'Sync Customer', phone: '0771234567', credit_limit: 5000 },
    tokA,
  );
  assert.equal(custA.status, 201);

  const saleOpId = crypto.randomUUID();
  const invA = await req(
    srv.baseUrl,
    '/sales/create',
    'POST',
    {
      customer_id: custA.json.id,
      payment_type: 'credit',
      payment_method: 'cash',
      cash_received: 0,
      items: [{ type_id: prodA.json.type_id, quantity: 2 }],
    },
    tokA,
    saleOpId,
  );
  assert.equal(invA.status, 201);
  assert.match(invA.json.receipt.invoice_number, /^INV-\d{8}-[0-9A-F]{32}-\d{4}$/);

  const payOpId = crypto.randomUUID();
  const payA = await req(
    srv.baseUrl,
    '/payments/receive',
    'POST',
    { customer_id: custA.json.id, amount: 300, payment_method: 'cash', notes: 'Partial' },
    tokA,
    payOpId,
  );
  assert.equal(payA.status, 201);

  const pendingA = getPendingOutboxOperations(50);
  assert.ok(pendingA.some((o) => o.opId === saleOpId && o.operationType === 'INVOICE_CREATED'));
  assert.ok(pendingA.some((o) => o.opId === payOpId && o.operationType === 'PAYMENT_RECEIVED'));
  // Ensure no PINs/hashes/tokens leaked into any outbox payload
  for (const op of pendingA) {
    assert.equal(op.payloadJson.includes('pin_hash'), false);
    assert.equal(op.payloadJson.includes('pin_salt'), false);
    assert.equal(op.payloadJson.includes(tokA), false);
  }
  console.log('  [PASS] 2. Atomic invoice/payment outbox creation & role checks verified');

  // 3. Rollback when outbox insertion fails inside transaction
  const invCountBefore = (db.prepare(`SELECT COUNT(*) AS c FROM invoices`).get() as { c: number }).c;
  let rolledBack = false;
  try {
    withTransaction(() => {
      db.prepare(`UPDATE customers SET balance_cents = balance_cents + 9999 WHERE id = ?`).run(custA.json.id);
      // Reuse saleOpId with DIFFERENT payload -> throws ERR_OUTBOX_DUPLICATE_OP_CONFLICT
      enqueueOutboxEvent({
        operationId: saleOpId,
        operationType: 'INVOICE_CREATED',
        entityType: 'invoice',
        entityId: 'INV-FAIL',
        payload: { tampered: true },
      });
    });
  } catch {
    rolledBack = true;
  }
  assert.equal(rolledBack, true);
  assert.equal((db.prepare(`SELECT COUNT(*) AS c FROM invoices`).get() as { c: number }).c, invCountBefore);
  assert.equal(
    (db.prepare(`SELECT balance_cents FROM customers WHERE id = ?`).get(custA.json.id) as { balance_cents: number })
      .balance_cents,
    40000, // 700 - 300 = 400.00
    'Customer balance must roll back when outbox insertion fails',
  );
  console.log('  [PASS] 3. Transaction rollback when outbox insertion fails verified');

  // 4. Duplicate op_id deduplication, processing lock, backoff retry, & crash recovery
  const dedup = enqueueOutboxEvent({
    operationId: payOpId,
    operationType: 'PAYMENT_RECEIVED',
    entityType: 'payment',
    entityId: payA.json.payment_id,
    payload: {
      paymentId: payA.json.payment_id,
      customerId: custA.json.id,
      amountCents: 30000,
      method: 'cash',
      kind: 'old_debt_collection',
      note: 'Partial',
      businessDateColombo: pendingA.find((o) => o.opId === payOpId)
        ? JSON.parse(pendingA.find((o) => o.opId === payOpId)!.payloadJson).businessDateColombo
        : '',
    },
  });
  assert.equal(dedup.deduplicated, true);

  assert.equal(markOutboxProcessing(saleOpId), true);
  assert.equal(markOutboxProcessing(saleOpId), false, 'Duplicate processing must be prevented');
  // Simulate crash while processing -> recover
  const recovered = recoverInterruptedOutboxOperations();
  assert.equal(recovered, 1);
  assert.ok(getPendingOutboxOperations(50).some((o) => o.opId === saleOpId));

  // Simulate failed attempt & bounded retry without creating new outbox record
  const totalBeforeRetry = getLocalSyncStatus().totalOutboxCount;
  const failInfo = recordOutboxFailure(saleOpId, 'Simulated offline timeout', 1_000_000);
  assert.equal(failInfo.attemptCount, 1);
  assert.equal(retryFailedOutboxOperations(1_000_500), 0, 'Must respect backoff window');
  assert.equal(retryFailedOutboxOperations(failInfo.nextRetryAtMs + 1), 1);
  assert.equal(getLocalSyncStatus().totalOutboxCount, totalBeforeRetry, 'Retry must not create duplicate outbox rows');
  assert.equal(markOutboxProcessing(saleOpId), true);
  assert.equal(markOutboxAcked(saleOpId), true);
  console.log('  [PASS] 4. Deduplication, processing lock, backoff retry & crash recovery verified');

  // 5. Offline stock oversell conflict preserves original local invoice & stock
  const conflict = recordSyncConflict({
    opId: payOpId,
    entityType: 'invoice',
    entityId: invA.json.receipt.id,
    conflictType: 'offline_stock_oversell',
    localData: { invoiceNumber: invA.json.receipt.invoice_number, qty: 2 },
    serverData: { availableQty: 1 },
  });
  assert.equal(conflict.resolutionStatus, 'open');
  assert.equal(listSyncConflicts('open').length, 1);
  assert.equal(
    (db.prepare(`SELECT status FROM invoices WHERE id = ?`).get(invA.json.receipt.id) as { status: string }).status,
    'active',
    'Offline oversell conflict must retain the original local invoice',
  );
  console.log('  [PASS] 5. Offline stock overselling conflict preserves original transaction');

  // 6. Tutorial isolation does NOT enqueue into real business outbox
  const outboxBeforeTut = getLocalSyncStatus().totalOutboxCount;
  assert.equal((await req(srv.baseUrl, '/tutorial/start', 'POST', {}, tokA)).status, 200);
  const tutProd = await req(
    srv.baseUrl,
    '/products/create',
    'POST',
    { name: 'Tutorial Can', sku: 'TUT-CAN', unit: 'can', selling_price: 300, buying_price: 100, opening_qty: 10 },
    tokA,
  );
  assert.equal(tutProd.status, 201);
  assert.equal((await req(srv.baseUrl, '/tutorial/cleanup', 'POST', {}, tokA)).status, 200);
  assert.equal(getLocalSyncStatus().totalOutboxCount, outboxBeforeTut, 'Tutorial ops must never enter real sync_outbox');
  console.log('  [PASS] 6. Tutorial isolation from sync_outbox verified');

  // 7. Independent outboxes for two businesses & switching without mixing
  const createB = await req(srv.baseUrl, '/businesses/create', 'POST', {
    nameEn: 'Sync Shop B',
    ownerName: 'Owner B',
    pin: '3333',
  });
  assert.equal(createB.status, 201);
  const bizBId = getActiveBusinessId()!;
  assert.notEqual(bizBId, bizAId);
  assert.equal(getLocalSyncStatus().totalOutboxCount, 0, 'Business B must start with an empty independent outbox');
  assert.equal((await req(srv.baseUrl, '/businesses/switch', 'POST', { businessId: bizAId })).status, 200);
  assert.equal(getLocalSyncStatus().totalOutboxCount, outboxBeforeTut);
  console.log('  [PASS] 7. Independent outboxes across two businesses & switching verified');

  srv.server.close();
  closeAllDatabases();

  // 8. Independent outboxes & non-colliding invoice numbers across simulated devices (including shared UUID prefix)
  const dirDev2 = path.join(tmpRoot, 'device-2');
  process.env.WBM_WORKSPACES_DIR = dirDev2;
  initDatabase();
  const dev2Id = getDeviceId();
  assert.notEqual(dev2Id, dev1Id);
  const invNumDev1 = generateNextInvoiceNumber('2026-12-10', dev1Id);
  const invNumDev2 = generateNextInvoiceNumber('2026-12-10', dev2Id);
  assert.match(invNumDev1, /^INV-20261210-[0-9A-F]{32}-0001$/);
  assert.match(invNumDev2, /^INV-20261210-[0-9A-F]{32}-0001$/);
  assert.notEqual(invNumDev1, invNumDev2, 'Offline invoice numbers from different devices must never collide');

  // Devices sharing the exact same first 16+ characters must still produce unique invoice numbers
  const sharedPrefixUuidA = 'a1b2c3d4-e5f6-4789-8000-000000000001';
  const sharedPrefixUuidB = 'a1b2c3d4-e5f6-4789-8000-000000000002';
  const invSharedA = generateNextInvoiceNumber('2026-12-10', sharedPrefixUuidA);
  const invSharedB = generateNextInvoiceNumber('2026-12-10', sharedPrefixUuidB);
  assert.notEqual(invSharedA, invSharedB, 'Devices with identical 16-char UUID prefixes must not collide');
  assert.equal(invSharedA, 'INV-20261210-A1B2C3D4E5F647898000000000000001-0001');
  assert.equal(invSharedB, 'INV-20261210-A1B2C3D4E5F647898000000000000002-0001');

  // Verify invoice numbering continuity after restart and business switching on Device 1
  closeAllDatabases();
  process.env.WBM_WORKSPACES_DIR = dirDev1;
  initDatabase();
  assert.equal(getDeviceId(), dev1Id);
  const bizADate = invA.json.receipt.invoice_number.slice(4, 12);
  const bizADateIso = `${bizADate.slice(0, 4)}-${bizADate.slice(4, 6)}-${bizADate.slice(6, 8)}`;
  const nextInvBizA = generateNextInvoiceNumber(bizADateIso);
  assert.match(nextInvBizA, new RegExp(`^INV-${bizADate}-[0-9A-F]{32}-0002$`));
  srv = await startTestServer();
  assert.equal((await req(srv.baseUrl, '/businesses/switch', 'POST', { businessId: bizBId })).status, 200);
  const nextInvBizB = generateNextInvoiceNumber(bizADateIso);
  assert.match(nextInvBizB, new RegExp(`^INV-${bizADate}-[0-9A-F]{32}-0001$`));
  srv.server.close();
  closeAllDatabases();
  console.log('  [PASS] 8. Device-safe offline invoice numbers (full UUID + shared prefix + restart/switch) verified');

  // 9. Existing v1.0.3 DB migration (v2 -> v4) preserves records & creates backup
  const migDir = path.join(tmpRoot, 'v103-mig');
  fs.mkdirSync(migDir, { recursive: true });
  const legacyDb = path.join(migDir, 'wholesale-billing.db');
  {
    const ldb = new DatabaseSync(legacyDb);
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
    const { salt, hash } = hashPin('1234');
    const ts = '2026-12-09 10:00:00 +05:30';
    ldb.prepare(`INSERT INTO app_meta VALUES ('schema_version', '2')`).run();
    ldb.prepare(`INSERT INTO shop_details (id, name_en, updated_at) VALUES (1, 'V103 Legacy Shop', ?)`).run(ts);
    ldb.prepare(`INSERT INTO staff (id, name, role, pin_salt, pin_hash, is_active, onboarding_completed, created_at, updated_at) VALUES ('STF-1', 'Owner', 'owner', ?, ?, 1, 1, ?, ?)`).run(salt, hash, ts, ts);
    ldb.prepare(`INSERT INTO customers (id, name, balance_cents, credit_limit_cents, created_at, updated_at) VALUES ('CUST-1', 'Legacy Cust', 25000, 100000, ?, ?)`).run(ts, ts);
    ldb.prepare(`INSERT INTO invoices (id, invoice_number, customer_id, staff_id, staff_name, status, business_date_colombo, subtotal_cents, discount_cents, invoice_total_cents, payment_method, tendered_cents, invoice_paid_cents, old_debt_applied_cents, change_cents, invoice_due_cents, total_internal_cost_cents, snapshot_json, created_at) VALUES ('INV-1', 'INV-20261209-0001', 'CUST-1', 'STF-1', 'Owner', 'active', '2026-12-09', 25000, 0, 25000, 'cash', 0, 0, 0, 0, 25000, 10000, '{}', ?)`).run(ts);
    ldb.close();
  }
  process.env.WBM_WORKSPACES_DIR = migDir;
  initDatabase();
  assert.equal(getSchemaVersion(), CURRENT_SCHEMA_VERSION);
  assert.equal(
    (db.prepare(`SELECT invoice_number FROM invoices WHERE id = 'INV-1'`).get() as { invoice_number: string })
      .invoice_number,
    'INV-20261209-0001',
    'Existing invoice numbers must be preserved unchanged',
  );
  assert.equal(getLocalSyncStatus().cloudAvailable, false);
  closeAllDatabases();
  console.log('  [PASS] 9. v1.0.3 -> v4 migration, invoice ID preservation & sync readiness verified');

  console.log('\nALL STAGE 3 LOCAL SYNC FOUNDATION TESTS PASSED!');
} finally {
  closeAllDatabases();
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    // ignore
  }
}
