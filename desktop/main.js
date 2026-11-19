const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const isPackaged = app.isPackaged;
const outDir = isPackaged
  ? path.join(__dirname, 'out')
  : (fs.existsSync(path.join(__dirname, '..', 'frontend', 'out'))
      ? path.join(__dirname, '..', 'frontend', 'out')
      : path.join(__dirname, 'out'));
const hasStaticOut = fs.existsSync(outDir);

let loadURL;
if (hasStaticOut) {
  try {
    const serve = require('electron-serve');
    loadURL = serve({ directory: outDir });
  } catch (err) {
    console.warn('Failed to initialize electron-serve:', err);
  }
}

const FALLBACK_URL = process.env.APP_URL || 'http://localhost:3000';

function isAllowedOrigin(urlString) {
  try {
    const parsed = new URL(urlString);
    // Allow internal app schemes (e.g. app://- or serve://)
    if (parsed.protocol === 'app:' || parsed.protocol === 'serve:' || parsed.protocol === 'file:') {
      return true;
    }
    const hostname = parsed.hostname.toLowerCase();
    // Allow local development backend and frontend
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      return true;
    }
    // Allow Supabase project endpoints
    if (hostname.endsWith('.supabase.co') || hostname === 'supabase.co') {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#FAF6F2',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Block in-app navigation to unauthorized external origins; open in system browser
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedOrigin(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  // Intercept window.open or target="_blank"
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!isAllowedOrigin(url)) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  if (hasStaticOut && loadURL) {
    loadURL(mainWindow);
  } else {
    mainWindow.loadURL(FALLBACK_URL);
  }
}

app.whenReady().then(() => {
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
