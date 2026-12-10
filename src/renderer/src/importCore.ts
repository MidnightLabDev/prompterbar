// Reading audio and video files for import, piece by piece, so long recordings never have to fit in memory.
// Pure TypeScript with no browser APIs, so it can be tested on its own:
// - what kind of file it is, from its first bytes
// - WAV: the samples themselves
// - MP4 / M4A / MOV: where each audio packet is (the "moov" sample tables), and its codec settings
// - WebM / MKV: audio packets from the clusters (Opus or Vorbis)
// - Ogg: audio packets from the pages (Opus or Vorbis)
// - a resampler that turns any sample rate into 16 kHz
// The packets are decoded by the browser's own decoders (WebCodecs) in importer.ts.

export type Kind = 'wav' | 'mp3' | 'mp4' | 'webm' | 'ogg' | 'flac' | 'aac' | 'unknown'

/** Reads a byte range of the file. Returns fewer bytes at the end of the file. */
export type Reader = (offset: number, length: number) => Promise<Uint8Array>

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))

export function sniff(head: Uint8Array): Kind {
  if (head.length < 12) return 'unknown'
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WAVE') return 'wav'
  if (ascii(head, 4, 4) === 'ftyp') return 'mp4'
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'webm'
  if (ascii(head, 0, 4) === 'OggS') return 'ogg'
  if (ascii(head, 0, 4) === 'fLaC') return 'flac'
  if (ascii(head, 0, 3) === 'ID3') return 'mp3'
  if (head[0] === 0xff && (head[1] & 0xf6) === 0xf0) return 'aac' // ADTS
  if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return 'mp3'
  // Some MP4 files start with other boxes ("wide", "free", "mdat")
  if (['wide', 'free', 'mdat', 'moov', 'skip'].includes(ascii(head, 4, 4))) return 'mp4'
  return 'unknown'
}

// ---------- WAV ----------

export interface WavFormat {
  channels: number
  rate: number
  bits: number
  float: boolean
  dataStart: number
  dataBytes: number
}

export async function wavFormat(read: Reader, size: number): Promise<WavFormat> {
  let pos = 12
  let fmt: Omit<WavFormat, 'dataStart' | 'dataBytes'> | null = null
  while (pos + 8 <= size) {
    const h = await read(pos, 8)
    const id = ascii(h, 0, 4)
    const len = new DataView(h.buffer, h.byteOffset).getUint32(4, true)
    if (id === 'fmt ') {
      const b = await read(pos + 8, Math.min(len, 40))
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
      let tag = v.getUint16(0, true)
      if (tag === 0xfffe && b.length >= 26) tag = v.getUint16(24, true) // WAVE_FORMAT_EXTENSIBLE
      fmt = { channels: v.getUint16(2, true), rate: v.getUint32(4, true), bits: v.getUint16(14, true), float: tag === 3 }
      if (tag !== 1 && tag !== 3) throw new Error('This WAV file is compressed in a way that can\'t be read. Save it as normal (PCM) WAV or MP3.')
    } else if (id === 'data') {
      if (!fmt) break
      // Recordings cut off early often have a wrong or zero size: use the rest of the file.
      const rest = size - (pos + 8)
      return { ...fmt, dataStart: pos + 8, dataBytes: len === 0 || len > rest ? rest : len }
    }
    pos += 8 + len + (len & 1)
  }
  throw new Error('This WAV file has no audio in it.')
}

/** Mono samples from raw WAV bytes (whole frames only). */
export function wavToMono(b: Uint8Array, f: Pick<WavFormat, 'channels' | 'bits' | 'float'>): Float32Array {
  const bytes = f.bits / 8
  const frame = bytes * f.channels
  const n = Math.floor(b.length / frame)
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let sum = 0
    for (let c = 0; c < f.channels; c++) {
      const at = i * frame + c * bytes
      let x: number
      if (f.float) x = bytes === 8 ? v.getFloat64(at, true) : v.getFloat32(at, true)
      else if (bytes === 2) x = v.getInt16(at, true) / 32768
      else if (bytes === 1) x = (v.getUint8(at) - 128) / 128
      else if (bytes === 3) x = ((v.getUint8(at) | (v.getUint8(at + 1) << 8) | (v.getInt8(at + 2) << 16)) / 8388608)
      else x = v.getInt32(at, true) / 2147483648
      sum += x
    }
    out[i] = sum / f.channels
  }
  return out
}

