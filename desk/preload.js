const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desk', {
  platform: process.platform,
  launch: (appName) => ipcRenderer.invoke('desk:launch', appName),
  openExternal: (url) => ipcRenderer.invoke('desk:open-external', url),
  onOpenUrl: (fn) => ipcRenderer.on('desk:open-url', (_e, url, fromId) => fn(url, fromId)),
  onSummoned: (fn) => ipcRenderer.on('desk:summoned', () => fn()),
  swapDisplay: () => ipcRenderer.invoke('desk:swap-display'),
  popout: (url, partition) => ipcRenderer.invoke('desk:popout', url, partition),
  fetchText: (url) => ipcRenderer.invoke('desk:fetch-text', url),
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
