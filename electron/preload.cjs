const { contextBridge, ipcRenderer } = require('electron');

const ALLOWED_STATE_CHANNEL = 'updater:state';

contextBridge.exposeInMainWorld('electronUpdater', {
  getState: () => ipcRenderer.invoke('updater:get-state'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  restartAndInstall: () => ipcRenderer.invoke('updater:install'),
  postponeUpdate: () => ipcRenderer.invoke('updater:postpone'),
  setChannel: (channel) =>
    ipcRenderer.invoke('updater:set-channel', channel === 'beta' ? 'beta' : 'stable'),
  relaunchApp: () => ipcRenderer.invoke('updater:relaunch'),
  onStateChange: (callback) => {
    if (typeof callback !== 'function') {
      return () => {};
    }
    const listener = (_event, state) => {
      callback(state);
    };
    ipcRenderer.on(ALLOWED_STATE_CHANNEL, listener);
    return () => {
      ipcRenderer.removeListener(ALLOWED_STATE_CHANNEL, listener);
    };
  },
});