// ---------- Resampling to 16 kHz ----------

/**
 * Turns mono audio at any rate into 16 kHz, a chunk at a time, with a windowed-sinc low-pass filter
 * so higher rates don't fold noise into speech. Keeps a little history between chunks so joins are seamless.
 */
export class Resampler {
  private step: number
  private cutoff: number
  private half: number // filter half-width, in input samples
  private buf = new Float32Array(0)
  private pos = 0 // position of the next output sample, in input samples from buf[0]
  private table: Float32Array
  private static RES = 512

  constructor(readonly from: number, readonly to = 16000) {
    this.step = from / to
    this.cutoff = Math.min(1, to / from) * 0.92
    this.half = Math.ceil(8 / this.cutoff)
    // Precomputed kernel: sinc × Blackman window, sampled finely.
    const n = this.half * Resampler.RES + 1
    this.table = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const x = i / Resampler.RES
      const s = x === 0 ? 1 : Math.sin(Math.PI * x * this.cutoff) / (Math.PI * x * this.cutoff)
      const w = 0.42 + 0.5 * Math.cos((Math.PI * x) / this.half) + 0.08 * Math.cos((2 * Math.PI * x) / this.half)
      this.table[i] = s * w * this.cutoff
    }
    this.pos = this.half
    this.buf = new Float32Array(this.half) // silence before the start
  }

  push(input: Float32Array): Float32Array {
    if (this.from === this.to) return input.slice()
    const buf = new Float32Array(this.buf.length + input.length)
    buf.set(this.buf)
    buf.set(input, this.buf.length)
    const out: number[] = []
    const R = Resampler.RES
    const t = this.table
    const H = this.half
    let p = this.pos
    while (p + H < buf.length) {
      const c = Math.floor(p)
      let acc = 0
      for (let k = c - H + 1; k <= c + H; k++) {
        const d = Math.abs(p - k)
        if (d >= H) continue
        acc += buf[k] * t[Math.round(d * R)]
      }
      out.push(acc)
      p += this.step
    }
    // Keep what the next outputs still need.
    const keepFrom = Math.max(0, Math.floor(p) - H)
    this.buf = buf.slice(keepFrom)
    this.pos = p - keepFrom
    return Float32Array.from(out)
  }

  /** Whatever is left, padded with silence. */
  flush(): Float32Array {
    return this.push(new Float32Array(this.half * 2))
  }
}

export function toInt16(f: Float32Array): Int16Array {
  const out = new Int16Array(f.length)
  for (let i = 0; i < f.length; i++) {
    const x = Math.max(-1, Math.min(1, f[i]))
    out[i] = x < 0 ? x * 0x8000 : x * 0x7fff
  }
  return out
}

// ---------- Packets from containers ----------

export interface AudioTrack {
  codec: string // WebCodecs codec string: mp4a.40.2, mp3, opus, vorbis, flac
  rate: number
  channels: number
  description?: Uint8Array
  timescale: number // packet times are in 1/timescale seconds
  skip?: number // seconds of encoder start-up delay to drop from the beginning
}
export interface Packet {
  data: Uint8Array
  time: number // in track timescale units
}
export interface Demuxer {
  track: AudioTrack
  /** Packets in order; the number is how far through the file we are (bytes). */
  packets(): AsyncGenerator<{ packet: Packet; at: number }>
}

// ----- MP4 / M4A / MOV -----

interface Box {
  type: string
  start: number // payload start (absolute)
  end: number
}

function boxes(b: Uint8Array, from: number, to: number, base = 0): Box[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const out: Box[] = []
  let p = from
  while (p + 8 <= to) {
    let size = v.getUint32(p)
    const type = ascii(b, p + 4, 4)
    let head = 8
    if (size === 1) {
      size = Number(v.getBigUint64(p + 8))
      head = 16
    } else if (size === 0) size = to - p
    if (size < head) break
    out.push({ type, start: base + p + head, end: base + Math.min(to, p + size) })
    p += size
  }
  return out
}

