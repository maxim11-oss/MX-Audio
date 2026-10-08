const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  spotifyImport: (args) => ipcRenderer.invoke('spotify:import', args)
});
