import express from 'express';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import {
  closeAllDatabases,
  createPreUpdateBackup,
  initDatabase,
  runDailyAutoBackup,
  runPostUpdateHealthCheck,
} from '../src/server/db.ts';
import { createApiRouter } from '../src/server/routes.ts';

export interface DesktopServerHandle {
  server: http.Server;
  port: number;
  url: string;
  createPreUpdateBackup: (
    currentVersion: string,
    nextVersion?: string | null,
  ) => { ok: boolean; path?: string; error?: string };
  verifyHealth: () => ReturnType<typeof runPostUpdateHealthCheck>;
  closeDatabase: () => void;
}

function listenOnPort(app: express.Express, port: number, host: string): Promise<http.Server> {
  return new Promise((resolve, reject) => {
    const srv = app.listen(port, host, () => resolve(srv));
    srv.once('error', (err) => reject(err));
  });
}

export async function startDesktopServer(
  distDir: string,
  preferredPort = 3000,
): Promise<DesktopServerHandle> {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error(`Missing frontend build at ${distDir}. Run npm run build:desktop first.`);
  }

  initDatabase();
  runDailyAutoBackup(7);

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'wholesale-water-billing', mode: 'desktop' });
  });

  app.get('/api/health/deep', (_req, res) => {
    const health = runPostUpdateHealthCheck();
    res.status(health.ok ? 200 : 503).json(health);
  });

  app.use('/api', createApiRouter());
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });

  const host = '127.0.0.1';
  let server: http.Server;
  try {
    server = await listenOnPort(app, preferredPort, host);
  } catch {
    server = await listenOnPort(app, 0, host);
  }

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : preferredPort;
  return {
    server,
    port: actualPort,
    url: `http://${host}:${actualPort}`,
    createPreUpdateBackup,
    verifyHealth: runPostUpdateHealthCheck,
    closeDatabase: () => {
      closeAllDatabases();
    },
  };
}