function esdsConfig(b: Uint8Array): { objectType: number; asc?: Uint8Array } {
  // ES_Descriptor (3) > DecoderConfigDescriptor (4) > DecoderSpecificInfo (5)
  let p = 4 // version + flags
  const len = () => {
    let n = 0
    for (let i = 0; i < 4; i++) {
      const c = b[p++]
      n = (n << 7) | (c & 0x7f)
      if (!(c & 0x80)) break
    }
    return n
  }
  let objectType = 0
  let asc: Uint8Array | undefined
  while (p < b.length) {
    const tag = b[p++]
    const n = len()
    if (tag === 3) {
      const flags = b[p + 2]
      p += 3
      if (flags & 0x80) p += 2
      if (flags & 0x40) p += 1 + b[p]
      if (flags & 0x20) p += 2
    } else if (tag === 4) {
      objectType = b[p]
      p += 13
    } else if (tag === 5) {
      asc = b.slice(p, p + n)
      p += n
    } else p += n
  }
  return { objectType, asc }
}

export async function mp4Demuxer(read: Reader, size: number): Promise<Demuxer> {
  // Find "moov" among the top-level boxes (it can be at the start or the end).
  let pos = 0
  let moov: Uint8Array | null = null
  let moovStart = 0
  while (pos + 8 <= size) {
    const h = await read(pos, 16)
    const v = new DataView(h.buffer, h.byteOffset, h.byteLength)
    let len = v.getUint32(0)
    const type = ascii(h, 4, 4)
    let head = 8
    if (len === 1) {
      len = Number(v.getBigUint64(8))
      head = 16
    } else if (len === 0) len = size - pos
    if (len < 8) break
    if (type === 'moov') {
      if (len > 200 * 1024 * 1024) throw new Error('This file is too unusual to read.')
      moov = await read(pos + head, len - head)
      moovStart = pos + head
      break
    }
    pos += len
  }
  if (!moov) throw new Error('This video or audio file is incomplete (no index found). If it was still being recorded, finish or re-save it.')
  const m = moov
  const kids = (bx: Box) => boxes(m, bx.start - moovStart, bx.end - moovStart, moovStart)
  const find = (list: Box[], type: string) => list.find((x) => x.type === type)
  const bytes = (bx: Box) => m.subarray(bx.start - moovStart, bx.end - moovStart)
  for (const trak of boxes(m, 0, m.length, moovStart).filter((x) => x.type === 'trak')) {
    const tk = kids(trak)
    const mdia = find(tk, 'mdia')
    if (!mdia) continue
    const mk = kids(mdia)
    const hdlr = find(mk, 'hdlr')
    if (!hdlr || ascii(bytes(hdlr), 8, 4) !== 'soun') continue
    const mdhd = bytes(find(mk, 'mdhd')!)
    const mv = new DataView(mdhd.buffer, mdhd.byteOffset, mdhd.byteLength)
    const timescale = mdhd[0] === 1 ? mv.getUint32(20) : mv.getUint32(12)
    const stbl = find(kids(find(mk, 'minf')!), 'stbl')
    if (!stbl) continue
    const sk = kids(stbl)
    const stsd = bytes(find(sk, 'stsd')!)
    const sv = new DataView(stsd.buffer, stsd.byteOffset, stsd.byteLength)
    const fmt = ascii(stsd, 12, 4)
    const channels = sv.getUint16(8 + 8 + 16)
    let rate = sv.getUint32(8 + 8 + 24) >>> 16
    const entryEnd = 8 + sv.getUint32(8)
    const qtVersion = sv.getUint16(8 + 8 + 8)
    const childStart = 8 + 8 + 28 + (qtVersion === 1 ? 16 : qtVersion === 2 ? 36 : 0)
    const children = boxes(stsd, childStart, entryEnd)
    let codec = ''
    let description: Uint8Array | undefined
    if (fmt === 'mp4a') {
      // The codec settings can sit directly in the entry or inside a QuickTime "wave" box.
      let esds = children.find((x) => x.type === 'esds')
      let src = stsd
      const wave = children.find((x) => x.type === 'wave')
      if (!esds && wave) {
        const w = stsd.subarray(wave.start, wave.end)
        const inner = boxes(w, 0, w.length).find((x) => x.type === 'esds')
        if (inner) {
          src = w
          esds = inner
        }
      }
      if (!esds) throw new Error('This file\'s audio settings could not be read.')
      const cfg = esdsConfig(src.subarray(esds.start, esds.end))
      if (cfg.objectType === 0x6b || cfg.objectType === 0x69) codec = 'mp3'
      else if (cfg.objectType === 0x40 || cfg.objectType === 0x66 || cfg.objectType === 0x67) {
        const aot = cfg.asc?.length ? cfg.asc[0] >> 3 : 2
        codec = `mp4a.40.${aot === 31 ? 2 : aot}`
        description = cfg.asc
        // The real rate is in the codec settings (the entry says 0 or 65535 for high rates).
        if (cfg.asc && cfg.asc.length >= 2) {
          const idx = ((cfg.asc[0] & 7) << 1) | (cfg.asc[1] >> 7)
          const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]
          if (rates[idx]) rate = rates[idx]
        }
      } else throw new Error('This file uses an audio format PrompterBar can\'t read yet.')
    } else if (fmt === 'Opus') {
      codec = 'opus'
      rate = 48000
    } else if (fmt === 'fLaC') {
      codec = 'flac'
    } else if (fmt === '.mp3' || fmt === 'mp3 ') codec = 'mp3'
    else throw new Error(`This file's audio (${fmt.trim()}) can't be read yet. Convert it to MP3 or M4A first.`)

    // Sample tables: sizes, which chunk each sample is in, and where each chunk starts.
    const stszB = bytes(find(sk, 'stsz') ?? find(sk, 'stz2')!)
    const zv = new DataView(stszB.buffer, stszB.byteOffset, stszB.byteLength)
    const fixed = zv.getUint32(4)
    const count = zv.getUint32(8)
    const sizes = new Uint32Array(count)
    for (let i = 0; i < count; i++) sizes[i] = fixed || zv.getUint32(12 + i * 4)
    const stscB = bytes(find(sk, 'stsc')!)
    const cv = new DataView(stscB.buffer, stscB.byteOffset, stscB.byteLength)
    const stsc: { first: number; per: number }[] = []
    for (let i = 0, n = cv.getUint32(4); i < n; i++) stsc.push({ first: cv.getUint32(8 + i * 12), per: cv.getUint32(12 + i * 12) })
    const co = find(sk, 'stco') ?? find(sk, 'co64')!
    const coB = bytes(co)
    const ov = new DataView(coB.buffer, coB.byteOffset, coB.byteLength)
    const nChunks = ov.getUint32(4)
    const chunkOff = new Float64Array(nChunks)
    for (let i = 0; i < nChunks; i++) chunkOff[i] = co.type === 'co64' ? Number(ov.getBigUint64(8 + i * 8)) : ov.getUint32(8 + i * 4)
    const sttsB = bytes(find(sk, 'stts')!)
    const tv = new DataView(sttsB.buffer, sttsB.byteOffset, sttsB.byteLength)
    const stts: { n: number; d: number }[] = []
    for (let i = 0, n = tv.getUint32(4); i < n; i++) stts.push({ n: tv.getUint32(8 + i * 8), d: tv.getUint32(12 + i * 8) })

    // The edit list says how much of the start is encoder delay (AAC adds about 1024-2112 samples).
    let skip = 0
    const edts = find(tk, 'edts')
    const elst = edts && find(kids(edts), 'elst')
    if (elst) {
      const e = bytes(elst)
      const ev = new DataView(e.buffer, e.byteOffset, e.byteLength)
      if (ev.getUint32(4) >= 1) {
        const mt = e[0] === 1 ? Number(ev.getBigInt64(16)) : ev.getInt32(12)
        if (mt > 0 && mt < timescale * 2) skip = mt / timescale
      }
    }
    const track: AudioTrack = { codec, rate, channels, description, timescale, skip }
    return {
      track,
      async *packets() {
        let sample = 0
        let t = 0
        let ti = 0
        let tLeft = stts[0]?.n ?? 0
        for (let c = 0; c < nChunks && sample < count; c++) {
          let e = stsc.length - 1
          while (e > 0 && stsc[e].first > c + 1) e--
          const per = stsc[e]?.per ?? 1
          // Read a whole chunk at once (they hold consecutive samples).
          let total = 0
          for (let k = 0; k < per && sample + k < count; k++) total += sizes[sample + k]
          const chunk = await read(chunkOff[c], total)
          let p = 0
          for (let k = 0; k < per && sample < count; k++, sample++) {
            const data = chunk.subarray(p, p + sizes[sample])
            p += sizes[sample]
            yield { packet: { data, time: t }, at: chunkOff[c] + p }
            t += stts[ti]?.d ?? 1024
            if (--tLeft <= 0 && ti < stts.length - 1) tLeft = stts[++ti].n
          }
        }
      }
    }
  }
  throw new Error('This file has no sound track.')
}

