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
  languages: (): Promise<{ id: string; label: string; sizeMb: number }[]> => ipcRenderer.invoke('model-languages'),
  speechStart: (langs: string[]): Promise<number> => ipcRenderer.invoke('speech-start', langs),
  speechAudio: (pcm: ArrayBuffer) => ipcRenderer.send('speech-audio', pcm),
  speechStop: () => ipcRenderer.send('speech-stop'),
  onSpeechText: (cb: (msg: { type: 'partial' | 'final'; text: string; lang: string }) => void) => {
    ipcRenderer.removeAllListeners('speech-text')
    ipcRenderer.on('speech-text', (_e, msg) => cb(msg))
  },
  onUpdateReady: (cb: (version: string) => void) => {
    ipcRenderer.on('update-ready', (_e, v: string) => cb(v))
  },
  installUpdate: () => ipcRenderer.send('install-update'),
  appVersion: (): Promise<string> => ipcRenderer.invoke('app-version'),
  onModelProgress: (cb: (pct: number) => void) => {
    ipcRenderer.on('model-progress', (_e, pct: number) => cb(pct))
  },
  ai: {
    config: () => ipcRenderer.invoke('ai-config'),
    save: (patch: any) => ipcRenderer.invoke('ai-save', patch),
    models: () => ipcRenderer.invoke('ai-models'),
    run: (job: any) => ipcRenderer.invoke('ai-run', job),
    cancel: (id: number) => ipcRenderer.send('ai-cancel', id),
    onChunk: (cb: (m: { id: number; text: string }) => void) => {
      ipcRenderer.removeAllListeners('ai-chunk')
      ipcRenderer.on('ai-chunk', (_e, m) => cb(m))
    },
    onDone: (cb: (m: { id: number; error?: string }) => void) => {
      ipcRenderer.removeAllListeners('ai-done')
      ipcRenderer.on('ai-done', (_e, m) => cb(m))
    }
  }
})
