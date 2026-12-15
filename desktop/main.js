const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');

function resolveAppUrl() {
  const envUrl = (process.env.APP_URL || '').trim();
  if (envUrl) {
    return envUrl;
  }

  try {
    const configPath = path.join(__dirname, 'config.json');
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.appUrl === 'string' && parsed.appUrl.trim()) {
        return parsed.appUrl.trim();
      }
    }
  } catch (err) {
    console.warn('Failed to read config.json:', err);
  }

  return 'http://localhost:3000';
}

const APP_URL = resolveAppUrl();
const APP_HOST = new URL(APP_URL).host;

let mainWindow = null;

function isAppHost(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.host === APP_HOST
    );
  } catch {
    return false;
  }
}

function openExternalIfHttp(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      shell.openExternal(targetUrl);
    }
  } catch {
    // Ignore malformed URLs
  }
}

function buildMenu() {
  const template = [
    {
      label: 'Anvesh',
      submenu: [
        {
          label: 'Reload',
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            if (!mainWindow || mainWindow.isDestroyed()) return;
            const currentUrl = mainWindow.webContents.getURL();
            if (currentUrl.startsWith('file://')) {
              mainWindow.loadURL(APP_URL);
            } else {
              mainWindow.reload();
            }
          },
        },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Reset Zoom' },
        { role: 'zoomIn', label: 'Zoom In' },
        { role: 'zoomOut', label: 'Zoom Out' },
        { type: 'separator' },
        { role: 'quit', label: 'Quit' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 700,
    title: 'Anvesh',
    icon: path.join(__dirname, 'build', 'icon.ico'),
    backgroundColor: '#FCEFE0',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAppHost(url)) {
      event.preventDefault();
      openExternalIfHttp(url);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!isAppHost(url)) {
      openExternalIfHttp(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) {
      return;
    }
    if (!validatedURL.startsWith('file://')) {
      mainWindow.loadFile(path.join(__dirname, 'offline.html'), {
        query: { appUrl: APP_URL },
      });
    }
  });

  mainWindow.loadURL(APP_URL);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    buildMenu();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
