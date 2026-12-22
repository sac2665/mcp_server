// Desk: main process.
// Owns the window, the global hotkey, native-app launching and popup routing.
const { webContents, session, app, BrowserWindow, Menu, globalShortcut, ipcMain, shell, nativeTheme, screen, net, systemPreferences, nativeImage, clipboard, ClipboardItem, Notification, desktopCapturer } = require('electron');
const os = require('os');
const fs = require('fs');
const { execFile } = require('child_process');
const path = require('path');

// Two switches for Macs where web pages flicker inside Desk. Both are read at
// start-up, so changing one restarts Desk.
const GFX_FILE = path.join(app.getPath('userData'), 'graphics.json');
let GFX = {};
try { GFX = JSON.parse(fs.readFileSync(GFX_FILE, 'utf8')) || {}; } catch { /* defaults */ }
if (GFX.noGpu) app.disableHardwareAcceleration();
// Recent Chromium stops drawing a page it thinks is covered up, and inside
// Desk it can get that wrong (another window, the iPad over Sidecar, Desk
// hidden and shown again), leaving a web app on a plain white screen until
// something makes it redraw. Keep pages drawing whenever Desk is visible.
// Only this switch: the wider "never slow down background pages" ones kept
// every hidden app (WhatsApp, all three mailboxes) running at full speed.
app.commandLine.appendSwitch('disable-features', 'MacWebContentsOcclusion,CalculateNativeWinOcclusion');
ipcMain.handle('desk:graphics', () => GFX);
// If the graphics process dies, every page blinks at once. Note it, so it
// shows up in an app's report.
app.on('child-process-gone', (_e, d) => {
  if (d.type === 'GPU' && win && !win.isDestroyed()) win.webContents.send('desk:gpu-gone', d.reason);
});
const flashwatch = require('./flashwatch');
let watching = false;
ipcMain.handle('desk:watch-flash', async (_e, id, rect, ms) => {
  const guest = webContents.fromId(id);
  if (watching || !win || !guest || guest.getType() !== 'webview') return { error: watching ? 'Already watching an app' : 'That app isn\'t open' };
  watching = true;
  const r = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
  try { return await flashwatch.watch({ win, guest, rect: () => r, ms: Math.min(60e3, ms || 60e3) }); }
  finally { watching = false; }
});
ipcMain.handle('desk:set-graphics', (_e, next) => {
  GFX = { plain: !!next?.plain, noGpu: !!next?.noGpu };
  fs.mkdirSync(path.dirname(GFX_FILE), { recursive: true });
  fs.writeFileSync(GFX_FILE, JSON.stringify(GFX));
  quitting = true;
  app.relaunch();
  app.exit(0);
});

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
    ...(GFX.plain ? { backgroundColor: '#141414' } : { vibrancy: 'sidebar', visualEffectState: 'active', backgroundColor: '#00000000' }),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: INSTALLED ? ['--desk-installed'] : [],
      webviewTag: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  nativeTheme.themeSource = 'dark';
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.once('did-finish-load', () => setTimeout(flushPendingTodos, 300));
  win.once('ready-to-show', () => win.show());
  // On a Mac, the red button hides Desk rather than closing it, so your pages
  // stay loaded and it comes back instantly from the Dock or Option+Space.
  win.on('close', (e) => { if (process.platform === 'darwin' && !quitting) { e.preventDefault(); win.hide(); } });
  followDeskResize();
  // Belt and braces for the white screen: when Desk comes back after really
  // being hidden or minimised, ask the visible pages to redraw. Nothing else
  // triggers this, because a redraw makes Outlook lay itself out again, which
  // you can see.
  let wasHidden = false;
  for (const ev of ['hide', 'minimize']) win.on(ev, () => { wasHidden = true; });
  for (const ev of ['show', 'restore']) win.on(ev, () => { if (wasHidden) { wasHidden = false; win.webContents.send('desk:redraw'); } });
}

