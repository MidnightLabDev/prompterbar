// Local speech-to-text for call recaps, using whisper.cpp (MIT) as a separate program.
// Nothing here needs Electron, so it can be tested with plain Node.
//
// The engine (whisper-cli) and the speech models are downloaded once, on demand:
//   engine: GitHub releases of ggml-org/whisper.cpp
//   models: huggingface.co/ggerganov/whisper.cpp (ggml files) and ggml-org/whisper-vad (silence filter)
// Audio never leaves the computer.
import { spawn, execFile } from 'child_process'
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, openSync, readSync, closeSync } from 'fs'
import { join, relative, dirname, isAbsolute } from 'path'
import { cpus } from 'os'
import extract from 'extract-zip'

export type FetchFn = (url: string, init?: any) => Promise<Response>

// ---------- What we download ----------

// Builds published by whisper.cpp. Pinned so everyone gets the same tested engine; if this
// build ever disappears we look up the newest release that has the same kind of file.
export const WHISPER_TAG = 'b5907'

export type Variant = 'cuda' | 'cpu' | 'linux-x64' | 'linux-arm64' | 'mac'

interface EngineAsset {
  asset: string
  match: RegExp // to find the same kind of file in another release
  mb: number
  label: string
}

export const ENGINES: Record<Exclude<Variant, 'mac'>, EngineAsset> = {
  cuda: { asset: 'whisper-bin-win-cuda-12.4.0-x64.zip', match: /^whisper-(bin-win-cuda|cublas)-12[\d.]*-(bin-)?x64\.zip$/, mb: 736, label: 'graphics card (NVIDIA CUDA)' },
  cpu: { asset: 'whisper-bin-x64.zip', match: /^whisper-bin-x64\.zip$/, mb: 9, label: 'processor' },
  'linux-x64': { asset: 'whisper-bin-ubuntu-x64.tar.gz', match: /^whisper-bin-ubuntu-x64\.tar\.gz$/, mb: 10, label: 'processor' },
  'linux-arm64': { asset: 'whisper-bin-ubuntu-arm64.tar.gz', match: /^whisper-bin-ubuntu-arm64\.tar\.gz$/, mb: 5, label: 'processor' }
}

export interface WhisperModel {
  id: string
  file: string
  bytes: number
  label: string
  note: string
}

export const MODELS: WhisperModel[] = [
  { id: 'base', file: 'ggml-base.bin', bytes: 147951465, label: 'Base', note: 'fastest, rough for Arabic' },
  { id: 'small', file: 'ggml-small.bin', bytes: 487601967, label: 'Small', note: 'good balance' },
  { id: 'medium', file: 'ggml-medium.bin', bytes: 1533763059, label: 'Medium', note: 'more accurate, slower' },
  { id: 'large-v3-turbo', file: 'ggml-large-v3-turbo.bin', bytes: 1624555275, label: 'Large v3 Turbo', note: 'best, especially for Arabic; fast with a graphics card' }
]
const MODEL_URL = (file: string) => `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${file}`

// Silero voice-activity model: skips silence, which stops the engine inventing words in quiet parts.
export const VAD = { file: 'ggml-silero-v5.1.2.bin', bytes: 885098, url: 'https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin' }

export function modelById(id: string): WhisperModel {
  return MODELS.find((m) => m.id === id) ?? MODELS[1]
}

