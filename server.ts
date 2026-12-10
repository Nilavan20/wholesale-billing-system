import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { initDatabase } from './src/server/db.ts';
import { startBackupScheduler } from './src/server/backup.ts';
import { createApiRouter } from './src/server/routes.ts';
import { attachBackendSessionCookie, validateBackendSecurityConfig } from './src/server/backendAuth.ts';
import { createAliveHandler } from './src/server/exitOnClose.ts';

async function startServer(): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');
  if (isProd && !fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error('Missing frontend build. Run npm run build before starting in production mode.');
  }

  validateBackendSecurityConfig();
  initDatabase();
  startBackupScheduler();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'wholesale-water-billing' });
  });

  // The desktop launcher sets EXIT_ON_CLOSE=1. Otherwise 204 tells the page not to retry.
  app.get(
    '/api/alive',
    process.env.EXIT_ON_CLOSE === '1'
      ? createAliveHandler(() => process.exit(0))
      : (_req, res) => {
          res.status(204).end();
        },
  );

  app.use('/api', createApiRouter());

  app.use(attachBackendSessionCookie);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? '127.0.0.1';
  app.listen(port, host, () => {
    console.log(`Wholesale Water Billing server running at:`);
    console.log(`  > Local:   http://localhost:${port}/`);
    console.log(`  > Network: http://127.0.0.1:${port}/`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