// Links inside a web app: real popups (OAuth sign-in windows) stay popups,
// everything else opens as a new tab inside Desk.
// ---------- Right-click menu ----------
// Electron shows no menu by default. This gives every page the usual
// Copy/Paste/links menu, plus "Add to to-do" for selected text.
// "Add to Desk To-do" in the Services menu of any app opens desk://todo?text=…
// (the Quick Action is made by scripts/install-mac.js). macOS can deliver it
// before the window exists, so hold it until the page has loaded.
const pendingTodos = [];
function flushPendingTodos() { while (pendingTodos.length && win && !win.isDestroyed()) { const [t, s] = pendingTodos.shift(); sendTodo(t, s); } }
app.on('open-url', (e, url) => {
  e.preventDefault();
  let u; try { u = new URL(url); } catch { return; }
  if (u.protocol !== 'desk:' || u.hostname !== 'todo') return;
  const text = (u.searchParams.get('text') || '').replace(/\s+/g, ' ').trim();
  if (!text) { if (win && !win.isDestroyed()) { win.show(); win.webContents.send('desk:todo-quick'); } return; }
  const source = { title: u.searchParams.get('from') || 'Services menu' };
  if (u.searchParams.get('top')) source.top = true;
  if (u.searchParams.get('at') && !isNaN(Date.parse(u.searchParams.get('at')))) source.at = Date.parse(u.searchParams.get('at'));
  if (+u.searchParams.get('mins') > 0) source.mins = +u.searchParams.get('mins');
  if (win && !win.isDestroyed() && !win.webContents.isLoading()) sendTodo(text, source);
  else pendingTodos.push([text, source]);
  if (Notification.isSupported()) new Notification({ title: 'Added to to-do', body: text.slice(0, 120), silent: true }).show();
});

// ---------- MCP: lets Grok Bot (or any MCP app) add, list and tick off to-dos ----------
// Listens on 127.0.0.1 only. Apps on this Mac can use it freely; anything else
// (web pages, or requests through an HTTPS tunnel) must send Desk's secret key.
const mcp = require('./mcp/handler');
async function inPage(op, arg) {
  if (!win || win.isDestroyed()) throw new Error('Desk window is closed');
  if (win.webContents.isLoading()) await new Promise((r) => win.webContents.once('did-finish-load', r));
  return win.webContents.executeJavaScript(`deskTodoApi(${JSON.stringify(op)}, ${JSON.stringify(arg || {})})`);
}
// Docs that assistants save (crib sheets, meeting prep), kept as Markdown files.
const docs = require('./docs').createStore(path.join(app.getPath('userData'), 'Docs'));
let docsTimer = null;
const docsChanged = () => { clearTimeout(docsTimer); docsTimer = setTimeout(() => win?.webContents.send('docs:changed'), 150); };
try { fs.mkdirSync(docs.dir, { recursive: true }); fs.watch(docs.dir, docsChanged); } catch { /* polled below instead */ }
ipcMain.handle('docs:list', () => docs.list());
ipcMain.handle('docs:read', (_e, id) => docs.read(id));
ipcMain.handle('docs:save', (_e, d) => { const r = docs.save(d); docsChanged(); return r; });
ipcMain.handle('docs:remove', (_e, id) => { docs.remove(id); docsChanged(); });
ipcMain.handle('docs:reveal', (_e, id) => shell.showItemInFolder(id ? docs.read(id).file : docs.dir));
const mcpApi = {
  docs: { ...docs, save: (d) => { const r = docs.save(d); docsChanged(); return r; } },
  add: ({ text, top, from, start, minutes }) => inPage('add', { text, top, from, start, minutes }),
  schedule: (a) => inPage('schedule', a),
  list: () => inPage('list'),
  meetings: (a) => inPage('meetings', a),
  complete: (a) => inPage('complete', a),
};
// Requests through a tunnel (Cloudflare etc.) need the secret key; requests made
// directly on this Mac don't.
function mcpKey() {
  const f = path.join(app.getPath('userData'), 'desk-mcp-key');
  try { const k = fs.readFileSync(f, 'utf8').trim(); if (k.length >= 32) return k; } catch {}
  const k = require('crypto').randomBytes(24).toString('base64url');
  fs.writeFileSync(f, k, { mode: 0o600 });
  return k;
}
function startMcpServer() {
  const http = require('http');
  const crypto = require('crypto');
  const key = mcpKey();
  const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  const srv = http.createServer((req, res) => {
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    const forwarded = Object.keys(req.headers).some((h) => /^(cf-|x-forwarded-|forwarded$|x-real-ip$)/.test(h));
    const local = ['127.0.0.1', 'localhost'].includes(host) && !forwarded && !req.headers.origin;
    const u = new URL(req.url, 'http://x');
    if (!local) {
      const given = (String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i) || [])[1] || u.searchParams.get('key') || '';
      if (!given || !same(given, key)) { res.writeHead(401, { 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer' }).end('{"error":"Desk needs its key for requests from outside this Mac"}'); return; }
    }
    if (u.pathname === '/phone' || u.pathname === '/add' || u.pathname === '/read') { phoneRoute(req, res, u); return; }
    if (u.pathname !== '/mcp') { res.writeHead(404).end(); return; }
    if (req.method === 'DELETE') { res.writeHead(200).end(); return; }
    if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }).end(); return; }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', async () => {
      let msg;
      try { msg = JSON.parse(body); } catch { res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })); return; }
      const msgs = Array.isArray(msg) ? msg : [msg];
      const replies = (await Promise.all(msgs.map((m) => mcp.handle(m, mcpApi)))).filter(Boolean);
      if (!replies.length) { res.writeHead(202).end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(Array.isArray(msg) ? replies : replies[0]));
    });
  });
  srv.on('error', (e) => console.warn('Desk MCP server:', e.message));
  srv.listen(mcp.PORT, '127.0.0.1');
}

