const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('viewerBar', {
  back: () => ipcRenderer.send('imwbd-viewer:back'),
  closeAll: () => ipcRenderer.send('imwbd-viewer:close-all'),
  switchTab: (index) => ipcRenderer.send('imwbd-viewer:switch-tab', index),
  closeTab: (index) => ipcRenderer.send('imwbd-viewer:close-tab', index),
  onState: (callback) => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('imwbd-viewer:state', (_event, state) => callback(state));
  },
});