// ----- WebM / Matroska -----

const MASTER = new Set([0x18538067, 0x1654ae6b, 0xae, 0xe1, 0x1f43b675, 0xa0]) // Segment, Tracks, TrackEntry, Audio, Cluster, BlockGroup

function vint(b: Uint8Array, p: number, keepMarker: boolean): { value: number; len: number; unknown: boolean } | null {
  const first = b[p]
  if (first === undefined || first === 0) return null
  let len = 1
  while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++
  if (p + len > b.length) return null
  let value = keepMarker ? first : first & (0xff >> len)
  let allOnes = value === (0xff >> len)
  for (let i = 1; i < len; i++) {
    value = value * 256 + b[p + i]
    if (b[p + i] !== 0xff) allOnes = false
  }
  return { value, len, unknown: !keepMarker && allOnes }
}

export async function webmDemuxer(read: Reader, size: number): Promise<Demuxer> {
  const CHUNK = 1 << 20
  let bufStart = 0
  let buf = new Uint8Array(0)
  const ensure = async (p: number, n: number) => {
    if (p >= bufStart && p + n <= bufStart + buf.length) return true
    if (p >= size) return false
    const keep = p >= bufStart && p < bufStart + buf.length ? buf.subarray(p - bufStart) : new Uint8Array(0)
    const from = p + keep.length
    const more = from < size ? await read(from, Math.max(CHUNK, n - keep.length)) : new Uint8Array(0)
    const next = new Uint8Array(keep.length + more.length)
    next.set(keep)
    next.set(more, keep.length)
    buf = next
    bufStart = p
    return p + n <= bufStart + buf.length
  }
  type El = { id: number; size: number; unknown: boolean; data: number }
  const header = async (p: number): Promise<El | null> => {
    if (!(await ensure(p, 12)) && !(await ensure(p, 2))) return null
    const id = vint(buf, p - bufStart, true)
    if (!id) return null
    const sz = vint(buf, p - bufStart + id.len, false)
    if (!sz) return null
    return { id: id.value, size: sz.value, unknown: sz.unknown, data: p + id.len + sz.len }
  }
  const payload = async (el: El) => {
    await ensure(el.data, el.size)
    return buf.slice(el.data - bufStart, el.data - bufStart + el.size)
  }
  const uint = (b: Uint8Array) => b.reduce((a, x) => a * 256 + x, 0)
  const float = (b: Uint8Array) => (b.length === 4 ? new DataView(b.buffer, b.byteOffset).getFloat32(0) : new DataView(b.buffer, b.byteOffset).getFloat64(0))

  // Walk until the first Cluster, reading the tracks on the way.
  type T = { num: number; type: number; codec: string; priv?: Uint8Array; rate: number; channels: number }
  const tracks: T[] = []
  let cur: T | null = null
  let scale = 1000000 // TimecodeScale, ns
  let p = 0
  let firstCluster = -1
  for (let guard = 0; guard < 100000; guard++) {
    const el = await header(p)
    if (!el) break
    if (el.id === 0x1f43b675) {
      firstCluster = p
      break
    }
    if (el.id === 0xae) {
      cur = { num: 0, type: 0, codec: '', rate: 48000, channels: 1 }
      tracks.push(cur)
    }
    if (MASTER.has(el.id)) {
      p = el.data
      continue
    }
    if (el.unknown) break
    if (el.id === 0x2ad7b1) scale = uint(await payload(el))
    else if (cur) {
      if (el.id === 0xd7) cur.num = uint(await payload(el))
      else if (el.id === 0x83) cur.type = uint(await payload(el))
      else if (el.id === 0x86) cur.codec = new TextDecoder().decode(await payload(el)).replace(/\0+$/, '')
      else if (el.id === 0x63a2) cur.priv = await payload(el)
      else if (el.id === 0xb5) cur.rate = float(await payload(el))
      else if (el.id === 0x9f) cur.channels = uint(await payload(el))
    }
    p = el.data + el.size
  }
  const audio = tracks.find((t) => t.type === 2 || /^A_/.test(t.codec))
  if (!audio) throw new Error('This file has no sound track.')
  const codec = audio.codec === 'A_OPUS' ? 'opus' : audio.codec === 'A_VORBIS' ? 'vorbis' : audio.codec === 'A_AAC' || audio.codec.startsWith('A_AAC') ? 'mp4a.40.2' : audio.codec === 'A_MPEG/L3' ? 'mp3' : audio.codec === 'A_FLAC' ? 'flac' : ''
  if (!codec) throw new Error(`This file's audio (${audio.codec}) can't be read yet. Convert it to MP3 first.`)
  if (firstCluster < 0) throw new Error('This file has no audio in it.')
  const track: AudioTrack = { codec, rate: Math.round(audio.rate), channels: audio.channels, description: audio.priv, timescale: 1e9 / scale }
  return {
    track,
    async *packets() {
      let q = firstCluster
      let clusterTime = 0
      for (;;) {
        const el = await header(q)
        if (!el) return
        if (MASTER.has(el.id)) {
          q = el.data
          continue
        }
        if (el.unknown) return
        if (el.id === 0xe7) clusterTime = uint(await payload(el))
        else if (el.id === 0xa3 || el.id === 0xa1) {
          const b = await payload(el)
          const tn = vint(b, 0, false)
          if (tn && tn.value === audio.num) {
            const rel = new DataView(b.buffer, b.byteOffset).getInt16(tn.len)
            const flags = b[tn.len + 2]
            const lacing = (flags >> 1) & 3
            const body = b.subarray(tn.len + 3)
            const time = clusterTime + rel
            if (lacing === 0) yield { packet: { data: body, time }, at: el.data + el.size }
            else if (lacing === 2) {
              const n = body[0] + 1
              const each = (body.length - 1) / n
              for (let i = 0; i < n; i++) yield { packet: { data: body.subarray(1 + i * each, 1 + (i + 1) * each), time }, at: el.data + el.size }
            } else if (lacing === 1) {
              const n = body[0] + 1
              let i = 1
              const sizes: number[] = []
              for (let k = 0; k < n - 1; k++) {
                let s = 0
                while (body[i] === 255) s += body[i++]
                s += body[i++]
                sizes.push(s)
              }
              let at = i
              for (const s of sizes) {
                yield { packet: { data: body.subarray(at, at + s), time }, at: el.data + el.size }
                at += s
              }
              yield { packet: { data: body.subarray(at), time }, at: el.data + el.size }
            } else {
              // EBML lacing
              const n = body[0] + 1
              let i = 1
              const first = vint(body, i, false)!
              i += first.len
              const sizes = [first.value]
              for (let k = 1; k < n - 1; k++) {
                const d = vint(body, i, false)!
                i += d.len
                const bias = Math.pow(2, 7 * d.len - 1) - 1
                sizes.push(sizes[k - 1] + (d.value - bias))
              }
              let at = i
              for (const s of sizes) {
                yield { packet: { data: body.subarray(at, at + s), time }, at: el.data + el.size }
                at += s
              }
              yield { packet: { data: body.subarray(at), time }, at: el.data + el.size }
            }
          }
        }
        q = el.data + el.size
      }
    }
  }
}

