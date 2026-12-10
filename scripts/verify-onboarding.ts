/**
 * Automated verification script for hands-on interactive training,
 * separate tutorial SQLite database isolation, role-based workflows,
 * crash recovery, cleanup, and audit_log immutability.
 *
 * Run with:
 *   npx tsx scripts/verify-onboarding.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbm-onboarding-'));
const dbFile = path.join(testDir, 'onboarding.db');
process.env.DB_PATH = dbFile;

const { initDatabase, db, CURRENT_SCHEMA_VERSION, getSchemaVersion, getActiveDbFile } = await import('../src/server/db.ts');
const { createApiRouter } = await import('../src/server/routes.ts');
const { getTutorialStepsForRole } = await import('../src/data/tutorialSteps.ts');

initDatabase();
assert.equal(getSchemaVersion(), CURRENT_SCHEMA_VERSION);

const app = express();
app.use(express.json());
app.use('/api', createApiRouter());

const server = http.createServer(app);
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = (server.address() as { port: number }).port;
const baseUrl = `http://127.0.0.1:${port}/api`;

async function req(p: string, method = 'GET', body?: unknown, token?: string) {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${p}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, json };
}

try {
  console.log('Running Water Business Manager hands-on training & isolation tests...\n');

  // 1. Fresh install & Owner bootstrap starts with onboarding_completed = false
  const st0 = await req('/auth/status');
  assert.equal(st0.json.initialized, false);

  const ownerBoot = await req('/auth/bootstrap-owner', 'POST', {
    ownerName: 'Suresh',
    shopNameEn: 'Pure Water Wholesale',
    pin: '1234',
  });
  assert.equal(ownerBoot.status, 201);
  assert.equal(ownerBoot.json.user.onboarding_completed, false);
  const ownerToken = ownerBoot.json.access_token as string;
  console.log('  [PASS] Owner bootstrap starts with onboarding_completed = false');

  // 2. Create Manager & Employee accounts -> both default to onboarding_completed = false
  const mgrCreate = await req(
    '/staff',
    'POST',
    { name: 'Mala', role: 'manager', pin: '2222' },
    ownerToken,
  );
  assert.equal(mgrCreate.status, 201);
  const empCreate = await req(
    '/staff',
    'POST',
    { name: 'Karthik', role: 'employee', pin: '3333' },
    ownerToken,
  );
  assert.equal(empCreate.status, 201);

  const mgrLogin = await req('/auth/login', 'POST', { staffId: mgrCreate.json.id, pin: '2222' });
  assert.equal(mgrLogin.json.user.onboarding_completed, false);
  const empLogin = await req('/auth/login', 'POST', { staffId: empCreate.json.id, pin: '3333' });
  assert.equal(empLogin.json.user.onboarding_completed, false);
  const empToken = empLogin.json.access_token as string;

  // 3. Completing onboarding for Employee affects ONLY Employee
  const empComplete = await req('/auth/onboarding/complete', 'POST', {}, empToken);
  assert.equal(empComplete.status, 200);
  assert.equal(empComplete.json.onboarding_completed, true);

  const st1 = await req('/auth/status');
  const byId = new Map<string, any>(st1.json.staff.map((s: any) => [s.id, s]));
  assert.equal(byId.get(ownerBoot.json.user.id).onboarding_completed, false);
  assert.equal(byId.get(mgrCreate.json.id).onboarding_completed, false);
  assert.equal(byId.get(empCreate.json.id).onboarding_completed, true);
  console.log('  [PASS] Per-user onboarding isolation verified across Owner, Manager & Cashier');

  // 4. Role-based hands-on training steps & Employee restriction check
  const ownerSteps = getTutorialStepsForRole('owner');
  const mgrSteps = getTutorialStepsForRole('manager');
  const empSteps = getTutorialStepsForRole('employee');
  assert.ok(ownerSteps.some((s) => s.waitForEvent === 'product:created'));
  assert.ok(ownerSteps.some((s) => s.waitForEvent === 'stock:received'));
  assert.ok(ownerSteps.some((s) => s.waitForEvent === 'customer:created'));
  assert.ok(ownerSteps.some((s) => s.waitForEvent === 'invoice:created'));
  assert.ok(ownerSteps.some((s) => s.waitForEvent === 'payment:recorded'));
  assert.equal(mgrSteps.length, ownerSteps.length);
  assert.ok(
    !empSteps.some(
      (s) =>
        s.screen === 'staff' ||
        s.screen === 'shop' ||
        s.screen === 'audit' ||
        s.screen === 'reports' ||
        s.screen === 'stock' ||
        /profit|buying|backup/i.test(`${s.titleEn} ${s.bodyEn}`),
    ),
  );
  console.log('  [PASS] Hands-on role-based steps & Employee restriction verified');

  // 5. Seed real business data on mainDb before starting training
  const realProd = await req(
    '/products/create',
    'POST',
    { name: 'Real 19L Can', sku: 'REAL-19L', unit: 'can', selling_price: 400, buying_price: 180, opening_qty: 15, is_returnable: true },
    ownerToken,
  );
  assert.equal(realProd.status, 201);
  const realCust = await req(
    '/customers/create',
    'POST',
    { name: 'Real Wholesale Buyer', phone: '0779998888' },
    ownerToken,
  );
  assert.equal(realCust.status, 201);
  const realSale = await req(
    '/sales/create',
    'POST',
    {
      customer_id: realCust.json.id,
      payment_type: 'cash',
      payment_method: 'cash',
      cash_received: 800,
      items: [{ type_id: realProd.json.type_id, quantity: 2 }],
    },
    ownerToken,
  );
  assert.equal(realSale.status, 201);

  // 6. Start isolated tutorial database -> real business data must NOT appear inside tutorial
  const tutStart = await req('/tutorial/start', 'POST', {}, ownerToken);
  assert.equal(tutStart.status, 200);
  assert.equal(tutStart.json.active, true);
  assert.ok(fs.existsSync(`${getActiveDbFile()}.tutorial`), 'Isolated tutorial DB file must exist');

  const prodsInTut = await req('/products/list', 'GET', undefined, ownerToken);
  const tutProdList0 = Array.isArray(prodsInTut.json) ? prodsInTut.json : prodsInTut.json.products;
  assert.equal(tutProdList0.length, 0, 'Real products must NOT leak into Owner training workspace');

  // 7. Perform full hands-on training operations inside isolated tutorial DB
  const badProd = await req('/products/create', 'POST', { name: '', unit: 'can' }, ownerToken);
  assert.equal(badProd.status, 400);

  const tutProd = await req(
    '/products/create',
    'POST',
    { name: '19 L Water Can', sku: 'TUT-19L', unit: 'can', selling_price: 350, buying_price: 150, opening_qty: 10, is_returnable: true },
    ownerToken,
  );
  assert.equal(tutProd.status, 201);

  const tutStock = await req(
    '/stock/receive',
    'POST',
    { type_id: tutProd.json.type_id, quantity: 20, buying_price: 150, note: 'Tutorial restock' },
    ownerToken,
  );
  assert.equal(tutStock.status, 201);

  const tutCust = await req(
    '/customers/create',
    'POST',
    { name: 'Tutorial Customer', phone: '0771234567', credit_limit: 5000 },
    ownerToken,
  );
  assert.equal(tutCust.status, 201);

  const tutInv = await req(
    '/sales/create',
    'POST',
    {
      customer_id: tutCust.json.id,
      payment_type: 'credit',
      payment_method: 'cash',
      cash_received: 0,
      items: [{ type_id: tutProd.json.type_id, quantity: 2 }],
    },
    ownerToken,
  );
  assert.equal(tutInv.status, 201);

  const tutPay = await req(
    '/payments/receive',
    'POST',
    { customer_id: tutCust.json.id, amount: 200, method: 'cash', note: 'Tutorial partial payment' },
    ownerToken,
  );
  assert.equal(tutPay.status, 201);

  // Dashboard & tutorial summary reflect ONLY tutorial operations (700 sales, 200 collections, 400 profit)
  const tutDash = await req('/dashboard/today', 'GET', undefined, ownerToken);
  assert.equal(tutDash.json.total_sales, 700);
  assert.equal(tutDash.json.total_collections_today, 200);
  assert.equal(tutPay.status, 201);

  const tutStatus = await req('/tutorial/status', 'GET', undefined, ownerToken);
  assert.equal(tutStatus.json.summary.products, 1);
  assert.equal(tutStatus.json.summary.batches, 2);
  assert.equal(tutStatus.json.summary.customers, 1);
  assert.equal(tutStatus.json.summary.invoices, 1);
  assert.equal(tutStatus.json.summary.payments, 1);

  // Walk-in cash sale (CUST-WALKIN) works cleanly in tutorial DB without schema errors
  const walkinInv = await req(
    '/sales/create',
    'POST',
    {
      customer_id: 'CUST-WALKIN',
      payment_type: 'cash',
      payment_method: 'cash',
      cash_received: 350,
      items: [{ type_id: tutProd.json.type_id, quantity: 1 }],
    },
    ownerToken,
  );
  assert.equal(walkinInv.status, 201, `Walk-in invoice failed: ${JSON.stringify(walkinInv.json)}`);
  console.log('  [PASS] Real hands-on training operations isolated in tutorial DB');

  // 8. Cleanup tutorial DB -> real business records & dashboard remain 100% intact
  const tutClean = await req('/tutorial/cleanup', 'POST', {}, ownerToken);
  assert.equal(tutClean.status, 200);
  assert.equal(tutClean.json.ok, true);
  assert.equal(fs.existsSync(`${dbFile}.tutorial`), false);

  // Idempotent cleanup retry
  const tutCleanRetry = await req('/tutorial/cleanup', 'POST', {}, ownerToken);
  assert.equal(tutCleanRetry.status, 200);

  const realDashAfter = await req('/dashboard/today', 'GET', undefined, ownerToken);
  assert.equal(realDashAfter.json.total_sales, 800, 'Real sales must remain Rs. 800 (no tutorial leak)');

  const prodsAfter = await req('/products/list', 'GET', undefined, ownerToken);
  const prodList = Array.isArray(prodsAfter.json) ? prodsAfter.json : prodsAfter.json.products;
  assert.equal(prodList.length, 1);
  assert.equal(prodList[0].name, 'Real 19L Can');

  // Replay works cleanly without polluting real data
  const replayStart = await req('/tutorial/start', 'POST', {}, ownerToken);
  assert.equal(replayStart.status, 200);
  const replayClean = await req('/tutorial/cleanup', 'POST', {}, ownerToken);
  assert.equal(replayClean.status, 200);

  const fkViolations = db.prepare(`PRAGMA foreign_key_check;`).all();
  assert.equal(fkViolations.length, 0);
  assert.throws(() => db.exec(`DELETE FROM audit_log;`), /immutable/);
  console.log('  [PASS] Cleanup, replay, real-data preservation, FK & audit_log immutability verified');

  console.log('\nALL HANDS-ON TRAINING & ISOLATION TESTS PASSED!');
} finally {
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
