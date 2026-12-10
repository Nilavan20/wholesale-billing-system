const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { autoUpdater } = require('electron-updater');
const { createUpdaterController } = require('./updater.cjs');
const {
  CANONICAL_APP_NAME,
  CANONICAL_APP_ID,
  inspectSqliteFileReadOnly,
  migrateLegacyUserData,
  waitForServerReady,
} = require('./startup-helpers.cjs');

// Permanent canonical application identity (%APPDATA%\Water Business Manager)
app.setName(CANONICAL_APP_NAME);
if (typeof app.setAppUserModelId === 'function') {
  app.setAppUserModelId(CANONICAL_APP_ID);
}
const canonicalUserDataDir = process.env.WBM_USER_DATA_DIR
  ? path.resolve(process.env.WBM_USER_DATA_DIR)
  : path.join(app.getPath('appData'), CANONICAL_APP_NAME);
app.setPath('userData', canonicalUserDataDir);

let mainWindow = null;
let serverHandle = null;
let updaterController = null;
let isQuitting = false;
let serverStarted = false;

function logDiag(level, message) {
  try {
    const logsDir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const logFile = path.join(logsDir, 'startup.log');
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 262144) {
      fs.writeFileSync(logFile, '', 'utf8');
    }
    const line = `[${new Date().toISOString()}] [${level}] ${String(message)}\n`;
    fs.appendFileSync(logFile, line, 'utf8');
  } catch {
    // never fail app execution due to diagnostic logging
  }
}