// ---------- From your phone ----------
// Through the HTTPS tunnel: /phone is a small page for typing or pasting,
// /add puts text on the to-do list and /read saves it to read later. The
// iPhone share sheet can post to /add and /read with a Shortcut.
// Every request needs Desk's key (checked above).
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > limit) { reject(new Error('Too long')); req.destroy(); } });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}
function bodyFields(req, raw) {
  const type = String(req.headers['content-type'] || '');
  if (/json/.test(type)) { try { const j = JSON.parse(raw); return typeof j === 'string' ? { text: j } : j || {}; } catch { return { text: raw }; } }
  if (/x-www-form-urlencoded/.test(type)) return Object.fromEntries(new URLSearchParams(raw));
  return { text: raw };
}
async function phoneRoute(req, res, u) {
  const reply = (status, msg) => res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end(msg);
  if (u.pathname === '/phone') {
    if (req.method !== 'GET') return reply(405, 'Use GET');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
      .end(fs.readFileSync(path.join(__dirname, 'mcp', 'phone.html')));
    return;
  }
  if (req.method !== 'POST') return reply(405, 'Use POST');
  let f;
  try { f = bodyFields(req, await readBody(req, 2.5e6)); } catch { return reply(413, 'That’s too long to send.'); }
  const text = String(f.text ?? f.input ?? '').trim();
  const url = String(f.url || '').trim() || (text.match(/^https?:\/\/\S+$/) || [])[0] || '';
  if (!text && !url) return reply(400, 'Nothing to add.');
  try {
    if (u.pathname === '/add') {
      const line = text.replace(/\s+/g, ' ').slice(0, 500);
      await inPage('add', { text: line, top: true, from: 'your phone' });
      win?.webContents.send('desk:phone-added', { kind: 'todo', title: line });
      return reply(200, `Added to your to-do list: ${line.length > 60 ? line.slice(0, 60) + '…' : line}`);
    }
    const firstLine = text.split('\n').map((l) => l.trim()).find(Boolean) || '';
    let title = String(f.title || '').trim();
    if (!title) title = url && (!text || text === url) ? url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 80) : firstLine.slice(0, 80) + (firstLine.length > 80 ? '…' : '');
    const markdown = text && text !== url ? text : `[${url}](${url})`;
    const d = mcpApi.docs.save({ title, markdown, from: 'Phone', kind: 'reading', url: url || undefined });
    win?.webContents.send('desk:phone-added', { kind: 'reading', title: d.title });
    return reply(200, `Saved to read later: ${d.title}`);
  } catch (e) {
    return reply(503, /closed|destroyed/i.test(e.message) ? 'Desk isn’t open on your Mac.' : `Desk couldn’t save that: ${e.message}`);
  }
}
ipcMain.handle('phone:link', async (_e, host) => {
  host = String(host || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) return { ok: false, error: 'That doesn’t look like a web address.' };
  const base = `https://${host}`, key = mcpKey();
  const page = `${base}/phone?key=${encodeURIComponent(key)}`;
  const qr = await require('qrcode').toDataURL(page, { margin: 1, width: 360 });
  return { ok: true, page, qr, add: `${base}/add?key=${encodeURIComponent(key)}`, read: `${base}/read?key=${encodeURIComponent(key)}` };
});

