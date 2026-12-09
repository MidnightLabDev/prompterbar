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
function voskLibDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'vosk') : join(app.getAppPath(), 'vendor', 'vosk')
}

const downloading = new Map<string, Promise<string>>()

async function ensureModel(lang: string, win: BrowserWindow | null): Promise<string> {
  const m = MODELS[lang]
  if (!m) throw new Error(`No voice pack for "${lang}" yet`)
  const dir = join(modelsDir(), m.name)
  if (existsSync(join(dir, 'am'))) return dir
  if (downloading.has(lang)) return downloading.get(lang)!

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
      if (pct !== last) win?.webContents.send('model-progress', (last = pct))
    }
    await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())))
    win?.webContents.send('model-progress', 100)
    await extract(zip, { dir: modelsDir() })
    rmSync(zip, { force: true })
    if (!existsSync(join(dir, 'am'))) throw new Error('The voice pack looks incomplete')
    return dir
  })()
  downloading.set(lang, job)
  try {
    return await job
  } finally {
    downloading.delete(lang)
  }
}

let worker: Worker | null = null

function stopWorker(): void {
  worker?.postMessage({ type: 'stop' })
  const w = worker
  worker = null
  setTimeout(() => w?.terminate(), 2000)
}

export function registerSpeechIpc(getWin: () => BrowserWindow | null): void {
  ipcMain.handle('model-languages', () => Object.entries(MODELS).map(([id, m]) => ({ id, label: m.label, sizeMb: m.sizeMb })))

  ipcMain.handle('speech-start', async (_e, lang: string) => {
    stopWorker()
    const win = getWin()
    const modelPath = await ensureModel(lang, win)
    const w = new Worker(join(__dirname, 'speechWorker.js'), {
      workerData: { libDir: voskLibDir(), modelPath, sampleRate: SAMPLE_RATE }
    })
    worker = w
    await new Promise<void>((resolve, reject) => {
      w.on('message', (msg) => {
        if (msg.type === 'ready') resolve()
        else if (msg.type === 'error') reject(new Error(msg.message))
        else getWin()?.webContents.send('speech-text', msg)
      })
      w.on('error', reject)
    })
    return SAMPLE_RATE
  })

  ipcMain.on('speech-audio', (_e, pcm: ArrayBuffer) => worker?.postMessage({ type: 'audio', pcm }))
  ipcMain.on('speech-stop', () => stopWorker())
  app.on('before-quit', () => worker?.terminate())
}
