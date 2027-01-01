// Puente de la ventana «Acerca de Claude» (ventana propia, aislada de la principal).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('acerca', {
  version: () => ipcRenderer.invoke('acerca:version'),
  actualizaciones: () => ipcRenderer.invoke('acerca:actualizaciones'),
  copiar: () => ipcRenderer.invoke('acerca:copiar'),
  ayuda: () => ipcRenderer.invoke('acerca:ayuda'),
  soporte: () => ipcRenderer.invoke('acerca:soporte'),
  cerrar: () => ipcRenderer.invoke('acerca:cerrar'),
});