export function mb(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`
}

// ---------- Downloads ----------

export type Progress = (pct: number) => void

export async function download(url: string, dest: string, onProgress: Progress, fetchFn: FetchFn, signal?: AbortSignal, expected = 0): Promise<void> {
  mkdirSync(dirname(dest), { recursive: true })
  const res = await fetchFn(url, { signal })
  if (!res.ok || !res.body) throw Object.assign(new Error(`Download failed (${res.status})`), { status: res.status })
  const total = Number(res.headers.get('content-length')) || expected
  const part = dest + '.part'
  const out = createWriteStream(part)
  const reader = (res.body as any).getReader()
  let got = 0
  let last = -1
  try {
    for (;;) {
      if (signal?.aborted) throw new Error('Cancelled')
      const { done, value } = await reader.read()
      if (done) break
      got += value.length
      if (!out.write(Buffer.from(value))) await new Promise<void>((r) => out.once('drain', () => r()))
      const pct = total ? Math.min(99, Math.floor((got / total) * 100)) : 0
      if (pct !== last) onProgress((last = pct))
    }
    await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())))
  } catch (e) {
    out.destroy()
    rmSync(part, { force: true })
    throw e
  }
  if (total && got < total) {
    rmSync(part, { force: true })
    throw new Error('The download was cut off. Check your connection and try again.')
  }
  renameSync(part, dest)
  onProgress(100)
}

export function pinnedEngineUrl(e: EngineAsset): string {
  return `https://github.com/ggml-org/whisper.cpp/releases/download/${WHISPER_TAG}/${e.asset}`
}

// If the pinned build is ever removed, use the newest release that has the same kind of file.
export async function latestEngineUrl(e: EngineAsset, fetchFn: FetchFn): Promise<string | null> {
  const res = await fetchFn('https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=15', { headers: { Accept: 'application/vnd.github+json' } })
  if (!res.ok) return null
  const releases: any[] = await res.json()
  for (const r of releases) {
    const a = (r.assets ?? []).find((x: any) => e.match.test(x.name))
    if (a) return a.browser_download_url
  }
  return null
}

function walk(dir: string, name: string): string | null {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) {
      const hit = walk(p, name)
      if (hit) return hit
    } else if (f === name) return p
  }
  return null
}

export const CLI_NAME = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli'

/** Make sure the engine is on this computer and return the path to whisper-cli. */
export async function ensureEngine(root: string, variant: Exclude<Variant, 'mac'>, onProgress: Progress, fetchFn: FetchFn, signal?: AbortSignal): Promise<string> {
  const dir = join(root, `engine-${variant}`)
  const marker = join(dir, 'ready.json')
  if (existsSync(marker)) {
    const cli = walk(dir, CLI_NAME)
    if (cli) return cli
  }
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const e = ENGINES[variant]
  const archive = join(root, e.asset)
  let url = pinnedEngineUrl(e)
  try {
    await download(url, archive, onProgress, fetchFn, signal, e.mb * 1e6)
  } catch (err: any) {
    if (err?.status !== 404) throw err
    const other = await latestEngineUrl(e, fetchFn)
    if (!other) throw err
    url = other
    await download(url, archive, onProgress, fetchFn, signal)
  }
  if (archive.endsWith('.zip')) await extract(archive, { dir })
  else await run('tar', ['-xzf', archive, '-C', dir])
  rmSync(archive, { force: true })
  const cli = walk(dir, CLI_NAME)
  if (!cli) throw new Error('The speech engine download looks incomplete. Try again.')
  writeFileSync(marker, JSON.stringify({ url, at: new Date().toISOString() }))
  return cli
}

export async function ensureModel(root: string, id: string, onProgress: Progress, fetchFn: FetchFn, signal?: AbortSignal): Promise<string> {
  const m = modelById(id)
  const file = join(root, 'models', m.file)
  if (existsSync(file) && statSync(file).size === m.bytes) return file
  await download(MODEL_URL(m.file), file, onProgress, fetchFn, signal, m.bytes)
  return file
}

export async function ensureVad(root: string, fetchFn: FetchFn, signal?: AbortSignal): Promise<string> {
  const file = join(root, 'models', VAD.file)
  if (existsSync(file) && statSync(file).size > 100000) return file
  await download(VAD.url, file, () => {}, fetchFn, signal, VAD.bytes)
  return file
}

export function modelDownloaded(root: string, id: string): boolean {
  const m = modelById(id)
  const file = join(root, 'models', m.file)
  return existsSync(file) && statSync(file).size === m.bytes
}
export function engineDownloaded(root: string, variant: Variant): boolean {
  return variant === 'mac' || existsSync(join(root, `engine-${variant}`, 'ready.json'))
}

// ---------- Graphics card ----------