function sendTodo(text, source) {
  text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!text || !win || win.isDestroyed()) return;
  win.webContents.send('desk:add-todo', { text, source });
}
function attachContextMenu(contents) {
  contents.on('context-menu', (_e, p) => {
    const isPage = contents.getType() !== 'window' || contents !== win?.webContents;
    const sel = (p.selectionText || '').trim();
    const short = sel.length > 28 ? sel.slice(0, 28) + '…' : sel;
    const source = isPage ? { url: contents.getURL(), title: contents.getTitle() } : null;
    const open = (url) => win?.webContents.send('desk:open-url', url, contents.id);
    const items = [];
    if (p.misspelledWord && p.dictionarySuggestions?.length) {
      p.dictionarySuggestions.slice(0, 4).forEach((w) => items.push({ label: w, click: () => contents.replaceMisspelling(w) }));
      items.push({ type: 'separator' });
    }
    if (sel) {
      items.push({ label: 'Add to to-do', click: () => sendTodo(sel, source) });
      items.push({ label: `Search Google for “${short}”`, click: () => open(`https://www.google.com/search?q=${encodeURIComponent(sel)}`) });
      items.push({ label: 'Ask Claude about this', click: () => open(`https://claude.ai/new?q=${encodeURIComponent(sel)}`) });
      items.push({ type: 'separator' });
    }
    if (p.linkURL && isPage) {
      items.push({ label: 'Open link in a new tab', click: () => open(p.linkURL) });
      items.push({ label: 'Open link in browser', click: () => shell.openExternal(p.linkURL) });
      items.push({ label: 'Copy link', click: () => { clipboard.writeText(p.linkURL); } });
      items.push({ label: 'Add link to to-do', click: () => sendTodo(p.linkText || p.linkURL, { url: p.linkURL, title: p.linkText || p.linkURL }) });
      items.push({ type: 'separator' });
    }
    if (p.mediaType === 'image' && isPage) {
      items.push({ label: 'Copy image', click: () => contents.copyImageAt(p.x, p.y) });
      items.push({ type: 'separator' });
    }
    if (p.isEditable) {
      items.push({ label: 'Cut', enabled: p.editFlags.canCut, click: () => contents.cut() },
        { label: 'Copy', enabled: p.editFlags.canCopy, click: () => contents.copy() },
        { label: 'Paste', enabled: p.editFlags.canPaste, click: () => contents.paste() },
        { label: 'Select all', click: () => contents.selectAll() });
    } else if (sel) items.push({ label: 'Copy', click: () => contents.copy() });
    else if (isPage && !p.linkURL) {
      items.push({ label: 'Back', enabled: contents.navigationHistory.canGoBack(), click: () => contents.navigationHistory.goBack() },
        { label: 'Forward', enabled: contents.navigationHistory.canGoForward(), click: () => contents.navigationHistory.goForward() },
        { label: 'Reload', click: () => contents.reload() });
    }
    while (items.length && items.at(-1).type === 'separator') items.pop();
    if (!items.length) return;
    Menu.buildFromTemplate(items).popup({ window: BrowserWindow.fromWebContents(contents) || win || undefined });
  });
}

// ---------- Add selected text to to-do from any app (⌥⌘J) ----------
const GRAB_SCRIPT = `tell application "System Events"
  set appName to name of first application process whose frontmost is true
  keystroke "c" using command down
  return appName
end tell`;
// Everything on the clipboard (text, formatting, pictures, files), so it can go back.
async function saveClipboard() {
  const items = [];
  for (const item of await clipboard.read()) {
    const data = {};
    for (const type of item.types) { try { data[type] = await item.getType(type); } catch { /* gone already */ } }
    if (Object.keys(data).length) items.push(data);
  }
  return items;
}
async function restoreClipboard(items) {
  if (!items.length) return clipboard.clear();
  try { await clipboard.write(items.map((data) => new ClipboardItem(data))); }
  catch {                                            // something in there can't be written back: keep the text
    const text = items.map((data) => data['text/plain']).find(Boolean);
    if (text) await clipboard.writeText(await text.text());
  }
}
async function addSelectionAnywhere() {
  if (process.platform !== 'darwin') return;
  const saved = await saveClipboard().catch(() => []);
  const marker = `desk-${Date.now()}`;
  await clipboard.writeText(marker);
  execFile('osascript', ['-e', GRAB_SCRIPT], (err, out) => {
    setTimeout(async () => {
      const got = await clipboard.readText().catch(() => '');
      await restoreClipboard(saved).catch(() => {});  // put the clipboard back as it was
      if (err) {
        const msg = String(err.message);
        const which = /-1743/.test(msg) ? 'automation' : 'copy';
        win?.show(); win?.webContents.send('desk:permission', which);
        return;
      }
      const appName = String(out || '').trim();
      if (got && got !== marker) {
        sendTodo(got, { title: appName });
        if (Notification.isSupported()) new Notification({ title: 'Added to to-do', body: got.replace(/\s+/g, ' ').slice(0, 120), silent: true }).show();
      } else {                                       // nothing selected: open the list to type one
        win?.show(); win?.focus(); win?.webContents.send('desk:todo-quick');
      }
    }, 250);
  });
}

