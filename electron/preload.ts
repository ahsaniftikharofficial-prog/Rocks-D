import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('electron', {
  minimize:          ()            => ipcRenderer.send('window-minimize'),
  maximize:          ()            => ipcRenderer.send('window-maximize'),
  close:             ()            => ipcRenderer.send('window-close'),
  isMaximized:       ()            => ipcRenderer.invoke('window-is-maximized'),
  onMaximized:       (cb: (v:boolean)=>void) => {
    ipcRenderer.on('window-maximized', (_e, v) => cb(v))
    return () => ipcRenderer.removeAllListeners('window-maximized')
  },
  openExternal:      (url: string) => ipcRenderer.send('shell-open-external', url),
  showItemInFolder:  (p: string)   => ipcRenderer.send('shell-show-item', p),
  getLogPath:        ()            => ipcRenderer.invoke('get-log-path'),
  pickFolder:        ()            => ipcRenderer.invoke('pick-folder'),
})
