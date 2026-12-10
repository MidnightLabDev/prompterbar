import { readFileSync } from 'fs'
import { join } from 'path'
import { Demuxer, mp3FrameLength, mp3Sync, mp4Demuxer, oggDemuxer, Reader, Resampler, sniff, wavFormat, wavToMono, webmDemuxer } from '../src/renderer/src/importCore'
import { suite } from './check'

const fixture = (name: string) => new Uint8Array(readFileSync(join(process.cwd(), 'tests', 'fixtures', name)))
const reader = (b: Uint8Array): Reader => async (o, n) => b.slice(o, Math.min(b.length, o + n))

async function count(d: Demuxer) {
  let n = 0
  let bytes = 0
  let lastTime = -1
  let ordered = true
  for await (const { packet } of d.packets()) {
    n++
    bytes += packet.data.length
    if (packet.time < lastTime) ordered = false
    lastTime = packet.time
  }
  return { n, bytes, ordered }
}

function tone(freq: number, rate: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(rate * seconds))
  for (let i = 0; i < out.length; i++) out[i] = 0.5 * Math.sin((2 * Math.PI * freq * i) / rate)
  return out
}
const rms = (a: Float32Array, from = 0, to = a.length) => {
  let s = 0
  for (let i = from; i < to; i++) s += a[i] * a[i]
  return Math.sqrt(s / Math.max(1, to - from))
}
function concat(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((a, x) => a + x.length, 0))
  let p = 0
  for (const x of parts) {
    out.set(x, p)
    p += x.length
  }
  return out
}

