const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('imwbdDesktop', {
  isElectron: true,
  platform: process.platform,
  openDownloadLink: (payload) => ipcRenderer.invoke('imwbd-dl:open-viewer', payload),
  startDownload: (payload) => ipcRenderer.invoke('imwbd-dl:start', payload),
  pauseDownload: (id) => ipcRenderer.invoke('imwbd-dl:pause', id),
  resumeDownload: (id) => ipcRenderer.invoke('imwbd-dl:resume', id),
  cancelDownload: (id) => ipcRenderer.invoke('imwbd-dl:cancel', id),
  openFile: (id) => ipcRenderer.invoke('imwbd-dl:open-file', id),
  showInFolder: (id) => ipcRenderer.invoke('imwbd-dl:show-in-folder', id),
  openDownloadsFolder: () => ipcRenderer.invoke('imwbd-dl:open-folder'),
  listDownloads: () => ipcRenderer.invoke('imwbd-dl:list'),
  onDownloadUpdate: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, entry) => callback(entry);
    ipcRenderer.on('imwbd-dl:update', listener);
    return () => ipcRenderer.removeListener('imwbd-dl:update', listener);
  },
  onOpenDownloads: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = () => callback();
    ipcRenderer.on('imwbd-dl:open-section', listener);
    return () => ipcRenderer.removeListener('imwbd-dl:open-section', listener);
  },
});