app.on('web-contents-created', (_e, contents) => {
  switchUserAgentForSignIn(contents);      // web apps and their sign-in popups
  attachContextMenu(contents);
  if (contents.getType() !== 'webview') return;
  forwardShortcuts(contents);
  allowScreenSharing(contents.session);
  contents.setWindowOpenHandler(({ url, disposition }) => {
    if (disposition === 'new-window') return { action: 'allow' };
    if (win) win.webContents.send('desk:open-url', url, contents.id);
    return { action: 'deny' };
  });
});

// ---------- Calls: microphone, camera and screen sharing ----------
ipcMain.handle('calls:prepare', async () => {
  if (process.platform !== 'darwin') return {};
  const out = {};
  for (const kind of ['microphone', 'camera']) {
    if (systemPreferences.getMediaAccessStatus(kind) === 'not-determined') await systemPreferences.askForMediaAccess(kind).catch(() => {});
    out[kind] = systemPreferences.getMediaAccessStatus(kind);
  }
  return out;
});
// When a call asks to share the screen, Desk shows its own picker (or macOS's
// picker on recent macOS).
const sharingSessions = new WeakSet();
function allowScreenSharing(ses) {
  if (sharingSessions.has(ses)) return;
  sharingSessions.add(ses);
  ses.setDisplayMediaRequestHandler(async (_req, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 } });
      if (!win || win.isDestroyed()) return callback({});
      const id = await new Promise((resolve) => {
        ipcMain.once('calls:picked', (_e, picked) => resolve(picked));
        win.webContents.send('calls:pick-screen', sources.filter((x) => x.name !== 'Desk').map((x) => ({ id: x.id, name: x.name, thumb: x.thumbnail.toDataURL() })));
      });
      const src = sources.find((x) => x.id === id);
      callback(src ? { video: src } : {});
    } catch { callback({}); }
  }, { useSystemPicker: true });
}

// Signs an app out and clears what it stored, for when a site gets stuck
// (for example Outlook reloading over and over). Only Desk's own profiles.
ipcMain.handle('desk:reset-profile', async (_e, partition) => {
  if (!/^persist:desk(-[a-z0-9_-]+)?$/.test(partition || '')) return { ok: false, error: 'Not a Desk profile' };
  const ses = session.fromPartition(partition);
  await ses.clearStorageData();
  await ses.clearCache();
  return { ok: true };
});

ipcMain.handle('desk:launch', (_e, appName) => {
  if (process.platform !== 'darwin') return { ok: false, error: 'macOS only' };
  return new Promise((resolve) => {
    execFile('open', ['-a', appName], (err) => resolve(err ? { ok: false, error: err.message } : { ok: true }));
  });
});

// ---------- Real app icons ----------
// Mac apps show their own icon, read from the installed app, so it always
// matches the one in the Dock (Grok Bot, PowerPoint, Excel, Chrome...).
const iconCache = new Map();
function findAppPath(name) {
  const dirs = ['/Applications', '/System/Applications', '/System/Applications/Utilities',
    '/Applications/Utilities', path.join(os.homedir(), 'Applications')];
  for (const d of dirs) {
    const p = path.join(d, `${name}.app`);
    if (fs.existsSync(p)) return Promise.resolve(p);
  }
  return new Promise((resolve) => {                // anywhere else Spotlight knows about
    execFile('mdfind', [`kMDItemContentType == "com.apple.application-bundle" && kMDItemFSName == "${name.replace(/"/g, '')}.app"`],
      (err, out) => resolve(err ? null : String(out).split('\n').find(Boolean) || null));
  });
}
// Mac app icons carry a see-through margin and a soft shadow, which makes them
// look smaller than everything beside them. Cut down to the solid part.
function trimIcon(img) {
  const { width: w, height: h } = img.getSize(1);
  const px = img.toBitmap({ scaleFactor: 1 });
  if (px.length !== w * h * 4) return img;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (px[(y * w + x) * 4 + 3] > 200) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  if (x1 < 0) return img;
  const side = Math.min(w, h, Math.max(x1 - x0, y1 - y0) + 1);
  const at = (a, b, max) => Math.max(0, Math.min(max - side, Math.round((a + b + 1 - side) / 2)));
  return img.crop({ x: at(x0, x1, w), y: at(y0, y1, h), width: side, height: side });
}
ipcMain.handle('desk:app-icon', async (_e, appName) => {
  if (process.platform !== 'darwin' || !appName) return null;
  if (iconCache.has(appName)) return iconCache.get(appName);
  let url = null;
  try {
    const p = await findAppPath(appName);
    if (p) {
      let img = await nativeImage.createThumbnailFromPath(p, { width: 256, height: 256 }).catch(() => null);
      if (!img || img.isEmpty()) img = await app.getFileIcon(p, { size: 'normal' });
      if (img && !img.isEmpty()) url = trimIcon(img).toDataURL();
    }
  } catch { /* fall back to the letter tile */ }
  iconCache.set(appName, url);
  return url;
});

