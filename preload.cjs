// Fensterknöpfe der Desktop-App (web/src/TitleBar.jsx): Die Oberfläche zeichnet Minimieren, Maximieren und
// Schließen selbst, im Stil der Pfeile links. Diese Brücke reicht nur die drei Befehle an main.js weiter und
// meldet, ob das Fenster maximiert oder im Vollbild ist. Sonst bekommt die Seite keinen Zugriff auf Electron.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mxWindow', {
  minimize: () => ipcRenderer.send('win', 'minimize'),
  toggleMaximize: () => ipcRenderer.send('win', 'toggle-maximize'),
  close: () => ipcRenderer.send('win', 'close'),
  // cb({ maximized, fullscreen }); gibt eine Funktion zum Abmelden zurück
  onState: (cb) => {
    const listener = (_event, state) => cb(state);
    ipcRenderer.on('win-state', listener);
    ipcRenderer.send('win', 'state');
    return () => ipcRenderer.removeListener('win-state', listener);
  },
});
