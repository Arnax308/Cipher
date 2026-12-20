// Narrow, allow-listed bridge between the renderers and the Electron main process.
// Renderers run without Node integration, so this is the only native capability they get.
const { contextBridge, ipcRenderer } = require('electron');

const INVOKE_CHANNELS = new Set([
  'get-startup-setting', 'set-startup-setting',
  'hotkey-get', 'hotkey-suspend', 'hotkey-resume', 'hotkey-set', 'popup-position-set',
  'copy-secret', 'popup-close', 'open-main', 'lock-all', 'autotype',
  'update-get', 'update-check', 'update-install', 'update-set-auto'
]);
const EVENT_CHANNELS = new Set(['popup-shown', 'popup-hidden', 'popup-error', 'hotkey-status', 'vault-locked', 'update-status']);

contextBridge.exposeInMainWorld('valtr', {
  invoke(channel, ...args) {
    if (!INVOKE_CHANNELS.has(channel)) return Promise.reject(new Error(`Blocked IPC channel: ${channel}`));
    return ipcRenderer.invoke(channel, ...args);
  },
  on(channel, callback) {
    if (!EVENT_CHANNELS.has(channel)) return;
    ipcRenderer.on(channel, (_event, ...args) => callback(...args));
  }
});