function run(cmd: string, args: string[], timeout = 120000): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile(cmd, args, { timeout, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(String(stdout))))
  )
}

/** True when an NVIDIA graphics card and driver are present (Windows). */
export async function hasNvidiaGpu(): Promise<boolean> {
  const tries = ['nvidia-smi']
  if (process.platform === 'win32') tries.push('C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe')
  for (const cmd of tries) {
    try {
      const out = await run(cmd, ['-L'], 8000)
      if (/GPU \d/.test(out)) return true
    } catch {
      /* not there */
    }
  }
  return false
}

// ---------- Audio file ----------

export function wavInfo(file: string): { channels: number; sampleRate: number; seconds: number } {
  const fd = openSync(file, 'r')
  try {
    const h = Buffer.alloc(44)
    readSync(fd, h, 0, 44, 0)
    const channels = h.readUInt16LE(22) || 1
    const sampleRate = h.readUInt32LE(24) || 16000
    const bytes = Math.max(0, statSync(file).size - 44)
    return { channels, sampleRate, seconds: bytes / (channels * 2 * sampleRate) }
  } finally {
    closeSync(fd)
  }
}

// ---------- Transcribe ----------

export interface Segment {
  start: number // seconds
  end: number
  text: string
  speaker?: 'you' | 'them'
}

export interface Transcript {
  language: string
  segments: Segment[]
}

function speakerOf(v: unknown): Segment['speaker'] {
  const s = String(v ?? '').trim()
  return s === '0' ? 'you' : s === '1' ? 'them' : undefined
}

