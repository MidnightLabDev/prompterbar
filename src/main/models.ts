import { app, ipcMain, net, protocol, BrowserWindow } from 'electron'
import { createWriteStream, existsSync, mkdirSync, renameSync, readFileSync } from 'fs'
import { join } from 'path'

// Speech models PrompterBar can download once and keep on this computer.
export const MODELS: Record<string, { file: string; url: string; sizeMb: number }> = {
  en: {
    file: 'vosk-model-small-en-us-0.15.tar.gz',
    url: 'https://ccoreilly.github.io/vosk-browser/models/vosk-model-small-en-us-0.15.tar.gz',
    sizeMb: 40
  }
}

const SCHEME = 'pbmodel'

function modelsDir(): string {
  const dir = join(app.getPath('userData'), 'models')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

// Must run before app is ready.
export function registerModelScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
  ])
}

// Serve downloaded models to the speech worker.
export function serveModels(): void {
  protocol.handle(SCHEME, (req) => {
    const name = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '')
    const known = Object.values(MODELS).find((m) => m.file === name)
    const path = known ? join(modelsDir(), known.file) : ''
    if (!known || !existsSync(path)) return new Response('not found', { status: 404 })
    return new Response(readFileSync(path), {
      headers: { 'content-type': 'application/gzip', 'access-control-allow-origin': '*' }
    })
  })
}

async function download(lang: string, win: BrowserWindow | null): Promise<string> {
  const m = MODELS[lang]
  if (!m) throw new Error(`No speech model for "${lang}" yet`)
  const target = join(modelsDir(), m.file)
  const url = `${SCHEME}://models/${m.file}`
  if (existsSync(target)) return url

  const res = await net.fetch(m.url)
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`)
  const total = Number(res.headers.get('content-length')) || m.sizeMb * 1024 * 1024
  const tmp = target + '.part'
  const out = createWriteStream(tmp)
  const reader = res.body.getReader()
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    got += value.length
    out.write(Buffer.from(value))
    win?.webContents.send('model-progress', Math.min(99, Math.round((got / total) * 100)))
  }
  await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())))
  renameSync(tmp, target)
  win?.webContents.send('model-progress', 100)
  return url
}

export function registerModelIpc(getWin: () => BrowserWindow | null): void {
  ipcMain.handle('model-ensure', (_e, lang: string) => download(lang, getWin()))
  ipcMain.handle('model-languages', () => Object.keys(MODELS))
}
