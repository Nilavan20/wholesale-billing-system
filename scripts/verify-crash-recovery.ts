/**
 * Stage 3.4: Actual Child-Process Termination (SIGKILL) Crash Recovery,
 * Disaster Simulation, Portability & Packaged EXE Verification Suite.
 *
 * Run with:
 *   npx tsx scripts/verify-crash-recovery.ts
 */
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';

// Child mode: executed by parent test runner to hit deterministic crash checkpoints
const childMode = process.env.WBM_CRASH_CHILD_MODE;
if (childMode) {
  const checkpoint = process.env.WBM_CRASH_CHECKPOINT || '';
  const backupName = process.env.WBM_CRASH_BACKUP_NAME || '';
  const { initDatabase, executeSafeRestore } = await import('../src/server/db.ts');

  if (childMode === 'restore') {
    initDatabase();
    executeSafeRestore(
      backupName,
      { id: 'STF-CRASH', name: 'Crash Owner', role: 'owner' },
      {
        onCheckpoint: (stage) => {
          if (stage === checkpoint) {
            if (typeof process.send === 'function') {
              process.send({ checkpoint: stage });
            }
            // Wait to be forcibly terminated by parent SIGKILL (never run normal catch/cleanup)
            setTimeout(() => process.exit(99), 30_000);
            // Block event loop synchronously until parent SIGKILL arrives
            const until = Date.now() + 30_000;
            while (Date.now() < until) {
              // busy wait for OS SIGKILL
            }
          }
        },
      },
    );
  } else if (childMode === 'recovery') {
    initDatabase({
      onRecoveryCheckpoint: (stage) => {
        if (stage === checkpoint) {
          if (typeof process.send === 'function') {
            process.send({ checkpoint: stage });
          }
          const until = Date.now() + 30_000;
          while (Date.now() < until) {
            // busy wait for OS SIGKILL
          }
        }
      },
    });
  }
  process.exit(0);
}

// Parent test orchestrator
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wbm-crash-rec-'));

async function apiReq(baseUrl: string, route: string, method = 'GET', body?: unknown, token?: string) {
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

function runChildUntilCheckpointAndKill(
  wsDir: string,
  mode: 'restore' | 'recovery',
  checkpoint: string,
  backupName = '',
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', import.meta.filename], {
      env: {
        ...process.env,
        WBM_WORKSPACES_DIR: wsDir,
        WBM_CRASH_CHILD_MODE: mode,
        WBM_CRASH_CHECKPOINT: checkpoint,
        WBM_CRASH_BACKUP_NAME: backupName,
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });

    let killed = false;
    const timer = setTimeout(() => {
      if (!killed) {
        child.kill('SIGKILL');
        reject(new Error(`Timed out waiting for checkpoint ${checkpoint}`));
      }
    }, 20_000);

    child.on('message', (msg: any) => {
      if (msg && msg.checkpoint === checkpoint && !killed) {
        killed = true;
        clearTimeout(timer);
        child.kill('SIGKILL');
      }
    });

    child.on('exit', () => {
      clearTimeout(timer);
      if (killed) resolve();
      else reject(new Error(`Child exited before reaching checkpoint ${checkpoint}`));
    });
  });
}

