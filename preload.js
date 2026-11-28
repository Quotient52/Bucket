const { contextBridge, ipcRenderer } = require('electron');
const inv = (c) => (...a) => ipcRenderer.invoke(c, ...a);
const on = (c) => (cb) => ipcRenderer.on(c, (_, d) => cb(d));
contextBridge.exposeInMainWorld('bucket', {
  getSettings: inv('settings:get'), setSettings: inv('settings:set'),
  chooseFolder: inv('folder:choose'), openFolder: inv('open:folder'), showFile: inv('open:file'),
  info: inv('info'), start: inv('download:start'), cancel: inv('download:cancel'),
  updateEngine: inv('engine:update'), engineVersion: inv('engine:version'),
  onProgress: on('download:progress'), onDone: on('download:done'), onEngine: on('engine'),
});