// ----- Ogg -----

/** Vorbis wants its three header packets joined the way WebM stores them (Xiph lacing). */
export function xiphHeaders(h: Uint8Array[]): Uint8Array {
  const lace = (n: number) => [...Array(Math.floor(n / 255)).fill(255), n % 255]
  const head = [2, ...lace(h[0].length), ...lace(h[1].length)]
  const out = new Uint8Array(head.length + h[0].length + h[1].length + h[2].length)
  out.set(head)
  let p = head.length
  for (const x of h) {
    out.set(x, p)
    p += x.length
  }
  return out
}

export async function oggDemuxer(read: Reader, size: number): Promise<Demuxer> {
  async function* rawPackets(): AsyncGenerator<{ data: Uint8Array; granule: number; at: number }> {
    let p = 0
    let pending: Uint8Array[] = []
    let serial = -1
    while (p + 27 <= size) {
      const h = await read(p, 27)
      if (ascii(h, 0, 4) !== 'OggS') {
        p++ // lost sync: search forward
        continue
      }
      const v = new DataView(h.buffer, h.byteOffset, h.byteLength)
      const granule = Number(v.getBigInt64(6, true))
      const ser = v.getUint32(14, true)
      const nseg = h[26]
      const table = await read(p + 27, nseg)
      const bodyLen = table.reduce((a, x) => a + x, 0)
      const body = await read(p + 27 + nseg, bodyLen)
      if (serial < 0) serial = ser
      const next = p + 27 + nseg + bodyLen
      if (ser === serial) {
        let at = 0
        let start = 0
        for (let i = 0; i < nseg; i++) {
          at += table[i]
          if (table[i] < 255) {
            pending.push(body.subarray(start, at))
            const len = pending.reduce((a, x) => a + x.length, 0)
            const data = new Uint8Array(len)
            let q = 0
            for (const x of pending) {
              data.set(x, q)
              q += x.length
            }
            pending = []
            yield { data, granule, at: next }
            start = at
          }
        }
        if (start < at) pending.push(body.slice(start, at))
      }
      p = next
    }
  }
  const it = rawPackets()
  const first = await it.next()
  if (first.done) throw new Error('This file has no audio in it.')
  const id = first.value.data
  let track: AudioTrack
  if (ascii(id, 0, 8) === 'OpusHead') {
    track = { codec: 'opus', rate: 48000, channels: id[9], description: id, timescale: 48000 }
    await it.next() // OpusTags
  } else if (id[0] === 1 && ascii(id, 1, 6) === 'vorbis') {
    const v = new DataView(id.buffer, id.byteOffset, id.byteLength)
    const comment = await it.next()
    const setup = await it.next()
    if (comment.done || setup.done) throw new Error('This file is incomplete.')
    track = { codec: 'vorbis', rate: v.getUint32(12, true), channels: id[11], description: xiphHeaders([id, comment.value.data, setup.value.data]), timescale: v.getUint32(12, true) }
  } else if (id[0] === 0x7f && ascii(id, 1, 4) === 'FLAC') {
    throw new Error('FLAC in Ogg can\'t be read yet. Convert it to MP3 first.')
  } else throw new Error('This Ogg file uses an audio format PrompterBar can\'t read yet.')
  return {
    track,
    async *packets() {
      let n = 0
      for await (const x of it) yield { packet: { data: x.data, time: n++ * 960 }, at: x.at }
    }
  }
}

