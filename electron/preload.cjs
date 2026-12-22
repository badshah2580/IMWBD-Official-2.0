const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('imwbdDesktop', {
  isElectron: true,
  platform: process.platform,
});
