const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('courseware', {
  action: name => ipcRenderer.invoke('action', name),
  onCount: callback => ipcRenderer.on('count', (_event, value) => callback(value)),
  onProgress: callback => ipcRenderer.on('progress', (_event, value) => callback(value)),
});
