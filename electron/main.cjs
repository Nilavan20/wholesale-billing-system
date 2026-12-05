const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let serverHandle = null;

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
    await createAppWindow();
  } catch (err) {
    dialog.showErrorBox(
      'Water Business Manager - Startup Error',
      err && err.message ? err.message : String(err),
    );
    app.quit();
  }
});

app.on('window-all-closed', () => {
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
