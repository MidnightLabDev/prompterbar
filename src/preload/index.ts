import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('bar', {
  onShortcut: (cb: (action: string) => void) => {
    ipcRenderer.on('shortcut', (_e, action: string) => cb(action))
  },
  setMode: (mode: 'edit' | 'prompt', displayId?: number) => ipcRenderer.send('set-mode', mode, displayId),
  displays: (): Promise<{ id: number; label: string; primary: boolean }[]> => ipcRenderer.invoke('displays'),
  clickerKeys: (on: boolean) => ipcRenderer.send('clicker-keys', on),
  remote: {
    start: (): Promise<{ url: string; qr: string } | { error: string }> => ipcRenderer.invoke('remote-start'),
    stop: () => ipcRenderer.invoke('remote-stop'),
    state: (s: Record<string, unknown>) => ipcRenderer.send('remote-state', s),
    onMessage: (cb: (text: string) => void) => {
      ipcRenderer.removeAllListeners('remote-message')
      ipcRenderer.on('remote-message', (_e, t: string) => cb(t))
    }
  },
  setProtection: (on: boolean) => ipcRenderer.send('set-protection', on),
  setClickThrough: (on: boolean) => ipcRenderer.send('set-click-through', on),
  recenter: () => ipcRenderer.send('recenter'),
  quit: () => ipcRenderer.send('quit'),
  openExternal: (url: string) => ipcRenderer.send('open-external', url),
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
  shortcutsBusy: (): Promise<string[]> => ipcRenderer.invoke('shortcuts-busy'),
  onModelProgress: (cb: (pct: number) => void) => {
    ipcRenderer.on('model-progress', (_e, pct: number) => cb(pct))
  },
  platform: process.platform,
  recaps: {
    list: (q: string) => ipcRenderer.invoke('recaps-list', q),
    get: (id: string) => ipcRenderer.invoke('recap-get', id),
    update: (id: string, patch: any) => ipcRenderer.invoke('recap-update', id, patch),
    remove: (id: string) => ipcRenderer.invoke('recap-delete', id),
    start: (channels: number, meta?: any) => ipcRenderer.invoke('rec-start', channels, meta),
    chunk: (pcm: ArrayBuffer) => ipcRenderer.send('rec-chunk', pcm),
    stop: () => ipcRenderer.invoke('rec-stop'),
    importStart: (title: string, created: number, fileName: string) => ipcRenderer.invoke('import-start', title, created, fileName),
    importChunk: (id: string, pcm: ArrayBuffer) => ipcRenderer.send('import-chunk', id, pcm),
    importReset: (id: string) => ipcRenderer.invoke('import-reset', id),
    importFinish: (id: string) => ipcRenderer.invoke('import-finish', id),
    importCancel: (id: string) => ipcRenderer.invoke('import-cancel', id),
    info: () => ipcRenderer.invoke('whisper-info'),
    transcribe: (id: string, opts: any) => ipcRenderer.invoke('recap-transcribe', id, opts),
    cancel: () => ipcRenderer.send('recap-cancel'),
    onProgress: (cb: (m: any) => void) => {
      ipcRenderer.removeAllListeners('recap-progress')
      ipcRenderer.on('recap-progress', (_e, m) => cb(m))
    },
    saveFile: (name: string, ext: 'md' | 'txt', text: string) => ipcRenderer.invoke('recap-save-file', name, ext, text),
    pdf: (id: string, name: string, html: string) => ipcRenderer.invoke('recap-pdf', id, name, html),
    reveal: (id?: string) => ipcRenderer.send('recap-reveal', id),
    play: (id: string) => ipcRenderer.send('recap-play', id)
  },
  people: {
    list: (q: string) => ipcRenderer.invoke('people-list', q),
    get: (id: string) => ipcRenderer.invoke('people-get', id),
    save: (patch: any) => ipcRenderer.invoke('people-save', patch),
    remove: (id: string) => ipcRenderer.invoke('people-delete', id),
    forgetVoice: (id: string) => ipcRenderer.invoke('people-forget-voice', id),
    merge: (keepId: string, otherId: string) => ipcRenderer.invoke('people-merge', keepId, otherId),
    saveItem: (patch: any) => ipcRenderer.invoke('people-item-save', patch),
    removeItem: (id: string) => ipcRenderer.invoke('people-item-delete', id),
    forRecap: (recapId: string) => ipcRenderer.invoke('people-for-recap', recapId),
    setRecap: (recapId: string, ids: string[]) => ipcRenderer.invoke('people-set-recap', recapId, ids),
    dismiss: (recapId: string, personId: string) => ipcRenderer.invoke('people-dismiss', recapId, personId),
    briefInput: (id: string) => ipcRenderer.invoke('people-brief-input', id),
    saveFile: (name: string, text: string) => ipcRenderer.invoke('people-save-file', name, text)
  },
  integrations: {
    state: () => ipcRenderer.invoke('int-state'),
    save: (patch: any) => ipcRenderer.invoke('int-save', patch),
    test: (service: string) => ipcRenderer.invoke('int-test', service),
    notionTargets: (q: string) => ipcRenderer.invoke('notion-targets', q),
    linearTeams: () => ipcRenderer.invoke('linear-teams'),
    sendNotion: (r: any, transcript: boolean) => ipcRenderer.invoke('send-notion', r, transcript),
    sendLinear: (r: any, mode: string) => ipcRenderer.invoke('send-linear', r, mode)
  },
  speakers: {
    info: () => ipcRenderer.invoke('speakers-info'),
    find: (id: string) => ipcRenderer.invoke('recap-speakers', id),
    cancel: () => ipcRenderer.send('recap-speakers-cancel'),
    name: (id: string, n: number, who: any) => ipcRenderer.invoke('recap-speaker-name', id, n, who)
  },
  callDetect: {
    config: (on: boolean, muted: string[]) => ipcRenderer.invoke('calldetect-config', on, muted),
    onDetected: (cb: (a: any) => void) => {
      ipcRenderer.removeAllListeners('call-detected')
      ipcRenderer.on('call-detected', (_e, a) => cb(a))
    },
    onEnded: (cb: (a: any) => void) => {
      ipcRenderer.removeAllListeners('call-ended')
      ipcRenderer.on('call-ended', (_e, a) => cb(a))
    }
  },
  calendar: {
    links: () => ipcRenderer.invoke('cal-links'),
    add: (url: string, label: string) => ipcRenderer.invoke('cal-add', url, label),
    remove: (id: string) => ipcRenderer.invoke('cal-remove', id),
    refresh: () => ipcRenderer.invoke('cal-refresh'),
    upcoming: () => ipcRenderer.invoke('cal-upcoming'),
    current: () => ipcRenderer.invoke('cal-current'),
    talkingInput: (key: string) => ipcRenderer.invoke('cal-talking-input', key),
    addPerson: (name: string, email: string) => ipcRenderer.invoke('cal-add-person', name, email),
    onUpdated: (cb: () => void) => {
      ipcRenderer.removeAllListeners('cal-updated')
      ipcRenderer.on('cal-updated', () => cb())
    }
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
