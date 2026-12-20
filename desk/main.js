// Desk: main process.
// Owns the window, the global hotkey, native-app launching and popup routing.
const { app, BrowserWindow, Menu, globalShortcut, ipcMain, shell, nativeTheme, screen, net } = require('electron');
const { execFile } = require('child_process');
const path = require('path');

// Two identities:
// - Everywhere else: a plain Chrome user agent. Some sites (WhatsApp Web, Teams)
//   refuse anything that mentions Electron.
// - Google sign-in pages: Electron's own, unmodified user agent. Google blocks
//   ("This browser or app may not be secure") any identity whose parts
//   disagree, and a Chrome or Firefox disguise always disagrees with the
//   browser details Chromium sends alongside it. Electron's real identity is
//   consistent, and other Electron apps report Google accepts it.
const ELECTRON_UA = app.userAgentFallback;
const CHROME_UA = ELECTRON_UA.replace(/ (Electron|Desk|desk)\/\S+/g, '');
app.userAgentFallback = CHROME_UA;

const SIGN_IN_HOSTS = new Set(['accounts.google.com', 'accounts.youtube.com']);
function isSignInPage(url) {
  try { return SIGN_IN_HOSTS.has(new URL(url).hostname); } catch { return false; }
}

// Request headers: switch per request, so redirects into and out of sign-in
// are covered too. Browser-detail headers (Sec-CH-UA) are left alone: they
// already describe Electron truthfully.
app.on('session-created', (ses) => {
  ses.webRequest.onBeforeSendHeaders((details, done) => {
    const headers = details.requestHeaders;
    const want = isSignInPage(details.url) ? ELECTRON_UA
      : details.resourceType === 'mainFrame' ? CHROME_UA : null;
    if (!want || headers['User-Agent'] === want) return done({});
    headers['User-Agent'] = want;
    done({ requestHeaders: headers });
  });
});

// navigator.userAgent inside the page must match the header.
function switchUserAgentForSignIn(contents) {
  contents.on('did-start-navigation', (e, legacyUrl, _inPlace, legacyIsMain) => {
    const url = e?.url ?? legacyUrl;
    const isMain = e?.isMainFrame ?? legacyIsMain;
    if (!isMain || !/^https?:/.test(url || '')) return;
    const ua = isSignInPage(url) ? ELECTRON_UA : CHROME_UA;
    if (contents.getUserAgent() !== ua) contents.setUserAgent(ua);
  });
}

let win = null;

// Keys Desk handles itself even when a web page or terminal has focus.
const SHORTCUT_KEYS = new Set(['k', 'l', 't', 'w', 'r', '[', ']', '\\', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 's', 'e', 'm', 'o', 'j']);

function forwardShortcuts(contents) {
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = input.key.toLowerCase();
    const isMod = input.meta || (process.platform !== 'darwin' && input.control);
    const ctrlTab = input.control && key === 'tab';
    const shiftOnly = (key === 'm' || key === 'o') && !input.shift;   // leave plain Cmd+M (minimise) alone
    if ((isMod && SHORTCUT_KEYS.has(key) && !shiftOnly) || ctrlTab) {
      event.preventDefault();
      win?.webContents.send('desk:shortcut', { key, meta: input.meta, ctrl: input.control, shift: input.shift, alt: input.alt });
    }
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 900,
    minHeight: 560,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 18 },
    vibrancy: 'sidebar',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      webviewTag: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  nativeTheme.themeSource = 'dark';
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
}

// Links inside a web app: real popups (OAuth sign-in windows) stay popups,
// everything else opens as a new tab inside Desk.
app.on('web-contents-created', (_e, contents) => {
  switchUserAgentForSignIn(contents);      // web apps and their sign-in popups
  if (contents.getType() !== 'webview') return;
  forwardShortcuts(contents);
  contents.setWindowOpenHandler(({ url, disposition }) => {
    if (disposition === 'new-window') return { action: 'allow' };
    if (win) win.webContents.send('desk:open-url', url, contents.id);
    return { action: 'deny' };
  });
});

