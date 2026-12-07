const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { autoUpdater } = require('electron-updater');
const { createUpdaterController } = require('./updater.cjs');
const { migrateLegacyUserData, waitForServerReady } = require('./startup-helpers.cjs');

// Ensure consistent userData directory (%APPDATA%\Water Business Manager) across all builds
app.setName('Water Business Manager');
if (process.env.WBM_USER_DATA_DIR) {
  app.setPath('userData', process.env.WBM_USER_DATA_DIR);
}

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

  if (app.isPackaged) {
    const userDataDir = app.getPath('userData');
    const legacyUserDataDir = path.join(app.getPath('appData'), 'react-example');
    migrateLegacyUserData({ userDataDir, legacyUserDataDir });
  }

  if (!process.env.DB_PATH) {
    process.env.DB_PATH = app.isPackaged
      ? path.join(app.getPath('userData'), 'wholesale-billing.db')
      : path.join(rootDir, 'data', 'wholesale-billing.db');
  }

  // Apply any Owner-staged SQLite restore atomically before node:sqlite opens the database
  const pendingRestorePath = `${process.env.DB_PATH}.pending-restore`;
  if (fs.existsSync(pendingRestorePath)) {
    const stat = fs.statSync(pendingRestorePath);
    if (stat.size > 0) {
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
    } else {
      fs.unlinkSync(pendingRestorePath);
    }
  }

  const { startDesktopServer } = await import(pathToFileURL(serverModulePath).href);
  serverHandle = await startDesktopServer(distDir, 3000);
  logDiag('INFO', `Embedded server listening at ${serverHandle.url} (packaged=${app.isPackaged})`);
  await waitForServerReady(serverHandle.url, 10000);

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

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(serverHandle.url)) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(serverHandle.url)) {
      event.preventDefault();
      shell.openExternal(url);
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
