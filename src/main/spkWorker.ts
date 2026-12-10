// Works out a voice fingerprint for each transcript line, in a background thread so the app never freezes.
// Uses the Vosk speaker model (vosk-model-spk-0.4) through the libvosk that ships with the app.
// Everything stays on this computer.
import { parentPort, workerData } from 'worker_threads'
import { closeSync, existsSync, openSync, readSync } from 'fs'
import { join } from 'path'
import koffi from 'koffi'

interface Job {
  libDir: string
  modelPath: string
  spkPath: string
  wav: string
  segments: { start: number; end: number; ch: number }[] // ch: 0 = left / mono, 1 = right, -1 = mix
}
const job = workerData as Job

function loadVosk() {
  if (process.platform === 'win32') {
    for (const dep of ['libwinpthread-1.dll', 'libgcc_s_seh-1.dll', 'libstdc++-6.dll']) {
      const p = join(job.libDir, dep)
      if (existsSync(p)) koffi.load(p)
    }
  }
  const file = process.platform === 'win32' ? 'libvosk.dll' : process.platform === 'darwin' ? 'libvosk.dylib' : 'libvosk.so'
  const lib = koffi.load(join(job.libDir, file))
  return {
    setLogLevel: lib.func('void vosk_set_log_level(int level)'),
    modelNew: lib.func('void* vosk_model_new(const char* path)'),
    modelFree: lib.func('void vosk_model_free(void* model)'),
    spkNew: lib.func('void* vosk_spk_model_new(const char* path)'),
    spkFree: lib.func('void vosk_spk_model_free(void* model)'),
    recNew: lib.func('void* vosk_recognizer_new_spk(void* model, float sample_rate, void* spk_model)'),
    recFree: lib.func('void vosk_recognizer_free(void* rec)'),
    reset: lib.func('void vosk_recognizer_reset(void* rec)'),
    accept: lib.func('int vosk_recognizer_accept_waveform(void* rec, const uint8_t* data, int length)'),
    result: lib.func('const char* vosk_recognizer_result(void* rec)'),
    final: lib.func('const char* vosk_recognizer_final_result(void* rec)')
  }
}

/** Reads the WAV header: channels and where the samples start. */
function wavLayout(fd: number): { channels: number; dataStart: number; bytes: number } {
  const h = Buffer.alloc(4096)
  const n = readSync(fd, h, 0, h.length, 0)
  let p = 12
  let channels = 1
  while (p + 8 <= n) {
    const id = h.toString('ascii', p, p + 4)
    const len = h.readUInt32LE(p + 4)
    if (id === 'fmt ') channels = h.readUInt16LE(p + 10)
    if (id === 'data') return { channels, dataStart: p + 8, bytes: len }
    p += 8 + len + (len & 1)
  }
  return { channels, dataStart: 44, bytes: 0 }
}

try {
  const v = loadVosk()
  v.setLogLevel(-1)
  const model = v.modelNew(job.modelPath)
  const spk = v.spkNew(job.spkPath)
  if (!model || !spk) throw new Error('Could not open the voice models')
  const rec = v.recNew(model, 16000, spk)
  const fd = openSync(job.wav, 'r')
  const { channels, dataStart } = wavLayout(fd)
  const frame = channels * 2
  const out: ({ v: number[]; w: number } | null)[] = []
  const t0 = Date.now()
  job.segments.forEach((seg, i) => {
    // A little padding either side: the engine needs a moment of context.
    const a = Math.max(0, Math.floor((seg.start - 0.15) * 16000))
    const b = Math.max(a, Math.floor((seg.end + 0.15) * 16000))
    if (seg.end - seg.start < 0.5) {
      out.push(null)
      return
    }
    const raw = Buffer.alloc((b - a) * frame)
    const got = readSync(fd, raw, 0, raw.length, dataStart + a * frame)
    const n = Math.floor(got / frame)
    const mono = Buffer.alloc(n * 2)
    for (let k = 0; k < n; k++) {
      let x: number
      if (channels === 1) x = raw.readInt16LE(k * 2)
      else if (seg.ch >= 0) x = raw.readInt16LE(k * frame + Math.min(seg.ch, channels - 1) * 2)
      else x = (raw.readInt16LE(k * frame) + raw.readInt16LE(k * frame + 2)) >> 1
      mono.writeInt16LE(x, k * 2)
    }
    const parts: { v: number[]; w: number }[] = []
    const take = (json: string) => {
      try {
        const j = JSON.parse(json)
        if (Array.isArray(j.spk) && j.spk_frames > 0) parts.push({ v: j.spk, w: j.spk_frames })
      } catch {
        /* no result */
      }
    }
    for (let p = 0; p < mono.length; p += 16000) {
      const chunk = mono.subarray(p, p + 16000)
      if (v.accept(rec, chunk, chunk.length)) take(v.result(rec))
    }
    take(v.final(rec))
    v.reset(rec)
    if (!parts.length) out.push(null)
    else {
      const w = parts.reduce((s, x) => s + x.w, 0)
      const vec = parts[0].v.map((_, d) => parts.reduce((s, x) => s + x.v[d] * x.w, 0) / w)
      out.push({ v: vec.map((x) => Math.round(x * 10000) / 10000), w })
    }
    if (i % 5 === 4 || i === job.segments.length - 1) parentPort!.postMessage({ type: 'progress', done: i + 1, total: job.segments.length, ms: Date.now() - t0 })
  })
  closeSync(fd)
  v.recFree(rec)
  v.spkFree(spk)
  v.modelFree(model)
  parentPort!.postMessage({ type: 'done', vectors: out })
} catch (err: any) {
  parentPort!.postMessage({ type: 'error', message: String(err?.message ?? err) })
}
