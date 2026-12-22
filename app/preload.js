const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('tf', { call: (m, a) => ipcRenderer.invoke('call', m, a), on: f => ipcRenderer.on('ev', (_, c, d) => f(c, d)) });