// ----- MP3: split at frame boundaries -----

const MP3_RATES = [
  [11025, 12000, 8000],
  [0, 0, 0],
  [22050, 24000, 16000],
  [44100, 48000, 32000]
]
const MP3_KBPS = {
  v1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  v2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
}

/** Length in bytes of the MP3 frame starting at b[i], or 0 if there is none there. */
export function mp3FrameLength(b: Uint8Array, i: number): number {
  if (i + 4 > b.length || b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return 0
  const ver = (b[i + 1] >> 3) & 3
  const layer = (b[i + 1] >> 1) & 3
  const br = b[i + 2] >> 4
  const sr = (b[i + 2] >> 2) & 3
  if (ver === 1 || layer !== 1 || br === 0 || br === 15 || sr === 3) return 0 // Layer III only
  const rate = MP3_RATES[ver][sr]
  const kbps = (ver === 3 ? MP3_KBPS.v1 : MP3_KBPS.v2)[br]
  const pad = (b[i + 2] >> 1) & 1
  return Math.floor(((ver === 3 ? 144 : 72) * kbps * 1000) / rate) + pad
}

/** The first place at or after `from` (within b) where two MP3 frames follow each other. */
export function mp3Sync(b: Uint8Array, from = 0): number {
  for (let i = from; i + 4 < b.length; i++) {
    const n = mp3FrameLength(b, i)
    if (n && (i + n + 4 > b.length || mp3FrameLength(b, i + n))) return i
  }
  return -1
}
