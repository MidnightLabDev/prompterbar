// Call recaps: record a call, transcribe it on this computer, keep it in a local library.
// Everything lives in <userData>/recaps/<id>/ (audio.wav + recap.json). Nothing is uploaded.
import { app, BrowserWindow, dialog, ipcMain, net, shell } from 'electron'
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync, writeSync } from 'fs'
import { finishWav, wavHeader } from './wav'
import type { Speakers } from './speakerCore'
import { join } from 'path'
import {
  CLI_NAME,
  ENGINES,
  MODELS,
  Segment,
  Variant,
  engineDownloaded,
  ensureEngine,
  ensureModel,
  ensureVad,
  explainFailure,
  hasNvidiaGpu,
  mb,
  modelById,
  modelDownloaded,
  readResult,
  runWhisper,
  wavInfo
} from './whisperCore'

export interface Recap {
  id: string
  title: string
  created: number // ms
  duration: number // seconds
  channels: number // 2 = left you, right the call
  status: 'recording' | 'recorded' | 'transcribing' | 'done' | 'error'
  error?: string
  language?: string
  model?: string
  engine?: string
  segments?: Segment[]
  summary?: string
  notes?: string
  people?: string[] // ids of people on this call (see people.ts); older recaps have none
  suggest?: string[] // people on the calendar invite for this call: offered, never linked by themselves
  source?: 'recorded' | 'imported'
  speakers?: Speakers // voices grouped into speakers (see speakers.ts); dropped when transcribed again
}

const root = (): string => app.getPath('userData')
const recapsDir = (): string => {
  const d = join(root(), 'recaps')
  if (!existsSync(d)) mkdirSync(d, { recursive: true })
  return d
}
const whisperDir = (): string => join(root(), 'whisper')
const dirOf = (id: string): string => join(recapsDir(), id.replace(/[^\w-]/g, ''))
const fileOf = (id: string): string => join(dirOf(id), 'recap.json')
export const wavOf = (id: string): string => join(dirOf(id), 'audio.wav')

export function read(id: string): Recap | null {
  try {
    return JSON.parse(readFileSync(fileOf(id), 'utf8'))
  } catch {
    return null
  }
}
export function write(r: Recap): Recap {
  writeFileSync(fileOf(r.id), JSON.stringify(r, null, 1))
  return r
}