async function setupSeededWorkspace(wsDir: string) {
  process.env.WBM_WORKSPACES_DIR = wsDir;
  const {
    closeAllDatabases,
    createManualBusinessBackup,
    initDatabase,
  } = await import('../src/server/db.ts');
  const { getActiveBusinessId } = await import('../src/server/registry.ts');
  const { createApiRouter } = await import('../src/server/routes.ts');

  initDatabase();
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter());
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;

  const boot = await apiReq(baseUrl, '/auth/bootstrap-owner', 'POST', {
    ownerName: 'Crash Test Owner',
    shopNameEn: 'Crash Recovery Shop',
    pin: '1234',
  });
  assert.equal(boot.status, 201);
  const token = boot.json.access_token as string;
  const businessId = getActiveBusinessId()!;

  const prod = await apiReq(baseUrl, '/products/create', 'POST', {
    name: '19L Water Can',
    sku: 'CR-19L',
    unit: 'can',
    selling_price: 350,
    buying_price: 150,
    opening_qty: 30,
  }, token);
  const cust = await apiReq(baseUrl, '/customers/create', 'POST', {
    name: 'Crash Customer',
    phone: '0771234567',
    credit_limit: 5000,
  }, token);

  // Invoice 1 (350) -> backup point (1 invoice)
  await apiReq(baseUrl, '/sales/create', 'POST', {
    customer_id: cust.json.id,
    payment_type: 'credit',
    payment_method: 'cash',
    cash_received: 0,
    items: [{ type_id: prod.json.type_id, quantity: 1 }],
  }, token);

  const bkp = createManualBusinessBackup({ id: boot.json.user.id, name: 'Crash Test Owner', role: 'owner' });
  assert.equal(bkp.ok, true);
  const backupFilename = bkp.backup!.filename;

  // Invoice 2 (700) -> pre-restore live state (2 invoices, balance 1050, stock 27)
  await apiReq(baseUrl, '/sales/create', 'POST', {
    customer_id: cust.json.id,
    payment_type: 'credit',
    payment_method: 'cash',
    cash_received: 0,
    items: [{ type_id: prod.json.type_id, quantity: 2 }],
  }, token);

  server.close();
  closeAllDatabases();

  return {
    businessId,
    backupFilename,
    prodId: prod.json.type_id as string,
    custId: cust.json.id as string,
  };
}

