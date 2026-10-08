import path from 'node:path';
import { app, BrowserWindow, shell } from 'electron';
import { startServer } from './server/index.js';

let win = null;

async function createWindow() {
  const { port } = await startServer({ dataDir: app.getPath('userData'), openExternal: (url) => shell.openExternal(url) });
  const home = `http://127.0.0.1:${port}`;
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#13100e',
    autoHideMenuBar: true,
    icon: path.join(import.meta.dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  // Links nach außen (Last.fm, MusicBrainz) öffnet der normale Browser; das Fenster bleibt bei der App
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(home)) return;
    event.preventDefault();
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
  });
  win.on('closed', () => {
    win = null;
  });
  win.loadURL(home);
}

// Ein zweiter Start holt das laufende Fenster nach vorn, statt einen zweiten Server zu öffnen
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}
