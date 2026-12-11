import { app, ipcMain, net, BrowserWindow } from 'electron'
import { createWriteStream, existsSync, mkdirSync, rmSync } from 'fs'
import { join } from 'path'
import { Worker } from 'worker_threads'
import extract from 'extract-zip'

// Offline voice packs (Vosk, Apache 2.0). Downloaded once, kept on this computer.
// `marker` is a file or folder inside the pack that shows the download finished.
export const MODELS: Record<string, { name: string; url: string; sizeMb: number; label: string; marker: string }> = {
  'en': { name: 'vosk-model-small-en-us-0.15', url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip', sizeMb: 40, label: 'English', marker: 'am' },
  'en-in': { name: 'vosk-model-small-en-in-0.4', url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip', sizeMb: 38, label: 'English (India)', marker: 'am' },
  'ar': { name: 'vosk-model-ar-mgb2-0.4', url: 'https://alphacephei.com/vosk/models/vosk-model-ar-mgb2-0.4.zip', sizeMb: 318, label: 'العربية Arabic', marker: 'am' },
  'fr': { name: 'vosk-model-small-fr-0.22', url: 'https://alphacephei.com/vosk/models/vosk-model-small-fr-0.22.zip', sizeMb: 42, label: 'Français French', marker: 'am' },
  'es': { name: 'vosk-model-small-es-0.42', url: 'https://alphacephei.com/vosk/models/vosk-model-small-es-0.42.zip', sizeMb: 40, label: 'Español Spanish', marker: 'am' },
  'de': { name: 'vosk-model-small-de-0.15', url: 'https://alphacephei.com/vosk/models/vosk-model-small-de-0.15.zip', sizeMb: 46, label: 'Deutsch German', marker: 'am' },
  'tr': { name: 'vosk-model-small-tr-0.3', url: 'https://alphacephei.com/vosk/models/vosk-model-small-tr-0.3.zip', sizeMb: 37, label: 'Türkçe Turkish', marker: 'final.mdl' },
  'pt': { name: 'vosk-model-small-pt-0.3', url: 'https://alphacephei.com/vosk/models/vosk-model-small-pt-0.3.zip', sizeMb: 32, label: 'Português Portuguese', marker: 'final.mdl' },
  'it': { name: 'vosk-model-small-it-0.22', url: 'https://alphacephei.com/vosk/models/vosk-model-small-it-0.22.zip', sizeMb: 50, label: 'Italiano Italian', marker: 'am' },
  'nl': { name: 'vosk-model-small-nl-0.22', url: 'https://alphacephei.com/vosk/models/vosk-model-small-nl-0.22.zip', sizeMb: 40, label: 'Nederlands Dutch', marker: 'am' },
  'pl': { name: 'vosk-model-small-pl-0.22', url: 'https://alphacephei.com/vosk/models/vosk-model-small-pl-0.22.zip', sizeMb: 53, label: 'Polski Polish', marker: 'am' },
  'ca': { name: 'vosk-model-small-ca-0.4', url: 'https://alphacephei.com/vosk/models/vosk-model-small-ca-0.4.zip', sizeMb: 43, label: 'Català Catalan', marker: 'am' },
  'ru': { name: 'vosk-model-small-ru-0.22', url: 'https://alphacephei.com/vosk/models/vosk-model-small-ru-0.22.zip', sizeMb: 46, label: 'Русский Russian', marker: 'am' },
  'uk': { name: 'vosk-model-small-uk-v3-small', url: 'https://alphacephei.com/vosk/models/vosk-model-small-uk-v3-small.zip', sizeMb: 144, label: 'Українська Ukrainian', marker: 'am' },
  'uz': { name: 'vosk-model-small-uz-0.22', url: 'https://alphacephei.com/vosk/models/vosk-model-small-uz-0.22.zip', sizeMb: 51, label: 'Oʻzbek Uzbek', marker: 'am' },
  'fa': { name: 'vosk-model-small-fa-0.42', url: 'https://alphacephei.com/vosk/models/vosk-model-small-fa-0.42.zip', sizeMb: 53, label: 'فارسی Persian', marker: 'am' },
  'hi': { name: 'vosk-model-small-hi-0.22', url: 'https://alphacephei.com/vosk/models/vosk-model-small-hi-0.22.zip', sizeMb: 44, label: 'हिन्दी Hindi', marker: 'am' },
  'gu': { name: 'vosk-model-small-gu-0.42', url: 'https://alphacephei.com/vosk/models/vosk-model-small-gu-0.42.zip', sizeMb: 108, label: 'ગુજરાતી Gujarati', marker: 'am' },
  'te': { name: 'vosk-model-small-te-0.42', url: 'https://alphacephei.com/vosk/models/vosk-model-small-te-0.42.zip', sizeMb: 61, label: 'తెలుగు Telugu', marker: 'am' },
  'zh': { name: 'vosk-model-small-cn-0.22', url: 'https://alphacephei.com/vosk/models/vosk-model-small-cn-0.22.zip', sizeMb: 44, label: '中文 Chinese', marker: 'am' },
  'ja': { name: 'vosk-model-small-ja-0.22', url: 'https://alphacephei.com/vosk/models/vosk-model-small-ja-0.22.zip', sizeMb: 50, label: '日本語 Japanese', marker: 'am' },
  'ko': { name: 'vosk-model-small-ko-0.22', url: 'https://alphacephei.com/vosk/models/vosk-model-small-ko-0.22.zip', sizeMb: 87, label: '한국어 Korean', marker: 'am' },
  'vi': { name: 'vosk-model-small-vn-0.4', url: 'https://alphacephei.com/vosk/models/vosk-model-small-vn-0.4.zip', sizeMb: 34, label: 'Tiếng Việt Vietnamese', marker: 'am' }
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
  return ensurePack(m, m.marker, onPct ?? ((pct) => win?.webContents.send('model-progress', pct)))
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