// ---------- Login codes from Messages ----------
// With Text Message Forwarding on, the iPhone's texts land in Messages on the Mac.
// Desk reads new ones from the local Messages database (read-only), and when one
// carries a login code it copies the code to the clipboard. Nothing leaves the Mac.
const codes = { db: path.join(os.homedir(), 'Library/Messages/chat.db'), lastId: 0, timer: null, busy: false };
function sqlite(query) {
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/sqlite3', ['-readonly', '-json', codes.db, query], { maxBuffer: 8 << 20 }, (err, out, errOut) => {
      if (err) return reject(new Error(String(errOut || err.message)));
      try { resolve(out.trim() ? JSON.parse(out) : []); } catch (e) { reject(e); }
    });
  });
}
// Newer macOS keeps the text only in attributedBody (a serialised NSAttributedString).
function decodeAttributed(hex) {
  if (!hex) return '';
  const b = Buffer.from(hex, 'hex');
  const at = b.indexOf('NSString');
  if (at < 0) return '';
  let i = at + 'NSString'.length + 5, len = b[i];
  if (len === 0x81) { len = b.readUInt16LE(i + 1); i += 3; } else if (len === 0x82) { len = b.readUInt32LE(i + 1); i += 5; } else i += 1;
  return b.slice(i, i + len).toString('utf8');
}
const CODE_HINT = /\b(code|verif\w*|passcode|otp|one[- ]time|log ?in|sign[- ]?in|pin|security|2fa|authenticat\w*|confirm\w*)\b|código|kód|code de/i;
function findCode(text) {
  if (!text || !CODE_HINT.test(text)) return null;
  const t = text.replace(/https?:\/\/\S+/g, ' ');
  const pref = t.match(/\b[A-Z]{1,3}-(\d{4,8})\b/);            // e.g. G-123456
  if (pref) return pref[1];
  const near = t.match(/(?:code|passcode|pin|otp)\D{0,20}?(\d{3}[ -]\d{3}|\d{4,8})(?!\d)/i);
  if (near) return near[1].replace(/[ -]/g, '');
  const m = t.match(/(?<![\d£$€.,:/])(\d{3}[ -]\d{3}|\d{4,8})(?![\d.,:/%]|\s?(?:am|pm)\b)/i);
  return m ? m[1].replace(/[ -]/g, '') : null;
}
const APPLE_EPOCH = 978307200;
function messageTime(d) { const n = Number(d) || 0; return (n > 1e12 ? n / 1e9 : n) + APPLE_EPOCH; }
async function pollCodes() {
  if (codes.busy) return;
  codes.busy = true;
  try {
    const rows = await sqlite(`SELECT m.ROWID AS id, m.text AS text, hex(m.attributedBody) AS body, m.date AS date, h.id AS sender
      FROM message m LEFT JOIN handle h ON h.ROWID = m.handle_id
      WHERE m.ROWID > ${Number(codes.lastId) || 0} AND m.is_from_me = 0 ORDER BY m.ROWID LIMIT 50;`);
    for (const r of rows) {
      codes.lastId = Math.max(codes.lastId, r.id);
      if (Date.now() / 1000 - messageTime(r.date) > 600) continue;   // ignore old texts that sync late
      const text = r.text || decodeAttributed(r.body);
      const code = findCode(text);
      if (!code) continue;
      await clipboard.writeText(code);
      if (Notification.isSupported()) new Notification({ title: `Code ${code} copied`, body: 'Paste it with ⌘V', silent: true }).show();
      win?.webContents.send('desk:code', { code, text: text.slice(0, 200), sender: r.sender || '' });
    }
  } catch { /* Messages busy or locked: try again next tick */ }
  codes.busy = false;
}
ipcMain.handle('codes:start', async () => {
  if (process.platform !== 'darwin') return { ok: false, error: 'macOS only' };
  if (codes.timer) return { ok: true };
  try {
    const [row] = await sqlite('SELECT MAX(ROWID) AS id FROM message;');
    codes.lastId = row?.id || 0;
  } catch (e) {
    if (/authori|not permitted|unable to open|operation not permitted/i.test(e.message)) return { ok: false, needsPermission: 'fulldisk' };
    return { ok: false, error: e.message };
  }
  codes.timer = setInterval(pollCodes, 2000);
  return { ok: true };
});
ipcMain.handle('codes:stop', () => { clearInterval(codes.timer); codes.timer = null; return { ok: true }; });

