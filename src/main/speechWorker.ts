// Runs offline speech recognition (Vosk) in a background thread so the bar never freezes.
import { parentPort, workerData } from 'worker_threads'
import { join } from 'path'
import { existsSync } from 'fs'
import koffi from 'koffi'

const { libDir, modelPath, sampleRate } = workerData as { libDir: string; modelPath: string; sampleRate: number }

function loadVosk() {
  if (process.platform === 'win32') {
    // Load the helper DLLs first so libvosk.dll can find them.
    for (const dep of ['libwinpthread-1.dll', 'libgcc_s_seh-1.dll', 'libstdc++-6.dll']) {
      const p = join(libDir, dep)
      if (existsSync(p)) koffi.load(p)
    }
  }
  const file = process.platform === 'win32' ? 'libvosk.dll' : process.platform === 'darwin' ? 'libvosk.dylib' : 'libvosk.so'
  const lib = koffi.load(join(libDir, file))
  return {
    setLogLevel: lib.func('void vosk_set_log_level(int level)'),
    modelNew: lib.func('void* vosk_model_new(const char* path)'),
    modelFree: lib.func('void vosk_model_free(void* model)'),
    recNew: lib.func('void* vosk_recognizer_new(void* model, float sample_rate)'),
    recFree: lib.func('void vosk_recognizer_free(void* rec)'),
    accept: lib.func('int vosk_recognizer_accept_waveform(void* rec, const uint8_t* data, int length)'),
    result: lib.func('const char* vosk_recognizer_result(void* rec)'),
    partial: lib.func('const char* vosk_recognizer_partial_result(void* rec)'),
    final: lib.func('const char* vosk_recognizer_final_result(void* rec)')
  }
}

try {
  const v = loadVosk()
  v.setLogLevel(-1)
  const model = v.modelNew(modelPath)
  if (!model) throw new Error('Could not open the voice pack')
  const rec = v.recNew(model, sampleRate)

  parentPort!.postMessage({ type: 'ready' })
  parentPort!.on('message', (msg: { type: string; pcm?: ArrayBuffer | Uint8Array }) => {
    if (msg.type === 'audio' && msg.pcm) {
      const p = msg.pcm
      const buf = ArrayBuffer.isView(p) ? Buffer.from(p.buffer, p.byteOffset, p.byteLength) : Buffer.from(p)
      if (v.accept(rec, buf, buf.length)) {
        const text = JSON.parse(v.result(rec)).text as string
        if (text) parentPort!.postMessage({ type: 'final', text })
      } else {
        const text = JSON.parse(v.partial(rec)).partial as string
        if (text) parentPort!.postMessage({ type: 'partial', text })
      }
    } else if (msg.type === 'stop') {
      v.final(rec)
      v.recFree(rec)
      v.modelFree(model)
      process.exit(0)
    }
  })
} catch (err: any) {
  parentPort!.postMessage({ type: 'error', message: String(err?.message ?? err) })
}
