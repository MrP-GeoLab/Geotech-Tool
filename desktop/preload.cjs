const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('geotechDesktop', {
  isDesktop: true,
  platform: process.platform,
  getAppVersion: () => ipcRenderer.invoke('desktop:get-version'),
  getUpdateStatus: () => ipcRenderer.invoke('desktop:get-update-status'),
  checkForUpdates: () => ipcRenderer.invoke('desktop:check-updates'),
  downloadUpdate: () => ipcRenderer.invoke('desktop:download-update'),
  installUpdate: () => ipcRenderer.invoke('desktop:install-update'),
  saveFile: (payload) => ipcRenderer.invoke('desktop:save-file', payload),
  fetchSupplierUrl: (url) => ipcRenderer.invoke('desktop:fetch-supplier-url', url),
  onUpdateStatus: (callback) => {
    const handler = (_event, status) => callback(status);
    ipcRenderer.on('desktop:update-status', handler);
    return () => ipcRenderer.removeListener('desktop:update-status', handler);
  },
  onOpenUpdatesModal: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('desktop:open-updates-modal', handler);
    return () => ipcRenderer.removeListener('desktop:open-updates-modal', handler);
  },
});
