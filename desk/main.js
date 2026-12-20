// Desk: main process.
// Owns the window, the global hotkey, native-app launching and popup routing.
const { app, BrowserWindow, Menu, globalShortcut, ipcMain, shell, nativeTheme, screen, net, systemPreferences } = require('electron');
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
const SHORTCUT_KEYS = new Set(['k', 'l', 't', 'w', 'r', '[', ']', '\\', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 's', 'e', 'm', 'o', 'j', '-', '=', '+']);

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
  followDeskResize();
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

// ---------- Docking Mac apps beside Desk ----------
// macOS won't let one app hold another app's window, so Desk does the next
// best thing: it takes one part of the screen and snaps the Mac app's front
// window into the rest, so the two read as one split. Moving another app's
// window needs the Accessibility permission (and, once, permission to
// control System Events).
const dock = { app: null, ratio: 0.5, prevBounds: null, placing: false };

const DOCK_SCRIPT = `
on run argv
  set appName to item 1 of argv
  set x to (item 2 of argv) as integer
  set y to (item 3 of argv) as integer
  set wd to (item 4 of argv) as integer
  set ht to (item 5 of argv) as integer
  tell application "System Events"
    set found to false
    repeat 75 times
      try
        set p to first application process whose name is appName or displayed name is appName
        if (count of windows of p) > 0 then
          set found to true
          exit repeat
        end if
      end try
      delay 0.2
    end repeat
    if not found then return "nowindow"
    delay 0.3
    set frontmost of p to true
    set w to window 1 of p
    try
      if value of attribute "AXFullScreen" of w is true then
        set value of attribute "AXFullScreen" of w to false
        delay 1
      end if
    end try
    set position of w to {x, y}
    set size of w to {wd, ht}
    return "ok"
  end tell
end run`;

function runAppleScript(script, args) {
  return new Promise((resolve) => {
    execFile('osascript', ['-e', script, ...args.map(String)], { timeout: 30000 }, (err, stdout, stderr) => {
      resolve({ err, out: String(stdout).trim(), errText: String(stderr || err?.message || '') });
    });
  });
}

function dockAreas() {
  const wa = screen.getDisplayMatching(win.getBounds()).workArea;
  const deskW = Math.round(Math.min(Math.max(wa.width * dock.ratio, 520), wa.width - 360));
  return {
    desk: { x: wa.x, y: wa.y, width: deskW, height: wa.height },
    app: { x: wa.x + deskW, y: wa.y, width: wa.width - deskW, height: wa.height },
  };
}

async function placeDockedApp(appName) {
  const { desk, app: area } = dockAreas();
  dock.placing = true;
  if (win.isFullScreen()) {
    await new Promise((r) => { win.once('leave-full-screen', () => setTimeout(r, 300)); win.setFullScreen(false); });
  }
  win.setBounds(desk, true);
  const r = await runAppleScript(DOCK_SCRIPT, [appName, area.x, area.y, area.width, area.height]);
  setTimeout(() => { dock.placing = false; }, 600);
  if (r.out === 'ok') return { ok: true };
  if (r.out === 'nowindow') return { ok: false, error: `${appName} opened but showed no window to dock` };
  if (/-1743|not authori[sz]ed to send apple events/i.test(r.errText)) return { ok: false, needsPermission: 'automation' };
  if (/-1719|-25211|assistive access/i.test(r.errText)) return { ok: false, needsPermission: 'accessibility' };
  return { ok: false, error: r.errText.split('\n')[0] || 'Could not move the window' };
}

ipcMain.handle('desk:dock', async (_e, appName, ratio) => {
  if (process.platform !== 'darwin') return { ok: false, error: 'Docking needs macOS' };
  if (typeof ratio === 'number') dock.ratio = Math.min(0.8, Math.max(0.25, ratio));
  // Ask macOS for the permission up front. The first time, macOS shows its own prompt.
  if (!systemPreferences.isTrustedAccessibilityClient(false)) {
    systemPreferences.isTrustedAccessibilityClient(true);
    await new Promise((r) => execFile('open', ['-a', appName], () => r()));
    return { ok: false, needsPermission: 'accessibility', launched: true };
  }
  const launched = await new Promise((r) => execFile('open', ['-a', appName], (err) => r(!err)));
  if (!launched) return { ok: false, error: `Couldn't find ${appName}` };
  if (!dock.app) dock.prevBounds = win.getBounds();
  dock.app = appName;
  const res = await placeDockedApp(appName);
  if (!res.ok) { dock.app = null; restoreDesk(); }
  return res;
});

function restoreDesk() {
  if (!dock.prevBounds) return;
  dock.placing = true;
  win.setBounds(dock.prevBounds, true);
  dock.prevBounds = null;
  setTimeout(() => { dock.placing = false; }, 600);
}
ipcMain.handle('desk:undock', () => { dock.app = null; restoreDesk(); return { ok: true }; });
ipcMain.handle('desk:dock-ratio', async (_e, ratio) => {
  dock.ratio = Math.min(0.8, Math.max(0.25, ratio));
  return dock.app ? placeDockedApp(dock.app) : { ok: true };
});
ipcMain.handle('desk:open-permission-settings', (_e, which) => {
  const pane = which === 'automation' ? 'Privacy_Automation' : 'Privacy_Accessibility';
  shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${pane}`);
});

// Drag Desk's edge while an app is docked and the app follows when you let go.
function followDeskResize() {
  win.on('resized', async () => {
    if (!dock.app || dock.placing) return;
    const wa = screen.getDisplayMatching(win.getBounds()).workArea;
    const b = win.getBounds();
    dock.ratio = Math.min(0.8, Math.max(0.25, (b.x + b.width - wa.x) / wa.width));
    win.webContents.send('desk:dock-ratio', dock.ratio);
    await placeDockedApp(dock.app);
  });
}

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
ipcMain.handle('desk:swap-display', async () => {
  const d = otherDisplay();
  if (!d) return { ok: false, error: 'Only one screen connected' };
  if (dock.app) {
    dock.prevBounds = d.workArea;
    win.setBounds(d.workArea, true);
    await placeDockedApp(dock.app);
  } else {
    win.setBounds(d.workArea, true);
  }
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