export default async function run(): Promise<number> {
  const { check, failed } = suite()

  // What kind of file (numbers from ffprobe for each fixture: packets, bytes)
  const kinds: Record<string, string> = { 'tone.m4a': 'mp4', 'tone.mov': 'mp4', 'tone.webm': 'webm', 'tone.ogg': 'ogg', 'tone.opus': 'ogg', 'tone.mp3': 'mp3' }
  for (const [f, k] of Object.entries(kinds)) check(`sniff ${f} = ${k}`, sniff(fixture(f).slice(0, 64)) === k, sniff(fixture(f).slice(0, 64)))

  const expect: [string, (r: Reader, n: number) => Promise<Demuxer>, string, number, number, number][] = [
    ['tone.m4a', mp4Demuxer, 'mp4a.40.2', 44100, 88, 7942],
    ['tone.mov', mp4Demuxer, 'mp4a.40.2', 44100, 88, 8202],
    ['tone.webm', webmDemuxer, 'opus', 48000, 101, 3864],
    ['tone.opus', oggDemuxer, 'opus', 48000, 101, 3864],
    ['tone.ogg', oggDemuxer, 'vorbis', 44100, 88, 4474]
  ]
  for (const [f, demux, codec, rate, packets, bytes] of expect) {
    const b = fixture(f)
    try {
      const d = await demux(reader(b), b.length)
      const c = await count(d)
      check(`${f}: ${codec} ${rate} Hz, ${packets} packets / ${bytes} bytes`, d.track.codec === codec && d.track.rate === rate && c.n === packets && c.bytes === bytes && c.ordered, { codec: d.track.codec, rate: d.track.rate, ...c })
      if (codec.startsWith('mp4a')) check(`${f}: AAC settings found (${d.track.description?.length} bytes)`, (d.track.description?.length ?? 0) >= 2)
      if (codec === 'vorbis') check(`${f}: Vorbis headers joined for the decoder`, d.track.description?.[0] === 2)
    } catch (e: any) {
      check(`${f} demux`, false, e?.message)
    }
  }
  // A video file cut off before its index was written.
  {
    const b = fixture('tone.m4a')
    const moov = Buffer.from(b).indexOf('moov')
    const cut = moov < b.length / 2 ? null : b.slice(0, moov - 4)
    if (cut) {
      let msg = ''
      await mp4Demuxer(reader(cut), cut.length).catch((e) => (msg = e.message))
      check('incomplete MP4 explained', /incomplete/.test(msg), msg)
    }
  }

  // MP3 frames
  {
    const b = fixture('tone.mp3')
    const s = mp3Sync(b)
    check('MP3: first frame found after the ID3 tag', s > 0 && mp3FrameLength(b, s) > 0, s)
    let n = 0
    for (let p = s; p < b.length; ) {
      const len = mp3FrameLength(b, p)
      if (!len) break
      n++
      p += len
    }
    check('MP3: frames chain to the end (78 frames, the first is the encoder info frame)', n >= 78, n)
    const mid = b.slice(s + 1000)
    const s2 = mp3Sync(mid)
    check('MP3: resync in the middle of a file', s2 > 0 && mp3FrameLength(mid, s2) > 0)
  }

  // WAV reading
  {
    const rate = 22050
    const n = rate
    const b = new Uint8Array(44 + n * 4)
    const v = new DataView(b.buffer)
    b.set(new TextEncoder().encode('RIFF'), 0)
    v.setUint32(4, 36 + n * 4, true)
    b.set(new TextEncoder().encode('WAVEfmt '), 8)
    v.setUint32(16, 16, true)
    v.setUint16(20, 1, true)
    v.setUint16(22, 2, true)
    v.setUint32(24, rate, true)
    v.setUint32(28, rate * 4, true)
    v.setUint16(32, 4, true)
    v.setUint16(34, 16, true)
    b.set(new TextEncoder().encode('data'), 36)
    v.setUint32(40, 0, true) // size never written (cut off recording)
    for (let i = 0; i < n; i++) {
      v.setInt16(44 + i * 4, 16384, true)
      v.setInt16(46 + i * 4, -8192, true)
    }
    const f = await wavFormat(reader(b), b.length)
    check('WAV: format read, missing size taken from the file', f.channels === 2 && f.rate === rate && f.bits === 16 && f.dataBytes === n * 4, f)
    const mono = wavToMono(b.slice(44), f)
    check('WAV: stereo mixed to mono', mono.length === n && Math.abs(mono[0] - 0.125) < 1e-6, mono[0])
  }

  // Resampling
  {
    const src = tone(1000, 48000, 1)
    const rs = new Resampler(48000)
    const out = concat([rs.push(src), rs.flush()])
    check('48 kHz → 16 kHz: right length', Math.abs(out.length - 16000) < 40, out.length)
    const level = rms(out, 1000, 15000)
    check('1 kHz tone kept at the same level', Math.abs(level - 0.5 / Math.SQRT2) < 0.02, level)
    let zc = 0
    for (let i = 1001; i < 15000; i++) if (out[i - 1] < 0 && out[i] >= 0) zc++
    check('1 kHz tone keeps its pitch', Math.abs(zc / (14000 / 16000) - 1000) < 5, zc)
    const high = tone(12000, 48000, 1)
    const rh = new Resampler(48000)
    const hout = concat([rh.push(high), rh.flush()])
    const atten = 20 * Math.log10(rms(hout, 1000, 15000) / (0.5 / Math.SQRT2))
    check(`12 kHz tone (above what 16 kHz can hold) is filtered out (${atten.toFixed(0)} dB)`, atten < -40, atten)
    // Chunk sizes don't change the result.
    const a = new Resampler(44100)
    const b = new Resampler(44100)
    const s441 = tone(440, 44100, 2)
    const one = concat([a.push(s441), a.flush()])
    const parts: Float32Array[] = []
    for (let p = 0; p < s441.length; ) {
      const n = 1 + Math.floor(Math.random() * 5000)
      parts.push(b.push(s441.subarray(p, p + n)))
      p += n
    }
    parts.push(b.flush())
    const many = concat(parts)
    let diff = 0
    for (let i = 0; i < Math.min(one.length, many.length); i++) diff = Math.max(diff, Math.abs(one[i] - many[i]))
    check('44.1 kHz in random-size pieces = all at once', one.length === many.length && diff < 1e-5, { one: one.length, many: many.length, diff })
    const same = new Resampler(16000)
    check('16 kHz passes straight through', same.push(tone(300, 16000, 0.1)).length === 1600)
  }
  return failed()
}
