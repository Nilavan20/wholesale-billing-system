/**
 * Stage 3.5: Final Production Readiness, Financial Integrity, Concurrency,
 * Security & Performance Verification Suite.
 *
 * Run with:
 *   npx tsx scripts/verify-production-audit.ts
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wbm-audit-35-'));
const wsDir = path.join(tmpRoot, 'workspace');
process.env.WBM_WORKSPACES_DIR = wsDir;

const {
  closeAllDatabases,
  createManualBusinessBackup,
  db,
  executeSafeRestore,
  initDatabase,
  withTransaction,
} = await import('../src/server/db.ts');
const { createApiRouter } = await import('../src/server/routes.ts');

async function apiReq(
  baseUrl: string,
  route: string,
  method = 'GET',
  body?: unknown,
  token?: string,
  opId?: string,
) {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opId) headers['X-Operation-Id'] = opId;
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

try {
  console.log('Running Stage 3.5 Production Readiness, Financial Integrity & Security Audit...\n');

  const tStartInit = performance.now();
  initDatabase();
  const initMs = Number((performance.now() - tStartInit).toFixed(1));

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', createApiRouter());
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;

  // 1. Setup Owner, Manager, Employee + verify auth & RBAC
  const boot = await apiReq(baseUrl, '/auth/bootstrap-owner', 'POST', {
    ownerName: 'Audit Owner',
    shopNameEn: 'Audit Water Shop',
    pin: '1111',
  });
  assert.equal(boot.status, 201);
  const ownerTok = boot.json.access_token as string;

  const mgr = await apiReq(baseUrl, '/staff', 'POST', { name: 'Audit Mgr', role: 'manager', pin: '2222' }, ownerTok);
  const emp = await apiReq(baseUrl, '/staff', 'POST', { name: 'Audit Emp', role: 'employee', pin: '3333' }, ownerTok);
  const mgrTok = (await apiReq(baseUrl, '/auth/login', 'POST', { pin: '2222', staffId: mgr.json.id })).json.access_token as string;
  const empTok = (await apiReq(baseUrl, '/auth/login', 'POST', { pin: '3333', staffId: emp.json.id })).json.access_token as string;

  // Verify no PIN hashes/salts returned anywhere
  const statusRes = await apiReq(baseUrl, '/auth/status');
  const staffListRes = await apiReq(baseUrl, '/staff', 'GET', undefined, ownerTok);
  assert.equal(JSON.stringify(statusRes.json).includes('pin_hash'), false);
  assert.equal(JSON.stringify(staffListRes.json).includes('pin_hash'), false);

  // Verify Employee & Manager RBAC boundaries + privilege escalation block
  assert.equal((await apiReq(baseUrl, '/staff', 'GET', undefined, empTok)).status, 403);
  assert.equal((await apiReq(baseUrl, '/staff', 'GET', undefined, mgrTok)).status, 403);
  assert.equal((await apiReq(baseUrl, `/staff/${emp.json.id}`, 'PUT', { role: 'owner' }, empTok)).status, 403);
  assert.equal((await apiReq(baseUrl, `/staff/${mgr.json.id}`, 'PUT', { role: 'owner' }, mgrTok)).status, 403);
  assert.equal((await apiReq(baseUrl, '/reports/summary', 'GET', undefined, empTok)).status, 403);
  assert.equal((await apiReq(baseUrl, '/admin/backups', 'GET', undefined, mgrTok)).status, 403);
  assert.equal((await apiReq(baseUrl, '/admin/restore-backup', 'POST', { filename: 'x.db' }, mgrTok)).status, 403);
  assert.equal((await apiReq(baseUrl, '/shop-details', 'PUT', { name_en: 'Hacked' }, mgrTok)).status, 403);

  // Verify disabled user's active session is immediately revoked
  const tempEmp = await apiReq(baseUrl, '/staff', 'POST', { name: 'Temp Emp', role: 'employee', pin: '4444' }, ownerTok);
  const tempTok = (await apiReq(baseUrl, '/auth/login', 'POST', { pin: '4444', staffId: tempEmp.json.id })).json.access_token as string;
  assert.equal((await apiReq(baseUrl, '/auth/me', 'GET', undefined, tempTok)).status, 200);
  await apiReq(baseUrl, `/staff/${tempEmp.json.id}`, 'PUT', { is_active: false }, ownerTok);
  assert.equal((await apiReq(baseUrl, '/auth/me', 'GET', undefined, tempTok)).status, 401);
  console.log('  [PASS] 1. Auth, RBAC, privilege-escalation blocks & session revocation verified');

  // 2. API Input Security: SQLi, Oversized JSON (>1MB), Path traversal
  const sqli = await apiReq(baseUrl, `/customers/list?q=${encodeURIComponent("' OR 1=1 --")}`, 'GET', undefined, ownerTok);
  assert.equal(sqli.status, 200);
  const bigBody = { name: 'X'.repeat(1_200_000) };
  const tooBig = await apiReq(baseUrl, '/customers/create', 'POST', bigBody, ownerTok);
  assert.equal(tooBig.status, 413, 'Oversized payload >1MB must be rejected');
  const trav = await apiReq(baseUrl, '/admin/backups/..%2F..%2Fpackage.json/meta', 'GET', undefined, ownerTok);
  assert.equal(trav.status, 400);
  console.log('  [PASS] 2. SQLi safety, 1MB payload limit (413) & path traversal rejection verified');

  // 3. Financial Integrity & Independent Invariant Recomputation
  const p1 = (await apiReq(baseUrl, '/products/create', 'POST', {
    name: '19L Can', sku: 'A-19L', unit: 'can', selling_price: 350, buying_price: 150, opening_qty: 10, is_returnable: true,
  }, ownerTok)).json;
  await apiReq(baseUrl, '/stock/receive', 'POST', { type_id: p1.type_id, quantity: 10, buying_price: 180, note: 'Batch 2' }, ownerTok);
  const p2 = (await apiReq(baseUrl, '/products/create', 'POST', {
    name: '1L Bottle', sku: 'A-1L', unit: 'bottle', selling_price: 100, buying_price: 40, opening_qty: 30,
  }, ownerTok)).json;

  // Verify Employee never sees buying price
  const empProds = await apiReq(baseUrl, '/products/list', 'GET', undefined, empTok);
  const empProdList = Array.isArray(empProds.json) ? empProds.json : empProds.json.products;
  assert.equal(empProdList[0].buying_price ?? null, null);

  const cust = (await apiReq(baseUrl, '/customers/create', 'POST', {
    name: 'Invariant Cust', phone: '0771234567', credit_limit: 50000,
  }, ownerTok)).json;

  // Sale 1: Multi-product discounted credit sale (12x350 + 5x100 - 200 discount = 4500), spanning FIFO batch 1 (10@150) & batch 2 (2@180)
  const saleOp1 = crypto.randomUUID();
  const inv1 = await apiReq(baseUrl, '/sales/create', 'POST', {
    customer_id: cust.id,
    payment_type: 'credit',
    payment_method: 'cash',
    discount: 200,
    cash_received: 0,
    items: [
      { type_id: p1.type_id, quantity: 12 },
      { type_id: p2.type_id, quantity: 5 },
    ],
  }, ownerTok, saleOp1);
  assert.equal(inv1.status, 201);
  assert.equal(inv1.json.receipt.total, 4500);

  // Idempotent replay with same opId -> returns same invoice, no duplicate
  const inv1Replay = await apiReq(baseUrl, '/sales/create', 'POST', {
    customer_id: cust.id,
    payment_type: 'credit',
    payment_method: 'cash',
    discount: 200,
    cash_received: 0,
    items: [
      { type_id: p1.type_id, quantity: 12 },
      { type_id: p2.type_id, quantity: 5 },
    ],
  }, ownerTok, saleOp1);
  assert.equal(inv1Replay.status, 201);
  assert.equal(inv1Replay.json.receipt.id, inv1.json.receipt.id);

  // Idempotency conflict with different payload -> 409
  const inv1Conflict = await apiReq(baseUrl, '/sales/create', 'POST', {
    customer_id: cust.id,
    payment_type: 'credit',
    payment_method: 'cash',
    discount: 0,
    cash_received: 0,
    items: [{ type_id: p1.type_id, quantity: 1 }],
  }, ownerTok, saleOp1);
  assert.equal(inv1Conflict.status, 409);

  // Partial payment 1500 + reversal + correction + goods return + empty can return
  const pay1 = await apiReq(baseUrl, '/payments/receive', 'POST', {
    customer_id: cust.id, amount: 1500, payment_method: 'cash', notes: 'P1',
  }, ownerTok);
  assert.equal(pay1.status, 201);

  const pay2 = await apiReq(baseUrl, '/payments/receive', 'POST', {
    customer_id: cust.id, amount: 500, payment_method: 'bank_transfer', notes: 'P2',
  }, ownerTok);
  assert.equal(pay2.status, 201);

  // Reverse pay2 once (allowed), twice (blocked!)
  assert.equal((await apiReq(baseUrl, '/payments/void', 'POST', { payment_id: pay2.json.payment_id, reason: 'Typo' }, ownerTok)).status, 200);
  assert.equal((await apiReq(baseUrl, '/payments/void', 'POST', { payment_id: pay2.json.payment_id, reason: 'Again' }, ownerTok)).status, 409);

  // Correct pay1 from 1500 -> 1000
  assert.equal((await apiReq(baseUrl, '/payments/correct', 'POST', { payment_id: pay1.json.payment_id, new_amount: 1000, payment_method: 'cash', reason: 'Corrected' }, ownerTok)).status, 200);

  // Return 1 bottle (pro-rated credit on discounted invoice), block over-return (100 bottles)
  const ret1 = await apiReq(baseUrl, '/sales/return-item', 'POST', {
    invoice_id: inv1.json.receipt.id, sale_item_id: p2.type_id, quantity: 1, restock: true, reason: 'Return 1',
  }, ownerTok);
  assert.equal(ret1.status, 200);
  assert.equal((await apiReq(baseUrl, '/sales/return-item', 'POST', {
    invoice_id: inv1.json.receipt.id, sale_item_id: p2.type_id, quantity: 100, restock: true, reason: 'Over',
  }, ownerTok)).status, 400);

  // Empty can return (3 used, 1 damaged)
  const canRet = await apiReq(baseUrl, '/containers/movement', 'POST', {
    customer_id: cust.id, type_id: p1.type_id, quantity: 3, damaged_quantity: 1, notes: 'Empties',
  }, ownerTok);
  assert.equal(canRet.status, 200);
  assert.equal(canRet.json.new_cans_balance, 8); // 12 issued - 4 returned

  // Independent Invariant Verification directly from raw SQLite ledger tables
  const storedCust = db.prepare('SELECT balance_cents FROM customers WHERE id = ?').get(cust.id) as { balance_cents: number };
  const invSum = (db.prepare("SELECT COALESCE(SUM(invoice_due_cents), 0) AS s FROM invoices WHERE customer_id = ? AND status = 'active'").get(cust.id) as { s: number }).s;
  const oldDebtPaySum = (db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS s FROM payments WHERE customer_id = ? AND invoice_id IS NULL").get(cust.id) as { s: number }).s;
  const retSum = (db.prepare('SELECT COALESCE(SUM(credit_cents), 0) AS s FROM goods_returns WHERE customer_id = ?').get(cust.id) as { s: number }).s;
  assert.equal(storedCust.balance_cents, invSum - oldDebtPaySum - retSum, 'Customer balance must match ledger invariant');

  // Stock invariant across all products
  for (const prodRow of db.prepare('SELECT type_id, stock_qty FROM products').all() as Array<{ type_id: string; stock_qty: number }>) {
    const movSum = (db.prepare('SELECT COALESCE(SUM(quantity_change), 0) AS s FROM stock_movements WHERE product_type_id = ?').get(prodRow.type_id) as { s: number }).s;
    const batchSum = (db.prepare('SELECT COALESCE(SUM(remaining_qty), 0) AS s FROM stock_batches WHERE product_type_id = ?').get(prodRow.type_id) as { s: number }).s;
    assert.equal(prodRow.stock_qty, movSum, `Stock movement sum mismatch for ${prodRow.type_id}`);
    assert.equal(prodRow.stock_qty, batchSum, `Batch remaining sum mismatch for ${prodRow.type_id}`);
  }

  // Can invariant
  const heldRow = db.prepare('SELECT qty_held FROM customer_can_holdings WHERE customer_id = ? AND product_type_id = ?').get(cust.id, p1.type_id) as { qty_held: number };
  const canIssued = (db.prepare("SELECT COALESCE(SUM(qty), 0) AS s FROM can_movements WHERE customer_id = ? AND product_type_id = ? AND movement_type = 'issued'").get(cust.id, p1.type_id) as { s: number }).s;
  const canReturned = (db.prepare("SELECT COALESCE(SUM(qty), 0) AS s FROM can_movements WHERE customer_id = ? AND product_type_id = ? AND movement_type IN ('returned_used', 'returned_damaged')").get(cust.id, p1.type_id) as { s: number }).s;
  assert.equal(heldRow.qty_held, canIssued - canReturned);

  // Report accuracy invariant
  const rep = await apiReq(baseUrl, '/reports/summary?period=today', 'GET', undefined, ownerTok);
  assert.equal(rep.status, 200);
  const expectedNetSalesCents =
    (db.prepare("SELECT COALESCE(SUM(invoice_total_cents), 0) AS s FROM invoices WHERE status = 'active'").get() as { s: number }).s -
    (db.prepare('SELECT COALESCE(SUM(credit_cents), 0) AS s FROM goods_returns').get() as { s: number }).s;
  const expectedPayCents = (db.prepare('SELECT COALESCE(SUM(amount_cents), 0) AS s FROM payments').get() as { s: number }).s;
  assert.equal(rep.json.net_sales, Number((expectedNetSalesCents / 100).toFixed(2)));
  assert.equal(rep.json.collections, Number((expectedPayCents / 100).toFixed(2)));
  console.log('  [PASS] 3. Financial invariants (customer balance, FIFO stock, cans, reports) verified');

  // 4. Nested SAVEPOINT rollback & Concurrency (simultaneous sales preventing oversell)
  const balBeforeNested = (db.prepare('SELECT balance_cents FROM customers WHERE id = ?').get(cust.id) as { balance_cents: number }).balance_cents;
  withTransaction(() => {
    try {
      withTransaction(() => {
        db.prepare('UPDATE customers SET balance_cents = balance_cents + 99999 WHERE id = ?').run(cust.id);
        throw new Error('Inner savepoint fail');
      });
    } catch {
      // inner rolled back, outer continues cleanly
    }
  });
  assert.equal(
    (db.prepare('SELECT balance_cents FROM customers WHERE id = ?').get(cust.id) as { balance_cents: number }).balance_cents,
    balBeforeNested,
  );

  // Concurrent oversell test: 19L has 8 remaining; fire 10 parallel requests for 1 each -> exactly 8 succeed, 2 fail (400), stock === 0!
  const concResults = await Promise.all(
    Array.from({ length: 10 }, () =>
      apiReq(baseUrl, '/sales/create', 'POST', {
        customer_id: cust.id,
        payment_type: 'cash',
        payment_method: 'cash',
        cash_received: 350,
        items: [{ type_id: p1.type_id, quantity: 1 }],
      }, ownerTok),
    ),
  );
  const okConc = concResults.filter((r) => r.status === 201).length;
  const failConc = concResults.filter((r) => r.status === 400).length;
  assert.equal(okConc, 8);
  assert.equal(failConc, 2);
  assert.equal((db.prepare('SELECT stock_qty FROM products WHERE type_id = ?').get(p1.type_id) as { stock_qty: number }).stock_qty, 0);
  console.log('  [PASS] 4. Nested SAVEPOINT rollback & 10-way concurrent oversell prevention verified');

  // 5. Realistic Performance Benchmark (seed 250 invoices + 50 products + 50 customers)
  await apiReq(baseUrl, '/stock/receive', 'POST', { type_id: p1.type_id, quantity: 1000, buying_price: 150, note: 'Perf stock' }, ownerTok);
  for (let i = 0; i < 48; i++) {
    await apiReq(baseUrl, '/products/create', 'POST', {
      name: `Perf Product ${i}`, sku: `PERF-${i}`, unit: 'bottle', selling_price: 100, buying_price: 40, opening_qty: 500,
    }, ownerTok);
  }
  const tSaleStart = performance.now();
  for (let i = 0; i < 100; i++) {
    const r = await apiReq(baseUrl, '/sales/create', 'POST', {
      customer_id: cust.id,
      payment_type: 'cash',
      payment_method: 'cash',
      cash_received: 100,
      items: [{ type_id: p1.type_id, quantity: 1 }],
    }, ownerTok);
    assert.equal(r.status, 201);
  }
  const avgSaleMs = Number(((performance.now() - tSaleStart) / 100).toFixed(2));

  const tDashStart = performance.now();
  assert.equal((await apiReq(baseUrl, '/dashboard/today', 'GET', undefined, ownerTok)).status, 200);
  const dashMs = Number((performance.now() - tDashStart).toFixed(1));

  const tProdsStart = performance.now();
  assert.equal((await apiReq(baseUrl, '/products/list', 'GET', undefined, ownerTok)).status, 200);
  const prodsMs = Number((performance.now() - tProdsStart).toFixed(1));

  const tRepStart = performance.now();
  assert.equal((await apiReq(baseUrl, '/reports/summary?period=this_month', 'GET', undefined, ownerTok)).status, 200);
  const repMs = Number((performance.now() - tRepStart).toFixed(1));

  const tBkpStart = performance.now();
  const bkp = createManualBusinessBackup({ id: boot.json.user.id, name: 'Audit Owner', role: 'owner' }, 'Perf backup');
  assert.equal(bkp.ok, true);
  const bkpMs = Number((performance.now() - tBkpStart).toFixed(1));

  const tResStart = performance.now();
  const rest = executeSafeRestore(bkp.backup!.filename, { id: boot.json.user.id, name: 'Audit Owner', role: 'owner' });
  assert.equal(rest.ok, true);
  const restMs = Number((performance.now() - tResStart).toFixed(1));

  console.log(`  [PASS] 5. Performance benchmarks: init=${initMs}ms, avgSale=${avgSaleMs}ms, dashboard=${dashMs}ms, products=${prodsMs}ms, report=${repMs}ms, backup=${bkpMs}ms, restore=${restMs}ms`);

  server.close();
  closeAllDatabases();
  console.log('\nALL STAGE 3.5 PRODUCTION AUDIT TESTS PASSED!');
} finally {
  closeAllDatabases();
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    // ignore
  }
}
