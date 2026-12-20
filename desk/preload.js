const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desk', {
  platform: process.platform,
  installed: process.argv.includes('--desk-installed'),   // running as the Desk app, not npm start
  loginItem: (on) => ipcRenderer.invoke('desk:login-item', on),
  launch: (appName) => ipcRenderer.invoke('desk:launch', appName),
  appIcon: (appName) => ipcRenderer.invoke('desk:app-icon', appName),
  codes: {
    start: () => ipcRenderer.invoke('codes:start'),
    stop: () => ipcRenderer.invoke('codes:stop'),
    onCode: (fn) => ipcRenderer.on('desk:code', (_e, c) => fn(c)),
  },
  dock: (appName, ratio) => ipcRenderer.invoke('desk:dock', appName, ratio),
  undock: () => ipcRenderer.invoke('desk:undock'),
  setDockRatio: (ratio) => ipcRenderer.invoke('desk:dock-ratio', ratio),
  openPermissionSettings: (which) => ipcRenderer.invoke('desk:open-permission-settings', which),
  onDockRatio: (fn) => ipcRenderer.on('desk:dock-ratio', (_e, r) => fn(r)),
  openExternal: (url) => ipcRenderer.invoke('desk:open-external', url),
  onOpenUrl: (fn) => ipcRenderer.on('desk:open-url', (_e, url, fromId) => fn(url, fromId)),
  onSummoned: (fn) => ipcRenderer.on('desk:summoned', () => fn()),
  swapDisplay: () => ipcRenderer.invoke('desk:swap-display'),
  popout: (url, partition) => ipcRenderer.invoke('desk:popout', url, partition),
  fetchText: (url) => ipcRenderer.invoke('desk:fetch-text', url),
  deliveries: (opts) => ipcRenderer.invoke('desk:deliveries', opts),
  onAddTodo: (fn) => ipcRenderer.on('desk:add-todo', (_e, t) => fn(t)),
  onTodoQuick: (fn) => ipcRenderer.on('desk:todo-quick', () => fn()),
  onPermission: (fn) => ipcRenderer.on('desk:permission', (_e, w) => fn(w)),
  onShortcut: (fn) => ipcRenderer.on('desk:shortcut', (_e, k) => fn(k)),
  pty: {
    spawn: (opts) => ipcRenderer.invoke('pty:spawn', opts),
    write: (id, data) => ipcRenderer.send('pty:write', id, data),
    resize: (id, cols, rows) => ipcRenderer.send('pty:resize', id, cols, rows),
    kill: (id) => ipcRenderer.send('pty:kill', id),
    onData: (fn) => ipcRenderer.on('pty:data', (_e, id, data) => fn(id, data)),
    onExit: (fn) => ipcRenderer.on('pty:exit', (_e, id) => fn(id)),
  },
});