function defaultTitle(d = new Date()): string {
  return `Call ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
}

let rec: { id: string; fd: number; channels: number } | null = null

function stopRecording(): Recap | null {
  if (!rec) return null
  const { id, fd, channels } = rec
  rec = null
  closeSync(fd)
  const r = read(id)
  if (!r) return null
  r.duration = finishWav(join(dirOf(id), 'audio.wav'), channels)
  r.status = 'recorded'
  return write(r)
}

// Recordings left as 'recording' (app closed or crashed) are repaired on start.
function repair(): void {
  for (const id of readdirSync(recapsDir())) {
    const r = read(id)
    if (!r) continue
    const wav = join(dirOf(id), 'audio.wav')
    if (r.status === 'recording' && existsSync(wav)) {
      r.duration = finishWav(wav, r.channels)
      r.status = 'recorded'
      write(r)
    } else if (r.status === 'transcribing') {
      r.status = r.segments?.length ? 'done' : 'recorded'
      write(r)
    }
  }
}

// ---------- Speech engine ----------

let gpu: boolean | null = null
const stateFile = (): string => join(whisperDir(), 'state.json')
function engineState(): { gpuFailed?: boolean } {
  try {
    return JSON.parse(readFileSync(stateFile(), 'utf8'))
  } catch {
    return {}
  }
}

function macCli(): string {
  return app.isPackaged ? join(process.resourcesPath, 'whisper', CLI_NAME) : join(app.getAppPath(), 'vendor', 'whisper-mac', CLI_NAME)
}

async function pickVariant(): Promise<Variant | null> {
  if (process.platform === 'darwin') return existsSync(macCli()) ? 'mac' : null
  if (process.platform === 'linux') return process.arch === 'arm64' ? 'linux-arm64' : process.arch === 'x64' ? 'linux-x64' : null
  if (process.platform === 'win32') {
    if (gpu === null) gpu = await hasNvidiaGpu()
    return gpu && !engineState().gpuFailed ? 'cuda' : 'cpu'
  }
  return null
}

// Apple chips run the big model fast (Metal); Intel Macs have no such speed-up, so they start on Small.
const fastVariant = (v: Variant | null): boolean => v === 'cuda' || (v === 'mac' && process.arch === 'arm64')

async function info() {
  const variant = await pickVariant()
  const defaultModel = fastVariant(variant) ? 'large-v3-turbo' : 'small'
  return {
    supported: !!variant,
    platform: process.platform,
    gpu: fastVariant(variant),
    engine: variant
      ? { variant, downloaded: engineDownloaded(whisperDir(), variant), size: variant === 'mac' ? '' : mb(ENGINES[variant].mb * 1e6), label: variant === 'mac' ? (process.arch === 'arm64' ? 'Apple chip' : 'Intel Mac') : ENGINES[variant].label }
      : null,
    defaultModel,
    models: MODELS.map((m) => ({ id: m.id, label: m.label, note: m.note, size: mb(m.bytes), downloaded: modelDownloaded(whisperDir(), m.id) })),
    folder: recapsDir()
  }
}

let job: { id: string; ctl: AbortController } | null = null

const fill = (key: string, vars: Record<string, string | number>) => key.replace(/\{(\w+)\}/g, (_m, k) => String(vars[k] ?? ''))

async function transcribe(id: string, opts: { model?: string; language?: string }, send: (m: any) => void): Promise<Recap> {
  if (job) throw new Error('Another recording is being transcribed. Wait for it to finish.')
  const r = read(id)
  if (!r) throw new Error('Recording not found')
  const wav = join(dirOf(id), 'audio.wav')
  if (!existsSync(wav)) throw new Error('The audio file for this recording is missing.')
  let variant = await pickVariant()
  if (!variant) throw new Error('Transcription on this computer is coming soon.')
  const ctl = new AbortController()
  job = { id, ctl }
  const fetchFn = net.fetch.bind(net) as any
  // key + vars let the window show the message in the app's language; label is the English text.
  const progress = (stage: string, pct: number, key: string, vars: Record<string, string | number> = {}) => send({ id, stage, pct, label: fill(key, vars), key, vars })
  const model = modelById(opts.model || (fastVariant(variant) ? 'large-v3-turbo' : 'small'))
  r.status = 'transcribing'
  delete r.error
  write(r)
  try {
    const getEngine = async (v: Variant) => {
      if (v === 'mac') return macCli()
      const e = ENGINES[v]
      return ensureEngine(whisperDir(), v, (p) => progress('engine', p, 'Downloading the speech engine for your {device} ({size})… {pct}%', { device: e.label, size: mb(e.mb * 1e6), pct: p }), fetchFn, ctl.signal)
    }
    let cli = await getEngine(variant)
    const modelFile = await ensureModel(whisperDir(), model.id, (p) => progress('model', p, 'Downloading the {name} speech model ({size})… {pct}%', { name: model.label, size: mb(model.bytes), pct: p }), fetchFn, ctl.signal)
    let vad: string | undefined
    try {
      vad = await ensureVad(whisperDir(), fetchFn, ctl.signal)
    } catch {
      vad = undefined // optional; transcription works without it
    }
    const { channels, seconds } = wavInfo(wav)
    const outBase = join(dirOf(id), 'whisper')
    const attempt = (c: string) => {
      progress('transcribe', 0, 'Transcribing on this computer… {pct}%', { pct: 0 })
      return runWhisper({
        cli: c,
        cwd: root(),
        model: modelFile,
        vad,
        wav,
        outBase,
        language: opts.language || 'auto',
        stereo: channels === 2,
        signal: ctl.signal,
        onProgress: (p) => progress('transcribe', p, 'Transcribing on this computer… {pct}%', { pct: p }),
        onSegment: (seg) => send({ id, stage: 'segment', segment: seg })
      })
    }
    let result = await attempt(cli)
    if (!result.ok && !result.cancelled && variant === 'cuda') {
      // The graphics card build didn't run (driver too old, not enough memory…). Use the processor build.
      writeFileSync(stateFile(), JSON.stringify({ ...engineState(), gpuFailed: true }))
      progress('fallback', 0, 'The graphics card engine did not start, switching to the processor…')
      variant = 'cpu'
      cli = await getEngine('cpu')
      result = await attempt(cli)
    }
    if (result.cancelled) throw new Error('Cancelled')
    if (!result.ok) throw new Error(explainFailure(result))
    const t = readResult(outBase)
    const done = read(id) ?? r
    done.segments = t.segments
    delete done.speakers // the lines changed, so the speakers must be found again
    done.language = t.language || opts.language || ''
    done.model = model.id
    done.engine = variant
    done.status = 'done'
    if (!done.duration) done.duration = seconds
    for (const ext of ['.json', '.srt']) rmSync(outBase + ext, { force: true })
    return write(done)
  } catch (e: any) {
    const failed = read(id) ?? r
    failed.status = failed.segments?.length ? 'done' : 'recorded'
    if (!ctl.signal.aborted) failed.error = e?.message ?? String(e)
    write(failed)
    throw e
  } finally {
    job = null
  }
}

// ---------- Search ----------

function matches(r: Recap, q: string): boolean {
  if (!q) return true
  const hay = [r.title, r.notes, r.summary, ...(r.segments ?? []).map((s) => s.text)].join('\n').toLowerCase()
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w))
}

function list(q = '') {
  const out: Omit<Recap, 'segments'>[] = []
  for (const id of readdirSync(recapsDir())) {
    const r = read(id)
    if (!r || !matches(r, q)) continue
    const { segments, ...rest } = r
    out.push({ ...rest, summary: r.summary ? r.summary.slice(0, 200) : undefined })
  }
  return out.sort((a, b) => b.created - a.created)
}

/** Every recap, with its full text, for people matching and timelines. */
export function allRecaps(): Recap[] {
  const out: Recap[] = []
  for (const id of readdirSync(recapsDir())) {
    const r = read(id)
    if (r) out.push(r)
  }
  return out
}

// ---------- Saving and PDF ----------

function safeName(name: string): string {
  return (name || 'Recap').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Recap'
}

export async function saveAs(win: BrowserWindow | null, name: string, ext: string, data: string | Buffer): Promise<string | null> {
  const opts = { defaultPath: join(app.getPath('documents'), `${safeName(name)}.${ext}`), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] }
  const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  if (res.canceled || !res.filePath) return null
  writeFileSync(res.filePath, data)
  return res.filePath
}

async function toPdf(html: string, id: string): Promise<Buffer> {
  const tmp = join(dirOf(id), 'print.html')
  writeFileSync(tmp, html)
  const w = new BrowserWindow({ show: false, webPreferences: { javascript: false } })
  try {
    await w.loadFile(tmp)
    return await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'default' } })
  } finally {
    w.destroy()
    rmSync(tmp, { force: true })
  }
}

// ---------- IPC ----------

export function registerRecapIpc(getWin: () => BrowserWindow | null): void {
  try {
    repair()
  } catch {
    /* nothing to repair */
  }
  const send = (m: any) => getWin()?.webContents.send('recap-progress', m)

  ipcMain.handle('recaps-list', (_e, q: string) => list(q))
  ipcMain.handle('recap-get', (_e, id: string) => read(id))
  ipcMain.handle('recap-update', (_e, id: string, patch: Partial<Pick<Recap, 'title' | 'notes' | 'summary'>>) => {
    const r = read(id)
    if (!r) return null
    for (const k of ['title', 'notes', 'summary'] as const) if (patch[k] !== undefined) r[k] = patch[k]
    return write(r)
  })
  ipcMain.handle('recap-delete', (_e, id: string) => {
    if (rec?.id === id) stopRecording()
    job?.id === id && job.ctl.abort()
    rmSync(dirOf(id), { recursive: true, force: true })
    return true
  })

  ipcMain.handle('rec-start', (_e, channels: number, meta?: { title?: string; suggest?: string[] }) => {
    stopRecording()
    const created = Date.now()
    const id = new Date(created).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15) + '-' + Math.random().toString(36).slice(2, 6)
    mkdirSync(dirOf(id), { recursive: true })
    const ch = channels === 2 ? 2 : 1
    const fd = openSync(join(dirOf(id), 'audio.wav'), 'w')
    writeSync(fd, wavHeader(0, ch))
    rec = { id, fd, channels: ch }
    const title = meta?.title?.trim() ? meta.title.trim().slice(0, 200) : defaultTitle(new Date(created))
    const suggest = Array.isArray(meta?.suggest) ? meta!.suggest.filter((x) => typeof x === 'string').slice(0, 20) : undefined
    write({ id, title, created, duration: 0, channels: ch, status: 'recording', ...(suggest?.length ? { suggest } : {}) })
    return id
  })
  ipcMain.on('rec-chunk', (_e, pcm: ArrayBuffer | Uint8Array) => {
    if (!rec) return
    const buf = ArrayBuffer.isView(pcm) ? Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength) : Buffer.from(pcm)
    writeSync(rec.fd, buf)
  })
  ipcMain.handle('rec-stop', () => stopRecording())

  // Importing a recording you already have: the app decodes it and sends 16 kHz mono here in pieces.
  const imports = new Map<string, number>() // id -> open file
  ipcMain.handle('import-start', (_e, title: string, created: number, fileName: string) => {
    const id = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15) + '-' + Math.random().toString(36).slice(2, 6)
    mkdirSync(dirOf(id), { recursive: true })
    const fd = openSync(join(dirOf(id), 'audio.wav'), 'w')
    writeSync(fd, wavHeader(0, 1))
    imports.set(id, fd)
    const when = Number.isFinite(created) && created > 0 ? created : Date.now()
    write({ id, title: String(title || 'Imported recording').slice(0, 200), created: when, duration: 0, channels: 1, status: 'recording', source: 'imported', notes: fileName ? `Imported from ${String(fileName).slice(0, 200)}` : undefined })
    return id
  })
  ipcMain.on('import-chunk', (_e, id: string, pcm: ArrayBuffer | Uint8Array) => {
    const fd = imports.get(id)
    if (fd === undefined) return
    const buf = ArrayBuffer.isView(pcm) ? Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength) : Buffer.from(pcm)
    writeSync(fd, buf)
  })
  ipcMain.handle('import-reset', (_e, id: string) => {
    const fd = imports.get(id)
    if (fd === undefined) return false
    closeSync(fd)
    const nfd = openSync(join(dirOf(id), 'audio.wav'), 'w')
    writeSync(nfd, wavHeader(0, 1))
    imports.set(id, nfd)
    return true
  })
  ipcMain.handle('import-finish', (_e, id: string) => {
    const fd = imports.get(id)
    if (fd === undefined) return null
    imports.delete(id)
    closeSync(fd)
    const r = read(id)
    if (!r) return null
    r.duration = finishWav(join(dirOf(id), 'audio.wav'), 1)
    r.status = 'recorded'
    return write(r)
  })
  ipcMain.handle('import-cancel', (_e, id: string) => {
    const fd = imports.get(id)
    if (fd !== undefined) closeSync(fd)
    imports.delete(id)
    rmSync(dirOf(id), { recursive: true, force: true })
    return true
  })
  app.on('before-quit', () => stopRecording())

  ipcMain.handle('whisper-info', () => info())
  ipcMain.handle('recap-transcribe', async (_e, id: string, opts: { model?: string; language?: string }) => {
    try {
      return { recap: await transcribe(id, opts ?? {}, send) }
    } catch (e: any) {
      return { error: e?.message === 'Cancelled' ? '' : e?.message ?? String(e), recap: read(id) }
    }
  })
  ipcMain.on('recap-cancel', () => job?.ctl.abort())

  ipcMain.handle('recap-save-file', (_e, name: string, ext: 'md' | 'txt', text: string) => saveAs(getWin(), name, ext, text))
  ipcMain.handle('recap-pdf', async (_e, id: string, name: string, html: string) => saveAs(getWin(), name, 'pdf', await toPdf(html, id)))
  ipcMain.on('recap-reveal', (_e, id?: string) => {
    if (id && existsSync(join(dirOf(id), 'audio.wav'))) shell.showItemInFolder(join(dirOf(id), 'audio.wav'))
    else shell.openPath(recapsDir())
  })
  ipcMain.on('recap-play', (_e, id: string) => {
    const wav = join(dirOf(id), 'audio.wav')
    if (existsSync(wav)) shell.openPath(wav)
  })
}

