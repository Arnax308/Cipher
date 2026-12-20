const { app, BrowserWindow, Tray, Menu, ipcMain, globalShortcut, shell, screen, clipboard, Notification, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn, execSync } = require('child_process');

const PORT = 5000;
const DEFAULT_HOTKEY = 'ctrl+shift+l';
const STARTUP_REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const STARTUP_REG_NAME = 'Cipher';
const LEGACY_STARTUP_REG_NAME = 'Valtr'; // the app's name before it became Cipher
const POPUP_WIDTH = 440;
const POPUP_HEIGHT = 520;
const APP_ID = 'com.arnax.cipher';
// Installed from the setup exe (vs. run from source with npm start)
const IS_PACKAGED = app.isPackaged;
// "Start with Windows" launches with --hidden: Cipher waits in the tray instead of opening a window
let startHidden = process.argv.includes('--hidden');
const WINDOW_ICON = path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const NOTIFY_ICON = path.join(__dirname, 'assets', 'icon.png');

let mainWindow = null;
let popupWindow = null;
let tray = null;
let pythonProcess = null;
let backendRestarts = 0;
let popupPosition = 'cursor';
let hotkeyState = { hotkey: DEFAULT_HOTKEY, accelerator: null, ok: false, error: null, suspended: false };
let resumeTimer = null;
let trayHintShown = false;

// Suppress harmless Windows GPU shader cache access warning logs
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');

// A second copy would fail to register the hotkey and fight over the backend; focus the first instead
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showMainWindow());
  app.whenReady().then(onReady);
}

// Installed: the vault lives in %APPDATA%\Cipher\data. From source: next to the code, as before.
function dataDir() {
  return IS_PACKAGED ? path.join(app.getPath('userData'), 'data') : __dirname;
}

