/**
 * Stage 3.3: Production-Grade Backup, Restore, Retention & Failure-Injection Verification Suite
 * (including packaged win-unpacked EXE verification in an isolated temp directory).
 *
 * Run with:
 *   npx tsx scripts/verify-backup-restore.ts
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wbm-stage33-'));
const wsDir = path.join(tmpRoot, 'workspace-api');
process.env.WBM_WORKSPACES_DIR = wsDir;

const {
  closeAllDatabases,
  createManualBusinessBackup,
  db,
  executeSafeRestore,
  getActiveDbFile,
  initDatabase,
  listDatabaseBackups,
  runDailyAutoBackup,
} = await import('../src/server/db.ts');
const { getActiveBusinessId } = await import('../src/server/registry.ts');
const { createApiRouter } = await import('../src/server/routes.ts');
const { pruneDailyBackupsSafely, verifyBackupFile } = await import('../src/server/backupManager.ts');

async function apiReq(
  baseUrl: string,
  route: string,
  method = 'GET',
  body?: unknown,
  token?: string,
) {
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

async function startServer() {
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter());
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  return { server, baseUrl: `http://127.0.0.1:${port}/api` };
}

try {
  console.log('Running Stage 3.3 Backup, Restore & Failure-Injection tests...\n');

  initDatabase();
  let srv = await startServer();

  // 1. Setup Business A with Owner + Employee, Product, Customer, Invoice (with WAL activity)
  const bootA = await apiReq(srv.baseUrl, '/auth/bootstrap-owner', 'POST', {
    ownerName: 'Owner A',
    shopNameEn: 'Backup Shop A',
    pin: '1111',
  });
  assert.equal(bootA.status, 201);
  const tokA = bootA.json.access_token as string;
  const bizAId = getActiveBusinessId()!;

  const empA = await apiReq(
    srv.baseUrl,
    '/staff',
    'POST',
    { name: 'Cashier A', role: 'employee', pin: '2222' },
    tokA,
  );
  const empLogin = await apiReq(srv.baseUrl, '/auth/login', 'POST', { pin: '2222', staffId: empA.json.id });
  const empTok = empLogin.json.access_token as string;

  // Permission checks: Employee cannot access owner-only backup/restore endpoints
  assert.equal((await apiReq(srv.baseUrl, '/admin/backups', 'GET', undefined, empTok)).status, 403);
  assert.equal((await apiReq(srv.baseUrl, '/admin/backups/create', 'POST', {}, empTok)).status, 403);
  assert.equal((await apiReq(srv.baseUrl, '/admin/restore-backup', 'POST', { filename: 'x.db' }, empTok)).status, 403);

  const prodA = await apiReq(
    srv.baseUrl,
    '/products/create',
    'POST',
    { name: '19L Can', sku: 'BKP-19L', unit: 'can', selling_price: 350, buying_price: 150, opening_qty: 20 },
    tokA,
  );
  const custA = await apiReq(
    srv.baseUrl,
    '/customers/create',
    'POST',
    { name: 'Backup Cust A', phone: '0771111111', credit_limit: 5000 },
    tokA,
  );
  const inv1 = await apiReq(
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
  );
  assert.equal(inv1.status, 201);

  // 2. Manual verified backup (captures committed WAL data + writes .meta.json)
  const bkpRes = await apiReq(srv.baseUrl, '/admin/backups/create', 'POST', { note: 'Before extra sale' }, tokA);
  assert.equal(bkpRes.status, 201);
  assert.equal(bkpRes.json.ok, true);
  const manualFilename = bkpRes.json.backup.filename as string;
  const backupsDirA = path.join(path.dirname(getActiveDbFile()), 'backups');
  assert.ok(fs.existsSync(path.join(backupsDirA, manualFilename)));
  assert.ok(fs.existsSync(path.join(backupsDirA, `${manualFilename}.meta.json`)));
  assert.equal(bkpRes.json.backup.integrityOk, true);
  assert.equal(bkpRes.json.backup.fkOk, true);
  assert.equal(bkpRes.json.backup.businessId, bizAId);
  console.log('  [PASS] 1. WAL-safe manual backup, metadata sidecar & RBAC permissions verified');

  // 3. Daily auto-backup runs once per day without creating same-day duplicates
  const daily1 = runDailyAutoBackup(7);
  const daily2 = runDailyAutoBackup(7);
  assert.ok(daily1 && fs.existsSync(daily1));
  assert.equal(daily1, daily2, 'Repeated same-day startup must not duplicate daily backup');

  // 4. Create a second invoice AFTER backup, then verify restore rolls back DB state cleanly
  const inv2 = await apiReq(
    srv.baseUrl,
    '/sales/create',
    'POST',
    {
      customer_id: custA.json.id,
      payment_type: 'credit',
      payment_method: 'cash',
      cash_received: 0,
      items: [{ type_id: prodA.json.type_id, quantity: 3 }],
    },
    tokA,
  );
  assert.equal(inv2.status, 201);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM invoices').get() as { c: number }).c, 2);

  // Reject path traversal, corrupt, empty, and future-schema backups
  assert.equal(executeSafeRestore('../evil.db').ok, false);
  fs.writeFileSync(path.join(backupsDirA, 'corrupt.db'), 'BAD BYTES');
  assert.equal(executeSafeRestore('corrupt.db').ok, false);
  fs.writeFileSync(path.join(backupsDirA, 'empty.db'), '');
  assert.equal(executeSafeRestore('empty.db').ok, false);

  const futureBackup = path.join(backupsDirA, 'future-v999.db');
  fs.copyFileSync(path.join(backupsDirA, manualFilename), futureBackup);
  {
    const fdb = new DatabaseSync(futureBackup);
    fdb.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('schema_version', '999')").run();
    fdb.close();
  }
  assert.equal(executeSafeRestore('future-v999.db').ok, false);

  // Failure-injection test 1: failure during replacement rolls back cleanly to working DB (still 2 invoices!)
  const failSwap = executeSafeRestore(
    manualFilename,
    { id: bootA.json.user.id, name: 'Owner A', role: 'owner' },
    {
      duringReplace: () => {
        throw new Error('Simulated disk failure during swap');
      },
    },
  );
  assert.equal(failSwap.ok, false);
  assert.equal(failSwap.rolledBack, true);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM invoices').get() as { c: number }).c, 2, 'Rollback must preserve pre-restore 2 invoices');

  // Valid restore succeeds -> back to 1 invoice, pre_restore safety backup kept, external audit log written
  const okRestore = executeSafeRestore(manualFilename, { id: bootA.json.user.id, name: 'Owner A', role: 'owner' });
  assert.equal(okRestore.ok, true);
  assert.equal(okRestore.restored, true);
  assert.ok(okRestore.safetyBackupPath && fs.existsSync(okRestore.safetyBackupPath));
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM invoices').get() as { c: number }).c, 1, 'Restored DB must have 1 invoice');
  const extAudit = fs.readFileSync(path.join(backupsDirA, 'restore-audit.jsonl'), 'utf8');
  assert.ok(extAudit.includes('RESTORE_FAILED'));
  assert.ok(extAudit.includes('RESTORE_COMPLETED'));
  console.log('  [PASS] 2. Corrupt/empty/future-schema rejection, failure rollback & safe restore verified');

  // 5. Cross-business isolation (Business B backup cannot restore into Business A)
  const createB = await apiReq(srv.baseUrl, '/businesses/create', 'POST', {
    nameEn: 'Backup Shop B',
    ownerName: 'Owner B',
    pin: '3333',
  });
  assert.equal(createB.status, 201);
  const tokB = createB.json.access_token as string;
  const bkpB = await apiReq(srv.baseUrl, '/admin/backups/create', 'POST', {}, tokB);
  assert.equal(bkpB.status, 201);
  const bkpBPath = path.join(path.dirname(getActiveDbFile()), 'backups', bkpB.json.backup.filename);

  // Switch back to Business A and copy Business B's backup file into Business A's backups dir -> MUST BE REJECTED
  assert.equal((await apiReq(srv.baseUrl, '/businesses/switch', 'POST', { businessId: bizAId })).status, 200);
  fs.copyFileSync(bkpBPath, path.join(backupsDirA, 'from-biz-b.db'));
  const crossRestore = executeSafeRestore('from-biz-b.db');
  assert.equal(crossRestore.ok, false, 'Business B backup must NEVER restore into Business A');
  assert.ok((crossRestore.error || '').includes('different business'));

  // 6. Retention cleanup: 10 daily backups -> keep 7, preserve manual & pre_restore, skip when restore.lock exists
  for (let i = 0; i < 10; i++) {
    const fname = `business-${bizAId.slice(0, 8)}-2026120${i}-120000-daily-000${i}.db`;
    fs.copyFileSync(path.join(backupsDirA, manualFilename), path.join(backupsDirA, fname));
    const t = new Date(Date.now() - (10 - i) * 86400_000);
    fs.utimesSync(path.join(backupsDirA, fname), t, t);
  }
  const lockFile = `${getActiveDbFile()}.restore.lock`;
  fs.writeFileSync(lockFile, '1', 'utf8');
  const skippedPrune = pruneDailyBackupsSafely({
    backupsDir: backupsDirA,
    activeDbFile: getActiveDbFile(),
    maxDailyBackups: 7,
    maxSupportedSchemaVersion: 4,
    businessId: bizAId,
  });
  assert.equal(skippedPrune.skippedReason, 'restore_in_progress');
  fs.unlinkSync(lockFile);

  const pruneRes = pruneDailyBackupsSafely({
    backupsDir: backupsDirA,
    activeDbFile: getActiveDbFile(),
    maxDailyBackups: 7,
    maxSupportedSchemaVersion: 4,
    businessId: bizAId,
  });
  assert.ok(pruneRes.deleted.length >= 3);
  assert.ok(fs.existsSync(path.join(backupsDirA, manualFilename)), 'Manual backup must never be pruned');
  console.log('  [PASS] 3. Cross-business isolation, retention policy & lock guard verified');

  // 7. Tutorial isolation: tutorial operations do not create production backups
  assert.equal((await apiReq(srv.baseUrl, '/tutorial/start', 'POST', {}, tokA)).status, 200);
  assert.equal((await apiReq(srv.baseUrl, '/tutorial/cleanup', 'POST', {}, tokA)).status, 200);
  assert.equal(listDatabaseBackups().some((b) => b.filename.includes('tutorial')), false);

  srv.server.close();
  closeAllDatabases();

  // 8. Packaged win-unpacked EXE backup & restore test in isolated WBM_USER_DATA_DIR & APPDATA
  const packagedExe = path.resolve('release', 'win-unpacked', 'Water Business Manager.exe');
  if (fs.existsSync(packagedExe)) {
    const pkgAppData = path.join(tmpRoot, 'packaged-appdata');
    const pkgUserData = path.join(pkgAppData, 'Water Business Manager');
    fs.mkdirSync(pkgUserData, { recursive: true });
    const launchPkg = async () => {
      const cleanEnv: Record<string, string | undefined> = {
        ...process.env,
        APPDATA: pkgAppData,
        WBM_USER_DATA_DIR: pkgUserData,
      };
      delete cleanEnv.ELECTRON_RUN_AS_NODE;
      delete cleanEnv.WBM_WORKSPACES_DIR;
      delete cleanEnv.DB_PATH;
      const p = spawn(packagedExe, [], { env: cleanEnv as NodeJS.ProcessEnv, stdio: 'ignore', windowsHide: true });
      const deadline = Date.now() + 25000;
      while (Date.now() < deadline) {
        try {
          if ((await fetch('http://127.0.0.1:3000/api/health')).ok) return p;
        } catch {}
        await new Promise((r) => setTimeout(r, 250));
      }
      throw new Error('Packaged EXE health timeout');
    };

    const p1 = await launchPkg();
    const pkgUrl = 'http://127.0.0.1:3000/api';
    const b1 = await apiReq(pkgUrl, '/auth/bootstrap-owner', 'POST', {
      ownerName: 'Pkg Owner',
      shopNameEn: 'Packaged Backup Shop',
      pin: '1234',
    });
    assert.equal(b1.status, 201);
    const pTok = b1.json.access_token as string;
    const prod = await apiReq(pkgUrl, '/products/create', 'POST', { name: '19L', sku: 'P19', unit: 'can', selling_price: 300, buying_price: 100, opening_qty: 10 }, pTok);
    const cust = await apiReq(pkgUrl, '/customers/create', 'POST', { name: 'Pkg Cust', phone: '0770000000', credit_limit: 5000 }, pTok);
    await apiReq(pkgUrl, '/sales/create', 'POST', { customer_id: cust.json.id, payment_type: 'credit', payment_method: 'cash', cash_received: 0, items: [{ type_id: prod.json.type_id, quantity: 1 }] }, pTok);

    const mb = await apiReq(pkgUrl, '/admin/backups/create', 'POST', {}, pTok);
    assert.equal(mb.status, 201);
    // Add another invoice, then restore back to 1 invoice
    await apiReq(pkgUrl, '/sales/create', 'POST', { customer_id: cust.json.id, payment_type: 'credit', payment_method: 'cash', cash_received: 0, items: [{ type_id: prod.json.type_id, quantity: 1 }] }, pTok);
    const rr = await apiReq(pkgUrl, '/admin/restore-backup', 'POST', { filename: mb.json.backup.filename }, pTok);
    assert.equal(rr.status, 200);
    assert.equal(rr.json.restored, true);
    p1.kill();
    await new Promise((r) => setTimeout(r, 1500));

    // Restart packaged EXE and verify restored state + ability to accept new invoice
    const p2 = await launchPkg();
    const l2 = await apiReq(pkgUrl, '/auth/login', 'POST', { pin: '1234', role: 'owner' });
    assert.equal(l2.status, 200);
    const invs2 = await apiReq(pkgUrl, '/invoices/list', 'GET', undefined, l2.json.access_token);
    const invRows2 = Array.isArray(invs2.json) ? invs2.json : invs2.json.invoices;
    assert.equal(invRows2.length, 1, 'Restored packaged DB must have 1 invoice after restart');
    const newInvAfter = await apiReq(pkgUrl, '/sales/create', 'POST', { customer_id: cust.json.id, payment_type: 'cash', payment_method: 'cash', cash_received: 300, items: [{ type_id: prod.json.type_id, quantity: 1 }] }, l2.json.access_token);
    assert.equal(newInvAfter.status, 201);
    p2.kill();
    await new Promise((r) => setTimeout(r, 1000));
    console.log('  [PASS] 4. Packaged win-unpacked EXE backup, restore, restart & post-restore sale verified');
  }

  console.log('\nALL STAGE 3.3 BACKUP & RESTORE RELIABILITY TESTS PASSED!');
} finally {
  closeAllDatabases();
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    // ignore
  }
}
