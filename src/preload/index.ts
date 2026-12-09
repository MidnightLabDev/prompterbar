import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('bar', {
  onShortcut: (cb: (action: string) => void) => {
    ipcRenderer.on('shortcut', (_e, action: string) => cb(action))
  },
  setMode: (mode: 'edit' | 'prompt') => ipcRenderer.send('set-mode', mode),
  setProtection: (on: boolean) => ipcRenderer.send('set-protection', on),
  setClickThrough: (on: boolean) => ipcRenderer.send('set-click-through', on),
  recenter: () => ipcRenderer.send('recenter'),
  quit: () => ipcRenderer.send('quit')
})