async function createAppWindow() {
  if (serverStarted) {
    return;
  }
  serverStarted = true;

  const rootDir = path.resolve(__dirname, '..');
  const distDir = path.join(rootDir, 'dist');
  const serverModulePath = path.join(rootDir, 'dist-server', 'server.mjs');

  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error(`Missing frontend build at ${distDir}. Run npm run build:desktop first.`);
  }
  if (!fs.existsSync(serverModulePath)) {
    throw new Error(`Missing desktop server bundle at ${serverModulePath}. Run npm run build:desktop first.`);
  }

  if (app.isPackaged && !process.env.DB_PATH) {
    const userDataDir = app.getPath('userData');
    const appDataDir = app.getPath('appData');
    const legacyUserDataDir = path.join(appDataDir, 'react-example');
    const migResult = migrateLegacyUserData({ userDataDir, legacyUserDataDir, appDataDir });
    if (migResult && migResult.migrated) {
      logDiag('INFO', `Migrated legacy database from ${migResult.sourceDb} to ${migResult.destDb}`);
    } else if (migResult && migResult.recoveryRequired) {
      logDiag('ERROR', `Database recovery required (${migResult.reason}): ${migResult.error || ''}`);
      throw new Error(
        `Database startup halted to protect your business records (${migResult.reason}). ` +
          `${migResult.error || ''} Backups are preserved in ${path.join(userDataDir, 'backups')}.`,
      );
    }
  }

  if (!process.env.DB_PATH) {
    process.env.DB_PATH = app.isPackaged
      ? path.join(app.getPath('userData'), 'wholesale-billing.db')
      : path.join(rootDir, 'data', 'wholesale-billing.db');
  }

  // Apply any Owner-staged SQLite restore atomically after verifying integrity
  const pendingRestorePath = `${process.env.DB_PATH}.pending-restore`;
  if (fs.existsSync(pendingRestorePath)) {
    const checkPending = inspectSqliteFileReadOnly(pendingRestorePath);
    if (checkPending.valid) {
      const backupsDir = path.join(path.dirname(process.env.DB_PATH), 'backups');
      fs.mkdirSync(backupsDir, { recursive: true });
      if (fs.existsSync(process.env.DB_PATH)) {
        const replacedBackup = path.join(backupsDir, `replaced-before-restore-${Date.now()}.db`);
        fs.renameSync(process.env.DB_PATH, replacedBackup);
      }
      for (const suffix of ['-wal', '-shm']) {
        const sidecar = `${process.env.DB_PATH}${suffix}`;
        if (fs.existsSync(sidecar)) {
          fs.unlinkSync(sidecar);
        }
      }
      fs.renameSync(pendingRestorePath, process.env.DB_PATH);
      logDiag('INFO', `Applied verified pending database restore to ${process.env.DB_PATH}`);
    } else {
      logDiag('ERROR', `Rejected corrupt pending restore file: ${checkPending.error || 'invalid'}`);
      fs.unlinkSync(pendingRestorePath);
    }
  }

  const { startDesktopServer } = await import(pathToFileURL(serverModulePath).href);
  serverHandle = await startDesktopServer(distDir, 3000);
  logDiag('INFO', `Embedded server listening at ${serverHandle.url} (packaged=${app.isPackaged})`);
  await waitForServerReady(serverHandle.url, 10000);
  if (typeof serverHandle.verifyHealth === 'function') {
    const health = serverHandle.verifyHealth();
    logDiag('INFO', `Post-startup health check ok=${health.ok} schema=v${health.schemaVersion} integrity=${health.integrityOk}`);
    if (!health.ok) {
      throw new Error(`Database health check failed: ${health.error || 'Database integrity or schema check failed.'}`);
    }
  }

  if (isQuitting) {
    return;
  }

  const windowIconPath = path.join(__dirname, '..', 'assets', 'app.ico');
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: 'Water Business Manager',
    icon: fs.existsSync(windowIconPath) ? windowIconPath : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!isQuitting && mainWindow) {
      mainWindow.maximize();
      mainWindow.show();
    }
  });

  mainWindow.on('restore', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  const isSameOriginAsServer = (targetUrl) => {
    try {
      return new URL(targetUrl).origin === new URL(serverHandle.url).origin;
    } catch {
      return false;
    }
  };
  const openSafeExternal = (targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        shell.openExternal(parsed.toString());
      }
    } catch {
      // ignore invalid URLs
    }
  };

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!isSameOriginAsServer(url)) {
      openSafeExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isSameOriginAsServer(url)) {
      event.preventDefault();
      openSafeExternal(url);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    logDiag('ERROR', `did-fail-load code=${errorCode} desc=${errorDescription} url=${validatedURL}`);
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    logDiag('ERROR', `render-process-gone reason=${details && details.reason}`);
  });

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) {
      logDiag('RENDERER', `level=${level} ${sourceId}:${line} ${message}`);
    }
  });

  await mainWindow.loadURL(serverHandle.url);
}

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  isQuitting = true;
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.whenReady().then(async () => {
    if (isQuitting) return;
    try {
      updaterController = createUpdaterController({
        app,
        ipcMain,
        autoUpdater,
        getMainWindow: () => mainWindow,
        beforeInstall: async ({ currentVersion, availableVersion }) => {
          if (serverHandle && typeof serverHandle.createPreUpdateBackup === 'function') {
            const backup = serverHandle.createPreUpdateBackup(currentVersion, availableVersion);
            if (!backup.ok) {
              return backup;
            }
          }
          if (serverHandle && serverHandle.server) {
            await new Promise((resolve) => {
              try {
                serverHandle.server.close(() => resolve());
              } catch {
                resolve();
              }
            });
          }
          if (serverHandle && typeof serverHandle.closeDatabase === 'function') {
            serverHandle.closeDatabase();
          }
          return { ok: true };
        },
      });
      updaterController.registerIpc();
      ipcMain.handle('updater:relaunch', async () => {
        isQuitting = true;
        if (serverHandle && serverHandle.server) {
          await new Promise((resolve) => {
            try {
              serverHandle.server.close(() => resolve());
            } catch {
              resolve();
            }
          });
        }
        if (serverHandle && typeof serverHandle.closeDatabase === 'function') {
          serverHandle.closeDatabase();
        }
        app.relaunch();
        app.exit(0);
      });

      await createAppWindow();
      if (!isQuitting) {
        updaterController.scheduleStartupCheck(4000);
      }
    } catch (err) {
      logDiag('ERROR', `Startup error: ${err && err.stack ? err.stack : err && err.message ? err.message : String(err)}`);
      if (!isQuitting) {
        dialog.showErrorBox(
          'Water Business Manager - Startup Error',
          err && err.message ? err.message : String(err),
        );
      }
      isQuitting = true;
      app.quit();
    }
  });

  app.on('window-all-closed', () => {
    isQuitting = true;
    if (updaterController) {
      updaterController.dispose();
    }
    if (serverHandle && serverHandle.server) {
      try {
        serverHandle.server.close();
      } catch {
        // ignore
      }
    }
    if (serverHandle && typeof serverHandle.closeDatabase === 'function') {
      serverHandle.closeDatabase();
    }
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
