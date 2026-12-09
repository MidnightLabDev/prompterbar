import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('bar', {
  onShortcut: (cb: (action: string) => void) => {
    ipcRenderer.on('shortcut', (_e, action: string) => cb(action))
  },
  setMode: (mode: 'edit' | 'prompt') => ipcRenderer.send('set-mode', mode),
  setProtection: (on: boolean) => ipcRenderer.send('set-protection', on),
  setClickThrough: (on: boolean) => ipcRenderer.send('set-click-through', on),
  recenter: () => ipcRenderer.send('recenter'),
  quit: () => ipcRenderer.send('quit'),
  ensureModel: (lang: string): Promise<string> => ipcRenderer.invoke('model-ensure', lang),
  onModelProgress: (cb: (pct: number) => void) => {
    ipcRenderer.on('model-progress', (_e, pct: number) => cb(pct))
  }
})
