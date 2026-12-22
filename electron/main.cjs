const { app, BrowserWindow, Menu, shell, globalShortcut } = require('electron');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

let mainWindow = null;

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error('Local server timed out'));
          return;
        }
        setTimeout(attempt, 120);
      });
      req.setTimeout(1500, () => {
        req.destroy();
      });
    };
    attempt();
  });
}

function isExternalUrl(targetUrl, appOrigin) {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return parsed.origin !== appOrigin;
  } catch {
    return false;
  }
}

async function createWindow() {
  const port = await getFreePort();
  const appOrigin = `http://127.0.0.1:${port}`;

  process.env.NODE_ENV = 'production';
  process.env.HOST = '127.0.0.1';
  process.env.PORT = String(port);
  process.env.IMWBD_DIST_DIR = path.join(__dirname, '..', 'dist');
  process.env.IMWBD_DATA_DIR = path.join(app.getPath('userData'), 'data');

  require('./server.bundle.cjs');
  await waitForServer(appOrigin);

  Menu.setApplicationMenu(null);

  const iconPath = path.join(__dirname, '..', 'public', 'pwa-512x512.png');

  mainWindow = new BrowserWindow({
    title: 'IMWBD Official',
    icon: iconPath,
    backgroundColor: '#0e1215',
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) return;
    mainWindow.maximize();
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalUrl(url, appOrigin)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isExternalUrl(url, appOrigin)) {
      event.preventDefault();
      shell.openExternal(url).catch(() => {});
    }
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (!mainWindow || input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    } else if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) {
      event.preventDefault();
      mainWindow.webContents.reload();
    } else if (input.alt && input.key === 'ArrowLeft') {
      event.preventDefault();
      mainWindow.webContents
        .executeJavaScript('Boolean(window.__imwbdHandleBack && window.__imwbdHandleBack())')
        .catch(() => false);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(appOrigin);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    createWindow().catch((err) => {
      console.error('Failed to start IMWBD desktop app:', err);
      app.quit();
    });
  });

  app.on('window-all-closed', () => {
    globalShortcut.unregisterAll();
    app.quit();
  });
}
