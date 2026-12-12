// Importing a recording you already have (audio or video). The sound is decoded here with the
// browser's own decoders, turned into 16 kHz mono and written to disk by the main process, a piece at a
// time, so a 2-hour file never has to fit in memory. No extra programs are needed.
import { Demuxer, Kind, mp3Sync, mp4Demuxer, oggDemuxer, Reader, Resampler, sniff, toInt16, wavFormat, wavToMono, webmDemuxer } from './importCore'
import type { Recap } from './env'
import { t } from './i18n'

export const IMPORT_TYPES = '.mp3,.m4a,.wav,.ogg,.oga,.opus,.webm,.mp4,.mov,.aac,.flac,.mkv,audio/*,video/*'
// Files we can only decode in one go must stay below this size (decoding needs several times the file's size in memory).
export const WHOLE_FILE_LIMIT = 150 * 1024 * 1024

export type Progress = (pct: number, label: string) => void

class Cancelled extends Error {}

/** Writes 16 kHz mono to the recap being imported, about a second at a time, and counts how much was written. */
class Sink {
  seconds = 0
  private pending: Float32Array[] = []
  private pendingLen = 0
  constructor(readonly id: string) {}
  write(f: Float32Array): void {
    if (!f.length) return
    this.pending.push(f.slice())
    this.pendingLen += f.length
    this.seconds += f.length / 16000
    if (this.pendingLen >= 16000) this.flush()
  }
  flush(): void {
    if (!this.pendingLen) return
    const all = new Float32Array(this.pendingLen)
    let p = 0
    for (const x of this.pending) {
      all.set(x, p)
      p += x.length
    }
    this.pending = []
    this.pendingLen = 0
    window.bar.recaps.importChunk(this.id, toInt16(all).buffer as ArrayBuffer)
  }
}

const mixDown = (planes: Float32Array[]): Float32Array => {
  if (planes.length === 1) return planes[0]
  const out = new Float32Array(planes[0].length)
  for (const p of planes) for (let i = 0; i < out.length; i++) out[i] += p[i] / planes.length
  return out
}

async function decodeWhole(buf: ArrayBuffer): Promise<Float32Array> {
  // An offline context at 16 kHz decodes and resamples in one step.
  const ctx = new OfflineAudioContext(1, 1, 16000)
  const ab = await ctx.decodeAudioData(buf)
  const planes: Float32Array[] = []
  for (let c = 0; c < ab.numberOfChannels; c++) planes.push(ab.getChannelData(c))
  return mixDown(planes)
}

async function viaWav(read: Reader, size: number, sink: Sink, progress: Progress, signal: AbortSignal) {
  const f = await wavFormat(read, size)
  const frame = (f.bits / 8) * f.channels
  const block = Math.max(frame, Math.floor((4 * 1024 * 1024) / frame) * frame)
  const rs = new Resampler(f.rate)
  for (let p = 0; p < f.dataBytes; p += block) {
    if (signal.aborted) throw new Cancelled()
    const b = await read(f.dataStart + p, Math.min(block, f.dataBytes - p))
    sink.write(rs.push(wavToMono(b, f)))
    progress(((p + b.length) / f.dataBytes) * 100, '')
  }
  sink.write(rs.flush())
}

async function viaMp3(read: Reader, size: number, sink: Sink, progress: Progress, signal: AbortSignal) {
  const WINDOW = 6 * 1024 * 1024 // about 6 minutes at 128 kbps
  let start = mp3Sync(await read(0, Math.min(size, 1024 * 1024)))
  if (start < 0) throw new Error('No MP3 audio found in this file.')
  while (start < size) {
    if (signal.aborted) throw new Cancelled()
    let end = Math.min(size, start + WINDOW)
    if (end < size) {
      // End exactly where a frame starts, so no frame is split.
      const look = await read(end, 64 * 1024)
      const s = mp3Sync(look)
      end = s >= 0 ? end + s : size
    }
    const bytes = await read(start, end - start)
    sink.write(await decodeWhole(bytes.slice().buffer))
    progress((end / size) * 100, '')
    start = end
  }
}