function clean(text: string): string {
  return text
    .replace(/\(speaker [\d?]+\)/g, '')
    .replace(/^\s*-\s+/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function parseJson(text: string): Transcript {
  const j = JSON.parse(text)
  const segments: Segment[] = (j.transcription ?? [])
    .map((t: any) => ({
      start: (t.offsets?.from ?? 0) / 1000,
      end: (t.offsets?.to ?? 0) / 1000,
      text: clean(String(t.text ?? '')),
      speaker: speakerOf(t.speaker)
    }))
    .filter((s: Segment) => s.text && !/^\[(BLANK_AUDIO|MUSIC|NOISE)\]$/i.test(s.text))
  segments.forEach((s) => s.speaker === undefined && delete s.speaker)
  return { language: j.result?.language ?? '', segments }
}

function srtTime(t: string): number {
  const m = t.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/)
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000 : 0
}

// Backup reader, in case the JSON file can't be read.
export function parseSrt(text: string): Segment[] {
  const out: Segment[] = []
  for (const block of text.replace(/\r/g, '').split(/\n\n+/)) {
    const lines = block.split('\n').filter(Boolean)
    const i = lines.findIndex((l) => l.includes('-->'))
    if (i < 0) continue
    const [a, b] = lines[i].split('-->')
    const raw = lines.slice(i + 1).join(' ')
    const sp = raw.match(/\(speaker ([\d?]+)\)/)
    const seg: Segment = { start: srtTime(a), end: srtTime(b), text: clean(raw) }
    const who = speakerOf(sp?.[1])
    if (who) seg.speaker = who
    if (seg.text) out.push(seg)
  }
  return out
}

export interface RunOptions {
  cli: string
  cwd: string // run from here and pass short relative paths (works with any Windows user name)
  model: string
  vad?: string
  wav: string
  outBase: string // without extension
  language: string // 'auto' | 'en' | 'ar' ...
  stereo: boolean // left = you (mic), right = them (call audio)
  noGpu?: boolean
  onProgress?: (pct: number) => void
  onSegment?: (seg: Segment) => void
  signal?: AbortSignal
}

export interface RunResult {
  ok: boolean
  code: number | null
  log: string // last lines of the engine's own messages, for errors
  cancelled?: boolean
}

function rel(cwd: string, p: string): string {
  const r = relative(cwd, p)
  // Use the short path only when it stays inside cwd and is plain ASCII.
  return !r.startsWith('..') && !isAbsolute(r) && /^[\x20-\x7e]+$/.test(r) ? r : p
}

export function whisperArgs(o: RunOptions): string[] {
  const threads = Math.max(1, Math.min(8, cpus().length))
  const args = ['-m', rel(o.cwd, o.model), '-f', rel(o.cwd, o.wav), '-l', o.language || 'auto', '-oj', '-osrt', '-of', rel(o.cwd, o.outBase), '-pp', '-t', String(threads)]
  if (o.vad) args.push('--vad', '-vm', rel(o.cwd, o.vad))
  if (o.stereo) args.push('-di')
  if (o.noGpu) args.push('-ng')
  return args
}

const LINE = /^\[(\d+:\d+:\d+[.,]\d+)\s*-->\s*(\d+:\d+:\d+[.,]\d+)\]\s*(.*)$/

export function runWhisper(o: RunOptions): Promise<RunResult> {
  return new Promise((resolve) => {
    const env = { ...process.env }
    if (process.platform === 'linux') env.LD_LIBRARY_PATH = [dirname(o.cli), env.LD_LIBRARY_PATH].filter(Boolean).join(':')
    const child = spawn(o.cli, whisperArgs(o), { cwd: o.cwd, env, windowsHide: true })
    let log = ''
    let outBuf = ''
    let errBuf = ''
    const keep = (s: string) => (log = (log + s).slice(-4000))
    child.stdout.on('data', (d: Buffer) => {
      outBuf += d.toString('utf8')
      let nl: number
      while ((nl = outBuf.indexOf('\n')) >= 0) {
        const line = outBuf.slice(0, nl).trim()
        outBuf = outBuf.slice(nl + 1)
        const m = line.match(LINE)
        if (m && o.onSegment) {
          const sp = m[3].match(/\(speaker ([\d?]+)\)/)
          const seg: Segment = { start: srtTime(m[1]), end: srtTime(m[2]), text: clean(m[3]) }
          const who = speakerOf(sp?.[1])
          if (who) seg.speaker = who
          if (seg.text) o.onSegment(seg)
        }
      }
    })
    child.stderr.on('data', (d: Buffer) => {
      const s = d.toString('utf8')
      keep(s)
      errBuf += s
      const all = errBuf.match(/progress =\s*(\d+)%/g)
      if (all && o.onProgress) o.onProgress(+all[all.length - 1].replace(/\D/g, ''))
      errBuf = errBuf.slice(-200)
    })
    const onAbort = () => child.kill()
    o.signal?.addEventListener('abort', onAbort)
    child.on('error', (err) => {
      o.signal?.removeEventListener('abort', onAbort)
      resolve({ ok: false, code: null, log: keep(String(err?.message ?? err)) })
    })
    child.on('close', (code) => {
      o.signal?.removeEventListener('abort', onAbort)
      resolve({ ok: code === 0 && !o.signal?.aborted, code, log, cancelled: !!o.signal?.aborted })
    })
  })
}

/** Read what whisper-cli wrote next to outBase. */
export function readResult(outBase: string): Transcript {
  const json = outBase + '.json'
  try {
    if (existsSync(json)) return parseJson(readFileSync(json, 'utf8'))
  } catch {
    /* fall back to the subtitle file */
  }
  const srt = outBase + '.srt'
  if (existsSync(srt)) return { language: '', segments: parseSrt(readFileSync(srt, 'utf8')) }
  throw new Error('The speech engine finished but wrote no transcript.')
}

/** Friendly words for the usual ways the engine fails to start. */
export function explainFailure(r: RunResult): string {
  // 0xC0000135: a DLL is missing, almost always the Microsoft Visual C++ runtime.
  if (r.code === 3221225781 || r.code === -1073741515) return 'Windows is missing the Microsoft Visual C++ Redistributable (x64). Install it from https://aka.ms/vs/17/release/vc_redist.x64.exe and try again.'
  const tail = r.log.trim().split('\n').slice(-3).join(' ').slice(0, 300)
  return `The speech engine stopped (code ${r.code ?? '?'}). ${tail}`
}