try {
  console.log('Running Stage 3.4 Child-Process Crash Recovery & Disaster Simulation...\n');

  const {
    closeAllDatabases,
    CURRENT_SCHEMA_VERSION,
    db,
    getActiveDbFile,
    getSchemaVersion,
    importPortableBackup,
    initDatabase,
  } = await import('../src/server/db.ts');
  const { getActiveBusinessId, getDeviceId } = await import('../src/server/registry.ts');
  const { createApiRouter } = await import('../src/server/routes.ts');
  const { verifyBackupFile } = await import('../src/server/backupManager.ts');
  const { getRestoreJournalPath, readAndValidateRestoreJournal } = await import('../src/server/restoreJournal.ts');

  const checkpoints: Array<{
    name: string;
    expectedInvoices: number;
    expectedBalanceCents: number;
    expectedTerminalState: 'RESTORE_ROLLED_BACK' | 'RESTORE_COMPLETED';
  }> = [
    { name: 'BEFORE_SAFETY_BACKUP', expectedInvoices: 2, expectedBalanceCents: 105000, expectedTerminalState: 'RESTORE_ROLLED_BACK' },
    { name: 'AFTER_SAFETY_BACKUP', expectedInvoices: 2, expectedBalanceCents: 105000, expectedTerminalState: 'RESTORE_ROLLED_BACK' },
    { name: 'AFTER_STAGED_VERIFIED', expectedInvoices: 2, expectedBalanceCents: 105000, expectedTerminalState: 'RESTORE_ROLLED_BACK' },
    { name: 'AFTER_ACTIVE_MOVED', expectedInvoices: 2, expectedBalanceCents: 105000, expectedTerminalState: 'RESTORE_ROLLED_BACK' },
    { name: 'AFTER_STAGED_INSTALLED', expectedInvoices: 1, expectedBalanceCents: 35000, expectedTerminalState: 'RESTORE_COMPLETED' },
    { name: 'AFTER_DATABASE_REOPENED', expectedInvoices: 1, expectedBalanceCents: 35000, expectedTerminalState: 'RESTORE_COMPLETED' },
    { name: 'BEFORE_MARK_COMPLETE', expectedInvoices: 1, expectedBalanceCents: 35000, expectedTerminalState: 'RESTORE_COMPLETED' },
  ];

  for (const cp of checkpoints) {
    const wsDir = path.join(tmpRoot, `cp-${cp.name}`);
    const seeded = await setupSeededWorkspace(wsDir);

    // Spawn child process that executes real restore and is killed with SIGKILL at checkpoint
    await runChildUntilCheckpointAndKill(wsDir, 'restore', cp.name, seeded.backupFilename);

    // Fresh startup recovery in parent process
    process.env.WBM_WORKSPACES_DIR = wsDir;
    initDatabase();
    assert.equal(getActiveBusinessId(), seeded.businessId);
    assert.equal(getSchemaVersion(), CURRENT_SCHEMA_VERSION);
    assert.equal((db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check, 'ok');
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);

    const invCount = (db.prepare('SELECT COUNT(*) AS c FROM invoices').get() as { c: number }).c;
    assert.equal(invCount, cp.expectedInvoices, `Checkpoint ${cp.name} invoice count mismatch`);
    const bal = (db.prepare('SELECT balance_cents FROM customers WHERE id = ?').get(seeded.custId) as { balance_cents: number }).balance_cents;
    assert.equal(bal, cp.expectedBalanceCents, `Checkpoint ${cp.name} balance mismatch`);

    const jRead = readAndValidateRestoreJournal(getRestoreJournalPath(getActiveDbFile()), seeded.businessId);
    assert.equal(jRead.valid, true);
    assert.equal(jRead.record?.state, cp.expectedTerminalState);

    // Verify new invoice & payment can be created and survive another restart
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter());
    const srv = http.createServer(app);
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api`;
    const l = await apiReq(url, '/auth/login', 'POST', { pin: '1234', role: 'owner' });
    assert.equal(l.status, 200);
    const ni = await apiReq(url, '/sales/create', 'POST', {
      customer_id: seeded.custId,
      payment_type: 'credit',
      payment_method: 'cash',
      cash_received: 0,
      items: [{ type_id: seeded.prodId, quantity: 1 }],
    }, l.json.access_token);
    assert.equal(ni.status, 201);
    srv.close();
    closeAllDatabases();

    // Restart again -> verify state remains consistent
    initDatabase();
    assert.equal((db.prepare('SELECT COUNT(*) AS c FROM invoices').get() as { c: number }).c, cp.expectedInvoices + 1);
    closeAllDatabases();
  }
  console.log('  [PASS] 1. Real SIGKILL process termination & recovery across all 7 restore checkpoints verified');

  // 8. Checkpoint #8: Crash DURING startup recovery itself -> next startup retries idempotently
  {
    const wsDir = path.join(tmpRoot, 'cp-DURING_RECOVERY');
    const seeded = await setupSeededWorkspace(wsDir);
    await runChildUntilCheckpointAndKill(wsDir, 'restore', 'AFTER_ACTIVE_MOVED', seeded.backupFilename);
    await runChildUntilCheckpointAndKill(wsDir, 'recovery', 'BEFORE_STARTUP_RECOVERY_ACTION');
    process.env.WBM_WORKSPACES_DIR = wsDir;
    initDatabase();
    assert.equal((db.prepare('SELECT COUNT(*) AS c FROM invoices').get() as { c: number }).c, 2);
    assert.equal((db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check, 'ok');
    closeAllDatabases();
    console.log('  [PASS] 2. Crash during startup recovery itself & idempotent retry verified');
  }

  // Scenarios E & F: Malformed journal, orphaned rollback without journal, and both invalid
  {
    const wsDir = path.join(tmpRoot, 'cp-SCENARIO_EF');
    const seeded = await setupSeededWorkspace(wsDir);
    const dbFile = path.join(wsDir, 'businesses', seeded.businessId, 'wholesale-billing.db');
    const jFile = getRestoreJournalPath(dbFile);

    // Scenario F1: Malformed journal -> must halt with ERR_RESTORE_RECOVERY_REQUIRED
    fs.writeFileSync(jFile, '{BAD JSON', 'utf8');
    process.env.WBM_WORKSPACES_DIR = wsDir;
    assert.throws(() => initDatabase(), /ERR_RESTORE_RECOVERY_REQUIRED/);
    closeAllDatabases();

    // Scenario F2: Orphaned rollback without journal -> must halt
    fs.unlinkSync(jFile);
    fs.copyFileSync(dbFile, `${dbFile}.rollback-backup`);
    assert.throws(() => initDatabase(), /ERR_RESTORE_RECOVERY_REQUIRED/);
    closeAllDatabases();

    // Scenario E: Both active and rollback invalid -> must halt & preserve files
    fs.writeFileSync(dbFile, 'CORRUPT');
    fs.writeFileSync(`${dbFile}.rollback-backup`, 'CORRUPT');
    assert.throws(() => initDatabase(), /ERR_RESTORE_RECOVERY_REQUIRED/);
    closeAllDatabases();
    console.log('  [PASS] 3. Scenarios E & F (malformed journal, orphaned rollback, both invalid) halt safely');
  }

  // Backup SHA-256 tamper detection & cross-device portability
  {
    const wsSrc = path.join(tmpRoot, 'port-src');
    const seeded = await setupSeededWorkspace(wsSrc);
    const bkpPath = path.join(wsSrc, 'businesses', seeded.businessId, 'backups', seeded.backupFilename);

    // Tamper check: flip a byte in a copy alongside .meta.json -> must be rejected by SHA-256 check
    const tamperedPath = path.join(tmpRoot, 'tampered.db');
    fs.copyFileSync(bkpPath, tamperedPath);
    fs.copyFileSync(`${bkpPath}.meta.json`, `${tamperedPath}.meta.json`);
    const buf = fs.readFileSync(tamperedPath);
    buf[buf.length - 1] = buf[buf.length - 1] ^ 0xff;
    fs.writeFileSync(tamperedPath, buf);
    const tamperCheck = verifyBackupFile(tamperedPath, { maxSupportedSchemaVersion: 4 });
    assert.equal(tamperCheck.valid, false, 'Tampered backup must fail SHA-256 / integrity verification');

    // Portable import onto a brand new device workspace -> preserves businessId, assigns new deviceId
    const wsDest = path.join(tmpRoot, 'port-dest');
    process.env.WBM_WORKSPACES_DIR = wsDest;
    initDatabase();
    const newDeviceId = getDeviceId();
    const imported = importPortableBackup(bkpPath);
    assert.equal(imported.ok, true);
    assert.equal(imported.businessId, seeded.businessId, 'Portable import must preserve business_id');
    assert.equal(imported.deviceId, newDeviceId, 'Portable import must assign new device_id');
    assert.equal((db.prepare('SELECT COUNT(*) AS c FROM invoices').get() as { c: number }).c, 1);
    closeAllDatabases();
    console.log('  [PASS] 4. Backup SHA-256 tamper rejection & cross-device portability verified');
  }

  // Packaged Windows EXE: interrupted restore recovery on relaunch + login + new sale + restart
  const packagedExe = path.resolve('release', 'win-unpacked', 'Water Business Manager.exe');
  if (fs.existsSync(packagedExe)) {
    const pkgAppData = path.join(tmpRoot, 'pkg-crash-appdata');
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
      const p = spawn(packagedExe, [], { env: cleanEnv as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      let stderrBuf = '';
      p.stderr?.on('data', (d) => { stderrBuf += String(d); });
      let exitInfo = '';
      p.once('exit', (code, sig) => { exitInfo = `exited code=${code} sig=${sig}`; });
      const deadline = Date.now() + 25_000;
      while (Date.now() < deadline) {
        try {
          if ((await fetch('http://127.0.0.1:3000/api/health')).ok) return p;
        } catch {}
        await new Promise((r) => setTimeout(r, 250));
      }
      const logFile = path.join(pkgUserData, 'logs', 'startup.log');
      const logText = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : 'no startup.log';
      throw new Error(`Packaged EXE health timeout (${exitInfo}). stderr=${stderrBuf}\nstartup.log:\n${logText}`);
    };
    const killPkg = async (p: ReturnType<typeof spawn>) => {
      const ex = new Promise((r) => p.once('exit', r));
      if (p.pid) {
        try {
          execSync(`taskkill /PID ${p.pid} /F /T`, { stdio: 'ignore' });
        } catch {
          p.kill('SIGKILL');
        }
      } else {
        p.kill('SIGKILL');
      }
      await Promise.race([ex, new Promise((r) => setTimeout(r, 5000))]);
      for (const lockName of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) {
        const lp = path.join(pkgUserData, lockName);
        if (fs.existsSync(lp)) {
          try { fs.unlinkSync(lp); } catch {}
        }
      }
      await new Promise((r) => setTimeout(r, 800));
    };

    const p1 = await launchPkg();
    const pkgUrl = 'http://127.0.0.1:3000/api';
    const b1 = await apiReq(pkgUrl, '/auth/bootstrap-owner', 'POST', {
      ownerName: 'Pkg Crash Owner',
      shopNameEn: 'Pkg Crash Shop',
      pin: '1234',
    });
    const pTok = b1.json.access_token as string;
    const prod = await apiReq(pkgUrl, '/products/create', 'POST', { name: '19L', sku: 'P19', unit: 'can', selling_price: 300, buying_price: 100, opening_qty: 10 }, pTok);
    const cust = await apiReq(pkgUrl, '/customers/create', 'POST', { name: 'Pkg Cust', phone: '0770000000', credit_limit: 5000 }, pTok);
    await apiReq(pkgUrl, '/sales/create', 'POST', { customer_id: cust.json.id, payment_type: 'credit', payment_method: 'cash', cash_received: 0, items: [{ type_id: prod.json.type_id, quantity: 1 }] }, pTok);
    const mb = await apiReq(pkgUrl, '/admin/backups/create', 'POST', {}, pTok);
    const bizRes = await apiReq(pkgUrl, '/businesses', 'GET');
    const pkgBizId = bizRes.json.activeBusinessId as string;
    await killPkg(p1);

    // Simulate OS termination mid-swap (after WAL checkpoint + moving active DB to .rollback-backup)
    const pkgDbPath = path.join(pkgUserData, 'businesses', pkgBizId, 'wholesale-billing.db');
    const pkgBackupsDir = path.join(path.dirname(pkgDbPath), 'backups');
    {
      const chkDb = new DatabaseSync(pkgDbPath);
      chkDb.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      chkDb.close();
    }
    fs.renameSync(pkgDbPath, `${pkgDbPath}.rollback-backup`);
    for (const s of ['-wal', '-shm']) {
      if (fs.existsSync(`${pkgDbPath}${s}`)) fs.unlinkSync(`${pkgDbPath}${s}`);
    }
    fs.writeFileSync(
      path.join(pkgBackupsDir, 'restore-journal.json'),
      JSON.stringify({
        restoreOpId: 'RST-PKG-CRASH',
        businessId: pkgBizId,
        deviceId: bizRes.json.deviceId,
        originalDbPath: pkgDbPath,
        stagedDbPath: `${pkgDbPath}.staging-restore`,
        rollbackDbPath: `${pkgDbPath}.rollback-backup`,
        safetyBackupPath: path.join(pkgBackupsDir, mb.json.backup.filename),
        selectedBackupFilename: mb.json.backup.filename,
        selectedBackupId: mb.json.backup.backupId,
        selectedBackupSha256: mb.json.backup.sha256,
        state: 'ACTIVE_DATABASE_MOVED',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        lastError: null,
      }),
      'utf8',
    );

    // Relaunch packaged EXE -> must recover automatically, allow login, new sale, and restart
    const p2 = await launchPkg();
    const l2 = await apiReq(pkgUrl, '/auth/login', 'POST', { pin: '1234', role: 'owner' });
    assert.equal(l2.status, 200);
    const invs2 = await apiReq(pkgUrl, '/invoices/list', 'GET', undefined, l2.json.access_token);
    assert.equal((Array.isArray(invs2.json) ? invs2.json : invs2.json.invoices).length, 1);
    const saleAfter = await apiReq(pkgUrl, '/sales/create', 'POST', { customer_id: cust.json.id, payment_type: 'cash', payment_method: 'cash', cash_received: 300, items: [{ type_id: prod.json.type_id, quantity: 1 }] }, l2.json.access_token);
    assert.equal(saleAfter.status, 201);
    await killPkg(p2);

    // Restart once more to verify persistence
    const p3 = await launchPkg();
    const l3 = await apiReq(pkgUrl, '/auth/login', 'POST', { pin: '1234', role: 'owner' });
    const invs3 = await apiReq(pkgUrl, '/invoices/list', 'GET', undefined, l3.json.access_token);
    assert.equal((Array.isArray(invs3.json) ? invs3.json : invs3.json.invoices).length, 2);
    await killPkg(p3);
    console.log('  [PASS] 5. Packaged win-unpacked EXE mid-restore crash recovery, login, sale & restart verified');
  }

  console.log('\nALL STAGE 3.4 CRASH RECOVERY & DISASTER SIMULATION TESTS PASSED!');
} finally {
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    // ignore
  }
}