async function viaDecoder(d: Demuxer, size: number, sink: Sink, progress: Progress, signal: AbortSignal) {
  const t = d.track
  const config: AudioDecoderConfig = { codec: t.codec, sampleRate: t.rate, numberOfChannels: Math.max(1, t.channels) }
  if (t.description?.length) config.description = t.description
  const support = await AudioDecoder.isConfigSupported(config).catch(() => ({ supported: false }))
  if (!support.supported) throw new Error(`unsupported:${t.codec}`)
  let rs: Resampler | null = null
  let failure: Error | null = null
  let skip = Math.round((t.skip ?? 0) * 16000) // encoder start-up delay, in output samples
  const dec = new AudioDecoder({
    output: (ad) => {
      try {
        if (!rs) rs = new Resampler(ad.sampleRate)
        const planes: Float32Array[] = []
        for (let c = 0; c < ad.numberOfChannels; c++) {
          const p = new Float32Array(ad.numberOfFrames)
          ad.copyTo(p, { planeIndex: c, format: 'f32-planar' })
          planes.push(p)
        }
        let out = rs.push(mixDown(planes))
        if (skip > 0) {
          const n = Math.min(skip, out.length)
          out = out.subarray(n)
          skip -= n
        }
        sink.write(out)
      } catch (e: any) {
        failure = e
      } finally {
        ad.close()
      }
    },
    error: (e) => (failure = e)
  })
  dec.configure(config)
  let last = 0
  try {
    for await (const { packet, at } of d.packets()) {
      if (failure) throw failure
      if (signal.aborted) throw new Cancelled()
      dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round((packet.time * 1e6) / t.timescale), data: packet.data }))
      if (dec.decodeQueueSize > 48) await new Promise<void>((r) => dec.addEventListener('dequeue', () => r(), { once: true }))
      const pct = (at / size) * 100
      if (pct - last >= 0.5) progress((last = pct), '')
    }
    await dec.flush()
    if (failure) throw failure
    if (rs) sink.write((rs as Resampler).flush())
  } finally {
    if (dec.state !== 'closed') dec.close()
  }
}

const TITLE_EXT = /\.(mp3|m4a|wav|ogg|oga|opus|webm|mp4|mov|aac|flac|mkv)$/i

/** Imports one file and returns the new recap. Throws with a plain message if it can't be read. */
export async function importFile(file: File, progress: Progress, signal: AbortSignal): Promise<Recap> {
  const read: Reader = async (offset, length) => new Uint8Array(await file.slice(offset, Math.min(file.size, offset + length)).arrayBuffer())
  const kind: Kind = sniff(await read(0, 64))
  const title = file.name.replace(TITLE_EXT, '') || t('Imported recording')
  const id = await window.bar.recaps.importStart(title, file.lastModified || Date.now(), file.name)
  let sink = new Sink(id)
  const step = (label: string): Progress => (pct) => progress(Math.min(99, pct), t(label, { pct: Math.floor(Math.min(99, pct)) }))
  const reset = async () => {
    await window.bar.recaps.importReset(id)
    sink = new Sink(id)
  }
  const whole = async (why: string) => {
    if (file.size > WHOLE_FILE_LIMIT) throw new Error(`${why} ${t('Files like this can only be imported up to {mb} MB; convert it to MP3 or WAV first (any length works for those).', { mb: Math.round(WHOLE_FILE_LIMIT / 1048576) })}`.trim())
    progress(5, t('Decoding…'))
    sink.write(await decodeWhole(await file.arrayBuffer()))
  }
  const ctl = new AbortController()
  signal.addEventListener('abort', () => ctl.abort(), { once: true })
  try {
    if (kind === 'wav') await viaWav(read, file.size, sink, step('Reading the WAV file… {pct}%'), ctl.signal)
    else if (kind === 'mp3') await viaMp3(read, file.size, sink, step('Decoding the MP3… {pct}%'), ctl.signal)
    else if (kind === 'mp4' || kind === 'webm' || kind === 'ogg') {
      let d: Demuxer | null = null
      try {
        d = kind === 'mp4' ? await mp4Demuxer(read, file.size) : kind === 'webm' ? await webmDemuxer(read, file.size) : await oggDemuxer(read, file.size)
      } catch (e: any) {
        await whole(t(e?.message ?? 'This file could not be read piece by piece.'))
      }
      if (d) {
        try {
          if (typeof AudioDecoder === 'undefined') throw new Error('unsupported:no decoder')
          await viaDecoder(d, file.size, sink, step('Decoding the sound… {pct}%'), ctl.signal)
        } catch (e: any) {
          if (e instanceof Cancelled) throw e
          await reset()
          await whole(String(e?.message).startsWith('unsupported:') ? t("This computer can't decode this file's audio ({codec}) piece by piece.", { codec: d.track.codec }) : t('Decoding stopped part-way ({error}).', { error: e?.message ?? e }))
        }
      }
    } else await whole(kind === 'unknown' ? t('This file type is not recognised.') : '')
    if (sink.seconds < 0.5) throw new Error(t('No sound found in this file.'))
    sink.flush()
    progress(100, t('Saving…'))
    const r = await window.bar.recaps.importFinish(id)
    if (!r) throw new Error(t('The imported recording could not be saved.'))
    return r
  } catch (e: any) {
    await window.bar.recaps.importCancel(id)
    if (e instanceof Cancelled || signal.aborted) throw new Error('Cancelled')
    const msg = e?.message ?? String(e)
    if (/Unable to decode|EncodingError|decode audio data/i.test(msg)) throw new Error(t('"{file}" could not be decoded. It may be damaged, or its sound uses a format this computer can\'t play. Converting it to MP3 usually fixes this.', { file: file.name }))
    throw new Error(msg)
  }
}
