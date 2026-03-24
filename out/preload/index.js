import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("electron", {
  minimize: () => ipcRenderer.send("window-minimize"),
  maximize: () => ipcRenderer.send("window-maximize"),
  close: () => ipcRenderer.send("window-close"),
  isMaximized: () => ipcRenderer.invoke("window-is-maximized"),
  onMaximized: (cb) => {
    ipcRenderer.on("window-maximized", (_e, val) => cb(val));
    return () => ipcRenderer.removeAllListeners("window-maximized");
  },
  openExternal: (url) => ipcRenderer.send("shell-open-external", url),
  showItemInFolder: (path) => ipcRenderer.send("shell-show-item", path),
  getLogPath: () => ipcRenderer.invoke("get-log-path"),
  pickFolder: () => ipcRenderer.invoke("pick-folder"),
});