// ---------- Email: deliveries and to-do suggestions ----------
// Reads mail straight from your accounts (no Apple Mail). See email.js.
const email = require('./email');
const wrap = (fn) => async (_e, arg) => { try { return { ok: true, value: await fn(arg) }; } catch (e) { return { ok: false, error: e.message || String(e) }; } };
// ---------- Home board: pictures pasted or dropped on it are kept here ----------
const boardDir = () => path.join(app.getPath('userData'), 'board');
ipcMain.handle('board:save-image', (_e, bytes, ext) => {
  if (!(bytes instanceof Uint8Array) || bytes.length > 25e6) throw new Error('That picture is too big.');
  ext = /^(png|jpe?g|gif|webp)$/i.test(ext || '') ? ext.toLowerCase() : 'png';
  fs.mkdirSync(boardDir(), { recursive: true });
  const file = path.join(boardDir(), `${Date.now().toString(36)}-${require('crypto').randomBytes(4).toString('hex')}.${ext}`);
  fs.writeFileSync(file, Buffer.from(bytes));
  return require('url').pathToFileURL(file).href;
});
ipcMain.handle('board:delete-file', (_e, href) => {
  try {
    const file = require('url').fileURLToPath(href);
    if (path.dirname(file) === boardDir()) fs.rmSync(file, { force: true });
  } catch { /* not one of ours */ }
});
ipcMain.handle('board:open-path', (_e, p) => (typeof p === 'string' && path.isAbsolute(p) ? shell.openPath(p) : 'Not a file'));
ipcMain.handle('board:reveal', (_e, p) => { if (typeof p === 'string' && path.isAbsolute(p)) shell.showItemInFolder(p); });

