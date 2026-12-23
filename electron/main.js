'use strict';

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow, Menu, shell } = require('electron');

const SMOKE_ARG = process.argv.find((arg) => arg.startsWith('--smoke-test='));
const SMOKE_DIR = SMOKE_ARG ? path.resolve(SMOKE_ARG.slice('--smoke-test='.length)) : null;
let smokeProfileDir = null;

if (SMOKE_DIR) {
  // Keep automated checks away from the user's real saved history.
  smokeProfileDir = path.join(os.tmpdir(), `orbit-calculator-smoke-${process.pid}`);
  app.setPath('userData', smokeProfileDir);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1040,
    minHeight: 680,
    show: false,
    backgroundColor: '#0E1113',
    title: 'Orbit Calculator',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });

  window.once('ready-to-show', () => {
    window.show();
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());

  window.loadFile(path.join(__dirname, '..', 'dist', 'renderer', 'index.html'));

  return window;
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  if (process.platform === 'win32') app.setAppUserModelId('com.orbitcalculator.app');

  const window = createWindow();

  if (SMOKE_DIR) {
    try {
      const { runSmoke } = require('./smoke');
      const summary = await runSmoke(window, SMOKE_DIR);
      console.log(`SMOKE_RESULT ${JSON.stringify(summary)}`);
      cleanup();
      app.exit(summary.ok ? 0 : 1);
    } catch (error) {
      console.error('SMOKE_ERROR', error && error.stack ? error.stack : error);
      cleanup();
      app.exit(1);
    }
    return;
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

function cleanup() {
  if (smokeProfileDir) {
    try { fs.rmSync(smokeProfileDir, { recursive: true, force: true }); } catch (_error) { /* ignore */ }
  }
}
