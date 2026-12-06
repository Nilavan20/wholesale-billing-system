const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { autoUpdater } = require('electron-updater');
const { createUpdaterController } = require('./updater.cjs');

let mainWindow = null;
let serverHandle = null;
let updaterController = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

async function createAppWindow() {
  const rootDir = path.resolve(__dirname, '..');
  const distDir = path.join(rootDir, 'dist');
  const serverModulePath = path.join(rootDir, 'dist-server', 'server.mjs');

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

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: 'Water Business Manager',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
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

  await mainWindow.loadURL(serverHandle.url);
}

app.whenReady().then(async () => {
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
    updaterController.scheduleStartupCheck(4000);
  } catch (err) {
    dialog.showErrorBox(
      'Water Business Manager - Startup Error',
      err && err.message ? err.message : String(err),
    );
    app.quit();
  }
});

app.on('window-all-closed', () => {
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
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
