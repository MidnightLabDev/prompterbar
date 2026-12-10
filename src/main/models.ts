import { app, ipcMain, net, BrowserWindow } from 'electron'
import { createWriteStream, existsSync, mkdirSync, rmSync } from 'fs'
import { join } from 'path'
import { Worker } from 'worker_threads'
import extract from 'extract-zip'

// Offline voice packs (Vosk, Apache 2.0). Downloaded once, kept on this computer.
export const MODELS: Record<string, { name: string; url: string; sizeMb: number; label: string }> = {
  en: {
    name: 'vosk-model-small-en-us-0.15',
    url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip',
    sizeMb: 40,
    label: 'English'
  },
  ar: {
    name: 'vosk-model-ar-mgb2-0.4',
    url: 'https://alphacephei.com/vosk/models/vosk-model-ar-mgb2-0.4.zip',
    sizeMb: 318,
    label: 'العربية'
  }
}

export const SAMPLE_RATE = 16000

function modelsDir(): string {
  const dir = join(app.getPath('userData'), 'models')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

// Where libvosk lives: bundled with the installed app, or in vendor/ while developing.
export function voskLibDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'vosk') : join(app.getAppPath(), 'vendor', 'vosk')
}

const downloading = new Map<string, Promise<string>>()

export interface Pack {
  name: string
  url: string
  sizeMb: number
}

/** Downloads and unpacks a Vosk pack once; `marker` is a file or folder that shows it is complete. */
export async function ensurePack(m: Pack, marker: string, onPct: (pct: number) => void): Promise<string> {
  const dir = join(modelsDir(), m.name)
  if (existsSync(join(dir, marker))) return dir
  if (downloading.has(m.name)) return downloading.get(m.name)!

  const job = (async () => {
    const res = await net.fetch(m.url)
    if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`)
    const total = Number(res.headers.get('content-length')) || m.sizeMb * 1024 * 1024
    const zip = join(modelsDir(), m.name + '.zip.part')
    const out = createWriteStream(zip)
    const reader = res.body.getReader()
    let got = 0
    let last = -1
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      got += value.length
      if (!out.write(Buffer.from(value))) await new Promise<void>((r) => out.once('drain', () => r()))
      const pct = Math.min(99, Math.round((got / total) * 100))
      if (pct !== last) onPct((last = pct))
    }
    await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())))
    onPct(100)
    await extract(zip, { dir: modelsDir() })
    rmSync(zip, { force: true })
    if (!existsSync(join(dir, marker))) throw new Error('The download looks incomplete')
    return dir
  })()
  downloading.set(m.name, job)
  try {
    return await job
  } finally {
    downloading.delete(m.name)
  }
}

export function packReady(m: Pack, marker: string): boolean {
  return existsSync(join(modelsDir(), m.name, marker))
}

export async function ensureModel(lang: string, win: BrowserWindow | null, onPct?: (pct: number) => void): Promise<string> {
  const m = MODELS[lang]
  if (!m) throw new Error(`No voice pack for "${lang}" yet`)
  return ensurePack(m, 'am', onPct ?? ((pct) => win?.webContents.send('model-progress', pct)))
}

const workers = new Map<string, Worker>()

function stopWorkers(): void {
  for (const w of workers.values()) {
    w.postMessage({ type: 'stop' })
    setTimeout(() => w.terminate(), 2000)
  }
  workers.clear()
}

function startWorker(lang: string, modelPath: string, getWin: () => BrowserWindow | null): Promise<Worker> {
  const w = new Worker(join(__dirname, 'speechWorker.js'), {
    workerData: { libDir: voskLibDir(), modelPath, sampleRate: SAMPLE_RATE }
  })
  return new Promise((resolve, reject) => {
    w.on('message', (msg) => {
      if (msg.type === 'ready') resolve(w)
      else if (msg.type === 'error') reject(new Error(msg.message))
      else getWin()?.webContents.send('speech-text', { ...msg, lang })
    })
    w.on('error', reject)
  })
}

export function registerSpeechIpc(getWin: () => BrowserWindow | null): void {
  ipcMain.handle('model-languages', () => Object.entries(MODELS).map(([id, m]) => ({ id, label: m.label, sizeMb: m.sizeMb })))

  // Start one recogniser per language; the same microphone audio goes to all of them.
  ipcMain.handle('speech-start', async (_e, langs: string[]) => {
    stopWorkers()
    const win = getWin()
    for (const lang of langs) {
      const modelPath = await ensureModel(lang, win)
      workers.set(lang, await startWorker(lang, modelPath, getWin))
    }
    return SAMPLE_RATE
  })

  ipcMain.on('speech-audio', (_e, pcm: ArrayBuffer) => {
    for (const w of workers.values()) w.postMessage({ type: 'audio', pcm })
  })
  ipcMain.on('speech-stop', () => stopWorkers())
  app.on('before-quit', () => {
    for (const w of workers.values()) w.terminate()
  })
}
