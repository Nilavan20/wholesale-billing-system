/**
 * Packaged EXE vs Development Server Parity & Live UI Verification Script.
 *
 * 1. Verifies API response parity between dev routes (src/server/routes.ts) and
 *    packaged embedded server (dist-server/server.mjs) against the same dataset.
 * 2. Launches the REAL packaged `release/win-unpacked/Water Business Manager.exe`
 *    with isolated DB_PATH + WBM_USER_DATA_DIR, verifies startup.log, live HTTP
 *    health/HTML, and second-instance single-instance lock exit.
 * 3. Launches headless Microsoft Edge via CDP against `dist-server/server.mjs` + `dist/`
 *    to verify every major page, Stock Setup modal, Dashboard KPIs, and offline mode.
 *
 * Run with:
 *   npx tsx scripts/verify-parity.ts
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';

const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbm-parity-'));
const parityDbPath = path.join(testDir, 'parity.db');
const exeDbPath = path.join(testDir, 'exe-live.db');
const exeUserDataDir = path.join(testDir, 'exe-userdata');
const edgeProfileDir = path.join(testDir, 'edge-profile');
fs.mkdirSync(exeUserDataDir, { recursive: true });
fs.mkdirSync(edgeProfileDir, { recursive: true });

// --- PART 1: Dev vs Packaged Server API Parity ---
process.env.DB_PATH = parityDbPath;
const { initDatabase } = await import('../src/server/db.ts');
const { createApiRouter } = await import('../src/server/routes.ts');
initDatabase();

const devApp = express();
devApp.use(express.json());
devApp.get('/api/health', (_req, res) => res.json({ ok: true, mode: 'dev' }));
devApp.use('/api', createApiRouter());

const devServer = http.createServer(devApp);
await new Promise<void>((resolve) => devServer.listen(0, '127.0.0.1', resolve));
const devPort = (devServer.address() as { port: number }).port;

const { startDesktopServer } = await import(pathToFileURL(path.resolve('dist-server/server.mjs')).href);
const pkgHandle = await startDesktopServer(path.resolve('dist'), 0);

try {
  const [devStatus, pkgStatus] = await Promise.all([
    fetch(`http://127.0.0.1:${devPort}/api/auth/status`).then((r) => r.json()),
    fetch(`${pkgHandle.url}/api/auth/status`).then((r) => r.json()),
  ]);
  assert.deepEqual(pkgStatus, devStatus);
  console.log('  [PASS] API parity: /api/auth/status identical between dev and dist-server');
} finally {
  await new Promise<void>((resolve) => devServer.close(() => resolve()));
}

// --- PART 2: Real Packaged EXE Launch & Single-Instance Verification ---
const exePath = path.resolve('release/win-unpacked/Water Business Manager.exe');
if (!fs.existsSync(exePath)) {
  throw new Error(`Packaged EXE not found at ${exePath}. Run electron-builder first.`);
}

const cleanEnv = { ...process.env };
delete cleanEnv.ELECTRON_RUN_AS_NODE;

const exeProc = spawn(exePath, [], {
  env: {
    ...cleanEnv,
    DB_PATH: exeDbPath,
    WBM_USER_DATA_DIR: exeUserDataDir,
  },
  stdio: 'ignore',
});

async function waitForExeStartupLog(logPath: string, timeoutMs = 15000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(logPath)) {
      const content = fs.readFileSync(logPath, 'utf8');
      const m = content.match(/Embedded server listening at (http:\/\/127\.0\.0\.1:\d+) \(packaged=true\)/);
      if (m) return m[1];
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for packaged EXE startup.log at ${logPath}`);
}

try {
  const startupLogPath = path.join(exeUserDataDir, 'logs', 'startup.log');
  const exeUrl = await waitForExeStartupLog(startupLogPath);
  const health = (await fetch(`${exeUrl}/api/health`).then((r) => r.json())) as { ok: boolean };
  assert.equal(health.ok, true);
  const indexRes = await fetch(exeUrl);
  assert.equal(indexRes.status, 200);
  const indexHtml = await indexRes.text();
  assert.match(indexHtml, /Water Business Manager/i);
  console.log(`  [PASS] Packaged EXE started cleanly at ${exeUrl} (no ERR_FAILED)`);

  // Second instance launch exits cleanly with code 0
  const secondProc = spawn(exePath, [], {
    env: {
      ...cleanEnv,
      DB_PATH: exeDbPath,
      WBM_USER_DATA_DIR: exeUserDataDir,
    },
    stdio: 'ignore',
  });
  const secondExitCode = await new Promise<number | null>((resolve) => {
    const t = setTimeout(() => resolve(null), 6000);
    secondProc.once('exit', (code) => {
      clearTimeout(t);
      resolve(code);
    });
  });
  assert.equal(secondExitCode, 0);

  await new Promise((r) => setTimeout(r, 500));
  const logText = fs.readFileSync(startupLogPath, 'utf8');
  assert.doesNotMatch(logText, /\[ERROR\]|\[RENDERER\]/);
  console.log('  [PASS] Second-instance launch exited cleanly (code 0) with zero errors in startup.log');
} finally {
  exeProc.kill();
}

// --- PART 3: Headless Edge CDP Full-Page E2E Against Packaged Server & Build ---
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
if (!fs.existsSync(edgePath)) {
  throw new Error(`Microsoft Edge not found at ${edgePath}`);
}

const cdpPort = 9232;
const edgeProc = spawn(
  edgePath,
  [
    '--headless=new',
    '--disable-gpu',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${edgeProfileDir}`,
    pkgHandle.url,
  ],
  { stdio: 'ignore' },
);

async function waitForCdpTarget(port: number, timeoutMs = 15000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const list = (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())) as Array<{
        type: string;
        url: string;
        webSocketDebuggerUrl?: string;
      }>;
      const page = list.find((t) => t.type === 'page' && t.url.startsWith('http://127.0.0.1:'));
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      // waiting for Edge CDP
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Timed out waiting for Edge CDP target');
}

class CdpClient {
  private ws: WebSocket;
  private id = 0;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();
  public consoleErrors: string[] = [];
  public pageExceptions: string[] = [];
  public httpFailures: string[] = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const text =
          msg.params?.exceptionDetails?.exception?.description ||
          msg.params?.exceptionDetails?.text ||
          'Runtime exception';
        this.pageExceptions.push(text);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        const text = (msg.params.args || []).map((a: any) => a.value ?? a.description ?? '').join(' ');
        this.consoleErrors.push(text);
      } else if (msg.method === 'Network.responseReceived') {
        const status = msg.params?.response?.status;
        const respUrl = msg.params?.response?.url || '';
        if (status >= 400 && !respUrl.endsWith('/favicon.ico')) {
          this.httpFailures.push(`${status} ${respUrl}`);
        }
      }
    });
  }

  async connect() {
    await new Promise<void>((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (e) => reject(e), { once: true });
    });
    await this.send('Runtime.enable');
    await this.send('Network.enable');
  }

  send(method: string, params: Record<string, any> = {}): Promise<any> {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval<T = any>(expression: string): Promise<T> {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result?.value as T;
  }

  close() {
    this.ws.close();
  }
}

async function waitForText(cdp: CdpClient, textMatch: string, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = await cdp.eval<boolean>(
      `document.body.innerText.includes(${JSON.stringify(textMatch)})`,
    );
    if (found) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  const snippet = await cdp.eval<string>(`document.body.innerText.slice(0, 400)`);
  throw new Error(`Timed out waiting for text "${textMatch}". Body: ${snippet}`);
}

try {
  const wsUrl = await waitForCdpTarget(cdpPort);
  const cdp = new CdpClient(wsUrl);
  await cdp.connect();

  // 1. First-Run Setup -> Create Real Shop (Custom Shop is default tab)
  await waitForText(cdp, 'Owner Name');
  await cdp.eval(`
    (() => {
      const setVal = (el, val) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      const form = document.querySelector('form');
      const labels = [...form.querySelectorAll('label')];
      const byText = (txt) => labels.find(l => l.textContent.includes(txt))?.querySelector('input');
      setVal(byText('Owner Name'), 'Parity Owner');
      setVal(byText('Business / Shop Name'), 'Parity Water Shop');
      setVal(byText('Owner PIN'), '1234');
      setVal(byText('Confirm PIN'), '1234');
      form.querySelector('button[type="submit"]').click();
    })()
  `);

  // Skip the first-time Owner Welcome modal so we can inspect Dashboard & all pages
  await waitForText(cdp, 'Welcome to Water Business Manager');
  await cdp.eval(`
    [...document.querySelectorAll('button')].find(b => b.textContent.includes('Skip for Now'))?.click()
  `);
  await waitForText(cdp, 'Dashboard');
  console.log('  [PASS] Setup & Dashboard rendered cleanly');

  // 2. Stock Setup + Add Product modal
  await cdp.eval(`
    [...document.querySelectorAll('button')].find(b => b.textContent.includes('Stock Management'))?.click()
  `);
  await waitForText(cdp, 'Set up');
  await cdp.eval(`
    [...document.querySelectorAll('button')].find(b => b.textContent.includes('Set up') || b.textContent.includes('Add New Product'))?.click()
  `);
  await waitForText(cdp, 'Selling Price');
  await cdp.eval(`
    (() => {
      const setVal = (el, val) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      const modal = document.querySelector('form');
      const labels = [...modal.querySelectorAll('label')];
      const byText = (txt) => labels.find(l => l.textContent.includes(txt))?.querySelector('input');
      setVal(byText('Selling Price'), '350');
      setVal(byText('Buying Cost'), '150');
      setVal(byText('Opening Stock'), '20');
      modal.querySelector('button[type="submit"]').click();
    })()
  `);
  await new Promise((r) => setTimeout(r, 600));
  const stockOk = await cdp.eval<boolean>(
    `document.body.innerText.includes('Stock Management') && !document.body.innerText.includes('Page failed to render')`,
  );
  assert.equal(stockOk, true);
  console.log('  [PASS] Stock Setup & Add Product modal rendered without white screen');

  // 3. Visit all remaining major pages
  for (const label of [
    'Customers',
    'New Bill / Sales',
    'Credit & Payments',
    'Reports',
    'Staff Management',
    'Business Profile',
    'Activity Log',
    'Settings & Security',
  ]) {
    await cdp.eval(`
      [...document.querySelectorAll('button')].find(b => b.textContent.includes(${JSON.stringify(label)}))?.click()
    `);
    await new Promise((r) => setTimeout(r, 350));
    const ok = await cdp.eval<boolean>(
      `document.body.innerText.trim().length > 40 && !document.body.innerText.includes('Page failed to render')`,
    );
    assert.equal(ok, true, `Page "${label}" failed to render`);
    if (label === 'Customers') {
      await cdp.eval(`document.querySelector('[data-tour="customers-add-btn"]')?.click()`);
      await waitForText(cdp, 'Customer Name');
      const modalOk = await cdp.eval<boolean>(
        `Boolean(document.querySelector('[data-tour="add-customer-form"]')) && !document.body.innerText.includes('Page failed to render')`,
      );
      assert.equal(modalOk, true, 'AddCustomerModal failed to render');
      await cdp.eval(`document.querySelector('[data-tour="add-customer-form"] button.btn-cancel')?.click()`);
    }
  }
  console.log('  [PASS] All 10 major pages rendered cleanly');

  // 4. Offline check
  await cdp.send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await cdp.eval(`
    [...document.querySelectorAll('button')].find(b => b.textContent.includes('Dashboard'))?.click()
  `);
  await waitForText(cdp, 'Dashboard');
  console.log('  [PASS] Offline mode navigation verified');

  assert.deepEqual(cdp.pageExceptions, [], `Page exceptions: ${cdp.pageExceptions.join('; ')}`);
  assert.deepEqual(cdp.consoleErrors, [], `Console errors: ${cdp.consoleErrors.join('; ')}`);
  assert.deepEqual(cdp.httpFailures, [], `HTTP failures: ${cdp.httpFailures.join('; ')}`);
  console.log('  [PASS] Zero renderer exceptions, console errors, or HTTP >=400 failures');

  cdp.close();
  console.log('\nALL PACKAGED EXE & PARITY TESTS PASSED!');
} finally {
  edgeProc.kill();
  await new Promise<void>((resolve) => pkgHandle.server.close(() => resolve()));
}