ipcMain.handle('email:state', () => email.publicState());
ipcMain.handle('email:settings', wrap((p) => email.setSettings(p)));
ipcMain.handle('email:add-microsoft', wrap((p) => email.addMicrosoft(p)));
ipcMain.handle('cal:people', wrap((p) => email.calendarPeople(p)));
ipcMain.handle('email:add-gmail', wrap((p) => email.addGmail(p)));
ipcMain.handle('email:remove', wrap((id) => email.removeAccount(id)));
ipcMain.handle('email:run', wrap(() => email.run()));
ipcMain.handle('email:mark', wrap(({ id, state }) => email.markSuggestion(id, state)));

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
  // Without permission, just open the app. Desk's own dialog offers to sort it out.
  if (!systemPreferences.isTrustedAccessibilityClient(false)) {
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
// macOS ties an approval to the exact signature Desk had when you gave it. If
// that has changed since, the switch still looks on but no longer counts, and
// flicking it doesn't help. So clear the old approval, ask once more, and wait
// for the new one.
let permissionWait = 0;
ipcMain.handle('desk:fix-permission', async (_e, which) => {
  if (process.platform !== 'darwin') return { ok: false };
  const mine = ++permissionWait, service = which === 'automation' ? 'AppleEvents' : 'Accessibility';
  if (INSTALLED && (which === 'automation' || !systemPreferences.isTrustedAccessibilityClient(false))) {
    const failed = await new Promise((r) => execFile('/usr/bin/tccutil', ['reset', service, 'app.desk.mac'], { timeout: 10000 }, (err) => r(!!err)));
    if (failed) return { ok: false, manual: true };
  }
  if (which === 'automation') {                      // this makes macOS ask; it waits for your answer
    const r = await runAppleScript('tell application "System Events" to return name of first application process', []);
    return { ok: !r.err };
  }
  systemPreferences.isTrustedAccessibilityClient(true);
  for (let i = 0; i < 180 && mine === permissionWait; i++) {
    if (systemPreferences.isTrustedAccessibilityClient(false)) return { ok: true };
    await new Promise((r) => setTimeout(r, 1000));
  }
  return { ok: false, stopped: mine !== permissionWait };
});
ipcMain.handle('desk:open-permission-settings', (_e, which) => {
  const pane = { automation: 'Privacy_Automation', fulldisk: 'Privacy_AllFiles' }[which] || 'Privacy_Accessibility';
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
  // The window can be gone while a shell is still printing (Desk quitting).
  const toPage = (...a) => { if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(...a); };
  p.onData((data) => toPage('pty:data', id, data));
  p.onExit(() => { terms.delete(id); toPage('pty:exit', id); });
  terms.set(id, p);
  return { ok: true };
});
ipcMain.on('pty:write', (_e, id, data) => terms.get(id)?.write(data));
ipcMain.on('pty:resize', (_e, id, cols, rows) => { try { terms.get(id)?.resize(cols, rows); } catch {} });
ipcMain.on('pty:kill', (_e, id) => { terms.get(id)?.kill(); terms.delete(id); });

// ---------- Open at login ----------
// Only for the installed Desk app (npm run install-app), not npm start,
// which would register Electron itself.
const PREFS = path.join(app.getPath('userData'), 'desk-main.json');
function readPrefs() { try { return JSON.parse(fs.readFileSync(PREFS, 'utf8')); } catch { return {}; } }
function writePrefs(p) { try { fs.writeFileSync(PREFS, JSON.stringify({ ...readPrefs(), ...p })); } catch {} }
// Desk.app made by scripts/install-mac.js sets DESK_APP, as its file name still says Electron.
const INSTALLED = app.isPackaged || process.env.DESK_APP === '1';
const canLogin = () => process.platform === 'darwin' && INSTALLED;
function loginItem() { return canLogin() && app.getLoginItemSettings().openAtLogin; }
function setLoginItem(on) {
  if (!canLogin()) return false;
  try { app.setLoginItemSettings({ openAtLogin: !!on }); } catch {}
  writePrefs({ loginSet: true });
  buildMenu();
  return loginItem();
}
ipcMain.handle('desk:login-item', (_e, on) => (on === undefined ? { can: canLogin(), on: loginItem() } : { can: canLogin(), on: setLoginItem(on) }));

function buildMenu() {
  // Keep Edit (copy/paste needs it on macOS) but drop the default
  // Cmd+R / Cmd+W, which would reload or close the whole Desk window.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    process.platform === 'darwin' ? { label: app.name, submenu: [
      { role: 'about' }, { type: 'separator' },
      { label: 'Open at Login', type: 'checkbox', checked: loginItem(), enabled: canLogin(), click: (m) => setLoginItem(m.checked) },
      { type: 'separator' }, { role: 'services' }, { type: 'separator' },
      { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' },
    ] } : { role: 'appMenu' },
    { role: 'editMenu' },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'toggleDevTools' }] },
  ]));
}

// One Desk at a time: opening it again (Dock, Spotlight, npm start) brings the running one forward.
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); } });
let quitting = false;
app.on('before-quit', () => {
  quitting = true;
  for (const p of terms.values()) { try { p.kill(); } catch {} }
  terms.clear();
});

app.whenReady().then(() => {
  // First run of the installed app: start Desk at login (switch off in the Desk menu).
  if (canLogin() && !readPrefs().loginSet) setLoginItem(true);
  if (!INSTALLED && app.dock) { try { app.dock.setIcon(path.join(__dirname, 'build', 'icon.png')); } catch {} }
  buildMenu();
  createWindow();
  forwardShortcuts(win.webContents);
  // Option+Space brings Desk forward from anywhere, or hides it again.
  globalShortcut.register('Alt+Space', toggleWindow);
  globalShortcut.register('Alt+Command+J', addSelectionAnywhere);
  startMcpServer();
  email.start({
    onState: (st) => { if (win && !win.isDestroyed()) win.webContents.send('email:state', st); },
    getWindow: () => win,
    // "Read: …" emails from your phone become reading items.
    onRead: ({ title, text, url }) => {
      const d = mcpApi.docs.save({ title, markdown: text && text !== url ? text : `[${url}](${url})`, from: 'Phone', kind: 'reading', url: url || undefined });
      if (win && !win.isDestroyed()) win.webContents.send('desk:phone-added', { kind: 'reading', title: d.title });
    },
  });
  app.on('activate', () => {
    if (!win || win.isDestroyed()) createWindow();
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