// ── BACKEND ──
function api(method, route, body, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port: PORT, path: route, method, timeout: timeoutMs,
      headers: payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}
    }, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = data ? JSON.parse(data) : null; } catch (e) { /* non-JSON */ }
        resolve({ status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, json });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function findPython() {
  const candidates = [
    process.env.VALTR_PYTHON,
    path.join(process.env.LOCALAPPDATA || '', 'Python', 'pythoncore-3.14-64', 'python.exe'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return 'python';
}

async function startBackendServer() {
  try {
    const res = await api('GET', '/api/status', undefined, 1500);
    if (res.ok) {
      // The installed app must not borrow the backend of a copy run from source: that one has its
      // own vault, and locking it would lock the other copy out
      const theirs = res.json && res.json.data_dir;
      if (IS_PACKAGED && !(theirs && path.resolve(theirs).toLowerCase() === path.resolve(dataDir()).toLowerCase())) {
        dialog.showMessageBoxSync({
          type: 'info', title: 'Cipher', noLink: true,
          message: 'Another copy of Cipher is already running',
          detail: 'Quit the other copy (right-click its tray icon, then Quit Cipher) and open Cipher again.'
        });
        app.isQuitting = true;
        app.quit();
        return;
      }
      // A backend left over from an earlier session may still hold the key: always start locked
      console.log(`Backend already running on 127.0.0.1:${PORT}`);
      await api('POST', '/api/lock').catch(() => {});
      return;
    }
  } catch (e) { /* not running yet */ }

  fs.mkdirSync(dataDir(), { recursive: true });
  const logPath = path.join(dataDir(), IS_PACKAGED ? 'cipher_backend.log' : 'valtr_backend.log');
  let logFd = 'ignore';
  try { logFd = fs.openSync(logPath, 'a'); } catch (e) { /* logging is best effort */ }

  // Installed: the bundled backend exe (no Python needed). From source: python app.py.
  const bundled = path.join(process.resourcesPath, 'backend', 'cipher-backend.exe');
  const cmd = IS_PACKAGED ? bundled : findPython();
  const args = IS_PACKAGED ? [] : [path.join(__dirname, 'app.py')];
  const env = { ...process.env, PYTHONUNBUFFERED: '1' };
  if (IS_PACKAGED) env.CIPHER_DATA_DIR = dataDir();
  console.log(`Starting backend with ${cmd}`);
  pythonProcess = spawn(cmd, args, {
    cwd: IS_PACKAGED ? path.dirname(bundled) : __dirname,
    env,
    windowsHide: true,
    stdio: ['ignore', logFd, logFd]
  });
  pythonProcess.on('error', (err) => {
    console.error('Failed to start the backend:', err);
    notify('Cipher backend failed to start', IS_PACKAGED
      ? 'Try reinstalling Cipher.'
      : `Could not run ${cmd}. Set VALTR_PYTHON to your python.exe.`);
  });
  pythonProcess.on('exit', (code) => {
    pythonProcess = null;
    if (app.isQuitting) return;
    console.error(`Backend exited with code ${code}`);
    if (backendRestarts < 5) {
      backendRestarts += 1;
      setTimeout(startBackendServer, 1500);
    } else {
      notify('Cipher backend keeps crashing', `See ${logPath} for details.`);
    }
  });
}

async function waitForBackend(maxMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < maxMs) {
    try {
      const res = await api('GET', '/api/status', undefined, 1500);
      if (res.ok) return true;
    } catch (e) { /* still booting */ }
    await new Promise(r => setTimeout(r, 400));
  }
  return false;
}

function notify(title, body) {
  try {
    if (Notification.isSupported()) new Notification({ title, body, icon: NOTIFY_ICON }).show();
  } catch (e) { /* notifications are optional */ }
}

// ── WINDOWS ──
function secureWebPreferences() {
  return {
    preload: path.join(__dirname, 'preload.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    // The UI is loaded from file:// and talks to the local API; the API has no CORS headers by design
    webSecurity: false,
    spellcheck: false
  };
}

function lockDownNavigation(win) {
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function createMainWindow() {
  // Room for the list, the open login and the right rail, without spilling off a small laptop screen
  const work = screen.getPrimaryDisplay().workAreaSize;
  mainWindow = new BrowserWindow({
    width: Math.min(1440, work.width - 60),
    height: Math.min(880, work.height - 40),
    minWidth: 960,
    minHeight: 640,
    title: 'Cipher',
    backgroundColor: '#0b1638',
    icon: WINDOW_ICON,
    webPreferences: secureWebPreferences(),
    autoHideMenuBar: true,
    show: false
  });
  lockDownNavigation(mainWindow);
  mainWindow.loadFile(path.join(__dirname, 'web_ui', 'index.html'));
  mainWindow.once('ready-to-show', () => {
    if (!startHidden) mainWindow.show();
    startHidden = false;
  });

  mainWindow.on('close', (event) => {
    if (app.isQuitting) return;
    event.preventDefault();
    mainWindow.hide();
    if (!trayHintShown) {
      trayHintShown = true;
      notify('Cipher is still running', `Press ${prettyHotkey(hotkeyState.hotkey)} for quick access, or use the tray icon.`);
    }
  });
  mainWindow.webContents.on('render-process-gone', () => {
    if (!app.isQuitting) mainWindow.reload();
  });
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function initPopupWindow() {
  if (popupWindow && !popupWindow.isDestroyed()) return;

  popupWindow = new BrowserWindow({
    width: POPUP_WIDTH,
    height: POPUP_HEIGHT,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    icon: WINDOW_ICON,
    webPreferences: secureWebPreferences()
  });
  // 'screen-saver' level keeps the popup above full-screen apps and games
  popupWindow.setAlwaysOnTop(true, 'screen-saver');
  popupWindow.setVisibleOnAllWorkspaces(true);
  lockDownNavigation(popupWindow);
  popupWindow.loadFile(path.join(__dirname, 'web_ui', 'popup.html'));

  // Persistent popup: stays open when focus moves (e.g. clicking a website's login field).
  // Closes on the close button, Esc, the hotkey while focused, or after a successful AutoFill.
  popupWindow.webContents.on('render-process-gone', () => {
    if (popupWindow && !popupWindow.isDestroyed()) popupWindow.destroy();
    popupWindow = null;
  });
  popupWindow.on('closed', () => { popupWindow = null; });
}

function popupBounds() {
  const cursor = screen.getCursorScreenPoint();
  const { workArea } = screen.getDisplayNearestPoint(cursor);
  const margin = 16;
  let x;
  let y;
  switch (popupPosition) {
    case 'center':
      x = workArea.x + (workArea.width - POPUP_WIDTH) / 2;
      y = workArea.y + (workArea.height - POPUP_HEIGHT) / 2.6;
      break;
    case 'top_left':
      x = workArea.x + margin; y = workArea.y + margin; break;
    case 'top_right':
      x = workArea.x + workArea.width - POPUP_WIDTH - margin; y = workArea.y + margin; break;
    case 'bottom_left':
      x = workArea.x + margin; y = workArea.y + workArea.height - POPUP_HEIGHT - margin; break;
    case 'bottom_right':
      x = workArea.x + workArea.width - POPUP_WIDTH - margin; y = workArea.y + workArea.height - POPUP_HEIGHT - margin; break;
    default:
      x = cursor.x - POPUP_WIDTH / 2;
      y = cursor.y + 18;
  }
  x = Math.min(Math.max(x, workArea.x + margin), workArea.x + workArea.width - POPUP_WIDTH - margin);
  y = Math.min(Math.max(y, workArea.y + margin), workArea.y + workArea.height - POPUP_HEIGHT - margin);
  return { x: Math.round(x), y: Math.round(y), width: POPUP_WIDTH, height: POPUP_HEIGHT };
}

function nativeHandle(win) {
  const buf = win.getNativeWindowHandle();
  return buf.length >= 8 ? Number(buf.readBigUInt64LE(0)) : buf.readUInt32LE(0);
}

async function showPopupWindow() {
  initPopupWindow();
  const win = popupWindow;
  win.setBounds(popupBounds());
  win.show();
  win.focus();
  win.webContents.send('popup-shown');

  // Windows blocks background processes from taking focus; ask the backend to force it
  if (!win.isFocused()) {
    try { await api('POST', '/api/popup/focus', { hwnd: nativeHandle(win) }, 1500); } catch (e) { /* best effort */ }
  }
}

function hidePopupWindow() {
  if (popupWindow && !popupWindow.isDestroyed() && popupWindow.isVisible()) {
    popupWindow.hide();
    popupWindow.webContents.send('popup-hidden');
  }
}

async function onHotkeyPressed() {
  if (popupWindow && !popupWindow.isDestroyed() && popupWindow.isVisible() && popupWindow.isFocused()) {
    hidePopupWindow();
    return;
  }
  // Capture the window the user is in *before* the popup takes focus, so site detection and
  // AutoFill target that window rather than the popup itself.
  const ownPids = app.getAppMetrics().map(m => m.pid).concat(process.pid);
  try {
    await api('POST', '/api/popup/capture', { own_pids: ownPids }, 600);
  } catch (e) { /* backend not up yet: the popup will say so */ }
  showPopupWindow();
}

// ── GLOBAL HOTKEY ──
const KEY_ALIASES = {
  space: 'Space', tab: 'Tab', enter: 'Enter', return: 'Enter', backspace: 'Backspace', delete: 'Delete',
  insert: 'Insert', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
  esc: 'Escape', escape: 'Escape', up: 'Up', down: 'Down', left: 'Left', right: 'Right', plus: 'Plus'
};
const MODIFIERS = { ctrl: 'CommandOrControl', control: 'CommandOrControl', alt: 'Alt', shift: 'Shift', win: 'Super', meta: 'Super', cmd: 'Super', super: 'Super' };

function toAccelerator(str) {
  const parts = String(str || '').toLowerCase().split('+').map(p => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const mods = [];
  let key = null;
  for (const p of parts) {
    if (MODIFIERS[p]) {
      if (!mods.includes(MODIFIERS[p])) mods.push(MODIFIERS[p]);
    } else if (key) {
      return null; // two non-modifier keys
    } else if (/^[a-z0-9]$/.test(p)) {
      key = p.toUpperCase();
    } else if (/^f([1-9]|1[0-9]|2[0-4])$/.test(p)) {
      key = p.toUpperCase();
    } else if (/^numpad[0-9]$/.test(p)) {
      key = 'num' + p.slice(6);
    } else if (KEY_ALIASES[p]) {
      key = KEY_ALIASES[p];
    } else if (/^[\[\];',./\\`=\-]$/.test(p)) {
      key = p;
    } else {
      return null;
    }
  }
  if (!key) return null;
  // Bare keys would hijack normal typing everywhere; F-keys are the only exception
  if (!mods.length && !/^F\d+$/.test(key)) return null;
  return [...mods, key].join('+');
}

function prettyHotkey(str) {
  return String(str || '').split('+').map(p => p.length === 1 ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1)).join('+');
}

function broadcastHotkeyState() {
  for (const win of [mainWindow, popupWindow]) {
    if (win && !win.isDestroyed()) win.webContents.send('hotkey-status', hotkeyState);
  }
  refreshTrayMenu();
}

function applyHotkey(hotkeyStr) {
  clearTimeout(resumeTimer);
  const accelerator = toAccelerator(hotkeyStr);
  if (!accelerator) {
    return { ...hotkeyState, attempted: hotkeyStr, attemptError: 'That shortcut is not supported. Use a modifier (Ctrl, Alt, Shift, Win) plus a key.' };
  }
  globalShortcut.unregisterAll();
  let ok = false;
  try {
    ok = globalShortcut.register(accelerator, onHotkeyPressed);
  } catch (err) {
    ok = false;
  }
  hotkeyState = {
    hotkey: hotkeyStr.toLowerCase(),
    accelerator,
    ok,
    error: ok ? null : 'Another app already uses this shortcut.',
    suspended: false
  };
  console.log(`Global hotkey [${accelerator}] registered: ${ok}`);
  broadcastHotkeyState();
  return hotkeyState;
}

function suspendHotkey() {
  // Unregister while the settings recorder listens, so the current combo can be re-recorded.
  // Auto-resume as a failsafe in case the renderer never reports back.
  globalShortcut.unregisterAll();
  hotkeyState = { ...hotkeyState, suspended: true };
  clearTimeout(resumeTimer);
  resumeTimer = setTimeout(() => applyHotkey(hotkeyState.hotkey), 20000);
}

async function loadSavedPopupConfig() {
  if (!(await waitForBackend())) {
    notify('Cipher backend is not responding', 'Quick access will work once the backend starts.');
    return;
  }
  try {
    const res = await api('GET', '/api/hotkey');
    if (!res.ok || !res.json) return;
    popupPosition = res.json.popup_position || 'cursor';
    const saved = res.json.hotkey || DEFAULT_HOTKEY;
    if (saved !== hotkeyState.hotkey || !hotkeyState.ok) {
      const state = applyHotkey(saved);
      if (!state.ok && saved !== DEFAULT_HOTKEY) applyHotkey(DEFAULT_HOTKEY);
    }
    if (!hotkeyState.ok) {
      notify('Cipher quick-access hotkey unavailable', `${prettyHotkey(hotkeyState.hotkey)} is taken by another app. Pick a different one in Settings.`);
    }
  } catch (e) { /* keep the default */ }
}

// ── TRAY ──
function refreshTrayMenu() {
  if (!tray) return;
  const label = hotkeyState.ok ? `Quick access (${prettyHotkey(hotkeyState.hotkey)})` : 'Quick access';
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Cipher', click: () => showMainWindow() },
    { label, click: () => onHotkeyPressed() },
    { type: 'separator' },
    { label: 'Lock vault', click: () => lockVaultEverywhere() },
    { type: 'separator' },
    ...updateTrayItems(),
    { label: 'Quit Cipher', click: () => { app.isQuitting = true; app.quit(); } }
  ]));
}

function createTray() {
  try {
    tray = new Tray(WINDOW_ICON);
    tray.setToolTip('Cipher');
    tray.on('click', () => showMainWindow());
    refreshTrayMenu();
  } catch (err) {
    console.error('Tray creation failed:', err);
  }
}

async function lockVaultEverywhere() {
  try { await api('POST', '/api/lock'); } catch (e) { /* backend down means locked anyway */ }
  for (const win of [mainWindow, popupWindow]) {
    if (win && !win.isDestroyed()) win.webContents.send('vault-locked');
  }
}

// ── UPDATES ──
// The installed app looks for a newer release on GitHub (Arnax308/Cipher, set in package.json
// "publish") at launch and every 6 hours, downloads it in the background, and installs it when
// Cipher next quits, or straight away from Settings or the tray. Only release metadata is
// fetched; nothing from the vault leaves the machine. Running from source, updates come from git.
const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;
let autoUpdater = null;
let updateTimer = null;
let updateState = {
  supported: false, version: app.getVersion(), auto: true,
  status: 'idle', // idle | checking | current | downloading | ready | error
  available: null, progress: 0, error: null, checkedAt: null
};

function updatePrefsPath() { return path.join(app.getPath('userData'), 'updates.json'); }
function readUpdatePrefs() {
  try { return JSON.parse(fs.readFileSync(updatePrefsPath(), 'utf8')); } catch (e) { return {}; }
}

function setUpdateState(patch) {
  updateState = { ...updateState, ...patch };
  for (const win of [mainWindow]) {
    if (win && !win.isDestroyed()) win.webContents.send('update-status', updateState);
  }
  refreshTrayMenu();
}

function updateErrorText(err) {
  const msg = String((err && err.message) || err || '');
  if (/404|latest\.yml|No published versions/i.test(msg)) return 'No release has been published yet.';
  if (/ENOTFOUND|ETIMEDOUT|ECONNRESET|ECONNREFUSED|net::/i.test(msg)) return 'Couldn\'t reach GitHub. Check your connection.';
  return 'Couldn\'t check for updates.';
}

function initUpdater() {
  updateState.auto = readUpdatePrefs().auto !== false;
  if (!IS_PACKAGED) return;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch (e) {
    console.error('electron-updater unavailable:', e);
    return;
  }
  updateState.supported = true;
  autoUpdater.logger = { info: (m) => console.log('[update]', m), warn: (m) => console.warn('[update]', m), error: (m) => console.error('[update]', m), debug: () => {} };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => setUpdateState({ status: 'checking', error: null }));
  autoUpdater.on('update-not-available', () => setUpdateState({ status: 'current', checkedAt: Date.now() }));
  autoUpdater.on('update-available', (info) => setUpdateState({ status: 'downloading', available: info.version, progress: 0, checkedAt: Date.now() }));
  autoUpdater.on('download-progress', (p) => setUpdateState({ progress: Math.round(p.percent || 0) }));
  autoUpdater.on('update-downloaded', (info) => {
    setUpdateState({ status: 'ready', available: info.version, progress: 100 });
    notify(`Cipher ${info.version} is ready`, 'It installs the next time Cipher restarts. Restart now from the tray icon or Settings.');
  });
  autoUpdater.on('error', (err) => {
    console.error('[update]', err);
    setUpdateState({ status: 'error', error: updateErrorText(err), checkedAt: Date.now() });
  });
  scheduleUpdateChecks();
}

function scheduleUpdateChecks() {
  clearInterval(updateTimer);
  updateTimer = null;
  if (!updateState.supported || !updateState.auto) return;
  setTimeout(checkForUpdates, 15000); // let the backend and windows settle first
  updateTimer = setInterval(checkForUpdates, UPDATE_INTERVAL_MS);
}

function checkForUpdates() {
  if (!autoUpdater || ['checking', 'downloading', 'ready'].includes(updateState.status)) return updateState;
  autoUpdater.checkForUpdates().catch(() => { /* reported through the 'error' event */ });
  return updateState;
}

function installUpdate() {
  if (!autoUpdater || updateState.status !== 'ready') return false;
  app.isQuitting = true;
  if (pythonProcess) pythonProcess.kill();
  // Silent install into the same folder, then start the new version
  autoUpdater.quitAndInstall(true, true);
  return true;
}

function setAutoUpdate(enabled) {
  updateState.auto = Boolean(enabled);
  try { fs.writeFileSync(updatePrefsPath(), JSON.stringify({ auto: updateState.auto })); } catch (e) { /* best effort */ }
  scheduleUpdateChecks();
  setUpdateState({});
  return updateState;
}

function updateTrayItems() {
  if (!updateState.supported) return [];
  if (updateState.status === 'ready') {
    return [{ label: `Restart to update to ${updateState.available}`, click: () => installUpdate() }, { type: 'separator' }];
  }
  return [{ label: 'Check for updates', enabled: !['checking', 'downloading'].includes(updateState.status), click: () => checkForUpdates() }, { type: 'separator' }];
}

// ── STARTUP REGISTRY HELPERS ──
function getStartupBatPath() {
  return path.join(__dirname, 'Run-Cipher.bat');
}

function regValueExists(name) {
  return regValue(name) !== null;
}

function regValue(name) {
  try {
    const out = execSync(`reg query "${STARTUP_REG_KEY}" /v "${name}"`, { encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
    const m = out.match(/REG_SZ\s+(.*)/);
    return m ? m[1].trim() : '';
  } catch (e) {
    return null;
  }
}

// What "start with Windows" runs: the installed exe (straight to the tray, no console window), or
// the source launcher when running from source
function startupCommand() {
  return IS_PACKAGED ? `"${process.execPath}" --hidden` : `"${getStartupBatPath()}"`;
}

// The installed app takes over "start with Windows" from a copy run from source, so login no
// longer opens a console window for Run-Cipher.bat
function repointStartup() {
  if (!IS_PACKAGED) return;
  const current = regValue(STARTUP_REG_NAME);
  if (current && current !== startupCommand()) setStartupEnabled(true);
}

// First run of the installed app: copy the vault over from a copy run from source, found through
// its "start with Windows" entry. Copied rather than moved, so the source copy keeps working.
function migrateSourceVault() {
  if (!IS_PACKAGED) return null;
  const target = dataDir();
  if (fs.existsSync(path.join(target, 'vault.db'))) return null;
  for (const name of [STARTUP_REG_NAME, LEGACY_STARTUP_REG_NAME]) {
    const value = regValue(name);
    if (!value || !/\.bat"?$/i.test(value)) continue;
    const dir = path.dirname(value.replace(/"/g, ''));
    if (!fs.existsSync(path.join(dir, 'vault.db'))) continue;
    try {
      fs.mkdirSync(target, { recursive: true });
      for (const f of ['vault.db', 'vault.db-wal', 'vault.db-shm', 'rotation.json']) {
        if (fs.existsSync(path.join(dir, f))) fs.copyFileSync(path.join(dir, f), path.join(target, f));
      }
      if (fs.existsSync(path.join(dir, 'favicons'))) fs.cpSync(path.join(dir, 'favicons'), path.join(target, 'favicons'), { recursive: true });
      console.log(`Copied the vault from ${dir}`);
      return dir;
    } catch (e) {
      console.error('Failed to copy the vault:', e);
    }
  }
  return null;
}

// Valtr was renamed to Cipher: carry a "start with Windows" choice over to the new name and launcher
function migrateLegacyStartup() {
  if (!regValueExists(LEGACY_STARTUP_REG_NAME)) return;
  try {
    execSync(`reg delete "${STARTUP_REG_KEY}" /v "${LEGACY_STARTUP_REG_NAME}" /f`, { encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
    setStartupEnabled(true);
  } catch (e) {
    console.error('Failed to migrate the startup entry:', e);
  }
}

function isStartupEnabled() {
  try {
    const result = execSync(`reg query "${STARTUP_REG_KEY}" /v "${STARTUP_REG_NAME}"`, { encoding: 'utf8', windowsHide: true });
    return result.includes(STARTUP_REG_NAME);
  } catch (e) {
    return false;
  }
}

function setStartupEnabled(enabled) {
  try {
    if (enabled) {
      const data = startupCommand().replace(/"/g, '\\"');
      execSync(`reg add "${STARTUP_REG_KEY}" /v "${STARTUP_REG_NAME}" /t REG_SZ /d "${data}" /f`, { encoding: 'utf8', windowsHide: true });
    } else {
      execSync(`reg delete "${STARTUP_REG_KEY}" /v "${STARTUP_REG_NAME}" /f`, { encoding: 'utf8', windowsHide: true });
    }
  } catch (e) {
    console.error('Failed to update startup registry:', e);
  }
  return isStartupEnabled();
}

// ── IPC ──
const clipboardTimers = new Map();

function registerIpc() {
  ipcMain.handle('get-startup-setting', () => isStartupEnabled());
  ipcMain.handle('set-startup-setting', (_e, enabled) => setStartupEnabled(Boolean(enabled)));

  ipcMain.handle('hotkey-get', () => hotkeyState);
  ipcMain.handle('hotkey-suspend', () => { suspendHotkey(); return hotkeyState; });
  ipcMain.handle('hotkey-resume', () => applyHotkey(hotkeyState.hotkey));
  ipcMain.handle('hotkey-set', (_e, hotkey) => {
    const previous = hotkeyState.hotkey;
    const state = applyHotkey(String(hotkey || ''));
    if (state.attemptError || !state.ok) {
      const error = state.attemptError || state.error;
      applyHotkey(previous);
      return { ...hotkeyState, ok: false, error };
    }
    return state;
  });
  ipcMain.handle('update-get', () => updateState);
  ipcMain.handle('update-check', () => checkForUpdates());
  ipcMain.handle('update-install', () => installUpdate());
  ipcMain.handle('update-set-auto', (_e, enabled) => setAutoUpdate(enabled));
  ipcMain.handle('popup-position-set', (_e, pos) => { popupPosition = String(pos || 'cursor'); return true; });

  ipcMain.handle('copy-secret', (_e, text, clearAfterMs = 30000) => {
    const value = String(text ?? '');
    clipboard.writeText(value);
    clearTimeout(clipboardTimers.get('secret'));
    if (clearAfterMs > 0) {
      clipboardTimers.set('secret', setTimeout(() => {
        // Only clear if the user hasn't copied something else since
        if (clipboard.readText() === value) clipboard.clear();
      }, clearAfterMs));
    }
    return true;
  });

  ipcMain.handle('popup-close', () => { hidePopupWindow(); return true; });
  ipcMain.handle('open-main', () => { hidePopupWindow(); showMainWindow(); return true; });
  ipcMain.handle('lock-all', () => lockVaultEverywhere());

  ipcMain.handle('autotype', async (_e, creds) => {
    hidePopupWindow();
    try {
      const res = await api('POST', '/api/popup/autotype', {
        username: String(creds?.username ?? ''),
        password: String(creds?.password ?? ''),
        submit: creds?.submit !== false
      }, 15000);
      if (res.ok) return { ok: true };
      const message = res.json?.detail || 'AutoFill failed.';
      showPopupWindow();
      popupWindow?.webContents.send('popup-error', message);
      return { ok: false, error: message };
    } catch (e) {
      showPopupWindow();
      popupWindow?.webContents.send('popup-error', 'Backend not reachable.');
      return { ok: false, error: 'Backend not reachable.' };
    }
  });
}

// ── LIFECYCLE ──
async function onReady() {
  Menu.setApplicationMenu(null);
  if (process.platform === 'win32' && IS_PACKAGED) app.setAppUserModelId(APP_ID);
  registerIpc();
  const copiedFrom = migrateSourceVault();
  migrateLegacyStartup();
  repointStartup();
  startBackendServer();
  if (copiedFrom) notify('Your vault moved in', `Cipher copied your vault from ${copiedFrom}. The original is untouched.`);
  createMainWindow();
  initPopupWindow();
  createTray();
  initUpdater();
  // Register the default immediately so the hotkey works while the backend boots
  applyHotkey(DEFAULT_HOTKEY);
  await loadSavedPopupConfig();
}

app.on('window-all-closed', () => {
  // Keep running in the tray
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('before-quit', () => {
  app.isQuitting = true;
  if (pythonProcess) pythonProcess.kill();
});