ipcMain.handle('desk:launch', (_e, appName) => {
  if (process.platform !== 'darwin') return { ok: false, error: 'macOS only' };
  return new Promise((resolve) => {
    execFile('open', ['-a', appName], (err) => resolve(err ? { ok: false, error: err.message } : { ok: true }));
  });
});

ipcMain.handle('desk:open-external', (_e, url) => {
  if (/^https?:\/\//.test(url)) shell.openExternal(url);
});

// ---------- Two screens (e.g. MacBook + iPad via Sidecar) ----------
function otherDisplay(of = win) {
  const displays = screen.getAllDisplays();
  if (displays.length < 2 || !of) return null;
  const current = screen.getDisplayMatching(of.getBounds());
  return displays.find((d) => d.id !== current.id) || null;
}

// Moves the whole Desk window to the other screen and back.
ipcMain.handle('desk:swap-display', () => {
  const d = otherDisplay();
  if (!d) return { ok: false, error: 'Only one screen connected' };
  win.setBounds(d.workArea, true);
  return { ok: true };
});

// Opens one page full-size on the other screen. Same logins as Desk.
// Calendar feeds: each Outlook account's published ICS link, fetched here to avoid browser CORS limits.
ipcMain.handle('desk:fetch-text', async (_e, url) => {
  url = String(url).trim().replace(/^webcals?:\/\//i, 'https://');
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'Not a web link' };
  try {
    const res = await net.fetch(url, { headers: { Accept: 'text/calendar, */*' } });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return { ok: true, text: await res.text() };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('desk:popout', (_e, url, partition = 'persist:desk') => {
  if (!/^https?:\/\//.test(url)) return { ok: false, error: 'Not a web page' };
  const d = otherDisplay() || screen.getPrimaryDisplay();
  const w = new BrowserWindow({
    ...d.workArea,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#111114',
    webPreferences: { partition: /^persist:desk/.test(partition) ? partition : 'persist:desk', contextIsolation: true },
  });
  w.loadURL(url);
  return { ok: true, otherScreen: d.id !== screen.getDisplayMatching(win.getBounds()).id };
});

function toggleWindow() {
  if (!win) return;
  if (win.isFocused()) {
    app.hide ? app.hide() : win.hide();
  } else {
    win.show();
    win.focus();
    win.webContents.send('desk:summoned');
  }
}

// ---------- Built-in terminal ----------
// Each terminal tab gets a real login shell through a pseudo-terminal.
let pty = null;
try { pty = require('@lydell/node-pty'); } catch { /* terminal unavailable */ }
const terms = new Map();

ipcMain.handle('pty:spawn', (_e, { id, cols, rows, cwd }) => {
  if (!pty) return { ok: false, error: 'Terminal module not installed. Run npm install.' };
  if (terms.has(id)) return { ok: true };
  const shellPath = process.env.SHELL || (process.platform === 'win32' ? 'powershell.exe' : '/bin/zsh');
  const p = pty.spawn(shellPath, process.platform === 'win32' ? [] : ['-l'], {
    name: 'xterm-256color', cols, rows, cwd: cwd || app.getPath('home'),
    env: { ...process.env, TERM_PROGRAM: 'Desk', COLORTERM: 'truecolor' },
  });
  p.onData((data) => win?.webContents.send('pty:data', id, data));
  p.onExit(() => { terms.delete(id); win?.webContents.send('pty:exit', id); });
  terms.set(id, p);
  return { ok: true };
});
ipcMain.on('pty:write', (_e, id, data) => terms.get(id)?.write(data));
ipcMain.on('pty:resize', (_e, id, cols, rows) => { try { terms.get(id)?.resize(cols, rows); } catch {} });
ipcMain.on('pty:kill', (_e, id) => { terms.get(id)?.kill(); terms.delete(id); });

function buildMenu() {
  // Keep Edit (copy/paste needs it on macOS) but drop the default
  // Cmd+R / Cmd+W, which would reload or close the whole Desk window.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'toggleDevTools' }] },
  ]));
}

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  forwardShortcuts(win.webContents);
  // Option+Space brings Desk forward from anywhere, or hides it again.
  globalShortcut.register('Alt+Space', toggleWindow);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else win.show();
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  for (const p of terms.values()) p.kill();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
